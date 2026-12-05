// FreBook Guide: setup checklist and progress, what needs attention, topics and words in plain language, and the
// health check turned into plain findings with a page to fix each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupSteps, setupProgress, attention, topicFor, glossaryFor, plainFindings, fixHrefFor, guideSystemPrompt, GUIDE_TOPICS, GLOSSARY, type GuideStatus } from "../../src/lib/guide";

const fresh: GuideStatus = {
  business: { name: "Asha Stores", state: null, gstin: null, gstStatus: null, country: "IN" },
  banks: 0, openingDone: false, entries: 0, drafts: 0, statements: { count: 0, last: null },
  whatsapp: { linked: false, pending: false }, tally: { company: null }, team: 0, suspense: { count: 0, amount: 0, accountId: null },
};

test("a new business: nothing done, first step is business details", () => {
  const p = setupProgress(setupSteps(fresh));
  assert.equal(p.done, 0);
  assert.equal(p.next?.id, "details");
  assert.equal(p.total, 8);
});

test("not GST-registered counts as details done; optional steps never block 'next'", () => {
  const s: GuideStatus = { ...fresh, business: { ...fresh.business, state: "Kerala", gstStatus: "Not registered" }, banks: 1, openingDone: true, entries: 4, statements: { count: 1, last: new Date().toISOString() } };
  const p = setupProgress(setupSteps(s));
  assert.equal(p.done, 5);
  assert.equal(p.next?.id, "whatsapp");                       // all required done → first optional
  assert.ok(setupSteps(s).find(x => x.id === "tally")?.optional);
});

test("attention: suspense, drafts, an old statement, an unfinished WhatsApp link", () => {
  const old = new Date(Date.now() - 50 * 86400000).toISOString();
  const a = attention({ ...fresh, drafts: 3, suspense: { count: 2, amount: 500, accountId: "acc-1" }, statements: { count: 1, last: old }, whatsapp: { linked: false, pending: true } });
  assert.equal(a.length, 4);
  assert.match(a[0].text, /2 bank entries are parked in “Suspense”/);
  assert.equal(a[0].href, "/finance/ledger?account=acc-1");
  assert.match(a[1].text, /3 draft entries/);
  assert.ok(a.some(x => /50 days ago/.test(x.text)));
  assert.equal(attention(fresh).length, 0);
});

test("topics and words: questions go to the right plain-language help", () => {
  assert.equal(topicFor("how do I link my whatsapp")?.id, "whatsapp");
  assert.equal(topicFor("tally not connecting port 9000")?.id, "tally");
  assert.equal(topicFor("bank reconciliation mismatch")?.id, "bank");
  assert.equal(topicFor("gstr-3b due")?.id, "gst");
  assert.equal(topicFor("hello there"), null);
  assert.equal(glossaryFor("what is ITC")?.term, "ITC (input tax credit)");
  assert.equal(glossaryFor("meaning of suspense")?.term, "Suspense");
  assert.equal(glossaryFor("ITC"), null);                       // not asked as a question → the AI or a topic answers
  assert.ok(GUIDE_TOPICS.every(t => t.steps.length >= 3 && t.href.startsWith("/finance")));
  assert.ok(GLOSSARY.every(g => g.plain.length > 20));
});

test("health check findings: worst first, plain area, a page to fix each", () => {
  const f = plainFindings([
    { id: "a", section: "books", title: "Suspense balance", status: "warn", summary: "₹5,000 in Suspense", items: [1, 2] },
    { id: "b", section: "gstr3b", title: "Output GST differs", status: "fail", summary: "Books ₹10,000, return ₹9,000", items: [1] },
    { id: "c", section: "books", title: "Trial balance", status: "ok", summary: "Balanced", items: [] },
  ]);
  assert.deepEqual(f.map(x => x.id), ["b", "a"]);
  assert.equal(f[0].area, "Your GST summary (GSTR-3B)");
  assert.equal(f[0].href, "/finance/gst");
  assert.equal(f[1].href, "/finance/ledger");
  assert.equal(fixHrefFor({ section: "books", title: "Drafts not posted", summary: "" }), "/finance/review");
});

test("AI instructions are for a non-accountant and carry this business's facts", () => {
  const p = guideSystemPrompt("/finance/banking", { ...fresh, whatsapp: { linked: true, pending: false } });
  assert.match(p, /no accounting knowledge/);
  assert.match(p, /WhatsApp linked/);
  assert.match(p, /\/finance\/banking/);
});

import { guessGroup, isFirmName } from "../../src/lib/groupGuess";
import { misgroupedParties } from "../../src/lib/guide";
test("a firm's name is a customer / supplier, never land, a building or sales", () => {
  assert.equal(guessGroup("CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD", "in"), "debtors");
  assert.equal(guessGroup("CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD"), "creditors");
  assert.equal(guessGroup("Kerala Sales Agencies"), "creditors");
  assert.equal(guessGroup("Land"), "fixed_asset");                       // plain asset names still go to assets
  assert.equal(guessGroup("Building"), "fixed_asset");
  assert.equal(guessGroup("Export Sales"), "sales");
  assert.equal(isFirmName("Office Rent"), false);
});

test("customers / suppliers whose ledger is in another group are found", () => {
  const m = misgroupedParties(
    [{ name: "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD", type: "sales" }, { name: "Teju Associates", type: "sales" }, { name: "ABC Suppliers", type: "purchase" }],
    [{ id: "a1", name: "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD", type: "asset", sub_type: "fixed_asset" },
     { id: "a2", name: "Teju Associates", type: "asset", sub_type: "trade_receivables" },
     { id: "a3", name: "ABC Suppliers", type: "expense", sub_type: null }]);
  assert.deepEqual(m.map(x => [x.accountId, x.group, x.should]), [["a1", "Fixed Assets", "debtors"], ["a3", "expense", "creditors"]]);
  const a = attention({ ...fresh, misgrouped: m });
  assert.match(a[0].text, /filed under Fixed Assets/);
  assert.deepEqual(a[0].fix, { accountId: "a1", head: "debtors", label: "Move to Sundry Debtors" });
});
