// Turns posted sales journals into GSTR-1 documents. Uses the item detail saved with an invoice when present;
// otherwise works it out from the ledger amounts (taxable value, CGST/SGST/IGST, rate).
import { inferRate, type Doc, type Item } from "./gstr1";

export type SrcLine = { dr: number; cr: number; account: string };
export type SrcJournal = {
  id: string; entry_no: string; date: string; type: string; reference_no: string | null;
  party_name: string | null; contact_id: string | null; total: number;
  metadata: Record<string, unknown> | null; lines: SrcLine[];
};
export type SrcContact = { id: string; name: string; gstin: string | null; state: string | null };
export type SavedInvoice = { customer_gstin?: string | null; pos?: string | null; customer_state?: string | null; items: { hsn?: string; desc?: string; uqc?: string; qty?: number; gst_rate: number; taxable: number; igst: number; cgst: number; sgst: number; cess?: number }[] };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const taxKind = (name: string): "igst" | "cgst" | "sgst" | "cess" | null => {
  const n = name.toLowerCase();
  if (/input|(?<![a-z])itc(?![a-z])|\brcm\b|reverse/.test(n)) return null;
  if (/igst/.test(n)) return "igst";
  if (/cgst/.test(n)) return "cgst";
  if (/sgst|utgst/.test(n)) return "sgst";
  if (/cess/.test(n) && /gst/.test(n)) return "cess";
  return null;
};
/** The rate written in a ledger name: "OUTPUT CGST 9%" → 9, "OUT PUT IGST 5%" → 5, "SALES @18%" → 18; null without one. */
export const ledgerRate = (name: string): number | null => { const m = name.match(/(\d+(?:\.\d+)?)\s*%/); return m ? Number(m[1]) : null; };

/**
 * An entry with tax ledgers that carry their rate ("CGST 2.5%", "CGST 9%", "IGST 18%") — often 5% and 18% goods on one
 * invoice — split into one line per rate, taxable = that rate's tax ÷ rate (as a GST computation does). Null when any
 * tax ledger has no rate in its name (then the ledger amounts are used as before).
 */
export function splitByRate(lines: SrcLine[], kind: "invoice" | "credit_note"): Item[] | null {
  const side = (l: SrcLine) => kind === "invoice" ? l.cr - l.dr : l.dr - l.cr;
  const g = new Map<number, { igst: number; cgst: number; sgst: number }>();
  let rated = false;
  for (const l of lines) {
    const k = taxKind(l.account);
    if (!k || k === "cess") continue;
    const r = ledgerRate(l.account);
    if (r == null || r <= 0) return null;
    rated = true;
    const full = k === "igst" ? r : r * 2;
    const x = g.get(full) ?? { igst: 0, cgst: 0, sgst: 0 };
    x[k] += side(l);
    g.set(full, x);
  }
  if (!rated) return null;
  const out: Item[] = [];
  for (const [rate, t] of g) {
    const tax = t.igst + t.cgst + t.sgst;
    if (Math.abs(tax) < 0.005) continue;
    out.push({ rate, taxable: r2(tax / (rate / 100)), igst: r2(t.igst), cgst: r2(t.cgst), sgst: r2(t.sgst), cess: 0 });
  }
  return out.length ? out.sort((a, b) => a.rate - b.rate) : null;
}

/** Corrections saved on the entry from the GSTR-1 Computation tab. */
export type Gstr1Override = { include?: boolean; gstin?: string | null; pos?: string | null };
export const overrideOf = (meta: Record<string, unknown> | null | undefined): Gstr1Override => (meta?.gstr1 ?? {}) as Gstr1Override;

export const isPartySide = (name: string) => /debtor|receivable|bank|cash|\bhdfc|\bsbi|\bicici|\baxis|\bkotak|upi|wallet/i.test(name);

const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;
/** A customer GSTIN recorded on the entry (FreBook AI) or typed in the message that made it — never our own. */
export function entryGstin(meta: Record<string, unknown> | null | undefined, own?: string | null): string | null {
  const o = (own ?? "").toUpperCase();
  const rec = typeof meta?.customer_gstin === "string" ? meta.customer_gstin.toUpperCase() : "";
  if (rec && rec !== o) return rec;
  const msg = typeof meta?.original_message === "string" ? meta.original_message.toUpperCase() : "";
  return (msg.match(GSTIN_RE) ?? []).find(g => g !== o) ?? null;
}

/** The customer ledger of a Tally-style entry with no party: the ledger on the other side of the sale (not tax, not income). */
function partyLedger(lines: SrcLine[], kind: "invoice" | "credit_note"): string | null {
  const l = lines.filter(x => !taxKind(x.account) && !/round ?off|sales|income|discount/i.test(x.account) && (kind === "invoice" ? x.dr > 0 : x.cr > 0)).sort((a, b) => (b.dr + b.cr) - (a.dr + a.cr))[0];
  return l?.account ?? null;
}

export function docsFromJournals(journals: SrcJournal[], contacts: SrcContact[], ownGstin?: string | null): Doc[] {
  const byId = new Map(contacts.map(c => [c.id, c]));
  const byName = new Map(contacts.map(c => [c.name.trim().toLowerCase(), c]));
  const docs: Doc[] = [];
  for (const j of journals) {
    const kind = j.type === "sales" ? "invoice" : j.type === "credit_note" ? "credit_note" : null;
    if (!kind) continue;
    // The customer: linked contact, else the party name, else the ledger the sale was debited to (Tally imports)
    const c = (j.contact_id && byId.get(j.contact_id)) || (j.party_name ? byName.get(j.party_name.trim().toLowerCase()) : undefined)
      || j.lines.map(l => byName.get(l.account.trim().toLowerCase())).find(x => !!x);
    const saved = (j.metadata?.gst_invoice ?? null) as SavedInvoice | null;
    const no = (j.reference_no || j.entry_no).trim();

    let items: Item[];
    // The sales ledger(s) the sale was credited to (not tax, not the customer / bank side)
    const incomeSide = (l: SrcLine) => kind === "invoice" ? l.cr - l.dr : l.dr - l.cr;
    const incomes = [...new Set(j.lines.filter(l => !taxKind(l.account) && !isPartySide(l.account) && incomeSide(l) > 0).map(l => l.account))];
    const soleIncome = incomes.length === 1 ? incomes[0] : null;
    const mainIncome = j.lines.filter(l => !taxKind(l.account) && !isPartySide(l.account) && incomeSide(l) > 0).sort((a, b) => incomeSide(b) - incomeSide(a))[0]?.account ?? null;
    let derived = false;
    if (saved?.items?.length) {
      items = saved.items.map(i => ({ hsn: i.hsn ?? null, ledger: soleIncome, desc: i.desc ?? null, uqc: i.uqc ?? null, qty: i.qty ?? null, rate: Number(i.gst_rate), taxable: r2(i.taxable), igst: r2(i.igst), cgst: r2(i.cgst), sgst: r2(i.sgst), cess: r2(i.cess ?? 0) }));
    } else {
      // Sales: tax and income are credits. Credit notes reverse them, so read the debit side.
      const side = (l: SrcLine) => kind === "invoice" ? l.cr - l.dr : l.dr - l.cr;
      const t = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
      let taxable = 0;
      for (const l of j.lines) {
        const k = taxKind(l.account);
        if (k) t[k] += side(l);
        else if (!isPartySide(l.account) && side(l) > 0) taxable += side(l);
      }
      const tax = t.igst + t.cgst + t.sgst;
      if (taxable <= 0 && tax <= 0) continue; // not a GST-relevant sale
      const split = splitByRate(j.lines, kind);
      if (split) items = split.map(i => ({ ...i, ledger: mainIncome }));
      else {
        const rate = inferRate(taxable, tax);
        items = [{ rate: rate ?? -1, ledger: mainIncome, taxable: r2(taxable), igst: r2(t.igst), cgst: r2(t.cgst), sgst: r2(t.sgst), cess: r2(t.cess) }];
      }
      derived = true;
    }
    docs.push({
      kind, no, date: j.date, party: j.party_name ?? c?.name ?? partyLedger(j.lines, kind) ?? null,
      // The customer's GSTIN: the saved invoice, the customer, else the one recorded or typed on the entry itself
      gstin: overrideOf(j.metadata).gstin || saved?.customer_gstin || c?.gstin || entryGstin(j.metadata, ownGstin) || null, partyState: saved?.customer_state ?? c?.state ?? null, pos: overrideOf(j.metadata).pos || saved?.pos || null,
      value: r2(j.total), items, derived, ref: j.id, contactId: j.contact_id ?? c?.id ?? null,
    });
  }
  return docs;
}
