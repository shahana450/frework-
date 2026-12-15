// Chat entries: IGST vs CGST + SGST by the party's GSTIN state, else the place of supply, else CGST + SGST.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isInterSupply, fixGstSplit, stateInText } from "../../src/lib/gstSplitFix";

const own = "32AAHCF3500G1Z8";
test("which GST: GSTIN state, then place of supply, else CGST+SGST", () => {
  assert.equal(isInterSupply(own, "29ABCDE1234F1Z5", "sold 10000+gst"), true);
  assert.equal(isInterSupply(own, "32ABXFA8462C1ZA", "sold 10000 igst"), false);
  assert.equal(isInterSupply(own, null, "sold 10000+gst to ravi"), false);
  assert.equal(isInterSupply(own, null, "sold 10000+gst to ravi, shipped to Karnataka"), true);
  assert.equal(isInterSupply(own, null, "sale 5000+18% place of supply 33"), true);
  assert.equal(isInterSupply(own, null, "sale 5000+gst in Kerala"), false);
  assert.equal(isInterSupply(null, "29ABCDE1234F1Z5", "x"), null);
  assert.equal(stateInText("delivered to west bengal"), "19");
});

test("GST lines rebuilt in the right shape, same total", () => {
  const lines = [{ account: "Albarakah", debit: 11800, credit: 0 }, { account: "Sales", debit: 0, credit: 10000 }, { account: "Output CGST", debit: 0, credit: 900 }, { account: "Output SGST", debit: 0, credit: 900 }];
  const a = fixGstSplit(lines, true, ["Output IGST @ 18%"]);
  assert.equal(a.changed, true);
  assert.deepEqual(a.lines.map(l => [l.account, l.debit, l.credit]), [["Albarakah", 11800, 0], ["Sales", 0, 10000], ["Output IGST @ 18%", 0, 1800]]);
  const b = fixGstSplit(a.lines, false);
  assert.deepEqual(b.lines.slice(2).map(l => [l.account, l.credit]), [["Output CGST", 900], ["Output SGST", 900]]);
  assert.equal(fixGstSplit(lines, false).changed, false);
  const p = fixGstSplit([{ account: "Purchase", debit: 1000, credit: 0 }, { account: "Input IGST", debit: 180, credit: 0 }, { account: "Supplier", debit: 0, credit: 1180 }], false);
  assert.deepEqual(p.lines.map(l => [l.account, l.debit]), [["Purchase", 1000], ["Input CGST", 90], ["Input SGST", 90], ["Supplier", 0]]);
});

test("a state inside a party name is not a place of supply", () => {
  assert.equal(isInterSupply("32AAHCF3500G1Z8", null, "sold 5000+gst to Goa Traders"), false);
  assert.equal(isInterSupply("32AAHCF3500G1Z8", null, "purchase 5000+gst from supplier in Tamil Nadu"), true);
});
