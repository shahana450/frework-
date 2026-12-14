// Indian income-tax maths for the Utilities page: individuals (resident), old vs new regime, advance tax and
// interest u/s 234C, HRA exemption, GST and EMI. Pure functions, no business data.
// Rates: FY 2025-26 (Finance Act 2025); FY 2026-27 uses the same slabs (the Income-tax Act 2025 kept them).

export type Regime = "new" | "old";
export type AgeBand = "below60" | "60to80" | "above80";

export type TaxInput = {
  regime: Regime;
  age: AgeBand;
  salary: number;            // gross salary (before standard deduction and exemptions)
  hraExempt: number;         // old regime only
  otherExempt: number;       // e.g. LTA, old regime only
  professionalTax: number;   // old regime only
  houseProperty: number;     // income from house property (negative = loss on a let-out or interest on self-occupied)
  business: number;          // business / profession income (incl. 44AD/44ADA presumptive figure)
  otherIncome: number;       // interest, family pension, etc. (slab rates)
  stcg111A: number;          // listed equity short-term gains (20%)
  ltcg112A: number;          // listed equity long-term gains (12.5% above 1.25 lakh)
  otherLtcg: number;         // other long-term gains (12.5%)
  ded80C: number; ded80D: number; ded80CCD1B: number; ded80CCD2: number; ded80TTA: number; dedOther: number;
};

export const EMPTY_TAX: TaxInput = {
  regime: "new", age: "below60", salary: 0, hraExempt: 0, otherExempt: 0, professionalTax: 0, houseProperty: 0, business: 0,
  otherIncome: 0, stcg111A: 0, ltcg112A: 0, otherLtcg: 0, ded80C: 0, ded80D: 0, ded80CCD1B: 0, ded80CCD2: 0, ded80TTA: 0, dedOther: 0,
};

export type TaxResult = {
  regime: Regime;
  grossTotal: number; deductions: number; taxableIncome: number; normalIncome: number;
  slabTax: number; specialTax: number; rebate: number; surcharge: number; cess: number; total: number;
  effectiveRate: number; steps: { label: string; amount: number }[];
};

const NEW_SLABS: [number, number][] = [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]];
const oldSlabs = (age: AgeBand): [number, number][] => {
  const nil = age === "above80" ? 500000 : age === "60to80" ? 300000 : 250000;
  return [[nil, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]].filter(([upto]) => upto > nil || upto === nil) as [number, number][];
};

export function slabTax(income: number, slabs: [number, number][]): number {
  let tax = 0, lower = 0;
  for (const [upto, rate] of slabs) {
    if (income <= lower) break;
    tax += (Math.min(income, upto) - lower) * rate;
    lower = upto;
  }
  return tax;
}

const pos = (n: number) => Math.max(0, n || 0);
const r0 = (n: number) => Math.round(n);

/** Surcharge on the whole tax, with marginal relief at each threshold. New regime is capped at 25%. */
function surchargeFor(income: number, taxBefore: number, taxAt: (inc: number) => number, regime: Regime, specialShare: number): number {
  const steps: [number, number][] = [[5000000, 0.10], [10000000, 0.15], [20000000, 0.25], [50000000, regime === "new" ? 0.25 : 0.37]];
  let rate = 0, threshold = 0;
  for (const [t, r] of steps) if (income > t) { rate = r; threshold = t; }
  if (!rate) return 0;
  // Surcharge on 111A/112A gains is capped at 15%
  const capped = Math.min(rate, 0.15);
  let sc = taxBefore * (1 - specialShare) * rate + taxBefore * specialShare * capped;
  // Marginal relief: tax + surcharge may not exceed the tax at the threshold (with its surcharge) + income over it
  const prevRate = steps.filter(([t]) => t < threshold).pop()?.[1] ?? 0;
  const atThreshold = taxAt(threshold) * (1 + prevRate);
  const maxTotal = atThreshold + (income - threshold);
  if (taxBefore + sc > maxTotal) sc = Math.max(0, maxTotal - taxBefore);
  return sc;
}

export function computeTax(i: TaxInput): TaxResult {
  const isNew = i.regime === "new";
  const stdDed = pos(i.salary) > 0 ? Math.min(pos(i.salary), isNew ? 75000 : 50000) : 0;
  const salaryIncome = pos(i.salary) - stdDed - (isNew ? 0 : pos(i.hraExempt) + pos(i.otherExempt) + pos(i.professionalTax));
  // Loss from house property can be set off against other income only up to 2 lakh (old regime); new regime: not at all
  const hp = i.houseProperty < 0 ? (isNew ? 0 : Math.max(i.houseProperty, -200000)) : i.houseProperty;
  const normalGross = Math.max(0, salaryIncome) + hp + (i.business || 0) + pos(i.otherIncome);
  const special = pos(i.stcg111A) + pos(i.ltcg112A) + pos(i.otherLtcg);
  const grossTotal = Math.max(0, normalGross) + special;

  const deductions = isNew
    ? Math.min(pos(i.ded80CCD2), Math.max(0, normalGross))
    : Math.min(Math.max(0, normalGross),
        Math.min(pos(i.ded80C), 150000) + pos(i.ded80D) + Math.min(pos(i.ded80CCD1B), 50000) + pos(i.ded80CCD2)
        + Math.min(pos(i.ded80TTA), i.age === "below60" ? 10000 : 50000) + pos(i.dedOther));
  const normalIncome = Math.max(0, normalGross - deductions);
  const taxableIncome = normalIncome + special;

  const slabs = isNew ? NEW_SLABS : oldSlabs(i.age);
  // Basic exemption not used by normal income is used against the special-rate gains first
  const nil = slabs[0][0];
  const unused = Math.max(0, nil - normalIncome);
  let left = unused;
  const use = (amt: number) => { const u = Math.min(left, amt); left -= u; return amt - u; };
  const stcg = use(pos(i.stcg111A));
  const ltcgEq = Math.max(0, use(pos(i.ltcg112A)) - 125000);
  const ltcgOther = use(pos(i.otherLtcg));
  const specialTax = stcg * 0.20 + ltcgEq * 0.125 + ltcgOther * 0.125;
  const normalTax = slabTax(normalIncome, slabs);

  // Rebate u/s 87A. New: income up to 12 lakh → up to 60,000 (not on 111A/112A gains), with marginal relief above.
  // Old: income up to 5 lakh → up to 12,500.
  let rebate = 0;
  if (isNew) {
    const incForRebate = taxableIncome;
    if (incForRebate <= 1200000) rebate = Math.min(normalTax + ltcgOther * 0.125, 60000);
    else {
      const excess = incForRebate - 1200000;
      const t = normalTax + ltcgOther * 0.125;
      if (t > excess) rebate = t - excess;   // marginal relief: tax never exceeds the income above 12 lakh
    }
  } else if (taxableIncome <= 500000) rebate = Math.min(normalTax + specialTax, 12500);

  const before = Math.max(0, normalTax + specialTax - rebate);
  const taxAt = (inc: number) => slabTax(Math.max(0, inc - special), slabs) + specialTax;
  const specialShare = before > 0 ? Math.min(1, (stcg * 0.20 + ltcgEq * 0.125) / before) : 0;
  const surcharge = surchargeFor(taxableIncome, before, taxAt, i.regime, specialShare);
  const cess = (before + surcharge) * 0.04;
  const total = r0((before + surcharge + cess) / 10) * 10;   // tax is rounded to the nearest ten rupees (s. 288B)

  const steps = [
    { label: "Gross total income", amount: r0(grossTotal) },
    ...(stdDed ? [{ label: `Standard deduction${isNew ? "" : " and exemptions"}`, amount: -r0(pos(i.salary) - Math.max(0, salaryIncome)) }] : []),
    { label: "Deductions (Chapter VI-A)", amount: -r0(deductions) },
    { label: "Taxable income", amount: r0(taxableIncome) },
    { label: "Tax at slab rates", amount: r0(normalTax) },
    ...(specialTax ? [{ label: "Tax on capital gains (special rates)", amount: r0(specialTax) }] : []),
    ...(rebate ? [{ label: "Rebate u/s 87A", amount: -r0(rebate) }] : []),
    ...(surcharge ? [{ label: "Surcharge", amount: r0(surcharge) }] : []),
    { label: "Health & education cess (4%)", amount: r0(cess) },
    { label: "Total tax", amount: total },
  ].map(s => ({ ...s, amount: s.amount || 0 }));   // no "-0"
  return { regime: i.regime, grossTotal: r0(grossTotal), deductions: r0(deductions), taxableIncome: r0(taxableIncome), normalIncome: r0(normalIncome),
    slabTax: r0(normalTax), specialTax: r0(specialTax), rebate: r0(rebate), surcharge: r0(surcharge), cess: r0(cess), total,
    effectiveRate: grossTotal > 0 ? total / grossTotal : 0, steps };
}

// ── Advance tax ──────────────────────────────────────────────────────────────────────────────────────────
export type Instalment = { due: string; cumPct: number; due_amount: number; paid: number; shortfall: number; interest: number };
/**
 * Advance-tax schedule for an estimated net tax (after TDS/TCS), with interest u/s 234C on shortfalls
 * (1% a month: 3 months for the first three instalments, 1 month for March). Presumptive (44AD/44ADA): all by 15 March.
 */
export function advanceTax(netTax: number, paidCum: number[], fy: number, presumptive: boolean): { applies: boolean; rows: Instalment[]; interest234C: number } {
  const y = fy, y1 = fy + 1;
  const plan: [string, number, number][] = presumptive
    ? [[`15 Mar ${y1}`, 1, 1]]
    : [[`15 Jun ${y}`, 0.15, 3], [`15 Sep ${y}`, 0.45, 3], [`15 Dec ${y}`, 0.75, 3], [`15 Mar ${y1}`, 1, 1]];
  const applies = netTax >= 10000;
  const rows = plan.map(([due, pct, months], k) => {
    const dueAmt = r0(netTax * pct);
    const paid = pos(paidCum[k] ?? 0);
    // No interest if 12% / 36% was paid by June / September
    const safe = !presumptive && ((k === 0 && paid >= netTax * 0.12) || (k === 1 && paid >= netTax * 0.36));
    const short = applies && !safe ? Math.max(0, dueAmt - paid) : 0;
    const shortRounded = Math.floor(short / 100) * 100;   // interest is on the shortfall rounded down to hundreds
    return { due, cumPct: pct, due_amount: dueAmt, paid, shortfall: r0(short), interest: r0(shortRounded * 0.01 * months) };
  });
  return { applies, rows, interest234C: rows.reduce((s, r) => s + r.interest, 0) };
}

// ── HRA exemption (s. 10(13A)) ───────────────────────────────────────────────────────────────────────────
export function hraExemption(basicDa: number, hra: number, rent: number, metro: boolean) {
  const a = pos(hra), b = Math.max(0, pos(rent) - 0.1 * pos(basicDa)), c = pos(basicDa) * (metro ? 0.5 : 0.4);
  const exempt = Math.min(a, b, c);
  return { exempt: r0(exempt), taxable: r0(pos(hra) - exempt), limits: [r0(a), r0(b), r0(c)] as [number, number, number] };
}

// ── GST ──────────────────────────────────────────────────────────────────────────────────────────────────
export function gstSplit(amount: number, rate: number, inclusive: boolean, interState: boolean) {
  const base = inclusive ? amount / (1 + rate / 100) : amount;
  const tax = base * rate / 100;
  return { base: Math.round(base * 100) / 100, tax: Math.round(tax * 100) / 100, total: Math.round((base + tax) * 100) / 100,
    igst: interState ? Math.round(tax * 100) / 100 : 0, cgst: interState ? 0 : Math.round(tax / 2 * 100) / 100, sgst: interState ? 0 : Math.round(tax / 2 * 100) / 100 };
}

// ── EMI ──────────────────────────────────────────────────────────────────────────────────────────────────
export function emi(principal: number, annualRate: number, months: number) {
  const p = pos(principal), n = Math.max(1, Math.round(months)), r = pos(annualRate) / 1200;
  const e = r === 0 ? p / n : p * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
  return { emi: Math.round(e), totalPaid: Math.round(e * n), interest: Math.round(e * n - p) };
}

// ── Amount in words (Indian system) ──────────────────────────────────────────────────────────────────────
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
const three = (n: number) => (n >= 100 ? ONES[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : "") + (n % 100 ? two(n % 100) : "");
export function inWords(amount: number): string {
  if (!isFinite(amount)) return "";
  const neg = amount < 0; amount = Math.abs(amount);
  let rupees = Math.floor(amount); const paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Rupees Zero Only";
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7); rupees %= 1e7;
  if (crore) parts.push((crore >= 1000 ? inWords(crore).replace(/^Rupees |\s*Only$/g, "") : crore >= 100 ? three(crore) : two(crore)) + " Crore");
  const lakh = Math.floor(rupees / 1e5); rupees %= 1e5; if (lakh) parts.push(two(lakh) + " Lakh");
  const th = Math.floor(rupees / 1000); rupees %= 1000; if (th) parts.push(two(th) + " Thousand");
  if (rupees) parts.push(three(rupees));
  const r = parts.join(" ");
  return `${neg ? "Minus " : ""}Rupees ${r || "Zero"}${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}
