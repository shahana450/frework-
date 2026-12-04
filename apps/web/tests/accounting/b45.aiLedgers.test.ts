// The AI sees only the ledgers that can appear in this message — cash/bank, tax, everyday heads and named ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relevantAccounts } from "../../src/lib/aiLedgers";

const parties = Array.from({ length: 300 }, (_, i) => ({ name: `Customer ${i} Traders`, type: "asset", sub_type: "trade_receivables" }));
const books = [
  { name: "Cash", type: "asset", sub_type: "cash" }, { name: "HDFC Bank", type: "asset", sub_type: "bank" },
  { name: "Office Rent", type: "expense" }, { name: "Output CGST", type: "liability" }, { name: "Sales", type: "income" },
  { name: "Asha Enterprises", type: "asset", sub_type: "trade_receivables" }, { name: "Travelling Expenses", type: "expense" },
  ...parties,
];

test("small books are sent whole", () => {
  assert.equal(relevantAccounts(books.slice(0, 7), "anything").length, 7);
});

test("big books: money, tax, heads and the named party only", () => {
  const out = relevantAccounts(books, "Received 50,000 from Asha Enterprises by bank").map(a => a.name);
  assert.ok(out.includes("HDFC Bank") && out.includes("Cash") && out.includes("Asha Enterprises") && out.includes("Output CGST") && out.includes("Sales"));
  assert.ok(out.length <= 80);
  assert.ok(!out.includes("Customer 17 Traders"));
});

test("near words match (travel → Travelling Expenses), and the cap holds", () => {
  assert.ok(relevantAccounts(books, "paid 2000 for travel").some(a => a.name === "Travelling Expenses"));
  assert.ok(relevantAccounts(books, "Customer Traders").length <= 80);
});
