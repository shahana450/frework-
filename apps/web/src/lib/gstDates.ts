// GST due dates and late fee — pure functions (Utilities, tests).
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const dayDiff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

export type DueRow = { date: string; what: string; who: string; tag: "GST" | "TDS" | "Income tax" | "Payroll" };
export function dueDates(year: number, month: number): DueRow[] {   // month 1-12; dates falling in that month
  const d = (day: number) => `${year}-${pad(month)}-${pad(day)}`;
  const prev = MON[(month + 10) % 12];
  const q = [1, 4, 7, 10].includes(month), qEnd = { 1: "Oct–Dec", 4: "Jan–Mar", 7: "Apr–Jun", 10: "Jul–Sep" }[month as 1 | 4 | 7 | 10];
  const rows: DueRow[] = [
    { date: month === 4 ? d(30) : d(7), what: `TDS / TCS deposit for ${prev}`, who: "Anyone who deducted TDS", tag: "TDS" },
    { date: d(10), what: `GSTR-7 (TDS) and GSTR-8 (TCS) for ${prev}`, who: "Govt. deductors, e-commerce operators", tag: "GST" },
    { date: d(11), what: `GSTR-1 for ${prev}`, who: "Monthly filers", tag: "GST" },
    { date: d(15), what: `PF and ESI for ${prev}`, who: "Employers", tag: "Payroll" },
    { date: d(20), what: `GSTR-3B for ${prev}`, who: "Monthly filers", tag: "GST" },
  ];
  if (q) rows.push(
    { date: d(13), what: `GSTR-1 for ${qEnd}`, who: "Quarterly (QRMP) filers", tag: "GST" },
    { date: d(18), what: `CMP-08 for ${qEnd}`, who: "Composition dealers", tag: "GST" },
    { date: d(22), what: `GSTR-3B for ${qEnd}`, who: "QRMP, category X states (incl. Kerala, Karnataka, TN, Maharashtra, Gujarat…)", tag: "GST" },
    { date: d(24), what: `GSTR-3B for ${qEnd}`, who: "QRMP, other states and UTs", tag: "GST" },
  ); else rows.push(
    { date: d(13), what: `IFF (optional) for ${prev}`, who: "Quarterly (QRMP) filers", tag: "GST" },
    { date: d(25), what: `PMT-06 GST payment for ${prev}`, who: "Quarterly (QRMP) filers", tag: "GST" },
  );
  const tdsRet: Record<number, string> = { 7: "Apr–Jun", 10: "Jul–Sep", 1: "Oct–Dec", 5: "Jan–Mar" };
  if (tdsRet[month]) rows.push({ date: d(31), what: `TDS returns 24Q / 26Q for ${tdsRet[month]}`, who: "Anyone who deducted TDS", tag: "TDS" });
  const adv: Record<number, string> = { 6: "15%", 9: "45%", 12: "75%", 3: "100%" };
  if (adv[month]) rows.push({ date: d(15), what: `Advance tax instalment (${adv[month]} of the year's tax)`, who: "Tax over ₹10,000 for the year", tag: "Income tax" });
  if (month === 7) rows.push({ date: d(31), what: "Income-tax return (no audit)", who: "Individuals, firms not under audit", tag: "Income tax" });
  if (month === 9) rows.push({ date: d(30), what: "Tax audit report (Form 3CA/3CB-3CD)", who: "Businesses under tax audit", tag: "Income tax" });
  if (month === 10) rows.push({ date: d(31), what: "Income-tax return (audit cases)", who: "Companies, audited businesses", tag: "Income tax" });
  if (month === 12) rows.push({ date: d(31), what: "GSTR-9 / GSTR-9C annual return for last FY", who: "Turnover over ₹2 crore (9C over ₹5 crore)", tag: "GST" });
  if (month === 4) rows.push({ date: d(30), what: "GSTR-4 annual return for last FY", who: "Composition dealers", tag: "GST" });
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

export function lateFee(o: { due: string; filed: string; nil: boolean; turnover: "small" | "mid" | "large"; tax: number; igstOnly: boolean }) {
  const days = Math.max(0, dayDiff(o.due, o.filed));
  const perDay = o.nil ? 20 : 50;                                   // CGST + SGST together (IGST-only: same total as IGST)
  const cap = o.nil ? 500 : { small: 2000, mid: 5000, large: 10000 }[o.turnover];
  const fee = Math.min(days * perDay, cap);
  const interest = Math.round(o.tax * 0.18 * days / 365);
  return { days, fee, cap, interest, split: o.igstOnly ? { igst: fee } : { cgst: fee / 2, sgst: fee / 2 } };
}

