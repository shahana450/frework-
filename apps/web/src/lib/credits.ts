// AI credits: every AI action is charged to the business owner's monthly allowance.
//   chat / WhatsApp entry 1 · question to the books 1 · bill or invoice read by AI 1 · voice note 1 · AI-read statement page 2
// Excel/CSV statements, sales & purchase templates, manual entries and reports never reach here, so they are free.
// Credits are kept in fw_fin_statement_usage (its "pages" column now holds credits), one row per owner per month.
// Free trial (and everyone before payments go live): TRIAL_CREDITS for the whole trial, counted from CREDITS_START,
// plus whatever staff grant — kept in that owner's row with month "bonus". Paid plans: the plan's credits each month.
// If the table isn't set up, nothing is blocked (the allowance simply isn't enforced).
import type { SupabaseClient } from "@supabase/supabase-js";
import { creditAllowance, planLabel, upgradeFor, planById, LOWEST_PLAN, PAYMENTS_LIVE, TRIAL_CREDITS } from "./plans";

export const CREDIT_COST = { chat: 1, question: 1, bill: 1, voice: 1, statementPage: 2 } as const;
/** From this share of the allowance on, the user is told how many credits are left. */
export const CREDIT_WARN_AT = 0.8;

const monthKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
/** Credits replaced statement pages this month; earlier rows held page counts and are not counted. */
export const CREDITS_START = "2026-12";
/** The usage row that holds credits granted by staff. */
export const BONUS_MONTH = "bonus";
/** The usage row that holds credits bought as top-ups (never expire). */
export const TOPUP_MONTH = "topup";
const n = (x: number) => x.toLocaleString("en-IN");

export type CreditCheck =
  | { ok: true; ownerId: string | null; used: number; allowance: number; trial?: boolean }
  | { ok: false; error: string; used: number; allowance: number; trial?: boolean; upgrade: { id: string; name: string; price: number; credits: number } | null };

/** Allowance for a subscription row (or none). A paid plan gets its credits each month; everyone else — the free
 *  trial, no plan, and everyone before payments go live — gets TRIAL_CREDITS for the whole trial, plus staff grants. */
export function allowanceFor(sub: { plan?: string | null; status?: string | null; subscription_ends_at?: string | null } | null, now = new Date(), granted = 0, topupLeft = 0): { allowance: number; live: boolean; trial: boolean } {
  const live = !!sub && (sub.status === "active" || sub.status === "trial") && (!sub.subscription_ends_at || sub.subscription_ends_at > now.toISOString());
  const paid = PAYMENTS_LIVE && live && sub!.status === "active";
  if (!paid) return { allowance: TRIAL_CREDITS + Math.max(0, granted) + Math.max(0, topupLeft), live, trial: true };
  return { allowance: (creditAllowance(sub!.plan, sub!.status) || LOWEST_PLAN.credits) + Math.max(0, topupLeft), live, trial: false };
}

/** Credits used: the whole trial (from CREDITS_START) for a trial, this month for a paid plan. Also the staff grant,
 *  the top-ups bought, and (paid plans) how much of the top-ups earlier months already spent beyond the plan. */
export function usedFrom(rows: { month: string; pages: number | null }[], trial: boolean, month = monthKey(), planCredits = 0): { used: number; granted: number; topup: number; topupSpent: number } {
  let used = 0, granted = 0, topup = 0, topupSpent = 0;
  for (const r of rows) {
    const v = Number(r.pages ?? 0);
    if (r.month === BONUS_MONTH) granted += v;
    else if (r.month === TOPUP_MONTH) topup += v;
    else if (r.month >= CREDITS_START && (trial || r.month === month)) used += v;
    else if (!trial && r.month >= CREDITS_START && r.month < month) topupSpent += Math.max(0, v - planCredits);
  }
  return { used, granted, topup, topupSpent };
}

export type CreditBalance = { used: number; allowance: number; left: number; trial: boolean; live: boolean; granted: number; topup: number; topupLeft: number; planCredits: number };
/** The full picture for one owner: what is used, the allowance (plan or trial + grants + top-ups left), what's left. */
export function balanceFrom(sub: { plan?: string | null; status?: string | null; subscription_ends_at?: string | null } | null, rows: { month: string; pages: number | null }[], now = new Date()): CreditBalance {
  const { trial } = allowanceFor(sub, now);
  const planCredits = trial ? 0 : creditAllowance(sub?.plan, sub?.status) || LOWEST_PLAN.credits;
  const { used, granted, topup, topupSpent } = usedFrom(rows, trial, monthKey(), planCredits);
  const topupLeft = Math.max(0, topup - topupSpent);
  const { allowance, live } = allowanceFor(sub, now, granted, topupLeft);
  return { used, allowance, left: Math.max(0, allowance - used), trial, live, granted, topup, topupLeft, planCredits };
}

/** An owner's balance from the database (null when the usage table isn't set up). */
export async function loadBalance(sb: SupabaseClient, ownerId: string): Promise<CreditBalance | null> {
  const [{ data: sub }, usage] = await Promise.all([
    sb.from("fw_fin_subscriptions").select("plan,status,subscription_ends_at").eq("user_id", ownerId).maybeSingle(),
    sb.from("fw_fin_statement_usage").select("month,pages").eq("owner_id", ownerId).gte("month", CREDITS_START),
  ]);
  if (usage.error) { console.error("AI credits: usage table unavailable —", usage.error.message); return null; }
  return balanceFrom(sub, (usage.data ?? []) as { month: string; pages: number | null }[]);
}

/** Add bought credits (never expire). Returns the new top-up total. */
export async function addTopup(sb: SupabaseClient, ownerId: string, credits: number): Promise<number | null> {
  if (!ownerId || credits <= 0) return null;
  const { data, error } = await sb.rpc("fw_fin_add_statement_pages", { p_owner: ownerId, p_month: TOPUP_MONTH, p_pages: Math.round(credits) });
  return error ? null : Number(data ?? 0);
}

/** The line shown once 80% is used; null below that. */
export function creditNote(used: number, allowance: number, trial = false): string | null {
  if (!allowance || used < allowance * CREDIT_WARN_AT) return null;
  const left = Math.max(0, allowance - used);
  return trial
    ? `${n(left)} of your ${n(allowance)} free-trial AI credits left. Choose a plan to keep the AI going; manual entries, sales & purchase templates, Excel/CSV statements and reports are always free.`
    : `${n(left)} of this month's ${n(allowance)} AI credits left. To save credits: download bank statements as Excel/CSV or PDF from NetBanking (not scans), make sales as invoices or upload the sales template, and open reports for profit, GST and balances — all free.`;
}

/** Whether `cost` more credits fit this month. Admins and unowned businesses are never blocked. */
export async function checkCredits(sb: SupabaseClient, businessId: string | null, userEmail: string | null | undefined, cost: number, what = "AI"): Promise<CreditCheck> {
  const { isAdminEmail } = await import("./apiAuth");   // loaded here: it opens a database client on import
  if (!businessId || cost <= 0 || isAdminEmail(userEmail)) return { ok: true, ownerId: null, used: 0, allowance: 0 };
  const { data: biz } = await sb.from("fw_fin_businesses").select("owner_id").eq("id", businessId).maybeSingle();
  const ownerId = (biz?.owner_id as string | undefined) ?? null;
  if (!ownerId) return { ok: true, ownerId: null, used: 0, allowance: 0 };
  const [{ data: sub }, usage] = await Promise.all([
    sb.from("fw_fin_subscriptions").select("plan,status,subscription_ends_at").eq("user_id", ownerId).maybeSingle(),
    sb.from("fw_fin_statement_usage").select("month,pages").eq("owner_id", ownerId).gte("month", CREDITS_START),
  ]);
  if (usage.error) { console.error("AI credits: usage table unavailable (not enforced) —", usage.error.message); return { ok: true, ownerId: null, used: 0, allowance: 0 }; }   // table not created yet → don't block
  const rows = (usage.data ?? []) as { month: string; pages: number | null }[];
  const { used, allowance, live, trial } = balanceFrom(sub, rows);
  if (used + cost <= allowance) return { ok: true, ownerId, used: used + cost, allowance, trial };
  const cur = live ? sub!.plan : null;
  const next = upgradeFor(0, cur && planById(cur)?.sold ? cur : null);
  const nextUp = next && next.credits > allowance ? next : null;
  if (trial) return {
    ok: false, used, allowance, trial,
    upgrade: { id: LOWEST_PLAN.id, name: LOWEST_PLAN.name, price: LOWEST_PLAN.price, credits: LOWEST_PLAN.credits },
    error: `${used >= allowance ? "Your free-trial AI credits are used up" : `Not enough free-trial AI credits left for ${what} (needs ${n(cost)})`} — ${n(used)} of ${n(allowance)} used. `
      + `Add credits from the dashboard (from ₹399 for 500), choose a plan (from ₹${n(LOWEST_PLAN.price)}/month), or ask FreWork support for more trial credits. `
      + "Everything else keeps working: manual entries, sales & purchase templates, Excel/CSV statements and reports don't use credits.",
  };
  return {
    ok: false, used, allowance,
    upgrade: nextUp ? { id: nextUp.id, name: nextUp.name, price: nextUp.price, credits: nextUp.credits } : null,
    error: `${used >= allowance ? "This month's AI credits are used up" : `Not enough AI credits left for ${what} (needs ${n(cost)})`} — ${n(used)} of ${n(allowance)} used on ${live ? planLabel(sub!.plan) : "the free start"}. AI is paused until next month.`
      + " Add credits from the dashboard (from ₹399 for 500, they never expire)."
      + (nextUp ? ` Or upgrade to ${nextUp.name} (₹${n(nextUp.price)}/month) for ${n(nextUp.credits)} credits a month.` : "")
      + " Everything else keeps working: manual entries, sales & purchase templates, Excel/CSV statements and reports don't use credits.",
  };
}

/** Staff: give an account more free-trial credits (added to its "bonus" row). Returns the new total granted. */
export async function grantTrialCredits(sb: SupabaseClient, ownerId: string, credits: number): Promise<number | null> {
  if (!ownerId || credits <= 0) return null;
  const { data, error } = await sb.rpc("fw_fin_add_statement_pages", { p_owner: ownerId, p_month: BONUS_MONTH, p_pages: Math.round(credits) });
  return error ? null : Number(data ?? 0);
}

export async function addCredits(sb: SupabaseClient, ownerId: string | null, cost: number) {
  if (!ownerId || cost <= 0) return;
  await sb.rpc("fw_fin_add_statement_pages", { p_owner: ownerId, p_month: monthKey(), p_pages: cost }).then(() => null, () => null);
}
