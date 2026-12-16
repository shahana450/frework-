// "Can I buy ₹2 lakh of stock now?" — a 30-day cash forecast from the books, answered without AI:
// today's cash + bank, less the spend; the usual daily money in and out (last 60 days); and the lumps that are
// scheduled — GST / TDS / PF due, payment reminders (rent, EMIs), salaries at the start of the month.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadQueryBooks } from "./intentEngine";
import { loadReminderData } from "./reminderData";

const r0 = (n: number) => Math.round(n);
const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(r0(n)).toLocaleString("en-IN")}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const nice = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "can I afford 2 lakh", "can I buy stock for 50k now?", "should I spend ₹1.5 crore" → the amount; else null. */
export function affordAmount(text: string): number | null {
  const t = text.toLowerCase().replace(/,/g, "");
  if (!/\b(afford|can i (buy|spend|pay|purchase|invest|take|order|get)|could i (buy|spend|pay|purchase)|should i (buy|spend|pay|purchase|invest)|is it (ok|safe|fine) to (buy|spend|pay|purchase|invest)|enough (cash|money) (to|for))\b/.test(t)) return null;
  const m = t.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|crores?|cr\b|k\b|thousand)?/);
  if (!m) return null;
  const n = parseFloat(m[1]), u = m[2] ?? "";
  const v = /^(lakh|lac|l$)/.test(u) ? n * 1e5 : /^(crore|cr)/.test(u) ? n * 1e7 : /^(k|thousand)/.test(u) ? n * 1e3 : n;
  return v >= 100 ? Math.round(v) : null;
}

export type Flow = { date: string; amount: number; what: string };
export type Forecast = { start: number; amount: number; days: { date: string; bal: number }[]; low: { date: string; bal: number }; buffer: number; waitDays: number | null; lumps: Flow[]; inPerDay: number; outPerDay: number };

/** Runs the 30-day forecast. Exported for tests. */
export function forecast(start: number, amount: number, today: string, inPerDay: number, outPerDay: number, lumps: Flow[], horizon = 30): Forecast {
  const run = (spendOn: number) => {
    let bal = start; const days: { date: string; bal: number }[] = [];
    for (let i = 0; i <= horizon; i++) {
      const d = addDays(today, i);
      if (i > 0) bal += inPerDay - outPerDay;
      for (const l of lumps) if (l.date === d || (i === 0 && l.date < today)) bal -= l.amount;
      if (i === spendOn) bal -= amount;
      days.push({ date: d, bal });
    }
    return days;
  };
  const days = run(0);
  const low = days.reduce((m, d) => (d.bal < m.bal ? d : m), days[0]);
  const buffer = Math.max(0, outPerDay * 7);
  let waitDays: number | null = null;
  if (low.bal < 0) for (let w = 1; w <= horizon - 5; w++) { const t = run(w); if (Math.min(...t.map(x => x.bal)) >= 0) { waitDays = w; break; } }
  return { start, amount, days, low, buffer, waitDays, lumps, inPerDay, outPerDay };
}

export function verdict(f: Forecast, today: string): { title: string; summary: string } {
  const after = f.start - f.amount;
  const lumps = f.lumps.filter(l => l.date <= f.days[f.days.length - 1].date).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4)
    .map(l => `${l.what} ${inr(l.amount)} (${l.date <= today ? "due now" : nice(l.date)})`).join(", ");
  const base = `Cash + bank today ${inr(f.start)}; after spending ${inr(f.amount)}: ${inr(after)}. Usual money in ≈${inr(f.inPerDay)}/day, out ≈${inr(f.outPerDay)}/day${lumps ? `; coming up: ${lumps}` : ""}.`;
  if (f.low.bal >= f.buffer) return { title: `✅ Yes, you can spend ${inr(f.amount)}`, summary: `${base} Your lowest point in the next 30 days is ${inr(f.low.bal)} (${nice(f.low.date)}) — still a week of expenses in hand.` };
  if (f.low.bal >= 0) return { title: `🟡 Yes, but it's tight`, summary: `${base} Your balance would dip to ${inr(f.low.bal)} on ${nice(f.low.date)} — less than a week of expenses. Collect a few dues first, or keep a buffer.` };
  const short = f.days.find(d => d.bal < 0)!;
  return {
    title: f.waitDays ? `⏳ Better to wait ${f.waitDays} day${f.waitDays === 1 ? "" : "s"}` : `❌ Not right now`,
    summary: `${base} Spending it today leaves you short by ${inr(-f.low.bal)} on ${nice(short.date)}.${f.waitDays ? ` If you spend it on ${nice(addDays(today, f.waitDays))} instead, you stay above zero.` : " Even waiting a few weeks doesn't cover it — collect dues, use a credit line, or spend less."}`,
  };
}

const isMoney = (a: { name: string; type: string; sub_type: string | null }) => a.sub_type === "cash" || a.sub_type === "bank" || (a.type === "asset" && /\b(cash|bank)\b/i.test(a.name) && !/charges|commission|interest|cash credit/i.test(a.name));
const LUMP = /salar|wage|gst|cgst|sgst|igst|tds|\bpf\b|provident|esi|loan|emi/i;

export async function affordCheck(sb: SupabaseClient, bizId: string, amount: number, today: string) {
  const [books, rd] = await Promise.all([loadQueryBooks(sb, bizId, today), loadReminderData(sb, bizId, today)]);
  if (books.error || !rd) return null;
  const acc = new Map(books.accounts.map(a => [a.id, a]));
  const money = new Set(books.accounts.filter(isMoney).map(a => a.id));
  const from = addDays(today, -60), monthAgo = addDays(today, -30);
  let start = 0, inn = 0, out = 0, salary30 = 0;
  for (const j of books.journals) {
    if (j.date > today) continue;
    for (const l of j.lines) if (money.has(l.account_id)) start += (+l.dr || 0) - (+l.cr || 0);
    if (j.date < from) continue;
    const m = j.lines.filter(l => money.has(l.account_id));
    if (!m.length || m.length === j.lines.length) continue;   // no cash/bank, or a transfer between them
    const lump = j.lines.some(l => !money.has(l.account_id) && LUMP.test(acc.get(l.account_id)?.name ?? ""));
    inn += m.reduce((s, l) => s + (+l.dr || 0), 0);
    if (!lump) out += m.reduce((s, l) => s + (+l.cr || 0), 0);
    if (j.date >= monthAgo && j.lines.some(l => /salar|wage/i.test(acc.get(l.account_id)?.name ?? ""))) salary30 += m.reduce((s, l) => s + (+l.cr || 0), 0);
  }
  const end = addDays(today, 30);
  const lumps: Flow[] = [];
  for (const c of rd.compliance) if (!c.filed && c.amount && c.due <= end && c.daysLeft >= -15) lumps.push({ date: c.due < today ? today : c.due, amount: c.amount, what: c.title });
  for (const p of rd.payments) if (p.amount && p.due_date <= end) lumps.push({ date: p.due_date < today ? today : p.due_date, amount: p.amount, what: p.title });
  if (salary30 > 0) { const t = new Date(today + "T00:00:00Z"); const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)).toISOString().slice(0, 10); lumps.push({ date: first, amount: salary30, what: "Salaries" }); }
  const f = forecast(r0(start), amount, today, inn / 60, out / 60, lumps);
  const v = verdict(f, today);
  return {
    forecast: f, ...v,
    answer: {
      tool: "afford", title: v.title, summary: v.summary,
      metrics: [
        { label: "Cash + bank today", value: r0(f.start) },
        { label: "After spending", value: r0(f.start - f.amount), tone: f.start - f.amount < 0 ? "bad" as const : "neutral" as const },
        { label: `Lowest in 30 days (${nice(f.low.date)})`, value: r0(f.low.bal), tone: f.low.bal < 0 ? "bad" as const : f.low.bal < f.buffer ? "neutral" as const : "good" as const },
      ],
      links: [{ label: "Cash flow", href: "/finance/reports?tab=cash_flow" }, { label: "Money owed to you", href: "/finance/receivables" }],
      note: "A forecast from your books: usual money in and out over the last 60 days, plus GST/TDS/PF due, payment reminders and salaries. Answered from your books — no AI credit used.",
    },
  };
}
