"use client";
// Choose a FreBook plan: free trial, then the plans in lib/plans.ts (shown by the shared FreBookPlans component),
// monthly or yearly (2 months free). Referral link below.
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { FreBookPlans } from "@/components/pricing/FreBookPlans";
import { TRIAL_CREDITS, type Billing, isLegacyPlan, planLabel, planById, REFERRAL_DISCOUNT_PCT, SUBSCRIPTION_GST_RATE, type FreBookPlan } from "@/lib/plans";
import { TRIAL_DAYS } from "@/lib/claimTrial";

declare global {
  interface Window {
    Razorpay: new (opts: Record<string, unknown>) => { open(): void };
  }
}

type Referral = { code: string; link: string; pct: number; joined: number; paid: number; credits: number; next_payment_discount: number; next_payment_reason: "referred" | "referrer" | null; setup_needed?: string };
const C = { bg: "#F5F7F4", ink: "#10201B", muted: "#5B6B64", line: "#E1E6E2", navy: "#0F2B25", gold: "#C9A24A", pos: "#0B7A55", posSoft: "#E2F4EC" };
const fmt = (n: number) => n.toLocaleString("en-IN");

export default function PricingPage() {
  const router = useRouter();
  const [user, setUser] = useState<{ id: string; email: string; name: string } | null>(null);
  const [currentSub, setCurrentSub] = useState<{ plan: string; status: string; ends_at: string } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [claimMsg, setClaimMsg] = useState("");
  const [trialUsed, setTrialUsed] = useState(false);   // any past subscription row means the free trial is gone
  const [ref, setRef] = useState<Referral | null>(null);
  const [copied, setCopied] = useState(false);
  const [billing, setBilling] = useState<Billing>("yearly");
  const canClaim = !currentSub && !trialUsed;
  const disc = ref?.next_payment_discount ?? 0;

  // One free trial, once per account: the server refuses a second claim with 409.
  async function claimTrial() {
    setPaying("trial"); setClaimMsg("");
    try {
      const r = await fetch("/api/finance/subscription/claim-trial", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 409) setTrialUsed(true); setClaimMsg(d.error ?? "Couldn't start your free trial."); return; }
      setCurrentSub({ plan: "fb_ca", status: "trial", ends_at: d.ends_at });
      setClaimMsg(`✓ Your free trial has started — every feature, any number of businesses, until ${new Date(d.ends_at).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}.`);
      setTimeout(() => router.push("/finance/start"), 1800);
    } catch {
      setClaimMsg("Couldn't start your free trial. Please try again.");
    } finally { setPaying(null); }
  }

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user: u } }) => {
      if (!u) { router.replace("/login"); return; }
      setUser({ id: u.id, email: u.email ?? "", name: u.user_metadata?.full_name ?? u.email ?? "" });
      const { data } = await supabase.from("fw_fin_subscriptions").select("plan,status,subscription_ends_at").eq("user_id", u.id)
        .in("status", ["active", "trial"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (data && (!data.subscription_ends_at || data.subscription_ends_at > new Date().toISOString())) setCurrentSub({ plan: data.plan, status: data.status, ends_at: data.subscription_ends_at });
      const { count } = await supabase.from("fw_fin_subscriptions").select("user_id", { count: "exact", head: true }).eq("user_id", u.id);
      if ((count ?? 0) > 0) setTrialUsed(true);
      fetch("/api/finance/referral").then(r => r.ok ? r.json() : null).then(j => j && setRef(j)).catch(() => null);
    });
    if (!document.getElementById("rzp-script")) {
      const s = document.createElement("script");
      s.id = "rzp-script"; s.src = "https://checkout.razorpay.com/v1/checkout.js";
      document.head.appendChild(s);
    }
  }, [router]);

  async function handleBuy(plan: FreBookPlan) {
    if (!user) return;
    setPaying(plan.id);
    try {
      const res = await fetch("/api/finance/subscription/create-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan: plan.id, billing }) });
      const started = await res.json();
      if (!res.ok || !(started.order_id || started.subscription_id)) throw new Error(started.error ?? "Couldn't start the payment.");
      const auto = started.mode === "subscription";
      const total = (started.amount_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
      const off = started.discount_pct ? ` · ${started.discount_pct}% referral discount` : "";
      const rzp = new window.Razorpay({
        key: started.key_id, name: "FreWork",
        description: `FreBook ${plan.name} — ₹${total} incl. GST${off}${auto ? " · renews automatically" : billing === "yearly" ? " · one year" : " · one month"}`,
        ...(auto ? { subscription_id: started.subscription_id } : { order_id: started.order_id, amount: started.amount_paise, currency: "INR" }),
        prefill: { name: user.name, email: user.email }, theme: { color: C.navy },
        handler: async (response: Record<string, string>) => {
          const v = await fetch("/api/finance/subscription/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(response) });
          if (!v.ok) {
            const d = await v.json().catch(() => ({}));
            alert(`${d.error ?? "We couldn't confirm the payment."} If money was deducted, it will be refunded or activated within a day — contact support with payment id ${response.razorpay_payment_id}.`);
            return;
          }
          router.push("/finance?subscribed=1");
        },
      });
      rzp.open();
    } catch (e) {
      alert(e instanceof Error && e.message ? e.message : "Payment failed. Please try again.");
    } finally {
      setPaying(null);
    }
  }

  const currentId = currentSub ? (planById(currentSub.plan)?.id ?? (isLegacyPlan(currentSub.plan) ? "frebook" : null)) : null;
  const paidCurrent = currentSub && currentSub.status === "active" ? currentId : null;
  const share = ref ? `Try FreBook — AI bookkeeping on chat & WhatsApp. Use my link for ${ref.pct}% off your first month: ${ref.link}` : "";

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Manrope',system-ui,sans-serif" }}>
      <nav style={{ borderBottom: `1px solid ${C.line}`, padding: "0 1.5rem", display: "flex", alignItems: "center", gap: "1rem", height: 56, background: "#FFFFFF" }}>
        <Link href="/finance" style={{ color: C.navy, fontWeight: 900, textDecoration: "none" }}>FreWork</Link>
        <span style={{ color: C.muted }}>›</span>
        <span style={{ fontSize: "0.88rem" }}>FreBook plans</span>
        <div style={{ flex: 1 }} />
        {user && <span style={{ fontSize: "0.78rem", color: C.muted }}>{user.email}</span>}
      </nav>

      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "2.5rem 1.25rem 4rem", display: "flex", flexDirection: "column", gap: 22 }}>
        <header style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: "clamp(1.7rem,3.4vw,2.4rem)", fontWeight: 900, margin: "0 0 0.4rem", letterSpacing: "-0.03em" }}>
            Every feature on every plan. <span style={{ color: C.pos }}>Bigger plans, more AI per rupee.</span>
          </h1>
          <p style={{ color: C.muted, margin: 0 }}>Prices + {SUBSCRIPTION_GST_RATE}% GST. Pay monthly, or yearly and get 2 months free.</p>
        </header>

        {currentSub && (
          <div style={{ background: C.posSoft, color: C.pos, borderRadius: 12, padding: "0.8rem 1.2rem", textAlign: "center", fontSize: "0.9rem" }}>
            You&apos;re on <b>{currentSub.status === "trial" ? "the free trial" : planLabel(currentSub.plan)}</b>{currentSub.ends_at ? ` until ${new Date(currentSub.ends_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : ""}.
            <Link href="/finance" style={{ color: C.navy, marginLeft: 12, fontWeight: 800, textDecoration: "none" }}>Go to FreBook →</Link>
          </div>
        )}

        {/* Free trial */}
        {canClaim && (
          <section style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", padding: "18px 20px", borderRadius: 18, background: "linear-gradient(120deg,#0F2B25,#1B4237)", color: "#FFFFFF" }}>
            <span aria-hidden="true" style={{ fontSize: 30 }}>🎁</span>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontWeight: 900, fontSize: 18 }}>Try everything free for {TRIAL_DAYS} days</div>
              <div style={{ color: "#C9D3CE", fontSize: 14 }}>All features, any number of businesses and {TRIAL_CREDITS} AI credits. No card needed. Choose a plan when the trial ends.</div>
            </div>
            <button onClick={claimTrial} disabled={paying !== null} style={{ height: 44, padding: "0 20px", borderRadius: 12, border: "none", background: C.gold, color: "#1B2A22", fontWeight: 900, cursor: "pointer" }}>
              {paying === "trial" ? "Starting…" : `Start free ${TRIAL_DAYS}-day trial`}
            </button>
          </section>
        )}

        {claimMsg && <div role="status" style={{ background: claimMsg.startsWith("✓") ? C.posSoft : "rgba(194,50,31,0.08)", color: claimMsg.startsWith("✓") ? C.pos : "#C2321F", borderRadius: 10, padding: "0.8rem 1.2rem", textAlign: "center", fontWeight: 700 }}>{claimMsg}</div>}

        {disc > 0 && (
          <div style={{ background: "#FFF4DB", color: "#8A5A00", border: "1px solid #F2D29B", borderRadius: 12, padding: "0.8rem 1.2rem", textAlign: "center", fontWeight: 700 }}>
            🎉 {disc}% off your next payment — {ref?.next_payment_reason === "referred" ? "you joined with a referral link" : "a friend you referred has subscribed"}. Applied automatically at checkout.
          </div>
        )}

        {/* Plans */}
        <FreBookPlans billing={billing} onBilling={setBilling} discountPct={disc} cta={(plan: FreBookPlan) => ({
          current: paidCurrent === plan.id,
          disabled: paying !== null,
          label: paying === plan.id ? "Opening payment…" : paidCurrent ? `Switch to ${plan.name}` : `Choose ${plan.name}`,
          onClick: () => handleBuy(plan),
        })} />

        {/* What every plan includes — listed once */}
        <section aria-labelledby="pr-incl" style={{ background: "#FFFFFF", border: `1px solid ${C.line}`, borderRadius: 20, padding: "22px 22px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <h2 id="pr-incl" style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>Every plan includes everything</h2>
            <span style={{ fontSize: 13.5, color: C.muted }}>One login · all features · plans differ only in businesses and AI credits</span>
          </div>
          <div style={{ display: "grid", gap: 18, gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))" }}>
            {[
              { h: "Record", items: ["Chat entries in English or Hinglish", "WhatsApp bot and voice notes", "Bill photos booked item-wise", "Bank statements — even password-protected"] },
              { h: "GST", items: ["GST invoices, bills, credit and debit notes", "GSTR-1 & 3B prepared, GSTR-1 filed online", "GSTR-2B ITC match and supplier chase", "e-Invoice IRN and e-way bill"] },
              { h: "Tax & compliance", items: ["TDS on entries and quarterly return (Form 140)", "MSME 45-day payment alerts (43B(h))", "Income-tax notices, 26AS and AIS fetched", "Due-date reminders"] },
              { h: "Books & reports", items: ["Ledgers, receivables and payables", "P&L, Balance Sheet, TB — Schedule III", "Styled Excel exports", "Tally push and import"] },
            ].map(g => (
              <div key={g.h} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", color: C.navy }}>{g.h}</div>
                {g.items.map(it => <div key={it} style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.45 }}><span style={{ color: C.pos, fontWeight: 900 }}>✓</span>{it}</div>)}
              </div>
            ))}
          </div>
        </section>

        {/* Referral */}
        <section style={{ background: "#FFFFFF", border: `1px solid ${C.line}`, borderRadius: 20, padding: 20, display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.14em", textTransform: "uppercase", color: C.gold }}>Refer & save</div>
            <h2 style={{ margin: "4px 0 6px", fontSize: 20 }}>{REFERRAL_DISCOUNT_PCT}% off for your friend — and {REFERRAL_DISCOUNT_PCT}% off for you</h2>
            <p style={{ margin: 0, color: C.muted, fontSize: 14, lineHeight: 1.55 }}>A new account made with your link gets the free trial, then half off its first month. When they pay, you get half a month off your next payment too.</p>
          </div>
          {ref?.setup_needed ? <div style={{ color: "#8A5A00", fontSize: 13 }}>Referrals are being set up — check back soon.</div> : ref ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input readOnly value={ref.link} aria-label="Your referral link" onFocus={e => e.currentTarget.select()} style={{ flex: 1, minWidth: 0, height: 42, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 12px", fontSize: 13.5, color: C.ink, background: C.bg }} />
                <button onClick={() => { navigator.clipboard?.writeText(ref.link); setCopied(true); setTimeout(() => setCopied(false), 1800); }} style={{ height: 42, padding: "0 14px", borderRadius: 10, border: "none", background: C.navy, color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>{copied ? "Copied ✓" : "Copy"}</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" style={{ height: 42, padding: "0 14px", borderRadius: 10, background: "#25D366", color: "#08311E", fontWeight: 800, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Share</a>
              </div>
              <div style={{ display: "flex", gap: 18, fontSize: 13, color: C.muted }}>
                <span><b style={{ color: C.ink }}>{ref.joined}</b> joined</span>
                <span><b style={{ color: C.ink }}>{ref.paid}</b> subscribed</span>
                <span><b style={{ color: C.pos }}>{ref.credits}</b> half-price month{ref.credits === 1 ? "" : "s"} waiting</span>
              </div>
            </div>
          ) : <div style={{ color: C.muted, fontSize: 13 }}>Loading your link…</div>}
        </section>

        <div style={{ textAlign: "center", fontSize: "0.78rem", color: C.muted, lineHeight: 1.8 }}>
          AI credits: a chat or WhatsApp entry, a question, a bill read or a voice note uses 1; an AI-read statement page uses 2. Excel / CSV statements, sales & purchase templates, manual entries and reports are free. Need more than 25 businesses? Write to us for a CA plan sized to your practice.<br />
          Payments secured by Razorpay · GST invoice for every payment · Cancel anytime · Data stored in India
        </div>
      </div>
    </div>
  );
}
