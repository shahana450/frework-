// FreBook subscription: price is "+ GST", so checkout charges price + 18%
import { test } from "node:test";
import assert from "node:assert/strict";
import { chargePaise, FREBOOK_PLAN, SUBSCRIPTION_GST_RATE } from "../../src/lib/plans";

test("₹4,999 + 18% GST is charged as ₹5,898.82; yearly ₹49,990 as ₹58,988.20", () => {
  assert.equal(SUBSCRIPTION_GST_RATE, 18);
  assert.equal(chargePaise(FREBOOK_PLAN.id), 589882);
  assert.equal(chargePaise(FREBOOK_PLAN.id, 0, "yearly"), 5898820);
  assert.equal(chargePaise("enterprise"), null);
});
