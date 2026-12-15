// AI credits per plan, the 80% note, cache-aware cost logging, JSON mode and shorter history sent to the AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creditNote, allowanceFor, usedFrom, CREDIT_COST, BONUS_MONTH } from "../../src/lib/credits";
import { creditAllowance, FREBOOK_PLANS_LIST, rupeesPer100Credits, creditSavingPct, recommendPlan, TRIAL_CREDITS } from "../../src/lib/plans";
import { billedInputTokens, asJson } from "../../src/lib/ai";
import { compactHistory, summariseAnswer } from "../../src/lib/aiHistory";

test("credit costs: entries, questions, bills, voice 1; statement page 2", () => {
  assert.deepEqual([CREDIT_COST.chat, CREDIT_COST.question, CREDIT_COST.bill, CREDIT_COST.voice, CREDIT_COST.statementPage], [1, 1, 1, 1, 2]);
});

test("every plan on sale has more credits per rupee than the one below; even full use on a bad AI day (₹0.15 a credit) stays under half the price", () => {
  let lastPer = 0;
  for (const p of FREBOOK_PLANS_LIST) {
    const per = p.credits / p.price;
    assert.ok(per > lastPer, `${p.name} gives fewer credits per rupee`); lastPer = per;
    assert.ok(p.credits * 0.15 <= p.price * 0.5, `${p.name}: ${p.credits} credits at ₹0.15 vs ₹${p.price}`);
  }
  assert.equal(rupeesPer100Credits(FREBOOK_PLANS_LIST[0]), 50);
  assert.equal(creditSavingPct(FREBOOK_PLANS_LIST[FREBOOK_PLANS_LIST.length - 1]), 33);
  assert.equal(recommendPlan(1, 300).id, "fb_starter");
  assert.equal(recommendPlan(3, 300).id, "fb_starter");   // businesses no longer decide the plan; credits do
  assert.equal(recommendPlan(1, 2000).id, "fb_business");
  assert.equal(recommendPlan(30, 50).id, "fb_starter");
  assert.equal(creditAllowance("nonsense", "active"), 0);
});

test("free trial: 500 credits for the whole trial, plus staff grants; before payments go live everyone is on it", () => {
  assert.equal(TRIAL_CREDITS, 500);
  assert.deepEqual(allowanceFor(null), { allowance: 500, live: false, trial: true });
  assert.equal(allowanceFor({ plan: "fb_ca", status: "active" }).trial, true);           // payments not live yet
  assert.equal(allowanceFor(null, new Date(), 300).allowance, 800);
  const rows = [{ month: "2026-11", pages: 900 }, { month: "2026-12", pages: 120 }, { month: "2027-01", pages: 100 }, { month: BONUS_MONTH, pages: 300 }];
  assert.deepEqual(usedFrom(rows, true, "2027-01"), { used: 220, granted: 300, topup: 0, topupSpent: 0 });          // pages before credits don't count
  assert.deepEqual(usedFrom(rows, false, "2027-01", 400), { used: 100, granted: 300, topup: 0, topupSpent: 0 });   // paid: this month only
  assert.equal(usedFrom(rows, false, "2027-01", 50).topupSpent, 70);                     // last month went 70 over the plan         // paid: this month only
  assert.equal(creditAllowance("fb_ca", "trial"), 500);
});

test("trial note speaks of the trial, not the month", () => {
  assert.match(creditNote(250, 300, true) ?? "", /50 of your 300 free-trial AI credits left/);
  assert.equal(creditNote(100, 300, true), null);
});

test("80% note appears only from 80% on", () => {
  assert.equal(creditNote(100, 300), null);
  assert.match(creditNote(240, 300) ?? "", /60 of this month's 300 AI credits left/);
  assert.match(creditNote(300, 300) ?? "", /^0 of/);
});

test("cached tokens are logged at their discounted price", () => {
  assert.equal(billedInputTokens("gemini", 4000, 0), 4000);
  assert.equal(billedInputTokens("gemini", 4000, 3200), 800 + 800);
  assert.equal(billedInputTokens("anthropic", 500, 3000, 0), 800);
  assert.equal(billedInputTokens("anthropic", 500, 0, 3000), 4250);
});

test("asJson marks the request without changing it", () => {
  const p = asJson({ model: "x", messages: [] as never[] });
  assert.equal((p as { json?: boolean }).json, true);
  assert.equal(p.model, "x");
});

test("past answers are summarised; questions and user lines kept", () => {
  const draft = JSON.stringify({ kind: "record", action: "expense", transaction_date: "2026-12-01", amount: 25000, narrative: "Paid office rent", payment_mode: "bank", items: null, manual_lines: null, seller_name: null, buyer_name: null, notes: "x".repeat(1500) });
  const s = summariseAnswer(draft);
  assert.ok(s.startsWith("{") && s.length < 200 && /Paid office rent/.test(s) && /25000/.test(s), s);
  assert.equal(summariseAnswer("Which bank did you pay from?"), "Which bank did you pay from?");
  const h = compactHistory([
    { role: "user" as const, content: "old" }, { role: "assistant" as const, content: draft },
    { role: "user" as const, content: "a" }, { role: "assistant" as const, content: draft },
    { role: "user" as const, content: "b" }, { role: "assistant" as const, content: "Which bank?" },
    { role: "user" as const, content: "y".repeat(2000) }, { role: "assistant" as const, content: draft },
  ], 6);
  assert.equal(h.length, 6);
  assert.ok(h.every(t => t.content.length <= 801));
  assert.ok(JSON.stringify(h).length < draft.length * 2);
});

import { balanceFrom, TOPUP_MONTH } from "../../src/lib/credits";
import { topupPaise } from "../../src/lib/plans";
test("top-up credits never expire: added to the trial, and on a plan only spent beyond the month's credits", () => {
  const trial = balanceFrom(null, [{ month: "2026-12", pages: 280 }, { month: TOPUP_MONTH, pages: 500 }]);
  assert.equal(trial.allowance, 1000);
  assert.equal(trial.left, 720);
  assert.equal(topupPaise("cr1000"), 47082);              // ₹399 + 18% GST
  assert.equal(topupPaise("nope"), null);
});
