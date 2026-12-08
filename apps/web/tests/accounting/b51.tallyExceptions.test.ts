import { test } from "node:test";
import assert from "node:assert/strict";
import { findExceptions, stockItemsFrom } from "../../src/lib/tallyExceptions";

const groups = { "Bank Accounts": "Current Assets", "Cash-in-Hand": "Current Assets", "Sundry Debtors": "Current Assets", "Unsecured Loans": "Loans (Liability)", "Office Exp": "Indirect Expenses" };
const L = (name: string, parent: string, closingDr: number, openingDr = 0) => ({ name, parent, opening: -openingDr, closing: -closingDr });   // Tally: debit negative

test("wrong-side balances are flagged by group, right-side ones are not", () => {
  const ex = findExceptions([
    L("Loan from Ravi", "Unsecured Loans", 5000), L("Loan from Asha", "Unsecured Loans", -9000),
    L("Rent", "Office Exp", -1200), L("Power", "Indirect Expenses", 800),
    L("Cash", "Cash-in-Hand", -300), L("HDFC", "Bank Accounts", -100), L("Prepaid Ins", "Current Assets", -50),
    L("GST Payable", "Duties & Taxes", 400), L("Input CGST", "Duties & Taxes", 900), L("Suspense A/c", "Suspense A/c", 10),
    L("Sales", "Sales Accounts", 70), L("Creditors X", "Current Liabilities", 60),
  ], groups, [], "2026-04-01", "2027-03-31");
  const kinds = Object.fromEntries(ex.map(e => [e.ledger, e.kind]));
  assert.equal(kinds["Loan from Ravi"], "loan_debit");
  assert.equal(kinds["Loan from Asha"], undefined);
  assert.equal(kinds["Rent"], "expense_credit");
  assert.equal(kinds["Power"], undefined);
  assert.equal(kinds["Cash"], "cash_negative");
  assert.equal(kinds["HDFC"], "bank_credit");
  assert.equal(kinds["Prepaid Ins"], "current_asset_credit");
  assert.equal(kinds["GST Payable"], "tax_debit");
  assert.equal(kinds["Input CGST"], undefined);
  assert.equal(kinds["Suspense A/c"], "suspense");
  assert.equal(kinds["Sales"], "income_debit");
  assert.equal(kinds["Creditors X"], "liability_debit");
  assert.equal(ex[0].severity, "high");
});

test("cash that dips below zero on a day is caught even when it ends positive", () => {
  const v = (date: string, amt: number, dr: boolean) => ({ date, voucherType: "Payment", voucherNumber: "", narration: "", lines: [{ ledgerName: "Cash", amount: amt, isDeemed: dr }, { ledgerName: "Rent", amount: amt, isDeemed: !dr }] });
  const ex = findExceptions([{ name: "Cash", parent: "Cash-in-Hand", opening: -1000, closing: null }], groups,
    [v("2026-04-02", 1500, false), v("2026-04-05", 2000, true)], "2026-04-01", "2027-03-31");
  assert.equal(ex.length, 1);
  assert.equal(ex[0].kind, "cash_negative_day");
  assert.deepEqual(ex[0].days, [{ date: "2026-04-02", balance: -500 }]);
});

test("negative stock items", () => {
  const items = stockItemsFrom(`<STOCKITEM NAME="Cement"><BASEUNITS>Bag</BASEUNITS><CLOSINGBALANCE> -12 Bag</CLOSINGBALANCE><CLOSINGVALUE>4800.00</CLOSINGVALUE></STOCKITEM><STOCKITEM NAME="Sand"><CLOSINGBALANCE>5 Ton</CLOSINGBALANCE></STOCKITEM>`);
  assert.equal(items[0].qty, -12);
  const ex = findExceptions([], {}, [], "2026-04-01", "2027-03-31", items);
  assert.deepEqual(ex.map(e => e.ledger), ["Cement"]);
});
