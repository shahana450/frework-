// GSTR-1 computation template: the sheet a CA keeps (B2B invoice-wise by rate, B2C state-wise by rate, credit notes)
// turned into GSTR-1 documents, so GSTR-1 can be made straight from it ("template mode").
import { stateCode, GSTIN_RE, type Doc, type Item } from "./gstr1";

export type TemplateRow = {
  section: "B2B" | "B2C" | "CN";
  no?: string; party?: string; gstin?: string; date?: string;   // date YYYY-MM-DD
  value?: number; rate: number; taxable: number; igst?: number; cgst?: number; sgst?: number; state?: string; hsn?: string;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[,₹\s]|Dr|Cr/gi, "")); return Number.isFinite(n) ? n : 0; };

/** Turn rows (one per invoice per rate) into GSTR-1 documents. B2C rows become one summary document each. */
export function docsFromTemplate(rows: TemplateRow[], month: string, homeState: string | null, hsnByRate: Record<string, string> = {}): { docs: Doc[]; problems: string[] } {
  const problems: string[] = [];
  const home = stateCode(homeState);
  const byInv = new Map<string, Doc>();
  const docs: Doc[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const rate = num(r.rate), taxable = num(r.taxable);
    if (!taxable && !num(r.igst) && !num(r.cgst)) return;
    const pos = stateCode(r.state ?? "") ?? (r.gstin && GSTIN_RE.test(r.gstin.toUpperCase()) ? r.gstin.slice(0, 2) : home);
    const inter = !!pos && !!home && pos !== home;
    // Tax as given, else worked out from the rate (IGST for another state, CGST + SGST for your own)
    const igst = r.igst != null && String(r.igst) !== "" ? num(r.igst) : inter ? r2(taxable * rate / 100) : 0;
    const cgst = r.cgst != null && String(r.cgst) !== "" ? num(r.cgst) : inter ? 0 : r2(taxable * rate / 200);
    const sgst = r.sgst != null && String(r.sgst) !== "" ? num(r.sgst) : inter ? 0 : r2(taxable * rate / 200);
    const hsn = String(r.hsn ?? "").replace(/\D/g, "") || String(hsnByRate[String(rate)] ?? "").replace(/\D/g, "");
    const item: Item = { rate, taxable: r2(taxable), igst: r2(igst), cgst: r2(cgst), sgst: r2(sgst), cess: 0, hsn: /^\d{4,8}$/.test(hsn) ? hsn : null, desc: rate ? `Supplies @${rate}%` : null, uqc: "OTH", qty: 0 };
    if (r.section === "B2C") {
      docs.push({ kind: "invoice", no: `B2C-${pos ?? "XX"}-${rate}`, date: `${month}-01`, party: null, gstin: null, partyState: null, pos, value: r2(taxable + igst + cgst + sgst), items: [item], derived: false });
      return;
    }
    const no = String(r.no ?? "").trim();
    if (!no) { problems.push(`Row ${line}: invoice number missing.`); return; }
    const g = String(r.gstin ?? "").toUpperCase().replace(/\s/g, "");
    if (r.section === "B2B" && !GSTIN_RE.test(g)) problems.push(`Row ${line} (${no}): GSTIN "${g || "blank"}" is not valid — it will be reported as B2C.`);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") ? r.date! : `${month}-01`;
    if (date.slice(0, 7) !== month) problems.push(`Row ${line} (${no}): dated ${date}, outside ${month}.`);
    const key = `${r.section}|${no}`;
    const d = byInv.get(key) ?? { kind: r.section === "CN" ? "credit_note" as const : "invoice" as const, no, date, party: r.party ?? null, gstin: GSTIN_RE.test(g) ? g : null, partyState: null, pos, value: num(r.value), items: [], derived: false };
    d.items.push(item);
    if (!num(r.value)) d.value = r2(d.items.reduce((s, x) => s + x.taxable + x.igst + x.cgst + x.sgst, 0));
    byInv.set(key, d);
  });
  return { docs: [...docs, ...byInv.values()], problems };
}
