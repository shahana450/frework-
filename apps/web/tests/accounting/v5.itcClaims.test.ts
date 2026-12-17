// GSTR-3B ITC from GSTR-2B: ticked invoices claimed, unticked carried forward, earlier carry-forwards offered again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { claimList, itcOf, docKey } from "../../src/lib/itcClaims";
import { setOff } from "../../src/lib/gstReturns";

const doc = (no: string, cgst: number, extra: object = {}) => ({ gstin: "32ABCDE1234F1Z5", supplier: "Ravi", docNo: no, date: "2026-11-05", taxable: cgst * 10, value: 0, igst: 0, cgst, sgst: cgst, cess: 0, note: false, rcm: false, itcAvailable: true, ...extra });

test("default ticks eligible non-RCM; carried-forward from earlier month is offered again", () => {
  const nov = [doc("1", 900), doc("2", 450, { rcm: true }), doc("3", 100, { itcAvailable: false })];
  const saved = [{ doc_key: "32XYZ|OLD9|2026-10-02", status: "deferred", first_period: "2026-10", claimed_period: null, gstin: "32XYZ", supplier: "Old", doc_no: "OLD9", doc_date: "2026-10-02", is_note: false, rcm: false, taxable: 5000, igst: 0, cgst: 450, sgst: 450, cess: 0 }];
  const { rows, ticked } = claimList("2026-11", nov, saved);
  assert.equal(rows.length, 4);
  assert.ok(ticked.has(docKey(nov[0]))); assert.ok(!ticked.has(docKey(nov[1]))); assert.ok(!ticked.has(docKey(nov[2])));
  assert.ok(ticked.has("32XYZ|OLD9|2026-10-02"));
  // claimed in October → not offered in November
  const { rows: r2 } = claimList("2026-11", [], [{ ...saved[0], status: "claimed", claimed_period: "2026-10" }]);
  assert.equal(r2.length, 0);
});

test("credit notes reduce ITC; set-off order uses IGST first", () => {
  assert.deepEqual(itcOf([doc("1", 900), doc("2", 100, { note: true })]), { igst: 0, cgst: 800, sgst: 800, cess: 0 });
  const so = setOff({ igst: 1000, cgst: 5000, sgst: 5000, cess: 0 }, { igst: 3000, cgst: 1000, sgst: 1000, cess: 0 });
  assert.equal(so.fromIgst.igst, 1000); assert.equal(so.fromIgst.cgst + so.fromIgst.sgst, 2000);
  assert.equal(so.cash.cgst + so.cash.sgst, 6000);
});
