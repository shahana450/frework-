// The voucher type a review row should post as, from the nature of the transaction (what is debited and credited):
//   Sales — a sales / output-tax ledger is credited (a cash sale too) · Purchase — goods (Purchase / Stock) are debited ·
//   Payment — cash / bank paid out for anything else · Receipt — cash / bank received for anything else ·
//   Contra — only cash and bank · Journal — everything else (expenses on credit, adjustments).
// Also picks the row's "main" ledger — the one an AI suggestion or a bulk change replaces. Pure.
import type { SimpleEntry, SimpleLine } from "./simpleTemplate";
import { isGoodsLedger } from "./voucherSeries";

const CB = /\b(cash|bank|hdfc|icici|sbi|axis|kotak|federal|canara|pnb|idfc|indusind|yes bank|od|overdraft|upi|gpay|paytm|phonepe)\b/i;
const NOT_CB = /\b(charges?|interest|commission|fees?|loan)\b/i;
const SALES = /\b(sales?|revenue|turnover)\b|\bout\s*put\b.*\b(gst|cgst|sgst|igst|vat|tax)\b/i;
const TAX = /\b(gst|cgst|sgst|igst|utgst|cess|tds|tcs|vat)\b|round(ing)?\s*off/i;

export const isCashBankName = (n: string) => CB.test(n) && !NOT_CB.test(n);
const shown = (e: SimpleEntry, l: SimpleLine) => e.lineNames?.[l.ledger] || l.ledger;

type TradeLike = SimpleEntry & { kind?: "sales" | "purchase"; ledger?: string; settledIn?: string; party?: string };

/** The voucher type that fits what the row does (the user's own choice, if any, wins elsewhere). */
export function natureOf(e: SimpleEntry): string {
  const t = e as TradeLike;
  if (t.kind === "sales") return "sales";
  if (t.kind === "purchase") {
    const main = t.ledger ? (e.lineNames?.[t.ledger] || t.ledger) : "Purchase";
    if (isGoodsLedger(main, null)) return "purchase";
    return t.settledIn && isCashBankName(t.settledIn) ? "payment" : "journal";
  }
  const ls = e.lines.map(l => ({ name: shown(e, l), dr: l.debit, cr: l.credit }));
  if (ls.length && ls.every(l => isCashBankName(l.name))) return "contra";
  if (ls.some(l => l.cr > 0 && SALES.test(l.name))) return "sales";
  if (ls.some(l => l.dr > 0 && SALES.test(l.name) && !/output/i.test(l.name))) return "credit_note";
  if (ls.some(l => l.dr > 0 && isGoodsLedger(l.name, null))) return "purchase";
  if (ls.some(l => l.cr > 0 && isGoodsLedger(l.name, null))) return "debit_note";
  const out = ls.some(l => l.cr > 0 && isCashBankName(l.name)), into = ls.some(l => l.dr > 0 && isCashBankName(l.name));
  if (out && !into) return "payment";
  if (into && !out) return "receipt";
  return "journal";
}

/** The ledger that says what the row is for (Purchase / Sales / the expense) — not cash, bank, tax or the party. */
export function mainLedgerOf(e: SimpleEntry): string | null {
  const t = e as TradeLike;
  if (t.kind) return t.ledger || (t.kind === "sales" ? "Sales" : "Purchase");
  const party = (t.party ?? "").toLowerCase();
  const cand = e.lines.filter(l => !isCashBankName(shown(e, l)) && !TAX.test(shown(e, l)) && l.ledger.toLowerCase() !== party);
  if (!cand.length) return null;
  // Money out → what it was spent on (debit side); money in → what was earned (credit side); otherwise the biggest debit
  const into = e.lines.some(l => l.debit > 0 && isCashBankName(shown(e, l)));
  const side = into ? cand.filter(l => l.credit > 0) : cand.filter(l => l.debit > 0);
  const pick = (side.length ? side : cand).sort((a, b) => (b.debit + b.credit) - (a.debit + a.credit))[0];
  return pick.ledger;
}

export const VOUCHER_LABEL: Record<string, string> = { sales: "Sales", purchase: "Purchase", journal: "Journal", payment: "Payment", receipt: "Receipt", contra: "Contra", debit_note: "Debit note", credit_note: "Credit note" };
export const VOUCHER_TONE: Record<string, [string, string]> = {
  sales: ["#E2F4EC", "#0B7A55"], purchase: ["#E8EEF8", "#2F5D8A"], journal: ["#EFE8D9", "#5C4A1F"], payment: ["#FDECEA", "#B4321F"],
  receipt: ["#E6F2EA", "#1F7A4A"], contra: ["#EEF0EF", "#4A5651"], debit_note: ["#F3E8F7", "#6B3E86"], credit_note: ["#FFF1E0", "#9A5B12"],
};
