// Shared Tally utilities — used by both Tally Sync page and Audit page
import { tallyProblem } from "./integrations/tally";
import { TALLY_DEFAULT_PORT, TALLY_BRIDGE_PORT } from "./tallyPorts";

// ── Chrome extension bridge ──────────────────────────────────────────────────
// Track whether the extension has announced itself (used for error messages only)
let _bridgeReady = false;
if (typeof window !== "undefined") {
  window.addEventListener("message", (e) => {
    if (e.data?.type === "TALLY_BRIDGE_READY") _bridgeReady = true;
  });
}

function tryExtensionBridge(url: string, body: string, timeoutMs: number): Promise<Response> {
  // Always attempt — extension may be present even if READY event was missed
  // (content script fires at document_start, before Next.js loads)
  return new Promise<Response>((resolve, reject) => {
    const id = Math.random().toString(36).slice(2);
    let settled = false;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", handler);
      const port = url.match(/:(\d+)/)?.[1] ?? TALLY_DEFAULT_PORT;
      reject(new Error(
        _bridgeReady
          ? `Tally did not answer through the Chrome extension. ${tallyProblem(port, "unreachable")}`
          : tallyProblem(port, "unreachable")
      ));
    }, timeoutMs);

    function handler(e: MessageEvent) {
      if (e.data?.type !== "TALLY_BRIDGE_RESPONSE" || e.data.id !== id) return;
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      window.removeEventListener("message", handler);
      if (e.data.ok) resolve(new Response(e.data.text, { status: e.data.status ?? 200 }));
      else reject(new Error(`${e.data.error ?? "Bridge error"} — ${tallyProblem(url.match(/:(\d+)/)?.[1], "unreachable")}`));
    }

    window.addEventListener("message", handler);
    window.postMessage({ type: "TALLY_BRIDGE_REQUEST", id, url, method: "POST", body, timeout: timeoutMs }, "*");
  });
}

// Three ways to reach Tally from the browser: directly, through the FreWork Tally Bridge app (localhost:7002), or
// through the Chrome extension. Direct and bridge fail within milliseconds when they aren't there, so each gets the
// full wait (a year of vouchers can take ~30 s to export). The route that answered last is tried first and is kept in
// the browser, so every page and every request uses it.
type Route = "direct" | "bridge" | "ext";
const ROUTE_KEY = "fw_tally_route";
const readRoute = (): Route | null => { try { const r = localStorage.getItem(ROUTE_KEY); return r === "direct" || r === "bridge" || r === "ext" ? r : null; } catch { return null; } };
const saveRoute = (r: Route | null) => { try { if (r) localStorage.setItem(ROUTE_KEY, r); else localStorage.removeItem(ROUTE_KEY); } catch { /* */ } };

function viaRoute(route: Route, url: string, body: string, ms: number): Promise<Response> {
  if (route === "direct") return fetch(url, { method: "POST", headers: { "Content-Type": "text/xml" }, body, signal: AbortSignal.timeout(ms) });
  if (route === "bridge") {
    const port = url.match(/:(\d+)/)?.[1] ?? TALLY_DEFAULT_PORT;
    return fetch(`http://localhost:${TALLY_BRIDGE_PORT}`, { method: "POST", headers: { "Content-Type": "text/xml", "X-Tally-Port": port }, body, signal: AbortSignal.timeout(ms) });
  }
  return tryExtensionBridge(url, body, ms);
}

// Tally answers one request at a time and its screen freezes while it works, so FreWork never sends a second request
// before the first is fully answered — every page, every tab-local caller, waits its turn here.
let queue: Promise<unknown> = Promise.resolve();
let inFlight = 0;
/** A Tally request is running or waiting: background checks should skip this round. */
export const tallyQueueBusy = () => inFlight > 0;

async function sendOnce(url: string, body: string, timeoutMs: number): Promise<Response> {
  const last = readRoute();
  const order: Route[] = last ? [last, ...(["direct", "bridge", "ext"] as Route[]).filter(r => r !== last)] : ["direct", "bridge", "ext"];
  let lastErr: unknown = null;
  for (const route of order) {
    try {
      const res = await viaRoute(route, url, body, timeoutMs);
      if (route !== last) saveRoute(route);
      // Read the whole reply inside the turn, so the next request starts only after Tally has finished sending
      const text = await res.text();
      return new Response(text, { status: res.status, headers: { "Content-Type": res.headers.get("Content-Type") ?? "text/xml" } });
    } catch (e) {
      lastErr = e;
      // A timeout on the route that works means Tally itself is slow — don't wander off to dead routes
      if (route === last && e instanceof Error && /timeout|timed out|abort/i.test(e.name + " " + e.message)) { lastErr = new Error("Tally is busy or frozen. Close Tally (Task Manager if it says Not responding), open it again with the company, restart the FreWork Tally Bridge, then press Connect."); break; }
      if (route === last) saveRoute(null);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(tallyProblem(url.match(/:(\d+)/)?.[1], "unreachable"));
}

/** Tally applies a period only when it's written TYPE="Date" as "1-Apr-2025" — "20250401" is silently ignored and
 *  the whole company's data comes back (which froze Tally on big companies). Every request is corrected here. */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const tallyDates = (xml: string) => xml.replace(/<(SVFROMDATE|SVTODATE|SVCURRENTDATE)(?:\s+TYPE="Date")?>\s*(\d{4})-?(\d{2})-?(\d{2})\s*<\/\1>/g,
  (_m, tag: string, y: string, mo: string, d: string) => `<${tag} TYPE="Date">${Number(d)}-${MON[Number(mo) - 1]}-${y}</${tag}>`);

export function tallyFetch(url: string, body: string, timeoutMs = 15000): Promise<Response> {
  inFlight++;
  body = tallyDates(body);
  const run = queue.then(() => sendOnce(url, body, timeoutMs));
  queue = run.catch(() => undefined).finally(() => { inFlight--; });
  return run;
}

// ── Vouchers in pieces, by AlterID ────────────────────────────────────────────
// Every voucher has an AlterID (a number that rises whenever a voucher is created or changed). A filter on it works
// and is fast, so vouchers are read a few hundred at a time — each reply small, Tally answering in seconds, whatever
// the company's size (8,000 vouchers a year: 500 per piece in ~8 s). The period is sent too (tallyDates writes it).
const periodTags = (fromIso: string, toIso: string) => `<SVFROMDATE>${fromIso}</SVFROMDATE><SVTODATE>${toIso}</SVTODATE>`;
/** Every voucher's date and AlterID in the period — small, quick. */
export function alterIdIndexXml(fromIso: string, toIso: string, company?: string | null): string {
  const id = "FPX" + Date.now().toString(36) + (++tseq);
  return "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>" + id + "</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>" + periodTags(fromIso, toIso) + companyTag(company)
    + "</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME=\"" + id + "\" ISMODIFY=\"No\"><TYPE>Voucher</TYPE><FETCH>Date,AlterID</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
}
/** AlterIDs of the vouchers dated inside the period, lowest first. */
export function alterIdsInRange(xml: string, fromIso: string, toIso: string): number[] {
  const out: number[] = [];
  for (const m of xml.matchAll(/<VOUCHER\b[^>]*>([\s\S]*?)<\/VOUCHER>/gi)) {
    const d = (m[1].match(/<DATE[^>]*>(\d{8})</i) ?? [])[1] ?? "", a = Number((m[1].match(/<ALTERID[^>]*>\s*(\d+)\s*</i) ?? [])[1]);
    const iso = d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : "";
    if (a && iso >= fromIso && iso <= toIso) out.push(a);
  }
  return [...new Set(out)].sort((x, y) => x - y);
}
/** The vouchers whose AlterID is between lo and hi (inclusive), with their ledger lines. */
export function vouchersByAlterIdXml(lo: number, hi: number, fromIso: string, toIso: string, company?: string | null): string {
  const id = "FPA" + Date.now().toString(36) + (++tseq), f = id + "F";
  return "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>" + id + "</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>" + periodTags(fromIso, toIso) + companyTag(company)
    + "</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME=\"" + id + "\" ISMODIFY=\"No\"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,PartyGSTIN,PartyLedgerName,AlterID,AllLedgerEntries</FETCH><FILTER>" + f + "</FILTER></COLLECTION>"
    + "<SYSTEM TYPE=\"Formulae\" NAME=\"" + f + "\">$AlterID &gt;= " + Math.floor(lo) + " AND $AlterID &lt;= " + Math.floor(hi) + "</SYSTEM></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
}

// ── Vouchers by type ──────────────────────────────────────────────────────────
// Tally ignores the date range on a voucher collection, and on these installs a date filter formula never matches —
// a multi-year company then sends every voucher it has (hundreds of MB) and freezes. A filter on the voucher TYPE
// works and is quick, so vouchers are read one type at a time and the dates are kept in the browser.
const xmlText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
let tseq = 0;
const companyTag = (company?: string | null) => company ? "<SVCURRENTCOMPANY>" + xmlText(company) + "</SVCURRENTCOMPANY>" : "";
/** Every voucher's date and type only — small, so Tally answers in seconds even for a big company. */
export function voucherIndexXml(company?: string | null): string {
  const id = "FPI" + Date.now().toString(36) + (++tseq);
  return "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>" + id + "</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>" + companyTag(company)
    + "</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME=\"" + id + "\" ISMODIFY=\"No\"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
}
/** Voucher types that have vouchers in the period, with how many — from the index above. */
export function voucherTypesInRange(xml: string, fromIso: string, toIso: string): { type: string; count: number }[] {
  const by = new Map<string, number>();
  for (const m of xml.matchAll(/<VOUCHER\b([^>]*)>([\s\S]*?)<\/VOUCHER>/gi)) {
    const type = ((m[1].match(/VCHTYPE="([^"]*)"/i) ?? [])[1] ?? (m[2].match(/<VOUCHERTYPENAME[^>]*>([^<]*)</i) ?? [])[1] ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').trim();
    const d = (m[2].match(/<DATE[^>]*>(\d{8})</i) ?? [])[1] ?? "";
    const iso = d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : "";
    if (type && iso >= fromIso && iso <= toIso) by.set(type, (by.get(type) ?? 0) + 1);
  }
  return [...by].map(([type, count]) => ({ type, count })).sort((a, b) => a.count - b.count);
}
/** All vouchers of one type, with their ledger lines. */
export function vouchersOfTypeXml(type: string, company?: string | null): string {
  const id = "FPT" + Date.now().toString(36) + (++tseq), f = id + "F";
  return "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>" + id + "</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>" + companyTag(company)
    + "</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME=\"" + id + "\" ISMODIFY=\"No\"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,PartyGSTIN,PartyLedgerName,AllLedgerEntries</FETCH><FILTER>" + f + "</FILTER></COLLECTION>"
    + "<SYSTEM TYPE=\"Formulae\" NAME=\"" + f + "\">$VoucherTypeName = \"" + xmlText(type) + "\"</SYSTEM></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
}

// ── Vouchers by period ────────────────────────────────────────────────────────
// The period, written TYPE="Date" as "1-Apr-2025", limits the reply to the dates asked for (no filter formula — that
// froze some companies). Each request gets a fresh collection name: Tally keeps TDL definitions by name.
const tdlDate = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return d + "-" + ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m - 1] + "-" + y; };
let seq = 0;
export function vouchersInRangeXml(fromIso: string, toIso: string, withItems = true, company?: string | null): string {
  const f = "FPR" + Date.now().toString(36) + (++seq);
  const cv = company ? "<SVCURRENTCOMPANY>" + company.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</SVCURRENTCOMPANY>" : "";
  return "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>" + f + "V</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>"
    + "<SVFROMDATE TYPE=\"Date\">" + tdlDate(fromIso) + "</SVFROMDATE><SVTODATE TYPE=\"Date\">" + tdlDate(toIso) + "</SVTODATE>" + cv + "</STATICVARIABLES><TDL><TDLMESSAGE>"
    + "<COLLECTION NAME=\"" + f + "V\" ISMODIFY=\"No\"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,PartyGSTIN,PartyLedgerName,AllLedgerEntries" + (withItems ? ",AllInventoryEntries" : "") + "</FETCH></COLLECTION>"
    + "</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
}

/** The bridge answers 502 when Tally isn't on the port asked for. Tries the ports Tally is usually set to. */
export async function findTallyPort(body: string, tried: string): Promise<{ port: string; res: Response } | null> {
  for (const port of ["9000", TALLY_DEFAULT_PORT, "9999", "9001"]) {
    if (port === tried) continue;
    try { const res = await tallyFetch(`http://localhost:${port}`, body, 4000); if (res.ok) return { port, res }; } catch { /* next */ }
  }
  return null;
}

export type TallyVoucher = {
  date: string;
  voucherType: string;
  voucherNumber: string;
  narration: string;
  lines: { ledgerName: string; amount: number; isDeemed: boolean }[];
  remoteId?: string | null; guid?: string | null; masterId?: string | null;
  /** The buyer / supplier GSTIN typed on the voucher (Tally's party details), and the party ledger */
  partyGstin?: string | null; partyName?: string | null;
};

export function parseTallyVouchers(xml: string): TallyVoucher[] {
  const results: TallyVoucher[] = [];
  const vRe = /<VOUCHER(\s[^>]*)?>([\s\S]*?)<\/VOUCHER>/gi;
  let vm;
  while ((vm = vRe.exec(xml)) !== null) {
    const attrs = vm[1] ?? "", block = vm[2];
    const remoteId = (attrs.match(/REMOTEID="([^"]+)"/i) ?? block.match(/<REMOTEID[^>]*>([^<]+)<\/REMOTEID>/i) ?? [])[1]?.trim() ?? null;
    const guid = (block.match(/<GUID[^>]*>([^<]+)<\/GUID>/i) ?? [])[1]?.trim() ?? null;
    const masterId = (block.match(/<MASTERID[^>]*>([^<]+)<\/MASTERID>/i) ?? [])[1]?.trim() ?? null;
    const rawDate = (block.match(/<DATE[^>]*>([^<]+)<\/DATE>/i) ?? [])[1]?.trim() ?? "";
    let date = "";
    if (/^\d{8}$/.test(rawDate)) date = `${rawDate.slice(0,4)}-${rawDate.slice(4,6)}-${rawDate.slice(6,8)}`;
    const voucherType = (block.match(/<VOUCHERTYPENAME[^>]*>([^<]+)<\/VOUCHERTYPENAME>/i) ?? [])[1]?.trim() ?? "Journal";
    const voucherNumber = (block.match(/<VOUCHERNUMBER[^>]*>([^<]+)<\/VOUCHERNUMBER>/i) ?? [])[1]?.trim() ?? "";
    const narration = (block.match(/<NARRATION[^>]*>([^<]*)<\/NARRATION>/i) ?? [])[1]?.trim() ?? "";
    const lines: TallyVoucher["lines"] = [];
    // Ledger lines: ALLLEDGERENTRIES (accounting vouchers, party / tax / round-off lines) plus, for item invoices, the
    // purchase / sales ledger inside ALLINVENTORYENTRIES → ACCOUNTINGALLOCATIONS. Tally's sign is the truth: a negative
    // AMOUNT is a debit, a positive one a credit. ISDEEMEDPOSITIVE only decides when the amount carries no sign.
    // A collection export repeats each line under LEDGERENTRIES too, so those are skipped — but the Day Book report
    // sends an item invoice's party / tax / round-off lines ONLY under LEDGERENTRIES, so then they're the ones to read.
    // Some companies also list an item invoice's purchase / sales ledger inside ALLLEDGERENTRIES — then the
    // ACCOUNTINGALLOCATIONS copy would count it twice, so those are added only when the voucher doesn't balance without.
    const read = (re: RegExp) => {
      const out: TallyVoucher["lines"] = [];
      let em;
      while ((em = re.exec(block)) !== null) {
        const eb = em[1];
        const ledgerName = (eb.match(/<LEDGERNAME[^>]*>([^<]+)<\/LEDGERNAME>/i) ?? [])[1]?.trim() ?? "";
        const amtStr = (eb.match(/<AMOUNT[^>]*>([^<]+)<\/AMOUNT>/i) ?? [])[1]?.trim() ?? "0";
        const raw = parseFloat(amtStr.replace(/,/g, "")) || 0;
        const flag = /Yes/i.test((eb.match(/<ISDEEMEDPOSITIVE[^>]*>([^<]+)<\/ISDEEMEDPOSITIVE>/i) ?? [])[1] ?? "");
        const isDeemed = raw < 0 ? true : raw > 0 ? false : flag;
        const amount = Math.round(Math.abs(raw) * 100) / 100;
        if (ledgerName && amount > 0) out.push({ ledgerName, amount, isDeemed });
      }
      return out;
    };
    const net = (ls: TallyVoucher["lines"]) => Math.round(ls.reduce((s, l) => s + (l.isDeemed ? l.amount : -l.amount), 0) * 100) / 100;
    const all = read(/<ALLLEDGERENTRIES\.LIST[^>]*>([\s\S]*?)<\/ALLLEDGERENTRIES\.LIST>/gi);
    const alloc = read(/<ACCOUNTINGALLOCATIONS\.LIST[^>]*>([\s\S]*?)<\/ACCOUNTINGALLOCATIONS\.LIST>/gi);
    const base = all.length ? all : read(/<(?<![A-Z])LEDGERENTRIES\.LIST[^>]*>([\s\S]*?)<\/LEDGERENTRIES\.LIST>/gi);
    lines.push(...base);
    if (alloc.length && (!base.length || Math.abs(net(base)) >= 0.01)) lines.push(...alloc);
    const partyGstin = ((block.match(/<PARTYGSTIN[^>]*>\s*([0-9]{2}[A-Z0-9]{13})\s*</i) ?? [])[1] ?? "").toUpperCase() || null;
    const partyName = (block.match(/<PARTYLEDGERNAME[^>]*>([^<]+)<\/PARTYLEDGERNAME>/i) ?? [])[1]?.trim() || null;
    if (date && lines.length >= 1) results.push({ date, voucherType, voucherNumber, narration, lines, remoteId, guid, masterId, partyGstin, partyName });
  }
  return results;
}

export function tallyVoucherTypeToFP(t: string): string {
  const exact: Record<string, string> = {
    "Sales": "sales", "Purchase": "purchase", "Payment": "payment",
    "Receipt": "receipt", "Contra": "contra", "Journal": "journal",
    "Debit Note": "debit_note", "Credit Note": "credit_note",
  };
  if (exact[t]) return exact[t];
  const lower = t.toLowerCase();
  if (lower.includes("sales") || lower.includes("export") || lower.includes("tax invoice")) return "sales";
  if (lower.includes("purchase") || lower.includes("import")) return "purchase";
  if (lower.includes("payment")) return "payment";
  if (lower.includes("receipt")) return "receipt";
  if (lower.includes("debit note") || lower.includes("debit memo")) return "debit_note";
  if (lower.includes("credit note") || lower.includes("credit memo")) return "credit_note";
  return "journal";
}

export function tallyParentToType(parent: string): string {
  const p = parent.toLowerCase();
  // Assets
  if (p.includes("bank") || p.includes("cash") || p.includes("fixed asset") || p.includes("plant") ||
      p.includes("machinery") || p.includes("computer") || p.includes("laptop") || p.includes("furniture") ||
      p.includes("sundry debt") || p.includes("receivable") || p.includes("debtor") ||
      p.includes("current asset") || p.includes("deposit") || p.includes("investment")) return "asset";
  // Loans — separate from asset to distinguish long-term loans given vs. taken
  if (p.includes("loan") && (p.includes("given") || p.includes("advance") || p.includes("staff"))) return "asset";
  // Equity / Capital
  if (p.includes("capital") || p.includes("reserve") || p.includes("equity") || p.includes("proprietor") ||
      p.includes("partner") || p.includes("retained")) return "equity";
  // Income / Revenue
  if (p.includes("sales") || p.includes("income") || p.includes("revenue") ||
      p.includes("indirect income") || p.includes("other income")) return "income";
  // Liabilities
  if (p.includes("current liab") || p.includes("sundry cred") || p.includes("payable") ||
      p.includes("creditor") || p.includes("borrowing") || p.includes("overdraft") ||
      p.includes("loan") || p.includes("provision") || p.includes("duties") || p.includes("tax payable")) return "liability";
  // COGS — purchase accounts and direct expenses (appear above Gross Profit in Tally P&L)
  if (p.includes("purchase") || p.includes("direct expense") || p.includes("cost of goods") ||
      p.includes("trading") || p.includes("cost of sales") || p.includes("raw material") ||
      p.includes("freight inward") || p.includes("carriage inward")) return "purchase";
  // Default: indirect expense
  return "expense";
}

export function monthsInRange(startIso: string, endIso: string): { from: string; to: string; label: string }[] {
  const months: { from: string; to: string; label: string }[] = [];
  let cur = new Date(new Date(startIso).getFullYear(), new Date(startIso).getMonth(), 1);
  const end = new Date(endIso);
  while (cur <= end) {
    const y = cur.getFullYear(), m = cur.getMonth();
    const mFrom = `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const mTo = new Date(y, m + 1, 0).toISOString().slice(0, 10);
    months.push({ from: mFrom, to: mTo < endIso ? mTo : endIso, label: cur.toLocaleString("en-IN", { month: "short", year: "2-digit" }) });
    cur = new Date(y, m + 1, 1);
  }
  return months;
}

export const VOUCHER_FETCH_XML = (fd: string, td: string) =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FP_Vouchers</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${fd}</SVFROMDATE><SVTODATE>${td}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FP_Vouchers" ISMODIFY="No"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,PartyGSTIN,PartyLedgerName,AllLedgerEntries,AllInventoryEntries</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
