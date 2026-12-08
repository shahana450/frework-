"use client";
// Cost per user: what each account cost us this month (AI + WhatsApp), measured per business, against what they pay.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const C = { ink: "#10241F", muted: "#5E6B66", line: "#E6DFD0", tile: "#FFFDF8", green: "#12352D", gold: "#9A6B22", pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#B4321F", negSoft: "#FBE3DE", warn: "#8A5A00", warnSoft: "#FFF4DB" };
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
const card: React.CSSProperties = { background: C.tile, border: `1px solid ${C.line}`, borderRadius: 16, padding: 20, color: C.ink };
const rs = (n: number, dp = 2) => (n < 0 ? "−" : "") + "₹" + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: n && Math.abs(n) < 100 ? dp : 0, maximumFractionDigits: Math.abs(n) < 100 ? dp : 0 });

type Account = {
  owner_id: string; name: string; email: string; plan: string | null; status: string | null;
  businesses: { id: string; name: string; inr: number }[]; credits: number; calls: number; tokens: number;
  aiInr: number; waInr: number; claudeInr: number; measuredInr: number; sharedInr: number; totalInr: number; revenueInr: number; marginInr: number; perCreditInr: number | null;
};
type Data = { month: string; label: string; setup: string | null; totals: { accounts: number; measuredInr: number; sharedInr: number; unassignedInr: number; totalInr: number; revenueInr: number; credits: number; sharedCalls: number }; accounts: Account[] };

const months = () => { const out: string[] = []; const d = new Date(); d.setDate(1); for (let i = 0; i < 6; i++) { out.push(d.toLocaleDateString("en-CA").slice(0, 7)); d.setMonth(d.getMonth() - 1); } return out; };

export default function UserCosts() {
  const [month, setMonth] = useState(months()[0]);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setD(null); setErr("");
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await fetch(`/api/admin/user-costs?month=${month}`, { headers: { Authorization: `Bearer ${session?.access_token ?? ""}` } }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (!r?.ok) setErr(j.error ?? "Couldn't load the cost per user."); else setD(j as Data);
    })();
  }, [month]);

  const shown = (d?.accounts ?? []).filter(a => !q || `${a.name} ${a.email} ${a.businesses.map(b => b.name).join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  const max = Math.max(0.01, ...(d?.accounts ?? []).map(a => a.totalInr));
  const avg = d && d.accounts.length ? d.totals.totalInr / d.accounts.length : 0;
  const th: React.CSSProperties = { padding: "8px 10px", borderBottom: `1px solid ${C.line}`, textAlign: "left", whiteSpace: "nowrap" };
  const num: React.CSSProperties = { padding: "10px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 20, fontWeight: 700 }}>Cost per user</h2>
        <span style={{ fontSize: 13, color: C.muted }}>AI and WhatsApp, measured per business and added up per account</span>
        <span style={{ flex: 1 }} />
        <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Month" style={{ height: 34, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 10px", background: "#fff", color: C.ink }}>
          {months().map(m => <option key={m} value={m}>{new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</option>)}
        </select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, email or business" aria-label="Search accounts" style={{ height: 34, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 10px", background: "#fff", color: C.ink, minWidth: 220 }} />
      </div>

      {err && <p style={{ color: C.neg, margin: 0 }}>{err}</p>}
      {d?.setup && <p style={{ margin: 0, padding: "10px 14px", borderRadius: 12, background: C.warnSoft, color: C.warn, fontSize: 13.5 }}>{d.setup}</p>}
      {!d && !err && <p style={{ color: C.muted, margin: 0 }}>Working it out…</p>}

      {d && (
        <>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
            {[
              ["Cost this month", rs(d.totals.totalInr), `${rs(d.totals.measuredInr)} measured · ${rs(d.totals.sharedInr)} shared`],
              ["Paid by them", rs(d.totals.revenueInr), d.totals.revenueInr ? `margin ${rs(d.totals.revenueInr - d.totals.totalInr)}` : "no paid plans yet"],
              ["Accounts", String(d.totals.accounts), `average ${rs(avg)} each`],
              ["AI credits used", d.totals.credits.toLocaleString("en-IN"), d.totals.credits ? `${rs(d.totals.totalInr / d.totals.credits, 3)} per credit` : ""],
            ].map(([l, v, s]) => (
              <div key={l} style={{ border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, background: "#fff" }}>
                <div style={{ fontSize: 11.5, letterSpacing: ".12em", textTransform: "uppercase", color: C.muted, fontWeight: 800 }}>{l}</div>
                <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 700, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{v}</div>
                <div style={{ fontSize: 12.5, color: C.muted }}>{s}</div>
              </div>
            ))}
          </div>
          {d.totals.unassignedInr > 0 && <p style={{ margin: 0, fontSize: 12.5, color: C.muted }}>{rs(d.totals.unassignedInr)} of calls couldn&apos;t be tied to anyone this month (no credits used to share it by).</p>}

          {!shown.length ? <p style={{ color: C.muted, margin: 0 }}>No usage in {d.label}.</p> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 860 }}>
                <thead><tr style={{ color: C.muted, fontSize: 11.5, textTransform: "uppercase", letterSpacing: ".08em" }}>
                  <th style={th}>Account</th><th style={th}>Plan</th><th style={{ ...th, textAlign: "right" }}>Credits</th><th style={{ ...th, textAlign: "right" }}>AI calls</th>
                  <th style={{ ...th, textAlign: "right" }} title="AI and WhatsApp traced to their businesses">Measured</th>
                  <th style={{ ...th, textAlign: "right" }} title="Untagged calls, shared out by AI credits used">Shared</th>
                  <th style={{ ...th, width: 180 }}>Total cost</th><th style={{ ...th, textAlign: "right" }}>₹ / credit</th><th style={{ ...th, textAlign: "right" }}>Pays</th><th style={{ ...th, textAlign: "right" }}>Margin</th>
                </tr></thead>
                <tbody>
                  {shown.map(a => {
                    const isOpen = open === a.owner_id;
                    return (
                      <FragmentRow key={a.owner_id}>
                        <tr style={{ borderBottom: isOpen ? "none" : `1px solid ${C.line}`, cursor: a.businesses.length ? "pointer" : "default", background: isOpen ? "#FBF6EA" : undefined }} onClick={() => a.businesses.length && setOpen(isOpen ? null : a.owner_id)}>
                          <td style={{ padding: 10 }}><b>{a.name || "—"}</b><div style={{ color: C.muted, fontSize: 12 }}>{a.email || a.owner_id.slice(0, 8)}{a.businesses.length ? ` · ${a.businesses.length} business${a.businesses.length === 1 ? "" : "es"} ${isOpen ? "▲" : "▼"}` : ""}</div></td>
                          <td style={{ padding: 10 }}><span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 800, background: a.status === "active" ? C.posSoft : "#EEF0EF", color: a.status === "active" ? C.pos : C.muted }}>{a.status === "active" ? a.plan ?? "Paid" : "Free trial"}</span></td>
                          <td style={num}>{a.credits.toLocaleString("en-IN")}</td>
                          <td style={num}>{a.calls.toLocaleString("en-IN")}</td>
                          <td style={num}>{rs(a.measuredInr)}{a.claudeInr > 0 && <div style={{ fontSize: 11, color: C.warn }}>{rs(a.claudeInr)} on Claude</div>}</td>
                          <td style={{ ...num, color: C.muted }}>{a.sharedInr ? rs(a.sharedInr) : "—"}</td>
                          <td style={{ padding: 10 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div style={{ flex: 1, height: 8, borderRadius: 99, background: "#EEF0EF", overflow: "hidden", display: "flex" }}>
                                <div style={{ width: `${(a.measuredInr / max) * 100}%`, background: C.green }} /><div style={{ width: `${(a.sharedInr / max) * 100}%`, background: "#C9A24A" }} />
                              </div>
                              <b style={{ fontVariantNumeric: "tabular-nums", minWidth: 64, textAlign: "right" }}>{rs(a.totalInr)}</b>
                            </div>
                          </td>
                          <td style={{ ...num, color: C.muted }}>{a.perCreditInr != null ? rs(a.perCreditInr, 3) : "—"}</td>
                          <td style={num}>{a.revenueInr ? rs(a.revenueInr) : "—"}</td>
                          <td style={{ ...num, fontWeight: 800, color: a.revenueInr ? (a.marginInr >= 0 ? C.pos : C.neg) : C.muted }}>{a.revenueInr ? rs(a.marginInr) : rs(-a.totalInr)}</td>
                        </tr>
                        {isOpen && (
                          <tr style={{ borderBottom: `1px solid ${C.line}`, background: "#FBF6EA" }}>
                            <td colSpan={10} style={{ padding: "0 10px 12px 24px" }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                {a.businesses.map(b => <span key={b.id} style={{ padding: "6px 12px", borderRadius: 999, border: `1px solid ${C.line}`, background: "#fff", fontSize: 12.5 }}>{b.name || b.id.slice(0, 8)} · <b>{rs(b.inr)}</b></span>)}
                                <span style={{ padding: "6px 12px", fontSize: 12.5, color: C.muted }}>AI {rs(a.aiInr)} · WhatsApp {rs(a.waInr)} · {(a.tokens / 1000).toLocaleString("en-IN", { maximumFractionDigits: 0 })}K tokens</span>
                              </div>
                            </td>
                          </tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
            Measured = calls traced to the account&apos;s businesses. Shared = calls not yet tagged with a business (before this report started, or small tools), divided by each account&apos;s AI credits that month. Prices are list prices at ₹85/US$; free-trial accounts show the cost as a negative margin.
          </p>
        </>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) { return <>{children}</>; }
