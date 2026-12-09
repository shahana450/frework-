import { test } from "node:test";
import assert from "node:assert/strict";
import { tallyCompanyMatches } from "../../src/lib/tallyCompanyMatch";

test("the business's own Tally company matches; another company does not", () => {
  assert.equal(tallyCompanyMatches("Dreamwagon Tourism & Travels LLP - 2026-27", "DREAMWAGON TOURISM AND TRAVELS LLP"), true);
  assert.equal(tallyCompanyMatches("DREAMWAGON TOURISM", "Dreamwagon Tourism and Travels LLP"), true);
  assert.equal(tallyCompanyMatches("Malabar Stons - 2023-24 - (from 1-Apr-24)", "DREAMWAGON TOURISM AND TRAVELS LLP"), false);
  assert.equal(tallyCompanyMatches("ABC Traders", "XYZ Traders"), false);
});

test("GSTIN decides when both are known", () => {
  assert.equal(tallyCompanyMatches("Anything", "Other name", { companyGstin: "32AAYFD5848F1Z2", bizGstin: "32aayfd5848f1z2" }), true);
  assert.equal(tallyCompanyMatches("Dreamwagon", "Dreamwagon", { companyGstin: "32AAAAA0000A1Z5", bizGstin: "32AAYFD5848F1Z2" }), false);
});
