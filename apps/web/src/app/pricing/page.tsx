"use client";

import React, { useState, useEffect } from "react";
import { Navbar } from "@/components/layout/navbar";
import { motion, AnimatePresence } from "framer-motion";
import {
  Users, ArrowRight,
  ShieldCheck, Clock, BadgeCheck, Headphones,
  ChevronDown,
  MessageCircle, Landmark, Receipt, Calculator, RefreshCw, BarChart3, FileSpreadsheet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { FREBOOK_PLANS_LIST, FREBOOK_PRICE_LABEL, REFERRAL_DISCOUNT_PCT, type Billing, type FreBookPlan } from "@/lib/plans";
import { FreBookPlans } from "@/components/pricing/FreBookPlans";
import { TRIAL_CREDITS } from "@/lib/plans";
import { TRIAL_DAYS } from "@/lib/claimTrial";

const INCLUDED = [
  { icon: MessageCircle, title: "Bookkeeping by chat & WhatsApp", text: "Type or send a bill — the AI drafts the entry, you confirm." },
  { icon: Receipt, title: "GST invoices & bills", text: "Sales invoices, purchase bills, e-invoice and e-way bill files." },
  { icon: Landmark, title: "Bank import & reconciliation", text: "Excel, CSV or PDF statements with ledger suggestions." },
  { icon: Calculator, title: "GSTR-1, GSTR-3B & TDS", text: "Returns prepared from your books, TDS tracked." },
  { icon: RefreshCw, title: "Tally push & import", text: "Keep Tally in step, automatically." },
  { icon: BarChart3, title: "Schedule III statements", text: "P&L, Balance Sheet, notes, TB and cash flow." },
  { icon: FileSpreadsheet, title: "Excel exports", text: "Every statement and ledger, formatted." },
  { icon: Users, title: "Receivables & reminders", text: "Who owes you, with WhatsApp reminders." },
];
const MANAGED_PRICE = 3999;   // FreBook Managed — done-for-you service, priced separately


const FAQS = [
  { q: "What's the difference between the plans?", a: `How many businesses one login can keep and how many AI credits come each month: ${FREBOOK_PLANS_LIST.map(p => `${p.name} ${p.businesses} business${p.businesses === 1 ? "" : "es"} and ${p.credits.toLocaleString("en-IN")} credits`).join("; ")}. Bigger plans get more credits per rupee. A chat or WhatsApp entry, a question, a bill read or a voice note uses 1 credit; an AI-read statement page uses 2; Excel/CSV statements, sales & purchase templates, manual entries and reports are free. Every plan has every FreBook feature — chat bookkeeping, invoicing, ledgers, bank import, GST returns preparation, TDS tracker, Tally push and import, and reports.` },
  { q: "Is there a free trial?", a: `Yes — ${TRIAL_DAYS} days with every feature, any number of businesses and ${TRIAL_CREDITS} AI credits. No card needed. Need more credits during the trial? Ask us on WhatsApp.` },
  { q: "Is there a referral discount?", a: `Yes. Share your link from the Plans page: your friend gets ${REFERRAL_DISCOUNT_PCT}% off their first month, and when they pay, your next month is ${REFERRAL_DISCOUNT_PCT}% off too.` },
  { q: "Are professional services included?", a: "No. GST registration, ITR filing, ROC filings and audits are ordered separately, at the price shown on each service. Audits are performed by an independent Chartered Accountant." },
  { q: "Is GST extra?", a: "Yes. Plan prices are plus 18% GST. Pay monthly, or yearly and get 2 months free." },
  { q: "Can I cancel?", a: "Yes, anytime. Access continues until the end of the period you paid for. See the Refund Policy for the 7-day refund rule." },
  { q: "What payment methods do you accept?", a: "UPI, cards and net banking." },
];

const TRUST = [
  { icon: ShieldCheck, label: "Encrypted connections (HTTPS)" },
  { icon: BadgeCheck, label: "Verified professional experts" },
  { icon: Clock, label: "Cancel anytime" },
  { icon: Headphones, label: "Support on WhatsApp and email" },
];

export default function PricingPage() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [trialUsed, setTrialUsed] = useState(false);   // any subscription row (paid, trial or expired) means the free trial is gone
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState("");
  const [billing, setBilling] = useState<Billing>("yearly");
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      setLoggedIn(!!session);
      if (!session) return;
      const { count } = await supabase.from("fw_fin_subscriptions").select("user_id", { count: "exact", head: true }).eq("user_id", session.user.id);
      if ((count ?? 0) > 0) setTrialUsed(true);
    });
  }, []);

  // One free trial, once per account. The server refuses a second claim with 409.
  async function claimFreeMonth() {
    setClaiming(true); setClaimMsg("");
    try {
      const r = await fetch("/api/finance/subscription/claim-trial", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setClaimMsg(d.error ?? "Couldn't start your free trial. Please try again.");
        if (r.status === 409) { setTrialUsed(true); setTimeout(() => router.push("/finance/pricing"), 1800); }
        return;
      }
      setClaimMsg(`✓ Your free trial has started — FreBook is yours until ${new Date(d.ends_at).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}.`);
      setTimeout(() => router.push("/finance/start"), 1800);
    } catch {
      setClaimMsg("Couldn't start your free trial. Please try again.");
    } finally { setClaiming(false); }
  }

  const handlePlanClick = (plan: FreBookPlan) => {
    const key = plan.id;
    if (!loggedIn) router.push(`/register?plan=${key}`);
    else if (trialUsed) router.push(`/finance/pricing`);
    else claimFreeMonth();
  };

  const ctaLabel = () => {
    if (loggedIn && trialUsed) return "Subscribe Now";
    return claiming ? "Starting your free trial…" : `🎁 Start ${TRIAL_DAYS} days free`;
  };

  // Site palette (same as the homepage): soft grey ground, navy, ink, orange highlight, green for savings
  // FreBook palette: deep forest, ink, gold highlight, green for savings
  const NAVY = "#0F2B25", INK = "#10201B", MUTED = "#5B6B64", LINE = "#E1E6E2", ORANGE = "#946A1A", GREEN = "#0B7A55";

  return (
    <div className="min-h-screen" style={{ background: "#F5F7F4", color: INK, fontFamily: "var(--font-plus-jakarta),var(--font-inter),system-ui,sans-serif" }}>
      <Navbar />

      {/* ── Hero ── */}
      <section className="pt-32 pb-12 px-4 text-center relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse 60% 45% at 50% 0%, rgba(201,162,74,0.16), transparent 70%)" }} />
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="relative max-w-3xl mx-auto">
          <span className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 text-[12px] font-bold rounded-full mb-6" style={{ background: "#FFFFFF", border: `1px solid ${LINE}`, color: NAVY }}>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold tracking-wide" style={{ background: ORANGE, color: "#FFFFFF" }}>{TRIAL_DAYS} DAYS FREE</span>
            Simple pricing · no hidden fees
          </span>
          <h1 className="text-4xl sm:text-6xl font-extrabold leading-[1.08] mb-5" style={{ color: INK, letterSpacing: "-0.03em", textWrap: "balance" }}>
            Bookkeeping that runs itself, <span style={{ color: GREEN }}>priced to grow with you</span>
          </h1>
          <p className="text-lg mb-8 leading-relaxed" style={{ color: MUTED }}>
            Every FreBook feature on every plan. Choose by businesses and AI credits — bigger plans get AI credits up to {Math.max(...FREBOOK_PLANS_LIST.map(p => Math.round((1 - (p.price / p.credits) / (FREBOOK_PLANS_LIST[0].price / FREBOOK_PLANS_LIST[0].credits)) * 100)))}% cheaper. From {FREBOOK_PRICE_LABEL}/month + GST.
          </p>

          <div className="flex flex-wrap justify-center gap-2.5">
            {TRUST.map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium" style={{ background: "#FFFFFF", border: `1px solid ${LINE}`, color: MUTED }}>
                <Icon className="w-3.5 h-3.5" style={{ color: NAVY }} /> {label}
              </div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* ── Plan Cards ── */}
      <section className="px-4 pb-14">
        {claimMsg && (
          <div role="status" className="max-w-xl mx-auto mb-6 rounded-xl px-4 py-3 text-sm font-semibold text-center"
            style={claimMsg.startsWith("✓") ? { background: "#E3F6EE", color: GREEN } : { background: "#FDECEA", color: "#C2321F" }}>{claimMsg}</div>
        )}
        <div className="max-w-7xl mx-auto">
          <FreBookPlans billing={billing} onBilling={setBilling} cta={(plan: FreBookPlan) => ({
            label: ctaLabel(), onClick: () => handlePlanClick(plan), disabled: claiming,
            note: trialUsed ? undefined : `No card needed · ₹0 for ${TRIAL_DAYS} days`,
          })} />
        </div>
        <p className="text-center text-xs mt-6" style={{ color: MUTED }}>Prices are in ₹, plus 18% GST. Pay yearly and get 2 months free.</p>
      </section>

      {/* ── Every plan includes ── */}
      <section className="px-4 py-16" style={{ background: "#FFFFFF", borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <p className="text-xs font-bold tracking-widest uppercase mb-3" style={{ color: ORANGE }}>Same features on every plan</p>
            <h2 className="text-3xl sm:text-4xl font-extrabold" style={{ color: INK, letterSpacing: "-0.02em" }}>Everything a small business needs</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {INCLUDED.map(({ icon: I, title, text }) => (
              <div key={title} className="rounded-2xl p-5 transition-all hover:-translate-y-0.5" style={{ background: "#F7F8FC", border: `1px solid ${LINE}` }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: "#EEF0FA" }}>
                  <I className="w-4 h-4" style={{ color: NAVY }} />
                </div>
                <p className="text-sm font-bold mb-1" style={{ color: INK }}>{title}</p>
                <p className="text-xs leading-relaxed" style={{ color: MUTED }}>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Done for you ── */}
      <section className="px-4 pb-16">
        <div className="max-w-5xl mx-auto rounded-3xl p-8 md:p-10 grid md:grid-cols-[1fr_auto] gap-6 items-center" style={{ background: INK, color: "#FFFFFF" }}>
          <div>
            <p className="text-xs font-bold tracking-widest uppercase mb-2" style={{ color: "#FFB08A" }}>Rather not do it yourself?</p>
            <h3 className="text-3xl font-extrabold mb-2" style={{ letterSpacing: "-0.02em" }}>FreBook Managed</h3>
            <p className="text-sm max-w-xl leading-relaxed" style={{ color: "rgba(255,255,255,0.7)" }}>Our accounting team keeps your books in FreBook every month — entries, bank reconciliation, GST working and statements — and you see everything live.</p>
          </div>
          <div className="text-left md:text-right">
            <p className="text-4xl font-extrabold tabular-nums">₹{MANAGED_PRICE.toLocaleString("en-IN")}<span className="text-sm font-medium" style={{ color: "rgba(255,255,255,0.6)" }}> /month + GST</span></p>
            <Link href="/contact" className="inline-flex mt-3 items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold" style={{ background: ORANGE, color: "#FFFFFF" }}>
              Talk to us <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── Stats ── */}
      <section className="px-4 pb-16">
        <div className="max-w-4xl mx-auto rounded-3xl overflow-hidden grid grid-cols-2 md:grid-cols-4" style={{ background: "#FFFFFF", border: `1px solid ${LINE}` }}>
          {[
            { val: FREBOOK_PRICE_LABEL, label: "From, per month + GST", sub: FREBOOK_PLANS_LIST.map(p => p.name).join(" · ") },
            { val: "7 days", label: "Refund window", sub: "See Refund Policy" },
            { val: "< 4 hrs", label: "Avg. support response", sub: "For paid plans" },
            { val: "Zero", label: "Lock-in or exit fees", sub: "Cancel anytime" },
          ].map(({ val, label, sub }, i) => (
            <div key={label} className="py-7 px-6 text-center" style={{ borderLeft: i % 2 ? `1px solid ${LINE}` : undefined }}>
              <p className="text-3xl font-extrabold mb-1" style={{ color: NAVY }}>{val}</p>
              <p className="text-xs font-bold mb-0.5" style={{ color: INK }}>{label}</p>
              <p className="text-[11px]" style={{ color: MUTED }}>{sub}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="px-4 pb-24">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-10">
            <p className="text-xs font-bold tracking-widest uppercase mb-3" style={{ color: ORANGE }}>Got questions?</p>
            <h2 className="text-3xl sm:text-4xl font-extrabold" style={{ color: INK, letterSpacing: "-0.02em" }}>Frequently asked</h2>
          </div>
          <div className="space-y-2">
            {FAQS.map((faq, i) => (
              <div key={i} className="rounded-2xl overflow-hidden" style={{ background: "#FFFFFF", border: `1px solid ${LINE}` }}>
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full flex items-center justify-between px-6 py-4 text-left">
                  <span className="text-sm font-bold pr-4" style={{ color: INK }}>{faq.q}</span>
                  <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform duration-200 ${openFaq === i ? "rotate-180" : ""}`} style={{ color: NAVY }} />
                </button>
                <AnimatePresence>
                  {openFaq === i && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                      <p className="px-6 pb-5 pt-4 text-sm leading-relaxed" style={{ color: MUTED, borderTop: `1px solid ${LINE}` }}>{faq.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>

          <div className="mt-12 text-center rounded-3xl p-8" style={{ background: "#FFFFFF", border: `1px solid ${LINE}` }}>
            <p className="text-sm mb-2" style={{ color: MUTED }}>Need something custom?</p>
            <p className="font-bold mb-5" style={{ color: INK }}>Our team will build a plan around your requirements.</p>
            <Link href="/contact" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm transition-all hover:-translate-y-0.5" style={{ background: NAVY, color: "#FFFFFF" }}>
              Talk to us <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
