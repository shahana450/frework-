// Evening closing: at the hour the owner picks, FreBook sends one WhatsApp message — what's booked today, cash and
// bank as they stand, and a prompt to reply with anything not yet booked (typed or as a voice note). "DONE" closes
// the day with the updated figures. Built from the books only: no AI.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadReminderData } from "./reminderData";
import { loadOverdue, fmtINR } from "./collectAlert";
import type { Summary } from "./reminders";
import type { DueItem } from "./compliance";
import { penaltyFor } from "./penaltyClock";

export type ClosingFacts = {
  business: string; today: string; entriesToday: number; summary: Summary;
  dueSoon: { title: string; daysLeft: number; amount: number | null; penalty?: string | null }[];
  topDebtor: { name: string; balance: number } | null; networkBills: number;
};

const day = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const total = (b: { balance: number }[]) => b.reduce((s, x) => s + x.balance, 0);

/** "DONE", "nothing", "that's all", "ഇല്ല", "बस" … — the owner has nothing more to book today. */
export const isClosingDone = (t: string) =>
  /^\s*(done|all done|ok done|that'?s all|nothing( (else|more))?|no( more)?|nope|finished|close( the)? day|ഇല്ല|കഴിഞ്ഞു|बस|हो गया|कुछ नहीं|illa|kazhinju|bas|ho gaya)\s*[.!]*\s*$/i.test(t);

function moneyLines(s: Summary): string[] {
  const out = [`🧾 Sales today ${fmtINR(s.salesToday)} · received ${fmtINR(s.receiptsToday)} · paid ${fmtINR(s.paymentsToday)}`];
  const cash = total(s.cash), bank = s.bank.slice(0, 3);
  out.push(`💵 Cash in hand ${fmtINR(cash)}${bank.length ? ` · ${bank.map(b => `${b.name} ${fmtINR(b.balance)}`).join(" · ")}` : ""}`);
  return out;
}

function extras(f: ClosingFacts): string[] {
  const out: string[] = [];
  for (const c of f.dueSoon.slice(0, 2)) out.push(`⏰ ${c.title} ${c.daysLeft < 0 ? `is ${-c.daysLeft} day${c.daysLeft === -1 ? "" : "s"} late` : c.daysLeft === 0 ? "is due today" : `due in ${c.daysLeft} day${c.daysLeft === 1 ? "" : "s"}`}${c.amount ? ` (${fmtINR(c.amount)})` : ""}.${c.penalty ? ` ${c.penalty}` : ""}`);
  if (f.topDebtor) out.push(`👥 ${f.topDebtor.name} owes you ${fmtINR(f.topDebtor.balance)}. Reply *LIST* for reminders to send.`);
  if (f.networkBills) out.push(`📥 ${f.networkBills} bill${f.networkBills === 1 ? "" : "s"} from suppliers waiting in FreBook Network — accept in the app.`);
  return out;
}

/** The evening message: today so far, then "anything not booked yet?". */
export function closingText(f: ClosingFacts): { full: string; oneLine: string } {
  const full = [
    `🌙 *Evening closing — ${f.business}*, ${day(f.today)}`,
    "",
    f.entriesToday ? `Booked today: *${f.entriesToday} entr${f.entriesToday === 1 ? "y" : "ies"}*` : "Nothing booked today yet.",
    ...moneyLines(f.summary),
    "",
    "Anything not booked yet? Reply now — type it or send a *voice note*, e.g.",
    "_sold 3500 cash to Ravi_ · _paid 800 for tea and auto_",
    "Reply *DONE* when everything's in.",
    ...(extras(f).length ? ["", ...extras(f)] : []),
  ].join("\n");
  const oneLine = `${f.entriesToday ? `${f.entriesToday} entries booked today, sales ${fmtINR(f.summary.salesToday)}` : "nothing booked today yet"}. Reply with anything not booked — type it or send a voice note — then DONE`;
  return { full, oneLine };
}

/** After "DONE": the day closed, with the figures as they now stand. */
export function closedText(f: ClosingFacts): string {
  return [
    `✅ *Day closed — ${f.business}*, ${day(f.today)}`,
    "",
    `${f.entriesToday} entr${f.entriesToday === 1 ? "y" : "ies"} today.`,
    ...moneyLines(f.summary),
    ...(extras(f).length ? ["", ...extras(f)] : []),
    "",
    "Good night! 🌙",
  ].join("\n");
}

export async function loadClosingFacts(sb: SupabaseClient, bizId: string, today: string): Promise<ClosingFacts | null> {
  const d = await loadReminderData(sb, bizId, today).catch(() => null);
  if (!d) return null;
  const [{ count }, net, overdue] = await Promise.all([
    sb.from("fw_fin_journals").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("status", "posted").eq("date", today),
    sb.from("fw_fin_feed_items").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("provider", "frebook_network").eq("status", "new").then(r => r, () => ({ count: 0 })),
    loadOverdue(sb, bizId, 30, today).catch(() => null),
  ]);
  const top = (overdue?.overdue ?? []).slice().sort((a, b) => b.balance - a.balance)[0];
  return {
    business: d.business, today, entriesToday: count ?? 0, summary: d.summary,
    dueSoon: (d.compliance as DueItem[]).filter(c => !c.filed && c.daysLeft <= 5 && c.daysLeft >= -3).map(c => ({ title: c.title, daysLeft: c.daysLeft, amount: c.amount ?? null, penalty: penaltyFor(c)?.text ?? null })),
    topDebtor: top ? { name: top.name, balance: top.balance } : null,
    networkBills: (net as { count?: number | null }).count ?? 0,
  };
}
