// Reads a bank statement of any length. Big PDFs are split in the browser into small page batches, each read
// separately (an AI call can only read and write back so much, and an upload is capped at ~4.5 MB), then joined
// in page order. Batches that fail are retried; if some still fail, the rest are kept and the missing pages named.
// If the plan's monthly page allowance runs out, reading stops and the message says which plan gives more.
export type StatementTx = { date: string; description: string; debit: number; credit: number; balance?: number };
export type ReadProgress = { done: number; total: number; label: string };

const PAGES_PER_BATCH = 8;
// Two at a time: more trips the AI provider's per-minute limit and every batch fails together
const PARALLEL = 2;
// Rate-limited / busy replies wait longer before the next try than other failures
const isBusy = (status: number) => status === 429 || status === 503 || status === 504;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
// The reason shown when nothing could be read: the server's own message, not a guess
const failMessage = (last: Error | null) => {
  const status = (last as { status?: number } | null)?.status ?? 0;
  if (isBusy(status)) return `Couldn't read this statement — the AI service is busy or over its limit right now (${last!.message}). Try again in a few minutes, or upload the Excel statement.`;
  return `Couldn't read this statement${last?.message ? `: ${last.message}` : "."}`;
};

async function post(file: Blob, name: string, bizId?: string, shelf = true): Promise<{ transactions: StatementTx[] }> {
  const fd = new FormData();
  fd.append("file", file, name);
  if (bizId) fd.append("business_id", bizId);
  if (!shelf) fd.append("shelf", "0");
  // A dead connection must not leave the upload "reading" for ever: give up after 4 minutes, a little under the
  // server's own 5-minute limit (the caller retries)
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 240000);
  const res = await fetch("/api/finance/parse-bank-pdf", { method: "POST", body: fd, signal: ctrl.signal })
    .catch(e => { throw Object.assign(new Error(ctrl.signal.aborted ? "the server took too long reading these pages" : "the connection dropped while reading"), { status: 504, cause: e }); })
    .finally(() => clearTimeout(timer));
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.transactions)) throw Object.assign(new Error(data.error ?? (res.status === 504 ? "the server timed out reading these pages" : `server error ${res.status}`)), { status: res.status });
  return data;
}

/**
 * A PDF with a real text layer read exactly, in the browser: its columns rebuilt from where the text sits, then the
 * same reader as Excel statements. Seconds, no AI, no page allowance. Null when the layout isn't clear enough —
 * then the AI reads it as before. Throws PdfPasswordError for a locked PDF without the right password.
 */
async function readPdfLocally(file: File, password?: string): Promise<StatementTx[] | null> {
  const { pdfStatementGrid } = await import("./pdfUnlock");
  const grid = await pdfStatementGrid(await file.arrayBuffer(), password);
  const head = grid.findIndex(r => r.length >= 3);   // the first heading row (lines before it are single cells)
  if (head < 0) return null;
  const { parseStatementGrid } = await import("./bankExcel");
  const r = parseStatementGrid(grid.slice(head));
  const rows = r.rows.filter(x => x.date && (x.debit > 0 || x.credit > 0));
  // Trust it only when it clearly found a statement: enough dated rows with amounts
  if (rows.length < 3 || rows.length < r.rows.length * 0.6) return null;
  // The statement's opening balance ("Opening Balance … 10265.00 CR"), so the first row can be checked too
  const openRow = grid.find(g => g.some(c => /opening\s+balance/i.test(c)));
  const openNum = openRow ? openRow.map(c => c.match(/(-?[\d,]+\.\d{2})/)?.[1]).filter(Boolean).pop() : null;
  const opening = openNum ? Number(openNum.replace(/,/g, "")) : null;
  const out = rows.map(x => ({ date: x.date, description: x.description, debit: x.debit, credit: x.credit, balance: x.balance }));
  // Trust the exact reading only when its rows add up to the bank's own running balance; a layout whose columns or
  // lines ran together (some Federal Bank PDFs) is read by the AI instead
  const { rebuildByBalance, balanceBreaks } = await import("./bankDirection");
  const fixed = rebuildByBalance(out, opening).rows;
  if (out.some(x => (x.balance ?? 0) > 0) && balanceBreaks(fixed, opening) > 0) return null;
  return Object.assign(fixed, { opening });
}

// A password-protected PDF: unlocked in the browser, its text sent in page batches (the password never leaves here)
async function readLockedPdf(file: File, opts: { bizId?: string; password?: string; onProgress?: (p: ReadProgress) => void }) {
  opts.onProgress?.({ done: 0, total: 2, label: "Reading the statement…" });
  const exact = await readPdfLocally(file, opts.password);   // throws PdfPasswordError until the password is right
  if (exact) { opts.onProgress?.({ done: 2, total: 2, label: "Done" }); return { transactions: exact, missingPages: [] as string[] }; }
  const { pdfPagesText } = await import("./pdfUnlock");
  const pages = await pdfPagesText(await file.arrayBuffer(), opts.password);   // throws PdfPasswordError until the password is right
  const base = file.name.replace(/\.pdf$/i, "");
  const out: StatementTx[] = [];
  const missing: string[] = [];
  let lastErr: Error | null = null;
  const total = Math.ceil(pages.length / PAGES_PER_BATCH);
  for (let p = 0; p < pages.length; p += PAGES_PER_BATCH) {
    const to = Math.min(p + PAGES_PER_BATCH, pages.length);
    opts.onProgress?.({ done: p / PAGES_PER_BATCH, total: Math.max(total, 2), label: `Reading pages ${p + 1}–${to} of ${pages.length}` });
    // Pages are separated by a form feed, so the server counts them for the monthly allowance
    const text = new Blob([pages.slice(p, to).join("\f")], { type: "text/plain" });
    for (let attempt = 0; attempt < 3; attempt++) {
      try { out.push(...(await post(text, `${base}-p${p + 1}-${to}.txt`, opts.bizId, false)).transactions); break; }
      catch (e) {
        const status = (e as { status?: number }).status ?? 0;
        if (status === 402) { if (!out.length) throw e; return { transactions: out, missingPages: missing, stoppedReason: (e as Error).message }; }
        if (status === 422) break;
        lastErr = e as Error;
        if (attempt === 2) { missing.push(`${p + 1}–${to}`); break; }
        await wait((isBusy(status) ? 8000 : 2500) * (attempt + 1));
      }
    }
  }
  if (!out.length && missing.length) throw new Error(failMessage(lastErr));
  if (!out.length) throw new Error(pages.join("").trim() ? "No transactions found in this statement." : "This PDF has no readable text (it may be a scanned image). Download the statement as Excel from your bank instead.");
  return { transactions: out, missingPages: missing };
}

// A PDF with no text layer: each page drawn in the browser as a picture and read on its own, four at a time
async function readPdfAsImages(file: File, opts: { bizId?: string; shelf?: boolean; password?: string; onProgress?: (p: ReadProgress) => void }) {
  const { pdfPageImages } = await import("./pdfUnlock");
  const images = await pdfPageImages(await file.arrayBuffer(), opts.password, (n, t) => opts.onProgress?.({ done: 0, total: t + 1, label: `Preparing page ${n} of ${t}…` }));
  const base = file.name.replace(/\.pdf$/i, "");
  const results: (StatementTx[] | null)[] = new Array(images.length).fill(null);
  let done = 0, next = 0, stopped: Error | null = null, lastErr: Error | null = null;
  const label = () => `Reading page pictures · ${done}/${images.length}`;
  opts.onProgress?.({ done, total: images.length, label: label() });
  const run = async (i: number) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { results[i] = (await post(images[i], `${base}-page${i + 1}.jpg`, opts.bizId, false)).transactions; return; }
      catch (e) {
        const status = (e as { status?: number }).status ?? 0;
        if (status === 422) { results[i] = []; return; }
        if (status === 402) { stopped = e as Error; return; }
        lastErr = e as Error;
        if (attempt < 2) await wait((isBusy(status) ? 8000 : 2500) * (attempt + 1));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, images.length) }, async () => {
    while (next < images.length && !stopped) { const i = next++; await run(i); done++; opts.onProgress?.({ done, total: images.length, label: label() }); }
  }));
  const transactions = results.flatMap(r => r ?? []);
  const stoppedReason = (stopped as Error | null)?.message;
  if (stoppedReason && !transactions.length) throw new Error(stoppedReason);
  const missingPages = results.map((r, i) => (r === null ? String(i + 1) : "")).filter(Boolean);
  if (!transactions.length) throw new Error(missingPages.length ? failMessage(lastErr) : "No transactions found in this statement.");
  return { transactions, missingPages, stoppedReason, scannedPages: images.length };
}

/** Shown after a scanned statement was read by AI page by page: the bank's own download is free and exact. */
export const SCANNED_TIP = "This statement was a scanned picture, so AI had to read every page (2 credits a page). Next time, download it from NetBanking → Account Statement as Excel, CSV or PDF — that is read free, instantly and exactly.";

import { fixDirections, rebuildByBalance, balanceBreaks } from "./bankDirection";

/** Reads a statement; withdrawals and deposits are then checked against the running balance (see bankDirection). */
export async function readBankStatement(file: File, opts: { bizId?: string; shelf?: boolean; password?: string; onProgress?: (p: ReadProgress) => void } = {}): Promise<{ transactions: StatementTx[]; missingPages: string[]; stoppedReason?: string; directionFixed?: number; balanceBreaks?: number; scannedPages?: number }> {
  const r = await readRaw(file, opts);
  // Columns that ran together (amount and balance in the wrong cells) are rebuilt from the running balance first
  const opening = (r.transactions as StatementTx[] & { opening?: number | null }).opening ?? null;
  const b = rebuildByBalance(r.transactions, opening);
  const f = fixDirections(b.rows);
  return { ...r, transactions: f.rows, directionFixed: b.fixed + f.fixed, balanceBreaks: balanceBreaks(f.rows, opening) };
}

async function readRaw(file: File, opts: { bizId?: string; shelf?: boolean; password?: string; onProgress?: (p: ReadProgress) => void } = {}): Promise<{ transactions: StatementTx[]; missingPages: string[]; stoppedReason?: string; scannedPages?: number }> {
  const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  let pageCount = 0, src: import("pdf-lib").PDFDocument | null = null, encrypted = false;
  if (isPdf) {
    try {
      const { PDFDocument } = await import("pdf-lib");
      src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      pageCount = src.getPageCount();
      encrypted = src.isEncrypted;
    } catch { src = null; }
  }
  if (encrypted) return readLockedPdf(file, opts);
  // Words drawn as shapes or scanned (no text layer, e.g. some SBI statements): read each page as a picture
  if (src) {
    const { pdfHasNoText } = await import("./pdfUnlock");
    if (await pdfHasNoText(await file.arrayBuffer())) return readPdfAsImages(file, opts);
    // A real text layer: read it exactly in the browser first — instant, and no AI pages used
    opts.onProgress?.({ done: 0, total: 2, label: "Reading the statement…" });
    const exact = await readPdfLocally(file).catch(() => null);
    if (exact) {
      opts.onProgress?.({ done: 2, total: 2, label: "Done" });
      return { transactions: exact, missingPages: [] };
    }
    // Columns not clear enough to rebuild here: the AI reads the page TEXT (not the PDF pages) — a fraction of the cost
    return readLockedPdf(file, opts);
  }
  // Small files, spreadsheets, images, or PDFs we can't open: one request as before
  if (!src || pageCount <= PAGES_PER_BATCH) {
    opts.onProgress?.({ done: 0, total: 1, label: "Reading statement…" });
    const r = await post(file, file.name, opts.bizId, opts.shelf !== false);
    opts.onProgress?.({ done: 1, total: 1, label: "Done" });
    return { transactions: r.transactions, missingPages: [] };
  }

  const { PDFDocument } = await import("pdf-lib");
  const batches: { from: number; to: number }[] = [];
  for (let p = 0; p < pageCount; p += PAGES_PER_BATCH) batches.push({ from: p, to: Math.min(p + PAGES_PER_BATCH, pageCount) - 1 });
  const results: (StatementTx[] | null)[] = new Array(batches.length).fill(null);
  let done = 0, next = 0;
  let stopped: Error | null = null;   // the month's page allowance ran out: send no more batches
  let lastErr: Error | null = null;   // the most recent real failure, shown if nothing could be read
  const label = () => `Reading pages · ${done}/${batches.length} batches (${pageCount} pages)`;
  opts.onProgress?.({ done, total: batches.length, label: label() });

  const run = async (i: number) => {
    if (stopped) return;
    const b = batches[i];
    const part = await PDFDocument.create();
    const pages = await part.copyPages(src!, Array.from({ length: b.to - b.from + 1 }, (_, k) => b.from + k));
    pages.forEach(pg => part.addPage(pg));
    const blob = new Blob([(await part.save()) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        // Every batch counts against the business's allowance; only the first files a copy on the Shelf
        results[i] = (await post(blob, `${file.name.replace(/\.pdf$/i, "")}-p${b.from + 1}-${b.to + 1}.pdf`, opts.bizId, i === 0 && opts.shelf !== false)).transactions;
        return;
      } catch (e) {
        const status = (e as { status?: number }).status ?? 0;
        if (status === 422) { results[i] = []; return; }        // pages with no transactions (summary/cover pages)
        if (status === 402) { stopped = e as Error; return; }   // allowance used up
        lastErr = e as Error;
        if (attempt < 2) await wait((isBusy(status) ? 8000 : 2500) * (attempt + 1));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, async () => {
    while (next < batches.length && !stopped) {
      const i = next++;
      await run(i);
      done++;
      opts.onProgress?.({ done, total: batches.length, label: label() });
    }
  }));

  const transactions = results.flatMap(r => r ?? []);
  const stoppedReason = (stopped as Error | null)?.message;
  if (stoppedReason && !transactions.length) throw new Error(stoppedReason);
  const missingPages = batches.filter((_, i) => results[i] === null).map(b => `${b.from + 1}–${b.to + 1}`);
  if (!transactions.length) throw new Error(missingPages.length ? failMessage(lastErr) : "No transactions found in this statement.");
  return { transactions, missingPages, stoppedReason };
}
