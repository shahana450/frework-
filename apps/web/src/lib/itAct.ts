// Income-tax section numbers: the Income-tax Act, 2025 replaced the 1961 Act from 1 April 2026 (tax year 2026-27).
// Transactions from that date are cited under the new Act, with the old number alongside so readers still recognise
// it; earlier ones keep the 1961 number. Only mappings that sources agree on are listed — others stay unnumbered.
export const NEW_ACT_FROM = "2026-04-01";
const MAP: Record<string, string> = {
  "40A(3)": "36(4)", "269SS": "185", "269ST": "186", "269T": "188", "269SS/269T": "185 / 188",
  "43B": "37", "87A": "156", "115BAA": "200", "234A": "423", "234C": "425", "234E": "427",
};

export const underNewAct = (date: string) => date >= NEW_ACT_FROM;

/** "s.36(4) (old 40A(3))" for dates from 1 Apr 2026, else "s.40A(3)". `bare` drops the old number. */
export function sec(old: string, date: string, bare = false): string {
  const n = MAP[old];
  if (!underNewAct(date) || !n) return `s.${old}`;
  return bare ? `s.${n}` : `s.${n} (old ${old})`;
}

/** "Income-tax Act, 2025" or "Income-tax Act, 1961" for a date. */
export const actName = (date: string) => (underNewAct(date) ? "Income-tax Act, 2025" : "Income-tax Act, 1961");

/** "Tax year 2026-27" under the new Act, "AY 2026-27" before it — for a financial year starting `fyStart`. */
export function yearLabel(fyStart: string): string {
  const y = +fyStart.slice(0, 4);
  return underNewAct(fyStart) ? `Tax year ${y}-${String(y + 1).slice(2)}` : `AY ${y + 1}-${String(y + 2).slice(2)}`;
}
