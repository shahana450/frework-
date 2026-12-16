// Penalty clock, "Can I afford it?", UPI references and the loan pack's figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { penaltyFor } from "../../src/lib/penaltyClock";
import { affordAmount, forecast, verdict } from "../../src/lib/affordCheck";
import { upiRef, ledgerForUpiRef, upiPayLink } from "../../src/lib/upiRef";
import { yearFigures, project, ratios } from "../../src/lib/loanPack";

test("penalty clock in rupees", () => {
  const due = penaltyFor({ kind: "gst", title: "GSTR-3B & GST payment", amount: 42000, daysLeft: 3 })!;
  assert.match(due.text, /₹50 a day/); assert.match(due.text, /18% interest on ₹42,000/);
  const late = penaltyFor({ kind: "gst", title: "GSTR-3B & GST payment", amount: 42000, daysLeft: -9 })!;
  assert.equal(Math.round(late.sofar), Math.round(450 + 42000 * 0.18 / 365 * 9));
  assert.equal(penaltyFor({ kind: "gst", title: "GSTR-3B", amount: 1000, daysLeft: -2, filed: { on: null } }), null);
  assert.match(penaltyFor({ kind: "tds", title: "TDS return", amount: 3000, daysLeft: -30 })!.text, /₹200 a day/);
});

test("afford questions and the forecast", () => {
  assert.equal(affordAmount("Can I buy 2 lakh of stock now?"), 200000);
  assert.equal(affordAmount("can i afford ₹1.5 crore machine"), 15000000);
  assert.equal(affordAmount("should I spend 50k on ads"), 50000);
  assert.equal(affordAmount("paid 50000 rent"), null);
  const ok = forecast(500000, 100000, "2026-12-16", 10000, 9000, []);
  assert.match(verdict(ok, "2026-12-16").title, /Yes/);
  const wait = forecast(250000, 200000, "2026-12-16", 20000, 5000, [{ date: "2026-12-20", amount: 120000, what: "GSTR-3B" }]);
  const v = verdict(wait, "2026-12-16");
  assert.ok(wait.low.bal < 0); assert.ok(wait.waitDays && wait.waitDays > 0); assert.match(v.title, /wait/i);
});

test("UPI reference finds the customer in a bank narration", () => {
  const ref = upiRef("biz-1", "Ravi Traders");
  assert.match(ref, /^FB[0-9A-Z]{6}$/);
  assert.equal(upiRef("biz-1", " ravi traders "), ref);
  assert.equal(ledgerForUpiRef("biz-1", `UPI/412233/${ref}INV12/okaxis`, ["Sales", "Ravi Traders", "Anand"]), "Ravi Traders");
  assert.equal(ledgerForUpiRef("biz-2", `UPI/412233/${ref}`, ["Ravi Traders"]), null);
  assert.match(upiPayLink("shop@okhdfc", "My Shop", 1200, ref, "INV-1"), new RegExp(`tn=${ref}`));
});

test("loan pack figures and ratios", () => {
  const r = (name: string, group: string, balance: number, sub_type: string | null = null) => ({ id: name, name, group, periodDr: 0, periodCr: 0, balance, dr: 0, cr: 0, sub_type }) as never;
  const y = yearFigures([r("Sales", "sales", -1000000), r("Purchases", "purchase", 600000), r("Rent", "indirect_expense", 100000), r("Interest on loan", "indirect_expense", 20000),
    r("Depreciation", "indirect_expense", 30000), r("HDFC Bank", "current_asset", 150000, "bank"), r("Debtors", "current_asset", 200000, "trade_receivables"),
    r("Capital", "capital", -300000), r("Term Loan", "loan", -100000), r("Creditors", "current_liability", -80000, "trade_payables")], 0.3);
  assert.equal(y.pbt, 250000); assert.equal(y.pat, 175000); assert.equal(y.interest, 20000); assert.equal(y.depreciation, 30000);
  assert.equal(y.receivables, 200000); assert.equal(y.termLoans, 100000);
  const p = project(y, 0.1, 0.3); assert.equal(p.sales, 1100000);
  const k = ratios(y); assert.ok((k.currentRatio ?? 0) > 1); assert.ok((k.dscr ?? 0) > 1);
});
