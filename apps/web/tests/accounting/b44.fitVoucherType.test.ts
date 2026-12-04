// A bill read as a "payment" with no cash/bank line posts as the purchase it is (the screenshot case), and so on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitVoucherType } from "../../src/lib/journalRules";

const A = (name: string, type = "expense") => ({ id: name, name, type });

test("payment with no cash/bank → purchase on credit", () => {
  const t = fitVoucherType("payment", [
    { account: A("Office Expenses"), dr: 16000, cr: 0 }, { account: A("Input CGST", "asset"), dr: 1440, cr: 0 }, { account: A("Input SGST", "asset"), dr: 1440, cr: 0 },
    { account: A("TIARA MPS PRIVATE LIMITED", "liability"), dr: 0, cr: 18880 },
  ]);
  assert.equal(t, "purchase");
});

test("receipt with no cash/bank → sale on credit; real payments and receipts are kept", () => {
  assert.equal(fitVoucherType("receipt", [{ account: A("Asha Traders", "asset"), dr: 1180, cr: 0 }, { account: A("Sales", "income"), dr: 0, cr: 1000 }, { account: A("Output IGST", "liability"), dr: 0, cr: 180 }]), "sales");
  assert.equal(fitVoucherType("payment", [{ account: A("Rent"), dr: 100, cr: 0 }, { account: { id: "b", name: "HDFC Bank", type: "asset", sub_type: "bank" }, dr: 0, cr: 100 }]), "payment");
  assert.equal(fitVoucherType("payment", [{ account: A("Supplier", "liability"), dr: 100, cr: 0 }, { account: A("Customer", "asset"), dr: 0, cr: 100 }]), "journal");
});
