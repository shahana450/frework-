// New pricing: monthly / yearly charge, referral on yearly, upgrade path, page allowances
import { test } from "node:test";
import assert from "node:assert/strict";
import { chargePaise, upgradeFor, creditAllowance, businessLimit, FREBOOK_PLANS_LIST, planById } from "../../src/lib/plans";

test("plans on sale, cheapest first; Unlimited kept for existing subscribers only", () => {
  assert.deepEqual(FREBOOK_PLANS_LIST.map(p => p.id), ["fb_starter", "fb_basic", "fb_business", "fb_pro", "fb_ca"]);
  assert.equal(planById("frebook")?.sold, false);
  assert.equal(businessLimit("frebook", "active"), null);
  assert.equal(businessLimit("fb_starter", "active"), null);   // credit-based: any number of businesses
  assert.equal(businessLimit("fb_ca", "active"), null);
});

test("charge: monthly and yearly + 18% GST; referral takes half a month off either", () => {
  assert.equal(chargePaise("fb_basic"), 82482);                       // 699 × 1.18
  assert.equal(chargePaise("fb_basic", 0, "yearly"), 824820);         // 6,990 × 1.18
  assert.equal(chargePaise("fb_basic", 50), 41241);                   // 349.5 × 1.18
  assert.equal(chargePaise("fb_basic", 50, "yearly"), 783579);        // (6,990 − 349.5) × 1.18
  assert.equal(chargePaise("frebook", 0, "yearly"), null);            // retired plan can't be bought yearly
});

test("upgrade: cheapest plan above the current one that fits", () => {
  assert.equal(upgradeFor(2, "fb_starter")?.id, "fb_basic");
  assert.equal(upgradeFor(3, "fb_basic")?.id, "fb_business");
  assert.equal(upgradeFor(4, "fb_business")?.id, "fb_pro");
  assert.equal(upgradeFor(9, "fb_pro")?.id, "fb_ca");
  assert.equal(upgradeFor(26, "fb_ca"), null);
  assert.equal(upgradeFor(2, null)?.id, "fb_starter");
});

test("AI credits per month", () => {
  assert.equal(creditAllowance("fb_starter", "active"), 1000);
  assert.equal(creditAllowance("fb_business", "active"), 2500);
  assert.equal(creditAllowance("fb_ca", "active"), 15000);
  assert.equal(creditAllowance("frebook", "trial"), 500);
});
