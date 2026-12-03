// WhatsApp / chat: how-to questions get the Help Centre answer + link; books questions and entries are left alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAppQuestion, isTopicWord, helpAnswer } from "../../src/lib/helpSearch";

test("how-to questions are recognised", () => {
  for (const q of ["How do I add my accountant?", "How can I enter opening balances", "Where is the team settings?", "Can my staff use FreBook?", "Steps to start", "What is FreBook?"])
    assert.equal(isAppQuestion(q), true, q);
});

test("books questions and transactions are not help questions", () => {
  for (const q of ["How much do customers owe?", "What is my cash balance?", "Profit this month?", "Paid rent 25000 by bank", "Sold goods to ABC 50,000", "How many invoices this month"])
    assert.equal(isAppQuestion(q), false, q);
});

test("finds the matching Help Centre answer, with steps or path and the help link", () => {
  const team = helpAnswer("How do I add my accountant to FreBook?");
  assert.ok(team, "team answer");
  assert.match(team!.q, /accountant or staff/i);
  assert.match(team!.reply, /Team & Access/);
  assert.match(team!.reply, /frework\.online\/help#start/);

  const opening = helpAnswer("how to enter opening balances");
  assert.ok(opening);
  assert.match(opening!.q, /opening balances/i);

  const start = helpAnswer("How do I start?");
  assert.ok(start);
  assert.match(start!.reply, /1\. Sign up/);
});

test("the questions people actually sent get the right answer", () => {
  const cases: [string, RegExp][] = [
    ["How connect tally", /connect Tally/i],
    ["How enter bulk bills?", /many bills/i],
    ["Fee structure?", /fee structure/i],
    ["Smart inbox", /Smart Inbox/i],
    ["How do I connect WhatsApp?", /connect WhatsApp/i],
  ];
  for (const [q, re] of cases) {
    assert.ok(isAppQuestion(q) || isTopicWord(q), `${q} is a help question`);
    const a = helpAnswer(q);
    assert.ok(a, `${q} has an answer`);
    assert.match(a!.q, re, `${q} → ${a!.q}`);
  }
  assert.equal(isTopicWord("Sales"), false);
  assert.equal(isTopicWord("rent paid"), false);
});

test("nonsense gets no answer (the bot then points to the Help Centre)", () => {
  assert.equal(helpAnswer("zxqv blorp"), null);
});
