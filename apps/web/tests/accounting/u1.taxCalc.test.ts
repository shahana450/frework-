// Utilities: income-tax, advance tax, HRA, GST, EMI and amount-in-words maths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTax, EMPTY_TAX, advanceTax, hraExemption, gstSplit, emi, inWords } from "../../src/lib/taxCalc";

test("new regime: salary 12.75 lakh is tax-free after standard deduction and 87A", () => {
  assert.equal(computeTax({ ...EMPTY_TAX, salary: 1275000 }).total, 0);
});

test("new regime: marginal relief just above 12 lakh", () => {
  // taxable 12.25 lakh: slab tax 63,750, relief limits it to 25,000; +4% cess
  assert.equal(computeTax({ ...EMPTY_TAX, salary: 1300000 }).total, 26000);
});

test("new regime: 20 lakh salary", () => {
  // taxable 19.25 lakh: 20k + 40k + 60k + 0.2 × 3.25 lakh = 1,85,000; +4% = 1,92,400
  assert.equal(computeTax({ ...EMPTY_TAX, salary: 2000000 }).total, 192400);
});

test("old regime: 10 lakh salary with 80C", () => {
  // taxable 8 lakh: 12,500 + 60,000 = 72,500; +4% = 75,400
  assert.equal(computeTax({ ...EMPTY_TAX, regime: "old", salary: 1000000, ded80C: 150000 }).total, 75400);
});

test("old regime: rebate up to 5 lakh, senior exemption", () => {
  assert.equal(computeTax({ ...EMPTY_TAX, regime: "old", salary: 550000 }).total, 0);
  // 60-80: nil up to 3 lakh; taxable 6 lakh → 10,000 + 20,000 = 30,000; +4% = 31,200
  assert.equal(computeTax({ ...EMPTY_TAX, regime: "old", age: "60to80", otherIncome: 600000 }).total, 31200);
});

test("equity LTCG: 1.25 lakh exempt, 12.5% above", () => {
  // normal income 20 lakh (new) uses the basic exemption; LTCG 3.25 lakh → 2 lakh × 12.5% = 25,000
  const r = computeTax({ ...EMPTY_TAX, otherIncome: 2000000, ltcg112A: 325000 });
  assert.equal(r.specialTax, 25000);
});

test("advance tax and 234C", () => {
  const a = advanceTax(100000, [10000, 45000, 75000, 100000], 2026, false);
  assert.equal(a.rows[0].due_amount, 15000);
  assert.equal(a.rows[0].interest, 150);   // shortfall 5,000 × 1% × 3
  assert.equal(a.interest234C, 150);
  assert.equal(advanceTax(9000, [0, 0, 0, 0], 2026, false).applies, false);
  assert.equal(advanceTax(50000, [0], 2026, true).rows.length, 1);
});

test("HRA, GST, EMI, words", () => {
  assert.equal(hraExemption(600000, 240000, 300000, true).exempt, 240000);
  assert.equal(hraExemption(600000, 240000, 120000, false).exempt, 60000);
  const g = gstSplit(118, 18, true, false);
  assert.equal(g.base, 100); assert.equal(g.cgst, 9); assert.equal(g.sgst, 9);
  assert.equal(emi(1000000, 0, 10).emi, 100000);
  assert.equal(emi(1000000, 9, 240).emi, 8997);
  assert.equal(inWords(123456789.5), "Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only");
  assert.equal(inWords(100000), "Rupees One Lakh Only");
});

import { lateFee, dueDates } from "../../src/lib/gstDates";
test("GST late fee: 10 days late, ₹50/day, capped; interest 18%", () => {
  const r = lateFee({ due: "2026-11-20", filed: "2026-11-30", nil: false, turnover: "small", tax: 100000, igstOnly: false });
  assert.equal(r.days, 10); assert.equal(r.fee, 500); assert.equal(r.interest, 493);
  assert.equal(lateFee({ due: "2026-01-20", filed: "2026-12-20", nil: true, turnover: "small", tax: 0, igstOnly: false }).fee, 500);
});
test("Due dates for January include GSTR-3B QRMP and TDS return", () => {
  const w = dueDates(2027, 1).map(r => r.what).join("|");
  assert.match(w, /GSTR-3B for Oct–Dec/); assert.match(w, /TDS returns 24Q \/ 26Q for Oct–Dec/);
});
