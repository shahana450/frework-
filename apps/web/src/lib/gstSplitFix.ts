// IGST or CGST + SGST on a chat entry, decided by rule (not by the AI):
//   · the party's GSTIN is given → its state vs ours: another state IGST, same state CGST + SGST
//   · no GSTIN → the place of supply when the message names a state (or says IGST / inter-state); otherwise CGST + SGST
// Then the draft's GST lines are rebuilt in that shape, keeping the same total tax on each side (input / output).
import { STATE_CODES } from "./gstinInfo";

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
// Words that make a state name part of a firm's name ("Goa Traders", "Kerala Steels Pvt Ltd")
const FIRM = "(?:traders?|trading|enterprises?|stores?|agenc(?:y|ies)|industries|company|co|pvt|private|ltd|limited|llp|mart|associates|solutions|exports?|imports?|textiles|motors|hotels?|bakery|foods?|steels?|hardwares?|electricals?|medicals?|distributors?|suppliers?|agro|sons|brothers|group|marketing|logistics|transports?)\\b";
const flat =(s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

/** The state code named in a message ("shipped to Karnataka", "place of supply 29", "POS: Tamil Nadu"), or null. */
export function stateInText(message: string): string | null {
  const m = message.match(/\b(?:place of supply|pos)\s*[:\-]?\s*(\d{2})\b/i);
  if (m && STATE_CODES[m[1]]) return m[1];
  const text = ` ${flat(message)} `;
  let best: { code: string; len: number } | null = null;
  for (const [code, name] of Object.entries(STATE_CODES)) {
    const n = flat(name);
    // Only a state named as the place of supply counts ("to Karnataka", "from Tamil Nadu", "pos Goa"), not "Goa Traders"
    const named = new RegExp(` (?:to|in|at|from|pos|supply|state|shipped to|delivered to|deliver to|dispatched to) ${n} (?!${FIRM})`).test(text) || new RegExp(` ${n} (?:state|pos)\\b`).test(text);
    if (named && (!best || n.length > best.len)) best = { code, len: n.length };
  }
  return best?.code ?? null;
}

/** true = IGST, false = CGST + SGST, null = can't tell (no GSTIN of our own). */
export function isInterSupply(ownGstin: string | null | undefined, partyGstin: string | null | undefined, message: string): boolean | null {
  const own = (ownGstin ?? "").trim().toUpperCase();
  if (!GSTIN.test(own)) return null;
  const p = (partyGstin ?? "").trim().toUpperCase();
  if (GSTIN.test(p)) return p.slice(0, 2) !== own.slice(0, 2);
  if (/\b(intra[- ]?state|local sale|cgst|sgst)\b/i.test(message) && !/\bigst\b/i.test(message)) return false;
  const st = stateInText(message);
  if (st) return st !== own.slice(0, 2);
  if (/\b(igst|inter[- ]?state)\b/i.test(message)) return true;
  return false;
}

type Line = { account: string; debit: number; credit: number; is_new_account?: boolean };
const TAX = /\b(c|s|i|ut)gst\b/i;

/** Rebuilds the GST lines as IGST (inter) or CGST + SGST (intra). Unchanged when they already have that shape. */
export function fixGstSplit<T extends Line>(lines: T[], inter: boolean, ledgers: string[] = []): { lines: T[]; changed: boolean } {
  const taxIdx = lines.map((l, i) => (TAX.test(l.account) ? i : -1)).filter(i => i >= 0);
  if (!taxIdx.length) return { lines, changed: false };
  const sideOf = (l: Line) => /input/i.test(l.account) ? "Input" : /output/i.test(l.account) ? "Output" : l.debit > 0 ? "Input" : "Output";
  const out: T[] = []; let changed = false;
  const done = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!taxIdx.includes(i)) { out.push(l); continue; }
    const side = sideOf(l);
    if (done.has(side)) continue;
    done.add(side);
    const group = taxIdx.map(j => lines[j]).filter(x => sideOf(x) === side);
    const net = r2(group.reduce((s, x) => s + (Number(x.debit) || 0) - (Number(x.credit) || 0), 0));
    const amt = Math.abs(net), dr = net > 0;
    const kinds = group.map(x => (x.account.match(TAX)?.[1] ?? "").toLowerCase());
    const already = inter ? group.length === 1 && kinds[0] === "i" : !kinds.includes("i") && kinds.includes("c") && kinds.some(k => k === "s" || k === "ut");
    if (already || !amt) { out.push(...group); continue; }
    changed = true;
    const name = (t: string) => ledgers.find(n => new RegExp(`${side}.*\\b${t}\\b`, "i").test(n)) ?? `${side} ${t}`;
    const make = (t: string, v: number) => {
      const account = name(t);
      return { ...group[0], account, debit: dr ? v : 0, credit: dr ? 0 : v, is_new_account: !ledgers.some(n => n.toLowerCase() === account.toLowerCase()) } as T;
    };
    if (inter) out.push(make("IGST", amt));
    else { const c = r2(amt / 2); out.push(make("CGST", c), make("SGST", r2(amt - c))); }
  }
  return { lines: out, changed };
}
