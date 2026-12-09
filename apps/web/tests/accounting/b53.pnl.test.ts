import { test } from "node:test";
import assert from "node:assert/strict";
import { pnlFromBalances } from "../../src/lib/finance/pnl";

test("income is credit − debit, expenses debit − credit; gross and net follow", () => {
  const p = pnlFromBalances([
    { group: "sales", dr: 0, cr: 447500 },
    { group: "purchase", dr: 260500, cr: 0 },
    { group: "indirect_expense", dr: 203110, cr: 0 },
  ]);
  assert.equal(p.revenue, 447500);
  assert.equal(p.directCosts, 260500);
  assert.equal(p.grossProfit, 187000);
  assert.equal(p.netProfit, -16110);
});

test("returns and refunds net off on the right side", () => {
  const p = pnlFromBalances([
    { group: "sales", dr: 5000, cr: 100000 },          // sales return 5,000
    { group: "indirect_income", dr: 0, cr: 2000 },
    { group: "indirect_expense", dr: 30000, cr: 1000 }, // refund 1,000
    { group: "capital", dr: 0, cr: 999999 },            // balance-sheet rows are ignored
  ]);
  assert.equal(p.revenue, 95000);
  assert.equal(p.otherIncome, 2000);
  assert.equal(p.totalIncome, 97000);
  assert.equal(p.indirectExpenses, 29000);
  assert.equal(p.netProfit, 68000);
});

test("no direct costs: gross margin is unknown, not 100%", () => {
  const p = pnlFromBalances([{ group: "sales", dr: 0, cr: 1000 }, { group: "indirect_expense", dr: 400, cr: 0 }]);
  assert.equal(p.grossMargin, null);
  assert.equal(p.hasDirectCosts, false);
  assert.equal(p.netMargin, 60);
  assert.equal(pnlFromBalances([{ group: "sales", dr: 0, cr: 1000 }, { group: "purchase", dr: 250, cr: 0 }]).grossMargin, 75);
});
