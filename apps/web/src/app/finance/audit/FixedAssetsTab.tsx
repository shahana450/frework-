"use client";
// Fixed assets: every asset ledger in the books (made in FreBook or imported from Tally) for the year, depreciation worked
// out under the Income-tax Act (WDV, block rates, half rate under 180 days), a block-wise schedule, and one journal entry
// to post it (Dr Depreciation, Cr each asset). Rates and blocks can be changed; they are remembered for the business.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { IT_BLOCKS, blockByKey, guessBlock, itDepreciation, daysUsed } from "@/lib/itDepreciation";

type Asset = { id: string; name: string; source: "tally" | "frebook"; opening: number; additions: { date: string; amount: number; entry_no: string }[]; sales: { date: string; amount: number; entry_no: string }[]; depreciation_posted: number };
const inr = (n: number) => (n < 0 ? "−" : "") + "₹" + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const C = { ink: "#10241F", muted: "#5E6B66", line: "#EAE1CF", paper: "#FFFDF8", green: "#12352D", gold: "#9A6B22", pos: "#0B7A55", neg: "#B4321F" };

export default function FixedAssetsTab({ bizId, from, to, fyLabel }: { bizId: string | null; from: string; to: string; fyLabel: string }) {
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [posted, setPosted] = useState<{ id: string; entry_no: string; date: string }[]>([]);
  const [err, setErr] = useState("");
  const [setting, setSetting] = useState<Record<string, { block: string; rate: number; skip?: boolean }>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [date, setDate] = useState(to);
  const [ledger, setLedger] = useState("Depreciation");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const memKey = bizId ? `fw_fa_rates:${bizId}` : "";

  useEffect(() => { setDate(to); }, [to]);
  useEffect(() => { try { if (memKey) setSetting(JSON.parse(localStorage.getItem(memKey) ?? "{}")); } catch { /* */ } }, [memKey]);
  useEffect(() => {
    if (!bizId || !from || !to) return;
    setAssets(null); setErr("");
    fetch(`/api/finance/fixed-assets?business_id=${bizId}&from=${from}&to=${to}`).then(r => r.json()).then(d => {
      if (d.error) setErr(d.error); else { setAssets(d.assets ?? []); setPosted(d.posted ?? []); }
    }).catch(() => setErr("Couldn't read the fixed assets."));
  }, [bizId, from, to, tick]);

  const conf = (a: Asset) => { const s = setting[a.id]; const b = s ? blockByKey(s.block) : guessBlock(a.name); return { block: b, rate: s?.rate ?? b.rate, skip: !!s?.skip }; };
  const save = (id: string, p: Partial<{ block: string; rate: number; skip: boolean }>) => setSetting(prev => {
    const a = assets?.find(x => x.id === id); const cur = a ? conf(a) : { block: blockByKey("plant"), rate: 15, skip: false };
    const next = { ...prev, [id]: { block: p.block ?? cur.block.key, rate: p.rate ?? (p.block ? blockByKey(p.block).rate : cur.rate), skip: p.skip ?? cur.skip } };
    try { if (memKey) localStorage.setItem(memKey, JSON.stringify(next)); } catch { /* */ }
    return next;
  });

  const rows = useMemo(() => (assets ?? []).map(a => { const c = conf(a); return { a, ...c, calc: itDepreciation(a.opening, a.additions, a.sales, c.skip ? 0 : c.rate, to) }; }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [assets, setting, to]);
  const live = rows.filter(r => !r.skip);
  const tot = (k: "opening" | "addFull" | "addHalf" | "sales" | "depreciation" | "closing") => live.reduce((s, r) => s + r.calc[k], 0);
  const blocks = useMemo(() => {
    const m = new Map<string, { label: string; rate: number; opening: number; addFull: number; addHalf: number; sales: number; dep: number; closing: number; n: number }>();
    for (const r of live) {
      const k = `${r.block.key}@${r.rate}`, b = m.get(k) ?? { label: r.block.label, rate: r.rate, opening: 0, addFull: 0, addHalf: 0, sales: 0, dep: 0, closing: 0, n: 0 };
      b.opening += r.calc.opening; b.addFull += r.calc.addFull; b.addHalf += r.calc.addHalf; b.sales += r.calc.sales; b.dep += r.calc.depreciation; b.closing += r.calc.closing; b.n++;
      m.set(k, b);
    }
    return [...m.values()].sort((x, y) => y.rate - x.rate);
  }, [live]);
  const toPost = live.filter(r => r.calc.depreciation >= 0.01 && !(r.a.depreciation_posted > 0));
  const already = posted.length > 0;

  async function post() {
    if (!bizId || !toPost.length) return;
    const total = Math.round(toPost.reduce((s, r) => s + r.calc.depreciation, 0) * 100) / 100;
    if (!window.confirm(`Post depreciation of ${inr(total)} for ${fyLabel} on ${day(date)}?\n\nDr ${ledger} ${inr(total)}\nCr ${toPost.length} asset ledger${toPost.length === 1 ? "" : "s"}\n\nWorked out under the Income-tax Act (WDV). You can cancel it later from Books.`)) return;
    setBusy(true); setMsg(null);
    const r = await fetch("/api/finance/journals/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      business_id: bizId, mode: "post", date, type: "journal", source: "depreciation",
      narration: `Depreciation for ${fyLabel} as per Income-tax Act (WDV) — ${toPost.length} asset${toPost.length === 1 ? "" : "s"}`,
      lines: [{ account_name: ledger, dr: total, cr: 0, narration: `Depreciation ${fyLabel}` }, ...toPost.map(x => ({ account_id: x.a.id, dr: 0, cr: x.calc.depreciation, narration: `${x.block.label} @ ${x.rate}%${x.calc.halfBase ? " (part at half rate)" : ""}` }))],
      account_heads: { [ledger]: "indirect_expense" },
      metadata: { depreciation: { from, to, method: "income_tax_wdv", rates: Object.fromEntries(toPost.map(x => [x.a.name, x.rate])) } },
    }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (d.needs_heads) { setMsg({ ok: false, text: `Create the "${ledger}" ledger first (under Indirect Expenses), or type an existing expense ledger name.` }); return; }
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't post the depreciation." }); return; }
    setMsg({ ok: true, text: `✓ Posted ${d.entry_no} — depreciation ${inr(total)}. Push it to Tally from Books if you use Tally.` });
    setTick(t => t + 1);
  }

  async function exportXlsx() {
    const XLSX = await import("xlsx");
    const a: (string | number)[][] = [[`Depreciation as per Income-tax Act — ${fyLabel}`], [], ["Block", "Rate %", "Opening WDV", "Additions (180 days or more)", "Additions (under 180 days)", "Sales / deletions", "Depreciation", "Closing WDV"]];
    for (const b of blocks) a.push([b.label, b.rate, b.opening, b.addFull, b.addHalf, b.sales, Math.round(b.dep * 100) / 100, Math.round(b.closing * 100) / 100]);
    a.push(["Total", "", tot("opening"), tot("addFull"), tot("addHalf"), tot("sales"), tot("depreciation"), tot("closing")]);
    a.push([], ["Asset", "Block", "Rate %", "Opening WDV", "Additions ≥180 days", "Additions <180 days", "Sales", "Depreciation", "Closing WDV", "From"]);
    for (const r of rows) a.push([r.a.name, r.skip ? "Left out" : r.block.label, r.skip ? 0 : r.rate, r.calc.opening, r.calc.addFull, r.calc.addHalf, r.calc.sales, r.calc.depreciation, r.calc.closing, r.a.source === "tally" ? "Tally" : "FreBook"]);
    const ws = XLSX.utils.aoa_to_sheet(a); ws["!cols"] = [{ wch: 36 }, { wch: 30 }, { wch: 8 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Depreciation"); XLSX.writeFile(wb, `depreciation-${fyLabel.replace(/[^A-Za-z0-9]+/g, "-")}.xlsx`);
  }

  const th: React.CSSProperties = { padding: "9px 10px", textAlign: "right", fontSize: 11, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: C.gold, whiteSpace: "nowrap", background: "#F7F1E4" };
  const td: React.CSSProperties = { padding: "10px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <div className="fa" style={{ display: "flex", flexDirection: "column", gap: 16, color: C.ink }}>
      <style>{`
        .fa-card{background:${C.paper};border:1px solid ${C.line};border-radius:20px;box-shadow:0 18px 40px -34px rgba(16,36,31,.6)}
        .fa-k{flex:1 1 170px;padding:14px 16px;border-radius:16px;background:#fff;border:1px solid ${C.line}}
        .fa-k small{display:block;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:${C.muted}}
        .fa-k b{display:block;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:24px;font-weight:400;margin-top:2px;font-variant-numeric:tabular-nums}
        .fa-tr:hover td{background:#FBF6EA}
        .fa-in{height:32px;border-radius:8px;border:1px solid ${C.line};background:#fff;font:inherit;font-size:13px;color:${C.ink};padding:0 6px}
        .fa-btn{height:40px;padding:0 18px;border-radius:999px;border:1px solid ${C.line};background:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer;color:${C.ink}}
        .fa-btn.dark{background:${C.green};border-color:${C.green};color:#F3D9A2;box-shadow:0 10px 22px -12px rgba(15,43,37,.8)}
        .fa-btn:disabled{opacity:.5;cursor:not-allowed}
        .fa a:focus-visible,.fa button:focus-visible,.fa select:focus-visible,.fa input:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
      `}</style>

      <div className="fa-card" style={{ padding: "20px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <div style={{ marginRight: "auto" }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".2em", textTransform: "uppercase", color: C.gold }}>Fixed assets · {fyLabel}</div>
            <div style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 26, fontStyle: "italic" }}>Depreciation as per the Income-tax Act</div>
            <div style={{ fontSize: 13.5, color: C.muted, maxWidth: 720, lineHeight: 1.55 }}>Every asset ledger in your books — made in FreBook or imported from Tally. Written-down value method at the block rates of Appendix I; assets put to use for less than 180 days get half the rate. Change a block or rate if needed, then post one journal.</div>
          </div>
          {rows.length > 0 && <button className="fa-btn" onClick={exportXlsx}>↓ Excel schedule</button>}
        </div>
        {assets && assets.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <div className="fa-k"><small>Assets</small><b>{live.length}{rows.length !== live.length ? <span style={{ fontSize: 14, color: C.muted }}> of {rows.length}</span> : null}</b></div>
            <div className="fa-k"><small>Opening WDV</small><b>{inr(tot("opening"))}</b></div>
            <div className="fa-k"><small>Added this year</small><b>{inr(tot("addFull") + tot("addHalf"))}</b></div>
            <div className="fa-k" style={{ background: "#FBF3E2", borderColor: "#EBD9B0" }}><small>Depreciation</small><b style={{ color: C.gold }}>{inr(tot("depreciation"))}</b></div>
            <div className="fa-k"><small>Closing WDV</small><b>{inr(tot("closing"))}</b></div>
          </div>
        )}
      </div>

      {err && <div role="alert" className="fa-card" style={{ padding: 16, color: C.neg }}>{err}</div>}
      {!assets && !err && <div className="fa-card" style={{ padding: 22, color: C.muted, fontStyle: "italic" }}>Reading the asset ledgers…</div>}
      {assets && !assets.length && (
        <div className="fa-card" style={{ padding: 22, color: C.muted }}>No fixed-asset ledgers in the books yet. Assets you buy (computers, furniture, vehicles…) are listed here once they're booked under <b>Fixed Assets</b> — in FreBook or imported from Tally. <Link href="/finance/chart-of-accounts" style={{ color: C.pos, fontWeight: 700 }}>Chart of accounts →</Link></div>
      )}

      {rows.length > 0 && (
        <div className="fa-card" style={{ overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 1050 }}>
              <thead><tr>
                <th style={{ ...th, textAlign: "left" }}>Asset</th><th style={{ ...th, textAlign: "left" }}>Block · rate</th><th style={th}>Opening WDV</th><th style={th}>Added ≥180 days</th><th style={th}>Added &lt;180 days</th><th style={th}>Sold</th><th style={th}>Depreciation</th><th style={th}>Closing WDV</th>
              </tr></thead>
              <tbody>
                {rows.map(r => (
                  <FragmentRows key={r.a.id}>
                    <tr className="fa-tr" style={{ borderTop: `1px solid #F2ECDF`, opacity: r.skip ? 0.5 : 1 }}>
                      <td style={{ padding: 10 }}>
                        <button type="button" onClick={() => setOpen(open === r.a.id ? null : r.a.id)} style={{ border: "none", background: "none", padding: 0, cursor: "pointer", font: "inherit", textAlign: "left", color: C.ink }}>
                          <b>{r.a.name}</b> <span style={{ color: C.muted, fontSize: 12 }}>{open === r.a.id ? "▲" : "▼"}</span>
                        </button>
                        <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: r.a.source === "tally" ? "#E6EEF9" : "#F3E8D2", color: r.a.source === "tally" ? "#1F4A7A" : "#6E4F17" }}>{r.a.source === "tally" ? "From Tally" : "FreBook"}</span>
                          {r.a.depreciation_posted > 0 && <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: "#E3F6EE", color: C.pos }}>Posted {inr(r.a.depreciation_posted)}</span>}
                          {r.calc.stcg > 0 && <span style={{ fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: "#FBE3DE", color: C.neg }}>Sale exceeds WDV by {inr(r.calc.stcg)} — s.50 gain</span>}
                        </div>
                      </td>
                      <td style={{ padding: 10 }}>
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                          <select className="fa-in" value={r.block.key} onChange={e => save(r.a.id, { block: e.target.value })} aria-label={`Block for ${r.a.name}`} style={{ maxWidth: 210 }}>
                            {IT_BLOCKS.map(b => <option key={b.key} value={b.key}>{b.label} — {b.rate}%</option>)}
                          </select>
                          <input className="fa-in" type="number" min={0} max={100} step={0.5} value={r.rate} onChange={e => save(r.a.id, { rate: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} aria-label={`Rate for ${r.a.name}`} style={{ width: 62, textAlign: "right" }} />%
                          <label style={{ fontSize: 12, color: C.muted, display: "inline-flex", gap: 4, alignItems: "center" }} title="Leave this ledger out (not an asset, or depreciated elsewhere)"><input type="checkbox" checked={r.skip} onChange={e => save(r.a.id, { skip: e.target.checked })} />skip</label>
                        </span>
                      </td>
                      <td style={td}>{inr(r.calc.opening)}</td>
                      <td style={td}>{r.calc.addFull ? inr(r.calc.addFull) : "—"}</td>
                      <td style={td}>{r.calc.addHalf ? inr(r.calc.addHalf) : "—"}</td>
                      <td style={td}>{r.calc.sales ? inr(r.calc.sales) : "—"}</td>
                      <td style={{ ...td, fontWeight: 800, color: C.gold }}>{inr(r.calc.depreciation)}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{inr(r.calc.closing)}</td>
                    </tr>
                    {open === r.a.id && (
                      <tr><td colSpan={8} style={{ padding: "4px 16px 14px", background: "#FBF7EE" }}>
                        {!r.a.additions.length && !r.a.sales.length ? <span style={{ fontSize: 13, color: C.muted }}>No additions or sales this year — depreciation on the opening WDV only.</span> : (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {r.a.additions.map((x, i) => { const d = daysUsed(x.date, to); return <span key={`a${i}`} style={{ fontSize: 12.5, padding: "4px 10px", borderRadius: 10, background: d >= 180 ? "#EEF7F2" : "#FBF1DA", color: d >= 180 ? C.pos : "#8A5A00" }}>+ {inr(x.amount)} · {day(x.date)} · {x.entry_no} · used {d} days{d < 180 ? " → half rate" : ""}</span>; })}
                            {r.a.sales.map((x, i) => <span key={`s${i}`} style={{ fontSize: 12.5, padding: "4px 10px", borderRadius: 10, background: "#FBE3DE", color: C.neg }}>− {inr(x.amount)} · {day(x.date)} · {x.entry_no} · sold / written off</span>)}
                          </div>
                        )}
                      </td></tr>
                    )}
                  </FragmentRows>
                ))}
              </tbody>
              <tfoot><tr style={{ background: C.green, color: "#fff" }}>
                <td style={{ padding: 12, fontWeight: 800 }} colSpan={2}>Total</td>
                <td style={td}>{inr(tot("opening"))}</td><td style={td}>{inr(tot("addFull"))}</td><td style={td}>{inr(tot("addHalf"))}</td><td style={td}>{inr(tot("sales"))}</td>
                <td style={{ ...td, fontWeight: 800, color: "#F3D9A2" }}>{inr(tot("depreciation"))}</td><td style={{ ...td, fontWeight: 800 }}>{inr(tot("closing"))}</td>
              </tr></tfoot>
            </table>
          </div>
        </div>
      )}

      {blocks.length > 0 && (
        <div className="fa-card" style={{ padding: "16px 18px" }}>
          <div style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 20, marginBottom: 8 }}>Block-wise schedule <span style={{ fontSize: 13, color: C.muted, fontFamily: "inherit" }}>(as in Form 3CD, clause 32)</span></div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 820 }}>
              <thead><tr><th style={{ ...th, textAlign: "left" }}>Block</th><th style={th}>Rate</th><th style={th}>Opening WDV</th><th style={th}>Added ≥180 d</th><th style={th}>Added &lt;180 d</th><th style={th}>Sold</th><th style={th}>Depreciation</th><th style={th}>Closing WDV</th></tr></thead>
              <tbody>{blocks.map(b => (
                <tr key={b.label + b.rate} className="fa-tr" style={{ borderTop: "1px solid #F2ECDF" }}>
                  <td style={{ padding: 10 }}>{b.label} <span style={{ color: C.muted, fontSize: 12 }}>· {b.n} asset{b.n === 1 ? "" : "s"}</span></td><td style={td}>{b.rate}%</td>
                  <td style={td}>{inr(b.opening)}</td><td style={td}>{inr(b.addFull)}</td><td style={td}>{inr(b.addHalf)}</td><td style={td}>{inr(b.sales)}</td><td style={{ ...td, fontWeight: 800, color: C.gold }}>{inr(b.dep)}</td><td style={td}>{inr(b.closing)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>Additional depreciation u/s 32(1)(iia) for new plant & machinery of a manufacturer, and Companies Act (Schedule II) depreciation for the books of a company, are not included — work those out with your CA. Land and goodwill are not depreciable.</div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="fa-card" style={{ padding: "16px 18px", display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap", background: "linear-gradient(120deg,#FFFDF8,#FBF3E2)" }}>
          <div style={{ marginRight: "auto" }}>
            <div style={{ fontWeight: 800 }}>Post the depreciation entry</div>
            <div style={{ fontSize: 13, color: C.muted }}>Dr {ledger} {inr(toPost.reduce((s, r) => s + r.calc.depreciation, 0))} · Cr {toPost.length} asset ledger{toPost.length === 1 ? "" : "s"}{already ? ` · already posted this year: ${posted.map(p => p.entry_no).join(", ")}` : ""}</div>
          </div>
          <label style={{ display: "flex", flexDirection: "column", fontSize: 11.5, fontWeight: 800, color: C.muted, gap: 4 }}>DATE<input className="fa-in" type="date" value={date} min={from} max={to} onChange={e => setDate(e.target.value)} style={{ height: 40 }} /></label>
          <label style={{ display: "flex", flexDirection: "column", fontSize: 11.5, fontWeight: 800, color: C.muted, gap: 4 }}>EXPENSE LEDGER<input className="fa-in" value={ledger} onChange={e => setLedger(e.target.value)} style={{ height: 40, width: 180 }} /></label>
          <button className="fa-btn dark" onClick={post} disabled={busy || !toPost.length}>{busy ? "Posting…" : toPost.length ? `Post depreciation ${inr(toPost.reduce((s, r) => s + r.calc.depreciation, 0))}` : "Nothing left to post"}</button>
          {msg && <div role="status" style={{ flexBasis: "100%", fontSize: 13.5, fontWeight: 700, color: msg.ok ? C.pos : C.neg }}>{msg.text}</div>}
        </div>
      )}
    </div>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) { return <>{children}</>; }
