"use client";
// GSTR-3B: outward supplies from GSTR-1 (same documents, challans left out), input tax credit chosen invoice by invoice
// from GSTR-2B (Shelf, file or portal) — tick to claim, untick to carry forward to next month — and the set-off of ITC
// against tax in the legal order, giving the cash to pay.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { parse2BJson, parse2BGrid, type TwoBDoc } from "@/lib/itcMatch";
import { claimList, itcOf, bookRcmEntries, type ClaimRow, type BookRcm } from "@/lib/itcClaims";
import { setOff, ZERO, type Tax } from "@/lib/gstReturns";
import { HT, SERIF } from "@/components/finance/PageHero";

type G1 = { totals: { section: string; count: number; taxable: number; igst: number; cgst: number; sgst: number }[] };
const n2 = (v: number) => (Math.abs(v) < 0.005 ? "–" : (Math.round(v * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const ml = (m: string) => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" });
const dmy = (d: string) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" }) : "";
const th: React.CSSProperties = { padding: "8px", fontSize: 11.5, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: "#FFFFFF", background: "#2E4E6B", textAlign: "left", whiteSpace: "nowrap", position: "sticky", top: 0 };
const td: React.CSSProperties = { padding: "6px 8px", borderTop: `1px solid ${HT.line}`, fontSize: 13, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
const num: React.CSSProperties = { ...td, textAlign: "right" };
const card: React.CSSProperties = { background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 14, overflow: "hidden" };
const btn = (primary?: boolean): React.CSSProperties => ({ height: 38, padding: "0 16px", borderRadius: 999, border: primary ? "none" : `1px solid ${HT.line}`, background: primary ? HT.green : "#FFFFFF", color: primary ? "#FFFFFF" : HT.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", textDecoration: "none", display: "inline-flex", alignItems: "center" });
const head = (t: string) => <div style={{ padding: "10px 14px", fontWeight: 800, fontSize: 14.5, borderBottom: `1px solid ${HT.line}`, background: "#F6F1E6" }}>{t}</div>;

export default function Gstr3bPanel({ bizId, month, monthLabel, gstin }: { bizId: string; month: string; monthLabel: string; gstin: string }) {
  const [g1, setG1] = useState<G1 | null>(null);
  const [twoB, setTwoB] = useState<TwoBDoc[] | null>(null);
  const [src, setSrc] = useState("");
  const [saved, setSaved] = useState<Parameters<typeof claimList>[2]>([]);
  const [setup, setSetup] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [inel, setInel] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState<"all" | "ticked" | "unticked" | "carried">("all");
  const fileRef = useRef<HTMLInputElement>(null);
  const [books, setBooks] = useState<BookRcm[]>([]);
  const [fromTpl, setFromTpl] = useState<string | null>(null);
  const [bookTick, setBookTick] = useState<Set<string>>(new Set());

  const loadSaved = useCallback(async () => {
    const j = await fetch(`/api/finance/gst/itc-claims?business_id=${bizId}`).then(r => r.json()).catch(() => ({}));
    setSaved(j.saved ?? []); setSetup(j.setup_needed ?? "");
  }, [bizId]);
  const fromShelf = useCallback(async (quiet = false) => {
    setBusy("shelf");
    const r = await fetch("/api/finance/gst/shelf-2b", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, months: [month] }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (r?.ok && (d.docs ?? []).length) { setTwoB(d.docs); setSrc(`GSTR-2B from the Shelf: ${(d.files ?? []).filter((f: { ok: boolean }) => f.ok).map((f: { title: string }) => f.title).join(", ")}`); }
    else if (!quiet) setMsg({ ok: false, t: d.error ?? `No GSTR-2B for ${monthLabel} on the Shelf (GST rack). Upload the 2B file, or fetch it from the portal on the ITC page.` });
  }, [bizId, month, monthLabel]);

  useEffect(() => {
    if (!bizId) return;
    setG1(null); setTwoB(null); setSrc(""); setMsg(null);
    setFromTpl(null);
    // A computation saved on the Computation tab wins over the books for 3.1
    fetch("/api/finance/gst/computation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "get_template", business_id: bizId, month }) }).then(r => r.json()).then(j => {
      if (j.saved) { setG1({ totals: j.saved.totals }); setFromTpl(j.saved.saved_at); }
      else fetch(`/api/finance/gst?business_id=${bizId}&month=${month}&report=gstr1`).then(r => r.json()).then(setG1).catch(() => setG1({ totals: [] }));
    }).catch(() => fetch(`/api/finance/gst?business_id=${bizId}&month=${month}&report=gstr1`).then(r => r.json()).then(setG1).catch(() => setG1({ totals: [] })));
    loadSaved(); fromShelf(true);
    setBooks([]);
    const [y, m] = month.split("-").map(Number); const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    fetch(`/api/finance/books?business_id=${bizId}&from=${month}-01&to=${last}`).then(r => r.json()).then(j => setBooks(bookRcmEntries(j.journals ?? []))).catch(() => setBooks([]));
  }, [bizId, month, loadSaved, fromShelf]);

  const list = useMemo(() => claimList(month, twoB ?? [], saved), [month, twoB, saved]);
  useEffect(() => { setTicked(new Set(list.ticked)); setInel(new Set(list.rows.filter(r => r.status === "ineligible").map(r => r.key))); }, [list]);

  async function onFile(f: File) {
    setMsg(null);
    try {
      let docs: TwoBDoc[] = [];
      if (/\.json$/i.test(f.name)) docs = parse2BJson(JSON.parse(await f.text()));
      else {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        for (const name of wb.SheetNames.filter(n => /b2b|cdnr/i.test(n))) docs.push(...parse2BGrid(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: true }) as unknown[][]));
      }
      if (!docs.length) throw new Error("No invoices found — upload the GSTR-2B Excel or JSON from the GST portal.");
      setTwoB(docs); setSrc(`GSTR-2B: ${f.name}`);
    } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : "Couldn't read this file." }); }
    finally { if (fileRef.current) fileRef.current.value = ""; }
  }

  // Outward supplies (3.1) from GSTR-1
  const out = useMemo(() => (g1?.totals ?? []).reduce((s, t) => ({ taxable: s.taxable + t.taxable, igst: s.igst + t.igst, cgst: s.cgst + t.cgst, sgst: s.sgst + t.sgst }), { taxable: 0, igst: 0, cgst: 0, sgst: 0 }), [g1]);
  // Book RCM that is already in 2B (same tax within ₹1) is left unticked so it isn't counted twice
  const rcm2b = list.rows.filter(r => r.rcm && !inel.has(r.key));
  const inTwoB = (b: BookRcm) => rcm2b.some(r => Math.abs((r.igst + r.cgst + r.sgst) - (b.igst + b.cgst + b.sgst)) <= 1);
  useEffect(() => { setBookTick(new Set(books.filter(b => !inTwoB(b)).map(b => b.id))); }, [books, twoB]);   // eslint-disable-line react-hooks/exhaustive-deps
  const bookSel = books.filter(b => bookTick.has(b.id));
  const bookT: Tax = bookSel.reduce((s, b) => ({ igst: s.igst + b.igst, cgst: s.cgst + b.cgst, sgst: s.sgst + b.sgst, cess: s.cess + b.cess }), { igst: 0, cgst: 0, sgst: 0, cess: 0 });
  const chosen = list.rows.filter(r => ticked.has(r.key) && !inel.has(r.key));
  const itcNormal = itcOf(chosen.filter(r => !r.rcm)), rcm2bClaim = itcOf(chosen.filter(r => r.rcm));
  const itcRcm: Tax = { igst: rcm2bClaim.igst + bookT.igst, cgst: rcm2bClaim.cgst + bookT.cgst, sgst: rcm2bClaim.sgst + bookT.sgst, cess: rcm2bClaim.cess + bookT.cess };
  // RCM tax is payable on every RCM supply (2B or books), whether or not its credit is claimed this month
  const rcm2bAll = itcOf(rcm2b);
  const rcmLiab: Tax = { igst: rcm2bAll.igst + bookT.igst, cgst: rcm2bAll.cgst + bookT.cgst, sgst: rcm2bAll.sgst + bookT.sgst, cess: rcm2bAll.cess + bookT.cess };
  const itcAll: Tax = { igst: itcNormal.igst + itcRcm.igst, cgst: itcNormal.cgst + itcRcm.cgst, sgst: itcNormal.sgst + itcRcm.sgst, cess: itcNormal.cess + itcRcm.cess };
  const carried = list.rows.filter(r => !ticked.has(r.key) && !inel.has(r.key));
  const carriedT = itcOf(carried);
  const liability: Tax = { igst: Math.max(0, out.igst), cgst: Math.max(0, out.cgst), sgst: Math.max(0, out.sgst), cess: 0 };
  const so = setOff(liability, { igst: Math.max(0, itcAll.igst), cgst: Math.max(0, itcAll.cgst), sgst: Math.max(0, itcAll.sgst), cess: Math.max(0, itcAll.cess) });
  const rcmCash = rcmLiab;   // reverse-charge tax is paid in cash, then claimed as ITC (4(A)(3))
  const cashTotal = so.cash.igst + so.cash.cgst + so.cash.sgst + so.cash.cess + Math.max(0, rcmCash.igst + rcmCash.cgst + rcmCash.sgst + rcmCash.cess);

  const shown = list.rows.filter(r => filter === "all" ? true : filter === "ticked" ? ticked.has(r.key) && !inel.has(r.key) : filter === "unticked" ? !ticked.has(r.key) || inel.has(r.key) : r.firstPeriod < month);
  const allTicked = list.rows.length > 0 && list.rows.every(r => ticked.has(r.key) || inel.has(r.key));
  const toggle = (k: string) => setTicked(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  async function save() {
    setBusy("save"); setMsg(null);
    const r = await fetch("/api/finance/gst/itc-claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, month, docs: list.rows.map(x => ({ ...x })), claimed: [...ticked].filter(k => !inel.has(k)), ineligible: [...inel] }) });
    const j = await r.json().catch(() => ({}));
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Couldn't save." }); return; }
    setMsg({ ok: true, t: `Saved: ${j.claimed} invoice${j.claimed === 1 ? "" : "s"} claimed in ${monthLabel}; ${j.carried} carried forward to next month${j.ineligible ? `; ${j.ineligible} marked not eligible` : ""}.` });
    loadSaved();
  }

  const tbl3 = [
    { s: "3.1(a)", l: "Outward taxable supplies (other than zero rated, nil and exempted)", t: out.taxable, i: out.igst, c: out.cgst, g: out.sgst },
    { s: "3.1(d)", l: `Inward supplies liable to reverse charge (${rcm2b.length} from 2B, ${bookSel.length} from books)`, t: rcm2b.reduce((s, r) => s + (r.note ? -1 : 1) * r.taxable, 0) + bookSel.reduce((s, b) => s + b.taxable, 0), i: rcmCash.igst, c: rcmCash.cgst, g: rcmCash.sgst },
    { s: "4(A)(3)", l: "ITC on inward supplies liable to reverse charge (claimed this month)", t: 0, i: itcRcm.igst, c: itcRcm.cgst, g: itcRcm.sgst },
    { s: "4(A)(5)", l: "All other ITC (from GSTR-2B)", t: 0, i: itcNormal.igst, c: itcNormal.cgst, g: itcNormal.sgst },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontFamily: SERIF, color: HT.ink }}>
      {setup && <div role="alert" style={{ padding: "10px 14px", borderRadius: 12, background: "#FBF1DA", color: "#7A5300" }}>{setup} Until then you can tick invoices and see the figures, but the choices aren&apos;t saved.</div>}
      {msg && <div role="status" style={{ padding: "10px 14px", borderRadius: 12, background: msg.ok ? "#E3F3EC" : "#FBE3DE", color: msg.ok ? "#0B5E42" : "#8A2A1A", fontWeight: 600 }}>{msg.t}</div>}

      {/* 3.1 */}
      <section style={card}>
        {head(`GSTR-3B · ${monthLabel} · GSTIN ${gstin || "—"}`)}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{["", "Table", "Taxable value", "IGST", "CGST", "SGST"].map((h, i) => <th key={h + i} style={{ ...th, textAlign: i > 1 ? "right" : "left" }}>{h}</th>)}</tr></thead>
            <tbody>{tbl3.map(r => <tr key={r.s}><td style={{ ...td, fontFamily: "monospace", color: HT.muted }}>{r.s}</td><td style={{ ...td, whiteSpace: "normal" }}>{r.l}</td><td style={{ ...num, fontWeight: 700 }}>{g1 ? n2(r.t) : "…"}</td><td style={num}>{n2(r.i)}</td><td style={num}>{n2(r.c)}</td><td style={num}>{n2(r.g)}</td></tr>)}</tbody>
          </table>
        </div>
        <div style={{ padding: "8px 14px", fontSize: 12.5, color: HT.muted }}>{fromTpl ? `From the computation sheet saved on the Computation tab (${new Date(fromTpl).toLocaleDateString("en-IN")}).` : "Same documents as GSTR-1 (delivery challans, proforma invoices and own-GSTIN transfers left out). Correct invoices on the Computation tab."}</div>
      </section>

      {/* ITC from 2B */}
      <section style={card}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "10px 14px", borderBottom: `1px solid ${HT.line}`, background: "#F6F1E6" }}>
          <b style={{ fontSize: 14.5, flex: 1, minWidth: 220 }}>4 · Input tax credit from GSTR-2B</b>
          <button style={btn()} disabled={busy === "shelf"} onClick={() => fromShelf(false)}>{busy === "shelf" ? "Reading…" : "📚 2B from the Shelf"}</button>
          <button style={btn()} onClick={() => fileRef.current?.click()}>⬆ Upload 2B (Excel / JSON)</button>
          <Link href="/finance/gst/itc" style={btn()}>Fetch from portal →</Link>
          <input ref={fileRef} type="file" accept=".json,.xlsx,.xls" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
        </div>
        <div style={{ padding: "8px 14px", fontSize: 13, color: HT.muted }}>
          {src || (twoB === null ? "Looking for GSTR-2B on the Shelf…" : "No GSTR-2B loaded for this month.")}
          {list.rows.some(r => r.firstPeriod < month) ? ` · ${list.rows.filter(r => r.firstPeriod < month).length} carried forward from earlier months` : ""}
          . Tick what you claim this month; anything unticked is carried forward and shown again next month.
        </div>
        {list.rows.length > 0 && (
          <>
            <div style={{ display: "flex", gap: 6, padding: "0 14px 10px", flexWrap: "wrap", alignItems: "center" }}>
              {([["all", `All · ${list.rows.length}`], ["ticked", `Claiming · ${chosen.length}`], ["unticked", `Carry forward · ${list.rows.length - chosen.length}`], ["carried", `From earlier months · ${list.rows.filter(r => r.firstPeriod < month).length}`]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} style={{ ...btn(filter === k), height: 32, fontSize: 12.5 }}>{l}</button>
              ))}
            </div>
            <div style={{ overflowX: "auto", maxHeight: 460 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF" }}>
                <thead><tr>
                  <th style={th}><input type="checkbox" aria-label="Select all" checked={allTicked} onChange={() => setTicked(allTicked ? new Set() : new Set(list.rows.map(r => r.key)))} /></th>
                  {["Supplier", "GSTIN", "Invoice", "Date", "Taxable", "IGST", "CGST", "SGST", "In 2B for", ""].map((h, i) => <th key={h + i} style={{ ...th, textAlign: i >= 4 && i <= 7 ? "right" : "left" }}>{h}</th>)}
                </tr></thead>
                <tbody>{shown.map((r: ClaimRow) => {
                  const on = ticked.has(r.key) && !inel.has(r.key), no = inel.has(r.key);
                  return (
                    <tr key={r.key} style={{ background: no ? "#F3EFEA" : on ? "#FFFFFF" : "#FBF6EC", opacity: no ? 0.55 : 1 }}>
                      <td style={td}><input type="checkbox" aria-label={`Claim ${r.docNo}`} checked={on} disabled={no} onChange={() => toggle(r.key)} /></td>
                      <td style={{ ...td, maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", fontWeight: 700 }} title={r.supplier}>{r.supplier}</td>
                      <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 12.5 }}>{r.gstin}</td>
                      <td style={td}>{r.docNo}{r.note ? <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: "#8A2A1A" }}>CREDIT NOTE</span> : null}{r.rcm ? <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: "#7A5300" }}>RCM</span> : null}{!r.itcAvailable ? <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 800, color: "#8A2A1A" }}>ITC NOT AVAILABLE</span> : null}</td>
                      <td style={td}>{dmy(r.date)}</td>
                      <td style={num}>{n2(r.taxable)}</td><td style={num}>{n2(r.igst)}</td><td style={num}>{n2(r.cgst)}</td><td style={num}>{n2(r.sgst)}</td>
                      <td style={{ ...td, color: r.firstPeriod < month ? "#7A5300" : HT.muted }}>{r.firstPeriod < month ? `Carried from ${ml(r.firstPeriod)}` : ml(r.firstPeriod)}</td>
                      <td style={td}><button onClick={() => setInel(s => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} style={{ border: "none", background: "none", color: HT.muted, cursor: "pointer", fontSize: 12, textDecoration: "underline", fontFamily: "inherit" }}>{no ? "eligible" : "not eligible"}</button></td>
                    </tr>
                  );
                })}</tbody>
                <tfoot><tr style={{ background: "#D9D9D9", fontWeight: 800 }}>
                  <td style={td} colSpan={5}>CLAIMING THIS MONTH ({chosen.length})</td><td style={num}>{n2(chosen.reduce((s, r) => s + (r.note ? -1 : 1) * r.taxable, 0))}</td><td style={num}>{n2(itcAll.igst)}</td><td style={num}>{n2(itcAll.cgst)}</td><td style={num}>{n2(itcAll.sgst)}</td><td style={td} colSpan={2} />
                </tr>
                <tr style={{ background: "#F3E9D2", fontWeight: 700 }}>
                  <td style={td} colSpan={5}>CARRIED FORWARD TO NEXT MONTH ({carried.length})</td><td style={num}>{n2(carried.reduce((s, r) => s + (r.note ? -1 : 1) * r.taxable, 0))}</td><td style={num}>{n2(carriedT.igst)}</td><td style={num}>{n2(carriedT.cgst)}</td><td style={num}>{n2(carriedT.sgst)}</td><td style={td} colSpan={2} />
                </tr></tfoot>
              </table>
            </div>
            <div style={{ display: "flex", gap: 8, padding: 12, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button style={btn(true)} disabled={busy === "save" || !!setup} onClick={save}>{busy === "save" ? "Saving…" : `Save ITC for ${monthLabel}`}</button>
            </div>
          </>
        )}
      </section>

      {/* RCM from the books */}
      <section style={card}>
        {head(`Reverse charge in your books, not in GSTR-2B · ${books.length}`)}
        <div style={{ padding: "8px 14px", fontSize: 13, color: HT.muted }}>Entries that charge RCM tax (rent from an unregistered or RCM landlord, legal fees, GTA, security…). Ticked ones go into 3.1(d) — tax paid in cash — and are claimed as ITC in 4(A)(3). Ones that match an RCM invoice in 2B are left unticked so they aren&apos;t counted twice.</div>
        {!books.length ? <div style={{ padding: "4px 14px 14px", fontSize: 13.5, color: HT.muted }}>No reverse-charge entries in your books this month (ledgers named “RCM” or “reverse charge”).</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF" }}>
              <thead><tr><th style={th}><input type="checkbox" aria-label="Select all book RCM" checked={books.every(b => bookTick.has(b.id))} onChange={() => setBookTick(books.every(b => bookTick.has(b.id)) ? new Set() : new Set(books.map(b => b.id)))} /></th>
                {["Entry", "Party", "Date", "Taxable", "IGST", "CGST", "SGST", ""].map((h, i) => <th key={h + i} style={{ ...th, textAlign: i >= 3 && i <= 6 ? "right" : "left" }}>{h}</th>)}</tr></thead>
              <tbody>{books.map(b => (
                <tr key={b.id} style={{ background: bookTick.has(b.id) ? "#FFFFFF" : "#FBF6EC" }}>
                  <td style={td}><input type="checkbox" aria-label={`Include ${b.entryNo}`} checked={bookTick.has(b.id)} onChange={() => setBookTick(s => { const n = new Set(s); if (n.has(b.id)) n.delete(b.id); else n.add(b.id); return n; })} /></td>
                  <td style={td}><Link href={`/finance/entry/${b.id}`} style={{ color: HT.green }}>{b.entryNo}</Link></td>
                  <td style={{ ...td, fontWeight: 700 }}>{b.party}</td><td style={td}>{dmy(b.date)}</td>
                  <td style={num}>{n2(b.taxable)}</td><td style={num}>{n2(b.igst)}</td><td style={num}>{n2(b.cgst)}</td><td style={num}>{n2(b.sgst)}</td>
                  <td style={{ ...td, fontSize: 12, color: "#7A5300" }}>{inTwoB(b) ? "Also in 2B" : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      {/* 6.1 payment */}
      <section style={card}>
        {head("6.1 · Payment of tax — ITC set off in the legal order")}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{["Tax", "Tax payable", "Paid by IGST ITC", "Paid by CGST ITC", "Paid by SGST ITC", "Paid in cash"].map((h, i) => <th key={h} style={{ ...th, textAlign: i ? "right" : "left" }}>{h}</th>)}</tr></thead>
            <tbody>{(["igst", "cgst", "sgst"] as const).map(k => (
              <tr key={k}><td style={{ ...td, fontWeight: 700 }}>{k.toUpperCase()}</td><td style={num}>{n2(liability[k])}</td><td style={num}>{n2(so.fromIgst[k])}</td><td style={num}>{n2(so.fromCgst[k])}</td><td style={num}>{n2(so.fromSgst[k])}</td><td style={{ ...num, fontWeight: 800 }}>{n2(so.cash[k])}</td></tr>
            ))}
            {(rcmCash.igst + rcmCash.cgst + rcmCash.sgst) > 0 && <tr><td style={{ ...td, fontWeight: 700 }}>Reverse charge</td><td style={num}>{n2(rcmCash.igst + rcmCash.cgst + rcmCash.sgst)}</td><td style={num} /><td style={num} /><td style={num} /><td style={{ ...num, fontWeight: 800 }}>{n2(rcmCash.igst + rcmCash.cgst + rcmCash.sgst)}</td></tr>}
            </tbody>
            <tfoot><tr style={{ background: "rgba(18,53,45,0.08)", fontWeight: 800 }}><td style={td}>Cash to pay</td><td style={num} colSpan={4} /><td style={{ ...num, color: cashTotal > 0 ? "#B4321F" : "#0B7A55", fontSize: 15 }}>₹{n2(cashTotal)}</td></tr></tfoot>
          </table>
        </div>
        <div style={{ padding: "8px 14px", fontSize: 12.5, color: HT.muted }}>
          ITC left after set-off (carried in the credit ledger): IGST {n2(so.itcLeft.igst)} · CGST {n2(so.itcLeft.cgst)} · SGST {n2(so.itcLeft.sgst)}. Order: IGST credit → IGST, CGST, SGST; then CGST credit → CGST, IGST; then SGST credit → SGST, IGST.
        </div>
        <div style={{ padding: "0 14px 12px", display: "flex", justifyContent: "flex-end" }}>
          <button style={btn()} onClick={() => navigator.clipboard?.writeText(`GSTR-3B ${monthLabel} — GSTIN ${gstin}\n3.1(a) taxable ${n2(out.taxable)} · IGST ${n2(out.igst)} · CGST ${n2(out.cgst)} · SGST ${n2(out.sgst)}\n4 ITC claimed · IGST ${n2(itcAll.igst)} · CGST ${n2(itcAll.cgst)} · SGST ${n2(itcAll.sgst)} (${chosen.length} invoices; ${carried.length} carried forward)\nCash to pay ₹${n2(cashTotal)} (IGST ${n2(so.cash.igst)} · CGST ${n2(so.cash.cgst)} · SGST ${n2(so.cash.sgst)})`).then(() => setMsg({ ok: true, t: "Summary copied." }))}>Copy summary</button>
        </div>
      </section>
    </div>
  );
}
