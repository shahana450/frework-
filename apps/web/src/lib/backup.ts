// FreBook backup file (.frebook): one business's books — ledgers, entries and their lines, parties, items, stock,
// financial years, invoices — as gzipped JSON. Restoring makes a NEW business from it; existing books are never touched.
import { gzipSync, gunzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";

export const BACKUP_FORMAT = "frebook-backup";
export const BACKUP_VERSION = 1;

type Row = Record<string, unknown>;
/** In restore order: anything a row points to is restored before it. Lines are read through their entry. */
export const BACKUP_TABLES: { table: string; via?: "journal" }[] = [
  { table: "fw_fin_financial_years" },
  { table: "fw_fin_chart_of_accounts" },
  { table: "fw_fin_godowns" },
  { table: "fw_fin_items" },
  { table: "fw_fin_contacts" },
  { table: "fw_fin_tax_rules" },
  { table: "fw_fin_journals" },
  { table: "fw_fin_journal_lines", via: "journal" },
  { table: "fw_fin_stock_moves" },
  { table: "fw_fin_invoice_docs" },
];

export type BackupFile = {
  format: typeof BACKUP_FORMAT; version: number; app: "FreBook"; exported_at: string;
  business: Row; tables: Record<string, Row[]>; counts: Record<string, number>;
};

const SECRET = /password|secret|token|api_key|credential|otp/i;
// Links to outside systems are not carried over: a restored copy must never push into the original's Tally, Zoho or WhatsApp
const LINKED = /tally|zoho|qbo|quickbooks|whatsapp|^wa_|portal|connection|webhook/i;
const BUSINESS_DROP = /^(id|owner_id|created_at|updated_at|deleted_at|purge_at|is_test)$/;
const USER_COL = /(^|_)(user_id|owner_id|created_by|updated_by|approved_by|confirmed_by|posted_by|actor_id|reviewed_by|deleted_by)$/;

/** The books themselves: a backup without any of these is refused rather than made incomplete. */
const CORE = new Set(["fw_fin_financial_years", "fw_fin_chart_of_accounts", "fw_fin_contacts", "fw_fin_journals", "fw_fin_journal_lines"]);

async function readPaged(read: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, table: string): Promise<Row[] | null> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await read(from);
    if (error) { if (CORE.has(table)) throw new Error(`${table}: ${error.message}`); return null; }   // optional table missing: left out
    out.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) return out;
  }
}

async function readAll(sb: SupabaseClient, table: string, bizId: string, via: "journal" | undefined, journalIds: string[]): Promise<Row[] | null> {
  if (via !== "journal") return readPaged(from => sb.from(table).select("*").eq("business_id", bizId).order("id").range(from, from + 999), table);
  // Lines belong to entries: read them by entry id, 200 entries at a time
  const out: Row[] = [];
  for (let i = 0; i < journalIds.length; i += 200) {
    const ids = journalIds.slice(i, i + 200);
    const rows = await readPaged(from => sb.from(table).select("*").in("journal_id", ids).order("id").range(from, from + 999), table);
    out.push(...(rows ?? []));
  }
  return out;
}

/** Reads one business into a backup file (gzipped JSON). */
export async function buildBackup(sb: SupabaseClient, bizId: string): Promise<{ bytes: Buffer; file: BackupFile }> {
  const { data: business, error } = await sb.from("fw_fin_businesses").select("*").eq("id", bizId).single();
  if (error || !business) throw new Error("Business not found");
  const tables: Record<string, Row[]> = {};
  for (const t of BACKUP_TABLES) {
    const rows = await readAll(sb, t.table, bizId, t.via, (tables.fw_fin_journals ?? []).map(j => String(j.id)));
    if (rows) tables[t.table] = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET.test(k))));
  }
  const file: BackupFile = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, app: "FreBook", exported_at: new Date().toISOString(),
    business: Object.fromEntries(Object.entries(business as Row).filter(([k]) => !SECRET.test(k))),
    tables, counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
  };
  return { bytes: gzipSync(Buffer.from(JSON.stringify(file))), file };
}

/** Opens a backup file (gzipped or plain JSON); throws a plain-English error if it isn't one. */
export function readBackup(bytes: Uint8Array): BackupFile {
  let text: string;
  try { text = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : Buffer.from(bytes)).toString("utf8"); }
  catch { throw new Error("This file is damaged or isn't a FreBook backup."); }
  let f: BackupFile;
  try { f = JSON.parse(text); } catch { throw new Error("This file isn't a FreBook backup (.frebook)."); }
  if (f?.format !== BACKUP_FORMAT || !f.tables || !f.business) throw new Error("This file isn't a FreBook backup (.frebook).");
  if (Number(f.version) > BACKUP_VERSION) throw new Error("This backup was made by a newer FreBook. Refresh the page and try again.");
  if (f.tables.fw_fin_journals?.length && !f.tables.fw_fin_journal_lines?.length) throw new Error("This backup is incomplete (its entries have no lines). Download a fresh backup and restore that.");
  return f;
}

/** Every row gets a new id; every reference to an old id (any column, also inside JSON) follows it. Exported for tests. */
export function remapBackup(f: BackupFile, newBizId: string, userId: string, newId: () => string = () => crypto.randomUUID()) {
  const map = new Map<string, string>([[String(f.business.id), newBizId]]);
  for (const rows of Object.values(f.tables)) for (const r of rows) if (typeof r.id === "string") map.set(r.id, newId());
  const swap = (v: unknown): unknown =>
    typeof v === "string" ? (map.get(v) ?? v)
    : Array.isArray(v) ? v.map(swap)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Row).map(([k, x]) => [k, swap(x)]))
    : v;
  const tables: Record<string, Row[]> = {};
  for (const [t, rows] of Object.entries(f.tables)) {
    // Fresh created/updated times: the database protects posted entries by age, and a restore is new data
    tables[t] = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "created_at" && k !== "updated_at").map(([k, v]) =>
      [k, k === "business_id" ? newBizId : USER_COL.test(k) && v ? userId : swap(v)])));
  }
  const business: Row = Object.fromEntries(Object.entries(f.business).filter(([k]) => !BUSINESS_DROP.test(k) && !LINKED.test(k) && !SECRET.test(k)));
  return { tables, business, map };
}

/** Rows ordered so one pointing at another row of the same table (a ledger's parent group) comes after it. */
export function parentsFirst(rows: Row[]): Row[][] {
  const ids = new Set(rows.map(r => r.id as string));
  const refs = (r: Row) => Object.entries(r).filter(([k, v]) => k !== "id" && typeof v === "string" && ids.has(v)).map(([, v]) => v as string);
  const done = new Set<string>(), layers: Row[][] = [];
  let left = rows;
  while (left.length) {
    const ready = left.filter(r => refs(r).every(x => done.has(x) || x === r.id));
    const layer = ready.length ? ready : left;   // a loop of references: insert the rest together
    layers.push(layer);
    for (const r of layer) done.add(r.id as string);
    left = left.filter(r => !layer.includes(r));
  }
  return layers;
}

/** Inserts rows; a column the database fills itself, or a link to something not in the backup, is dropped and retried. */
export async function insertRows(sb: SupabaseClient, table: string, rows: Row[]): Promise<void> {
  let drop = new Set<string>(), nullCols = new Set<string>();
  for (let i = 0; i < rows.length; i += 500) {
    for (let tries = 0; ; tries++) {
      const chunk = rows.slice(i, i + 500).map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.has(k)).map(([k, v]) => [k, nullCols.has(k) ? null : v])));
      const { error } = await sb.from(table).insert(chunk);
      if (!error) break;
      const m = error.message;
      const gen = /column "([^"]+)"/.exec(m)?.[1];
      const fk = /Key \(([^)]+)\)=/.exec(`${m} ${error.details ?? ""}`)?.[1];
      if (tries < 8 && gen && /non-DEFAULT|generated|does not exist|could not find/i.test(m)) { drop = new Set([...drop, gen]); continue; }
      if (tries < 8 && /schema cache/i.test(m)) { const c = /'([^']+)' column/.exec(m)?.[1]; if (c) { drop = new Set([...drop, c]); continue; } }
      if (tries < 8 && fk && /foreign key/i.test(m) && fk !== "business_id") { nullCols = new Set([...nullCols, fk]); continue; }
      throw new Error(`${table.replace(/^fw_fin_/, "")}: ${m}`);
    }
  }
}

export const backupFileName = (name: string, d = new Date()) =>
  `${(name || "FreBook").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "FreBook"}-${d.toISOString().slice(0, 10)}.frebook`;
