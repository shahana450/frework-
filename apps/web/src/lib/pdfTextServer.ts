// Reads the text layer of a PDF on the server (bills, invoices). When a PDF already carries its words, the AI is sent
// that text instead of the PDF pages — a fraction of the tokens. Returns null when the PDF can't be opened here
// (encrypted, scanned, damaged) so the caller sends the file as before.
export async function pdfTextPages(buf: Uint8Array, maxPages = 30): Promise<string[] | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      const { createRequire } = await import("module");
      const { pathToFileURL } = await import("url");
      const req = createRequire(`${process.cwd()}/package.json`);
      pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(req.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")).href;
    }
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
    try {
      if (doc.numPages > maxPages) return null;
      const pages: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        const rows = new Map<number, { x: number; s: string }[]>();
        for (const it of content.items as { str?: string; transform?: number[] }[]) {
          if (!it.str?.trim() || !it.transform) continue;
          const y = Math.round(it.transform[5] / 3) * 3;
          (rows.get(y) ?? rows.set(y, []).get(y)!).push({ x: it.transform[4], s: it.str });
        }
        pages.push([...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, r]) => r.sort((a, b) => a.x - b.x).map(p => p.s).join("  ")).join("\n"));
      }
      return pages;
    } finally { await doc.destroy(); }
  } catch { return null; }
}

/** Enough real text on every page to read the bill from it (scanned pages and logos-only pages fail this). */
export function textIsEnough(pages: string[]): boolean {
  if (!pages.length) return false;
  return pages.every(p => p.replace(/\s+/g, "").length >= 60) && /\d/.test(pages.join(" "));
}
