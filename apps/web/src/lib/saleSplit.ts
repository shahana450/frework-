// A sale to a GST-registered customer, paid at once by cash or bank, is booked as two entries:
//   1. a B2B sales invoice to the customer:  Dr Customer · Cr Sales · Cr Output GST
//   2. the receipt from that customer:        Dr Cash / Bank · Cr Customer
// so GSTR-1 reports it as B2B against the customer's GSTIN and the customer's ledger shows the sale and payment.

export type SaleLine = { account: string; debit: number; credit: number; confidence: number; is_new_account: boolean; suggested_type: string | null; fc_debit?: number; fc_credit?: number; item?: string | null };
export type SalePlan = { customer: string; gstin: string; sale: SaleLine[]; receipt: SaleLine[]; received: number };

export const GSTIN_IN_TEXT = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/;
const isCashBankName = (n: string) => (/\b(cash in hand|petty cash|cash)\b|\bbank\b|\b(hdfc|sbi|icici|axis|kotak|federal|canara|upi)\b/i.test(n)) && !/charges|interest|commission|loan|od\b|overdraft/i.test(n);

/** The GSTIN to bill to: the one the AI read, else one written in the message, else the saved customer's. */
export function customerGstin(fromAi: string | null | undefined, message: string | null | undefined, saved: string | null | undefined, ownGstin: string | null | undefined): string | null {
  const own = (ownGstin ?? "").toUpperCase();
  const cands = [fromAi, (message ?? "").toUpperCase().match(GSTIN_IN_TEXT)?.[0], saved].map(x => (x ?? "").toUpperCase().replace(/\s/g, ""));
  return cands.find(g => GSTIN_IN_TEXT.test(g) && g !== own) ?? null;
}

/**
 * Plans the split, or null when it doesn't apply: not a sale, no customer name or GSTIN, or nothing received in
 * cash / bank. `cashBank(name)` says whether a ledger is cash or bank (from the chart of accounts); names are the fallback.
 */
export function planCashSale(tx: { transaction_type: string; party_name: string | null; lines: SaleLine[] }, gstin: string | null, cashBank: (name: string) => boolean | undefined): SalePlan | null {
  if (!/sale/i.test(tx.transaction_type) || /return|credit/i.test(tx.transaction_type)) return null;
  const customer = (tx.party_name ?? "").trim();
  if (!customer || !gstin) return null;
  const isCB = (n: string) => cashBank(n) ?? isCashBankName(n);
  const paid = tx.lines.filter(l => (l.debit ?? 0) > 0 && isCB(l.account));
  if (!paid.length) return null;
  // Already through the customer's ledger (Dr Customer on the sale): nothing to split
  if (tx.lines.some(l => l.account.trim().toLowerCase() === customer.toLowerCase())) return null;
  const received = Math.round(paid.reduce((s, l) => s + l.debit, 0) * 100) / 100;
  const custLine: SaleLine = { account: customer, debit: received, credit: 0, confidence: 1, is_new_account: false, suggested_type: "debtors" };
  const sale = [...tx.lines.filter(l => !paid.includes(l)), custLine];
  const receipt: SaleLine[] = [...paid.map(l => ({ ...l, credit: 0 })), { account: customer, debit: 0, credit: received, confidence: 1, is_new_account: false, suggested_type: "debtors" }];
  return { customer, gstin, sale, receipt, received };
}
