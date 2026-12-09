import { test } from "node:test";
import assert from "node:assert/strict";
import { itDepreciation, guessBlock, daysUsed } from "../../src/lib/itDepreciation";

test("blocks are guessed from the ledger name", () => {
  assert.equal(guessBlock("Laptop - Dell").rate, 40);
  assert.equal(guessBlock("Office Furniture").rate, 10);
  assert.equal(guessBlock("Car - Innova").rate, 15);
  assert.equal(guessBlock("Taxi on hire").rate, 30);
  assert.equal(guessBlock("Land at Kozhikode").rate, 0);
  assert.equal(guessBlock("Office Building").rate, 10);
  assert.equal(guessBlock("Air Conditioner").rate, 15);
});

test("WDV with the 180-day rule: full rate on opening and early additions, half on late ones", () => {
  assert.equal(daysUsed("2026-10-03", "2027-03-31"), 180);
  assert.equal(daysUsed("2026-10-04", "2027-03-31"), 179);
  const c = itDepreciation(100000, [{ date: "2026-06-10", amount: 50000 }, { date: "2026-12-01", amount: 40000 }], [], 15, "2027-03-31");
  assert.equal(c.fullBase, 150000);
  assert.equal(c.halfBase, 40000);
  assert.equal(c.depreciation, 22500 + 3000);
  assert.equal(c.closing, 190000 - 25500);
});

test("sale money reduces the block first; more than the block means no depreciation and a gain", () => {
  const a = itDepreciation(50000, [{ date: "2027-01-10", amount: 20000 }], [{ date: "2026-08-01", amount: 60000 }], 40, "2027-03-31");
  assert.equal(a.fullBase, 0);
  assert.equal(a.halfBase, 10000);
  assert.equal(a.depreciation, 2000);
  const b = itDepreciation(30000, [], [{ date: "2026-08-01", amount: 45000 }], 15, "2027-03-31");
  assert.equal(b.depreciation, 0);
  assert.equal(b.stcg, 15000);
});
