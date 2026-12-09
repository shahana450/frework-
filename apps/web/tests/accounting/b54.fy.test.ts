import { test } from "node:test";
import assert from "node:assert/strict";
import { getFinancialYear, fyClosed, periodLabel } from "../../src/lib/finance/fy";

test("31 March belongs to the year that started the April before; 1 April starts a new one", () => {
  assert.deepEqual(getFinancialYear("2027-03-31"), { startYear: 2026, start: "2026-04-01", end: "2027-03-31", label: "2026-27" });
  assert.equal(getFinancialYear("2027-04-01").label, "2027-28");
  assert.equal(getFinancialYear("2026-12-09").label, "2026-27");
  assert.equal(getFinancialYear("2026-01-15").label, "2025-26");
  assert.equal(getFinancialYear("2099-04-01").label, "2099-00");
});

test("a finished year reads Full year", () => {
  assert.equal(fyClosed("2026-03-31", "2026-03-31"), false);
  assert.equal(fyClosed("2026-03-31", "2026-04-01"), true);
  assert.equal(periodLabel("2026-03-31", "2026-12-09"), "Full year");
  assert.equal(periodLabel("2027-03-31", "2026-12-09"), "Year to date");
});
