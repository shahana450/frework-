// GSTR-3B input tax credit chosen from GSTR-2B, invoice by invoice: what is claimed this month, and what is carried
// forward (not chosen) to be offered again next month. Set-off of the claimed credit uses lib/gstReturns.setOff.
import type { TwoBDoc } from "./itcMatch";
import type { Tax } from "./gstReturns";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A stable key for a 2B document (supplier GSTIN + number + date), to remember claims across months. */
export const docKey = (d: Pick<TwoBDoc, "gstin" | "docNo" | "date" | "note">) =>
  `${String(d.gstin).toUpperCase()}|${(d.note ? "CN:" : "") + String(d.docNo).toUpperCase().replace(/\s+/g, "")}|${d.date}`;

/** Total tax of the chosen documents; supplier credit notes reduce it. */
export function itcOf(docs: Pick<TwoBDoc, "igst" | "cgst" | "sgst" | "cess" | "note">[]): Tax {
  const t = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  for (const d of docs) { const s = d.note ? -1 : 1; t.igst += s * d.igst; t.cgst += s * d.cgst; t.sgst += s * d.sgst; t.cess += s * d.cess; }
  return { igst: r2(t.igst), cgst: r2(t.cgst), sgst: r2(t.sgst), cess: r2(t.cess) };
}

export type ClaimRow = TwoBDoc & { key: string; firstPeriod: string; status: "claimed" | "deferred" | "ineligible" | "new"; claimedPeriod: string | null };

/**
 * The list for one month: this month's 2B, plus invoices carried forward from earlier months (deferred), plus anything
 * already claimed in this month. Default ticks: what was saved for this month, else every eligible non-RCM invoice.
 */
export function claimList(month: string, twoB: TwoBDoc[], saved: { doc_key: string; status: string; first_period: string; claimed_period: string | null; gstin: string | null; supplier: string | null; doc_no: string | null; doc_date: string | null; is_note: boolean; rcm: boolean; taxable: number; igst: number; cgst: number; sgst: number; cess: number }[]): { rows: ClaimRow[]; ticked: Set<string> } {
  const byKey = new Map(saved.map(s => [s.doc_key, s]));
  const rows: ClaimRow[] = [];
  const seen = new Set<string>();
  for (const d of twoB) {
    const key = docKey(d);
    if (seen.has(key)) continue; seen.add(key);
    const s = byKey.get(key);
    if (s && s.status === "claimed" && s.claimed_period && s.claimed_period !== month) continue;   // claimed in another month
    rows.push({ ...d, key, firstPeriod: s?.first_period ?? month, status: (s?.status as ClaimRow["status"]) ?? "new", claimedPeriod: s?.claimed_period ?? null });
  }
  for (const s of saved) {
    if (seen.has(s.doc_key)) continue;
    const carried = s.status === "deferred" && s.first_period < month;
    const here = s.status === "claimed" && s.claimed_period === month;
    if (!carried && !here) continue;
    seen.add(s.doc_key);
    rows.push({ gstin: s.gstin ?? "", supplier: s.supplier ?? "", docNo: s.doc_no ?? "", date: s.doc_date ?? "", taxable: Number(s.taxable), value: 0, note: s.is_note, rcm: s.rcm, itcAvailable: true,
      igst: Number(s.igst), cgst: Number(s.cgst), sgst: Number(s.sgst), cess: Number(s.cess), key: s.doc_key, firstPeriod: s.first_period, status: s.status as ClaimRow["status"], claimedPeriod: s.claimed_period });
  }
  const anySaved = rows.some(r => r.status === "claimed" && r.claimedPeriod === month);
  const ticked = new Set(rows.filter(r => anySaved ? r.status === "claimed" && r.claimedPeriod === month : r.itcAvailable && !r.rcm && r.status !== "ineligible").map(r => r.key));
  return { rows, ticked };
}
