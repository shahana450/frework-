"use client";
// Checks: the things small businesses get caught by — cash rules, personal spending in the books, suppliers raising
// prices, year-end closing entries, licences expiring — and a GST / income-tax notice reply drafter.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { saveEntry } from "@/lib/postEntry";
import PageHero, { HT, SERIF } from "@/components/finance/PageHero";
import type { CashFinding, PersonalFinding, PriceFinding, DepProposal, GapFinding } from "@/lib/checks";

type Licence = { id: string; title: string; reference: string | null; authority: string | null; reply_due: string; status: string };
type Data = { period: { from: string; to: string; label: string; fy_id: string | null }; cash: CashFinding[]; personal: PersonalFinding[]; prices: PriceFinding[]; depreciation: DepProposal[]; gaps: GapFinding[]; licences: Licence[] };
type Notice = { notice_type?: string; section?: string; reference?: string; period?: string; reply_due?: string | null; amount_demanded?: number | null; summary?: string; issues?: { issue: string; notice_says: string; books_show: string; explanation: string }[]; documents_needed?: string[]; reply_letter?: string };
type Tab = "cash" | "personal" | "prices" | "yearend" | "licences" | "notice";

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const dt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const daysTo = (d: string) => Math.round((Date.parse(d + "T00:00:00") - Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00")) / 86400000);
const card: React.CSSProperties = { background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 18, padding: 18 };
const btn = (primary?: boolean): React.CSSProperties => ({ height: 38, padding: "0 16px", borderRadius: 999, border: primary ? "none" : `1px solid ${HT.line}`, background: primary ? HT.green : "#FFFFFF", color: primary ? "#FFFFFF" : HT.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" });
const field: React.CSSProperties = { height: 40, borderRadius: 10, border: `1px solid ${HT.line}`, padding: "0 10px", fontSize: 14, fontFamily: "inherit", background: "#FFFFFF", color: HT.ink, boxSizing: "border-box" };
const row: React.CSSProperties = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", borderTop: `1px solid ${HT.line}`, padding: "10px 0" };

export default function ChecksPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState("");
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("cash");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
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
      const h = (typeof window !== "undefined" ? window.location.hash.slice(1) : "") as Tab;
      if (["cash", "personal", "prices", "yearend", "licences", "notice"].includes(h)) setTab(h);
    });
  }, [router, load]);

  const post = async (key: string, entry: Parameters<typeof saveEntry>[0], ok: string) => {
    setBusy(key); setMsg(null);
    try { const r = await saveEntry(entry); setDone(s => new Set(s).add(key)); setMsg({ ok: true, t: `${ok} (${r.entry_no}).` }); }
    catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : "Couldn't post." }); }
    finally { setBusy(""); }
  };

  const tabs: [Tab, string, number][] = d ? [
    ["cash", "Cash rules", d.cash.length], ["personal", "Personal spends", d.personal.filter(p => !done.has(`p-${p.journalId}-${p.accountId}`)).length],
    ["prices", "Price rises", d.prices.length], ["yearend", "Year-end close", d.depreciation.length + d.gaps.length],
    ["licences", "Licences", d.licences.filter(l => daysTo(l.reply_due) <= 30).length], ["notice", "Notice reply", 0],
  ] : [];
  const riskCash = d?.cash.reduce((s, f) => s + f.amount, 0) ?? 0;

  return (
    <div style={{ minHeight: "100vh", background: HT.cream, fontFamily: SERIF, color: HT.ink }}>
      <PageHero eyebrow={`Checks · ${d?.period.label ?? ""}`} title="What could cost you" accent="caught early"
        sub="Cash rules that disallow expenses or bring penalties, personal spending in the books, suppliers raising prices, year-end entries, licences expiring — and a draft reply when a GST or tax notice arrives."
        tiles={d ? [
          { label: "Cash rule breaks", value: d.cash.length, sub: d.cash.length ? `${inr(riskCash)} at risk` : "None found", tone: d.cash.length ? "bad" : "good" },
          { label: "Possible personal spends", value: d.personal.length },
          { label: "Licences due in 30 days", value: d.licences.filter(l => daysTo(l.reply_due) <= 30).length },
        ] : undefined} />
      <main style={{ maxWidth: 1100, margin: "0 auto", padding: "20px clamp(14px,3vw,28px) 60px", display: "flex", flexDirection: "column", gap: 14 }}>
        {err && <div role="alert" style={{ ...card, background: "#FBE3DE", color: "#8A2A1A" }}>{err}</div>}
        {!d && !err && <div style={{ ...card, color: HT.muted }}>Running the checks…</div>}
        {msg && <div role="status" style={{ ...card, padding: "10px 16px", background: msg.ok ? "#E3F3EC" : "#FBE3DE", color: msg.ok ? "#0B5E42" : "#8A2A1A" }}>{msg.t}</div>}
        {d && (
          <div role="tablist" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {tabs.map(([k, l, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); history.replaceState(null, "", `#${k}`); }} style={{ ...btn(tab === k), height: 36 }}>{l}{n ? ` · ${n}` : ""}</button>
            ))}
          </div>
        )}

        {d && tab === "cash" && (
          <section style={card}>
            <h2 style={{ margin: "0 0 4px", fontWeight: 400, fontSize: 22 }}>Cash rules</h2>
            <p style={{ margin: "0 0 8px", fontSize: 13.5, color: HT.muted, lineHeight: 1.55 }}>Cash payments over ₹10,000 a day to one party are not allowed as an expense (s.40A(3)). Taking ₹2 lakh or more in cash from one person in a day (s.269ST), or a cash loan / deposit of ₹20,000 or more (s.269SS / 269T), brings a penalty equal to the amount. FreBook also warns at the moment you make such an entry.</p>
            {!d.cash.length && <div style={{ color: "#0B7A55", fontWeight: 700 }}>✓ No cash rule breaks in {d.period.label}.</div>}
            {d.cash.map((f, i) => (
              <div key={i} style={row}>
                <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: "#FBE3DE", color: "#8A2A1A" }}>s.{f.rule}</span>
                <span style={{ flex: 1, minWidth: 220 }}><b>{f.party}</b> · {dt(f.date)} · {f.entries.join(", ")}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>{f.effect}</span></span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{inr(f.amount)}</b>
              </div>
            ))}
          </section>
        )}

        {d && tab === "personal" && (
          <section style={card}>
            <h2 style={{ margin: "0 0 4px", fontWeight: 400, fontSize: 22 }}>Possible personal spends</h2>
            <p style={{ margin: "0 0 8px", fontSize: 13.5, color: HT.muted }}>Expenses whose ledger or description looks personal (school fees, groceries, family, insurance, hospital…). If it was personal, move it to Drawings — your profit and tax become correct. Business ones (e.g. staff medical) can stay.</p>
            {!d.personal.length && <div style={{ color: "#0B7A55", fontWeight: 700 }}>✓ Nothing looks personal.</div>}
            {d.personal.map(p => { const k = `p-${p.journalId}-${p.accountId}`; return (
              <div key={k} style={{ ...row, opacity: done.has(k) ? 0.5 : 1 }}>
                <span style={{ flex: 1, minWidth: 240 }}><b>{p.ledger}</b> · {dt(p.date)} · {p.entry}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>{p.narration} — {p.why}</span></span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{inr(p.amount)}</b>
                <button style={btn()} disabled={!!busy || done.has(k)} onClick={() => post(k, { business_id: bizId, mode: "post", date: p.date, type: "journal", source: "checks", narration: `Personal expense moved to Drawings — ${p.entry} (${p.ledger})`, lines: [{ account_name: "Drawings", dr: p.amount, cr: 0 }, { account_id: p.accountId, dr: 0, cr: p.amount }], account_heads: { Drawings: "capital" } }, "Moved to Drawings")}>{done.has(k) ? "Moved ✓" : busy === k ? "Moving…" : "Move to Drawings"}</button>
              </div>
            ); })}
          </section>
        )}

        {d && tab === "prices" && (
          <section style={card}>
            <h2 style={{ margin: "0 0 4px", fontWeight: 400, fontSize: 22 }}>Supplier price rises</h2>
            <p style={{ margin: "0 0 8px", fontSize: 13.5, color: HT.muted }}>The same item bought at a higher rate than last time (5% or more). Read from purchase bills with item lines — bills uploaded or read by FreBook, and purchase invoices.</p>
            {!d.prices.length && <div style={{ color: HT.muted }}>No price rises found. (Only bills with item lines can be compared.)</div>}
            {d.prices.map((p, i) => (
              <div key={i} style={row}>
                <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: "#FBF1DA", color: "#7A5300" }}>+{p.pct}%</span>
                <span style={{ flex: 1, minWidth: 240 }}><b>{p.item}</b> · {p.supplier} · {dt(p.date)}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>was ₹{p.prevRate.toLocaleString("en-IN")} on {dt(p.prevDate)}{p.prevSupplier !== p.supplier ? ` (${p.prevSupplier})` : ""}</span></span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>₹{p.rate.toLocaleString("en-IN")}</b>
              </div>
            ))}
          </section>
        )}

        {d && tab === "yearend" && (
          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontWeight: 400, fontSize: 22 }}>Year-end close · {d.period.label}</h2>
            <div>
              <b>1. Depreciation</b> <span style={{ fontSize: 13, color: HT.muted }}>— Income-tax WDV rates; half rate for assets bought in the last 180 days of the year. Dated {dt(d.period.to)}.</span>
              {!d.depreciation.length && <div style={{ color: "#0B7A55", fontSize: 14, marginTop: 4 }}>✓ Nothing to depreciate, or already booked this year.</div>}
              {d.depreciation.map(p => { const k = `d-${p.accountId}`; return (
                <div key={k} style={{ ...row, opacity: done.has(k) ? 0.5 : 1 }}>
                  <span style={{ flex: 1, minWidth: 240 }}><b>{p.asset}</b> · {p.rateLabel}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>Opening {inr(p.opening)}{p.added ? ` · added ${inr(p.added)}` : ""}{p.addedLate ? ` · added late ${inr(p.addedLate)} (half rate)` : ""}</span></span>
                  <b>{inr(p.amount)}</b>
                  <button style={btn(true)} disabled={!!busy || done.has(k)} onClick={() => post(k, { business_id: bizId, mode: "post", date: d.period.to, type: "journal", source: "year_end", narration: `Depreciation for ${d.period.label} on ${p.asset} @ ${Math.round(p.rate * 100)}% (WDV)`, lines: [{ account_name: "Depreciation", dr: p.amount, cr: 0 }, { account_id: p.accountId, dr: 0, cr: p.amount }], account_heads: { Depreciation: "indirect_expense" } }, `Depreciation booked on ${p.asset}`)}>{done.has(k) ? "Booked ✓" : busy === k ? "Booking…" : "Book"}</button>
                </div>
              ); })}
            </div>
            <div>
              <b>2. Expenses missing for some months</b> <span style={{ fontSize: 13, color: HT.muted }}>— regular expenses (rent, salary, electricity…) not booked in some months: if they're due, book them as outstanding.</span>
              {!d.gaps.length && <div style={{ color: "#0B7A55", fontSize: 14, marginTop: 4 }}>✓ Regular expenses are booked every month.</div>}
              {d.gaps.map(g => { const k = `g-${g.accountId}`; const amt = g.average * g.missing.length; return (
                <div key={k} style={{ ...row, opacity: done.has(k) ? 0.5 : 1 }}>
                  <span style={{ flex: 1, minWidth: 240 }}><b>{g.ledger}</b> · missing {g.missing.map(m => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short" })).join(", ")}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>Usually about {inr(g.average)} a month</span></span>
                  <b>{inr(amt)}</b>
                  <button style={btn()} disabled={!!busy || done.has(k)} onClick={() => post(k, { business_id: bizId, mode: "post", date: d.period.to, type: "journal", source: "year_end", narration: `${g.ledger} outstanding for ${g.missing.join(", ")}`, lines: [{ account_id: g.accountId, dr: amt, cr: 0 }, { account_name: "Outstanding Expenses", dr: 0, cr: amt }], account_heads: { "Outstanding Expenses": "current_liability" } }, `${g.ledger} booked as outstanding`)}>{done.has(k) ? "Booked ✓" : busy === k ? "Booking…" : "Book as outstanding"}</button>
                </div>
              ); })}
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.7 }}>
              <b>3. Closing stock</b> — count your stock and enter its value in <Link href="/finance/inventory">Inventory</Link> (or as a journal) before closing.<br />
              <b>4. Check</b> — <Link href="/finance/banking/reconcile">bank reconciliation</Link>, <Link href="/finance/gst/itc">GST input match</Link> and <Link href="/finance/reports?tab=trial_balance">trial balance</Link>.<br />
              <b>5. Lock the year</b> — once your CA agrees, lock it in <Link href="/finance/fy">Financial years</Link> so nothing changes by mistake. Then make the <Link href="/finance/reports">🧾 ITR pack</Link>.
            </div>
          </section>
        )}

        {d && tab === "licences" && (
          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontWeight: 400, fontSize: 22 }}>Licences & registrations</h2>
            <p style={{ margin: 0, fontSize: 13.5, color: HT.muted }}>FSSAI, trade licence, Shops & Establishments, fire NOC, drug licence, insurance, vehicle permit… Add each with its expiry date: it shows in Coming up on Home and in your WhatsApp reminders before it runs out. The certificate is kept on the Shelf.</p>
            {d.licences.map(l => { const n = daysTo(l.reply_due); return (
              <div key={l.id} style={row}>
                <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: n < 0 ? "#FBE3DE" : n <= 30 ? "#FBF1DA" : "#E3F3EC", color: n < 0 ? "#8A2A1A" : n <= 30 ? "#7A5300" : "#0B5E42" }}>{n < 0 ? `Expired ${-n} d ago` : n === 0 ? "Expires today" : `${n} days left`}</span>
                <span style={{ flex: 1, minWidth: 220 }}><b>{l.title}</b>{l.reference ? ` · ${l.reference}` : ""}{l.authority ? ` · ${l.authority}` : ""}<br /><span style={{ fontSize: 12.5, color: HT.muted }}>Renew by {dt(l.reply_due)}</span></span>
              </div>
            ); })}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", borderTop: `1px solid ${HT.line}`, paddingTop: 12 }}>
              <input aria-label="Licence name" placeholder="Name, e.g. FSSAI licence" value={lic.title} onChange={e => setLic({ ...lic, title: e.target.value })} style={{ ...field, flex: "1 1 200px" }} />
              <input aria-label="Licence number" placeholder="Number (optional)" value={lic.number} onChange={e => setLic({ ...lic, number: e.target.value })} style={{ ...field, flex: "1 1 140px" }} />
              <input aria-label="Issued by" placeholder="Issued by (optional)" value={lic.authority} onChange={e => setLic({ ...lic, authority: e.target.value })} style={{ ...field, flex: "1 1 140px" }} />
              <label style={{ fontSize: 12.5, color: HT.muted, display: "flex", alignItems: "center", gap: 6 }}>Expires <input type="date" value={lic.expiry} onChange={e => setLic({ ...lic, expiry: e.target.value })} style={field} /></label>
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
          </section>
        )}

        {d && tab === "notice" && (
          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontWeight: 400, fontSize: 22 }}>GST / income-tax notice reply</h2>
            <p style={{ margin: 0, fontSize: 13.5, color: HT.muted }}>Upload the notice (ASMT-10, DRC-01, 143(1)…). FreBook reads it, compares each point with your books month by month, and drafts a point-wise reply for you or your CA to check. Uses 3 AI credits. The notice is kept on the Shelf with its reply date.</p>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input ref={noticeFile} type="file" accept="image/*,application/pdf" aria-label="Notice file" style={{ fontSize: 13 }} />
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
              <>
                <div style={{ background: "#F6F1E6", borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 1.6 }}>
                  <b>{notice.notice_type}</b>{notice.section ? ` · ${notice.section}` : ""}{notice.period ? ` · ${notice.period}` : ""}{notice.reference ? ` · Ref ${notice.reference}` : ""}<br />
                  {notice.summary}{notice.amount_demanded ? <><br /><b>Amount: {inr(notice.amount_demanded)}</b></> : null}{notice.reply_due ? <><br /><b>Reply by {dt(notice.reply_due)}</b></> : null}
                </div>
                {!!notice.issues?.length && (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                      <thead><tr style={{ textAlign: "left", color: HT.muted, fontSize: 12 }}><th style={{ padding: 6 }}>Point</th><th>Notice says</th><th>Books show</th><th>Explanation</th></tr></thead>
                      <tbody>{notice.issues.map((x, i) => <tr key={i} style={{ borderTop: `1px solid ${HT.line}`, verticalAlign: "top" }}><td style={{ padding: 6 }}>{x.issue}</td><td style={{ padding: 6 }}>{x.notice_says}</td><td style={{ padding: 6 }}>{x.books_show}</td><td style={{ padding: 6 }}>{x.explanation}</td></tr>)}</tbody>
                    </table>
                  </div>
                )}
                {!!notice.documents_needed?.length && <div style={{ fontSize: 13.5 }}><b>Attach:</b> {notice.documents_needed.join(" · ")}</div>}
                <label style={{ fontSize: 13, fontWeight: 700, color: HT.muted }}>Draft reply — edit, then copy or download
                  <textarea value={letter} onChange={e => setLetter(e.target.value)} rows={18} style={{ width: "100%", boxSizing: "border-box", marginTop: 6, borderRadius: 12, border: `1px solid ${HT.line}`, padding: 12, fontFamily: "Georgia, serif", fontSize: 14, lineHeight: 1.6, color: HT.ink }} />
                </label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button style={btn()} onClick={() => navigator.clipboard?.writeText(letter).then(() => setMsg({ ok: true, t: "Reply copied." }))}>Copy</button>
                  <button style={btn(true)} onClick={() => {
                    const html = `<html><head><meta charset="utf-8"></head><body style="font-family:Georgia,serif;font-size:12pt;line-height:1.5">${letter.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</body></html>`;
                    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "application/msword" })); a.download = `Reply-${(notice.notice_type ?? "notice").replace(/\W+/g, "-")}.doc`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
                  }}>Download Word</button>
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
