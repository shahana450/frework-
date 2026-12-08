"use client";
// Find duplicate vouchers in Tally and remove the extra copies — from Tally (by GUID, then checked by reading Tally again)
// and, where FreBook holds the same entry, from FreBook too (cancelled by a reversal entry, kept in the audit trail).
import { useState } from "react";
import { tallyFetch, monthsInRange, parseTallyVouchers } from "@/lib/tallyUtils";
import { findDuplicates, uniqueVouchers, vouchersWithIdsXml, deleteAttempts, deletedInReply, freworkIdOf, freworkNoOf, type DupGroup, type DupVoucher } from "@/lib/tallyDuplicates";

const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
type Match = { id: string; entry_no: string; deleted: boolean; how: string };
type Res = { ok: boolean; text: string };

export default function DuplicatesPanel({ bizId, tallyUrl, company, from, to, connected }: { bizId: string | null; tallyUrl: string; company: string; from: string; to: string; connected: boolean }) {
  const [busy, setBusy] = useState("");
  const [groups, setGroups] = useState<DupGroup[] | null>(null);
  const [scanned, setScanned] = useState(0);
  const [matches, setMatches] = useState<Record<string, Match>>({});
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [inTally, setInTally] = useState(true);
  const [inBook, setInBook] = useState(true);
  const [reason, setReason] = useState("Duplicate entry");
  const [results, setResults] = useState<Record<string, Res>>({});
  const [err, setErr] = useState("");
  const [showNumber, setShowNumber] = useState(false);
  const [read, setRead] = useState<DupVoucher[]>([]);   // every voucher read, to know if a number is unique

  async function scan() {
    if (!connected || !from || !to) return;
    setErr(""); setResults({}); setGroups(null); setPick(new Set());
    const all: DupVoucher[] = [];
    try {
      const months = monthsInRange(from, to);
      for (let i = 0; i < months.length; i++) {
        setBusy(`Reading ${months[i].label} from Tally (${i + 1}/${months.length})…`);
        // Tally may send vouchers outside the month asked for: keep only this month's, so none is counted twice
        try { all.push(...(parseTallyVouchers(await (await tallyFetch(tallyUrl, vouchersWithIdsXml(months[i].from, months[i].to, company || null), 45000)).text()) as DupVoucher[]).filter(v => v.date >= months[i].from && v.date <= months[i].to)); }
        catch { /* a month that fails is skipped; the count says how many were read */ }
      }
      const unique = uniqueVouchers(all);
      setScanned(unique.length); setRead(unique as DupVoucher[]);
      setBusy("Looking for copies…");
      const g = findDuplicates(unique);
      setGroups(g);
      // Extra copies of exact duplicates are ticked; "same number" groups are left for you to judge
      setPick(new Set(g.filter(x => x.kind === "exact").flatMap(x => x.vouchers.filter(v => v.key !== x.keep).map(v => v.key))));
      const vs = g.flatMap(x => x.vouchers);
      if (bizId && vs.length) {
        const r = await fetch("/api/finance/integrations/tally/duplicates", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ business_id: bizId, vouchers: vs.map(v => ({ key: v.key, fw_id: freworkIdOf(v), fw_no: freworkNoOf(v), date: v.date, type: v.voucherType, number: v.voucherNumber, total: v.total })) }) });
        const d = await r.json().catch(() => ({}));
        setMatches(r.ok ? d.matches ?? {} : {});
      } else setMatches({});
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't read Tally."); }
    finally { setBusy(""); }
  }

  async function remove() {
    if (!groups || !bizId) return;
    const chosen = groups.flatMap(g => g.vouchers).filter(v => pick.has(v.key));
    if (!chosen.length) return;
    const book = inBook ? chosen.map(v => matches[v.key]).filter((m): m is Match => !!m && !m.deleted) : [];
    if (inBook && book.length && reason.trim().length < 4) { setErr("Type a reason for the audit trail (at least 4 letters)."); return; }
    const parts = [inTally ? `delete ${chosen.length} voucher${chosen.length === 1 ? "" : "s"} from Tally${company ? ` (${company})` : ""}` : "", book.length ? `cancel ${book.length} matching entr${book.length === 1 ? "y" : "ies"} in FreBook with a reversal entry` : ""].filter(Boolean);
    if (!parts.length) { setErr("Choose where to delete: Tally, FreBook, or both."); return; }
    if (!window.confirm(`This will ${parts.join(" and ")}.\n\nTally deletions cannot be undone from FreBook — keep a Tally backup if unsure. Continue?`)) return;
    setErr("");
    const out: Record<string, Res> = {};
    // 1. Tally: delete each copy by its GUID
    if (inTally) {
      for (let i = 0; i < chosen.length; i++) {
        const v = chosen[i];
        setBusy(`Deleting in Tally ${i + 1} of ${chosen.length}…`);
        const unique = read.filter(x => x.voucherType === v.voucherType && x.date === v.date && x.voucherNumber.trim() && x.voucherNumber.trim() === v.voucherNumber.trim()).length === 1;
        const tries = deleteAttempts(v, unique, company || null);
        if (!tries.length) { out[v.key] = { ok: false, text: "Tally didn't send an ID for this voucher — delete it in Tally by hand (Alt+D)." }; continue; }
        let said = "";
        for (const x of tries) {
          try {
            const text = await (await tallyFetch(tallyUrl, x, 30000)).text();
            if (deletedInReply(text)) { out[v.key] = { ok: true, text: "Deleted in Tally" }; break; }
            said = (text.match(/<LINEERROR[^>]*>([^<]+)/i) ?? [])[1] ?? said;
          } catch (e) { said = e instanceof Error ? e.message : "Couldn't reach Tally"; }
        }
        if (!out[v.key]) out[v.key] = { ok: false, text: `Tally didn't delete it${said ? `: ${said}` : ""} — delete it in Tally by hand (Alt+D).` };
      }
      // Check by reading Tally again: a voucher still there was not deleted, whatever the reply said
      setBusy("Checking Tally…");
      const months = [...new Set(chosen.map(v => v.date.slice(0, 7)))];
      const still = new Set<string>();
      for (const ym of months) {
        const [y, m] = ym.split("-").map(Number), last = new Date(y, m, 0).getDate();
        try { for (const v of parseTallyVouchers(await (await tallyFetch(tallyUrl, vouchersWithIdsXml(`${ym}-01`, `${ym}-${String(last).padStart(2, "0")}`, company || null), 45000)).text())) if (v.guid) still.add(v.guid); } catch { /* can't check this month */ }
      }
      for (const v of chosen) if (v.guid && out[v.key]?.ok && still.has(v.guid)) out[v.key] = { ok: false, text: "Still in Tally — delete it there by hand (Alt+D on the voucher)." };
    }
    // 2. FreBook: cancel the matching entries (reversal + audit trail)
    if (book.length) {
      setBusy(`Cancelling ${book.length} in FreBook…`);
      const r = await fetch("/api/finance/journals/delete-bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, journal_ids: book.map(b => b.id), reason: `${reason.trim()} (duplicate in Tally)` }) });
      const d = await r.json().catch(() => ({}));
      const per = new Map(((d.results ?? []) as { id: string; ok: boolean; cancelled_by?: string; error?: string }[]).map(x => [x.id, x]));
      for (const v of chosen) {
        const m = matches[v.key]; if (!m || m.deleted) continue;
        const x = per.get(m.id);
        const t = !r.ok ? (d.error ?? "FreBook couldn't cancel it") : x?.ok ? `FreBook ${m.entry_no} cancelled by ${x.cancelled_by}` : `FreBook ${m.entry_no}: ${x?.error ?? "not cancelled"}`;
        const ok = r.ok && !!x?.ok;
        out[v.key] = out[v.key] ? { ok: out[v.key].ok && ok, text: `${out[v.key].text} · ${t}` } : { ok, text: t };
        if (ok) setMatches(mm => ({ ...mm, [v.key]: { ...m, deleted: true } }));
      }
    }
    setResults(out); setBusy("");
    setPick(p => { const n = new Set(p); for (const k of Object.keys(out)) if (out[k].ok) n.delete(k); return n; });
  }

  const exact = (groups ?? []).filter(g => g.kind === "exact"), byNumber = (groups ?? []).filter(g => g.kind === "number");
  const extra = exact.reduce((s, g) => s + g.vouchers.length - 1, 0);
  const extraAmt = exact.reduce((s, g) => s + (g.vouchers.length - 1) * g.vouchers[0].total, 0);
  const chosenN = pick.size, chosenBook = [...pick].filter(k => matches[k] && !matches[k].deleted).length;
  const shown = showNumber ? [...exact, ...byNumber] : exact;

  return (
    <section id="duplicates" className="td">
      <style>{`
        .td{display:flex;flex-direction:column;gap:14px}
        .td-head{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap}
        .td-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
        @media(max-width:700px){.td-kpis{grid-template-columns:1fr}}
        .td-k{border-radius:16px;padding:14px 16px;background:#FFFFFF;border:1px solid #EAE1CF}
        .td-k small{display:block;font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#5E6B66}
        .td-k b{display:block;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:26px;font-weight:400;margin-top:2px}
        .td-g{border:1px solid #EAE1CF;border-radius:18px;background:#FFFFFF;overflow:hidden}
        .td-gh{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 16px;background:linear-gradient(90deg,#FBF4E4,#FFFDF8);border-bottom:1px solid #EFE6D3}
        .td-tag{font-size:11.5px;font-weight:800;padding:3px 9px;border-radius:999px}
        .td-v{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:12px;align-items:center;padding:11px 16px;border-top:1px solid #F2ECDF}
        .td-v:first-of-type{border-top:none}
        .td-v.keep{background:#F3FAF6}
        .td-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;font-size:11.5px;font-weight:700;margin-right:6px}
        .td-bar{position:sticky;bottom:12px;z-index:5;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 16px;border-radius:18px;background:#0F2B25;color:#fff;box-shadow:0 20px 40px -20px rgba(0,0,0,.6),0 0 0 1px rgba(233,194,122,.3)}
        .td-bar label{display:inline-flex;align-items:center;gap:6px;font-size:13.5px;cursor:pointer}
        .td-bar input[type=text]{height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;padding:0 10px;font:inherit;font-size:13.5px;min-width:180px}
      `}</style>
      <div className="td-head">
        <div style={{ marginRight: "auto" }}>
          <div className="tb-section-label" style={{ margin: 0 }}>Clean-up</div>
          <div className="tb-serif" style={{ fontSize: "1.5rem", fontWeight: 700 }}>Find duplicates in Tally</div>
          <div style={{ fontSize: "0.88rem", color: "#5E6B66", lineHeight: 1.55, maxWidth: 640 }}>Reads every voucher from {from ? day(from) : "—"} to {to ? day(to) : "—"} and groups copies: same type, date, amount and ledgers. Keep one, delete the rest — from Tally, and from FreBook where the same entry is there.</div>
        </div>
        <button className="tb-btn tb-btn-primary" style={{ padding: "0 22px" }} onClick={scan} disabled={!connected || !!busy}>{busy && !groups ? busy : groups ? "↻ Scan again" : "Scan Tally for duplicates"}</button>
      </div>
      {!connected && <div style={{ padding: "12px 14px", borderRadius: 12, background: "#FFF4DB", color: "#8A5A00", fontSize: "0.88rem" }}>Connect to Tally above first — the scan reads Tally directly.</div>}
      {err && <div role="alert" style={{ padding: "12px 14px", borderRadius: 12, background: "#FDECEA", color: "#B4321F", fontSize: "0.88rem" }}>{err}</div>}
      {busy && groups && <div role="status" style={{ fontSize: "0.88rem", color: "#5E6B66" }}>{busy}</div>}

      {groups && (
        <>
          <div className="td-kpis">
            <div className="td-k"><small>Vouchers read</small><b>{scanned.toLocaleString("en-IN")}</b></div>
            <div className="td-k" style={{ background: exact.length ? "#FBEDE8" : "#EEF6F1", borderColor: exact.length ? "#F0CFC5" : "#CDE7DA" }}><small>Extra copies</small><b style={{ color: exact.length ? "#B4321F" : "#0B7A55" }}>{extra}</b></div>
            <div className="td-k"><small>Counted twice</small><b>{inr(extraAmt)}</b></div>
          </div>
          {!exact.length && !byNumber.length && <div style={{ padding: 18, borderRadius: 16, background: "#E3F6EE", color: "#0B7A55", fontWeight: 700 }}>✓ No duplicates in Tally for this period.</div>}
          {byNumber.length > 0 && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.88rem", color: "#5E6B66", cursor: "pointer" }}>
              <input type="checkbox" checked={showNumber} onChange={e => setShowNumber(e.target.checked)} /> Also show {byNumber.length} pair{byNumber.length === 1 ? "" : "s"} with the same voucher number but different details (check these yourself)
            </label>
          )}
          {shown.map(g => (
            <div key={g.id} className="td-g">
              <div className="td-gh">
                <span className="td-tag" style={g.kind === "exact" ? { background: "#FBE3DE", color: "#B4321F" } : { background: "#FBF1DA", color: "#8A5A00" }}>{g.kind === "exact" ? `${g.vouchers.length} identical copies` : "Same voucher number"}</span>
                <b style={{ fontSize: "0.95rem" }}>{g.vouchers[0].voucherType}</b>
                <span style={{ color: "#5E6B66", fontSize: "0.88rem" }}>{g.kind === "exact" ? day(g.vouchers[0].date) : `No. ${g.vouchers[0].voucherNumber}`}</span>
                <span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", fontWeight: 800 }}>{g.kind === "exact" ? inr(g.vouchers[0].total) : ""}</span>
              </div>
              {g.vouchers.map(v => {
                const m = matches[v.key], res = results[v.key], keep = v.key === g.keep;
                return (
                  <label key={v.key} className={"td-v" + (keep ? " keep" : "")} style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={pick.has(v.key)} onChange={() => setPick(p => { const n = new Set(p); if (n.has(v.key)) n.delete(v.key); else n.add(v.key); return n; })} aria-label={`Select voucher ${v.voucherNumber || v.key}`} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: "0.9rem", fontWeight: 700 }}>
                        {v.voucherType} {v.voucherNumber ? `No. ${v.voucherNumber}` : "(no number)"} · {day(v.date)} {g.kind === "number" && <span style={{ fontWeight: 400 }}>· {inr(v.total)}</span>}
                      </span>
                      <span style={{ display: "block", fontSize: "0.8rem", color: "#5E6B66", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.lines.map(l => l.ledgerName).filter((x, i, a) => a.indexOf(x) === i).join(" · ")}{v.narration ? ` — ${v.narration}` : ""}</span>
                      <span style={{ display: "block", marginTop: 4 }}>
                        {keep && <span className="td-chip" style={{ background: "#D8F0E4", color: "#0B7A55" }}>Keep this one</span>}
                        {freworkIdOf(v) || freworkNoOf(v) ? <span className="td-chip" style={{ background: "#F3E8D2", color: "#6E4F17" }}>Pushed from FreBook</span> : <span className="td-chip" style={{ background: "#EEF0EF", color: "#5E6B66" }}>Made in Tally</span>}
                        {m && <span className="td-chip" style={{ background: m.deleted ? "#EEF0EF" : "#E6EEF9", color: m.deleted ? "#8A938F" : "#1F4A7A" }}>{m.deleted ? `FreBook ${m.entry_no} already cancelled` : `In FreBook as ${m.entry_no}`}</span>}
                        {res && <span className="td-chip" style={{ background: res.ok ? "#E3F6EE" : "#FDECEA", color: res.ok ? "#0B7A55" : "#B4321F" }}>{res.ok ? "✓ " : "! "}{res.text}</span>}
                      </span>
                    </span>
                    <span style={{ fontSize: "0.78rem", color: "#8A938F", fontFamily: "'JetBrains Mono',monospace" }}>{v.masterId ? `#${v.masterId}` : ""}</span>
                  </label>
                );
              })}
            </div>
          ))}
          {chosenN > 0 && (
            <div className="td-bar" role="region" aria-label="Delete selected">
              <b>{chosenN} selected</b>
              <label><input type="checkbox" checked={inTally} onChange={e => setInTally(e.target.checked)} /> Delete from Tally</label>
              <label><input type="checkbox" checked={inBook} onChange={e => setInBook(e.target.checked)} disabled={!chosenBook} /> Also cancel in FreBook{chosenBook ? ` (${chosenBook})` : " (none there)"}</label>
              {inBook && chosenBook > 0 && <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason, for the audit trail" aria-label="Reason" />}
              <span style={{ flex: 1 }} />
              <button className="tb-btn" style={{ padding: "0 14px", background: "transparent", color: "#fff", border: "1px solid rgba(255,255,255,.3)" }} onClick={() => setPick(new Set())} disabled={!!busy}>Clear</button>
              <button className="tb-btn" style={{ padding: "0 18px", background: "#E05A44", color: "#fff" }} onClick={remove} disabled={!!busy || (!inTally && !(inBook && chosenBook))}>{busy || `Delete ${chosenN}`}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
