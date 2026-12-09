// Indian financial year: 1 April to 31 March.
export type Fy = { startYear: number; start: string; end: string; label: string };
const iso = (d: Date | string) => typeof d === "string" ? d.slice(0, 10) : d.toLocaleDateString("en-CA");

/** The financial year containing a date: 31 Mar 2027 → FY 2026-27; 1 Apr 2027 → FY 2027-28. */
export function getFinancialYear(date: Date | string = new Date()): Fy {
  const d = iso(date), y = +d.slice(0, 4), m = +d.slice(5, 7);
  const startYear = m >= 4 ? y : y - 1;
  return { startYear, start: `${startYear}-04-01`, end: `${startYear + 1}-03-31`, label: `${startYear}-${String(startYear + 1).slice(2)}` };
}
/** True once the year has ended — label it "Full year", not "Year to date". */
export const fyClosed = (end: string, today: Date | string = new Date()) => iso(today) > end.slice(0, 10);
export const periodLabel = (end: string, today: Date | string = new Date()) => (fyClosed(end, today) ? "Full year" : "Year to date");
