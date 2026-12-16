// Before pushing: is this entry already in Tally, typed in by hand or pushed earlier? Same date, same amount
// (to the rupee) and the same party. A voucher that already carries THIS entry's FreBook id is not a twin —
// sending it again only updates that voucher.
import type { TallyVoucher } from "./tallyUtils";
import { parseTallyVouchers } from "./tallyUtils";
import { xmlDec } from "./integrations/tally";

export type Twin = { vno: string; type: string; date: string; amount: number; party: string; narration: string; fromFreBook: boolean };

const lc = (s: string) => xmlDec(s).toLowerCase().replace(/\s+/g, " ").trim();
const total = (v: TallyVoucher) => Math.round(v.lines.filter(l => l.isDeemed).reduce((s, l) => s + l.amount, 0) * 100) / 100;
// Ledgers every entry shares (cash, bank, GST, round off, sales, purchase): not enough on their own to call two entries the same
const COMMON = /^(cash|cash[- ]in[- ]hand|petty cash|round(ing)? ?off|sales?( accounts?)?|purchases?( accounts?)?|.*\b(cgst|sgst|igst|utgst|cess|gst|tds)\b.*|.*\bbank\b.*)$/i;

/** What a prepared voucher is: date, amount, party (PARTYLEDGERNAME, else its ledgers other than cash / bank / tax). */
export function describeXml(xml: string): { date: string; amount: number; parties: string[] } | null {
  const v = parseTallyVouchers(xml)[0];
  if (!v) return null;
  const party = (xml.match(/<PARTYLEDGERNAME>([^<]+)<\/PARTYLEDGERNAME>/i) ?? [])[1];
  const own = [...new Set(v.lines.map(l => l.ledgerName))];
  const parties = party ? [lc(party)] : own.filter(n => !COMMON.test(xmlDec(n).trim())).map(lc);
  return { date: v.date, amount: total(v), parties: parties.length ? parties : own.map(lc) };
}

/** The Tally voucher this entry would duplicate, if any. `used` stops one Tally voucher matching two entries. */
export function findTwin(entryId: string, xml: string, tally: TallyVoucher[], used: Set<number>): { i: number; twin: Twin } | null {
  const me = describeXml(xml);
  if (!me) return null;
  const mine = `frework-${entryId}`.toLowerCase();
  if (tally.some(v => (v.remoteId ?? "").toLowerCase() === mine)) return null;   // this very entry: Tally updates it
  for (let i = 0; i < tally.length; i++) {
    const v = tally[i];
    if (used.has(i) || v.date !== me.date || Math.round(total(v)) !== Math.round(me.amount)) continue;
    const names = new Set(v.lines.map(l => lc(l.ledgerName)));
    if (!me.parties.some(p => names.has(p))) continue;
    const party = v.lines.map(l => l.ledgerName).find(n => me.parties.includes(lc(n))) ?? "";
    return { i, twin: { vno: v.voucherNumber || "—", type: v.voucherType, date: v.date, amount: total(v), party: xmlDec(party), narration: v.narration, fromFreBook: /^frework-/i.test(v.remoteId ?? "") } };
  }
  return null;
}
