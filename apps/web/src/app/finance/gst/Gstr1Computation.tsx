"use client";
// GSTR-1 Computation: the month's outward supplies laid out the way a CA's computation sheet is — B2B invoice-wise by
// rate, B2C state-wise by rate, credit notes — with the GSTIN and state of supply editable on each invoice (saved on the
// entry and the customer), entries left out of GSTR-1 (challans, proforma, own GSTIN) that can be included back,
// an Excel download in the same format, and template mode: upload a filled computation sheet to make GSTR-1 from it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STATE_CODES, GSTIN_RE, stateCode, type Doc } from "@/lib/gstr1";
import type { TemplateRow } from "@/lib/gstr1Template";
import Gstr1FilePanel from "./Gstr1FilePanel";
import { HT, SERIF } from "@/components/finance/PageHero";

type Excluded = { ref: string | null; no: string; date: string; party: string | null; gstin: string | null; value: number; taxable: number; reason: string };
type Data = { hsnUsed?: { ledger: string; hsn: string }[]; docs: Doc[]; excluded: Excluded[]; gstin: string; home: string | null; totals: { section: string; count: number; taxable: number; igst: number; cgst: number; sgst: number }[] };
type Row = { ref: string | null; no: string; party: string; gstin: string; date: string; value: number; rate: number; taxable: number; igst: number; cgst: number; sgst: number; pos: string; first: boolean };
type FromRows = { json: unknown; totals: { section: string; count: number; taxable: number; igst: number; cgst: number; sgst: number }[]; issues: { level: string; text: string }[]; fileName: string };

const STATE_NAME = Object.fromEntries(Object.entries(STATE_CODES).map(([n, c]) => [c, n.replace(/\b\w/g, x => x.toUpperCase())]));
const STATES = Object.entries(STATE_NAME).sort((a, b) => a[1].localeCompare(b[1]));
const n2 = (v: number) => v ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–";
const dmy = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" }).replace(/ /g, "-");
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const th: React.CSSProperties = { padding: "8px 8px", fontSize: 11.5, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: "#FFFFFF", background: "#2E4E6B", textAlign: "left", whiteSpace: "nowrap", position: "sticky", top: 0 };
const td: React.CSSProperties = { padding: "6px 8px", borderTop: `1px solid ${HT.line}`, fontSize: 13, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
const num: React.CSSProperties = { ...td, textAlign: "right" };
const cellIn: React.CSSProperties = { height: 30, borderRadius: 7, border: `1px solid ${HT.line}`, padding: "0 6px", fontSize: 12.5, fontFamily: "ui-monospace, monospace", width: 150, background: "#FFFFFF", color: HT.ink };
const btn = (primary?: boolean): React.CSSProperties => ({ height: 38, padding: "0 16px", borderRadius: 999, border: primary ? "none" : `1px solid ${HT.line}`, background: primary ? HT.green : "#FFFFFF", color: primary ? "#FFFFFF" : HT.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });

function Title({ children, tone = "#C8D9A8" }: { children: React.ReactNode; tone?: string }) {
  return <div style={{ background: tone, color: "#10241F", fontWeight: 800, textAlign: "center", padding: "6px 10px", fontSize: 13.5, letterSpacing: "0.06em", borderRadius: "10px 10px 0 0" }}>{children}</div>;
}

export default function Gstr1Computation({ bizId, month, monthLabel }: { bizId: string; month: string; monthLabel: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [saving, setSaving] = useState("");
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [showB2c, setShowB2c] = useState(false);
  const [tpl, setTpl] = useState<FromRows | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tplRows, setTplRows] = useState<TemplateRow[] | null>(null);
  const [hsnRate, setHsnRate] = useState<Record<string, string>>({});
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const post = (body: Record<string, unknown>) => fetch("/api/finance/gst/computation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, month, ...body }) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) }));
  // The computation saved for this month, if any
  useEffect(() => {
    setTpl(null); setTplRows(null); setSavedAt(null);
    if (!bizId) return;
    post({ action: "get_template" }).then(({ j }) => { const s = j.saved; if (s) { setTpl(s); setTplRows(s.rows); setHsnRate(s.hsn_by_rate ?? {}); setSavedAt(s.saved_at); } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizId, month]);
  async function saveTemplate() {
    if (!tplRows) return;
    setSaving("tplsave"); setMsg(null);
    const { ok, j } = await post({ action: "save_template", rows: tplRows, hsn_by_rate: hsnRate });
    setSaving("");
    if (!ok) { setMsg({ ok: false, t: j.error ?? "Couldn't save." }); return; }
    setTpl(j); setSavedAt(j.saved_at); setMsg({ ok: true, t: `Saved for ${monthLabel}. It's kept on the Shelf (GST rack) and used by GSTR-3B for this month.` });
  }

  const load = useCallback(async () => {
    setErr("");
    const r = await fetch(`/api/finance/gst?business_id=${bizId}&month=${month}&report=gstr1`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error ?? "Couldn't load GSTR-1."); return; }
    setD(j);
  }, [bizId, month]);
  useEffect(() => { if (bizId) load(); }, [bizId, load]);

  const home = stateCode(d?.home ?? "") ?? (d?.gstin ? d.gstin.slice(0, 2) : "");
  const rowsOf = (docs: Doc[]) => docs.flatMap(doc => doc.items.map((i, k) => ({
    ref: doc.ref ?? null, no: doc.no, party: doc.party ?? "", gstin: doc.gstin ?? "", date: doc.date, value: doc.value, rate: i.rate,
    taxable: i.taxable, igst: i.igst, cgst: i.cgst, sgst: i.sgst, pos: stateCode(doc.pos) ?? (doc.gstin && GSTIN_RE.test(doc.gstin) ? doc.gstin.slice(0, 2) : stateCode(doc.partyState) ?? home), first: k === 0,
  } as Row)));
  const { b2b, b2c, cn } = useMemo(() => {
    const docs = (d?.docs ?? []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
    const reg = (x: Doc) => !!x.gstin && GSTIN_RE.test(x.gstin.toUpperCase());
    return { b2b: rowsOf(docs.filter(x => x.kind === "invoice" && reg(x))), b2c: rowsOf(docs.filter(x => x.kind === "invoice" && !reg(x))), cn: rowsOf(docs.filter(x => x.kind !== "invoice")) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  const b2cSummary = useMemo(() => {
    const m = new Map<string, { pos: string; rate: number; taxable: number; igst: number; cgst: number; sgst: number }>();
    for (const r of b2c) { const k = `${r.pos}|${r.rate}`; const x = m.get(k) ?? { pos: r.pos, rate: r.rate, taxable: 0, igst: 0, cgst: 0, sgst: 0 }; x.taxable += r.taxable; x.igst += r.igst; x.cgst += r.cgst; x.sgst += r.sgst; m.set(k, x); }
    return [...m.values()].sort((a, b) => a.pos.localeCompare(b.pos) || b.rate - a.rate);
  }, [b2c]);
  const sum = (rs: { taxable: number; igst: number; cgst: number; sgst: number }[]) => rs.reduce((s, r) => ({ taxable: s.taxable + r.taxable, igst: s.igst + r.igst, cgst: s.cgst + r.cgst, sgst: s.sgst + r.sgst }), { taxable: 0, igst: 0, cgst: 0, sgst: 0 });
  const invValue = (rs: Row[]) => rs.filter(r => r.first).reduce((s, r) => s + r.value, 0);

  const save = async (ref: string | null, patch: Record<string, unknown>, party: string, ok: string) => {
    if (!ref) { setMsg({ ok: false, t: "This line has no entry behind it." }); return; }
    setSaving(ref); setMsg(null);
    const r = await fetch("/api/finance/gst/computation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "override", business_id: bizId, journal_id: ref, party, ...patch }) });
    const j = await r.json().catch(() => ({}));
    setSaving("");
    if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Couldn't save." }); return; }
    setMsg({ ok: true, t: ok }); await load();
  };
  const gstinCell = (r: Row) => {
    const key = `g-${r.ref}`, v = edit[key] ?? r.gstin;
    if (!r.first) return <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }}>{r.gstin}</span>;
    return <input aria-label={`GSTIN for ${r.no}`} value={v} placeholder="Add GSTIN → B2B" disabled={saving === r.ref} onChange={e => setEdit(s => ({ ...s, [key]: e.target.value.toUpperCase() }))}
      onBlur={() => { if ((edit[key] ?? r.gstin) !== r.gstin) save(r.ref, { gstin: (edit[key] ?? "").trim() || null }, r.party, `GSTIN saved for ${r.no}${r.party ? ` and ${r.party}` : ""}.`); }}
      onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      style={{ ...cellIn, borderColor: v && !GSTIN_RE.test(v) ? "#C2412D" : HT.line }} />;
  };
  const stateCell = (r: Row) => !r.first ? <span>{STATE_NAME[r.pos] ?? r.pos}</span> : (
    <select aria-label={`State of supply for ${r.no}`} value={r.pos} disabled={saving === r.ref} onChange={e => save(r.ref, { pos: e.target.value }, r.party, `State of supply saved for ${r.no}.`)} style={{ ...cellIn, width: 140, fontFamily: "inherit" }}>
      {STATES.map(([c, nm]) => <option key={c} value={c}>{nm}</option>)}
    </select>
  );
  const leaveOut = (r: Row) => r.first ? <button title="Leave this entry out of GSTR-1 (it stays in your books)" onClick={() => save(r.ref, { include: false }, r.party, `${r.no} left out of GSTR-1.`)} style={{ border: "none", background: "none", color: HT.muted, cursor: "pointer", fontSize: 12.5, textDecoration: "underline", fontFamily: "inherit" }}>leave out</button> : null;

  const invTable = (rows: Row[], editable: boolean) => {
    const t = sum(rows);
    return (
      <div style={{ overflowX: "auto", maxHeight: 520 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF" }}>
          <thead><tr>{["Invoice number", "Customer name", "GSTIN", "Invoice date", "Invoice value", "Tax rate", "Taxable value", "IGST", "CGST", "SGST", "State of supply", ""].map((h, i) => <th key={h + i} style={{ ...th, textAlign: i >= 4 && i <= 9 ? "right" : "left" }}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.ref}-${r.rate}-${i}`} style={{ background: r.first ? "#FFFFFF" : "#FBF8F1" }}>
                <td style={td}>{r.no}</td>
                <td style={{ ...td, fontWeight: 700, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }} title={r.party}>{r.party || "—"}</td>
                <td style={td}>{editable ? gstinCell(r) : r.gstin}</td>
                <td style={td}>{dmy(r.date)}</td>
                <td style={num}>{r.first ? n2(r.value) : ""}</td>
                <td style={num}>{r.rate >= 0 ? `${r.rate}%` : "?"}</td>
                <td style={{ ...num, fontWeight: 700 }}>{n2(r.taxable)}</td>
                <td style={num}>{n2(r.igst)}</td>
                <td style={num}>{n2(r.cgst)}</td>
                <td style={num}>{n2(r.sgst)}</td>
                <td style={td}>{editable ? stateCell(r) : STATE_NAME[r.pos] ?? r.pos}</td>
                <td style={td}>{editable ? leaveOut(r) : null}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={12} style={{ ...td, textAlign: "center", color: HT.muted, padding: 18 }}>None this month.</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr style={{ background: "#D9D9D9", fontWeight: 800 }}>
            <td style={td} colSpan={4}>TOTAL</td><td style={num}>{n2(invValue(rows))}</td><td style={td} /><td style={num}>{n2(t.taxable)}</td><td style={num}>{n2(t.igst)}</td><td style={num}>{n2(t.cgst)}</td><td style={num}>{n2(t.sgst)}</td><td style={td} colSpan={2} />
          </tr></tfoot>}
        </table>
      </div>
    );
  };

  // ── Excel: the computation in the CA's layout, and the blank template ──
  const B2B_HEAD = ["Invoice Number", "Customer Name", "GSTIN", "Invoice Date", "Invoice Value", "Tax Rate", "Taxable Value", "IGST", "CGST", "SGST", "State of Supply", "HSN / SAC"];
  const B2C_HEAD = ["State of Supply", "Tax Rate", "Taxable Value", "IGST", "CGST", "SGST", "HSN / SAC"];
  const toSheetRows = (rows: Row[]) => rows.map(r => [r.no, r.party, r.gstin, r.date.split("-").reverse().join("-"), r.value, r.rate, r2(r.taxable), r2(r.igst), r2(r.cgst), r2(r.sgst), STATE_NAME[r.pos] ?? r.pos, ""]);
  async function downloadExcel(blank = false) {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const add = (name: string, rows: (string | number)[][]) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = rows[0].map((_, i) => ({ wch: i === 1 ? 36 : 16 })); XLSX.utils.book_append_sheet(wb, ws, name); };
    if (blank) {
      add("B2B", [B2B_HEAD, ["TEG/26-27/133", "GENR AUTOMATION", "32AXLPV5730A1ZM", "04-11-2026", 80900, 5, 69069, "", 1726.73, 1726.73, "Kerala", "998719"], ["TEG/26-27/133", "GENR AUTOMATION", "32AXLPV5730A1ZM", "04-11-2026", 80900, 18, 7100, "", 639, 639, "Kerala", "998319"]]);
      add("B2C", [B2C_HEAD, ["Kerala", 18, 3001701.5, "", 270153.13, 270153.13, "998319"], ["Kerala", 5, 7515885.31, "", 187897.12, 187897.12, "998719"]]);
      add("Credit Notes", [B2B_HEAD]);
      add("How to fill", [["FreBook GSTR-1 computation template"], ["One row per invoice per tax rate. An invoice with 5% and 18% items has two rows with the same invoice number."], ["Leave IGST / CGST / SGST blank to work them out from the rate (IGST for another state, CGST + SGST for your own)."], ["Dates as DD-MM-YYYY (type them as text, e.g. 04-11-2026, so Excel doesn't swap day and month). State of supply as a name (Kerala) or code (32). HSN / SAC: 4–8 digits; leave blank to use the code your books use for that rate."], ["B2C: one row per state and rate (totals for the month). Credit Notes: same columns as B2B."], ["Upload it on GST → Computation → Upload filled template, check the totals, then download the GSTR-1 JSON."]]);
      XLSX.writeFile(wb, "FreBook-GSTR1-Computation-Template.xlsx");
      return;
    }
    const tb = sum(b2b), tc = sum(b2c), tn = sum(cn);
    add("B2B", [B2B_HEAD, ...toSheetRows(b2b), ["TOTAL", "", "", "", r2(invValue(b2b)), "", r2(tb.taxable), r2(tb.igst), r2(tb.cgst), r2(tb.sgst), ""]]);
    add("B2C", [B2C_HEAD, ...b2cSummary.map(s => [STATE_NAME[s.pos] ?? s.pos, s.rate, r2(s.taxable), r2(s.igst), r2(s.cgst), r2(s.sgst)]), ["TOTAL", "", r2(tc.taxable), r2(tc.igst), r2(tc.cgst), r2(tc.sgst)]]);
    add("B2C invoices", [B2B_HEAD, ...toSheetRows(b2c)]);
    add("Credit Notes", [B2B_HEAD, ...toSheetRows(cn), ["TOTAL", "", "", "", "", "", r2(tn.taxable), r2(tn.igst), r2(tn.cgst), r2(tn.sgst), ""]]);
    add("Left out", [["Entry", "Party", "GSTIN", "Date", "Value", "Reason"], ...(d?.excluded ?? []).map(x => [x.no, x.party ?? "", x.gstin ?? "", x.date, x.value, x.reason])]);
    XLSX.writeFile(wb, `GSTR1-Computation-${month}.xlsx`);
  }

  // ── Template mode: read a filled sheet and make GSTR-1 from it ──
  async function uploadTemplate(f: File) {
    setMsg(null); setTpl(null); setSaving("tpl");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
      const isoOf = (v: unknown): string => {
        if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const s = String(v ?? "").trim(), m = s.match(/^(\d{1,2})[-/.](\d{1,2}|[A-Za-z]{3})[-/.](\d{2,4})$/);
        if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
        const mon = /\d/.test(m[2]) ? +m[2] : ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase()) + 1;
        const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
        return `${y}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      };
      const rows: TemplateRow[] = [];
      for (const name of wb.SheetNames) {
        const section = /credit|cdn|note/i.test(name) ? "CN" : /b2c/i.test(name) && !/invoice/i.test(name) ? "B2C" : /b2b|sales/i.test(name) ? "B2B" : null;
        if (!section) continue;
        const grid = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: true }) as unknown[][];
        const hi = grid.findIndex(r => r.some(c => /taxable/i.test(String(c))));
        if (hi < 0) continue;
        const head = grid[hi].map(norm);
        const col = (...ks: string[]) => head.findIndex(h => ks.some(k => h.includes(k)));
        const c = { no: col("invoicenumber", "invoiceno", "notenumber", "number"), party: col("customer", "party", "name"), gstin: col("gstin"), date: col("invoicedate", "date"), value: col("invoicevalue", "value"), rate: col("taxrate", "rate"), taxable: col("taxable"), igst: col("igst"), cgst: col("cgst"), sgst: col("sgst", "utgst"), state: col("stateofsupply", "placeofsupply", "state", "pos"), hsn: col("hsn", "sac") };
        for (const r of grid.slice(hi + 1)) {
          if (/^total/i.test(String(r[0] ?? "")) || /^total/i.test(String(r[1] ?? ""))) continue;
          const g = (i: number) => (i >= 0 ? r[i] : "");
          const taxable = Number(String(g(c.taxable)).replace(/[, ]/g, "")) || 0;
          if (!taxable) continue;
          rows.push({ section, no: String(g(c.no)).trim(), party: String(g(c.party)).trim(), gstin: String(g(c.gstin)).trim().toUpperCase(), date: isoOf(g(c.date)), value: Number(String(g(c.value)).replace(/[, ]|Dr|Cr/gi, "")) || 0,
            rate: Number(String(g(c.rate)).replace(/%/, "")) * (String(g(c.rate)).includes("%") || Number(g(c.rate)) >= 1 ? 1 : 100) || 0, taxable,
            igst: String(g(c.igst)).trim() === "" || g(c.igst) === "-" ? undefined : Number(String(g(c.igst)).replace(/[, -]/g, "")) || 0,
            cgst: String(g(c.cgst)).trim() === "" || g(c.cgst) === "-" ? undefined : Number(String(g(c.cgst)).replace(/[, -]/g, "")) || 0,
            sgst: String(g(c.sgst)).trim() === "" || g(c.sgst) === "-" ? undefined : Number(String(g(c.sgst)).replace(/[, -]/g, "")) || 0,
            state: String(g(c.state)).trim(), hsn: String(g(c.hsn)).trim() });
        }
      }
      if (!rows.length) { setMsg({ ok: false, t: "No rows found. Use the FreBook template (sheets B2B, B2C, Credit Notes) with a Taxable Value column." }); return; }
      // HSN / SAC per rate where the sheet has none: from the codes your books already use for that rate
      const guess: Record<string, string> = { ...hsnRate };
      for (const rt of new Set(rows.filter(x => !x.hsn).map(x => String(x.rate)))) if (!guess[rt]) { const h = (d?.hsnUsed ?? []).find(u => new RegExp(`(^|[^\\d.])${rt.replace(".", "\\.")}\\s*%`).test(u.ledger)); if (h) guess[rt] = h.hsn; }
      setHsnRate(guess); setTplRows(rows);
      const r = await fetch("/api/finance/gst/computation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "from_rows", business_id: bizId, month, rows, hsn_by_rate: guess }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ ok: false, t: j.error ?? "Couldn't read the template." }); return; }
      setTpl(j); setSavedAt(null);
      // Dates in another month: the page is probably on the wrong month
      const ms = rows.filter(x => x.date).map(x => x.date!.slice(0, 7)), other = ms.filter(m => m !== month);
      if (ms.length && other.length > ms.length / 2) {
        const top = Object.entries(other.reduce<Record<string, number>>((a, m) => (a[m] = (a[m] ?? 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0][0];
        setMsg({ ok: false, t: `Most invoices in ${f.name} are dated ${new Date(top + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}, but this page is on ${monthLabel}. Choose that month at the top and upload again (or fix the dates in the sheet — Excel may have swapped day and month).` });
      } else setMsg({ ok: true, t: `Read ${rows.length} rows from ${f.name}. Check the totals below, then press Save.` });
    } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : "Couldn't read that file." }); }
    finally { setSaving(""); if (fileRef.current) fileRef.current.value = ""; }
  }

  if (err) return <div role="alert" style={{ color: "#B4321F", background: "#FBECE8", padding: "1rem", borderRadius: 12 }}>{err}</div>;
  if (!d) return <div style={{ textAlign: "center", padding: "3rem", color: HT.muted }}>Preparing the computation…</div>;
  const tb = sum(b2b), tc = sum(b2c), tn = sum(cn);
  const grand = { taxable: tb.taxable + tc.taxable - tn.taxable, igst: tb.igst + tc.igst - tn.igst, cgst: tb.cgst + tc.cgst - tn.cgst, sgst: tb.sgst + tc.sgst - tn.sgst };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontFamily: SERIF, color: HT.ink }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 16, padding: "14px 16px" }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <b style={{ fontSize: 17 }}>GSTR-1 computation · {monthLabel}</b>
          <div style={{ fontSize: 13, color: HT.muted }}>From your books. Add or correct a GSTIN or state right in the table — it&apos;s saved on the entry and the customer, and GSTR-1 updates.</div>
        </div>
        <button style={btn()} onClick={() => downloadExcel(false)}>⬇ Excel (this computation)</button>
        <button style={btn()} onClick={() => downloadExcel(true)}>Blank template</button>
        <button style={btn(true)} disabled={saving === "tpl"} onClick={() => fileRef.current?.click()}>{saving === "tpl" ? "Reading…" : "⬆ Upload filled template"}</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { const f = e.target.files?.[0]; if (f) uploadTemplate(f); }} />
      </div>
      {msg && <div role="status" style={{ padding: "10px 14px", borderRadius: 12, background: msg.ok ? "#E3F3EC" : "#FBE3DE", color: msg.ok ? "#0B5E42" : "#8A2A1A", fontWeight: 600 }}>{msg.t}</div>}

      {tpl && (
        <section style={{ background: "#FFF7EC", border: "1px solid #EBC98F", borderRadius: 16, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <b>Template mode — GSTR-1 from your uploaded sheet (not from the books){savedAt ? <span style={{ fontWeight: 400, color: "#0B5E42" }}> · saved {new Date(savedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span> : <span style={{ fontWeight: 400, color: "#8A2A1A" }}> · not saved yet</span>}</b>
          <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF", borderRadius: 10 }}>
            <thead><tr>{["Section", "Docs", "Taxable", "IGST", "CGST", "SGST"].map((h, i) => <th key={h} style={{ ...th, textAlign: i > 1 ? "right" : "left" }}>{h}</th>)}</tr></thead>
            <tbody>{tpl.totals.map(t => <tr key={t.section}><td style={td}>{t.section}</td><td style={td}>{t.count}</td><td style={num}>{n2(t.taxable)}</td><td style={num}>{n2(t.igst)}</td><td style={num}>{n2(t.cgst)}</td><td style={num}>{n2(t.sgst)}</td></tr>)}</tbody>
          </table>
          {tplRows && tplRows.some(x => x.section !== "B2C") && (
            <details open style={{ background: "#FFFFFF", borderRadius: 10, border: `1px solid ${HT.line}` }}>
              <summary style={{ cursor: "pointer", padding: "8px 12px", fontWeight: 700, fontSize: 13.5 }}>Invoices in your sheet · {tplRows.filter(x => x.section === "B2B").length} B2B rows{tplRows.some(x => x.section === "CN") ? ` · ${tplRows.filter(x => x.section === "CN").length} credit-note rows` : ""}</summary>
              <div style={{ overflowX: "auto", maxHeight: 360 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>{["Section", "Invoice", "Customer", "GSTIN", "Date", "Rate", "Taxable", "IGST", "CGST", "SGST", "State", "HSN"].map((h, i) => <th key={h} style={{ ...th, textAlign: i >= 5 && i <= 9 ? "right" : "left" }}>{h}</th>)}</tr></thead>
                  <tbody>{tplRows.filter(x => x.section !== "B2C").map((r, i) => (
                    <tr key={i} style={{ background: r.date && r.date.slice(0, 7) !== month ? "#FBE3DE" : "#FFFFFF" }}>
                      <td style={td}>{r.section}</td><td style={td}>{r.no}</td><td style={{ ...td, fontWeight: 700 }}>{r.party}</td>
                      <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 12.5, color: r.gstin && !GSTIN_RE.test(r.gstin) ? "#B4321F" : HT.ink }}>{r.gstin}</td>
                      <td style={{ ...td, color: r.date && r.date.slice(0, 7) !== month ? "#B4321F" : HT.ink }}>{r.date ? dmy(r.date) : "—"}</td>
                      <td style={num}>{r.rate}%</td><td style={{ ...num, fontWeight: 700 }}>{n2(Number(r.taxable))}</td>
                      <td style={num}>{n2(Number(r.igst ?? 0))}</td><td style={num}>{n2(Number(r.cgst ?? 0))}</td><td style={num}>{n2(Number(r.sgst ?? 0))}</td>
                      <td style={td}>{r.state}</td><td style={td}>{r.hsn || hsnRate[String(r.rate)] || "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {tplRows.some(r => r.date && r.date.slice(0, 7) !== month) && <div style={{ padding: "6px 12px", fontSize: 12.5, color: "#8A2A1A" }}>Rows in red are dated outside {monthLabel} — the portal rejects them in this month's return.</div>}
            </details>
          )}
          {tplRows && tplRows.some(x => !x.hsn) && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13.5 }}>
              <b>HSN / SAC for rows without one:</b>
              {[...new Set(tplRows.filter(x => !x.hsn).map(x => String(x.rate)))].map(rt => (
                <label key={rt} style={{ display: "flex", gap: 6, alignItems: "center" }}>{rt}%
                  <input value={hsnRate[rt] ?? ""} onChange={e => setHsnRate(s => ({ ...s, [rt]: e.target.value.replace(/\D/g, "").slice(0, 8) }))} placeholder="e.g. 998719" style={{ ...cellIn, width: 110 }} />
                </label>
              ))}
              <button style={btn()} onClick={async () => { const r = await fetch("/api/finance/gst/computation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "from_rows", business_id: bizId, month, rows: tplRows, hsn_by_rate: hsnRate }) }); const j = await r.json().catch(() => ({})); if (r.ok) { setTpl(j); setMsg({ ok: true, t: "HSN / SAC applied." }); } else setMsg({ ok: false, t: j.error ?? "Couldn't apply." }); }}>Apply</button>
            </div>
          )}
          {tpl.issues.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#7A5300" }}>{tpl.issues.slice(0, 12).map((x, i) => <li key={i}>{x.text}</li>)}</ul>}
          <div style={{ display: "flex", gap: 8 }}>
            <button style={btn(true)} disabled={saving === "tplsave"} onClick={saveTemplate}>{saving === "tplsave" ? "Saving…" : savedAt ? "Save again" : `Save for ${monthLabel}`}</button>
            <button style={btn()} onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(tpl.json, null, 2)], { type: "application/json" })); a.download = tpl.fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }}>Download GSTR-1 JSON (from template)</button>
            <button style={btn()} onClick={() => setTpl(null)}>Close</button>
          </div>
          {savedAt
            ? <Gstr1FilePanel bizId={bizId} month={month} monthLabel={monthLabel} ours={tpl.totals} blocked={tpl.issues.filter(i => i.level === "error").length} source="template" />
            : <div style={{ fontSize: 13, color: "#7A5300" }}>Save it first — then you can upload it to the GST portal from here.</div>}
        </section>
      )}

      {/* Summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
        {[["B2B taxable", tb.taxable, `${new Set(b2b.map(r => r.no)).size} invoices`], ["B2C taxable", tc.taxable, `${new Set(b2c.map(r => r.no)).size} invoices`], ["Credit notes", -tn.taxable, `${new Set(cn.map(r => r.no)).size} notes`], ["Total taxable", grand.taxable, `IGST ${n2(grand.igst)} · CGST ${n2(grand.cgst)} · SGST ${n2(grand.sgst)}`]].map(([k, v, s]) => (
          <div key={String(k)} style={{ background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 14, padding: "12px 14px" }}>
            <div style={{ fontSize: 12.5, color: HT.muted }}>{k}</div>
            <div style={{ fontSize: 22, fontVariantNumeric: "tabular-nums" }}>₹{n2(Number(v))}</div>
            <div style={{ fontSize: 12, color: HT.muted }}>{s}</div>
          </div>
        ))}
      </div>

      <section style={{ border: `1px solid ${HT.line}`, borderRadius: 12, overflow: "hidden" }}><Title>SALES B2B</Title>{invTable(b2b, true)}</section>

      <section style={{ border: `1px solid ${HT.line}`, borderRadius: 12, overflow: "hidden" }}>
        <Title>SALES B2C</Title>
        <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF" }}>
          <thead><tr>{["State of supply", "Tax rate", "Taxable value", "IGST", "CGST", "SGST"].map((h, i) => <th key={h} style={{ ...th, textAlign: i > 1 ? "right" : "left" }}>{h}</th>)}</tr></thead>
          <tbody>
            {b2cSummary.map(s => <tr key={`${s.pos}-${s.rate}`}><td style={td}>{STATE_NAME[s.pos] ?? s.pos}</td><td style={num}>{s.rate}%</td><td style={{ ...num, fontWeight: 700 }}>{n2(s.taxable)}</td><td style={num}>{n2(s.igst)}</td><td style={num}>{n2(s.cgst)}</td><td style={num}>{n2(s.sgst)}</td></tr>)}
            {!b2cSummary.length && <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: HT.muted, padding: 18 }}>None this month.</td></tr>}
          </tbody>
          {b2cSummary.length > 0 && <tfoot><tr style={{ background: "#D9D9D9", fontWeight: 800 }}><td style={td} colSpan={2}>TOTAL</td><td style={num}>{n2(tc.taxable)}</td><td style={num}>{n2(tc.igst)}</td><td style={num}>{n2(tc.cgst)}</td><td style={num}>{n2(tc.sgst)}</td></tr></tfoot>}
        </table>
        <div style={{ padding: "10px 12px", background: "#FBF8F1" }}>
          <button style={btn()} onClick={() => setShowB2c(v => !v)}>{showB2c ? "Hide" : "Show"} the {new Set(b2c.map(r => r.no)).size} B2C invoices</button>
          <span style={{ fontSize: 12.5, color: HT.muted, marginLeft: 10 }}>Add a customer&apos;s GSTIN here to move the invoice to B2B.</span>
        </div>
        {showB2c && invTable(b2c, true)}
      </section>

      <section style={{ border: `1px solid ${HT.line}`, borderRadius: 12, overflow: "hidden" }}><Title>CREDIT NOTE</Title>{invTable(cn, true)}</section>

      {d.excluded.length > 0 && (
        <section style={{ border: `1px solid ${HT.line}`, borderRadius: 12, overflow: "hidden" }}>
          <Title tone="#EAD9B5">LEFT OUT OF GSTR-1 · {d.excluded.length}</Title>
          <div style={{ overflowX: "auto", maxHeight: 360 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", background: "#FFFFFF" }}>
              <thead><tr>{["Entry", "Party", "Date", "Value", "Why", ""].map((h, i) => <th key={h + i} style={{ ...th, background: "#6B5A3A", textAlign: i === 3 ? "right" : "left" }}>{h}</th>)}</tr></thead>
              <tbody>{d.excluded.map((x, i) => (
                <tr key={`${x.ref}-${i}`}><td style={td}>{x.no}</td><td style={td}>{x.party ?? "—"}</td><td style={td}>{dmy(x.date)}</td><td style={num}>{n2(x.value)}</td><td style={{ ...td, color: HT.muted }}>{x.reason}</td>
                  <td style={td}><button style={{ ...btn(), height: 30 }} disabled={saving === x.ref} onClick={() => save(x.ref, { include: x.reason === "Left out by you" ? null : true }, x.party ?? "", `${x.no} will be reported in GSTR-1.`)}>Include</button></td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
