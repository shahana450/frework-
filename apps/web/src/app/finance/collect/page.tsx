"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { reminderText, type Debtor, type Tone } from "@/lib/collect";
import { upiRef } from "@/lib/upiRef";
import { formatMoney } from "@/lib/money";
import { readActiveBusiness } from "@/lib/activeBusiness";
import PageHero, { HeroAction, SERIF } from "@/components/finance/PageHero";

type Data = { total: number; buckets: Record<"0-30" | "31-60" | "60+", number>; collectedThisMonth: number; debtors: Debtor[]; business: string; currency: string; locale: string };

const C = { bg: "#F4EFE4", surface: "#FFFDF8", line: "#E6DFD0", strong: "#D9CDB4", ink: "#10241F", muted: "#5E6B66", primary: "#12352D", soft: "#EFE6D3", pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#B4321F", negSoft: "#FBECE8", warn: "#865C1B", warnSoft: "#FFF4DB", wa: "#0B7A55" };
const BUCKET = { "0-30": { label: "0–30 days", color: "#8FB5A6" }, "31-60": { label: "31–60 days", color: "#C9A24A" }, "60+": { label: "60+ days", color: C.neg } } as const;

export default function CollectPage() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("polite");
  const [upi, setUpi] = useState("");
  const [bizId, setBizId] = useState("");
  const [phoneEdit, setPhoneEdit] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<{ linked: boolean; phone?: string | null; freq: string; days: number; setup_needed?: string } | null>(null);
  const [alertMsg, setAlertMsg] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const biz = (readActiveBusiness(user.id) ?? "").replace(/﻿/g, "").trim();
      if (!biz) { router.push("/finance/setup"); return; }
      setBizId(biz);
      try { setUpi(localStorage.getItem(`fw_upi_${biz}`) ?? ""); } catch { /* storage blocked */ }
      fetch(`/api/finance/collect-alerts?business_id=${biz}`).then(r => r.json()).then(setAlert).catch(() => null);
      const res = await fetch(`/api/finance/collect?business_id=${biz}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error ?? "Couldn't load receivables."); return; }
      setData(d); setSel(d.debtors[0]?.name ?? null);
    });
  }, [router]);

  const fmt = useMemo(() => (n: number) => formatMoney(n, { currency: data?.currency ?? "INR", locale: data?.locale ?? "en-IN" }, { decimals: false }), [data]);
  const d = data?.debtors.find(x => x.name === sel) ?? null;
  const msg = d && data ? reminderText(d, data.business || "Your supplier", tone, fmt, upi.trim() || null, bizId ? upiRef(bizId, d.name) : null) : "";
  const phoneOf = (x: Debtor) => (phoneEdit[x.name] ?? x.phone ?? "").replace(/\D/g, "");
  const waLink = (x: Debtor, text: string) => { const p = phoneOf(x); const num = p.length === 10 ? `91${p}` : p; return `https://wa.me/${num}?text=${encodeURIComponent(text)}`; };
  const overdue = data?.debtors.filter(x => x.oldestDays > 30) ?? [];

  const saveUpi = (v: string) => { setUpi(v); try { localStorage.setItem(`fw_upi_${bizId}`, v); } catch { /* ignore */ } };
  const saveAlert = async (freq: string, days: number) => {
    setAlert(a => a && { ...a, freq, days }); setAlertMsg("");
    const r = await fetch("/api/finance/collect-alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, freq, days }) });
    const j = await r.json().catch(() => ({}));
    setAlertMsg(r.ok ? (freq === "off" ? "Alerts off." : `Saved — you'll get a WhatsApp at 9 AM ${freq === "daily" ? "each day" : "every Monday"} when someone is overdue.`) : j.error ?? "Couldn't save.");
  };
  const card: React.CSSProperties = { background: C.surface, border: `1px solid ${C.line}`, borderRadius: 18 };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: SERIF }}>
      <style>{`.cl-split{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:20px;align-items:start}.cl-row:hover{background:#F8F3E8}@media(max-width:960px){.cl-split{grid-template-columns:minmax(0,1fr)}}`}</style>
      {(() => {
        const adv = (data as { advances?: number } | null)?.advances ?? 0;
        const owed = (data as { owed?: number } | null)?.owed ?? data?.total ?? 0;
        return (
          <PageHero eyebrow="Collect payments"
            title={!data ? "Loading…" : owed > 0 ? <>{fmt(owed)} to collect</> : "Nothing to chase — you’re all settled"}
            tiles={[
              { label: "Customers owe you", value: data ? fmt(owed) : "—", sub: overdue.length ? `${overdue.length} over 30 days` : undefined, tone: overdue.length ? "bad" : "plain" },
              { label: "Collected this month", value: data ? fmt(data.collectedThisMonth) : "—", tone: "good" },
              { label: "Advances held", value: data ? fmt(adv) : "—", sub: adv ? "Set off against future invoices" : undefined, tone: adv ? "warn" : "plain" },
            ]}
            side={!alert ? null : alert.linked && alert.freq !== "off"
              ? <><div style={{ fontSize: 17 }}><span style={{ color: "#8FD9B6" }}>●</span> Auto reminders on</div><div style={{ fontSize: 13.5, color: "#D3DCD8", marginTop: 6 }}>{alert.freq === "daily" ? "Every day" : "Mondays"} at 9 AM to {alert.phone} · overdue after {alert.days} days</div></>
              : <><div style={{ fontSize: 17 }}><span style={{ color: "#E9C987" }}>●</span> Auto reminders are off</div><div style={{ fontSize: 13.5, color: "#D3DCD8", margin: "6px 0 14px" }}>{alert.linked ? "Turn them on below to get overdue alerts." : "Link WhatsApp to get overdue alerts."}</div>{!alert.linked && <HeroAction href="/finance/whatsapp" primary>Link WhatsApp →</HeroAction>}</>} />
        );
      })()}

      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "28px 28px 64px", display: "flex", flexDirection: "column", gap: 24 }}>
        {err && <div style={{ ...card, padding: 16, color: C.neg }}>{err}</div>}

        {data && (
          <section aria-label="Ageing" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
            {(Object.keys(BUCKET) as (keyof typeof BUCKET)[]).map(k => (
              <div key={k} style={{ ...card, padding: "14px 18px", borderTop: `3px solid ${BUCKET[k].color}` }}>
                <div style={{ fontSize: 14, color: C.muted }}>{BUCKET[k].label}</div>
                <div style={{ fontSize: 22, fontVariantNumeric: "tabular-nums" }}>{fmt(data.buckets[k])}</div>
              </div>
            ))}
          </section>
        )}

        <div className="cl-split">
          <section style={{ ...card, overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.line}`, display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 400, fontStyle: "italic" }}>Who to follow up</h2>
              <span style={{ fontSize: 12, color: C.muted }}>Oldest debt first</span>
            </div>
            {!data ? <div style={{ padding: 20, color: C.muted }}>Loading…</div>
              : data.debtors.length === 0 ? <div style={{ padding: 20, color: C.pos, fontWeight: 600 }}>✓ Nobody owes you anything right now.</div>
              : data.debtors.map(x => (
                <button key={x.name} className="cl-row" onClick={() => setSel(x.name)} style={{ width: "100%", textAlign: "left", display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", gap: 14, alignItems: "center", padding: "14px 20px", border: "none", borderTop: `1px solid ${C.line}`, background: sel === x.name ? C.soft : "transparent", cursor: "pointer", color: C.ink, minHeight: 56 }}>
                  <span><span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>{x.name}</span><span style={{ fontSize: 12.5, color: C.muted }}>{x.open.length} invoice{x.open.length > 1 ? "s" : ""}{x.lastPayment ? ` · last paid ${new Date(x.lastPayment + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : " · no payments yet"}</span></span>
                  <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 9px", borderRadius: 6, background: x.bucket === "60+" ? C.negSoft : x.bucket === "31-60" ? C.warnSoft : C.soft, color: x.bucket === "60+" ? C.neg : x.bucket === "31-60" ? C.warn : C.primary }}>{x.oldestDays} days</span>
                  <span style={{ fontSize: 15, fontWeight: 600, minWidth: 96, textAlign: "right" }}>{fmt(x.balance)}</span>
                </button>
              ))}
          </section>

          <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {alert && (
              <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", color: C.muted }}>AUTO REMINDERS · TO YOU ON WHATSAPP</h2>
                {alert.setup_needed ? <div style={{ fontSize: 13, color: C.warn }}>{alert.setup_needed}</div>
                  : !alert.linked ? <div style={{ fontSize: 13, color: C.muted }}>Link your WhatsApp in <Link href="/finance/settings" style={{ color: C.primary, fontWeight: 700 }}>Settings → WhatsApp</Link> to get overdue alerts.</div>
                  : <>
                    <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>FreBook WhatsApps you ({alert.phone}) with who&apos;s overdue and a ready-to-send reminder for each — at the hour set on the <a href="/finance/reminders">Reminders</a> page.</div>
                    <div role="radiogroup" aria-label="How often" style={{ display: "flex", gap: 6 }}>
                      {(["off", "daily", "every3", "weekly", "fortnightly"] as const).map(f => (
                        <button key={f} role="radio" aria-checked={alert.freq === f} onClick={() => saveAlert(f, alert.days)} style={{ flex: 1, height: 38, borderRadius: 10, border: `1px solid ${alert.freq === f ? C.primary : C.line}`, background: alert.freq === f ? C.soft : "transparent", color: alert.freq === f ? C.primary : C.muted, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>{({ off: "Off", daily: "Daily", every3: "3 days", weekly: "Weekly", fortnightly: "15 days" } as Record<string, string>)[f]}</button>
                      ))}
                    </div>
                    {alert.freq !== "off" && (
                      <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 13, color: C.muted }}>
                        Overdue after
                        <select value={alert.days} onChange={e => saveAlert(alert.freq, Number(e.target.value))} style={{ height: 36, borderRadius: 9, border: `1px solid ${C.line}`, padding: "0 8px", fontSize: 14, color: C.ink, background: C.surface }}>
                          {[7, 15, 30, 45, 60].map(n => <option key={n} value={n}>{n} days</option>)}
                        </select>
                      </label>
                    )}
                    {alertMsg && <div style={{ fontSize: 12.5, color: /saved|off/i.test(alertMsg) ? C.pos : C.neg, fontWeight: 600 }}>{alertMsg}</div>}
                  </>}
              </section>
            )}
            {d ? (
              <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
                <h2 style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", color: C.muted }}>REMINDER PREVIEW · WHATSAPP</h2>
                <div style={{ background: "#E7F3EC", borderRadius: "14px 14px 14px 4px", padding: "12px 14px", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{msg}</div>
                <div role="radiogroup" aria-label="Tone" style={{ display: "flex", gap: 6 }}>
                  {(["polite", "firm", "malayalam"] as Tone[]).map(t => (
                    <button key={t} role="radio" aria-checked={tone === t} onClick={() => setTone(t)} style={{ flex: 1, height: 38, borderRadius: 10, border: `1px solid ${tone === t ? C.primary : C.line}`, background: tone === t ? C.soft : "transparent", color: tone === t ? C.primary : C.muted, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>{t === "malayalam" ? "Malayalam" : t[0].toUpperCase() + t.slice(1)}</button>
                  ))}
                </div>
                <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: C.muted }}>
                  Customer&apos;s WhatsApp number
                  <input value={phoneEdit[d.name] ?? d.phone ?? ""} onChange={e => setPhoneEdit(p => ({ ...p, [d.name]: e.target.value }))} placeholder="10-digit mobile" inputMode="tel" style={{ height: 42, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 12px", fontSize: 14, color: C.ink }} />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: C.muted }}>
                  Your UPI ID (adds a pay link)
                  <input value={upi} onChange={e => saveUpi(e.target.value)} placeholder="yourbusiness@bank" style={{ height: 42, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 12px", fontSize: 14, color: C.ink }} />
                  {upi.trim() && bizId && <span style={{ fontWeight: 400, lineHeight: 1.45 }}>The link carries reference <b style={{ fontFamily: "monospace" }}>{upiRef(bizId, d.name)}</b> for {d.name}. When the payment shows in your bank statement or feed, FreBook books it to {d.name} automatically.</span>}
                </label>
                {phoneOf(d).length >= 10
                  ? <a href={waLink(d, msg)} target="_blank" rel="noopener noreferrer" style={{ height: 46, borderRadius: 12, background: C.wa, color: "#FFFFFF", fontWeight: 800, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Open in WhatsApp</a>
                  : <div style={{ fontSize: 13, color: C.warn, background: C.warnSoft, borderRadius: 10, padding: "10px 12px" }}>Add the customer&apos;s number above (or in Customers &amp; Suppliers) to send this on WhatsApp.</div>}
                <div style={{ fontSize: 12, color: C.muted }}>WhatsApp opens with the message ready — you press send. FreBook never messages customers by itself.</div>
              </section>
            ) : null}
            {d && (
              <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", color: C.muted }}>OPEN INVOICES · {d.name.toUpperCase()}</h2>
                {d.open.map(i => (
                  <div key={i.ref + i.date} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, gap: 10 }}>
                    <span><b style={{ fontWeight: 500 }}>{i.ref}</b> <span style={{ color: C.muted }}>· {new Date(i.date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · {i.days}d</span></span>
                    <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(i.amount)}</span>
                  </div>
                ))}
                <Link href={`/finance/chat-book?prefill=${encodeURIComponent(`Received ₹ from ${d.name} against ${d.open[0]?.ref ?? ""}`)}`} style={{ marginTop: 6, height: 42, borderRadius: 11, border: `1px solid ${C.strong}`, color: C.ink, fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>Record a payment from {d.name}</Link>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
