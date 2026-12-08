import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicates, deleteAttempts, deleteVoucherXml, deletedInReply, freworkIdOf, freworkNoOf } from "../../src/lib/tallyDuplicates";

const v = (o: Partial<{ date: string; voucherType: string; voucherNumber: string; narration: string; guid: string; masterId: string; remoteId: string; amt: number; party: string }>) => ({
  date: o.date ?? "2026-04-05", voucherType: o.voucherType ?? "Sales", voucherNumber: o.voucherNumber ?? "1", narration: o.narration ?? "",
  guid: o.guid ?? null, masterId: o.masterId ?? null, remoteId: o.remoteId ?? null,
  lines: [{ ledgerName: o.party ?? "ABC Traders", amount: o.amt ?? 1180, isDeemed: true }, { ledgerName: "Sales", amount: (o.amt ?? 1180), isDeemed: false }],
});

test("identical vouchers form one group; the FreBook-pushed copy (else the first entered) is kept", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const g = findDuplicates([
    v({ guid: "g-2", masterId: "20", voucherNumber: "7", narration: "Sale" }),
    v({ guid: `frework-${id}`, remoteId: `frework-${id}`, masterId: "30", voucherNumber: "8", narration: "Sale [FW INV/0001]" }),
    v({ guid: "g-3", masterId: "10", voucherNumber: "9", narration: "Sale" }),
    v({ guid: "g-4", amt: 500 }),
  ]);
  const exact = g.filter(x => x.kind === "exact");
  assert.equal(exact.length, 1);
  assert.equal(exact[0].vouchers.length, 3);
  assert.equal(exact[0].keep, `frework-${id}`);
  assert.equal(freworkIdOf(exact[0].vouchers[1]), id);
  assert.equal(freworkNoOf(exact[0].vouchers[1]), "INV/0001");
});

test("without a FreBook copy the earliest Master ID is kept; different amounts are not duplicates", () => {
  const g = findDuplicates([v({ guid: "a", masterId: "50" }), v({ guid: "b", masterId: "12" }), v({ guid: "c", amt: 99 })]);
  const exact = g.filter(x => x.kind === "exact");
  assert.equal(exact.length, 1);
  assert.equal(exact[0].keep, "b");
});

test("same type and number with different details is shown for review, not as an exact copy", () => {
  const g = findDuplicates([v({ guid: "a", voucherNumber: "15", amt: 100 }), v({ guid: "b", voucherNumber: "15", amt: 200 }), v({ guid: "c", voucherNumber: "15", voucherType: "Purchase", amt: 300 })]);
  assert.deepEqual(g.map(x => x.kind), ["number"]);
  assert.equal(g[0].vouchers.length, 2);
});

test("delete request targets the GUID, and the reply is read", () => {
  const x = deleteVoucherXml({ guid: "abc-1", voucherType: "Sales", date: "2026-04-05" }, "My Co & Sons");
  assert.match(x, /REMOTEID="abc-1"/);
  assert.match(x, /ACTION="Delete"/);
  assert.match(x, /<DATE>20260405<\/DATE>/);
  assert.match(x, /My Co &amp; Sons/);
  assert.equal(deletedInReply("<RESPONSE><CREATED>0</CREATED><DELETED>1</DELETED></RESPONSE>"), true);
  assert.equal(deletedInReply("<RESPONSE><DELETED>0</DELETED><LINEERROR>Voucher not found</LINEERROR></RESPONSE>"), false);
});

test("the same voucher read twice (same GUID / Master ID) is one voucher, not a duplicate", () => {
  const one = v({ guid: "g-919", masterId: "919" });
  assert.equal(findDuplicates([one, { ...one }, { ...one }]).length, 0);
  assert.equal(findDuplicates([one, { ...one }, v({ guid: "g-920", masterId: "920" })]).filter(x => x.kind === "exact").length, 1);
});

test("same day, same amount, different narration (bank charges with different UTRs) are not duplicates", () => {
  const g = findDuplicates([v({ guid: "a", masterId: "1", narration: "CHARGES IMPS/626916277733" }), v({ guid: "b", masterId: "2", narration: "CHARGES IMPS/626915584666" })]);
  assert.equal(g.filter(x => x.kind === "exact").length, 0);
  assert.equal(findDuplicates([v({ guid: "a", masterId: "1", narration: "Rent" }), v({ guid: "b", masterId: "2", narration: "Rent [FW JV-9]" })]).filter(x => x.kind === "exact").length, 1);
});

test("delete tries Master ID (date as 25-Aug-2026) first, then the number when unique, then the ids", () => {
  const a = deleteAttempts({ guid: "g1", remoteId: "frework-x", masterId: "7963", voucherType: "Payment", date: "2026-08-25", voucherNumber: "108" }, true);
  assert.match(a[0], /DATE="25-Aug-2026" TAGNAME="MASTERID" TAGVALUE="7963"/);
  assert.match(a[1], /DATE="25-Aug-2026" TAGNAME="Voucher Number" TAGVALUE="108"/);
  assert.match(a[2], /DATE="20260825" TAGNAME="MASTERID"/);
  assert.ok(a.some(x => /REMOTEID="frework-x"/.test(x)) && a.some(x => /REMOTEID="g1"/.test(x)));
  assert.equal(deleteAttempts({ masterId: "1", voucherType: "Payment", date: "2026-08-25", voucherNumber: "108" }, false).length, 2);
  assert.equal(deletedInReply("<LINEERROR>Voucher does not exist!</LINEERROR><DELETED>0</DELETED>"), false);
});
