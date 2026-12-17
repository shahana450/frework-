// Income-tax Act, 2025 from 1 April 2026: new section numbers (old ones alongside); earlier dates keep the 1961 numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sec, yearLabel, actName } from "../../src/lib/itAct";
import { cashEntryWarnings } from "../../src/lib/checks";

test("section numbers by date", () => {
  assert.equal(sec("40A(3)", "2026-05-26"), "s.36(4) (old 40A(3))");
  assert.equal(sec("40A(3)", "2026-03-31"), "s.40A(3)");
  assert.equal(sec("269ST", "2026-12-01", true), "s.186");
  assert.equal(sec("271B", "2026-12-01"), "s.271B");   // not mapped: never guessed
  assert.equal(yearLabel("2026-04-01"), "Tax year 2026-27");
  assert.equal(yearLabel("2025-04-01"), "AY 2026-27");
  assert.equal(actName("2026-04-01"), "Income-tax Act, 2025");
  const w = cashEntryWarnings([{ name: "Rent", type: "expense", sub_type: null, dr: 15000, cr: 0 }, { name: "Cash", type: "asset", sub_type: "cash", dr: 0, cr: 15000 }], "2026-06-01");
  assert.match(w[0], /s\.36\(4\) \(old 40A\(3\)\)/);
});
