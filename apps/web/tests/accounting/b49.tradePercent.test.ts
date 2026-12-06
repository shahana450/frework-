// Sales sheet with Excel percentage cells (18% kept as 0.18), its own CGST / SGST amounts and invoice value, and an
// invoice split over two rows (18% and 5%) — the case where tax came out as 0.18% instead of 18%.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTradeGrid, normRate, rebuildTrade } from "../../src/lib/tradeTemplate";

const H = ["Date", "Invoice No", "Customer", "Customer GSTIN", "HSN Code", "Invoice Value", "Tax Rate", "Taxable Value", "CGST", "SGST"];
const ctx = { homeGstin: "32AAAAA0000A1Z5", country: "IN" };

test("Excel percentage cells: 0.18 is 18%, 0.05 is 5%; 0.25% and 0.1% stay as they are", () => {
  assert.equal(normRate(0.18), 18);
  assert.equal(normRate(0.05), 5);
  assert.equal(normRate(0.28), 28);
  assert.equal(normRate(0.015), 1.5);
  assert.equal(normRate(18), 18);
  assert.equal(normRate(0.25), 0.25);
  assert.equal(normRate(0.1), 0.1);
});

test("row with 0.18 rate and its own CGST/SGST: tax ₹2,602.08 each, party pays the invoice value, 16 paise to Round Off", () => {
  const out = parseTradeGrid([H, ["01-08-2026", "MSC/26-27/11", "HiLITE INTERIORS LLP", "32AAGFH8358G1ZB", "6810", 34116, 0.18, 28912, 2602.08, 2602.08]], ctx)!;
  const e = out[0];
  assert.equal(e.error, null);
  assert.equal(e.items[0].gst_rate, 18);
  const line = (l: string) => e.lines.find(x => x.ledger === l)!;
  assert.equal(line("HiLITE INTERIORS LLP").debit, 34116);
  assert.equal(line("Sales").credit, 28912);
  assert.equal(line("Output CGST").credit, 2602.08);
  assert.equal(line("Output SGST").credit, 2602.08);
  assert.equal(line("Round Off").debit, 0.16);
  const dr = e.lines.reduce((s, l) => s + l.debit, 0), cr = e.lines.reduce((s, l) => s + l.credit, 0);
  assert.ok(Math.abs(dr - cr) < 0.001);
  assert.equal(e.warning, null);
});

test("without tax columns, 0.18 in the rate cell still works out 18%", () => {
  const e = parseTradeGrid([["Date", "Invoice No", "Customer", "Taxable Value", "GST %"], ["05-08-2026", "12", "Faheem Palazhi", 10524.6, 0.18]], ctx)![0];
  const tax = e.lines.filter(l => /Output [CS]GST/.test(l.ledger)).reduce((s, l) => s + l.credit, 0);
  assert.equal(Math.round(tax * 100) / 100, 1894.43);           // 18% of 10,524.60 (CGST 947.22 + SGST 947.21)
  assert.equal(e.debit, 12419.03);
});

test("one invoice split over two rows (18% and 5%) is one entry matching the invoice value", () => {
  const rows = [H,
    ["08-09-2026", "MSC/26-27/15", "Calicut Landmark", "32AACCC9277C1ZU", "9985", 226049.4, 0.18, 177330, 15959.7, 15959.7],
    ["08-09-2026", "MSC/26-27/15", "Calicut Landmark", "32AACCC9277C1ZU", "9985", 226049.4, 0.05, 16000, 400, 400]];
  const out = parseTradeGrid(rows, ctx)!;
  assert.equal(out.length, 1);
  assert.equal(out[0].items.length, 2);
  assert.equal(out[0].debit, 226049.4);
  assert.equal(out[0].warning, null);
  assert.ok(!out[0].lines.some(l => l.ledger === "Round Off"));
});

test("an invoice value far from taxable + tax is flagged; editing and rebuilding clears it", () => {
  const e = parseTradeGrid([H, ["05-05-2026", "7", "ABC", "", "", 50000, 0.18, 30000, 2700, 2700]], ctx)![0];
  assert.match(e.warning ?? "", /Invoice value in the sheet is 50000.00/);
  e.items[0].taxable = 42372.88; e.items[0].cgst = 3813.56; e.items[0].sgst = 3813.56;
  rebuildTrade(e);
  assert.equal(e.warning, null);
  assert.equal(e.debit, 50000);
});

import { explainTallyError, parseImportReply } from "../../src/lib/integrations/tally";
test("Tally refusing without a reason: plain causes, and the date named in Educational mode", () => {
  assert.match(parseImportReply("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS></RESPONSE>").error ?? "", /^Tally rejected the voucher \| Tally replied: errors 1$/);
  assert.equal(parseImportReply("<RESPONSE><ERRORS>1</ERRORS><ERRORMSG>Period is closed</ERRORMSG></RESPONSE>").error, "Period is closed");
  assert.match(explainTallyError("Tally rejected the voucher", true, null, "2026-09-08"), /Educational mode.*08-09-2026/);
  assert.match(explainTallyError("Tally rejected the voucher", false, null, "2026-09-08"), /refused it without a reason \(dated 08-09-2026\)/);
  assert.equal(explainTallyError("Ledger X does not exist", false).includes("couldn't be created"), true);
});

import { voucherXml, billRefOf } from "../../src/lib/integrations/tally";
test("Tally sales voucher: the customer line carries the invoice as a bill reference (bill-wise ledgers need it)", () => {
  const x = voucherXml({ id: "j1", entry_no: "INV/2026-27/0022", date: "2026-09-08", narration: "Sale to CALICUT LAND MARK · Inv MSC/26-27/15", type: "sales", billRef: billRefOf("Sale to CALICUT LAND MARK · Inv MSC/26-27/15"), lines: [
    { dr: 226049.4, cr: 0, account: { name: "CALICUT LAND MARK", type: "asset", sub_type: "trade_receivables" } },
    { dr: 0, cr: 193330, account: { name: "Sales", type: "income", sub_type: null } },
    { dr: 0, cr: 32719.4, account: { name: "Output CGST", type: "liability", sub_type: null } },
  ] });
  assert.equal((x.match(/<BILLALLOCATIONS\.LIST>/g) ?? []).length, 1);
  assert.match(x, /<LEDGERNAME>CALICUT LAND MARK<\/LEDGERNAME>[\s\S]*?<BILLALLOCATIONS\.LIST><NAME>MSC\/26-27\/15<\/NAME><BILLTYPE>New Ref<\/BILLTYPE><AMOUNT>-226049\.40<\/AMOUNT>/);
  assert.match(x, /<REFERENCE>MSC\/26-27\/15<\/REFERENCE>/);
  assert.equal(billRefOf("Paid rent"), null);
  assert.equal(billRefOf("x", { gst_invoice: { invoice_no: "B-9" } }), "B-9");
});

test("an unexplained refusal keeps Tally's own reply", () => {
  const r = parseImportReply("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><IGNORED>0</IGNORED></RESPONSE>");
  assert.match(r.error ?? "", /Tally replied: errors 1/);
  assert.match(explainTallyError(r.error!, false, null, "2026-09-08"), /Tally's reply: errors 1/);
});

import { diagnoseTallyLedgers, ledgerDiagnosisMessage } from "../../src/lib/integrations/tally";
test("a refused voucher: the ledger that doesn't match Tally is named in plain words", () => {
  const x = voucherXml({ id: "j", entry_no: "INV/47", date: "2026-09-08", narration: "Goods sold on credit", type: "sales", lines: [
    { dr: 209249.4, cr: 0, account: { name: "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD", type: "asset", sub_type: "trade_receivables" } },
    { dr: 0, cr: 177330, account: { name: "Sales", type: "income", sub_type: null } },
    { dr: 0, cr: 31919.4, account: { name: "Output CGST", type: "liability", sub_type: null } },
  ] });
  const base = { "Sales": "Sales Accounts", "Output CGST": "Duties & Taxes" };
  const spelled = diagnoseTallyLedgers(x, { ...base, "Calicut Land Mark Builders and Developers Private Limited": "Sundry Debtors" });
  assert.match(spelled.problem ?? "", /Tally has this ledger as “Calicut Land Mark Builders and Developers Private Limited”/);
  const wrongGroup = diagnoseTallyLedgers(x, { ...base, "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD": "Sundry Creditors" });
  assert.equal(wrongGroup.problem, null);                                // creditor group is allowed (a party)
  const asIncome = diagnoseTallyLedgers(x, { ...base, "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD": "Indirect Incomes" });
  assert.match(asIncome.problem ?? "", /is under “Indirect Incomes”/);
  const fine = diagnoseTallyLedgers(x, { ...base, "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD": "Sundry Debtors" });
  assert.equal(fine.problem, null);
  assert.equal(fine.party, "CALICUT LAND MARK BUILDERS AND DEVELOPERS PVT LTD");
  assert.match(ledgerDiagnosisMessage(fine), /refused it without a reason. One of its ledgers/);
  assert.match(diagnoseTallyLedgers(x, base).problem ?? "", /isn't in this Tally company/);
});

test("a refused Journal: no party-group advice, just its ledgers, short", () => {
  const x = voucherXml({ id: "j", entry_no: "JV/1", date: "2026-10-27", narration: "Purchase from X", type: "journal", lines: [
    { dr: 1200, cr: 0, account: { name: "Office Expenses", type: "expense", sub_type: null } },
    { dr: 216, cr: 0, account: { name: "Input Cgst", type: "asset", sub_type: null } },
    { dr: 0, cr: 1416, account: { name: "CORPORATE SOLUTIONS WORLD AHEAD", type: "liability", sub_type: "trade_payables" } },
  ] });
  const d = diagnoseTallyLedgers(x, { "Office Expenses": "Indirect Expenses", "Input Cgst": "Duties & Taxes", "CORPORATE SOLUTIONS WORLD AHEAD": "Sundry Creditors" });
  assert.equal(d.party, null);
  const m = ledgerDiagnosisMessage(d);
  assert.match(m, /Office Expenses, Input Cgst, CORPORATE SOLUTIONS WORLD AHEAD/);
  assert.ok(!/Sundry Debtors/.test(m) && m.length < 400 && /tally\.imp/.test(m));
});

import { partyDuplicates } from "../../src/lib/partyDuplicate";
test("same party, same day, same amount is a likely duplicate — in the books or twice in one upload", () => {
  const d = partyDuplicates([
    { key: "10", date: "2026-08-01", party: "HiLITE Interiors LLP", amount: 34116 },
    { key: "11", date: "2026-08-01", party: "HILITE INTERIORS LLP.", amount: 34116 },
    { key: "12", date: "2026-08-02", party: "HiLITE Interiors LLP", amount: 34116 },
    { key: "13", date: "2026-10-23", party: "Teju Associates", amount: 92295 },
  ], [{ date: "2026-10-23", party: "TEJU ASSOCIATES", amount: 92295, entry_no: "INV/2026-27/0023" }]);
  assert.equal(d.has("10"), false);
  assert.match(d.get("11") ?? "", /row 10 in this upload/);
  assert.equal(d.has("12"), false);                      // another day
  assert.match(d.get("13") ?? "", /INV\/2026-27\/0023 already in your books/);
});

import { voucherKind, isGoodsLedger } from "../../src/lib/voucherSeries";
test("purchases of goods are Purchase vouchers; expenses are Journal (or Payment when paid at once)", () => {
  const line = (name: string, dr: number, cr: number, cashBank = false, group: string | null = null) => ({ cashBank, dr, cr, isGoodsPurchase: dr > 0 && isGoodsLedger(name, group) });
  assert.equal(voucherKind("purchase", [line("Purchase", 48000, 0), line("Input Igst", 2400, 0), line("Mahato Stones Works", 0, 50400)]), "purchase");
  assert.equal(voucherKind("purchase", [line("Professional Fees", 1200, 0), line("Input Cgst", 108, 0), line("Corporate Solutions", 0, 1416)]), "journal");
  assert.equal(voucherKind("purchase", [line("Office Expenses", 7627.13, 0), line("Cash", 0, 7627.13, true)]), "payment");
  assert.equal(voucherKind("purchase", [line("Granite Slabs", 10000, 0, false, "stock"), line("Supplier", 0, 10000)]), "purchase");
  assert.equal(voucherKind("purchase", [line("Raw material", 5000, 0), line("Supplier", 0, 5000)]), "purchase");
  assert.equal(isGoodsLedger("Purchase @18%", null), true);
  assert.equal(isGoodsLedger("Advertisement & Marketing", null), false);
  assert.equal(isGoodsLedger("Anything", "indirect_expense"), false);
});

import { twoBToTradeEntries, twoBPeriodOf } from "../../src/lib/twoBEntries";
test("GSTR-2B bills become purchase rows: supplier, bill no., tax as reported; credit notes as debit notes", () => {
  const [bill, note] = twoBToTradeEntries([
    { gstin: "32AAACC1234C1Z5", supplier: "CORPORATE SOLUTIONS WORLD AHEAD", docNo: "GST/825/26-27", date: "2026-02-20", taxable: 1500, value: 1770, igst: 0, cgst: 135, sgst: 135, cess: 0, note: false, rcm: false, itcAvailable: true },
    { gstin: "29BBBBB2222B1Z5", supplier: "TN Mills", docNo: "CN-4", date: "2026-02-21", taxable: -1000, value: -1180, igst: -180, cgst: 0, sgst: 0, cess: 0, note: true, rcm: false, itcAvailable: true },
  ], "Feb 2026");
  assert.equal(bill.party, "CORPORATE SOLUTIONS WORLD AHEAD");
  assert.equal(bill.invoiceNo, "GST/825/26-27");
  assert.deepEqual(bill.lines.map(l => [l.ledger, l.debit, l.credit]), [["Purchase", 1500, 0], ["Input CGST", 135, 0], ["Input SGST", 135, 0], ["CORPORATE SOLUTIONS WORLD AHEAD", 0, 1770]]);
  assert.match(bill.narration, /from GSTR-2B Feb 2026/);
  assert.equal(note.voucherType, "debit_note");
  assert.equal(note.lines.find(l => l.ledger === "TN Mills")?.debit, 1180);
  assert.equal(twoBPeriodOf("022026_32AAKCP2489H1Z7_GSTR2B_23092026.xlsx"), "Feb 2026");
});

import { natureOf, mainLedgerOf } from "../../src/lib/voucherNature";
test("voucher type from the nature of the transaction", () => {
  const row = (lines: [string, number, number][]) => ({ row: 1, date: "2026-04-01", narration: "", debit: 0, credit: 0, error: null, lines: lines.map(([ledger, debit, credit]) => ({ ledger, debit, credit })) });
  assert.equal(natureOf(row([["Rent", 25000, 0], ["Bank Account", 0, 25000]])), "payment");
  assert.equal(natureOf(row([["ABC", 11800, 0], ["Sales", 0, 10000], ["Output GST", 0, 1800]])), "sales");
  assert.equal(natureOf(row([["Cash", 11800, 0], ["Sales", 0, 10000], ["Output GST", 0, 1800]])), "sales");
  assert.equal(natureOf(row([["Purchase", 25000, 0], ["xyz", 0, 25000]])), "purchase");
  assert.equal(natureOf(row([["Rent", 25000, 0], ["xyz", 0, 25000]])), "journal");
  assert.equal(natureOf(row([["Cash", 5000, 0], ["Commission Received", 0, 5000]])), "receipt");
  assert.equal(natureOf(row([["HDFC Bank", 5000, 0], ["Cash", 0, 5000]])), "contra");
  assert.equal(mainLedgerOf(row([["Rent", 25000, 0], ["Bank Account", 0, 25000]])), "Rent");
  assert.equal(mainLedgerOf(row([["Cash", 11800, 0], ["Sales", 0, 10000], ["Output GST", 0, 1800]])), "Sales");
  const trade = { ...row([]), kind: "purchase" as const, ledger: "Purchase", settledIn: "", party: "JUST DIAL" };
  assert.equal(natureOf(trade as never), "purchase");
  assert.equal(natureOf({ ...trade, lineNames: { Purchase: "Advertisement & Marketing" } } as never), "journal");
  assert.equal(natureOf({ ...trade, lineNames: { Purchase: "Advertisement & Marketing" }, settledIn: "HDFC Bank" } as never), "payment");
});
