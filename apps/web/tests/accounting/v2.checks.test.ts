// Checks: cash rules, personal spends, price rises, depreciation, gaps; ITR computation; staff claims; supplier chaser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cashEntryWarnings, cashFindings, personalFindings, priceFindings, depreciationProposals, recurringGaps } from "../../src/lib/checks";
import { taxFor, compute, entityOf } from "../../src/lib/itrPack";
import { claimLines, CLAIMS_LEDGER } from "../../src/lib/staffClaim";
import { chaseText } from "../../src/lib/supplierChase";

const A = [
  { id: "cash", name: "Cash", type: "asset", sub_type: "cash" }, { id: "bank", name: "HDFC Bank", type: "asset", sub_type: "bank" },
  { id: "rent", name: "Rent", type: "expense", sub_type: null }, { id: "sch", name: "School Fees", type: "expense", sub_type: null },
  { id: "ravi", name: "Ravi Traders", type: "liability", sub_type: "trade_payables" }, { id: "cust", name: "Anand", type: "asset", sub_type: "trade_receivables" },
  { id: "loan", name: "Unsecured Loan from Ali", type: "liability", sub_type: null }, { id: "comp", name: "Computer", type: "asset", sub_type: "fixed_asset" },
];
const j = (id: string, date: string, lines: [string, number, number][], party: string | null = null, narration = "") => ({ id, date, entry_no: id, narration, type: "journal", party_name: party, lines: lines.map(([account_id, dr, cr]) => ({ account_id, dr, cr })) });

test("cash rules: entry-time warnings and yearly findings", () => {
  assert.match(cashEntryWarnings([{ name: "Rent", type: "expense", sub_type: null, dr: 15000, cr: 0 }, { name: "Cash", type: "asset", sub_type: "cash", dr: 0, cr: 15000 }])[0], /40A\(3\)/);
  assert.equal(cashEntryWarnings([{ name: "Rent", type: "expense", sub_type: null, dr: 9000, cr: 0 }, { name: "Cash", type: "asset", sub_type: "cash", dr: 0, cr: 9000 }]).length, 0);
  assert.match(cashEntryWarnings([{ name: "Cash", type: "asset", sub_type: "cash", dr: 250000, cr: 0 }, { name: "Sales", type: "income", sub_type: null, dr: 0, cr: 250000 }])[0], /269ST/);
  assert.equal(cashEntryWarnings([{ name: "HDFC Bank", type: "asset", sub_type: "bank", dr: 50000, cr: 0 }, { name: "Cash", type: "asset", sub_type: "cash", dr: 0, cr: 50000 }]).length, 0);
  const f = cashFindings(A, [
    j("J1", "2026-06-01", [["ravi", 6000, 0], ["cash", 0, 6000]], "Ravi Traders"), j("J2", "2026-06-01", [["ravi", 6000, 0], ["cash", 0, 6000]], "Ravi Traders"),
    j("J3", "2026-06-02", [["cash", 30000, 0], ["loan", 0, 30000]], "Ali"), j("J4", "2026-06-03", [["bank", 90000, 0], ["cash", 0, 90000]]),
  ], "2026-04-01", "2027-03-31");
  assert.deepEqual(f.map(x => [x.rule, x.amount]), [["269SS/269T", 30000], ["40A(3)", 12000]].sort((a, b) => (b[1] as number) - (a[1] as number)));
});

test("personal spends, price rises, depreciation and missing months", () => {
  const p = personalFindings(A, [j("J5", "2026-07-01", [["sch", 25000, 0], ["bank", 0, 25000]], null, "son's school fees")], "2026-04-01", "2027-03-31");
  assert.equal(p.length, 1); assert.equal(p[0].accountId, "sch");
  const pr = priceFindings([{ date: "2026-05-01", party: "A", items: [{ desc: "Cement 50kg", qty: 10, rate: 400 }] }, { date: "2026-06-01", party: "B", items: [{ desc: "cement 50 kg", qty: 10, rate: 440 }] }]);
  assert.equal(pr.length, 1); assert.equal(pr[0].pct, 10);
  const dep = depreciationProposals(A, [j("J6", "2025-05-01", [["comp", 100000, 0], ["bank", 0, 100000]]), j("J7", "2027-01-10", [["comp", 50000, 0], ["bank", 0, 50000]])], "2026-04-01", "2027-03-31");
  assert.equal(dep[0].amount, Math.round(100000 * 0.4 + 50000 * 0.2));
  const months = ["04", "05", "06", "08", "09"].map((m, i) => j(`R${i}`, `2026-${m}-05`, [["rent", 20000, 0], ["bank", 0, 20000]]));
  const g = recurringGaps(A, months, "2026-04-01", "2026-09-30");
  assert.deepEqual(g[0].missing, ["2026-07"]); assert.equal(g[0].average, 20000);
});

test("ITR computation and tax", () => {
  assert.equal(entityOf("private_limited", "X Pvt Ltd"), "company"); assert.equal(entityOf("llp", "Y LLP"), "firm"); assert.equal(entityOf("proprietorship", "Z Stores"), "individual");
  assert.equal(taxFor("individual", 1100000).tax, 0);
  assert.equal(taxFor("firm", 1000000).tax, Math.round(1000000 * 0.3 * 1.04));
  const c = compute("firm", 500000, 12000, 30000, 20000, 25000, 0, 10000, 0);
  assert.equal(c.taxable, 500000 + 12000 + 30000 + 20000 - 25000); assert.equal(c.payable, c.tax - 10000);
});

test("staff claim is owed to staff, supplier chase message lists invoices", () => {
  const lines = claimLines({ lines: [{ account: "Courier Charges", debit: 450, credit: 0, confidence: 1, is_new_account: false, suggested_type: "expense" }, { account: "Cash", debit: 0, credit: 450, confidence: 1, is_new_account: false, suggested_type: "asset" }] } as never);
  assert.deepEqual(lines.map(l => [l.account, l.dr, l.cr]), [["Courier Charges", 450, 0], [CLAIMS_LEDGER, 0, 450]]);
  const t = chaseText("Nobexe", "Ravi Traders", "2026-09", [{ docNo: "552", date: "2026-09-03", taxable: 50000, tax: 6000 }]);
  assert.match(t, /Invoice 552/); assert.match(t, /GSTR-1/); assert.match(t, /₹6,000/);
});
