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
const n = (x: number) => x.toLocaleString("en-IN");

export type CreditCheck =
  | { ok: true; ownerId: string | null; used: number; allowance: number; trial?: boolean }
  | { ok: false; error: string; used: number; allowance: number; trial?: boolean; upgrade: { id: string; name: string; price: number; credits: number } | null };

/** Allowance for a subscription row (or none). A paid plan gets its credits each month; everyone else — the free
 *  trial, no plan, and everyone before payments go live — gets TRIAL_CREDITS for the whole trial, plus staff grants. */
export function allowanceFor(sub: { plan?: string | null; status?: string | null; subscription_ends_at?: string | null } | null, now = new Date(), granted = 0): { allowance: number; live: boolean; trial: boolean } {
  const live = !!sub && (sub.status === "active" || sub.status === "trial") && (!sub.subscription_ends_at || sub.subscription_ends_at > now.toISOString());
  const paid = PAYMENTS_LIVE && live && sub!.status === "active";
  if (!paid) return { allowance: TRIAL_CREDITS + Math.max(0, granted), live, trial: true };
  return { allowance: creditAllowance(sub!.plan, sub!.status) || LOWEST_PLAN.credits, live, trial: false };
}

/** Credits used: the whole trial (from CREDITS_START) for a trial, this month for a paid plan. Also the staff grant. */
export function usedFrom(rows: { month: string; pages: number | null }[], trial: boolean, month = monthKey()): { used: number; granted: number } {
  let used = 0, granted = 0;
  for (const r of rows) {
    if (r.month === BONUS_MONTH) granted += Number(r.pages ?? 0);
    else if (r.month >= CREDITS_START && (trial || r.month === month)) used += Number(r.pages ?? 0);
  }
  return { used, granted };
}

/** The line shown once 80% is used; null below that. */
export function creditNote(used: number, allowance: number, trial = false): string | null {
  if (!allowance || used < allowance * CREDIT_WARN_AT) return null;
  const left = Math.max(0, allowance - used);
  return trial
    ? `${n(left)} of your ${n(allowance)} free-trial AI credits left. Choose a plan to keep the AI going; manual entries, sales & purchase templates, Excel/CSV statements and reports are always free.`
    : `${n(left)} of this month's ${n(allowance)} AI credits left. Excel/CSV statements, sales & purchase templates, manual entries and reports don't use credits.`;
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
  if (usage.error) return { ok: true, ownerId: null, used: 0, allowance: 0 };          // table not created yet → don't block
  const rows = (usage.data ?? []) as { month: string; pages: number | null }[];
  const { trial: isTrial } = allowanceFor(sub);
  const { used, granted } = usedFrom(rows, isTrial);
  const { allowance, live, trial } = allowanceFor(sub, new Date(), granted);
  if (used + cost <= allowance) return { ok: true, ownerId, used: used + cost, allowance, trial };
  const cur = live ? sub!.plan : null;
  const next = upgradeFor(0, cur && planById(cur)?.sold ? cur : null);
  const nextUp = next && next.credits > allowance ? next : null;
  if (trial) return {
    ok: false, used, allowance, trial,
    upgrade: { id: LOWEST_PLAN.id, name: LOWEST_PLAN.name, price: LOWEST_PLAN.price, credits: LOWEST_PLAN.credits },
    error: `${used >= allowance ? "Your free-trial AI credits are used up" : `Not enough free-trial AI credits left for ${what} (needs ${n(cost)})`} — ${n(used)} of ${n(allowance)} used. `
      + `Choose a plan (from ₹${n(LOWEST_PLAN.price)}/month for ${n(LOWEST_PLAN.credits)} credits) or ask FreWork support for more trial credits. `
      + "Everything else keeps working: manual entries, sales & purchase templates, Excel/CSV statements and reports don't use credits.",
  };
  return {
    ok: false, used, allowance,
    upgrade: nextUp ? { id: nextUp.id, name: nextUp.name, price: nextUp.price, credits: nextUp.credits } : null,
    error: `${used >= allowance ? "This month's AI credits are used up" : `Not enough AI credits left for ${what} (needs ${n(cost)})`} — ${n(used)} of ${n(allowance)} used on ${live ? planLabel(sub!.plan) : "the free start"}. AI is paused until next month.`
      + (nextUp ? ` Upgrade to ${nextUp.name} (₹${n(nextUp.price)}/month) for ${n(nextUp.credits)} credits a month.` : "")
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
