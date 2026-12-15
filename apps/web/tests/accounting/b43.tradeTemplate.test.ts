// Bulk Sales / Purchase templates: invoice-wise and item-wise, GST split by state, cash vs credit, errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTradeGrid, SALES_SUMMARY_HEADERS, SALES_ITEM_HEADERS, PURCHASE_SUMMARY_HEADERS, PURCHASE_ITEM_HEADERS } from "../../src/lib/tradeTemplate";

const ctx = { homeGstin: "32ABCDE1234F1Z5", country: "IN" };
const bal = (e: { lines: { debit: number; credit: number }[] }) => Math.round(e.lines.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100;

test("sales, invoice-wise: same state CGST+SGST on credit; other state IGST received in bank", () => {
  const out = parseTradeGrid([SALES_SUMMARY_HEADERS,
    ["01-04-2026", "INV-1", "Asha Traders", "32AAAAA1111A1Z5", 10000, 18, "", "", ""],
    ["02-04-2026", "INV-2", "Bengaluru Co", "29BBBBB2222B1Z5", 5000, "12%", "Sales - Services", "HDFC Bank", "Consulting"],
  ], ctx)!;
  assert.equal(out.length, 2);
  const [a, b] = out;
  assert.equal(a.kind, "sales"); assert.equal(a.error, null);
  assert.deepEqual(a.lines.map(l => [l.ledger, l.debit, l.credit]), [["Asha Traders", 11800, 0], ["Sales", 0, 10000], ["Output CGST", 0, 900], ["Output SGST", 0, 900]]);
  assert.deepEqual(b.lines.map(l => [l.ledger, l.debit, l.credit]), [["HDFC Bank", 5600, 0], ["Sales - Services", 0, 5000], ["Output IGST", 0, 600]]);
  assert.equal(b.narration, "Consulting");
  assert.equal(bal(a), 0); assert.equal(bal(b), 0);
});

test("sales, item-wise: rows with the same invoice no. make one invoice with its items", () => {
  const out = parseTradeGrid([SALES_ITEM_HEADERS,
    ["05-04-2026", "INV-9", "Asha Traders", "32AAAAA1111A1Z5", "Rice 25kg", "1006", 10, "BAG", 1850, 5, "", "", ""],
    ["05-04-2026", "INV-9", "Asha Traders", "", "Sugar 1kg", "1701", 20, "KG", 45, 5, "", "", ""],
    ["06-04-2026", "INV-10", "Walk-in", "", "Rice 25kg", "1006", 1, "BAG", 1900, 5, "", "Cash", ""],
  ], ctx)!;
  assert.equal(out.length, 2);
  const [a, b] = out;
  assert.equal(a.itemWise, true); assert.equal(a.items.length, 2);
  assert.equal(a.items[0].taxable, 18500); assert.equal(a.items[1].taxable, 900);
  assert.equal(a.debit, 19400 + 970);
  assert.equal(bal(a), 0);
  assert.equal(b.lines[0].ledger, "Cash");
  assert.match(a.narration, /Sale to Asha Traders · Inv INV-9 · GSTIN 32AAAAA1111A1Z5 · Rice 25kg, Sugar 1kg/);
});

test("purchase, invoice-wise and item-wise: Dr Purchase + Input GST, Cr supplier", () => {
  const s = parseTradeGrid([PURCHASE_SUMMARY_HEADERS, ["03-04-2026", "B-77", "Kerala Supplies", "32CCCCC3333C1Z5", 20000, 18, "", "", ""]], ctx)!;
  assert.equal(s[0].kind, "purchase");
  assert.deepEqual(s[0].lines.map(l => [l.ledger, l.debit, l.credit]), [["Purchase", 20000, 0], ["Input CGST", 1800, 0], ["Input SGST", 1800, 0], ["Kerala Supplies", 0, 23600]]);
  const it = parseTradeGrid([PURCHASE_ITEM_HEADERS, ["04-04-2026", "B-78", "TN Mills", "33DDDDD4444D1Z5", "Cotton bale", "5201", 2, "NOS", 10000, 5, "Purchase - Raw material", "Federal Bank", ""]], ctx)!;
  assert.deepEqual(it[0].lines.map(l => [l.ledger, l.debit, l.credit]), [["Purchase - Raw material", 20000, 0], ["Input IGST", 1000, 0], ["Federal Bank", 0, 21000]]);
});

test("outside India: one VAT ledger", () => {
  const out = parseTradeGrid([SALES_SUMMARY_HEADERS, ["01-04-2026", "INV-1", "Dubai Co", "", 1000, 5, "", "", ""]], { country: "AE" })!;
  assert.deepEqual(out[0].lines.map(l => [l.ledger, l.debit, l.credit]), [["Dubai Co", 1050, 0], ["Sales", 0, 1000], ["Output VAT", 0, 50]]);
});

test("mistakes are named by row", () => {
  const out = parseTradeGrid([SALES_SUMMARY_HEADERS, ["31-31-2026", "INV-1", "Asha", "", 100, 18, "", "", ""], ["01-04-2026", "INV-2", "", "", 100, 18, "", "", ""], ["01-04-2026", "INV-3", "X", "BADGSTIN", 100, 18, "", "", ""]], ctx)!;
  assert.match(out[0].error!, /isn't a date/);
  assert.match(out[1].error!, /Customer is empty/);
  assert.match(out[2].error!, /GSTIN/);
});

test("other sheets are not mistaken for these templates", () => {
  assert.equal(parseTradeGrid([["Date", "Particulars", "Debit", "Credit", "Narration"]], ctx), null);
});

test("GST split: GSTIN state decides; no GSTIN → Place of Supply if given, else CGST+SGST", () => {
  const out = parseTradeGrid([SALES_SUMMARY_HEADERS,
    ["01-04-2026", "A1", "Kerala Co", "32AAAAA1111A1Z5", 1000, 18, "", "", "", "Karnataka"],
    ["01-04-2026", "A2", "Delhi Co", "07AAAAA1111A1Z5", 1000, 18, "", "", ""],
    ["01-04-2026", "A3", "Walk-in", "", 1000, 18, "", "Cash", ""],
    ["01-04-2026", "A4", "Online buyer", "", 1000, 18, "", "Cash", "", "Karnataka"],
    ["01-04-2026", "A5", "Local buyer", "", 1000, 18, "", "Cash", "", "32-Kerala"],
  ], ctx)!;
  const tax = (e: { lines: { ledger: string }[] }) => e.lines.map(l => l.ledger).filter(l => /GST/.test(l)).join(",");
  assert.deepEqual(out.map(tax), ["Output CGST,Output SGST", "Output IGST", "Output CGST,Output SGST", "Output IGST", "Output CGST,Output SGST"]);
});

test("GSTIN column under another heading (or no heading) still decides IGST", () => {
  const out = parseTradeGrid([["Invoice No", "Receiver Name", "GSTIN/UIN of Recipient", "Invoice Date", "GST %", "Taxable Value"],
    ["A-B2B/146", "Adkas", "29AHWPA2657C1Z8", "26-11-2026", 5, 10257.12],
    ["A-B2B/147", "Viora", "32ECBPA3004D1ZR", "26-11-2026", 5, 1766.67]], ctx)!;
  assert.equal(out[0].partyGstin, "29AHWPA2657C1Z8");
  assert.deepEqual(out[0].lines.map(l => l.ledger), ["Adkas", "Sales", "Output IGST"]);
  assert.equal(out[0].lines[2].credit, 512.86);
  assert.deepEqual(out[1].lines.map(l => l.ledger), ["Viora", "Sales", "Output CGST", "Output SGST"]);
});
