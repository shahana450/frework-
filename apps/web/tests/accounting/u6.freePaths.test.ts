// Cheaper paths: statement rows as pipe lines, and report questions answered without AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatementReply } from "../../src/lib/statementRows";
import { quickQuery } from "../../src/lib/quickQuery";

test("statement pipe rows, cut-off reply and old JSON", () => {
  const r = parseStatementReply("2026-04-03|UPI/RAVI TRADERS/412233|1500|0|48210.50\n2026-04-04|NEFT|IN|HDFC|0|20,000|68210.5\n2026-04-05|ATM WDL|50");
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { date: "2026-04-03", description: "UPI/RAVI TRADERS/412233", debit: 1500, credit: 0, balance: 48210.5 });
  assert.equal(r[1].description, "NEFT | IN | HDFC"); assert.equal(r[1].credit, 20000);
  assert.equal(parseStatementReply('[{"date":"2026-04-03","description":"x","debit":1,"credit":0}]').length, 1);
  assert.equal(parseStatementReply("2026-04-03|no balance|10|0|").length, 1);
});

test("report questions skip the AI; entries and odd periods don't", () => {
  const fy = { from: "2026-04-01", to: "2027-03-31", label: "FY 2026-27" };
  assert.equal(quickQuery("profit this month?", "2026-12-16", fy)?.tool, "profit_loss");
  assert.equal(quickQuery("profit this month?", "2026-12-16", fy)?.p.from, "2026-12-01");
  assert.equal(quickQuery("what is my GST payable", "2026-12-16", fy)?.tool, "gst_summary");
  assert.equal(quickQuery("bank balance", "2026-12-16", fy)?.tool, "balances");
  assert.equal(quickQuery("who owes me money", "2026-12-16", fy)?.tool, "receivables");
  assert.equal(quickQuery("profit last month", "2026-12-16", fy)?.p.from, "2026-11-01");
  assert.equal(quickQuery("paid 5000 to cash", "2026-12-16", fy), null);
  assert.equal(quickQuery("profit in march", "2026-12-16", fy), null);
  assert.equal(quickQuery("received 25000 profit share from Ravi", "2026-12-16", fy), null);
});
