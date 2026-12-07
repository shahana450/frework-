// FreBook plans: the same features on every plan; they differ in how many businesses one login can keep and how many
// AI credits they get each month (chat/WhatsApp entry, question, bill read, voice note = 1; AI-read statement page = 2).
// Excel/CSV statements, sales & purchase templates, manual entries and reports use no credits. Credits are set so that even in a bad
// month the AI cost stays affordable. Higher plans get more credits per rupee (Starter ₹1.25 a credit → CA Practice ₹0.77).
// The server charges and verifies against PLAN_PRICES; pages only display them.
const FEATURES = [
  "FreBook chat bookkeeping — AI drafts, you confirm",
  "GST invoicing, purchase bills and journals",
  "Ledgers, receivables & payables by party",
  "Bank statement import (CSV / Excel) and reconciliation",
  "GSTR-1 & GSTR-3B preparation",
  "TDS tracker",
  "Tally push and import",
  "P&L, Balance Sheet and trial balance",
] as const;

export type FreBookPlan = {
  id: string; name: string; price: number; yearly: number; businesses: number | null; credits: number;
  audience: string; features: readonly string[]; badge?: string; sold: boolean;
};
export type Billing = "monthly" | "yearly";

/** ₹ per month / per year (2 months free), + GST. Starter 1 business · Basic 2 · Business 3 · Pro 8 · CA Practice 25. */
export const ALL_PLANS: readonly FreBookPlan[] = [
  { id: "fb_starter", name: "Starter", price: 499, yearly: 4990, businesses: 1, credits: 1000, audience: "One shop or freelancer", features: FEATURES, sold: true },
  { id: "fb_basic", name: "Basic", price: 699, yearly: 6990, businesses: 2, credits: 1500, audience: "A shop and a side business", features: FEATURES, sold: true },
  { id: "fb_business", name: "Business", price: 999, yearly: 9990, businesses: 3, credits: 2500, audience: "Growing small business", features: FEATURES, badge: "Most popular", sold: true },
  { id: "fb_pro", name: "Pro", price: 1999, yearly: 19990, businesses: 8, credits: 5500, audience: "Group companies or a small CA", features: FEATURES, sold: true },
  { id: "fb_ca", name: "CA Practice", price: 4999, yearly: 49990, businesses: 25, credits: 15000, audience: "Accountants with many clients", features: FEATURES, badge: "Best value", sold: true },
  // Earlier "Unlimited ₹1,499": no longer sold; everyone already on it keeps unlimited businesses
  { id: "frebook", name: "Unlimited", price: 1499, yearly: 14990, businesses: null, credits: 1200, audience: "Earlier plan", features: FEATURES, sold: false },
];
/** Plans on sale, cheapest first. */
export const FREBOOK_PLANS_LIST: readonly FreBookPlan[] = ALL_PLANS.filter(p => p.sold);

/** The top plan on sale. Trials and staff grants use it. */
export const FREBOOK_PLAN = FREBOOK_PLANS_LIST[FREBOOK_PLANS_LIST.length - 1];
export const LOWEST_PLAN = FREBOOK_PLANS_LIST[0];

export const PLAN_PRICES: Record<string, number> = Object.fromEntries(ALL_PLANS.map(p => [p.id, p.price]));
export const planById = (id: string | null | undefined) => ALL_PLANS.find(p => p.id === (id ?? "").trim().toLowerCase());

/** AI credits for the whole free trial (also everyone's until payments go live). Staff can grant more, 500 at a time. */
export const TRIAL_CREDITS = 500;
export const TRIAL_GRANT = 500;

/** AI credit top-ups (never expire; used after the month's / trial's own credits), + GST. */
export const TOPUP_PACKS = [
  { id: "cr1000", credits: 1000, price: 399, label: "Starter pack" },
  { id: "cr4000", credits: 4000, price: 1499, label: "Value pack", badge: "Best value" },
] as const;
// Packs sold before 7 Dec 2026 — still honoured for a payment started on the old page
const OLD_TOPUPS = [
  { id: "cr500", credits: 500, price: 399, label: "Starter pack" },
  { id: "cr2000", credits: 2000, price: 1499, label: "Value pack" },
] as const;
export const topupById = (id: string | null | undefined) => TOPUP_PACKS.find(p => p.id === id) ?? OLD_TOPUPS.find(p => p.id === id) ?? null;
export const topupPaise = (id: string) => { const p = topupById(id); return p ? Math.round(p.price * 100 * (1 + SUBSCRIPTION_GST_RATE / 100)) : null; };

/** ₹ per 100 credits on this plan — falls as plans grow. */
export const rupeesPer100Credits = (p: FreBookPlan) => Math.round((p.price / p.credits) * 100);
/** How much cheaper a credit is than on the entry plan, in %. */
export const creditSavingPct = (p: FreBookPlan) => Math.round((1 - (p.price / p.credits) / (LOWEST_PLAN.price / LOWEST_PLAN.credits)) * 100);

/** The cheapest plan on sale with room for this many businesses and AI actions a month (the top plan if none). */
export function recommendPlan(businesses: number, actions: number): FreBookPlan {
  return FREBOOK_PLANS_LIST.find(p => (p.businesses ?? Infinity) >= businesses && p.credits >= actions) ?? FREBOOK_PLAN;
}

/** AI credits per month on this plan. Trials get TRIAL_CREDITS. */
export function creditAllowance(plan: string | null | undefined, status?: string | null): number {
  if (status === "trial") return TRIAL_CREDITS;
  return planById(plan)?.credits ?? (isLegacyPlan(plan) ? TRIAL_CREDITS : 0);
}

/** The cheapest plan on sale that fits this many businesses and is above the current plan. */
export function upgradeFor(businessesNeeded: number, currentPlan?: string | null): FreBookPlan | null {
  const cur = planById(currentPlan);
  return FREBOOK_PLANS_LIST.find(p => (p.businesses === null || p.businesses >= businessesNeeded) && (!cur || p.price > cur.price)) ?? null;
}

/** How many businesses a login may keep on this plan. null = unlimited. A free trial gets Unlimited, to try everything. */
export function businessLimit(plan: string | null | undefined, status?: string | null): number | null {
  if (status === "trial") return null;
  const p = planById(plan);
  if (p) return p.businesses;
  return isLegacyPlan(plan) ? null : LOWEST_PLAN.businesses;   // earlier paid plans keep unlimited
}

/** Referral: the new user's first paid month and the referrer's next payment are both half price. */
export const REFERRAL_DISCOUNT_PCT = 50;

/** GST charged on the FreBook subscription (SAC 9983, 18%). Prices are shown "+ GST", so GST is added at checkout. */
export const SUBSCRIPTION_GST_RATE = 18;

/** What the customer pays, in paise: the month's or year's price, less any referral discount, + GST.
 *  A referral takes half of ONE month's price off — on a yearly plan too. Monthly ₹699 → 82482 (₹824.82). */
export function chargePaise(plan: string, discountPct = 0, billing: Billing = "monthly"): number | null {
  const p = planById(plan);
  if (!p || !p.sold && billing === "yearly") return null;
  const base = billing === "yearly" ? p.yearly : p.price;
  const off = p.price * discountPct / 100;
  return Math.round((base - off) * 100 * (1 + SUBSCRIPTION_GST_RATE / 100));
}
export const billingDays = (billing: Billing) => (billing === "yearly" ? 365 : 30);

// Plan ids sold before the single FreBook plan. Subscription rows may still carry them; they display, they are never sold.

export const LEGACY_PLAN_IDS = ["starter", "professional", "growth", "business", "enterprise", "basic", "pro"] as const;   // not the fb_basic / fb_pro plans

export function isLegacyPlan(id: string | null | undefined): boolean {
  return !!id && (LEGACY_PLAN_IDS as readonly string[]).includes(id.toLowerCase());
}

/** Display name for any stored plan id — never throws, never shows a raw id as if it were current. */
export function planLabel(id: string | null | undefined): string {
  if (!id) return "Free";
  const k = id.trim().toLowerCase();
  const cur = planById(k);
  if (cur) return `FreBook ${cur.name}`;
  const old = k ? k[0].toUpperCase() + k.slice(1) : "";
  return isLegacyPlan(k) ? `FreBook (earlier plan: ${old})` : `FreBook (${id})`;
}

/** "₹699" — the starting price, as pages show it ("from ₹699/month"). */
export const FREBOOK_PRICE_LABEL = `₹${LOWEST_PLAN.price.toLocaleString("en-IN")}`;
export const priceLabel = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Payments are not switched on yet: until NEXT_PUBLIC_PAYMENTS_LIVE=true, every login gets the full free trial
 *  (no paywall, unlimited businesses, trial statement allowance). */
export const PAYMENTS_LIVE = process.env.NEXT_PUBLIC_PAYMENTS_LIVE === "true";
