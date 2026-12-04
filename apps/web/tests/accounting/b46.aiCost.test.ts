// Cheaper Claude for text-only work, Sonnet kept for files; long fixed instructions marked for prompt caching.
import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeModelFor, withPromptCache } from "../../src/lib/ai";

test("text-only Sonnet requests go to Haiku; files stay on Sonnet; other models untouched", () => {
  assert.match(claudeModelFor({ model: "claude-sonnet-4-6", messages: [{ role: "user", content: "Paid rent 25000 by bank" }] }), /haiku/);
  assert.equal(claudeModelFor({ model: "claude-sonnet-4-6", messages: [{ role: "user", content: [{ type: "document", source: {} }, { type: "text", text: "read" }] }] }), "claude-sonnet-4-6");
  assert.equal(claudeModelFor({ model: "claude-haiku-4-5-20251001", messages: [] }), "claude-haiku-4-5-20251001");
});

test("long system prompts get a cache mark; short ones are left alone", () => {
  const long = "x".repeat(5000);
  const out = withPromptCache(long) as { cache_control?: unknown; text: string }[];
  assert.ok(Array.isArray(out) && out[0].cache_control && out[0].text === long);
  assert.equal(withPromptCache("short"), "short");
  const blocks = withPromptCache([{ text: "a".repeat(2000) }, { text: "b".repeat(2000) }]) as { cache_control?: unknown }[];
  assert.ok(blocks[1].cache_control && !blocks[0].cache_control);
});
