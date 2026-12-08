"use client";
// Sales invoices — the year at a glance (billed, trend, top customers), then every invoice grouped by month.
// Filter by period, status or customer; sort; export to Excel; send several to WhatsApp as PDFs.
import { cur, activeMoney } from "@/lib/money";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { readActiveBusiness } from "@/lib/activeBusiness";
import PageHero, { HeroAction, HT, SERIF } from "@/components/finance/PageHero";

type Invoice = { id: string; entry_no: string; date: string; narration: string; total_credit: number; status: string; contact_id: string | null };
type Contact = { id: string; name: string };
type Period = "all" | "month" | "last" | "quarter" | "fy";
type Sort = "new" | "old" | "high" | "low";

const ymOf = (d: string) => d.slice(0, 7);
const monthLabel = (ym: string, long = false) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });
const initials = (s: string) => s.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "•";
const HUES = ["#12352D", "#7A4E12", "#1F4A7A", "#5B2E6E", "#0B6B47", "#8A3A20"];
const hue = (s: string) => HUES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

/** Start of the period (inclusive) and end (exclusive), as YYYY-MM-DD */
function range(p: Period): [string, string] | null {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth();
  const iso = (d: Date) => d.toLocaleDateString("en-CA");
  if (p === "month") return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 1))];
  if (p === "last") return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 1))];
  if (p === "quarter") { const q = Math.floor(m / 3) * 3; return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 1))]; }
  if (p === "fy") { const fy = m >= 3 ? y : y - 1; return [iso(new Date(fy, 3, 1)), iso(new Date(fy + 1, 3, 1))]; }
  return null;
}
const PERIODS: [Period, string][] = [["all", "All time"], ["fy", "This FY"], ["quarter", "This quarter"], ["month", "This month"], ["last", "Last month"]];

export default function SalesListPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [contacts, setContacts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "posted" | "draft">("all");
  const [period, setPeriod] = useState<Period>("all");
  const [month, setMonth] = useState<string | null>(null);         // a bar in the chart
  const [customer, setCustomer] = useState<string | null>(null);   // a top customer
  const [sort, setSort] = useState<Sort>("new");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [waBusy, setWaBusy] = useState("");
  const [waMsg, setWaMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bizName, setBizName] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const saved = (readActiveBusiness(user.id) ?? "").replace(/﻿/g, "").trim();
      if (!saved) { router.push("/finance/setup"); return; }
      setBizId(saved);
      supabase.from("fw_fin_businesses").select("name").eq("id", saved).maybeSingle().then(({ data }) => setBizName(data?.name ?? ""));
      const [invoicesRes, contactsRes] = await Promise.all([
        supabase.from("fw_fin_journals").select("id,entry_no,date,narration,total_credit,status,contact_id").eq("business_id", saved).eq("type", "sales").order("date", { ascending: false }),
        supabase.from("fw_fin_contacts").select("id,name").eq("business_id", saved),
      ]);
      setInvoices((invoicesRes.data ?? []) as Invoice[]);
      const cMap: Record<string, string> = {};
      ((contactsRes.data ?? []) as Contact[]).forEach(c => { cMap[c.id] = c.name; });
      setContacts(cMap);
      setLoading(false);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fmt = (n: number) => n.toLocaleString(activeMoney().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const short = (n: number) => { const a = Math.abs(n); return a >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : a >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(0); };
  const who = (i: Invoice) => contacts[i.contact_id ?? ""] ?? (i.narration || "—");

  // The period first (it drives the summary); then status, chart month, customer and search narrow the list
  const inPeriod = useMemo(() => { const r = range(period); return r ? invoices.filter(i => i.date >= r[0] && i.date < r[1]) : invoices; }, [invoices, period]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const l = inPeriod.filter(i => (filter === "all" || i.status === filter) && (!month || ymOf(i.date) === month) && (!customer || who(i) === customer)
      && (!q || i.entry_no?.toLowerCase().includes(q) || i.narration?.toLowerCase().includes(q) || who(i).toLowerCase().includes(q)));
    return [...l].sort((a, b) => sort === "new" ? b.date.localeCompare(a.date) : sort === "old" ? a.date.localeCompare(b.date) : sort === "high" ? b.total_credit - a.total_credit : a.total_credit - b.total_credit);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPeriod, filter, month, customer, search, sort, contacts]);

  // Summary for the period
  const billed = inPeriod.reduce((s, i) => s + i.total_credit, 0);
  const posted = inPeriod.filter(i => i.status === "posted").reduce((s, i) => s + i.total_credit, 0);
  const thisYm = new Date().toLocaleDateString("en-CA").slice(0, 7);
  const lastYm = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toLocaleDateString("en-CA").slice(0, 7); })();
  const sumYm = (ym: string) => invoices.filter(i => ymOf(i.date) === ym).reduce((s, i) => s + i.total_credit, 0);
  const mNow = sumYm(thisYm), mLast = sumYm(lastYm);
  const change = mLast ? Math.round(((mNow - mLast) / mLast) * 100) : null;
  // Last 12 months for the chart
  const months = useMemo(() => {
    const out: { ym: string; v: number; n: number }[] = [];
    const d = new Date(); d.setDate(1);
    for (let k = 11; k >= 0; k--) { const x = new Date(d.getFullYear(), d.getMonth() - k, 1); const ym = x.toLocaleDateString("en-CA").slice(0, 7); const l = invoices.filter(i => ymOf(i.date) === ym); out.push({ ym, v: l.reduce((s, i) => s + i.total_credit, 0), n: l.length }); }
    return out;
  }, [invoices]);
  const maxM = Math.max(1, ...months.map(m => m.v));
  const top = useMemo(() => {
    const m = new Map<string, { v: number; n: number }>();
    for (const i of inPeriod) { const k = who(i); const e = m.get(k) ?? { v: 0, n: 0 }; e.v += i.total_credit; e.n++; m.set(k, e); }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 5);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPeriod, contacts]);
  const groups = useMemo(() => {
    if (sort === "high" || sort === "low") return [["", filtered]] as [string, Invoice[]][];
    const out: [string, Invoice[]][] = [];
    for (const i of filtered) { const k = ymOf(i.date); const last = out[out.length - 1]; if (last && last[0] === k) last[1].push(i); else out.push([k, [i]]); }
    return out;
  }, [filtered, sort]);

  const allChecked = filtered.length > 0 && filtered.every(f => selected.has(f.id));
  const toggle = (id: string) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function sendSelected(only?: string[]) {
    const ids = only ?? filtered.filter(f => selected.has(f.id)).map(f => f.id);
    let ok = 0; const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      setWaBusy(`Sending ${i + 1} of ${ids.length}…`);
      const r = await fetch("/api/finance/invoice-whatsapp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, journal_id: ids[i] }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (r?.ok) { ok++; continue; }
      if (d.code === "window_closed" || d.code === "not_linked") { setWaBusy(""); setWaMsg({ ok: false, text: `${ok ? `✓ ${ok} sent. ` : ""}${d.error}` }); if (!only) setSelected(new Set(ids.slice(i))); return; }
      failed.push(invoices.find(x => x.id === ids[i])?.entry_no ?? ids[i]);
    }
    setWaBusy("");
    setWaMsg({ ok: !failed.length, text: `✓ ${ok} invoice${ok === 1 ? "" : "s"} sent to your WhatsApp — forward them to customers from there.${failed.length ? ` Couldn't send: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? "…" : ""}.` : ""}` });
    if (!only) setSelected(new Set(failed.length ? ids.filter(id => failed.includes(invoices.find(x => x.id === id)?.entry_no ?? id)) : []));
  }
  async function exportXlsx(onlySelected = false) {
    const XLSX = await import("xlsx");
    const list = onlySelected ? filtered.filter(f => selected.has(f.id)) : filtered;
    const rows: (string | number)[][] = [["Date", "Invoice no.", "Customer", "Narration", "Amount", "Status"]];
    for (const i of list) rows.push([i.date, i.entry_no, who(i), i.narration ?? "", Math.round(i.total_credit * 100) / 100, i.status]);
    rows.push([], ["", "", "", "Total", Math.round(list.reduce((s, i) => s + i.total_credit, 0) * 100) / 100, ""]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 12 }, { wch: 20 }, { wch: 34 }, { wch: 50 }, { wch: 16 }, { wch: 10 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Sales");
    XLSX.writeFile(wb, `sales-${(bizName || "business").replace(/[^A-Za-z0-9]+/g, "-")}-${new Date().toLocaleDateString("en-CA")}.xlsx`);
  }

  const counts = { all: inPeriod.length, posted: inPeriod.filter(i => i.status === "posted").length, draft: inPeriod.filter(i => i.status === "draft").length };
  const narrowed = month || customer || search.trim() || filter !== "all";

  return (
    <div className="sl" style={{ minHeight: "100vh", background: HT.cream, color: HT.ink, fontFamily: SERIF }}>
      <PageHero eyebrow={`Sales${bizName ? ` · ${bizName}` : ""}`} title="Sales invoices"
        actions={<><HeroAction onClick={() => exportXlsx()} disabled={!filtered.length}>↓ Excel</HeroAction><HeroAction href="/finance/chat-book">✦ Chat entry</HeroAction><HeroAction href="/finance/sales/new" primary>+ New invoice</HeroAction></>}
        tiles={[
          { label: `Billed · ${PERIODS.find(p => p[0] === period)![1].toLowerCase()}`, value: loading ? "—" : `${cur()}${short(billed)}`, sub: loading ? "" : `${inPeriod.length} invoice${inPeriod.length === 1 ? "" : "s"} · avg ${cur()}${short(inPeriod.length ? billed / inPeriod.length : 0)}` },
          { label: "This month", value: loading ? "—" : `${cur()}${short(mNow)}`, sub: change == null ? "No sales last month" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% vs last month`, tone: change == null ? "plain" : change >= 0 ? "good" : "bad" },
          { label: "Posted to books", value: loading ? "—" : `${cur()}${short(posted)}`, sub: billed ? `${Math.round((posted / billed) * 100)}% of billed` : "", tone: "good" },
          { label: "Top customer", value: loading ? "—" : top[0] ? (top[0][0].length > 20 ? top[0][0].slice(0, 19) + "…" : top[0][0]) : "—", sub: top[0] ? `${cur()}${short(top[0][1].v)} · ${top[0][1].n} invoice${top[0][1].n === 1 ? "" : "s"}` : "" },
        ]} />

      <style>{`
        .sl-wrap{max-width:1240px;margin:0 auto;padding:24px clamp(14px,3vw,28px) 70px;display:flex;flex-direction:column;gap:18px}
        .sl-ins{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:16px}
        @media(max-width:900px){.sl-ins{grid-template-columns:1fr}}
        .sl-card{background:${HT.paper};border:1px solid ${HT.line};border-radius:20px;box-shadow:0 18px 40px -34px rgba(16,36,31,.6)}
        .sl-ch{padding:18px 20px 14px}
        .sl-ch h3{margin:0;font-size:19px;font-weight:400;font-style:italic}
        .sl-ch small{color:${HT.muted};font-size:13px}
        .sl-bars{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;align-items:end;height:150px;padding:0 20px}
        .sl-bar{position:relative;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;border:none;background:none;padding:0;cursor:pointer;font:inherit}
        .sl-bar i{display:block;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,#E9C27A,#C9A24A);min-height:3px;transition:filter .15s,transform .15s;transform-origin:bottom}
        .sl-bar.now i{background:linear-gradient(180deg,#2F7A57,#12352D)}
        .sl-bar.on i{background:linear-gradient(180deg,#12352D,#0B241F);box-shadow:0 0 0 2px #E9C27A}
        .sl-bar:hover i{filter:brightness(1.08);transform:scaleY(1.02)}
        .sl-bar .tip{position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);white-space:nowrap;background:#0B2C25;color:#fff;font-size:12px;padding:4px 8px;border-radius:8px;opacity:0;pointer-events:none;transition:opacity .12s;font-family:'Manrope',system-ui,sans-serif}
        .sl-bar:hover .tip,.sl-bar:focus-visible .tip{opacity:1}
        .sl-ml{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;padding:8px 20px 16px;font-size:11.5px;color:${HT.muted};text-align:center;font-family:'Manrope',system-ui,sans-serif}
        .sl-top{display:flex;flex-direction:column;gap:4px;padding:0 12px 14px}
        .sl-tr{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px;border-radius:12px;border:none;background:none;text-align:left;cursor:pointer;font:inherit;color:inherit}
        .sl-tr:hover,.sl-tr.on{background:#F6EEDC}
        .sl-av{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#F3D9A2;font-size:12.5px;font-weight:800;font-family:'Manrope',system-ui,sans-serif;flex:none}
        .sl-tb{height:5px;border-radius:99px;background:#EFE6D3;margin-top:5px;overflow:hidden}.sl-tb i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#C9A24A,#E9C27A)}
        .sl-bar2{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .sl-pill{height:38px;padding:0 15px;border-radius:999px;border:1px solid ${HT.line};background:${HT.paper};color:${HT.ink};font-family:${SERIF};font-size:14.5px;cursor:pointer;white-space:nowrap}
        .sl-pill.on{background:${HT.green};border-color:${HT.green};color:#fff}
        .sl-pill:hover:not(.on){border-color:${HT.gold}}
        .sl-seg{display:inline-flex;padding:3px;border-radius:999px;background:#EDE5D4;gap:2px}
        .sl-seg button{height:32px;padding:0 13px;border-radius:999px;border:none;background:transparent;color:${HT.ink};font-family:${SERIF};font-size:14px;cursor:pointer}
        .sl-seg button.on{background:#fff;box-shadow:0 2px 8px -4px rgba(16,36,31,.5)}
        .sl-in{height:40px;border-radius:999px;border:1px solid ${HT.line};background:${HT.paper};padding:0 16px;font-family:${SERIF};font-size:14.5px;color:${HT.ink};outline:none}
        .sl-in:focus{border-color:${HT.gold};box-shadow:0 0 0 3px rgba(201,162,74,.18)}
        .sl-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 6px 0 12px;border-radius:999px;background:#12352D;color:#F3D9A2;font-size:13px}
        .sl-chip button{width:22px;height:22px;border-radius:50%;border:none;background:rgba(255,255,255,.14);color:#fff;cursor:pointer}
        .sl-gh{display:flex;align-items:center;gap:12px;padding:12px 22px;background:#F7F1E4;border-top:1px solid ${HT.line};font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:${HT.goldInk}}
        .sl-gh b{margin-left:auto;letter-spacing:0;text-transform:none;font-size:15px;color:${HT.ink};font-weight:400;font-variant-numeric:tabular-nums}
        .sl-row{display:flex;align-items:center;gap:14px;padding-left:22px;border-top:1px solid ${HT.line};transition:background .12s}
        .sl-row:hover{background:#FBF7EE}.sl-row.sel{background:#FBF3E0}
        .sl-link{flex:1;min-width:0;display:flex;align-items:center;gap:14px;padding:13px 10px 13px 0;color:${HT.ink};text-decoration:none}
        .sl-date{width:58px;flex:none;text-align:center;line-height:1.1}
        .sl-date b{display:block;font-size:20px;font-weight:400}.sl-date small{font-size:11.5px;color:${HT.muted};text-transform:uppercase;letter-spacing:.08em}
        .sl-no{display:inline-block;padding:1px 8px;border-radius:6px;background:#F1EADB;color:#5E6B66;font-size:12px;font-family:'Manrope',system-ui,sans-serif;font-weight:700;margin-right:6px}
        .sl-st{font-size:12px;padding:4px 10px;border-radius:999px;font-family:'Manrope',system-ui,sans-serif;font-weight:700;text-transform:capitalize;white-space:nowrap}
        .sl-acts{display:flex;gap:6px;padding-right:16px;opacity:0;transition:opacity .12s}
        .sl-row:hover .sl-acts,.sl-row:focus-within .sl-acts{opacity:1}
        .sl-ib{width:34px;height:34px;border-radius:50%;border:1px solid ${HT.line};background:#fff;display:grid;place-items:center;cursor:pointer;color:${HT.ink};text-decoration:none}
        .sl-ib:hover{border-color:${HT.gold};background:#FFFBF1}
        .sl-ib.wa{color:#128C4B}
        .sl-pill:focus-visible,.sl-bar:focus-visible,.sl-tr:focus-visible,.sl-ib:focus-visible,.sl-seg button:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        @media(hover:none){.sl-acts{opacity:1}}
        @media(max-width:700px){.sl-acts{display:none}.sl-bars{gap:4px;padding:0 12px}.sl-ml{gap:4px;padding:8px 12px 14px;font-size:10px}.sl-date{width:46px}}
        @media(prefers-reduced-motion:reduce){.sl-bar i{transition:none}}
      `}</style>

      <div className="sl-wrap">
        {!loading && invoices.length > 0 && (
          <div className="sl-ins">
            <section className="sl-card" aria-label="Sales by month">
              <div className="sl-ch" style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <h3>Sales, last 12 months</h3><small>Click a month to see its invoices</small>
                {month && <button className="sl-pill" style={{ marginLeft: "auto", height: 30, fontSize: 13 }} onClick={() => setMonth(null)}>Show all months</button>}
              </div>
              <div className="sl-bars">
                {months.map(m => (
                  <button key={m.ym} type="button" className={"sl-bar" + (m.ym === thisYm ? " now" : "") + (month === m.ym ? " on" : "")} aria-label={`${monthLabel(m.ym, true)}: ${cur()}${fmt(m.v)}, ${m.n} invoices`} aria-pressed={month === m.ym}
                    onClick={() => { setMonth(month === m.ym ? null : m.ym); setPeriod("all"); }}>
                    <span className="tip">{monthLabel(m.ym, true)} · {cur()}{short(m.v)} · {m.n}</span>
                    <i style={{ height: `${Math.max(2, (m.v / maxM) * 100)}%` }} />
                  </button>
                ))}
              </div>
              <div className="sl-ml">{months.map(m => <span key={m.ym}>{monthLabel(m.ym).split(" ")[0]}</span>)}</div>
            </section>
            <section className="sl-card" aria-label="Top customers">
              <div className="sl-ch"><h3>Top customers</h3><small>{PERIODS.find(p => p[0] === period)![1]} · click to filter</small></div>
              <div className="sl-top">
                {!top.length ? <div style={{ padding: "8px 10px", color: HT.muted, fontStyle: "italic" }}>No sales in this period.</div> : top.map(([name, t]) => (
                  <button key={name} type="button" className={"sl-tr" + (customer === name ? " on" : "")} aria-pressed={customer === name} onClick={() => setCustomer(customer === name ? null : name)}>
                    <span className="sl-av" style={{ background: hue(name) }}>{initials(name)}</span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
                      <span className="sl-tb"><i style={{ width: `${(t.v / top[0][1].v) * 100}%` }} /></span>
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontSize: 14.5, textAlign: "right" }}>{cur()}{short(t.v)}<span style={{ display: "block", fontSize: 11.5, color: HT.muted }}>{billed ? Math.round((t.v / billed) * 100) : 0}% · {t.n}</span></span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        <div className="sl-bar2">
          <div className="sl-seg" role="group" aria-label="Period">
            {PERIODS.map(([k, l]) => <button key={k} type="button" className={period === k && !month ? "on" : ""} aria-pressed={period === k && !month} onClick={() => { setPeriod(k); setMonth(null); }}>{l}</button>)}
          </div>
          {(["all", "posted", "draft"] as const).map(f => <button key={f} type="button" className={"sl-pill" + (filter === f ? " on" : "")} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)} · {counts[f]}</button>)}
          <span style={{ flex: 1 }} />
          <select className="sl-in" value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort" style={{ paddingRight: 10 }}>
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="high">Highest amount</option><option value="low">Lowest amount</option>
          </select>
          <input className="sl-in" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search invoice no., customer…" style={{ width: 280, maxWidth: "100%" }} aria-label="Search invoices" />
        </div>
        {(month || customer) && (
          <div className="sl-bar2">
            {month && <span className="sl-chip">Month: {monthLabel(month, true)}<button type="button" aria-label="Clear month" onClick={() => setMonth(null)}>×</button></span>}
            {customer && <span className="sl-chip">Customer: {customer}<button type="button" aria-label="Clear customer" onClick={() => setCustomer(null)}>×</button></span>}
          </div>
        )}

        {(selected.size > 0 || waMsg) && (
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", position: "sticky", top: 12, zIndex: 5, background: HT.green, color: "#FFFFFF", borderRadius: 16, padding: "10px 16px", boxShadow: "0 16px 30px -18px rgba(0,0,0,.6)" }}>
            {selected.size > 0 && <b>{selected.size} selected · {cur()}{fmt(filtered.filter(f => selected.has(f.id)).reduce((s, i) => s + i.total_credit, 0))}</b>}
            <span style={{ flex: 1, fontSize: 14, color: waMsg?.ok === false ? "#F3C9BD" : "#DCE4E0" }}>{waMsg?.text ?? "Send them to your WhatsApp as PDFs, or export them to Excel."}</span>
            {selected.size > 0 && <button onClick={() => setSelected(new Set())} disabled={!!waBusy} style={{ height: 38, padding: "0 14px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#FFFFFF", fontFamily: SERIF, cursor: "pointer" }}>Clear</button>}
            {selected.size > 0 && <button onClick={() => exportXlsx(true)} disabled={!!waBusy} style={{ height: 38, padding: "0 14px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#FFFFFF", fontFamily: SERIF, cursor: "pointer" }}>↓ Excel</button>}
            {selected.size > 0 && <button onClick={() => sendSelected()} disabled={!!waBusy} style={{ height: 38, padding: "0 16px", borderRadius: 999, border: "none", background: "#25D366", color: "#08361C", fontWeight: 800, fontFamily: SERIF, cursor: waBusy ? "wait" : "pointer" }}>{waBusy || `Send ${selected.size} to my WhatsApp`}</button>}
            {!selected.size && waMsg && <button onClick={() => setWaMsg(null)} style={{ height: 34, padding: "0 12px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#FFFFFF", cursor: "pointer" }}>OK</button>}
          </div>
        )}

        <div className="sl-card" style={{ overflow: "hidden" }}>
          {loading ? <div style={{ padding: "3rem", textAlign: "center", color: HT.muted, fontStyle: "italic" }}>Loading…</div>
            : invoices.length === 0 ? (
              <>
                <div style={{ padding: "34px 24px 26px", textAlign: "center", borderBottom: `1px solid ${HT.line}` }}>
                  <div style={{ fontSize: 26, fontStyle: "italic" }}>No sales invoices yet</div>
                  <div style={{ color: "#4A5651", marginTop: 4 }}>Your first GST invoice is three ways away — each lands in your books and GSTR-1.</div>
                </div>
                {[
                  { t: "Fill the invoice form", d: "Customer, items, HSN and GST — totals worked out for you.", href: "/finance/sales/new" },
                  { t: "Say it on WhatsApp", d: <><i>“Invoice ABC Traders 30,000 + GST”</i> — reply YES to post.</>, href: "/finance/whatsapp" },
                  { t: "Upload a sales sheet", d: "A month of sales from one Excel file, checked before posting.", href: "/finance/trade?tab=sales" },
                ].map((s, i) => (
                  <Link key={s.t} href={s.href} style={{ display: "flex", gap: 16, alignItems: "center", padding: "16px 24px", borderTop: i ? `1px solid ${HT.line}` : undefined, color: HT.ink, textDecoration: "none" }}>
                    <span style={{ width: 34, height: 34, borderRadius: 999, border: `1px solid ${HT.gold}`, color: HT.goldInk, display: "grid", placeItems: "center", flexShrink: 0 }}>{i + 1}</span>
                    <span><span style={{ display: "block", fontSize: 17 }}>{s.t}</span><span style={{ fontSize: 14, color: "#4A5651" }}>{s.d}</span></span>
                  </Link>
                ))}
              </>
            ) : filtered.length === 0 ? (
              <div style={{ padding: "3rem", textAlign: "center", color: HT.muted }}>
                <div style={{ fontStyle: "italic", fontSize: 18 }}>No invoices match.</div>
                {narrowed && <button className="sl-pill" style={{ marginTop: 12 }} onClick={() => { setMonth(null); setCustomer(null); setSearch(""); setFilter("all"); }}>Clear filters</button>}
              </div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 22px", fontSize: 14, color: HT.muted }}>
                  <input type="checkbox" aria-label="Select all invoices shown" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(filtered.map(f => f.id)))} style={{ width: 17, height: 17, accentColor: HT.green }} />
                  <span>{filtered.length} invoice{filtered.length === 1 ? "" : "s"} shown — tick to send to WhatsApp or export</span>
                </div>
                {groups.map(([ym, list]) => (
                  <div key={ym || "all"}>
                    {ym && <div className="sl-gh">{monthLabel(ym, true)}<span style={{ letterSpacing: 0, textTransform: "none", color: HT.muted }}>· {list.length}</span><b>{cur()}{fmt(list.reduce((s, i) => s + i.total_credit, 0))}</b></div>}
                    {list.map(inv => {
                      const name = who(inv), d = new Date(inv.date.slice(0, 10) + "T00:00:00");
                      return (
                        <div key={inv.id} className={"sl-row" + (selected.has(inv.id) ? " sel" : "")}>
                          <input type="checkbox" aria-label={`Select ${inv.entry_no}`} checked={selected.has(inv.id)} onChange={() => toggle(inv.id)} style={{ width: 17, height: 17, accentColor: HT.green, flexShrink: 0 }} />
                          <Link href={`/finance/invoices/${inv.id}`} className="sl-link">
                            <span className="sl-date"><b>{d.getDate()}</b><small>{d.toLocaleDateString("en-IN", { month: "short" })} {String(d.getFullYear()).slice(2)}</small></span>
                            <span className="sl-av" style={{ background: hue(name) }} aria-hidden="true">{initials(name)}</span>
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <span style={{ display: "block", fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
                              <span style={{ display: "block", fontSize: 13, color: HT.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span className="sl-no">{inv.entry_no}</span>{inv.narration !== name ? inv.narration : ""}</span>
                            </span>
                            <span style={{ fontSize: 17, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{cur()}{fmt(inv.total_credit)}</span>
                            <span className="sl-st" style={{ background: inv.status === "posted" ? "#E3F3EC" : "#FBF1DA", color: inv.status === "posted" ? "#0B7A55" : HT.goldInk }}>{inv.status}</span>
                          </Link>
                          <span className="sl-acts">
                            <button type="button" className="sl-ib wa" title="Send this invoice to my WhatsApp" aria-label={`Send ${inv.entry_no} to my WhatsApp`} disabled={!!waBusy} onClick={() => sendSelected([inv.id])}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 01-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1121 11.5z" /></svg>
                            </button>
                            <Link className="sl-ib" href={`/finance/invoices/${inv.id}`} title="Open, print or download" aria-label={`Open ${inv.entry_no}`}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" /></svg>
                            </Link>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
                <div style={{ display: "flex", justifyContent: "space-between", padding: "16px 22px", background: HT.green, color: "#FFFFFF" }}>
                  <i>Total · {filtered.length} invoice{filtered.length === 1 ? "" : "s"}</i>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{cur()}{fmt(filtered.reduce((s, i) => s + i.total_credit, 0))}</span>
                </div>
              </>
            )}
        </div>
      </div>
    </div>
  );
}
