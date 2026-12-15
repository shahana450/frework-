// GSTR-1: sales booked without an HSN / SAC get one from the month code, Items, earlier invoices or the only code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillFromKnown } from "../../src/lib/hsnResolve";
import type { Doc } from "../../src/lib/gstr1";

const doc = (no: string, items: Doc["items"]): Doc => ({ kind: "invoice", no, date: "2026-12-05", party: null, gstin: null, partyState: null, pos: null, value: 118, items, derived: true, ref: no, contactId: null } as Doc);
const it = (ledger: string, hsn?: string) => ({ hsn: hsn ?? null, ledger, rate: 18, taxable: 100, igst: 0, cgst: 9, sgst: 9 });

test("item master by ledger name, then learned, then the only code", () => {
  const docs = [doc("1", [it("Consultancy Income")]), doc("2", [it("Food Sales", "2106")]), doc("3", [it("Food Sales")]), doc("4", [it("Other")])];
  const byName = new Map([["consultancy income", { hsn: "998311", from: "item" }]]);
  const missing = fillFromKnown(docs, { byName, only: null, monthCode: null });
  assert.equal(docs[0].items[0].hsn, "998311");
  assert.equal(docs[2].items[0].hsn, "2106");          // learned from invoice 2
  assert.deepEqual([...missing], ["other"]);
  const missing2 = fillFromKnown(docs, { byName, only: { hsn: "9983", from: "only" }, monthCode: null });
  assert.equal(docs[3].items[0].hsn, "9983");
  assert.equal(missing2.size, 0);
});

test("the month's code wins over everything for sales without one", () => {
  const docs = [doc("1", [it("Consultancy Income")])];
  fillFromKnown(docs, { byName: new Map([["consultancy income", { hsn: "998311", from: "item" }]]), only: null, monthCode: "998312" });
  assert.equal(docs[0].items[0].hsn, "998312");
});
