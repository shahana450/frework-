// FreBook Network: a seller's sale becomes the buyer's purchase on the buyer's ledgers. Evening closing text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { saleParts, purchaseLines } from "../../src/lib/frebookNetwork";
import { closingText, isClosingDone } from "../../src/lib/eveningClosing";

test("seller's sale → buyer's purchase with the same GST", () => {
  const p = saleParts([
    { name: "Adkas Traders", type: "asset", dr: 11800, cr: 0 },
    { name: "Sales", type: "income", dr: 0, cr: 10000 },
    { name: "Output CGST", type: "liability", dr: 0, cr: 900 },
    { name: "Output SGST", type: "liability", dr: 0, cr: 900 },
  ]);
  assert.deepEqual(p, { igst: 0, cgst: 900, sgst: 900, total: 11800, taxable: 10000 });
  const lines = purchaseLines(p, [
    { id: "1", name: "Purchase @18%", type: "expense", sub_type: "purchase" },
    { id: "2", name: "CGST Input", type: "liability", sub_type: null },
  ], "Ravi Traders");
  assert.deepEqual(lines.map(l => [l.ledger, l.dr, l.cr]), [["Purchase @18%", 10000, 0], ["CGST Input", 900, 0], ["Input SGST", 900, 0], ["Ravi Traders", 0, 11800]]);
  const dr = lines.reduce((s, l) => s + l.dr, 0), cr = lines.reduce((s, l) => s + l.cr, 0);
  assert.equal(dr, cr);
});

test("inter-state sale → IGST input", () => {
  const p = saleParts([{ name: "Customer", type: "asset", dr: 5900, cr: 0 }, { name: "Sales", type: "income", dr: 0, cr: 5000 }, { name: "IGST Output", type: "liability", dr: 0, cr: 900 }]);
  const lines = purchaseLines(p, [], "Seller Co");
  assert.deepEqual(lines.map(l => l.ledger), ["Purchase", "Input IGST", "Seller Co"]);
});

test("evening closing message and DONE replies", () => {
  const t = closingText({ business: "Nobexe", today: "2026-12-16", entriesToday: 3, networkBills: 2, topDebtor: { name: "Anand", balance: 8000 },
    dueSoon: [{ title: "GSTR-3B", daysLeft: 4, amount: 42000 }],
    summary: { business: "Nobexe", today: "2026-12-16", salesToday: 12000, salesMonth: 90000, receiptsToday: 8000, paymentsToday: 3500, cash: [{ name: "Cash", balance: 12450 }], bank: [{ name: "HDFC Bank", balance: 120000 }], loans: [], receivables: 50000, payables: 20000, emiSoon: [] } });
  assert.match(t.full, /3 entries/); assert.match(t.full, /voice note/); assert.match(t.full, /DONE/); assert.match(t.full, /GSTR-3B due in 4 days/);
  assert.match(t.full, /Anand owes you/); assert.match(t.full, /2 bills from suppliers/);
  assert.ok(!t.oneLine.includes("\n"));
  for (const s of ["done", "DONE", "Nothing else", "that's all", "ഇല്ല", "बस"]) assert.ok(isClosingDone(s), s);
  for (const s of ["paid 500 done", "sold 3500 cash"]) assert.ok(!isClosingDone(s), s);
});
