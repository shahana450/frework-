import { test } from "node:test";
import assert from "node:assert/strict";
import { amountInWords } from "../../src/lib/finance/amountInWords";

test("amount in words, Indian system, never undefined", () => {
  assert.equal(amountInWords(0), "Rupees Zero Only");
  assert.equal(amountInWords(0.5), "Rupees Zero and Fifty Paise Only");
  assert.equal(amountInWords(1180), "Rupees One Thousand One Hundred Eighty Only");
  assert.equal(amountInWords(100000), "Rupees One Lakh Only");
  assert.equal(amountInWords(12345678.9), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Ninety Paise Only");
  assert.equal(amountInWords(-1180), "Minus Rupees One Thousand One Hundred Eighty Only");
  assert.equal(amountInWords(1e12), "Rupees One Lakh Crore Only");
  assert.equal(amountInWords(NaN), "Rupees Zero Only");
  for (const n of [-0.004, 99.999, 1e15, -7, 19.19]) assert.ok(!/undefined/.test(amountInWords(n)), String(n));
});
