// The WhatsApp message to a supplier whose invoices are missing from GSTR-2B.
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const d = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** One message per supplier listing each invoice missing from 2B. Exported for tests. */
export function chaseText(business: string, supplier: string, month: string, docs: { docNo: string; date: string; taxable: number; tax: number }[]): string {
  const m = new Date(month + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const list = docs.slice(0, 10).map(x => `• Invoice ${x.docNo || "(no number)"} dated ${d(x.date)} — taxable ${inr(x.taxable)}, GST ${inr(x.tax)}`).join("\n");
  const total = docs.reduce((s, x) => s + x.tax, 0);
  return `Dear ${supplier},\n\nThese invoices from you are not showing in our GSTR-2B for ${m}:\n${list}${docs.length > 10 ? `\n…and ${docs.length - 10} more` : ""}\n\nGST of ${inr(total)} is held up for us. Please include them in your GSTR-1 (or correct our GSTIN / invoice details if they were reported wrongly) and let us know.\n\nThank you,\n${business}`;
}


