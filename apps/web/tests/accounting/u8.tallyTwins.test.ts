// Before pushing to Tally: an entry with the same date, amount and party already in Tally is flagged as a duplicate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findTwin } from "../../src/lib/tallyTwins";
import type { TallyVoucher } from "../../src/lib/tallyUtils";

const line = (n: string, amt: number) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${n}</LEDGERNAME><AMOUNT>${amt}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
const xml = (date: string, party: string | null, lines: string) =>
  `<ENVELOPE><VOUCHER REMOTEID="frework-J1" VCHTYPE="Payment"><DATE>${date}</DATE>${party ? `<PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>` : ""}${lines}</VOUCHER></ENVELOPE>`;
const tv = (o: Partial<TallyVoucher> & { lines: TallyVoucher["lines"] }): TallyVoucher => ({ date: "2026-12-10", voucherType: "Payment", voucherNumber: "7", narration: "", ...o });

test("same date, amount and party in Tally → twin", () => {
  const x = xml("20261210", "Ravi Traders", line("Ravi Traders", -25000) + line("HDFC Bank", 25000));
  const tally = [tv({ lines: [{ ledgerName: "Ravi Traders", amount: 25000, isDeemed: true }, { ledgerName: "HDFC Bank", amount: 25000, isDeemed: false }] })];
  const t = findTwin("J1", x, tally, new Set());
  assert.equal(t?.twin.vno, "7"); assert.equal(t?.twin.party, "Ravi Traders");
});

test("different party, amount or date → no twin; this entry's own voucher → no twin", () => {
  const x = xml("20261210", "Ravi Traders", line("Ravi Traders", -25000) + line("HDFC Bank", 25000));
  const other = tv({ lines: [{ ledgerName: "Sita Stores", amount: 25000, isDeemed: true }, { ledgerName: "HDFC Bank", amount: 25000, isDeemed: false }] });
  assert.equal(findTwin("J1", x, [other], new Set()), null);
  assert.equal(findTwin("J1", x, [tv({ date: "2026-12-11", lines: [{ ledgerName: "Ravi Traders", amount: 25000, isDeemed: true }] })], new Set()), null);
  assert.equal(findTwin("J1", x, [tv({ lines: [{ ledgerName: "Ravi Traders", amount: 2500, isDeemed: true }] })], new Set()), null);
  const self = tv({ remoteId: "frework-J1", lines: [{ ledgerName: "Ravi Traders", amount: 25000, isDeemed: true }] });
  assert.equal(findTwin("J1", x, [self], new Set()), null);
});

test("no party ledger: the expense ledger counts, not the bank", () => {
  const x = xml("20261210", null, line("Rent", -15000) + line("HDFC Bank", 15000));
  const sameRent = tv({ lines: [{ ledgerName: "Rent", amount: 15000, isDeemed: true }, { ledgerName: "SBI Bank", amount: 15000, isDeemed: false }] });
  const otherExp = tv({ lines: [{ ledgerName: "Salary", amount: 15000, isDeemed: true }, { ledgerName: "HDFC Bank", amount: 15000, isDeemed: false }] });
  assert.ok(findTwin("J1", x, [sameRent], new Set()));
  assert.equal(findTwin("J1", x, [otherExp], new Set()), null);
});
