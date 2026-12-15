// A cash / bank sale to a customer with a GSTIN becomes a B2B invoice to the customer plus a receipt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planCashSale, customerGstin } from "../../src/lib/saleSplit";

const L = (account: string, debit: number, credit: number) => ({ account, debit, credit, confidence: 1, is_new_account: false, suggested_type: null });
const tx = { transaction_type: "sale", party_name: "Raheem Traders", lines: [L("HDFC Bank", 118000, 0), L("Sales", 0, 100000), L("Output CGST", 0, 9000), L("Output SGST", 0, 9000)] };

test("bank sale with GSTIN splits into invoice + receipt", () => {
  const p = planCashSale(tx, "32AAHCF3500G1Z8", () => undefined)!;
  assert.ok(p);
  assert.deepEqual(p.sale.map(l => [l.account, l.debit, l.credit]), [["Sales", 0, 100000], ["Output CGST", 0, 9000], ["Output SGST", 0, 9000], ["Raheem Traders", 118000, 0]]);
  assert.deepEqual(p.receipt.map(l => [l.account, l.debit, l.credit]), [["HDFC Bank", 118000, 0], ["Raheem Traders", 0, 118000]]);
});

test("no split without GSTIN, without customer, on credit, or for purchases", () => {
  assert.equal(planCashSale(tx, null, () => undefined), null);
  assert.equal(planCashSale({ ...tx, party_name: null }, "32AAHCF3500G1Z8", () => undefined), null);
  assert.equal(planCashSale({ ...tx, lines: [L("Raheem Traders", 118000, 0), ...tx.lines.slice(1)] }, "32AAHCF3500G1Z8", () => undefined), null);
  assert.equal(planCashSale({ ...tx, transaction_type: "purchase" }, "32AAHCF3500G1Z8", () => undefined), null);
  assert.equal(planCashSale({ ...tx, lines: [L("Bank Charges", 118000, 0), ...tx.lines.slice(1)] }, "32AAHCF3500G1Z8", () => undefined), null);
});

test("customer GSTIN from AI, message or saved customer — never our own", () => {
  assert.equal(customerGstin(null, "sold to ABC gstin 32aahcf3500g1z8 paid by bank", null, null), "32AAHCF3500G1Z8");
  assert.equal(customerGstin(null, "sold 32AAHCF3500G1Z8", null, "32AAHCF3500G1Z8"), null);
  assert.equal(customerGstin(null, "", "29ABCDE1234F1Z5", null), "29ABCDE1234F1Z5");
});

import { entryGstin } from "../../src/lib/gstr1Source";
test("GSTR-1 reads the customer GSTIN recorded or typed on the entry", () => {
  assert.equal(entryGstin({ original_message: "sales to albarakah 32ABXFA8462C1ZA rs 50000 on credit" }, "32AAHCF3500G1Z8"), "32ABXFA8462C1ZA");
  assert.equal(entryGstin({ customer_gstin: "29ABCDE1234F1Z5" }, null), "29ABCDE1234F1Z5");
  assert.equal(entryGstin({ original_message: "our gstin 32AAHCF3500G1Z8 sale 100" }, "32AAHCF3500G1Z8"), null);
});

import { matchParty } from "../../src/lib/partyResolve";
test("short name finds the saved party; several matches are listed, not guessed", () => {
  const ps = [{ name: "albarakah", gstin: "32ABXFA8462C1ZA" }, { name: "Raheem Traders", gstin: null }, { name: "Raheem Stores", gstin: null }];
  assert.equal(matchParty("albar", ps).options.length, 1);
  assert.equal(matchParty("Albarakah", ps).exact?.name, "albarakah");
  assert.equal(matchParty("raheem", ps).options.length, 2);
  assert.equal(matchParty("xyz co", ps).options.length, 0);
});
