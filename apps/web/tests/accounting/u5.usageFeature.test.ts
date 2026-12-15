// The costs panel names the feature behind each AI call: from the API route in the call stack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { featureFromStack } from "../../src/lib/usage";

test("feature from the route in the stack", () => {
  assert.equal(featureFromStack("Error\n at x (/var/task/apps/web/.next/server/chunks/123.js:1:2)\n at async POST (/var/task/apps/web/.next/server/app/api/finance/parse-bank-pdf/route.js:1:9)"), "parse-bank-pdf");
  assert.equal(featureFromStack("at async GET (C:\\app\\.next\\server\\app\\api\\cron\\reminders\\route.js:3:1)"), "cron: reminders");
  assert.equal(featureFromStack("at handle (/x/lib/whatsapp/bot.ts:1:1)"), "whatsapp-bot");
  assert.equal(featureFromStack("at nothing"), "background");
});
