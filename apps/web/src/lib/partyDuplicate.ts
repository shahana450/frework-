// Same party, same day, same amount = a likely duplicate (the same bill entered twice, or a sheet uploaded twice).
export type PartyKeyRow = { key: string; date: string; party: string | null | undefined; amount: number };
const norm = (s: string) => s.toLowerCase().replace(/\b(private|pvt)\b\.?/g, "pvt").replace(/\b(limited|ltd)\b\.?/g, "ltd").replace(/[^a-z0-9]/g, "");
export const partyDupKey = (date: string, party: string | null | undefined, amount: number) =>
  party && norm(party) && amount > 0 ? `${date}|${norm(party)}|${Math.round(amount * 100)}` : null;

/** Rows that repeat an earlier row in the same batch, or an entry already in the books: key → what it repeats. */
export function partyDuplicates(rows: PartyKeyRow[], existing: { date: string; party: string | null; amount: number; entry_no: string }[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const e of existing) { const k = partyDupKey(e.date, e.party, e.amount); if (k && !seen.has(k)) seen.set(k, `entry ${e.entry_no} already in your books`); }
  const out = new Map<string, string>();
  for (const r of rows) {
    const k = partyDupKey(r.date, r.party, r.amount);
    if (!k) continue;
    const hit = seen.get(k);
    if (hit) out.set(r.key, `Same party, same date and same amount as ${hit}.`);
    else seen.set(k, `row ${r.key} in this upload`);
  }
  return out;
}
