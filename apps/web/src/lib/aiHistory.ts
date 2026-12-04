// Cost: earlier turns are sent back to the AI on every message. Past answers are stored as the full draft JSON
// (often 1,000+ characters); the AI only needs to know what was booked, so each is cut to a one-line summary.
type Turn = { role: "user" | "assistant"; content: string };

const short = (s: string, max: number) => (s.length > max ? s.slice(0, max) + "…" : s);

/** One line for a past AI answer: what was drafted or answered. Questions back to the user are kept as they are. */
export function summariseAnswer(content: string): string {
  const t = content.trim();
  if (!t.startsWith("{")) return short(t, 400);
  try {
    const j = JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] ?? t) as Record<string, unknown>;
    if (j.kind === "answer" || j.kind === "query") return short(JSON.stringify({ kind: j.kind, tool: j.tool, summary: j.summary }), 300);
    const tx = (Array.isArray(j.transactions) ? j.transactions[0] : j) as Record<string, unknown>;
    const lines = (Array.isArray(tx?.lines) ? tx.lines : []) as { account?: string; debit?: number; credit?: number; dr?: number; cr?: number }[];
    const parts = lines.slice(0, 6).map(l => `${(l.debit ?? l.dr) ? "Dr" : "Cr"} ${l.account ?? "?"} ${l.debit ?? l.dr ?? l.credit ?? l.cr ?? ""}`);
    const more = Array.isArray(j.transactions) && j.transactions.length > 1 ? ` (+${j.transactions.length - 1} more)` : "";
    const pay = tx?.payment_account ?? tx?.payment_mode;
    const what = [tx?.transaction_date ?? tx?.date, tx?.action, tx?.amount ? `amount ${tx.amount}` : null, tx?.narrative ?? tx?.narration ?? tx?.summary, pay ? `via ${pay}` : null].filter(Boolean).join("; ");
    // Keeps the leading "{" so code that spots finished entries by it still works
    return short(`{"drafted":${JSON.stringify(`${what}${parts.length ? `: ${parts.join(", ")}` : ""}${more}`)}}`, 400);
  } catch { return short(t, 400); }
}

/** The last `turns` messages, with user lines capped and past answers summarised. */
export function compactHistory<T extends Turn>(history: readonly T[], turns = 6): Turn[] {
  return history.slice(-turns).map(h => ({ role: h.role, content: h.role === "assistant" ? summariseAnswer(h.content) : short(h.content, 800) }));
}
