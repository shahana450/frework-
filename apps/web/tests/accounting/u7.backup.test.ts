// Backup & Restore: every id renewed, every link follows it, ledgers' parent groups restored first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { remapBackup, parentsFirst, readBackup, backupFileName } from "../../src/lib/backup";

const file = {
  format: "frebook-backup" as const, version: 1, app: "FreBook" as const, exported_at: "2026-12-16T10:00:00Z",
  business: { id: "B1", name: "Nobexe", owner_id: "U-old", gstin: "32AAAAA0000A1Z5", tally_company: "Nobexe", wa_number: "91999" },
  tables: {
    fw_fin_chart_of_accounts: [{ id: "L2", business_id: "B1", name: "Rent", parent_id: "L1" }, { id: "L1", business_id: "B1", name: "Indirect Expenses", parent_id: null }],
    fw_fin_journals: [{ id: "J1", business_id: "B1", created_by: "U-old", metadata: { lines: ["L2"] } }],
    fw_fin_journal_lines: [{ id: "X1", journal_id: "J1", account_id: "L2", dr_amount: 500 }],
  },
  counts: {},
};

test("restore remaps ids, links, users and drops outside links", () => {
  let n = 0;
  const { tables, business, map } = remapBackup(file, "NEW", "U-me", () => `n${++n}`);
  const L2 = map.get("L2"), L1 = map.get("L1"), J1 = map.get("J1");
  assert.equal(tables.fw_fin_chart_of_accounts[0].parent_id, L1);
  assert.equal(tables.fw_fin_chart_of_accounts[0].business_id, "NEW");
  assert.equal(tables.fw_fin_journal_lines[0].journal_id, J1);
  assert.equal(tables.fw_fin_journal_lines[0].account_id, L2);
  assert.deepEqual(tables.fw_fin_journals[0].metadata, { lines: [L2] });
  assert.equal(tables.fw_fin_journals[0].created_by, "U-me");
  assert.equal(business.id, undefined); assert.equal(business.owner_id, undefined);
  assert.equal(business.tally_company, undefined); assert.equal(business.wa_number, undefined);
  assert.equal(business.gstin, "32AAAAA0000A1Z5");
  const layers = parentsFirst(tables.fw_fin_chart_of_accounts);
  assert.equal(layers[0][0].name, "Indirect Expenses");
  assert.equal(layers[1][0].name, "Rent");
});

test("backup file opens gzipped, refuses other files", () => {
  assert.equal(readBackup(gzipSync(Buffer.from(JSON.stringify(file)))).business.name, "Nobexe");
  assert.throws(() => readBackup(Buffer.from("hello")), /isn't a FreBook backup/);
  assert.equal(backupFileName("Malabar Stons & Co.", new Date("2026-12-16")), "Malabar-Stons-Co-2026-12-16.frebook");
});
