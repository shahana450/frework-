// GSTR-1 from Tally-style entries with 5% and 18% goods on one invoice, and from a CA's computation template.
import { test } from "node:test";
import assert from "node:assert/strict";
import { docsFromJournals, splitByRate, type SrcJournal } from "../../src/lib/gstr1Source";
import { docsFromTemplate } from "../../src/lib/gstr1Template";
import { buildGstr1 } from "../../src/lib/gstr1";

const j = (no: string, lines: [string, number, number][], gst?: string): SrcJournal => ({ id: no, entry_no: `TLY-B2B ${no}`, date: "2026-11-30", type: "sales", reference_no: no, party_name: null, contact_id: null, total: lines.reduce((s, l) => s + l[1], 0), metadata: gst ? { gstr1: { gstin: gst } } : null, lines: lines.map(([account, dr, cr]) => ({ account, dr, cr })) });

test("mixed 5% + 18% invoice splits by rate: taxable = tax ÷ rate (GENR TEG/26-27/133)", () => {
  const items = splitByRate(j("TEG/26-27/133", [["GENR AUTOMATION", 80900, 0], ["SALES@5%", 0, 65669], ["Inter State  Sales@12%", 0, 3400], ["SALES @18%", 0, 7100], ["OUTPUT CGST 9%", 0, 639], ["OUTPUT SGST 9%", 0, 639], ["OUT PUT CGST 2.5%", 0, 1726.73], ["OUT PUT SGST 2.5%", 0, 1726.73]]).lines, "invoice")!;
  assert.deepEqual(items.map(i => [i.rate, i.taxable, i.cgst]), [[5, 69069.2, 1726.73], [18, 7100, 639]]);
});

test("IGST invoice to Karnataka becomes B2B with IGST by rate (RENEWG TEG/26-27/143)", () => {
  const docs = docsFromJournals([j("TEG/26-27/143", [["RENEWG POWER LLP", 280172, 0], ["SALES@5%", 0, 236608], ["SALES @18%", 0, 26892.5], ["OUT PUT IGST 5%", 0, 11830.4], ["OUT PUT IGST 18%", 0, 4840.65]], "29ABLFR4065J1ZM")], []);
  assert.equal(docs[0].party, "RENEWG POWER LLP");
  assert.equal(docs[0].gstin, "29ABLFR4065J1ZM");
  const g = buildGstr1("32AAMFT8431G1Z3", "Kerala", "2026-11", docs);
  const b2b = g.totals.find(t => t.section.startsWith("B2B"))!;
  assert.equal(b2b.igst, 16671.05); assert.equal(b2b.taxable, 263500.5);
});

test("B2C mixed invoice is no longer zero (B2C/286)", () => {
  const docs = docsFromJournals([j("B2C/286_2026-27", [["ABDUSSALAM O P", 200000, 0], ["SALES@5%", 0, 133333.33], ["SALES @18%", 0, 50847.46], ["OUT PUT CGST 2.5%", 0, 3333.33], ["OUT PUT SGST 2.5%", 0, 3333.33], ["OUTPUT CGST 9%", 0, 4576.27], ["OUTPUT SGST 9%", 0, 4576.27]])], []);
  const tx = docs[0].items.reduce((s, i) => s + i.taxable, 0);
  assert.ok(Math.abs(tx - 184180.8) < 1);
});

test("template rows → GSTR-1 (B2B by rate, B2C summary, tax worked out when blank)", () => {
  const { docs, problems } = docsFromTemplate([
    { section: "B2B", no: "TEG/26-27/141", party: "COOL HILLS", gstin: "32BJAPT6856K1ZS", date: "2026-11-30", value: 2150000, rate: 5, taxable: 1433333.33, cgst: 35833.33, sgst: 35833.33, state: "kerala" },
    { section: "B2B", no: "TEG/26-27/141", party: "COOL HILLS", gstin: "32BJAPT6856K1ZS", date: "2026-11-30", value: 2150000, rate: 18, taxable: 546610.16, cgst: 49194.91, sgst: 49194.91, state: "kerala" },
    { section: "B2B", no: "TEG/26-27/144", party: "RENEWG POWER LLP", gstin: "29ABLFR4065J1ZM", date: "2026-11-30", value: 30000, rate: 18, taxable: 25423.68, state: "Karnataka" },
    { section: "B2C", rate: 18, taxable: 3001701.5, state: "KERALA" },
  ], "2026-11", "Kerala");
  assert.equal(problems.length, 0);
  const g = buildGstr1("32AAMFT8431G1Z3", "Kerala", "2026-11", docs);
  const b2b = g.totals.find(t => t.section.startsWith("B2B"))!, b2c = g.totals.find(t => t.section.startsWith("B2C small"))!;
  assert.equal(b2b.count, 2); assert.equal(b2b.igst, 4576.26);
  assert.equal(b2c.taxable, 3001701.5); assert.equal(b2c.cgst, 270153.14);
});

test("'OUT PUT IGST' (Tally spelling with a space) is output tax", async () => {
  const { taxKind } = await import("../../src/lib/gstr1Source");
  assert.equal(taxKind("OUT PUT IGST 18%"), "igst");
});

test("Tally voucher's own party GSTIN is read", async () => {
  const { parseTallyVouchers } = await import("../../src/lib/tallyUtils");
  const v = parseTallyVouchers(`<VOUCHER><DATE>20261104</DATE><VOUCHERTYPENAME>B2B</VOUCHERTYPENAME><VOUCHERNUMBER>TEG/26-27/133</VOUCHERNUMBER><PARTYGSTIN>32AXLPV5730A1ZM</PARTYGSTIN><PARTYLEDGERNAME>GENR AUTOMATION</PARTYLEDGERNAME><ALLLEDGERENTRIES.LIST><LEDGERNAME>GENR AUTOMATION</LEDGERNAME><AMOUNT>-80900</AMOUNT></ALLLEDGERENTRIES.LIST><ALLLEDGERENTRIES.LIST><LEDGERNAME>SALES@5%</LEDGERNAME><AMOUNT>80900</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>`)[0];
  assert.equal(v.partyGstin, "32AXLPV5730A1ZM"); assert.equal(v.partyName, "GENR AUTOMATION");
});

test("template HSN: from the row, else the code for that rate; no HSN warning", () => {
  const { docs } = docsFromTemplate([{ section: "B2B", no: "T/1", gstin: "32BJAPT6856K1ZS", date: "2026-11-30", rate: 5, taxable: 1000 }, { section: "B2C", rate: 18, taxable: 500, state: "Kerala", hsn: "998319" }], "2026-11", "Kerala", { "5": "998719" });
  assert.equal(docs.find(d => d.no === "T/1")!.items[0].hsn, "998719");
  const g = buildGstr1("32AAMFT8431G1Z3", "Kerala", "2026-11", docs);
  assert.ok(!g.issues.some(i => /HSN/.test(i.text)));
});
