"use client";
// Checks: the things small businesses get caught by — cash rules, personal spending in the books, suppliers raising
// prices, year-end closing entries, licences expiring — and a GST / income-tax notice reply drafter.
// Layout: a list of checks on the left (status, count, rupees), the chosen check on the right.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { saveEntry } from "@/lib/postEntry";
import { HT, SERIF } from "@/components/finance/PageHero";
import type { CashFinding, PersonalFinding, PriceFinding, DepProposal, GapFinding } from "@/lib/checks";
import { sec, actName, underNewAct } from "@/lib/itAct";

type Licence = { id: string; title: string; reference: string | null; authority: string | null; reply_due: string; status: string };
type Data = { period: { from: string; to: string; label: string; fy_id: string | null }; cash: CashFinding[]; personal: PersonalFinding[]; prices: PriceFinding[]; depreciation: DepProposal[]; gaps: GapFinding[]; licences: Licence[] };
type Notice = { notice_type?: string; section?: string; reference?: string; period?: string; reply_due?: string | null; amount_demanded?: number | null; summary?: string; issues?: { issue: string; notice_says: string; books_show: string; explanation: string }[]; documents_needed?: string[]; reply_letter?: string };
type Tab = "cash" | "personal" | "prices" | "yearend" | "licences" | "notice";
type Tone = "ok" | "warn" | "bad" | "info";

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const dt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dshort = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const daysTo = (d: string) => Math.round((Date.parse(d + "T00:00:00") - Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00")) / 86400000);
const TONE: Record<Tone, { dot: string; bg: string; fg: string; label: string }> = {
  ok: { dot: "#1F9D6B", bg: "#E3F3EC", fg: "#0B5E42", label: "Clear" },
  warn: { dot: "#C98A1A", bg: "#FBF1DA", fg: "#7A5300", label: "Review" },
  bad: { dot: "#C2412D", bg: "#FBE3DE", fg: "#8A2A1A", label: "At risk" },
  info: { dot: "#5E6B66", bg: "#EEE9DD", fg: "#5E6B66", label: "Tool" },
};
const RULE: Record<CashFinding["rule"], { title: string; short: string; what: string; tone: Tone }> = {
  "40A(3)": { title: "Cash payments over ₹10,000 a day", short: "s.40A(3)", what: "The expense is not allowed in income tax — it is added back to profit.", tone: "bad" },
  "269ST": { title: "Cash received ₹2 lakh or more", short: "s.269ST", what: "Penalty equal to the amount received (s.271DA).", tone: "bad" },
  "269SS/269T": { title: "Cash loans or deposits ₹20,000+", short: "s.269SS / 269T", what: "Penalty equal to the loan or repayment (s.271D / 271E).", tone: "bad" },
};

const card: React.CSSProperties = { background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 20, padding: "22px 24px" };
const btn = (primary?: boolean, small?: boolean): React.CSSProperties => ({ height: small ? 32 : 38, padding: small ? "0 12px" : "0 16px", borderRadius: 999, border: primary ? "none" : `1px solid ${HT.line}`, background: primary ? HT.green : "#FFFFFF", color: primary ? "#FFFFFF" : HT.ink, fontWeight: 700, fontSize: small ? 12.5 : 13.5, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });
const field: React.CSSProperties = { height: 40, borderRadius: 10, border: `1px solid ${HT.line}`, padding: "0 10px", fontSize: 14, fontFamily: "inherit", background: "#FFFFFF", color: HT.ink, boxSizing: "border-box" };
const pill = (t: Tone): React.CSSProperties => ({ fontSize: 11.5, fontWeight: 800, letterSpacing: "0.02em", padding: "3px 9px", borderRadius: 999, background: TONE[t].bg, color: TONE[t].fg, whiteSpace: "nowrap" });
const eyebrow: React.CSSProperties = { fontSize: 11.5, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: HT.goldInk };

function Head({ kicker, title, sub, right }: { kicker: string; title: string; sub: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap", marginBottom: 14 }}>
      <div style={{ flex: 1, minWidth: 260 }}>
        <div style={eyebrow}>{kicker}</div>
        <h2 style={{ margin: "4px 0 6px", fontFamily: SERIF, fontWeight: 400, fontSize: 28, lineHeight: 1.15 }}>{title}</h2>
        <p style={{ margin: 0, fontSize: 14, color: HT.muted, lineHeight: 1.6, maxWidth: 720 }}>{sub}</p>
      </div>
      {right}
    </div>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: "flex", gap: 12, alignItems: "center", background: "#EEF7F2", border: "1px solid #CFE7DB", borderRadius: 14, padding: "16px 18px", color: "#0B5E42", fontWeight: 700 }}>
    <span style={{ width: 28, height: 28, borderRadius: 999, background: "#1F9D6B", color: "#FFFFFF", display: "grid", placeItems: "center", fontSize: 15 }}>✓</span>{children}
  </div>
);

export default function ChecksPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState("");
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("cash");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [rule, setRule] = useState<CashFinding["rule"] | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const [showReviewed, setShowReviewed] = useState(false);
  const [lic, setLic] = useState({ title: "", number: "", authority: "", expiry: "" });
  const licFile = useRef<HTMLInputElement>(null), noticeFile = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [letter, setLetter] = useState("");

  const load = useCallback(async (b: string) => {
    const r = await fetch(`/api/finance/checks?business_id=${b}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error ?? "Couldn't run the checks."); return; }
    setD(j);
  }, []);
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const b = (readActiveBusiness(user.id) ?? "").replace(/﻿/g, "").trim();
      if (!b) { router.push("/finance/setup"); return; }
      setBizId(b); load(b);
      try { setReviewed(new Set(JSON.parse(localStorage.getItem(`fb_checks_reviewed_${b}`) ?? "[]"))); } catch { /* */ }
      const h = window.location.hash.slice(1) as Tab;
      if (["cash", "personal", "prices", "yearend", "licences", "notice"].includes(h)) setTab(h);
    });
  }, [router, load]);

  const markReviewed = (key: string, on: boolean) => setReviewed(prev => {
    const next = new Set(prev); if (on) next.add(key); else next.delete(key);
    try { localStorage.setItem(`fb_checks_reviewed_${bizId}`, JSON.stringify([...next])); } catch { /* */ }
    return next;
  });
  const post = async (key: string, entry: Parameters<typeof saveEntry>[0], ok: string) => {
    setBusy(key); setMsg(null);
    try { const r = await saveEntry(entry); setDone(s => new Set(s).add(key)); setMsg({ ok: true, t: `${ok} (${r.entry_no}).` }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : "Couldn't post." }); }
    finally { setBusy(""); }
  };
  const choose = (k: Tab) => { setTab(k); setMsg(null); history.replaceState(null, "", `#${k}`); };

  // Cash rules, grouped by rule and party
  const cashKey = (f: CashFinding) => `cash|${f.rule}|${f.party}|${f.date}`;
  const cashOpen = useMemo(() => (d?.cash ?? []).filter(f => !reviewed.has(cashKey(f))), [d, reviewed]);
  const cashShown = useMemo(() => (d?.cash ?? []).filter(f => (rule === "all" || f.rule === rule) && (showReviewed || !reviewed.has(cashKey(f)))), [d, rule, reviewed, showReviewed]);
  const parties = useMemo(() => {
    const m = new Map<string, { party: string; rule: CashFinding["rule"]; total: number; items: CashFinding[] }>();
    for (const f of cashShown) { const k = `${f.rule}|${f.party.toLowerCase()}`; const g = m.get(k) ?? { party: f.party, rule: f.rule, total: 0, items: [] }; g.total += f.amount; g.items.push(f); m.set(k, g); }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [cashShown]);
  const disallowed = cashOpen.filter(f => f.rule === "40A(3)").reduce((s, f) => s + f.amount, 0);
  const penalty = cashOpen.filter(f => f.rule !== "40A(3)").reduce((s, f) => s + f.amount, 0);

  const personalOpen = (d?.personal ?? []).filter(p => !done.has(`p-${p.journalId}-${p.accountId}`) && !reviewed.has(`pers|${p.journalId}|${p.accountId}`));
  const licSoon = (d?.licences ?? []).filter(l => daysTo(l.reply_due) <= 30);
  const yearOpen = (d?.depreciation ?? []).filter(p => !done.has(`d-${p.accountId}`)).length + (d?.gaps ?? []).filter(g => !done.has(`g-${g.accountId}`)).length;

  const items: { k: Tab; label: string; count: number; amount?: number; tone: Tone; note: string }[] = d ? [
    { k: "cash", label: "Cash rules", count: cashOpen.length, amount: disallowed + penalty, tone: cashOpen.length ? "bad" : "ok", note: cashOpen.length ? `${inr(disallowed + penalty)} at risk` : "No breaks found" },
    { k: "personal", label: "Personal spends", count: personalOpen.length, amount: personalOpen.reduce((s, p) => s + p.amount, 0), tone: personalOpen.length ? "warn" : "ok", note: personalOpen.length ? "Move to Drawings?" : "Nothing looks personal" },
    { k: "prices", label: "Price rises", count: d.prices.length, tone: d.prices.length ? "warn" : "ok", note: d.prices.length ? `Up to +${Math.max(...d.prices.map(p => p.pct))}%` : "No rises found" },
    { k: "yearend", label: "Year-end close", count: yearOpen, tone: yearOpen ? "warn" : "ok", note: yearOpen ? `${yearOpen} entr${yearOpen === 1 ? "y" : "ies"} to book` : "Nothing pending" },
    { k: "licences", label: "Licences", count: licSoon.length, tone: licSoon.some(l => daysTo(l.reply_due) < 0) ? "bad" : licSoon.length ? "warn" : "ok", note: d.licences.length ? `${d.licences.length} on file` : "Add your licences" },
    { k: "notice", label: "Notice reply", count: 0, tone: "info", note: "Draft a reply with AI" },
  ] : [];
  const fyFrom = d?.period.from ?? new Date().toISOString().slice(0, 10);
  const secOf = (r: string) => sec(r, fyFrom, true);
  const atRisk = items.filter(i => i.tone === "bad" || i.tone === "warn").length;

  return (
    <div style={{ minHeight: "100vh", background: HT.cream, fontFamily: SERIF, color: HT.ink }}>
      <style>{`
        .ck-wrap{max-width:1240px;margin:0 auto;padding:0 clamp(14px,3vw,32px) 64px;display:grid;grid-template-columns:300px minmax(0,1fr);gap:22px;align-items:start}
        .ck-nav{position:sticky;top:16px;display:flex;flex-direction:column;gap:8px}
        .ck-item{display:flex;gap:12px;align-items:center;width:100%;text-align:left;border:1px solid ${HT.line};background:${HT.paper};border-radius:16px;padding:13px 14px;cursor:pointer;font-family:inherit;color:${HT.ink};transition:transform .12s, box-shadow .12s}
        .ck-item:hover{transform:translateY(-1px);box-shadow:0 10px 24px -18px rgba(16,36,31,.5)}
        .ck-item[aria-current="true"]{background:${HT.green};border-color:${HT.green};color:#FFFFFF}
        .ck-item[aria-current="true"] .ck-note{color:#CFE0D8}
        .ck-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 0;border-top:1px solid ${HT.line}}
        .ck-ent{display:grid;grid-template-columns:110px minmax(0,1fr) auto auto;gap:12px;align-items:center;padding:9px 12px;border-radius:10px;font-size:13.5px}
        .ck-ent:nth-child(odd){background:#F8F3E8}
        @media(max-width:900px){.ck-wrap{grid-template-columns:minmax(0,1fr)}.ck-nav{position:static;flex-direction:row;overflow-x:auto;padding-bottom:4px}.ck-item{min-width:210px}.ck-ent{grid-template-columns:90px minmax(0,1fr) auto}.ck-ent .ck-hide{display:none}}
      `}</style>

      {/* Header band */}
      <header style={{ background: `linear-gradient(135deg, ${HT.green} 0%, #0E2A23 100%)`, color: "#FFFFFF", padding: "34px clamp(14px,3vw,32px) 30px", marginBottom: 22 }}>
        <div style={{ maxWidth: 1240, margin: "0 auto", display: "flex", gap: 20, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ ...eyebrow, color: HT.gold }}>Checks · {d?.period.label ?? "…"}</div>
            <h1 style={{ margin: "6px 0 8px", fontWeight: 400, fontSize: "clamp(30px,3.6vw,44px)", lineHeight: 1.1 }}>What could cost you, <i style={{ color: HT.gold }}>caught early</i></h1>
            <p style={{ margin: 0, color: "#CFE0D8", fontSize: 15, lineHeight: 1.6, maxWidth: 640 }}>Penalties, disallowed expenses, personal spends, price rises, year-end entries and licences — found in your books, each with a one-tap fix.</p>
          </div>
          {d && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <div style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 16, padding: "12px 16px", minWidth: 150 }}>
                <div style={{ fontSize: 12, color: "#B9D0C7" }}>Needs attention</div>
                <div style={{ fontSize: 30, lineHeight: 1.1, color: atRisk ? HT.rose : HT.mint }}>{atRisk} <span style={{ fontSize: 14, color: "#B9D0C7" }}>of 5 checks</span></div>
              </div>
              <div style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 16, padding: "12px 16px", minWidth: 170 }}>
                <div style={{ fontSize: 12, color: "#B9D0C7" }}>Money at risk</div>
                <div style={{ fontSize: 30, lineHeight: 1.1, color: disallowed + penalty ? HT.rose : HT.mint }}>{inr(disallowed + penalty)}</div>
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="ck-wrap">
        <nav className="ck-nav" aria-label="Checks">
          {!d && !err && <div style={{ ...card, color: HT.muted }}>Running the checks…</div>}
          {items.map(i => (
            <button key={i.k} className="ck-item" aria-current={tab === i.k} onClick={() => choose(i.k)}>
              <span style={{ width: 10, height: 10, borderRadius: 999, background: TONE[i.tone].dot, flex: "none", boxShadow: `0 0 0 4px ${TONE[i.tone].dot}22` }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 700, fontSize: 15.5 }}>{i.label}</span>
                <span className="ck-note" style={{ display: "block", fontSize: 12.5, color: HT.muted }}>{i.note}</span>
              </span>
              {i.count > 0 && <span style={{ ...pill(i.tone), background: tab === i.k ? "rgba(255,255,255,.14)" : TONE[i.tone].bg, color: tab === i.k ? "#FFFFFF" : TONE[i.tone].fg }}>{i.count}</span>}
            </button>
          ))}
        </nav>

        <main style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          {err && <div role="alert" style={{ ...card, background: "#FBE3DE", color: "#8A2A1A" }}>{err}</div>}
          {msg && <div role="status" style={{ ...card, padding: "12px 18px", background: msg.ok ? "#E3F3EC" : "#FBE3DE", color: msg.ok ? "#0B5E42" : "#8A2A1A", borderColor: msg.ok ? "#B9DFCC" : "#EDB7AA" }}>{msg.t}</div>}

          {/* ── Cash rules ── */}
          {d && tab === "cash" && (
            <section style={card}>
              <Head kicker={`Cash rules · ${actName(fyFrom)}`} title="Cash rules" sub={<>Payments and receipts in cash above these limits are either not allowed as an expense or bring a penalty equal to the amount. FreBook also warns you at the moment you make such an entry.{underNewAct(fyFrom) ? <> From 1 April 2026 the Income-tax Act, 2025 applies: s.40A(3) is now <b>s.36(4)</b>, s.269SS <b>s.185</b>, s.269ST <b>s.186</b> and s.269T <b>s.188</b> — the limits are the same.</> : null}</>} />
              {!d.cash.length ? <Empty>No cash rule breaks in {d.period.label}.</Empty> : (
                <>
                  {/* Impact */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginBottom: 16 }}>
                    <div style={{ background: "#FBEDE8", border: "1px solid #F1CFC4", borderRadius: 14, padding: "14px 16px" }}>
                      <div style={{ fontSize: 12.5, color: "#8A2A1A", fontWeight: 700 }}>Expense not allowed ({sec("40A(3)", fyFrom)})</div>
                      <div style={{ fontSize: 26 }}>{inr(disallowed)}</div>
                      <div style={{ fontSize: 12.5, color: HT.muted }}>≈ {inr(disallowed * 0.312)} more tax at 30% + cess</div>
                    </div>
                    <div style={{ background: penalty ? "#FBEDE8" : "#F6F1E6", border: `1px solid ${penalty ? "#F1CFC4" : HT.line}`, borderRadius: 14, padding: "14px 16px" }}>
                      <div style={{ fontSize: 12.5, color: penalty ? "#8A2A1A" : HT.muted, fontWeight: 700 }}>Penalty exposure ({underNewAct(fyFrom) ? "s.186 / 185 / 188" : "s.269ST / SS / T"})</div>
                      <div style={{ fontSize: 26 }}>{inr(penalty)}</div>
                      <div style={{ fontSize: 12.5, color: HT.muted }}>Cash receipts ₹2L+ and cash loans ₹20,000+</div>
                    </div>
                    <div style={{ background: "#F6F1E6", border: `1px solid ${HT.line}`, borderRadius: 14, padding: "14px 16px" }}>
                      <div style={{ fontSize: 12.5, color: HT.muted, fontWeight: 700 }}>Parties involved</div>
                      <div style={{ fontSize: 26 }}>{new Set(cashOpen.map(f => f.party.toLowerCase())).size}</div>
                      <div style={{ fontSize: 12.5, color: HT.muted }}>{cashOpen.length} day{cashOpen.length === 1 ? "" : "s"} over the limit</div>
                    </div>
                  </div>

                  {/* Filters */}
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
                    {(["all", "40A(3)", "269ST", "269SS/269T"] as const).map(r => {
                      const n = r === "all" ? d.cash.length : d.cash.filter(f => f.rule === r).length;
                      if (r !== "all" && !n) return null;
                      return <button key={r} onClick={() => setRule(r)} style={{ ...btn(rule === r, true) }}>{r === "all" ? "All" : secOf(r)} · {n}</button>;
                    })}
                    <label style={{ marginLeft: "auto", fontSize: 13, color: HT.muted, display: "flex", gap: 6, alignItems: "center", fontFamily: "inherit" }}>
                      <input type="checkbox" checked={showReviewed} onChange={e => setShowReviewed(e.target.checked)} /> Show reviewed
                    </label>
                  </div>

                  {/* Parties */}
                  {parties.map(g => {
                    const key = `${g.rule}|${g.party}`, isOpen = open === key;
                    const allReviewed = g.items.every(f => reviewed.has(cashKey(f)));
                    return (
                      <div key={key} style={{ border: `1px solid ${HT.line}`, borderRadius: 14, marginTop: 10, background: "#FFFFFF", opacity: allReviewed ? 0.55 : 1, overflow: "hidden" }}>
                        <button onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto auto", gap: 12, alignItems: "center", width: "100%", padding: "14px 16px", border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left", color: HT.ink }}>
                          <span style={pill(RULE[g.rule].tone)}>{secOf(g.rule)}</span>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontWeight: 700, fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.party}</span>
                            <span style={{ display: "block", fontSize: 12.5, color: HT.muted }}>{g.items.length} day{g.items.length === 1 ? "" : "s"} · {g.items.map(f => dshort(f.date)).slice(0, 4).join(", ")}{g.items.length > 4 ? "…" : ""} · {RULE[g.rule].what}</span>
                          </span>
                          <span style={{ fontSize: 18, fontVariantNumeric: "tabular-nums" }}>{inr(g.total)}</span>
                          <span aria-hidden style={{ color: HT.muted, transform: isOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }}>▾</span>
                        </button>
                        {isOpen && (
                          <div style={{ padding: "0 12px 12px" }}>
                            {g.items.map(f => (
                              <div key={cashKey(f)} className="ck-ent" style={{ opacity: reviewed.has(cashKey(f)) ? 0.5 : 1 }}>
                                <span>{dt(f.date)}</span>
                                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{f.entries.map((e, i) => <Link key={e} href={`/finance/entry/${f.journalIds[i]}`} style={{ fontSize: 12.5, fontWeight: 700, color: HT.green, background: "#EEF3F0", borderRadius: 8, padding: "2px 8px", textDecoration: "none" }}>{e} ↗</Link>)}</span>
                                <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{inr(f.amount)}</span>
                                <button className="ck-hide" style={btn(false, true)} onClick={() => markReviewed(cashKey(f), !reviewed.has(cashKey(f)))}>{reviewed.has(cashKey(f)) ? "Undo" : "Mark reviewed"}</button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* What to do */}
                  <div style={{ marginTop: 18, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 10 }}>
                    <div style={{ background: "#EEF7F2", border: "1px solid #CFE7DB", borderRadius: 14, padding: "14px 16px", fontSize: 13.5, lineHeight: 1.6 }}>
                      <b style={{ color: "#0B5E42" }}>From today</b><br />Pay suppliers, rent and staff above ₹10,000 by bank, UPI or cheque. Ask customers paying ₹2 lakh or more to pay into the bank. Never take or repay loans in cash.
                    </div>
                    <div style={{ background: "#F6F1E6", border: `1px solid ${HT.line}`, borderRadius: 14, padding: "14px 16px", fontSize: 13.5, lineHeight: 1.6 }}>
                      <b>Already paid?</b><br />Check each entry — if it was actually by bank, correct the entry. Payments that really were cash are added back in the <Link href="/finance/reports">🧾 ITR pack</Link> for your CA. Exceptions (e.g. payments to farmers, banking-free villages) — mark reviewed.
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* ── Personal spends ── */}
          {d && tab === "personal" && (
            <section style={card}>
              <Head kicker="Books hygiene" title="Possible personal spends" sub="Expenses whose ledger or description looks personal — school fees, groceries, family, insurance, hospital. If it was personal, move it to Drawings so profit and tax are right. Genuine business ones (e.g. staff medical) can stay." />
              {!d.personal.length ? <Empty>Nothing in the books looks personal.</Empty> : d.personal.map(p => {
                const k = `p-${p.journalId}-${p.accountId}`, rv = `pers|${p.journalId}|${p.accountId}`;
                const gone = done.has(k) || reviewed.has(rv);
                return (
                  <div key={k} className="ck-row" style={{ opacity: gone ? 0.5 : 1 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}><b style={{ fontSize: 15.5 }}>{p.ledger}</b><span style={{ fontSize: 12.5, color: HT.muted }}>{dt(p.date)} · <Link href={`/finance/entry/${p.journalId}`} style={{ color: HT.green }}>{p.entry} ↗</Link></span></div>
                      <div style={{ fontSize: 13, color: HT.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.narration} — <i>{p.why}</i></div>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <b style={{ fontVariantNumeric: "tabular-nums", minWidth: 90, textAlign: "right" }}>{inr(p.amount)}</b>
                      <button style={btn(false, true)} disabled={!!busy || gone} onClick={() => markReviewed(rv, true)}>Business</button>
                      <button style={btn(true, true)} disabled={!!busy || gone} onClick={() => post(k, { business_id: bizId, mode: "post", date: p.date, type: "journal", source: "checks", narration: `Personal expense moved to Drawings — ${p.entry} (${p.ledger})`, lines: [{ account_name: "Drawings", dr: p.amount, cr: 0 }, { account_id: p.accountId, dr: 0, cr: p.amount }], account_heads: { Drawings: "capital" } }, "Moved to Drawings")}>{done.has(k) ? "Moved ✓" : busy === k ? "Moving…" : "Move to Drawings"}</button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* ── Price rises ── */}
          {d && tab === "prices" && (
            <section style={card}>
              <Head kicker="Purchases" title="Supplier price rises" sub="The same item bought at a higher rate than last time (5% or more). Read from purchase bills with item lines — bills uploaded or read by FreBook, and purchase invoices." />
              {!d.prices.length ? <Empty>No price rises found. (Only bills with item lines can be compared.)</Empty> : d.prices.map((p, i) => (
                <div key={i} className="ck-row">
                  <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 0 }}>
                    <span style={{ ...pill("warn"), fontSize: 13 }}>+{p.pct}%</span>
                    <div style={{ minWidth: 0 }}>
                      <b style={{ fontSize: 15.5 }}>{p.item}</b>
                      <div style={{ fontSize: 13, color: HT.muted }}>{p.supplier} · {dt(p.date)} — was ₹{p.prevRate.toLocaleString("en-IN")} on {dt(p.prevDate)}{p.prevSupplier !== p.supplier ? ` from ${p.prevSupplier}` : ""}</div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}><div style={{ fontSize: 18, fontVariantNumeric: "tabular-nums" }}>₹{p.rate.toLocaleString("en-IN")}</div><div style={{ fontSize: 12, color: HT.muted }}>per unit</div></div>
                </div>
              ))}
            </section>
          )}

          {/* ── Year-end ── */}
          {d && tab === "yearend" && (
            <section style={card}>
              <Head kicker={`Closing ${d.period.label}`} title="Year-end close" sub={`Book these before your CA finalises the accounts. Entries are dated ${dt(d.period.to)}.`} />
              {[
                { n: 1, title: "Depreciation", note: "Income-tax WDV rates; half rate for assets bought in the last 180 days.", body: !d.depreciation.length ? <Empty>Nothing to depreciate, or already booked this year.</Empty> : d.depreciation.map(p => { const k = `d-${p.accountId}`; return (
                  <div key={k} className="ck-row" style={{ opacity: done.has(k) ? 0.5 : 1 }}>
                    <div><b style={{ fontSize: 15.5 }}>{p.asset}</b> <span style={pill("info")}>{p.rateLabel}</span><div style={{ fontSize: 13, color: HT.muted }}>Opening {inr(p.opening)}{p.added ? ` · added ${inr(p.added)}` : ""}{p.addedLate ? ` · added late ${inr(p.addedLate)} (half rate)` : ""}</div></div>
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}><b style={{ fontVariantNumeric: "tabular-nums" }}>{inr(p.amount)}</b>
                      <button style={btn(true, true)} disabled={!!busy || done.has(k)} onClick={() => post(k, { business_id: bizId, mode: "post", date: d.period.to, type: "journal", source: "year_end", narration: `Depreciation for ${d.period.label} on ${p.asset} @ ${Math.round(p.rate * 100)}% (WDV)`, lines: [{ account_name: "Depreciation", dr: p.amount, cr: 0 }, { account_id: p.accountId, dr: 0, cr: p.amount }], account_heads: { Depreciation: "indirect_expense" } }, `Depreciation booked on ${p.asset}`)}>{done.has(k) ? "Booked ✓" : busy === k ? "Booking…" : "Book"}</button></div>
                  </div>); }) },
                { n: 2, title: "Expenses missing for some months", note: "Regular expenses (rent, salary, electricity…) not booked in some months — book them as outstanding if they're due.", body: !d.gaps.length ? <Empty>Regular expenses are booked every month.</Empty> : d.gaps.map(g => { const k = `g-${g.accountId}`, amt = g.average * g.missing.length; return (
                  <div key={k} className="ck-row" style={{ opacity: done.has(k) ? 0.5 : 1 }}>
                    <div><b style={{ fontSize: 15.5 }}>{g.ledger}</b><div style={{ fontSize: 13, color: HT.muted }}>Missing {g.missing.map(m => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short" })).join(", ")} · usually {inr(g.average)} a month</div></div>
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}><b style={{ fontVariantNumeric: "tabular-nums" }}>{inr(amt)}</b>
                      <button style={btn(false, true)} disabled={!!busy || done.has(k)} onClick={() => post(k, { business_id: bizId, mode: "post", date: d.period.to, type: "journal", source: "year_end", narration: `${g.ledger} outstanding for ${g.missing.join(", ")}`, lines: [{ account_id: g.accountId, dr: amt, cr: 0 }, { account_name: "Outstanding Expenses", dr: 0, cr: amt }], account_heads: { "Outstanding Expenses": "current_liability" } }, `${g.ledger} booked as outstanding`)}>{done.has(k) ? "Booked ✓" : busy === k ? "Booking…" : "Book as outstanding"}</button></div>
                  </div>); }) },
              ].map(s => (
                <div key={s.n} style={{ marginTop: 14 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "baseline", marginBottom: 4 }}><span style={{ ...eyebrow, fontSize: 12 }}>Step {s.n}</span><b style={{ fontSize: 17 }}>{s.title}</b></div>
                  <div style={{ fontSize: 13, color: HT.muted, marginBottom: 6 }}>{s.note}</div>
                  {s.body}
                </div>
              ))}
              <div style={{ marginTop: 18, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
                {[["Step 3", "Closing stock", <>Count stock and enter its value in <Link href="/finance/inventory">Inventory</Link>.</>],
                  ["Step 4", "Reconcile", <><Link href="/finance/banking/reconcile">Bank</Link>, <Link href="/finance/gst/itc">GST input</Link> and <Link href="/finance/reports?tab=trial_balance">trial balance</Link>.</>],
                  ["Step 5", "Lock & hand over", <>Lock the year in <Link href="/finance/fy">Financial years</Link>, then make the <Link href="/finance/reports">🧾 ITR pack</Link>.</>]].map(([k, t, b]) => (
                  <div key={String(k)} style={{ background: "#F6F1E6", border: `1px solid ${HT.line}`, borderRadius: 14, padding: "12px 14px", fontSize: 13.5, lineHeight: 1.55 }}><span style={{ ...eyebrow, fontSize: 11 }}>{k}</span><br /><b>{t}</b><br />{b}</div>
                ))}
              </div>
            </section>
          )}

          {/* ── Licences ── */}
          {d && tab === "licences" && (
            <section style={card}>
              <Head kicker="Licence wallet" title="Licences & registrations" sub="FSSAI, trade licence, Shops & Establishments, fire NOC, drug licence, insurance, vehicle permit… Each one shows in Coming up on Home and in your WhatsApp reminders before it runs out. The certificate is kept on the Shelf." />
              {!d.licences.length && <div style={{ fontSize: 14, color: HT.muted, marginBottom: 10 }}>No licences added yet.</div>}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 10 }}>
                {d.licences.map(l => { const n = daysTo(l.reply_due), t: Tone = n < 0 ? "bad" : n <= 30 ? "warn" : "ok"; return (
                  <div key={l.id} style={{ border: `1px solid ${HT.line}`, borderTop: `4px solid ${TONE[t].dot}`, borderRadius: 14, padding: "12px 14px", background: "#FFFFFF" }}>
                    <span style={pill(t)}>{n < 0 ? `Expired ${-n} days ago` : n === 0 ? "Expires today" : `${n} days left`}</span>
                    <div style={{ fontWeight: 700, fontSize: 16, marginTop: 8 }}>{l.title}</div>
                    <div style={{ fontSize: 12.5, color: HT.muted }}>{[l.reference, l.authority].filter(Boolean).join(" · ") || "—"}</div>
                    <div style={{ fontSize: 13, marginTop: 6 }}>Renew by <b>{dt(l.reply_due)}</b></div>
                  </div>); })}
              </div>
              <div style={{ marginTop: 16, background: "#F6F1E6", border: `1px solid ${HT.line}`, borderRadius: 14, padding: 14 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>Add a licence</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
                  <input aria-label="Licence name" placeholder="Name, e.g. FSSAI licence" value={lic.title} onChange={e => setLic({ ...lic, title: e.target.value })} style={field} />
                  <input aria-label="Licence number" placeholder="Number (optional)" value={lic.number} onChange={e => setLic({ ...lic, number: e.target.value })} style={field} />
                  <input aria-label="Issued by" placeholder="Issued by (optional)" value={lic.authority} onChange={e => setLic({ ...lic, authority: e.target.value })} style={field} />
                  <input aria-label="Expiry date" type="date" value={lic.expiry} onChange={e => setLic({ ...lic, expiry: e.target.value })} style={field} />
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
                  <input ref={licFile} type="file" accept="image/*,application/pdf" aria-label="Certificate" style={{ fontSize: 13 }} />
                  <button style={btn(true)} disabled={busy === "lic"} onClick={async () => {
                    const f = licFile.current?.files?.[0];
                    const fd = new FormData(); fd.append("business_id", bizId); Object.entries(lic).forEach(([k, v]) => fd.append(k, v)); if (f) fd.append("file", f);
                    setBusy("lic"); setMsg(null);
                    const r = await fetch("/api/finance/checks", { method: "POST", body: fd }); const j = await r.json().catch(() => ({}));
                    setBusy("");
                    if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Couldn't save." }); return; }
                    setMsg({ ok: true, t: `${lic.title} saved — you'll be reminded before ${dt(lic.expiry)}.` }); setLic({ title: "", number: "", authority: "", expiry: "" }); if (licFile.current) licFile.current.value = ""; load(bizId);
                  }}>{busy === "lic" ? "Saving…" : "Add licence"}</button>
                </div>
              </div>
            </section>
          )}

          {/* ── Notice reply ── */}
          {d && tab === "notice" && (
            <section style={card}>
              <Head kicker="AI drafting · 3 credits" title="GST / income-tax notice reply" sub="Upload the notice (ASMT-10, DRC-01, 143(1)…). FreBook reads it, compares each point with your books month by month, and drafts a point-wise reply for you or your CA to check. The notice is filed on the Shelf with its reply date." />
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: "#F6F1E6", border: `1px dashed ${HT.gold}`, borderRadius: 14, padding: 16 }}>
                <span style={{ fontSize: 26 }} aria-hidden>📄</span>
                <input ref={noticeFile} type="file" accept="image/*,application/pdf" aria-label="Notice file" style={{ fontSize: 13, flex: 1, minWidth: 200 }} />
                <button style={btn(true)} disabled={busy === "notice"} onClick={async () => {
                  const f = noticeFile.current?.files?.[0]; if (!f) { setMsg({ ok: false, t: "Choose the notice file first." }); return; }
                  const fd = new FormData(); fd.append("business_id", bizId); fd.append("file", f);
                  setBusy("notice"); setMsg(null); setNotice(null);
                  const r = await fetch("/api/finance/notice-reply", { method: "POST", body: fd }); const j = await r.json().catch(() => ({}));
                  setBusy("");
                  if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Couldn't read the notice." }); return; }
                  setNotice(j); setLetter(j.reply_letter ?? "");
                }}>{busy === "notice" ? "Reading the notice…" : "Read & draft reply"}</button>
              </div>
              {notice && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
                    {[["Notice", `${notice.notice_type ?? "—"}${notice.section ? ` · ${notice.section}` : ""}`], ["Period", notice.period ?? "—"], ["Amount", notice.amount_demanded ? inr(notice.amount_demanded) : "—"], ["Reply by", notice.reply_due ? dt(notice.reply_due) : "—"]].map(([k, v]) => (
                      <div key={k} style={{ background: "#F6F1E6", borderRadius: 12, padding: "10px 12px" }}><div style={{ fontSize: 12, color: HT.muted }}>{k}</div><div style={{ fontWeight: 700 }}>{v}</div></div>
                    ))}
                  </div>
                  {notice.summary && <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6 }}>{notice.summary}</p>}
                  {!!notice.issues?.length && (
                    <div style={{ overflowX: "auto", border: `1px solid ${HT.line}`, borderRadius: 12 }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                        <thead><tr style={{ textAlign: "left", background: "#F6F1E6", fontSize: 12, color: HT.muted }}><th style={{ padding: 8 }}>Point</th><th style={{ padding: 8 }}>Notice says</th><th style={{ padding: 8 }}>Books show</th><th style={{ padding: 8 }}>Explanation</th></tr></thead>
                        <tbody>{notice.issues.map((x, i) => <tr key={i} style={{ borderTop: `1px solid ${HT.line}`, verticalAlign: "top" }}><td style={{ padding: 8, fontWeight: 700 }}>{x.issue}</td><td style={{ padding: 8 }}>{x.notice_says}</td><td style={{ padding: 8 }}>{x.books_show}</td><td style={{ padding: 8 }}>{x.explanation}</td></tr>)}</tbody>
                      </table>
                    </div>
                  )}
                  {!!notice.documents_needed?.length && <div style={{ fontSize: 13.5 }}><b>Attach:</b> {notice.documents_needed.join(" · ")}</div>}
                  <label style={{ fontSize: 13, fontWeight: 700, color: HT.muted }}>Draft reply — edit, then copy or download
                    <textarea value={letter} onChange={e => setLetter(e.target.value)} rows={18} style={{ width: "100%", boxSizing: "border-box", marginTop: 6, borderRadius: 12, border: `1px solid ${HT.line}`, padding: 14, fontFamily: "Georgia, serif", fontSize: 14, lineHeight: 1.6, color: HT.ink, background: "#FFFFFF" }} />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button style={btn()} onClick={() => navigator.clipboard?.writeText(letter).then(() => setMsg({ ok: true, t: "Reply copied." }))}>Copy</button>
                    <button style={btn(true)} onClick={() => {
                      const html = `<html><head><meta charset="utf-8"></head><body style="font-family:Georgia,serif;font-size:12pt;line-height:1.5">${letter.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</body></html>`;
                      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "application/msword" })); a.download = `Reply-${(notice.notice_type ?? "notice").replace(/\W+/g, "-")}.doc`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
                    }}>Download Word</button>
                  </div>
                  <div style={{ fontSize: 12.5, color: HT.muted }}>A draft from your books — have your CA check it before sending.</div>
                </div>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
