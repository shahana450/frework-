// ITR-ready pack: the income-tax computation a CA starts from — net profit per books, the usual add-backs
// (cash payments s.40A(3), unpaid statutory dues s.43B, book depreciation), income-tax depreciation, tax at the rate
// for the kind of business, and the TDS / advance tax already paid. A guide for the CA, not a filed return.
import { sec } from "./itAct";
export type Entity = "company" | "firm" | "individual";

export function entityOf(businessType: string | null | undefined, name: string): Entity {
  const t = `${businessType ?? ""} ${name}`.toLowerCase();
  if (/private|pvt|limited|ltd|opc|company/.test(t)) return "company";
  if (/partner|llp|firm/.test(t)) return "firm";
  return "individual";
}

/** Tax (with 4% cess) under the new regime: companies 22% (s.115BAA) + 10% surcharge, firms/LLPs 30%, individuals FY 2025-26 slabs with the s.87A rebate up to ₹12 lakh. */
export function taxFor(entity: Entity, income: number, fyStart = "2026-04-01"): { tax: number; basis: string } {
  const inc = Math.max(0, Math.round(income));
  if (entity === "company") return { tax: Math.round(inc * 0.22 * 1.1 * 1.04), basis: `22% (${sec("115BAA", fyStart)}) + 10% surcharge + 4% cess` };
  if (entity === "firm") return { tax: Math.round(inc * 0.30 * (inc > 1e7 ? 1.12 : 1) * 1.04), basis: `30%${inc > 1e7 ? " + 12% surcharge" : ""} + 4% cess` };
  const slabs: [number, number][] = [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]];
  let tax = 0, prev = 0;
  for (const [cap, rate] of slabs) { if (inc > prev) tax += (Math.min(inc, cap) - prev) * rate; prev = cap; }
  if (inc <= 1200000) tax = 0;   // s.87A rebate
  return { tax: Math.round(tax * 1.04), basis: `New regime slabs + 4% cess; rebate ${sec("87A", fyStart)} up to ₹12 lakh. Other income of the owner is not included.` };
}

export type Computation = {
  netProfit: number; addBacks: { label: string; amount: number }[]; deductions: { label: string; amount: number }[];
  taxable: number; tax: number; basis: string; tdsCredit: number; advanceTax: number; payable: number;
};

export function compute(entity: Entity, netProfit: number, cash40A3: number, unpaid43B: number, bookDep: number, itDep: number, personal: number, tdsCredit: number, advanceTax: number, fyStart = "2026-04-01"): Computation {
  const addBacks = [
    { label: "Depreciation as per books", amount: bookDep },
    { label: `Cash payments over ₹10,000 a day to one party (${sec("40A(3)", fyStart)})`, amount: cash40A3 },
    { label: `Statutory dues unpaid at year end (${sec("43B", fyStart)}) — add back only if not paid by the return due date`, amount: unpaid43B },
    { label: "Possible personal expenses (review; move to drawings if personal)", amount: personal },
  ].filter(x => x.amount > 0);
  const deductions = [{ label: "Depreciation as per Income-tax Act (WDV)", amount: itDep }].filter(x => x.amount > 0);
  const taxable = Math.max(0, Math.round(netProfit + addBacks.reduce((s, x) => s + x.amount, 0) - deductions.reduce((s, x) => s + x.amount, 0)));
  const t = taxFor(entity, taxable, fyStart);
  return { netProfit: Math.round(netProfit), addBacks, deductions, taxable, tax: t.tax, basis: t.basis, tdsCredit: Math.round(tdsCredit), advanceTax: Math.round(advanceTax), payable: Math.round(t.tax - tdsCredit - advanceTax) };
}
