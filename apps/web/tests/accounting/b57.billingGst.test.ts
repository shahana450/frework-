import { test } from "node:test";
import assert from "node:assert/strict";
import { billTotals, lineProblem } from "../../src/lib/billing";

const L = (qty: string, rate: string, inc = false, gst = "18") => ({ description: "Item", hsn: "", qty, rate, gst, priceIncludesGst: inc });

test("3 × ₹333.33 at 18% exclusive: equal CGST/SGST, round-off absorbs the paisa", () => {
  const t = billTotals([L("3", "333.33")], false);
  assert.equal(t.subtotal, 999.99);
  assert.equal(t.cgst, 90);
  assert.equal(t.sgst, 90);
  assert.equal(t.roundOff, 0.01);
  assert.equal(t.total, 1180);
});

test("odd paisa of tax: halves stay equal (prices exclusive and inclusive)", () => {
  for (const inc of [false, true]) {
    const t = billTotals([L("1", "706.17", inc)], false);
    assert.equal(t.cgst, t.sgst, `inclusive=${inc}`);
    assert.equal(Math.round((t.subtotal + t.cgst + t.sgst + t.roundOff) * 100) / 100, t.total);
  }
  const inc = billTotals([L("1", "1180", true)], false);
  assert.deepEqual([inc.subtotal, inc.cgst, inc.sgst, inc.total], [1000, 90, 90, 1180]);
});

test("zero / negative quantity and negative price are refused", () => {
  assert.match(lineProblem(L("0", "100")) ?? "", /Quantity/);
  assert.match(lineProblem(L("-2", "100")) ?? "", /Quantity/);
  assert.match(lineProblem(L("1", "-5")) ?? "", /Price/);
  assert.equal(lineProblem(L("2", "100")), null);
  assert.equal(lineProblem({ description: "", qty: "1", rate: "" }), null);
});
