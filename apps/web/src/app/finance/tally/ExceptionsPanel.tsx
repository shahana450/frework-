"use client";
// Tally exception report: every ledger whose balance sits on the wrong side for its group, cash that dipped below zero,
// negative stock and uncleared suspense — read live from Tally for the period, with what to check for each.
import { useState } from "react";
import { tallyFetch, monthsInRange, parseTallyVouchers, type TallyVoucher } from "@/lib/tallyUtils";
import { groupsXml, groupsFrom, ledgerBooksXml, ledgerBooksFrom, ledgerOpeningsXml } from "@/lib/integrations/tallyBooks";
import { vouchersWithIdsXml, uniqueVouchers } from "@/lib/tallyDuplicates";
import { findExceptions, stockItemsXml, stockItemsFrom, KIND_LABEL, inr, type Exception, type Severity, type LedgerIn } from "@/lib/tallyExceptions";

const SEV: Record<Severity, { label: string; bg: string; fg: string; dot: string }> = {
  high: { label: "Serious", bg: "#FBE3DE", fg: "#B4321F", dot: "#D2492F" },
  medium: { label: "Check", bg: "#FBF1DA", fg: "#8A5A00", dot: "#D9A441" },
  low: { label: "Review", bg: "#E6EEF9", fg: "#1F4A7A", dot: "#5B8BC4" },
};
const day = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

export default function ExceptionsPanel({ tallyUrl, company, from, to, connected }: { tallyUrl: string; company: string; from: string; to: string; connected: boolean }) {
  const [busy, setBusy] = useState("");
  const [rows, setRows] = useState<Exception[] | null>(null);
  const [checked, setChecked] = useState(0);
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [withStock, setWithStock] = useState(true);
  const [kind, setKind] = useState<string>("all");
  const [sev, setSev] = useState<"all" | Severity>("all");
  const [open, setOpen] = useState<string | null>(null);

  async function run() {
    if (!connected || !from || !to) return;
    setErr(""); setRows(null); setNotes([]); setKind("all"); setSev("all");
    const note: string[] = [];
    try {
      const co = company || null;
      setBusy("Reading groups…");
      const groups = groupsFrom(await (await tallyFetch(tallyUrl, groupsXml(co), 60000)).text());
      setBusy("Reading ledger balances…");
      let ledgers: LedgerIn[] = [];
      try {
        ledgers = ledgerBooksFrom(await (await tallyFetch(tallyUrl, ledgerBooksXml(from, to, co), 120000)).text()).map(l => ({ name: l.name, parent: l.parent, opening: l.opening, closing: l.closing }));
      } catch { /* big books: fall back to openings + the vouchers read below */ }
      if (!ledgers.length) {
        ledgers = ledgerBooksFrom(await (await tallyFetch(tallyUrl, ledgerOpeningsXml(co), 90000)).text()).map(l => ({ name: l.name, parent: l.parent, opening: l.opening, closing: null }));
        note.push("Tally was slow to give closing balances, so they were worked out from the opening balances and this period's vouchers. If the company's books start before this period, check the figures in Tally.");
      }
      if (!ledgers.length) { setErr("Tally sent no ledgers — check that the right company is open in Tally."); return; }
      // Vouchers, month by month, for the day-by-day cash check (each voucher once, only its own month)
      const vouchers: TallyVoucher[] = [];
      const months = monthsInRange(from, to);
      for (let i = 0; i < months.length; i++) {
        setBusy(`Reading ${months[i].label} (${i + 1}/${months.length})…`);
        try { vouchers.push(...parseTallyVouchers(await (await tallyFetch(tallyUrl, vouchersWithIdsXml(months[i].from, months[i].to, co), 45000)).text()).filter(v => v.date >= months[i].from && v.date <= months[i].to)); }
        catch { note.push(`${months[i].label} couldn't be read — cash for that month isn't checked day by day.`); }
      }
      let stock: ReturnType<typeof stockItemsFrom> = [];
      if (withStock) {
        setBusy("Reading stock items…");
        try { stock = stockItemsFrom(await (await tallyFetch(tallyUrl, stockItemsXml(from, to, co), 90000)).text()); }
        catch { note.push("Stock items couldn't be read (Tally took too long) — negative stock items aren't checked."); }
      }
      setChecked(ledgers.length);
      setRows(findExceptions(ledgers, groups, uniqueVouchers(vouchers), from, to, stock));
      setNotes(note);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't read Tally."); }
    finally { setBusy(""); }
  }

  async function exportXlsx() {
    if (!rows) return;
    const XLSX = await import("xlsx");
    const data: (string | number)[][] = [["Tally exception report", company, `${from} to ${to}`], [], ["Severity", "Exception", "Ledger / item", "Group", "Balance", "Dr/Cr", "What it means", "What to check"]];
    for (const r of rows) data.push([SEV[r.severity].label, KIND_LABEL[r.kind] ?? r.kind, r.ledger, r.group, Math.abs(r.balance), r.balance >= 0 ? "Dr" : "Cr", r.note, r.fix]);
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws["!cols"] = [{ wch: 10 }, { wch: 30 }, { wch: 34 }, { wch: 24 }, { wch: 16 }, { wch: 6 }, { wch: 60 }, { wch: 60 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Exceptions");
    XLSX.writeFile(wb, `tally-exceptions-${(company || "company").replace(/[^A-Za-z0-9]+/g, "-")}-${from}-${to}.xlsx`);
  }

  const kinds = rows ? [...new Set(rows.map(r => r.kind))] : [];
  const shown = (rows ?? []).filter(r => (kind === "all" || r.kind === kind) && (sev === "all" || r.severity === sev));
  const count = (s: Severity) => (rows ?? []).filter(r => r.severity === s).length;

  return (
    <section id="exceptions" style={{ display: "flex", flexDirection: "column", gap: 14, scrollMarginTop: 20 }}>
      <style>{`
        .tx-k{border-radius:16px;padding:14px 16px;background:#FFFFFF;border:1px solid #EAE1CF;cursor:pointer;text-align:left;font:inherit;color:inherit;transition:transform .15s,box-shadow .15s}
        .tx-k:hover{transform:translateY(-2px);box-shadow:0 12px 22px -16px rgba(16,36,31,.6)}
        .tx-k.on{box-shadow:0 0 0 2px #0F2B25}
        .tx-k small{display:block;font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#5E6B66}
        .tx-k b{display:block;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:28px;font-weight:400}
        .tx-chips{display:flex;gap:6px;flex-wrap:wrap}
        .tx-chip{height:32px;padding:0 12px;border-radius:999px;border:1px solid #E6DFD0;background:#fff;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;color:#10241F}
        .tx-chip.on{background:#0F2B25;border-color:#0F2B25;color:#F3D9A2}
        .tx-row{display:grid;grid-template-columns:10px minmax(0,1.3fr) minmax(0,1fr) auto;gap:14px;align-items:start;padding:14px 16px;border-top:1px solid #F2ECDF}
        .tx-row:first-child{border-top:none}
        @media(max-width:760px){.tx-row{grid-template-columns:10px minmax(0,1fr)}.tx-row>.tx-amt{grid-column:2}.tx-row>.tx-fix{grid-column:2}}
      `}</style>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap" }}>
        <div style={{ marginRight: "auto" }}>
          <div className="tb-section-label" style={{ margin: 0 }}>Audit</div>
          <div className="tb-serif" style={{ fontSize: "1.5rem", fontWeight: 700 }}>Tally exception report</div>
          <div style={{ fontSize: "0.88rem", color: "#5E6B66", lineHeight: 1.55, maxWidth: 660 }}>Every ledger on the wrong side for its group — loans in debit, expenses in credit, current assets in credit, liabilities in debit — plus cash that went negative on any day, negative stock and uncleared suspense. Read from Tally for {from ? day(from) : "—"} to {to ? day(to) : "—"}.</div>
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.85rem", color: "#5E6B66" }}><input type="checkbox" checked={withStock} onChange={e => setWithStock(e.target.checked)} /> Check stock items</label>
        {rows && rows.length > 0 && <button className="tb-btn tb-btn-soft" style={{ padding: "0 16px" }} onClick={exportXlsx}>↓ Excel</button>}
        <button className="tb-btn tb-btn-primary" style={{ padding: "0 22px" }} onClick={run} disabled={!connected || !!busy}>{busy || (rows ? "↻ Run again" : "Run exception report")}</button>
      </div>
      {!connected && <div style={{ padding: "12px 14px", borderRadius: 12, background: "#FFF4DB", color: "#8A5A00", fontSize: "0.88rem" }}>Connect to Tally above first — the report reads Tally directly.</div>}
      {err && <div role="alert" style={{ padding: "12px 14px", borderRadius: 12, background: "#FDECEA", color: "#B4321F", fontSize: "0.88rem" }}>{err}</div>}
      {notes.map(n => <div key={n} style={{ padding: "10px 14px", borderRadius: 12, background: "#FFF4DB", color: "#8A5A00", fontSize: "0.84rem" }}>{n}</div>)}

      {rows && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12 }}>
            <button type="button" className={"tx-k" + (sev === "all" ? " on" : "")} onClick={() => setSev("all")}><small>Ledgers checked</small><b>{checked.toLocaleString("en-IN")}</b></button>
            {(["high", "medium", "low"] as const).map(s => (
              <button key={s} type="button" className={"tx-k" + (sev === s ? " on" : "")} onClick={() => setSev(sev === s ? "all" : s)} style={{ background: count(s) ? SEV[s].bg : "#fff" }}>
                <small>{SEV[s].label}</small><b style={{ color: count(s) ? SEV[s].fg : "#10241F" }}>{count(s)}</b>
              </button>
            ))}
          </div>
          {!rows.length ? <div style={{ padding: 18, borderRadius: 16, background: "#E3F6EE", color: "#0B7A55", fontWeight: 700 }}>✓ No exceptions — every balance is on the right side for its group.</div> : (
            <>
              <div className="tx-chips">
                <button type="button" className={"tx-chip" + (kind === "all" ? " on" : "")} onClick={() => setKind("all")}>All · {rows.length}</button>
                {kinds.map(k => <button key={k} type="button" className={"tx-chip" + (kind === k ? " on" : "")} onClick={() => setKind(kind === k ? "all" : k)}>{KIND_LABEL[k] ?? k} · {rows.filter(r => r.kind === k).length}</button>)}
              </div>
              <div style={{ border: "1px solid #EAE1CF", borderRadius: 18, background: "#fff", overflow: "hidden" }}>
                {shown.map(r => (
                  <div key={r.id} className="tx-row">
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", marginTop: 6, background: SEV[r.severity].dot, boxShadow: `0 0 8px ${SEV[r.severity].dot}` }} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 800, fontSize: "0.95rem" }}>{r.ledger}</span>
                      <span style={{ display: "block", fontSize: "0.8rem", color: "#5E6B66" }}>{r.group}</span>
                      <span style={{ display: "inline-block", marginTop: 6, fontSize: 11.5, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: SEV[r.severity].bg, color: SEV[r.severity].fg }}>{KIND_LABEL[r.kind] ?? r.kind}</span>
                    </span>
                    <span className="tx-fix" style={{ fontSize: "0.84rem", color: "#33433E", lineHeight: 1.5 }}>
                      {r.note}<span style={{ display: "block", color: "#8A6420", marginTop: 4 }}>→ {r.fix}</span>
                      {r.days && r.days.length > 0 && <button type="button" className="tb-link-btn" style={{ color: "#0F2B25", fontWeight: 700, fontSize: "0.8rem", marginTop: 4 }} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide days ▲" : `Show the ${r.days.length} day${r.days.length === 1 ? "" : "s"} ▼`}</button>}
                      {open === r.id && r.days && (
                        <span style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>{r.days.map(d => <span key={d.date} style={{ fontSize: 12, padding: "3px 8px", borderRadius: 8, background: "#FBE3DE", color: "#B4321F", fontVariantNumeric: "tabular-nums" }}>{day(d.date)} · {inr(d.balance)}</span>)}</span>
                      )}
                    </span>
                    <span className="tx-amt" style={{ fontVariantNumeric: "tabular-nums", fontWeight: 800, whiteSpace: "nowrap", color: SEV[r.severity].fg }}>{r.kind === "cash_negative_day" ? `lowest ${inr(r.balance)}` : r.kind === "stock_item_negative" ? r.note.replace("Closing quantity ", "") : inr(r.balance)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
