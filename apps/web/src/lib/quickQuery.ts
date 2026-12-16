// Questions that are really a report ("profit this month", "GST payable", "bank balance") are answered straight from the
// books, with no AI call and no credit. Anything less clear — another period, an amount, a party name — goes to the AI.
import { monthPeriod, type Period, type Tool } from "./bookQueries";

const RECORD = /\b(paid|pay|received|receive|sold|sell|bought|buy|purchased|spent|deposit(ed)?|withdr[ae]w|transfer(red)?|book|record|enter|add|create|post)\b/i;
const OTHER_PERIOD = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\bq[1-4]\b|quarter|week|yesterday|today|\d{1,2}[\/-]\d{1,2}|\b20\d\d\b|last year|previous year|vs\b|versus|compare/i;

const RULES: [RegExp, Tool][] = [
  [/\b(gst|igst|cgst|sgst|tax)\b.*\b(payable|liability|due|summary|position|to pay|owe)\b|\b(gst|tax) (payable|summary|liability)\b|^gst\??$/i, "gst_summary"],
  [/\b(profit|loss|p\s*&\s*l|p\s*and\s*l|pnl|net income|margin|earnings)\b/i, "profit_loss"],
  [/\bwho owes me\b|\b(receivables?|debtors?|sundry debtors|outstanding from customers|customers? owe|to collect|to receive)\b/i, "receivables"],
  [/\bwhom? do i owe\b|\b(payables?|creditors?|sundry creditors|i owe|to pay suppliers|suppliers? dues?|outstanding to suppliers)\b/i, "payables"],
  [/\b(top|biggest|largest|highest|major|main)\b.*\b(expenses?|spends?|costs?)\b|\bwhere (did|does) (my )?money go\b/i, "top_expenses"],
  [/\b(bank|cash|account)s?\b.*\bbalances?\b|\bbalances?\b.*\b(bank|cash)\b|\bhow much (money|cash) (do i have|is there)\b/i, "balances"],
];

/** A clear report question → which report and period; null when it needs the AI to understand it. */
export function quickQuery(message: string, today: string, fy: Period): { tool: Tool; p: Period } | null {
  const m = message.trim().replace(/\s+/g, " ");
  if (!m || m.length > 70 || RECORD.test(m) || OTHER_PERIOD.test(m) || /\d{3,}/.test(m)) return null;
  const hit = RULES.find(([re]) => re.test(m));
  if (!hit) return null;
  const p = /\blast month\b|\bprevious month\b/i.test(m) ? monthPeriod(today, -1)
    : /\bthis month\b|\bmonth to date\b|\bmtd\b/i.test(m) ? monthPeriod(today, 0)
    : fy;
  // "this month" on a report that has no period (balances, dues) is still the same report
  return { tool: hit[1], p };
}
