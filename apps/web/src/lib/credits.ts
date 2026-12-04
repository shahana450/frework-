// AI credits: every AI action is charged to the business owner's monthly allowance.
//   chat / WhatsApp entry 1 · question to the books 1 · bill or invoice read by AI 1 · voice note 1 · AI-read statement page 2
// Excel/CSV statements, sales & purchase templates, manual entries and reports never reach here, so they are free.
// Credits are kept in fw_fin_statement_usage (its "pages" column now holds credits). If that table isn't set up,
// nothing is blocked (the allowance simply isn't enforced).
import type { SupabaseClient } from "@supabase/supabase-js";
import { creditAllowance, planLabel, upgradeFor, planById, FREBOOK_PLAN, LOWEST_PLAN, PAYMENTS_LIVE } from "./plans";

export const CREDIT_COST = { chat: 1, question: 1, bill: 1, voice: 1, statementPage: 2 } as const;
/** From this share of the allowance on, the user is told how many credits are left. */
export const CREDIT_WARN_AT = 0.8;

const monthKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const n = (x: number) => x.toLocaleString("en-IN");

export type CreditCheck =
  | { ok: true; ownerId: string | null; used: number; allowance: number }
  | { ok: false; error: string; used: number; allowance: number; upgrade: { id: string; name: string; price: number; credits: number } | null };

/** Allowance for a subscription row (or none). Before payments go live everyone gets the trial (top plan) allowance. */
export function allowanceFor(sub: { plan?: string | null; status?: string | null; subscription_ends_at?: string | null } | null, now = new Date()): { allowance: number; live: boolean } {
  const live = !!sub && (sub.status === "active" || sub.status === "trial") && (!sub.subscription_ends_at || sub.subscription_ends_at > now.toISOString());
  if (!PAYMENTS_LIVE) return { allowance: creditAllowance(FREBOOK_PLAN.id, "trial"), live };
  return { allowance: live ? creditAllowance(sub!.plan, sub!.status) : LOWEST_PLAN.credits, live };
}

/** The line shown once the month's use passes 80%; null below that. */
export function creditNote(used: number, allowance: number): string | null {
  if (!allowance || used < allowance * CREDIT_WARN_AT) return null;
  const left = Math.max(0, allowance - used);
  return `${n(left)} of this month's ${n(allowance)} AI credits left. Excel/CSV statements, sales & purchase templates, manual entries and reports don't use credits.`;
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
    sb.from("fw_fin_statement_usage").select("pages").eq("owner_id", ownerId).eq("month", monthKey()).maybeSingle(),
  ]);
  if (usage.error) return { ok: true, ownerId: null, used: 0, allowance: 0 };          // table not created yet → don't block
  const { allowance, live } = allowanceFor(sub);
  const used = Number(usage.data?.pages ?? 0);
  if (used + cost <= allowance) return { ok: true, ownerId, used: used + cost, allowance };
  const cur = live ? sub!.plan : null;
  const next = upgradeFor(0, cur && planById(cur)?.sold ? cur : null);
  const nextUp = next && next.credits > allowance ? next : null;
  return {
    ok: false, used, allowance,
    upgrade: nextUp ? { id: nextUp.id, name: nextUp.name, price: nextUp.price, credits: nextUp.credits } : null,
    error: `${used >= allowance ? "This month's AI credits are used up" : `Not enough AI credits left for ${what} (needs ${n(cost)})`} — ${n(used)} of ${n(allowance)} used on ${live ? planLabel(sub!.plan) : "the free start"}. AI is paused until next month.`
      + (nextUp ? ` Upgrade to ${nextUp.name} (₹${n(nextUp.price)}/month) for ${n(nextUp.credits)} credits a month.` : "")
      + " Everything else keeps working: manual entries, sales & purchase templates, Excel/CSV statements and reports don't use credits.",
  };
}

export async function addCredits(sb: SupabaseClient, ownerId: string | null, cost: number) {
  if (!ownerId || cost <= 0) return;
  await sb.rpc("fw_fin_add_statement_pages", { p_owner: ownerId, p_month: monthKey(), p_pages: cost }).then(() => null, () => null);
}
