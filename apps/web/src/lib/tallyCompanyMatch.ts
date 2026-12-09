// Is this Tally company the business's own? Compared by name (ignoring "Pvt Ltd", "LLP", year suffixes such as
// "- 2023-24" and punctuation) and, when both are known, by GSTIN. A mismatch needs the person's explicit confirmation.
const STOP = new Set(["pvt", "private", "ltd", "limited", "llp", "opc", "and", "the", "co", "company", "india", "of", "m/s", "ms", "from"]);
export function companyWords(name: string): string[] {
  return String(name ?? "").toLowerCase()
    .replace(/\(from[^)]*\)/g, " ").replace(/\b(19|20)\d{2}\s*[-–/]\s*\d{2,4}\b/g, " ").replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length >= 2 && !STOP.has(w));
}
export function tallyCompanyMatches(company: string, bizName: string, opts: { companyGstin?: string | null; bizGstin?: string | null } = {}): boolean {
  const g1 = (opts.companyGstin ?? "").trim().toUpperCase(), g2 = (opts.bizGstin ?? "").trim().toUpperCase();
  if (g1 && g2) return g1 === g2;
  const a = companyWords(company), b = companyWords(bizName);
  if (!a.length || !b.length) return false;
  const A = a.join(" "), B = b.join(" ");
  if (A === B || A.includes(B) || B.includes(A)) return true;
  const sa = new Set(a), shared = b.filter(w => sa.has(w)).length;
  return shared / Math.min(a.length, b.length) >= 0.6;
}
const key = (bizId: string) => `fw_tally_confirmed:${bizId}`;
export const confirmedTallyCompany = (bizId: string) => { try { return localStorage.getItem(key(bizId)); } catch { return null; } };
export const rememberTallyCompany = (bizId: string, company: string) => { try { localStorage.setItem(key(bizId), company); } catch { /* */ } };
