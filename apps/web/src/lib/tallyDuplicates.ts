// Duplicate vouchers in Tally: the same voucher entered twice (same type, date, amount and ledger lines), or two
// vouchers carrying the same type and number. Each group keeps one copy; the rest can be deleted from Tally — by the
// voucher's GUID, never by its number (numbers repeat) — and, when FreBook holds the copy too, cancelled there.
import type { TallyVoucher } from "./tallyUtils";
import { xmlEsc } from "./integrations/tally";

export type DupVoucher = TallyVoucher & { key: string; total: number };
export type DupGroup = { id: string; kind: "exact" | "number"; vouchers: DupVoucher[]; keep: string };

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** A stable key for one Tally voucher (GUID when Tally sent it, else its position in the read). */
export const voucherKey = (v: TallyVoucher, i: number) => v.guid || v.remoteId || v.masterId || `pos-${i}`;
export const voucherTotal = (v: TallyVoucher) => r2(v.lines.filter(l => l.isDeemed).reduce((s, l) => s + l.amount, 0));
/** The narration without FreBook's "[FW entry-no]" tag — two bank charges on one day differ only here (their UTR) */
export const narrationKey = (s: string) => norm(s.replace(/\[FW [^\]]*\]/g, ""));
/** Same type, date, total, ledger lines (amounts and sides) AND the same narration */
export const signature = (v: TallyVoucher) =>
  [norm(v.voucherType), v.date, voucherTotal(v).toFixed(2), v.lines.map(l => `${norm(l.ledgerName)}:${l.isDeemed ? "dr" : "cr"}:${l.amount.toFixed(2)}`).sort().join("|"), narrationKey(v.narration)].join("#");
/** The FreBook entry a voucher came from: REMOTEID "frework-<journal id>" or "[FW entry-no]" in the narration */
export const freworkIdOf = (v: TallyVoucher) => (v.remoteId ?? v.guid ?? "").match(/^frework-([0-9a-f-]{36})$/i)?.[1] ?? null;
export const freworkNoOf = (v: TallyVoucher) => v.narration.match(/\[FW ([^\]]+)\]/)?.[1]?.trim() ?? null;

/** The copy to keep: the one FreBook pushed (it is linked to a FreBook entry), else the one entered first */
function keeper(vs: DupVoucher[]): string {
  const fw = vs.find(v => freworkIdOf(v));
  if (fw) return fw.key;
  return [...vs].sort((a, b) => (Number(a.masterId) || Infinity) - (Number(b.masterId) || Infinity))[0].key;
}

/** One voucher once: Tally can send the same voucher in more than one read (same GUID / Master ID) — that is not a copy */
export function uniqueVouchers(vouchers: TallyVoucher[]): TallyVoucher[] {
  const seen = new Set<string>(), out: TallyVoucher[] = [];
  for (const v of vouchers) {
    const id = v.guid || v.masterId || v.remoteId;
    if (id) { if (seen.has(id)) continue; seen.add(id); }
    out.push(v);
  }
  return out;
}

export function findDuplicates(vouchers: TallyVoucher[]): DupGroup[] {
  const vs: DupVoucher[] = uniqueVouchers(vouchers).map((v, i) => ({ ...v, key: voucherKey(v, i), total: voucherTotal(v) }));
  const groups: DupGroup[] = [];
  const inExact = new Set<string>();
  const bySig = new Map<string, DupVoucher[]>();
  for (const v of vs) { const k = signature(v); bySig.set(k, [...(bySig.get(k) ?? []), v]); }
  for (const [k, list] of bySig) if (list.length > 1) { groups.push({ id: `e:${k}`, kind: "exact", vouchers: list, keep: keeper(list) }); list.forEach(v => inExact.add(v.key)); }
  // Same type + number, not already shown as an exact copy: worth a look, nothing chosen for deletion
  const byNo = new Map<string, DupVoucher[]>();
  for (const v of vs) { if (!v.voucherNumber.trim() || inExact.has(v.key)) continue; const k = `${norm(v.voucherType)}#${norm(v.voucherNumber)}`; byNo.set(k, [...(byNo.get(k) ?? []), v]); }
  for (const [k, list] of byNo) if (list.length > 1) groups.push({ id: `n:${k}`, kind: "number", vouchers: list, keep: keeper(list) });
  return groups.sort((a, b) => (a.kind === b.kind ? b.vouchers[0].total - a.vouchers[0].total : a.kind === "exact" ? -1 : 1));
}

const tallyDate = (iso: string) => iso.replace(/-/g, "");
const wrap = (voucher: string, company?: string | null) => {
  const cv = company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : "";
  return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>${cv}</REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">${voucher}</TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
};
/** Tally's request to delete one voucher, found by its GUID (works for vouchers FreBook created) */
export function deleteVoucherXml(v: { guid: string; voucherType: string; date: string }, company?: string | null): string {
  return wrap(`<VOUCHER REMOTEID="${xmlEsc(v.guid)}" VCHTYPE="${xmlEsc(v.voucherType)}" ACTION="Delete"><DATE>${tallyDate(v.date)}</DATE><VOUCHERTYPENAME>${xmlEsc(v.voucherType)}</VOUCHERTYPENAME></VOUCHER>`, company);
}
/**
 * The ways to ask Tally to delete exactly this voucher, most exact first: by Master ID (every voucher has one), by GUID,
 * and — only when no other voucher of that type and date has the same number — by voucher number. The caller tries each
 * until Tally reports the deletion, then reads Tally again to be sure.
 */
export function deleteAttempts(v: { guid?: string | null; masterId?: string | null; remoteId?: string | null; voucherType: string; date: string; voucherNumber: string }, numberIsUnique: boolean, company?: string | null): string[] {
  const t = xmlEsc(v.voucherType), out: string[] = [];
  // Tally finds the voucher by the DATE attribute written as 19-Sep-2026; the plain 20260919 form is tried after
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, dd] = v.date.split("-").map(Number);
  const dates = [`${dd}-${MON[m - 1]}-${y}`, tallyDate(v.date)];
  const body = (d: string) => `<DATE>${tallyDate(v.date)}</DATE><VOUCHERTYPENAME>${t}</VOUCHERTYPENAME>`;
  for (const d of dates) {
    if (v.masterId) out.push(wrap(`<VOUCHER DATE="${d}" TAGNAME="MASTERID" TAGVALUE="${xmlEsc(v.masterId)}" VCHTYPE="${t}" ACTION="Delete">${body(d)}</VOUCHER>`, company));
    if (numberIsUnique && v.voucherNumber.trim()) out.push(wrap(`<VOUCHER DATE="${d}" TAGNAME="Voucher Number" TAGVALUE="${xmlEsc(v.voucherNumber)}" VCHTYPE="${t}" ACTION="Delete">${body(d)}<VOUCHERNUMBER>${xmlEsc(v.voucherNumber)}</VOUCHERNUMBER></VOUCHER>`, company));
  }
  // By the id the voucher was created with (FreBook's "frework-…"), then by Tally's GUID
  for (const id of [...new Set([v.remoteId, v.guid].filter((x): x is string => !!x))])
    out.push(wrap(`<VOUCHER REMOTEID="${xmlEsc(id)}" VCHTYPE="${t}" ACTION="Delete">${body(dates[0])}</VOUCHER>`, company));
  return out;
}

/** Vouchers for a period with their GUID and Master ID (needed to delete exactly one copy) */
export function vouchersWithIdsXml(fromIso: string, toIso: string, company?: string | null): string {
  const cv = company ? `<SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY>` : "";
  return `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FW_DupVch</ID></HEADER><BODY><DESC><STATICVARIABLES>${cv}<SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${tallyDate(fromIso)}</SVFROMDATE><SVTODATE>${tallyDate(toIso)}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FW_DupVch" ISMODIFY="No"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,GUID,MasterID,RemoteID,AllLedgerEntries,AllInventoryEntries</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

/** Did Tally report a deletion? (Tally counts it under DELETED, some versions under ALTERED) */
export const deletedInReply = (text: string) => !/does not exist/i.test(text) && (/<DELETED>\s*[1-9]/i.test(text) || (/<ALTERED>\s*[1-9]/i.test(text) && !/<LINEERROR/i.test(text)));
