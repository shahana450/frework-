// The AI writes statement rows as short pipe-separated lines, like a spreadsheet, instead of JSON objects:
// about a third fewer output tokens (the costly ones), and a reply cut off mid-way still keeps every full line.
export type StatementRow = { date: string; description: string; debit: number; credit: number; balance?: number };

export const STATEMENT_ROWS_FORMAT = `Return ONLY the rows, one transaction per line, nothing before or after (no header, no markdown):
YYYY-MM-DD|description|debit|credit|balance
Example: 2026-04-03|UPI/RAVI TRADERS/412233|1500|0|48210.50`;

const num = (s: string | undefined) => { const v = Number(String(s ?? "").replace(/[₹,\s]/g, "")); return Number.isFinite(v) ? v : 0; };

/** Reads the AI's reply: pipe lines (date first, three numbers last; a "|" inside the narration is kept), else a JSON array. */
export function parseStatementReply(raw: string): StatementRow[] {
  const text = raw.replace(/^```\w*\s*/i, "").replace(/\s*```$/, "").trim();
  if (text.startsWith("[")) {
    let m = text.match(/\[[\s\S]*\]/)?.[0];
    if (!m) { const cut = text.lastIndexOf("}"); if (cut > 0) m = text.slice(0, cut + 1) + "]"; }
    try { const a = JSON.parse(m ?? "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
  }
  const rows: StatementRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.split("|").map(s => s.trim());
    if (p.length < 4 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0])) continue;
    const hasBal = p.length >= 5;
    const tail = hasBal ? p.slice(-3) : p.slice(-2);
    const description = p.slice(1, p.length - tail.length).join(" | ");
    rows.push({ date: p[0], description, debit: num(tail[0]), credit: num(tail[1]), ...(hasBal && tail[2] !== "" ? { balance: num(tail[2]) } : {}) });
  }
  return rows;
}
