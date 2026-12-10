// Tally exception report: balances on the wrong side for their group (a loan in debit, an expense in credit, a current
// asset in credit, a liability in debit…), cash that went negative on any day, stock below zero, suspense not cleared.
// Pure functions: the browser reads Tally (groups, ledgers with balances, vouchers, stock items) and hands them here.
// Sign convention here: + is a debit balance, − a credit balance (Tally itself sends debits as negative numbers).
import { groupChain } from "./integrations/tallyBooks";
import type { TallyVoucher } from "./tallyUtils";
import { xmlDec, xmlEsc } from "./integrations/tally";

export type Severity = "high" | "medium" | "low";
export type Exception = { id: string; kind: string; severity: Severity; ledger: string; group: string; balance: number; note: string; fix: string; days?: { date: string; balance: number }[] };
export type LedgerIn = { name: string; parent: string; opening: number; closing: number | null };   // Tally signs (Dr negative)
export type StockItemIn = { name: string; qty: number; value: number; unit: string };

const r2 = (n: number) => Math.round(n * 100) / 100;
const lc = (s: string) => s.trim().toLowerCase();
const has = (chain: string[], ...names: string[]) => chain.some(g => names.some(n => lc(g) === lc(n)));
export const inr = (n: number) => `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${n >= 0 ? "Dr" : "Cr"}`;

export const KIND_LABEL: Record<string, string> = {
  cash_negative: "Cash negative", cash_negative_day: "Cash went negative during the year", bank_credit: "Bank overdrawn (credit balance)", od_debit: "OD / CC account in debit",
  loan_debit: "Loan in debit balance", advance_credit: "Loan / advance given in credit", current_asset_credit: "Current asset in credit balance",
  debtor_credit: "Customer in credit balance", creditor_debit: "Supplier in debit balance", liability_debit: "Liability in debit balance",
  tax_debit: "Tax payable in debit", fixed_asset_credit: "Fixed asset / investment in credit", expense_credit: "Expense in credit balance",
  income_debit: "Income in debit balance", capital_debit: "Capital in debit balance", stock_negative: "Stock ledger negative",
  stock_item_negative: "Stock item negative", suspense: "Suspense not cleared",
};

/** Closing balance (+ Dr) and, for cash, each day it ended below zero */
export function balancesFrom(ledgers: LedgerIn[], vouchers: TallyVoucher[], from: string, to: string) {
  const move = new Map<string, Map<string, number>>();   // ledger → date → net (+Dr)
  for (const v of vouchers) {
    if (v.date < from || v.date > to) continue;
    for (const l of v.lines) {
      const k = lc(l.ledgerName), m = move.get(k) ?? new Map<string, number>();
      m.set(v.date, (m.get(v.date) ?? 0) + (l.isDeemed ? l.amount : -l.amount));
      move.set(k, m);
    }
  }
  return ledgers.map(L => {
    const opening = r2(-L.opening);
    const days = [...(move.get(lc(L.name)) ?? new Map()).entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let bal = opening; const neg: { date: string; balance: number }[] = [];
    for (const [d, n] of days) { bal = r2(bal + n); if (bal < -0.5) neg.push({ date: d, balance: bal }); }
    return { ...L, openingDr: opening, closingDr: L.closing != null ? r2(-L.closing) : bal, computed: bal, negDays: neg };
  });
}

export function findExceptions(ledgers: LedgerIn[], groups: Record<string, string>, vouchers: TallyVoucher[], from: string, to: string, stockItems: StockItemIn[] = []): Exception[] {
  const out: Exception[] = [];
  const add = (e: Omit<Exception, "id">) => out.push({ ...e, id: `${e.kind}:${e.ledger}` });
  for (const L of balancesFrom(ledgers, vouchers, from, to)) {
    const chain = groupChain(L.parent, groups), B = L.closingDr, g = L.parent || "—";
    const isDr = B > 0.5, isCr = B < -0.5;
    const name = L.name;
    if (has(chain, "Suspense A/c", "Suspense Account", "Suspense") || /suspense/i.test(name)) { if (isDr || isCr) add({ kind: "suspense", severity: "high", ledger: name, group: g, balance: B, note: "Suspense should be nil at year end.", fix: "Find what each amount is and move it to the right ledger." }); continue; }
    if (has(chain, "Cash-in-Hand", "Cash in Hand")) {
      if (isCr) add({ kind: "cash_negative", severity: "high", ledger: name, group: g, balance: B, note: "Cash can't be below zero — a receipt is missing or a payment was entered twice / in cash by mistake.", fix: "Check the cash book for missing receipts, withdrawals or wrong payment ledgers." });
      else if (L.negDays.length) add({ kind: "cash_negative_day", severity: "medium", ledger: name, group: g, balance: L.negDays.reduce((m, d) => Math.min(m, d.balance), 0), note: `Cash went below zero on ${L.negDays.length} day${L.negDays.length === 1 ? "" : "s"} (first ${L.negDays[0].date}).`, fix: "Enter receipts / bank withdrawals on their real dates, before the payments.", days: L.negDays.slice(0, 60) });
      continue;
    }
    if (has(chain, "Bank OD A/c", "Bank OCC A/c", "Bank OD Accounts")) { if (isDr) add({ kind: "od_debit", severity: "low", ledger: name, group: g, balance: B, note: "An OD / CC account with money in it.", fix: "Fine if the account is in surplus; otherwise check the entries." }); continue; }
    if (has(chain, "Bank Accounts")) { if (isCr) add({ kind: "bank_credit", severity: "medium", ledger: name, group: g, balance: B, note: "The bank shows an overdraft.", fix: "If it is an OD / CC account, put the ledger under Bank OD A/c; otherwise reconcile with the statement." }); continue; }
    if (has(chain, "Sundry Debtors")) { if (isCr) add({ kind: "debtor_credit", severity: "low", ledger: name, group: g, balance: B, note: "The customer has paid more than billed — an advance, or a missing sales invoice.", fix: "Check for an unbilled sale or a receipt posted to the wrong party." }); continue; }
    if (has(chain, "Sundry Creditors")) { if (isDr) add({ kind: "creditor_debit", severity: "low", ledger: name, group: g, balance: B, note: "Paid more than billed — an advance, or a missing purchase bill.", fix: "Check for a purchase not entered or a payment to the wrong party." }); continue; }
    if (has(chain, "Stock-in-Hand", "Stock in Hand")) { if (isCr) add({ kind: "stock_negative", severity: "high", ledger: name, group: g, balance: B, note: "Stock can't be negative.", fix: "Check the closing stock entry and stock journals." }); continue; }
    if (has(chain, "Loans (Liability)", "Secured Loans", "Unsecured Loans")) { if (isDr) add({ kind: "loan_debit", severity: "high", ledger: name, group: g, balance: B, note: "More repaid than borrowed — a loan can't be in debit.", fix: "Check repayments, interest entries, or move it to Loans & Advances (Asset) if it's money lent." }); continue; }
    if (has(chain, "Loans & Advances (Asset)", "Deposits (Asset)")) { if (isCr) add({ kind: "advance_credit", severity: "medium", ledger: name, group: g, balance: B, note: "An advance or deposit given can't be in credit.", fix: "Check the entries, or move it under Loans (Liability) if it's money received." }); continue; }
    if (has(chain, "Duties & Taxes")) {
      if (isDr && !/input|(?<![a-z])itc(?![a-z])|receivable|refund|tds\s*rec|tcs\s*rec|advance|credit\s*ledger/i.test(name)) add({ kind: "tax_debit", severity: "low", ledger: name, group: g, balance: B, note: "Tax paid more than payable — excess payment, or input credit kept in an output ledger.", fix: "If it's input credit, use an Input ledger; else check the challan entries." });
      continue;
    }
    if (has(chain, "Fixed Assets", "Investments")) { if (isCr) add({ kind: "fixed_asset_credit", severity: "high", ledger: name, group: g, balance: B, note: "An asset can't be in credit — sale or depreciation more than its value.", fix: "Check the sale / depreciation entries for this asset." }); continue; }
    if (has(chain, "Current Liabilities", "Provisions")) { if (isDr) add({ kind: "liability_debit", severity: "medium", ledger: name, group: g, balance: B, note: "A liability in debit — paid more than owed, or the wrong ledger used.", fix: "Check the payments, or regroup if it's really an asset." }); continue; }
    if (has(chain, "Current Assets", "Misc. Expenses (ASSET)")) { if (isCr) add({ kind: "current_asset_credit", severity: "medium", ledger: name, group: g, balance: B, note: "A current asset in credit.", fix: "Check the entries, or regroup if it's really a liability." }); continue; }
    if (has(chain, "Capital Account", "Reserves & Surplus")) { if (isDr) add({ kind: "capital_debit", severity: "medium", ledger: name, group: g, balance: B, note: "Capital in debit — drawings or losses more than capital.", fix: "Check drawings; bring in capital or review the losses." }); continue; }
    if (has(chain, "Direct Expenses", "Indirect Expenses", "Purchase Accounts", "Expenses (Direct)", "Expenses (Indirect)")) { if (isCr) add({ kind: "expense_credit", severity: "medium", ledger: name, group: g, balance: B, note: "An expense in credit — a refund or wrong entry larger than the cost.", fix: "Check reversals, or move income to an income ledger." }); continue; }
    if (has(chain, "Direct Incomes", "Indirect Incomes", "Sales Accounts", "Income (Direct)", "Income (Indirect)")) { if (isDr) add({ kind: "income_debit", severity: "medium", ledger: name, group: g, balance: B, note: "An income in debit — returns or wrong entries larger than income.", fix: "Check sales returns / credit notes, or move costs to an expense ledger." }); continue; }
  }
  for (const s of stockItems) if (s.qty < -0.0001) out.push({ id: `stock_item_negative:${s.name}`, kind: "stock_item_negative", severity: "high", ledger: s.name, group: "Stock item", balance: s.value, note: `Closing quantity ${s.qty.toLocaleString("en-IN")} ${s.unit}`.trim(), fix: "A sale or issue was entered before its purchase, or a purchase is missing." });
  const rank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || Math.abs(b.balance) - Math.abs(a.balance));
}

/** Stock items with closing quantity and value (inventory companies) */
export const stockItemsXml = (fromIso: string, toIso: string, company?: string | null) =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FW_StkEx</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${fromIso.replace(/-/g, "")}</SVFROMDATE><SVTODATE>${toIso.replace(/-/g, "")}</SVTODATE>${company ? `<SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY>` : ""}</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FW_StkEx" ISMODIFY="No"><TYPE>StockItem</TYPE><FETCH>Name,BaseUnits,ClosingBalance,ClosingValue</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
export function stockItemsFrom(reply: string): StockItemIn[] {
  const num = (s: string | undefined) => { const n = parseFloat(String(s ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
  return [...reply.matchAll(/<STOCKITEM NAME="([^"]+)"[^>]*>([\s\S]*?)<\/STOCKITEM>/gi)].map(m => {
    const qtyRaw = (m[2].match(/<CLOSINGBALANCE[^>]*>([^<]*)</i) ?? [])[1] ?? "";
    return { name: xmlDec(m[1]), qty: num(qtyRaw), value: -num((m[2].match(/<CLOSINGVALUE[^>]*>([^<]*)</i) ?? [])[1]), unit: xmlDec((m[2].match(/<BASEUNITS[^>]*>([^<]*)</i) ?? [])[1] ?? qtyRaw.replace(/[-0-9.,\s]/g, "")) };
  });
}
