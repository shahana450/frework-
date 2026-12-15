"use client";
import { cur, activeMoney } from "@/lib/money";
// Review and post the simple Date | Particulars | Debit | Credit | Narration template. Exact — no AI involved.
import { useEffect, useMemo, useState } from "react";
import { LEDGER_HEADS } from "@/lib/ledgerHeads";
import { useTally, tallyUrl } from "@/lib/tallyConnection";
import { readTallyLedgerGroups } from "@/lib/integrations/tallyClient";
import { headForTallyGroup } from "@/lib/integrations/tally";
import { GroupSelect, guessGroup } from "@/components/GroupChips";
import { useAutoDraft } from "@/lib/importDraft";

// Closest Tally ledger for a name: exact (ignoring case/spaces/punctuation), else one containing the other
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function bestMatch(name: string, ledgers: string[]): string | null {
  const k = key(name);
  if (!k) return null;
  const exact = ledgers.find(l => key(l) === k);
  if (exact) return exact;
  if (k.length < 3) return null;
  const close = ledgers.filter(l => { const lk = key(l); return lk.length >= 3 && (lk.startsWith(k) || k.startsWith(lk) || lk.includes(k)); });
  return close.length === 1 ? close[0] : null;
}
import { voucherOf, type SimpleEntry } from "@/lib/simpleTemplate";
import { supabase } from "@/lib/supabase";
import { tradeInvoiceMeta, rebuildTrade, resplitTrade, posCode, normRate, type TradeEntry, type TradeItem } from "@/lib/tradeTemplate";
import { partyDuplicates } from "@/lib/partyDuplicate";
import UploadProgress from "@/components/finance/UploadProgress";
import { natureOf, mainLedgerOf, isCashBankName, VOUCHER_LABEL, VOUCHER_TONE } from "@/lib/voucherNature";

const C = { ink: "#10241F", muted: "#5E6B66", line: "#E6DFD0", soft: "#FBF8F1", forest: "#0F2B25", gold: "#C99A4E", pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#C2321F", negSoft: "#FDECEA" };
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const inr = (n: number) => n ? n.toLocaleString(activeMoney().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";

export type SimpleDraft = { fileName: string; fileKey: string; entries: SimpleEntry[]; done: Record<number, string> };

export default function SimpleTemplateModal({ fileName, fileKey, entries: initialEntries, bizId, onClose, onPosted, initialDone }: { fileName: string; fileKey: string; entries: SimpleEntry[]; bizId: string; onClose: () => void; onPosted: (count: number, total: number, journals?: { id: string; date: string; entryNo: string }[]) => void; initialDone?: Record<number, string> }) {
  // Rows can be corrected here (Edit) before posting — no need to fix the file and upload again
  // A draft saved before Excel % cells were read right (0.18 kept as 0.18%) is recalculated at the real rate when reopened
  const [entries, setEntries] = useState<SimpleEntry[]>(() => initialEntries.map(e => {
    if (!("kind" in e)) return e;
    const t = e as TradeEntry;
    if (!t.items?.some(i => normRate(i.gst_rate) !== i.gst_rate)) return e;
    const items = t.items.map(i => {
      const rate = normRate(i.gst_rate);
      if (rate === i.gst_rate) return i;
      const tax = Math.round(i.taxable * rate) / 100, inter = i.igst > 0 && !i.cgst && !i.sgst;
      const cg = inter ? 0 : Math.round(tax * 50) / 100;
      return { ...i, gst_rate: rate, igst: inter ? tax : 0, cgst: cg, sgst: inter ? 0 : Math.round((tax - cg) * 100) / 100 };
    });
    return rebuildTrade({ ...t, items });
  }));
  // IGST vs CGST + SGST always against this business's own GSTIN (or state), looked up here — sheets read before the
  // business was known, and drafts saved earlier, are corrected: party GSTIN of another state → IGST, else CGST + SGST
  useEffect(() => {
    if (!bizId || !entries.some(e => "kind" in e && (e as TradeEntry).india !== false)) return;
    let off = false;
    void supabase.from("fw_fin_businesses").select("gstin,state").eq("id", bizId).maybeSingle().then(({ data }) => {
      const b = (data ?? {}) as { gstin?: string | null; state?: string | null };
      const g = String(b.gstin ?? "").trim().toUpperCase();
      const home = /^\d{2}/.test(g) ? g.slice(0, 2) : posCode(String(b.state ?? ""));
      if (off || !home) return;
      setEntries(list => list.map(e => {
        if (!("kind" in e)) return e;
        const t = e as TradeEntry;
        if (t.india === false || (t.home === home && !/GSTIN isn't saved/.test(t.warning ?? ""))) return e;
        const next = resplitTrade({ ...t, home, items: t.items.map(i => ({ ...i })) });
        rebuildTrade(next);
        const pg = (next.partyGstin ?? "").toUpperCase();
        if (pg && pg.slice(0, 2) !== home && !/\(IGST\)/.test(next.narration)) next.narration = next.narration.replace(`GSTIN ${pg}`, `GSTIN ${pg} (IGST)`);
        if (pg && pg.slice(0, 2) === home) next.narration = next.narration.replace(` (IGST)`, "");
        return next;
      }));
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizId, entries.length]);
  const [editing, setEditing] = useState<number | null>(null);
  const saveEdit =(next: SimpleEntry) => {
    setEntries(list => list.map(x => (x.row === next.row ? next : x)));
    setEditing(null);
    if (!next.error) setSel(s0 => new Set(s0).add(next.row));
  };
  const [done, setDone] = useState<Record<number, string>>(initialDone ?? {});      // row → entry no (resuming: rows posted earlier)
  const [sel, setSel] = useState<Set<number>>(() => new Set(entries.filter(e => !e.error && !(initialDone ?? {})[e.row]).map(e => e.row)));
  useAutoDraft<SimpleDraft>("simple-template", bizId, true, () => {
    const open = entries.filter(e => !e.error && !done[e.row]).length;
    return { title: `${fileName} · ${entries.length} template entries`, pending: open, posted: Object.keys(done).length, data: { fileName, fileKey, entries, done } };
  }, [done, entries]);
  const [failed, setFailed] = useState<Record<number, string>>({});
  // Same party, date and amount twice in this file — flagged before posting; the server also checks the books
  const fileDupes = useMemo(() => partyDuplicates(entries.filter(e => !e.error && "kind" in e).map(e => ({ key: String(e.row), date: e.date, party: (e as TradeEntry).party, amount: e.debit })), []), [entries]);
  const [allowDup, setAllowDup] = useState<Set<number>>(new Set());   // rows the user confirmed are not duplicates
  // When the review opens: rows already in the books (posted from this file before, or same party / date / amount) are
  // marked and unticked, so posting again never doubles them
  const [bookDupes, setBookDupes] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const rows = entries.filter(e => !e.error).map(e => ({ key: String(e.row), date: e.date, party: "kind" in e ? (e as TradeEntry).party : null, amount: e.debit, client_key: `tpl:${fileKey}:${e.row}`, ref: "kind" in e ? (e as TradeEntry).invoiceNo || null : null }));
    fetch("/api/finance/chat-book/dup-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, rows }) })
      .then(r => r.ok ? r.json() : null).then((d: { already?: Record<string, string>; dupes?: Record<string, string> } | null) => {
        if (!d) return;
        const already = Object.fromEntries(Object.entries(d.already ?? {}).map(([k, v]) => [Number(k), v]));
        if (Object.keys(already).length) setDone(prev => ({ ...already, ...prev }));
        setBookDupes(d.dupes ?? {});
        const drop = new Set([...Object.keys(d.dupes ?? {}), ...Object.keys(d.already ?? {})].map(Number));
        if (drop.size) setSel(s0 => new Set([...s0].filter(r => !drop.has(r))));
      }).catch(() => null).finally(() => setChecking(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [heads, setHeads] = useState<Record<string, string>>({});
  const [need, setNeed] = useState<{ account: string; suggested: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [postProg, setPostProg] = useState<{ done: number; total: number } | null>(null);
  // Template name → the ledger to use (a Tally ledger when one matches)
  const [rename, setRename] = useState<Record<string, string>>({});
  const tally = useTally();
  const [tallyLedgers, setTallyLedgers] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!need.length || tally.status !== "connected" || tallyLedgers) return;
    readTallyLedgerGroups(tallyUrl(), tally.company || null).then(g => {
      setTallyLedgers(g);
      const names = Object.keys(g);
      const auto: Record<string, string> = {}, autoHeads: Record<string, string> = {};
      for (const nd of need) {
        const m = bestMatch(nd.account, names);
        if (m) { auto[nd.account] = m; const h = headForTallyGroup(g[m]); if (h) autoHeads[nd.account] = h.key; }
      }
      setRename(r => ({ ...auto, ...r }));
      setHeads(h => ({ ...h, ...autoHeads }));
    }).catch(() => setTallyLedgers({}));
  }, [need, tally.status, tally.company, tallyLedgers]);
  const nameFor = (l: string) => (rename[l] ?? l).trim() || l;
  const [msg, setMsg] = useState("");
  const ok = entries.filter(e => !e.error), bad = entries.length - ok.length;
  const chosen = useMemo(() => ok.filter(e => sel.has(e.row) && !done[e.row]), [ok, sel, done]);
  // Change many ticked rows at once: voucher type and / or one ledger replaced by another
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkType, setBulkType] = useState("");
  const [bulkFrom, setBulkFrom] = useState("");
  const [bulkTo, setBulkTo] = useState("");
  // The voucher type each row will post as: the user's choice, else the nature of the transaction
  const vtOf = (e: SimpleEntry) => e.voucherType || natureOf(e);
  // Filters
  type View = "all" | "sales" | "purchase" | "journal" | "payment" | "receipt" | "other" | "attention" | "dupes";
  const [view, setView] = useState<View>("all");
  const isDupe = (e: SimpleEntry) => !!(fileDupes.get(String(e.row)) || bookDupes[String(e.row)] || /duplicate/i.test(failed[e.row] ?? ""));
  const inView = (e: SimpleEntry, v: View) => {
    const t = vtOf(e);
    if (v === "all") return true;
    if (v === "attention") return !!(e.error || failed[e.row] || ("kind" in e && (e as TradeEntry).warning));
    if (v === "dupes") return isDupe(e);
    if (v === "other") return ["contra", "debit_note", "credit_note"].includes(t);
    return t === v;
  };
  const shown = entries.filter(e => inView(e, view));
  const shownPickable = shown.filter(e => !e.error && !done[e.row]).map(e => e.row);
  const allShownPicked = shownPickable.length > 0 && shownPickable.every(r => sel.has(r));
  // AI suggestions: ledger + voucher type per row, applied one by one or all at once
  type Sug = { ledger: string; new: boolean; voucher_type: string; reason: string };
  const [sugs, setSugs] = useState<Record<number, Sug>>({});
  const [sugBusy, setSugBusy] = useState(false);
  const [sugMsg, setSugMsg] = useState("");
  async function suggest() {
    const rows = chosen.map(e => {
      const main = mainLedgerOf(e);
      const tr = "kind" in e ? (e as TradeEntry) : null;
      return { key: String(e.row), narration: e.narration, party: tr?.party ?? null, amount: e.debit, ledger: main ? (e.lineNames?.[main] || main) : null, paid_from: tr?.settledIn || (e.lines.find(l => l.credit > 0 && isCashBankName(l.ledger))?.ledger ?? null), kind: tr?.kind ?? null };
    });
    if (!rows.length) { setSugMsg("Tick the rows to classify first."); return; }
    setSugBusy(true); setSugMsg("");
    const r = await fetch("/api/finance/chat-book/suggest-ledgers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, rows }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setSugBusy(false);
    if (!r?.ok) { setSugMsg(d.error ?? "Couldn't get suggestions right now."); return; }
    const next: Record<number, Sug> = {};
    for (const it of (d.items ?? []) as (Sug & { key: string })[]) next[Number(it.key)] = { ledger: it.ledger, new: it.new, voucher_type: it.voucher_type, reason: it.reason };
    setSugs(prev => ({ ...prev, ...next }));
    setSugMsg(`✨ ${Object.keys(next).length} suggestion${Object.keys(next).length === 1 ? "" : "s"} ready (${d.credits ?? 1} AI credit${(d.credits ?? 1) === 1 ? "" : "s"}). Check them, then Apply.`);
  }
  function applySug(rows: number[]) {
    setEntries(list => list.map(e => {
      const g = sugs[e.row];
      if (!rows.includes(e.row) || !g) return e;
      const main = mainLedgerOf(e);
      const names = main && (e.lineNames?.[main] || main) !== g.ledger ? { ...(e.lineNames ?? {}), [main]: g.ledger } : e.lineNames;
      return { ...e, voucherType: g.voucher_type, lineNames: names };
    }));
    setSugs(prev => { const n = { ...prev }; for (const r of rows) delete n[r]; return n; });
  }
  const usedLedgers = useMemo(() => [...new Set(chosen.flatMap(e => e.lines.map(l => e.lineNames?.[l.ledger] || l.ledger)))].sort(), [chosen]);
  function applyBulk() {
    const to = bulkTo.trim();
    if (!bulkType && !(bulkFrom && to)) { setMsg("Choose a voucher type, or a ledger and the ledger to use instead."); return; }
    const rows = new Set(chosen.map(e => e.row));
    let changed = 0;
    setEntries(list => list.map(e => {
      if (!rows.has(e.row)) return e;
      let next = e;
      if (bulkType) next = { ...next, voucherType: bulkType };
      if (bulkFrom && to) {
        // The line may already carry a per-entry name; match on what is shown
        const hit = e.lines.find(l => (e.lineNames?.[l.ledger] || l.ledger) === bulkFrom);
        if (hit) next = { ...next, lineNames: { ...(next.lineNames ?? {}), [hit.ledger]: to } };
      }
      if (next !== e) changed++;
      return next;
    }));
    setBulkOpen(false); setBulkType(""); setBulkFrom(""); setBulkTo("");
    setMsg(`✓ Changed ${changed || rows.size} selected entr${(changed || rows.size) === 1 ? "y" : "ies"}. Check them, then post.`);
  }

  async function post() {
    if (!chosen.length) return;
    if (need.some(n => !heads[n.account])) { setMsg("Choose a group for each new ledger first."); return; }
    setBusy(true); setMsg("");
    let count = 0, total = 0;
    const journals: { id: string; date: string; entryNo: string }[] = [];
    for (let i = 0; i < chosen.length; i += 25) {
      const chunk = chosen.slice(i, i + 25);
      setPostProg({ done: i, total: chosen.length });
      setMsg(`Posting ${i + 1}–${i + chunk.length} of ${chosen.length}…`);
      const items = chunk.map(e => {
        // Sales / Purchase template rows post as Sales / Purchase vouchers with their invoice details (GSTR-1, ITC, the invoice)
        const tr = "kind" in e ? e as TradeEntry : null;
        return {
        ref: String(e.row), client_key: `tpl:${fileKey}:${e.row}`, original_message: `${fileName} row ${e.row}: ${e.narration}`, confirm_duplicate: allowDup.has(e.row), type_locked: !!e.voucherType,
        party_name: tr?.party ?? null, gst_invoice: tr ? tradeInvoiceMeta(tr) : undefined,
        transaction: { status: "complete", transaction_date: e.date, transaction_type: e.voucherType || natureOf(e), narrative: e.narration.slice(0, 200), amount: e.debit,
          party_name: tr?.party ?? null, party_type: tr ? (tr.kind === "sales" ? "customer" : "supplier") : null, invoice_number: tr?.invoiceNo || null, payment_mode: null, bank_account_name: null,
          lines: e.lines.map(l => ({ account: nameFor(e.lineNames?.[l.ledger] || l.ledger), debit: l.debit, credit: l.credit, confidence: 1, is_new_account: false, suggested_type: null })),
          needs_clarification: [], warnings: [], confidence: 1 },
      }; });
      const r = await fetch("/api/finance/chat-book/confirm-batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items, business_id: bizId, account_heads: Object.fromEntries(Object.entries(heads).map(([k, v]) => [nameFor(k), v])), source: "template" }) });
      const d = await r.json().catch(() => ({}));
      if (d.needs_heads?.length) {
        // Names come back as sent (possibly renamed) — map them to the template names shown in the panel
        const back = Object.fromEntries(Object.entries(rename).map(([k, v]) => [v, k]));
        d.needs_heads = d.needs_heads.map((x: { account: string; suggested: string }) => ({ ...x, account: back[x.account] ?? x.account }));
        const sideOf = (acct: string): "in" | "out" | null => {
          for (const en of entries) for (const l of en.lines) if (l.ledger === acct) {
            const kind = voucherOf(en.lines);
            if (kind === "receipt") return "in";
            if (kind === "payment") return "out";
          }
          return null;
        };
        setNeed(d.needs_heads); setHeads(h => ({ ...Object.fromEntries(d.needs_heads.map((n: { account: string; suggested: string }) => [n.account, guessGroup(n.account, sideOf(n.account))])), ...h })); setBusy(false); setMsg("New ledgers found — check the ✓ group for each and press Post again."); return; }
      if (!r.ok) { setBusy(false); setMsg(d.error ?? "Couldn't post. Nothing in this batch was saved."); return; }
      const posted = Object.fromEntries(((d.results ?? []) as { ref: string; entry_no: string }[]).map(x => [Number(x.ref), x.entry_no]));
      setDone(p => ({ ...p, ...posted }));
      setFailed(p => ({ ...p, ...Object.fromEntries(((d.failures ?? []) as { ref: string; error: string }[]).map(f => [Number(f.ref), f.error])) }));
      for (const e of chunk) if (posted[e.row]) { count++; total += e.debit; }
      for (const x of (d.results ?? []) as { ref: string; entry_no: string; journal_id: string; already?: boolean }[]) { const e = chunk.find(c => String(c.row) === x.ref); if (e && !x.already) journals.push({ id: x.journal_id, date: e.date, entryNo: x.entry_no }); }
    }
    setBusy(false); setNeed([]);
    setMsg(`✓ ${count} of ${chosen.length} posted.`);
    if (count) onPosted(count, total, journals);
  }

  const btn = (primary: boolean): React.CSSProperties => ({ height: 42, padding: "0 18px", borderRadius: 11, border: primary ? "none" : `1px solid #D8CDB4`, background: primary ? C.forest : "#FFFFFF", color: primary ? "#FFFFFF" : C.ink, fontWeight: 800, fontSize: 14, cursor: busy ? "wait" : "pointer", fontFamily: "inherit" });

  return (
    <div role="dialog" aria-modal="true" aria-label="Review template entries" style={{ position: "fixed", inset: 0, zIndex: 9000, background: "rgba(15,43,37,0.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#F6F1E7", borderRadius: 20, width: "100%", maxWidth: 1120, maxHeight: "94vh", display: "flex", flexDirection: "column", overflow: "hidden", color: C.ink, boxShadow: "0 30px 80px -30px rgba(0,0,0,0.6)" }}>
        <div style={{ background: C.forest, color: "#FFFFFF", padding: "16px 20px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "1.3rem", fontWeight: 700 }}>Bulk entries</div>
            <div style={{ fontSize: 13, color: "#C9D3CE", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fileName} · {entries.length} entries{bad ? ` · ${bad} need fixing in the file` : ""}{checking ? " · checking for duplicates…" : Object.keys(bookDupes).length || Object.keys(done).length ? ` · ${Object.keys(done).length} already posted · ${Object.keys(bookDupes).length} possible duplicate${Object.keys(bookDupes).length === 1 ? "" : "s"} unticked` : " · no duplicates found in your books"}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: "#D9B56F", fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        <div style={{ background: "#FFFFFF", borderBottom: `1px solid ${C.line}`, padding: "10px 20px", display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 800, fontSize: 13, marginRight: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={allShownPicked} onChange={() => setSel(s0 => { const n = new Set(s0); if (allShownPicked) shownPickable.forEach(r => n.delete(r)); else shownPickable.forEach(r => n.add(r)); return n; })} style={{ width: 16, height: 16 }} />
              Select all{view !== "all" ? " shown" : ""}
            </label>
            {([["all", "All"], ["sales", "Sales"], ["purchase", "Purchase"], ["journal", "Journal"], ["payment", "Payment"], ["receipt", "Receipt"], ["other", "Contra & notes"], ["attention", "Needs attention"], ["dupes", "Duplicates"]] as [View, string][]).map(([k, l]) => {
              const n = entries.filter(e => inView(e, k)).length;
              if (!n && k !== "all" && view !== k) return null;
              const tone = VOUCHER_TONE[k];
              return <button key={k} onClick={() => setView(k)} style={{ height: 30, padding: "0 11px", borderRadius: 999, border: `1px solid ${view === k ? C.forest : C.line}`, background: view === k ? C.forest : tone ? tone[0] : "#FFFFFF", color: view === k ? "#FFFFFF" : tone ? tone[1] : C.ink, fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>{l} <span style={{ opacity: 0.75 }}>{n}</span></button>;
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button onClick={suggest} disabled={sugBusy || !chosen.length} style={{ height: 36, padding: "0 14px", borderRadius: 10, border: "none", background: "linear-gradient(160deg,#F0D392,#C9A24A)", color: "#10241F", fontWeight: 900, fontSize: 13, cursor: sugBusy ? "wait" : "pointer", opacity: !chosen.length ? 0.5 : 1, fontFamily: "inherit" }}>{sugBusy ? "✨ Thinking…" : `✨ Suggest ledger & voucher type with AI (${chosen.length} · ~${Math.max(1, Math.ceil(chosen.length / 10))} credit${Math.ceil(chosen.length / 10) > 1 ? "s" : ""})`}</button>
            {Object.keys(sugs).length > 0 && <button onClick={() => applySug(Object.keys(sugs).map(Number))} style={{ height: 36, padding: "0 14px", borderRadius: 10, border: `1px solid ${C.forest}`, background: C.forest, color: "#FFFFFF", fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Apply all {Object.keys(sugs).length} suggestions</button>}
            <button onClick={() => { setBulkOpen(o => !o); setMsg(""); }} disabled={!chosen.length} style={{ height: 36, padding: "0 14px", borderRadius: 10, border: `1px solid ${C.line}`, background: "#FFFFFF", color: C.ink, fontWeight: 800, fontSize: 13, cursor: "pointer", opacity: chosen.length ? 1 : 0.5, fontFamily: "inherit" }}>Change ledger / type ({chosen.length})</button>
            {sugMsg && <span role="status" style={{ fontSize: 12.5, fontWeight: 700, color: sugMsg.startsWith("✨") ? C.pos : C.neg }}>{sugMsg}</span>}
          </div>
        </div>

        {need.length > 0 && (
          <div style={{ background: "#FFF4DB", padding: "12px 20px", display: "flex", flexDirection: "column", gap: 8, maxHeight: "40vh", overflowY: "auto", flexShrink: 0, borderBottom: "1px solid #EADBB8" }}>
            <b style={{ fontSize: 14 }}>{need.length} new ledger{need.length === 1 ? "" : "s"} — we picked the likely group (✓). Change any that are wrong, then post. <span style={{ fontWeight: 400, color: C.muted }}>(Scroll this box; the Post button stays below.)</span></b>
            <span style={{ fontSize: 12.5, color: C.muted }}>{tally.status === "connected" ? (tallyLedgers ? `${Object.keys(tallyLedgers).length} ledgers loaded from Tally${tally.company ? ` (${tally.company})` : ""}. Matches are filled in — change any you like.` : "Loading ledgers from Tally…") : "Connect Tally (Tally page) to pick from your Tally ledgers."}</span>
            {tallyLedgers && <datalist id="tally-ledgers">{Object.keys(tallyLedgers).sort().map(l => <option key={l} value={l}>{tallyLedgers[l]}</option>)}</datalist>}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {need.map(nd => {
                const chosen = nameFor(nd.account), parent = tallyLedgers?.[chosen];
                return (
                  <div key={nd.account} style={{ display: "grid", gridTemplateColumns: "minmax(110px,160px) minmax(0,0.8fr) minmax(0,1.6fr)", gap: 8, alignItems: "center", fontSize: 13, background: "#FFFFFF", borderRadius: 10, padding: "8px 10px" }}>
                    <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={nd.account}>{nd.account}</b>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>Ledger to use{parent ? " · in Tally ✓" : ""}</span>
                      <input list="tally-ledgers" value={rename[nd.account] ?? nd.account} onChange={e => { const v = e.target.value; setRename(r => ({ ...r, [nd.account]: v })); const p = tallyLedgers?.[v]; const h = p ? headForTallyGroup(p) : null; if (h) setHeads(x => ({ ...x, [nd.account]: h.key })); }}
                        placeholder={tallyLedgers ? "Type to search Tally ledgers" : nd.account} style={{ height: 38, borderRadius: 8, border: `1px solid ${parent ? "rgba(11,122,85,0.45)" : C.line}`, padding: "0 10px", fontSize: 13.5, fontFamily: "inherit", color: C.ink }} />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>Group{parent ? ` · Tally: ${parent}` : ""}</span>
                      <GroupSelect label={`Group for ${nd.account}`} value={heads[nd.account] ?? ""} onChange={k => setHeads(h => ({ ...h, [nd.account]: k }))} />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ flex: 1, minHeight: 140, overflowY: "auto", padding: "14px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
          {checking && <UploadProgress title="Checking your books for duplicates" steps={["Read file", "Check", "Post"]} step={1} note="Rows already in your books are unticked for you." />}
          {!shown.length && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>Nothing in this view.</div>}
          {shown.map(e => {
            const posted = done[e.row], fail = failed[e.row];
            const vt = vtOf(e), tone = VOUCHER_TONE[vt] ?? ["#EFE8D9", C.ink], g = sugs[e.row];
            return (
              <div key={e.row} style={{ background: "#FFFFFF", border: `1px solid ${e.error || fail ? "#E8A59B" : C.line}`, borderRadius: 14, padding: "10px 14px", opacity: posted ? 0.7 : 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 13.5 }}>
                  <input type="checkbox" aria-label={`Select row ${e.row}`} disabled={!!e.error || !!posted} checked={sel.has(e.row) && !e.error} onChange={() => setSel(s => { const n = new Set(s); if (n.has(e.row)) n.delete(e.row); else n.add(e.row); return n; })} />
                  <span style={{ fontFamily: MONO, color: C.muted }}>{e.date}</span>
                  <span title={e.voucherType ? "Chosen by you" : "From the nature of the transaction"} style={{ fontSize: 12, fontWeight: 900, padding: "3px 9px", borderRadius: 999, background: tone[0], color: tone[1], whiteSpace: "nowrap" }}>{VOUCHER_LABEL[vt] ?? vt}{e.voucherType ? " ✓" : ""}</span>
                  <b style={{ flex: 1, minWidth: 160 }}>{e.narration}</b>
                  <span style={{ fontFamily: MONO, fontWeight: 600 }}>{cur()}{inr(e.debit)}</span>
                  <span style={{ fontSize: 12, color: C.muted }}>row {e.row}</span>
                  {posted && <span style={{ fontSize: 12, fontWeight: 800, color: C.pos, background: C.posSoft, padding: "2px 8px", borderRadius: 6 }}>✓ {posted}</span>}
                  {!posted && editing !== e.row && <button onClick={() => setEditing(e.row)} style={{ height: 28, padding: "0 11px", borderRadius: 8, border: `1px solid ${C.forest}`, background: "#FFFFFF", color: C.forest, fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>✎ Edit</button>}
                </div>
                {g && !posted && (
                  <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "7px 10px", borderRadius: 10, background: "linear-gradient(120deg,#FFF8E6,#FFFDF6)", border: "1px solid #EAD7A4", fontSize: 12.5 }}>
                    <span style={{ fontWeight: 900, color: "#8A6A1C" }}>✨ AI suggests</span>
                    <span><b>{g.ledger}</b>{g.new ? <i style={{ color: C.muted }}> (new ledger)</i> : null} · <b>{VOUCHER_LABEL[g.voucher_type] ?? g.voucher_type}</b></span>
                    <span style={{ color: C.muted, flex: 1, minWidth: 140 }}>— {g.reason}</span>
                    <button onClick={() => applySug([e.row])} style={{ height: 26, padding: "0 10px", borderRadius: 8, border: "none", background: C.forest, color: "#FFFFFF", fontWeight: 800, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>Apply</button>
                    <button onClick={() => setSugs(x => { const n = { ...x }; delete n[e.row]; return n; })} aria-label="Dismiss suggestion" style={{ height: 26, padding: "0 8px", borderRadius: 8, border: `1px solid ${C.line}`, background: "#FFFFFF", color: C.muted, fontSize: 12, cursor: "pointer" }}>✕</button>
                  </div>
                )}
                {editing === e.row && ("kind" in e
                  ? <TradeEditor entry={e as TradeEntry} onSave={saveEdit} onCancel={() => setEditing(null)} />
                  : <LinesEditor entry={e} onSave={saveEdit} onCancel={() => setEditing(null)} />)}
                <table style={{ width: "100%", marginTop: 6, fontSize: 13, borderCollapse: "collapse" }}>
                  <tbody>{e.lines.map((l, k) => (
                    <tr key={k} style={{ borderTop: `1px solid ${C.soft}` }}>
                      <td style={{ padding: "3px 0", paddingLeft: l.credit ? 22 : 0 }}>{l.debit ? "Dr" : "Cr"} {nameFor(e.lineNames?.[l.ledger] || l.ledger)}{nameFor(e.lineNames?.[l.ledger] || l.ledger) !== l.ledger && <span style={{ color: C.muted, fontSize: 12 }}> (was {l.ledger})</span>}</td>
                      <td style={{ textAlign: "right", fontFamily: MONO, width: 140 }}>{inr(l.debit)}</td>
                      <td style={{ textAlign: "right", fontFamily: MONO, width: 140 }}>{inr(l.credit)}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {(e.error || fail) && <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 600, color: C.neg }}>⚠ {e.error ?? fail} {!posted && editing !== e.row && <button onClick={() => setEditing(e.row)} style={{ marginLeft: 6, border: "none", background: "none", color: C.forest, fontWeight: 800, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit" }}>Fix it here</button>}</div>}
                {!posted && (fileDupes.get(String(e.row)) || bookDupes[String(e.row)] || /duplicate/i.test(fail ?? "")) && !allowDup.has(e.row) && (
                  <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 600, color: "#8A5A00", background: "#FFF4DB", borderRadius: 8, padding: "6px 9px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ flex: 1, minWidth: 200 }}>⚠ Possible duplicate: {bookDupes[String(e.row)] ?? fileDupes.get(String(e.row)) ?? (fail ?? "").replace(/^Possible duplicate\s*[—-]\s*not posted\.\s*/i, "")}{bookDupes[String(e.row)] || fileDupes.get(String(e.row)) ? " Unticked — it won't be posted unless you confirm." : ""}</span>
                    <button onClick={() => { setAllowDup(s0 => new Set(s0).add(e.row)); setSel(s0 => new Set(s0).add(e.row)); setFailed(f => { const n = { ...f }; delete n[e.row]; return n; }); }} style={{ height: 28, padding: "0 10px", borderRadius: 8, border: "1px solid #8A5A00", background: "#FFFFFF", color: "#8A5A00", fontWeight: 800, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>Not a duplicate — post anyway</button>
                  </div>
                )}
                {!e.error && "kind" in e && (e as TradeEntry).warning && <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 600, color: "#8A5A00", background: "#FFF4DB", borderRadius: 8, padding: "6px 9px" }}>⚠ {(e as TradeEntry).warning}</div>}
              </div>
            );
          })}
        </div>

        {busy && postProg && (
          <div style={{ padding: "10px 20px", background: "#FBF8F1", borderTop: `1px solid ${C.line}`, flexShrink: 0 }}>
            <UploadProgress title={`Posting ${postProg.total} entr${postProg.total === 1 ? "y" : "ies"}`} done={postProg.done} total={postProg.total} steps={["Checked", "Posting", "Open Books"]} step={1} note="Keep this window open until it finishes — each entry is checked and numbered as it posts." />
          </div>
        )}
        {bulkOpen && chosen.length > 0 && (
          <div style={{ borderTop: `1px solid ${C.line}`, background: "#FBF8F1", padding: "12px 20px", flexShrink: 0, display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", alignItems: "end" }}>
            <label style={lab}>Voucher type for {chosen.length} selected
              <select value={bulkType} onChange={e => setBulkType(e.target.value)} style={field}>
                <option value="">Keep as they are</option>
                {VTYPES.filter(([k]) => k).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label style={lab}>Replace ledger
              <select value={bulkFrom} onChange={e => setBulkFrom(e.target.value)} style={field}>
                <option value="">No ledger change</option>
                {usedLedgers.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label style={lab}>With
              <input list="tally-ledgers" value={bulkTo} onChange={e => setBulkTo(e.target.value)} disabled={!bulkFrom} placeholder={bulkFrom ? "Ledger to use instead" : "Choose a ledger first"} style={field} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setBulkOpen(false)} style={edBtn(false)}>Cancel</button>
              <button onClick={applyBulk} style={edBtn(true)}>Apply to {chosen.length}</button>
            </div>
          </div>
        )}
        <div style={{ borderTop: `1px solid ${C.line}`, background: "#FFFFFF", padding: "12px 20px", flexShrink: 0, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button onClick={() => { setBulkOpen(o => !o); setMsg(""); }} disabled={!chosen.length} style={{ ...btn(false), opacity: chosen.length ? 1 : 0.5 }}>Change selected ({chosen.length})</button>
          <button onClick={() => setSel(new Set(chosen.length === ok.filter(e => !done[e.row]).length ? [] : ok.map(e => e.row)))} style={btn(false)}>{chosen.length === ok.filter(e => !done[e.row]).length ? "Clear" : "Select all"}</button>
          <span role="status" style={{ flex: 1, fontSize: 13.5, fontWeight: 600, color: msg.startsWith("✓") ? C.pos : C.muted }}>{msg || `${chosen.length} selected · ${cur()}${inr(chosen.reduce((s, e) => s + e.debit, 0)) || "0.00"}`}</span>
          <button onClick={onClose} style={btn(false)}>Close</button>
          <button onClick={post} disabled={busy || !chosen.length} style={{ ...btn(true), opacity: busy || !chosen.length ? 0.55 : 1 }}>{busy ? "Posting…" : `Post ${chosen.length} entr${chosen.length === 1 ? "y" : "ies"}`}</button>
        </div>
      </div>
    </div>
  );
}

export const VTYPES: [string, string][] = [["", "As read from the file"], ["sales", "Sales"], ["purchase", "Purchase"], ["journal", "Journal"], ["payment", "Payment"], ["receipt", "Receipt"], ["contra", "Contra"], ["debit_note", "Debit note"], ["credit_note", "Credit note"]];

const field: React.CSSProperties = { height: 36, borderRadius: 8, border: "1px solid #D8CDB4", padding: "0 9px", fontSize: 13.5, fontFamily: "inherit", color: "#10241F", background: "#FFFFFF", width: "100%", minWidth: 0 };
const lab: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 3, fontSize: 12, fontWeight: 700, color: "#5E6B66", minWidth: 0 };
const num = (v: string) => { const n = Number(String(v).replace(/[,\s₹%]/g, "")); return isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const edBox: React.CSSProperties = { marginTop: 10, padding: 12, borderRadius: 12, background: "#FBF8F1", border: "1px dashed #C99A4E", display: "flex", flexDirection: "column", gap: 10 };
const edBtn = (primary: boolean): React.CSSProperties => ({ height: 34, padding: "0 14px", borderRadius: 9, border: primary ? "none" : "1px solid #D8CDB4", background: primary ? "#0F2B25" : "#FFFFFF", color: primary ? "#FFFFFF" : "#10241F", fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit" });

/** Sales / Purchase row: invoice details and each line's taxable value, GST % and tax amounts. */
function TradeEditor({ entry, onSave, onCancel }: { entry: TradeEntry; onSave: (e: SimpleEntry) => void; onCancel: () => void }) {
  const [d, setD] = useState({ date: entry.date, invoiceNo: entry.invoiceNo, party: entry.party, partyGstin: entry.partyGstin, ledger: entry.ledger ?? (entry.kind === "sales" ? "Sales" : "Purchase"), invoiceValue: entry.invoiceValue ? String(entry.invoiceValue) : "" });
  const [items, setItems] = useState<TradeItem[]>(entry.items.map(i => ({ ...i })));
  const [vtype, setVtype] = useState(entry.voucherType ?? "");
  const [names, setNames] = useState<Record<string, string>>({ ...(entry.lineNames ?? {}) });
  const [err, setErr] = useState("");
  const india = entry.india !== false;
  // A new taxable value or rate works the tax out again, keeping the same split (CGST + SGST, or IGST)
  const setItem = (k: number, key: "taxable" | "gst_rate" | "cgst" | "sgst" | "igst", raw: string) => setItems(list => list.map((it, j) => {
    if (j !== k) return it;
    const v = key === "gst_rate" ? normRate(num(raw)) : num(raw);
    const n = { ...it, [key]: v } as TradeItem;
    if (key === "taxable" || key === "gst_rate") {
      const tax = r2(n.taxable * n.gst_rate / 100), inter = !india || (it.igst > 0 && !it.cgst && !it.sgst);
      n.igst = inter ? tax : 0; n.cgst = inter ? 0 : r2(tax / 2); n.sgst = inter ? 0 : r2(tax - n.cgst);
      if (!entry.itemWise) n.rate = n.taxable;
    }
    return n;
  }));
  const save = () => {
    if (!ISO.test(d.date)) return setErr("Choose a date.");
    if (!d.party.trim()) return setErr(`Type the ${entry.kind === "sales" ? "customer" : "supplier"} name.`);
    if (!items.some(i => i.taxable > 0)) return setErr("Enter the taxable value.");
    const cleanNames = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v && v !== k));
    const next: TradeEntry = { ...entry, date: d.date, invoiceNo: d.invoiceNo.trim(), party: d.party.trim(), partyGstin: d.partyGstin.trim().toUpperCase(), ledger: d.ledger.trim() || entry.ledger, invoiceValue: num(d.invoiceValue) || null, items, error: null, voucherType: vtype || null, lineNames: cleanNames };
    const sale = entry.kind === "sales";
    next.narration = `${sale ? "Sale to" : "Purchase from"} ${next.party}${next.invoiceNo ? ` · ${sale ? "Inv" : "Bill"} ${next.invoiceNo}` : ""}`;
    onSave(rebuildTrade(next.partyGstin !== (entry.partyGstin ?? "").trim().toUpperCase() ? resplitTrade(next) : next));
  };
  const total = r2(items.reduce((s0, i) => s0 + i.taxable + i.cgst + i.sgst + i.igst, 0));
  return (
    <div style={edBox}>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        <label style={lab}>Date<input type="date" value={d.date} onChange={x => setD({ ...d, date: x.target.value })} style={field} /></label>
        <label style={lab}>{entry.kind === "sales" ? "Invoice no" : "Bill no"}<input value={d.invoiceNo} onChange={x => setD({ ...d, invoiceNo: x.target.value })} style={field} /></label>
        <label style={lab}>{entry.kind === "sales" ? "Customer" : "Supplier"}<input value={d.party} onChange={x => setD({ ...d, party: x.target.value })} style={field} /></label>
        <label style={lab}>GSTIN<input value={d.partyGstin} onChange={x => setD({ ...d, partyGstin: x.target.value })} style={field} maxLength={15} /></label>
        <label style={lab}>{entry.kind === "sales" ? "Sales ledger" : "Purchase ledger"}<input value={d.ledger} onChange={x => setD({ ...d, ledger: x.target.value })} style={field} /></label>
        <label style={lab}>Invoice value (optional)<input inputMode="decimal" value={d.invoiceValue} onChange={x => setD({ ...d, invoiceValue: x.target.value })} style={field} placeholder={total.toFixed(2)} /></label>
        <label style={lab}>Voucher type<select value={vtype} onChange={x => setVtype(x.target.value)} style={field}>{VTYPES.map(([k, l]) => <option key={k} value={k}>{k ? l : `${l} (${entry.kind === "sales" ? "Sales" : "Purchase"})`}</option>)}</select></label>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 10, background: "#FFFFFF" }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: "#5E6B66" }}>LEDGERS ON THIS ENTRY — type another name to use a different ledger (a new name is created)</div>
        {entry.lines.filter(l => l.ledger !== entry.party && l.ledger !== entry.settledIn && l.ledger !== (entry.ledger ?? "")).map(l => (
          <label key={l.ledger} style={{ ...lab, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <span style={{ minWidth: 120, fontSize: 12.5, color: "#10241F" }}>{l.debit ? "Dr" : "Cr"} {l.ledger}</span>
            <input value={names[l.ledger] ?? ""} onChange={x => setNames(n => ({ ...n, [l.ledger]: x.target.value }))} placeholder={`Keep “${l.ledger}”`} style={{ ...field, height: 32 }} />
          </label>
        ))}
      </div>
      {items.map((it, k) => (
        <div key={k} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", padding: 8, borderRadius: 10, background: "#FFFFFF" }}>
          {items.length > 1 && <div style={{ gridColumn: "1 / -1", fontSize: 12, fontWeight: 800 }}>{it.desc || `Line ${k + 1}`}</div>}
          <label style={lab}>Taxable value<input inputMode="decimal" value={it.taxable} onChange={x => setItem(k, "taxable", x.target.value)} style={field} /></label>
          <label style={lab}>{india ? "GST %" : "VAT %"}<input inputMode="decimal" value={it.gst_rate} onChange={x => setItem(k, "gst_rate", x.target.value)} style={field} /></label>
          {india && <label style={lab}>CGST<input inputMode="decimal" value={it.cgst} onChange={x => setItem(k, "cgst", x.target.value)} style={field} /></label>}
          {india && <label style={lab}>SGST<input inputMode="decimal" value={it.sgst} onChange={x => setItem(k, "sgst", x.target.value)} style={field} /></label>}
          <label style={lab}>{india ? "IGST" : "VAT"}<input inputMode="decimal" value={it.igst} onChange={x => setItem(k, "igst", x.target.value)} style={field} /></label>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ flex: 1, fontSize: 13, color: err ? "#C2321F" : "#5E6B66", fontWeight: err ? 700 : 500 }}>{err || `Taxable + tax = ${total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}. A difference up to 1 from the invoice value goes to Round Off.`}</span>
        <button onClick={onCancel} style={edBtn(false)}>Cancel</button>
        <button onClick={save} style={edBtn(true)}>Save changes</button>
      </div>
    </div>
  );
}

/** Journal template row: date, narration and each ledger's debit / credit — saved only when both sides are equal. */
function LinesEditor({ entry, onSave, onCancel }: { entry: SimpleEntry; onSave: (e: SimpleEntry) => void; onCancel: () => void }) {
  const [date, setDate] = useState(entry.date);
  const [narration, setNarration] = useState(entry.narration);
  const [lines, setLines] = useState(entry.lines.map(l => ({ ledger: entry.lineNames?.[l.ledger] || l.ledger, debit: l.debit ? String(l.debit) : "", credit: l.credit ? String(l.credit) : "" })));
  const [vtype, setVtype] = useState(entry.voucherType ?? "");
  const [err, setErr] = useState("");
  const dr = r2(lines.reduce((s0, l) => s0 + num(l.debit), 0)), cr = r2(lines.reduce((s0, l) => s0 + num(l.credit), 0));
  const set = (k: number, key: "ledger" | "debit" | "credit", v: string) => setLines(ls => ls.map((l, j) => (j === k ? { ...l, [key]: v, ...(key === "debit" && v ? { credit: "" } : key === "credit" && v ? { debit: "" } : {}) } : l)));
  const save = () => {
    if (!ISO.test(date)) return setErr("Choose a date.");
    const clean = lines.filter(l => l.ledger.trim() && (num(l.debit) || num(l.credit))).map(l => ({ ledger: l.ledger.trim(), debit: r2(num(l.debit)), credit: r2(num(l.credit)) }));
    if (clean.length < 2) return setErr("An entry needs at least two ledgers with amounts.");
    if (Math.abs(dr - cr) > 0.005 || !dr) return setErr(`Debit (${dr.toFixed(2)}) and credit (${cr.toFixed(2)}) must be equal.`);
    onSave({ ...entry, date, narration: narration.trim() || entry.narration, lines: clean, debit: dr, credit: cr, error: null, voucherType: vtype || null, lineNames: {} });
  };
  return (
    <div style={edBox}>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(140px, 170px) minmax(140px, 170px) 1fr" }}>
        <label style={lab}>Date<input type="date" value={date} onChange={x => setDate(x.target.value)} style={field} /></label>
        <label style={lab}>Voucher type<select value={vtype} onChange={x => setVtype(x.target.value)} style={field}>{VTYPES.map(([k, l]) => <option key={k} value={k}>{k ? l : `${l} (${voucherOf(entry.lines)})`}</option>)}</select></label>
        <label style={lab}>Narration<input value={narration} onChange={x => setNarration(x.target.value)} style={field} /></label>
      </div>
      {lines.map((l, k) => (
        <div key={k} style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) 30px", alignItems: "end" }}>
          <label style={lab}>Ledger<input value={l.ledger} onChange={x => set(k, "ledger", x.target.value)} style={field} /></label>
          <label style={lab}>Debit<input inputMode="decimal" value={l.debit} onChange={x => set(k, "debit", x.target.value)} style={field} /></label>
          <label style={lab}>Credit<input inputMode="decimal" value={l.credit} onChange={x => set(k, "credit", x.target.value)} style={field} /></label>
          <button aria-label={`Remove ${l.ledger || "line"}`} onClick={() => setLines(ls => ls.filter((_, j) => j !== k))} style={{ height: 36, border: "none", background: "none", color: "#C2321F", fontSize: 18, cursor: "pointer" }}>×</button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => setLines(ls => [...ls, { ledger: "", debit: "", credit: "" }])} style={edBtn(false)}>+ Add line</button>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: err || Math.abs(dr - cr) > 0.005 ? "#C2321F" : "#0B7A55" }}>{err || `Debit ${dr.toFixed(2)} · Credit ${cr.toFixed(2)}${Math.abs(dr - cr) > 0.005 ? ` · difference ${(dr - cr).toFixed(2)}` : " ✓"}`}</span>
        <button onClick={onCancel} style={edBtn(false)}>Cancel</button>
        <button onClick={save} style={edBtn(true)}>Save changes</button>
      </div>
    </div>
  );
}
