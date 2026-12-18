"use client";
import Gstr3bPanel from "./Gstr3bPanel";
import Gstr1Computation from "./Gstr1Computation";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Gstr1Panel from "./Gstr1Panel";
import GstPortalDownload from "@/components/finance/GstPortalDownload";
import Link from "next/link";
import { HeroFyPicker, HT, SERIF } from "@/components/finance/PageHero";
import { useFinancialYear } from "@/lib/selectedFy";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { getFinancialYear, fyClosed } from "@/lib/finance/fy";

type GSTSummary = {
  month: string;
  total_sales: number;
  taxable_sales?: number; nil_exempt_sales?: number; non_gst_sales?: number;
  total_purchases: number;
  output_tax: number;
  cgst_payable: number;
  sgst_payable: number;
  igst_payable: number;
  input_credit: number;
  net_gst_payable: number;
  other_tax_movement?: number;
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function getMonthOptions() {
  const result = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    result.push({ value: `${d.getFullYear()}-${mm}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` });
  }
  return result;
}

/** Months of a financial year, latest first */
function monthsOfYear(startIso: string, endIso: string) {
  const out: { value: string; label: string }[] = [];
  let y = +startIso.slice(0, 4), m = +startIso.slice(5, 7);
  const endKey = endIso.slice(0, 7);
  for (let k = 0; k < 24; k++) {
    const v = `${y}-${String(m).padStart(2, "0")}`;
    if (v > endKey) break;
    out.push({ value: v, label: `${MONTHS[m - 1]} ${y}` });
    if (++m > 12) { m = 1; y++; }
  }
  return out.reverse();
}

export default function GSTPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState<string | null>(null);
  const [gstin, setGstin] = useState("");
  const [bizName, setBizName] = useState("");
  // The financial year (shared with every tab), then a month inside it — April to March, latest first, none in the future
  const { years, fy, setFy } = useFinancialYear(bizId);
  const thisMonth = new Date().toLocaleDateString("en-CA").slice(0, 7);
  // Only April–March of the chosen year (the current Indian FY until the business's years load); none in the future
  const yearRange = fy ? { start: fy.start_date, end: fy.end_date } : (() => { const g = getFinancialYear(); return { start: g.start, end: g.end }; })();
  const monthOptions = monthsOfYear(yearRange.start, yearRange.end).filter(m => m.value <= thisMonth);
  if (!monthOptions.length) monthOptions.push(...monthsOfYear(yearRange.start, yearRange.end));
  const [pickedMonth, setSelectedMonth] = useState(getMonthOptions()[0].value);
  // The month shown is always one inside the chosen year (never "FY 2025-26 · April 2026")
  const selectedMonth = monthOptions.some(m => m.value === pickedMonth) ? pickedMonth : monthOptions[0].value;
  // A link to a month of another year (?month=2026-04) switches the year to the one that holds it
  const [wantMonth, setWantMonth] = useState<string | null>(null);
  const chosenFor = useRef("");
  useEffect(() => {
    if (!bizId || !fy || chosenFor.current === fy.id) return;
    chosenFor.current = fy.id;
    if (wantMonth) return;   // a ?month= link decides
    const closed = fyClosed(fy.end_date);
    supabase.from("fw_fin_journals").select("date").eq("business_id", bizId).eq("status", "posted").gte("date", fy.start_date).lte("date", fy.end_date).order("date", { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => {
        const last = String((data as { date?: string } | null)?.date ?? "").slice(0, 7);
        const pick = last && monthOptions.some(m => m.value === last) ? last : closed ? fy.end_date.slice(0, 7) : monthOptions[0]?.value;
        if (pick) setSelectedMonth(pick);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizId, fy?.id]);
  useEffect(() => {
    if (!wantMonth || !years.length) return;
    const y = years.find(f => f.start_date.slice(0, 7) <= wantMonth && f.end_date.slice(0, 7) >= wantMonth);
    if (y && y.id !== fy?.id) setFy(y.id);
    setSelectedMonth(wantMonth); setWantMonth(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantMonth, years]);
  const [summary, setSummary] = useState<GSTSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"dashboard" | "gstr1" | "computation" | "gstr3b">("computation");
  const [showPortal, setShowPortal] = useState(false);
  const [portalTick, setPortalTick] = useState(0);
  const [portal, setPortal] = useState<{ connected: boolean; until: string | null } | null>(null);
  useEffect(() => { if (bizId) fetch(`/api/finance/gst-download?business_id=${bizId}`).then(r => r.json()).then(setPortal).catch(() => setPortal(null)); }, [bizId, portalTick, showPortal]);
  // Opened from a request like "prepare GSTR1 Oct 2026": ?tab=gstr1&month=2026-10
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("tab"), m = sp.get("month");
    if (t === "gstr1" || t === "gstr3b" || t === "computation" || t === "dashboard") setActiveTab(t);
    if (m && /^\d{4}-\d{2}$/.test(m)) setWantMonth(m);
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const saved = (readActiveBusiness(user.id) ?? "").replace(/\uFEFF/g, "").trim();
      if (!saved) { router.push("/finance/setup"); return; }
      setBizId(saved);
      const { data } = await supabase.from("fw_fin_businesses").select("name,gstin").eq("id", saved).single();
      if (data) { setBizName(data.name); setGstin(data.gstin ?? ""); }
    });
  }, []);

  useEffect(() => {
    if (bizId) fetchSummary(bizId, selectedMonth);
  }, [bizId, selectedMonth]);

  async function fetchSummary(bid: string, month: string) {
    setLoading(true); setError("");
    try {
      const res = await fetch(`/api/finance/gst?business_id=${bid}&month=${month}&report=summary`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSummary(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const monthLabel = monthOptions.find(m => m.value === selectedMonth)?.label ?? selectedMonth;

  return (
    <div style={{ minHeight: "100vh", background: "#F4EFE4", color: "#10241F", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif" }}>
      {(() => {
        const [y, m] = selectedMonth.split("-").map(Number);
        const nx = new Date(y, m, 1);
        const due = (d: number) => { const dt = new Date(nx.getFullYear(), nx.getMonth(), d); const left = Math.ceil((dt.getTime() - Date.now()) / 86400000); return { label: dt.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), left }; };
        const d1 = due(11), d3 = due(20);
        const dueText = (x: { label: string; left: number }) => x.left < 0 ? `was due ${x.label}` : x.left === 0 ? "due today" : `due ${x.label} · ${x.left} day${x.left === 1 ? "" : "s"} left`;
        const steps = [
          { key: "computation" as const, n: "1", title: "Computation", sub: "Check every invoice, fix GSTIN & state, or upload your own sheet", fig: summary ? `₹${fmt(summary.taxable_sales ?? summary.total_sales)}` : "—", figSub: "taxable sales", tone: "" },
          { key: "gstr1" as const, n: "2", title: "GSTR-1", sub: "Review, download JSON, upload & file on the portal", fig: dueText(d1), figSub: "outward supplies", tone: d1.left < 0 ? "bad" : d1.left <= 3 ? "warn" : "" },
          { key: "gstr3b" as const, n: "3", title: "GSTR-3B", sub: "Pick ITC from 2B, add RCM, see the cash to pay", fig: summary ? `₹${fmt(summary.net_gst_payable)}` : "—", figSub: `net payable (books) · ${dueText(d3)}`, tone: d3.left < 0 ? "bad" : d3.left <= 3 ? "warn" : "" },
        ];
        return (
          <>
            <header style={{ background: `linear-gradient(135deg, ${HT.green} 0%, #0E2A23 100%)`, color: "#FFFFFF", padding: "26px clamp(14px,3vw,28px) 22px" }}>
              <div style={{ maxWidth: 1240, margin: "0 auto", display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: HT.gold }}>GST returns · {monthLabel}</div>
                  <h1 style={{ margin: "6px 0 4px", fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(26px,3vw,36px)", lineHeight: 1.1 }}>{bizName || "Your business"}</h1>
                  <div style={{ fontSize: 13.5, color: "#CFE0D8" }}>{gstin ? <>GSTIN <span style={{ fontFamily: "ui-monospace, monospace", letterSpacing: "0.04em" }}>{gstin}</span></> : <Link href="/finance/settings/business" style={{ color: HT.gold }}>Add your GSTIN →</Link>}</div>
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <HeroFyPicker years={years} value={fy?.id ?? ""} onChange={setFy} />
                  <select value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} aria-label="Return month"
                    style={{ height: 44, padding: "0 16px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.28)", background: HT.green, color: "#FFFFFF", fontFamily: SERIF, fontSize: 15, cursor: "pointer" }}>
                    {monthOptions.map(mo => <option key={mo.value} value={mo.value}>{mo.label}</option>)}
                  </select>
                  {gstin && (
                    <button onClick={() => setShowPortal(v => !v)} title="Connect to the GST portal with an OTP to download GSTR-2B and upload / file returns"
                      style={{ height: 44, padding: "0 16px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.28)", background: portal?.connected ? "rgba(143,217,182,0.16)" : "rgba(240,167,146,0.14)", color: "#FFFFFF", fontFamily: "inherit", fontSize: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 99, background: portal?.connected ? HT.mint : HT.rose }} />
                      {portal?.connected ? `Portal connected${portal.until ? ` · till ${new Date(portal.until).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}` : "Connect GST portal"}
                    </button>
                  )}
                </div>
              </div>
            </header>

            <div style={{ maxWidth: 1240, margin: "0 auto", padding: "22px clamp(14px,3vw,28px) 0" }}>
              {showPortal && bizId && (
                <div style={{ marginBottom: 16 }}>
                  <GstPortalDownload bizId={bizId} onSaved={() => setPortalTick(t => t + 1)} />
                </div>
              )}
              <nav aria-label="Return steps" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 10 }}>
                {steps.map(s => {
                  const on = activeTab === s.key;
                  return (
                    <button key={s.key} onClick={() => setActiveTab(s.key)} aria-current={on ? "step" : undefined}
                      style={{ textAlign: "left", display: "flex", gap: 12, alignItems: "flex-start", padding: "14px 16px", borderRadius: 16, cursor: "pointer", fontFamily: SERIF,
                        border: `1px solid ${on ? HT.green : HT.line}`, background: on ? HT.green : HT.paper, color: on ? "#FFFFFF" : HT.ink, boxShadow: on ? "0 14px 30px -20px rgba(16,36,31,.7)" : "none" }}>
                      <span style={{ width: 30, height: 30, borderRadius: 99, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 14, flex: "none", background: on ? HT.gold : "#EFE7D6", color: on ? "#10241F" : HT.goldInk }}>{s.n}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 18 }}>{s.title}</span>
                        <span style={{ display: "block", fontSize: 12.5, color: on ? "#CFE0D8" : HT.muted, lineHeight: 1.4 }}>{s.sub}</span>
                        <span style={{ display: "block", marginTop: 8, fontSize: 15, fontVariantNumeric: "tabular-nums", color: on ? "#FFFFFF" : s.tone === "bad" ? "#B4321F" : s.tone === "warn" ? "#865C1B" : HT.ink }}>{s.fig}</span>
                        <span style={{ display: "block", fontSize: 12, color: on ? "#CFE0D8" : s.tone === "bad" ? "#B4321F" : HT.muted }}>{s.figSub}</span>
                      </span>
                    </button>
                  );
                })}
              </nav>
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                <button onClick={() => setActiveTab("dashboard")} style={{ border: "none", background: "none", color: activeTab === "dashboard" ? HT.green : HT.muted, fontWeight: activeTab === "dashboard" ? 800 : 400, cursor: "pointer", fontFamily: SERIF, fontSize: 14, textDecoration: "underline" }}>Tax summary from the books</button>
              </div>
            </div>
          </>
        );
      })()}

      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "12px clamp(14px,3vw,28px) 60px" }}>

        {error && <div style={{ color: "#B4321F", background: "#FBECE8", padding: "1rem", borderRadius: 12, marginBottom: "1rem" }}>{error}</div>}

        {loading ? (
          <div style={{ textAlign: "center", padding: "4rem", color: "rgba(16,36,31,0.55)" }}>Calculating GST…</div>
        ) : summary && (
          <>
            {activeTab === "dashboard" && (
              <>
                <div style={{ background: "#FFFDF8", border: "1px solid rgba(16,36,31,0.11)", borderRadius: 12, overflow: "hidden" }}>
                  <div style={{ padding: "0.75rem 1rem", borderBottom: "1px solid rgba(16,36,31,0.11)", fontWeight: 700, fontSize: "0.88rem" }}>GST Computation — {monthLabel}</div>
                  {[
                    { label: "Output Tax (Sales)", sub: "", value: summary.output_tax, indent: false, bold: true },
                    { label: "CGST Payable", sub: "9%", value: summary.cgst_payable, indent: true, bold: false },
                    { label: "SGST Payable", sub: "9%", value: summary.sgst_payable, indent: true, bold: false },
                    { label: "IGST Payable", sub: "18%", value: summary.igst_payable, indent: true, bold: false },
                    { label: "Input Tax Credit (Purchases)", sub: "", value: summary.input_credit, indent: false, bold: true },
                    { label: "Net GST Payable", sub: "Output − ITC", value: summary.net_gst_payable, indent: false, bold: true },
                  ].map((row, i) => (
                    <div key={i} style={{
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                      padding: `${row.indent ? "0.45" : "0.6"}rem ${row.indent ? "2" : "1"}rem`,
                      borderTop: "1px solid rgba(16,36,31,0.08)",
                      background: row.label === "Net GST Payable" ? "rgba(18,53,45,0.06)" : "transparent",
                    }}>
                      <div>
                        <span style={{ fontSize: row.bold ? "0.88rem" : "0.83rem", fontWeight: row.bold ? 700 : 400, color: row.indent ? "rgba(16,36,31,0.90)" : "#10241F" }}>{row.label}</span>
                        {row.sub && <span style={{ marginLeft: "0.5rem", fontSize: "0.75rem", color: "rgba(16,36,31,0.60)" }}>({row.sub})</span>}
                      </div>
                      <span style={{
                        fontVariantNumeric: "tabular-nums", fontWeight: row.bold ? 700 : 400,
                        color: row.label === "Net GST Payable" ? (row.value > 0 ? "#B4321F" : "#0B7A55") : "#10241F",
                      }}>₹{fmt(row.value)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {activeTab === "gstr1" && <Gstr1Panel bizId={bizId ?? ""} month={selectedMonth} monthLabel={monthLabel} />}
            {activeTab === "computation" && <Gstr1Computation bizId={bizId ?? ""} month={selectedMonth} monthLabel={monthLabel} />}

            {activeTab === "gstr3b" && <Gstr3bPanel bizId={bizId ?? ""} month={selectedMonth} monthLabel={monthLabel} gstin={gstin ?? ""} />}
          </>
        )}
      </div>
    </div>
  );
}