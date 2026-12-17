// Checks on the books that small businesses get caught by, all from posted entries (no AI):
// • cash rules — s.40A(3) cash payments over ₹10,000 a day to one party (expense disallowed), s.269ST cash received
//   ₹2 lakh or more from one party in a day (100% penalty), s.269SS/269T cash loans ₹20,000 or more
// • personal spending booked as business expense
// • suppliers raising prices (same item, higher rate than last time)
// • year-end: depreciation not yet booked (Income-tax WDV rates) and regular expenses missing for some months
import { sec } from "./itAct";
type Acc = { id: string; name: string; type: string; sub_type: string | null };
type Line = { account_id: string; dr: number; cr: number };
type J = { id: string; date: string; entry_no: string; narration: string; type: string; party_name?: string | null; lines: Line[] };

const r0 = (n: number) => Math.round(n);
export const isCashAcc = (a?: { name: string; sub_type: string | null; type?: string }) => !!a && (a.sub_type === "cash" || (/\b(cash|petty cash)\b/i.test(a.name) && !/bank|cash credit|\bcc\b/i.test(a.name)));
const isLoanAcc = (a?: Acc) => !!a && (a.sub_type === "long_term_liability" || /\b(loan|deposit|unsecured|borrowing)s?\b/i.test(a.name)) && a.type === "liability";
const isMoneyAcc = (a?: Acc) => !!a && (isCashAcc(a) || a.sub_type === "bank" || /\bbank\b/i.test(a.name));

export type CashFinding = { rule: "40A(3)" | "269ST" | "269SS/269T"; date: string; party: string; amount: number; entries: string[]; journalIds: string[]; effect: string };

/** One entry, at the moment it is made: a cash payment or receipt that breaks a cash rule. */
export function cashEntryWarnings(lines: { name: string; sub_type: string | null; type: string; dr: number; cr: number }[], date = new Date().toISOString().slice(0, 10)): string[] {
  const cashOut = lines.filter(l => isCashAcc(l) && l.cr > 0).reduce((s, l) => s + l.cr, 0);
  const cashIn = lines.filter(l => isCashAcc(l) && l.dr > 0).reduce((s, l) => s + l.dr, 0);
  const others = lines.filter(l => !isCashAcc(l));
  const loan = others.some(l => l.type === "liability" && /\b(loan|deposit|unsecured|borrowing)s?\b/i.test(l.name));
  const bankSide = others.some(l => l.sub_type === "bank" || /\bbank\b/i.test(l.name));
  const capital = others.some(l => /capital|drawing/i.test(l.name));
  const out: string[] = [];
  if (loan && (cashIn >= 20000 || cashOut >= 20000)) out.push(`⚠ Cash loan of ₹${r0(Math.max(cashIn, cashOut)).toLocaleString("en-IN")}: taking or repaying a loan or deposit of ₹20,000 or more in cash is not allowed (${sec("269SS/269T", date)} — penalty equal to the amount). Use bank transfer.`);
  else if (cashOut > 10000 && !bankSide && !capital) out.push(`⚠ Cash payment of ₹${r0(cashOut).toLocaleString("en-IN")}: a business expense paid in cash over ₹10,000 to one party in a day is not allowed as a deduction in income tax (${sec("40A(3)", date)}). Pay by bank or UPI.`);
  if (!loan && cashIn >= 200000 && !bankSide && !capital) out.push(`⚠ Cash received ₹${r0(cashIn).toLocaleString("en-IN")}: taking ₹2 lakh or more in cash from one person in a day attracts a penalty equal to the amount (${sec("269ST", date)}). Ask for bank / UPI payment.`);
  return out;
}

export function cashFindings(accounts: Acc[], journals: J[], from: string, to: string): CashFinding[] {
  const acc = new Map(accounts.map(a => [a.id, a]));
  const pay = new Map<string, CashFinding>(), rec = new Map<string, CashFinding>(), loans: CashFinding[] = [];
  for (const j of journals) {
    if (j.date < from || j.date > to) continue;
    const cash = j.lines.filter(l => isCashAcc(acc.get(l.account_id)));
    if (!cash.length) continue;
    const others = j.lines.filter(l => !isCashAcc(acc.get(l.account_id)));
    if (others.some(l => isMoneyAcc(acc.get(l.account_id))) || others.some(l => /capital|drawing/i.test(acc.get(l.account_id)?.name ?? ""))) continue;   // deposit/withdrawal or owner's money
    const out = cash.reduce((s, l) => s + (+l.cr || 0), 0), inn = cash.reduce((s, l) => s + (+l.dr || 0), 0);
    const partyLine = others.find(l => (out ? +l.dr : +l.cr) > 0);
    const party = (j.party_name || acc.get(partyLine?.account_id ?? "")?.name || "Unknown").trim();
    if (others.some(l => isLoanAcc(acc.get(l.account_id)))) {
      if (Math.max(out, inn) >= 20000) loans.push({ rule: "269SS/269T", date: j.date, party, amount: r0(Math.max(out, inn)), entries: [j.entry_no], journalIds: [j.id], effect: "Penalty equal to the amount" });
      continue;
    }
    const k = `${j.date}|${party.toLowerCase()}`;
    if (out > 0) { const f = pay.get(k) ?? { rule: "40A(3)" as const, date: j.date, party, amount: 0, entries: [], journalIds: [], effect: "Expense not allowed in income tax" }; f.amount += out; f.entries.push(j.entry_no); f.journalIds.push(j.id); pay.set(k, f); }
    if (inn > 0) { const f = rec.get(k) ?? { rule: "269ST" as const, date: j.date, party, amount: 0, entries: [], journalIds: [], effect: "Penalty equal to the amount received" }; f.amount += inn; f.entries.push(j.entry_no); f.journalIds.push(j.id); rec.set(k, f); }
  }
  return [...[...pay.values()].filter(f => f.amount > 10000), ...[...rec.values()].filter(f => f.amount >= 200000), ...loans]
    .map(f => ({ ...f, amount: r0(f.amount) })).sort((a, b) => b.amount - a.amount);
}

const PERSONAL = /\b(grocer(y|ies)|vegetables?|household|house ?hold|home rent|house rent|school fees?|tuition|college fees?|netflix|hotstar|prime video|spotify|jewell?e?ry|gold (chain|ring|ornament)|saree|dress for|wedding|marriage|birthday|family|wife|husband|son'?s|daughter|kids|children|personal|lic premium|life insurance|mediclaim|hospital|doctor|pharmacy|medicines?|salon|parlou?r|gym|movie|cinema|vacation|holiday|tour package|zomato|swiggy|dth recharge|tata sky|home loan emi|car loan emi)\b/i;
export type PersonalFinding = { journalId: string; entry: string; date: string; ledger: string; accountId: string; amount: number; narration: string; why: string };

export function personalFindings(accounts: Acc[], journals: J[], from: string, to: string): PersonalFinding[] {
  const acc = new Map(accounts.map(a => [a.id, a]));
  const out: PersonalFinding[] = [];
  for (const j of journals) {
    if (j.date < from || j.date > to || /personal expense moved to drawings/i.test(j.narration)) continue;
    for (const l of j.lines) {
      const a = acc.get(l.account_id);
      if (!a || a.type !== "expense" || !(+l.dr > 0) || /drawing|capital/i.test(a.name)) continue;
      const hit = `${a.name} ${j.narration}`.match(PERSONAL);
      if (hit) out.push({ journalId: j.id, entry: j.entry_no, date: j.date, ledger: a.name, accountId: a.id, amount: r0(+l.dr), narration: j.narration.slice(0, 120), why: `mentions "${hit[0]}"` });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200);
}

export type PriceFinding = { item: string; supplier: string; date: string; rate: number; prevRate: number; prevDate: string; prevSupplier: string; pct: number };
const itemKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(\d+(\.\d+)?)\s*(kg|g|gm|ltr|l|ml|nos|pcs|bag|box)\b/g, "$1$3").replace(/\s+/g, " ").trim();

/** Purchases with item lines (from bills read or invoices): the same item bought again at a higher unit rate. */
export function priceFindings(purchases: { date: string; party: string; items: { desc?: string | null; qty?: number | null; rate?: number | null; taxable?: number | null }[] }[], minPct = 5): PriceFinding[] {
  const last = new Map<string, { rate: number; date: string; supplier: string; item: string }>();
  const found = new Map<string, PriceFinding>();
  for (const p of [...purchases].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const it of p.items) {
      const desc = String(it.desc ?? "").trim(); const q = Number(it.qty) || 0;
      const rate = Number(it.rate) || (q > 0 && it.taxable ? Number(it.taxable) / q : 0);
      if (!desc || rate <= 0) continue;
      const k = itemKey(desc), prev = last.get(k);
      if (prev && rate > prev.rate * (1 + minPct / 100)) found.set(k, { item: desc, supplier: p.party, date: p.date, rate: Math.round(rate * 100) / 100, prevRate: Math.round(prev.rate * 100) / 100, prevDate: prev.date, prevSupplier: prev.supplier, pct: Math.round((rate / prev.rate - 1) * 1000) / 10 });
      else if (prev && rate <= prev.rate) found.delete(k);
      last.set(k, { rate, date: p.date, supplier: p.party, item: desc });
    }
  }
  return [...found.values()].sort((a, b) => b.pct - a.pct);
}

// Income-tax depreciation (WDV) by the asset's name
const RATES: [RegExp, number, string][] = [
  [/computer|laptop|software|printer|server|desktop/i, 0.40, "computers 40%"],
  [/furniture|fixture|fitting/i, 0.10, "furniture 10%"],
  [/building|office premises|shop premises/i, 0.10, "building 10%"],
  [/patent|trademark|copyright|goodwill|licen[cs]e|know.?how|intangible/i, 0.25, "intangibles 25%"],
  [/vehicle|car|bike|scooter|motor|truck|van/i, 0.15, "vehicles 15%"],
];
export type DepProposal = { accountId: string; asset: string; opening: number; added: number; addedLate: number; rate: number; rateLabel: string; amount: number };
const isFixed = (a: Acc) => a.type === "asset" && (a.sub_type === "fixed_asset" || /furniture|fixture|computer|laptop|vehicle|\bcar\b|machinery|plant|equipment|building|printer|air ?condition|software|patent|trademark/i.test(a.name)) && !/depreciation/i.test(a.name);

/** Depreciation for the year for each fixed asset not yet depreciated this year. Additions used under 180 days get half. */
export function depreciationProposals(accounts: Acc[], journals: J[], fyStart: string, fyEnd: string, includeBooked = false): DepProposal[] {
  const acc = new Map(accounts.map(a => [a.id, a]));
  const half = new Date(Date.parse(fyEnd + "T00:00:00Z") - 179 * 86400000).toISOString().slice(0, 10);
  const out: DepProposal[] = [];
  for (const a of accounts.filter(isFixed)) {
    let opening = 0, added = 0, addedLate = 0, removed = 0, done = false;
    for (const j of journals) {
      if (j.date > fyEnd) continue;
      const mine = j.lines.filter(l => l.account_id === a.id);
      if (!mine.length) continue;
      const net = mine.reduce((s, l) => s + (+l.dr || 0) - (+l.cr || 0), 0);
      if (j.date < fyStart) { opening += net; continue; }
      const dep = j.lines.some(l => /depreciation/i.test(acc.get(l.account_id)?.name ?? "")) && net < 0;
      if (dep) { done = true; continue; }
      if (net > 0) { if (j.date > half) addedLate += net; else added += net; } else removed += -net;
    }
    if (done && !includeBooked) continue;
    const r = RATES.find(([re]) => re.test(a.name)) ?? [/./, 0.15, "plant & machinery 15%"] as [RegExp, number, string];
    const base = Math.max(0, opening - removed);
    const amount = r0(base * r[1] + added * r[1] + addedLate * r[1] / 2);
    if (amount > 0) out.push({ accountId: a.id, asset: a.name, opening: r0(opening), added: r0(added), addedLate: r0(addedLate), rate: r[1], rateLabel: r[2], amount });
  }
  return out;
}

export type GapFinding = { accountId: string; ledger: string; missing: string[]; average: number };
const REGULAR = /\b(rent|salar(y|ies)|wages|electricity|power|internet|broadband|telephone|mobile bill|maintenance|accounting fees?|audit fees?|professional fees?|retainer)\b/i;

/** Monthly expenses (rent, salary, electricity…) booked in most months but missing in some: likely outstanding. */
export function recurringGaps(accounts: Acc[], journals: J[], fyStart: string, upTo: string): GapFinding[] {
  const months: string[] = [];
  for (let d = new Date(fyStart + "T00:00:00Z"); d.toISOString().slice(0, 7) <= upTo.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const out: GapFinding[] = [];
  for (const a of accounts.filter(a => a.type === "expense" && REGULAR.test(a.name))) {
    const by = new Map<string, number>();
    for (const j of journals) { if (j.date < fyStart || j.date > upTo) continue; for (const l of j.lines) if (l.account_id === a.id && +l.dr > 0) by.set(j.date.slice(0, 7), (by.get(j.date.slice(0, 7)) ?? 0) + +l.dr); }
    if (by.size < 3) continue;
    const missing = months.filter(m => !by.has(m));
    if (missing.length && missing.length <= months.length / 2) out.push({ accountId: a.id, ledger: a.name, missing, average: r0([...by.values()].reduce((s, v) => s + v, 0) / by.size) });
  }
  return out;
}
