"use client";
// An answer in FreBook chat. Figures (balances, P&L, GST, dues…) come from posted entries and link back to them;
// a general question ("what is this app", "what is ITC") is answered in words, with steps and links to the pages.
import Link from "next/link";
import { useState } from "react";
import type { Answer } from "@/lib/bookQueries";
import { formatMoney } from "@/lib/money";

const INK = "#10241F", MUTED = "#5E6B66", LINE = "#EAE1CF", GREEN = "#0B7A55", RED = "#B4321F", GOLD = "#9A6B22";
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";

const ICON: Record<string, { d: string; label: string }> = {
  balances: { d: "M3 8a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18M7 15h4", label: "Balances" },
  profit_loss: { d: "M4 20V10M10 20V4M16 20v-7M22 20H2", label: "Profit & loss" },
  compare: { d: "M7 4v16M17 4v16M3 8l4-4 4 4M13 16l4 4 4-4", label: "Comparison" },
  receivables: { d: "M12 3v12M7 10l5 5 5-5M5 21h14", label: "Receivables" },
  payables: { d: "M12 21V9M7 14l5-5 5 5M5 3h14", label: "Payables" },
  search: { d: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4", label: "Transactions" },
  top_expenses: { d: "M4 6h16M4 12h10M4 18h6", label: "Top expenses" },
  gst_summary: { d: "M7 3h10l4 4v14H3V3zM8 12h8M8 16h5", label: "GST" },
  help: { d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z", label: "FreBook AI" },
};

/** Plain text from the AI → paragraphs, bullet and numbered lists, **bold**, and /finance/… paths as links */
function Rich({ text }: { text: string }) {
  const inline = (s: string, k: string) => s.split(/(\*\*[^*]+\*\*|\/finance\/[A-Za-z0-9/_?=&-]+)/g).map((p, i) =>
    /^\*\*[^*]+\*\*$/.test(p) ? <b key={k + i}>{p.slice(2, -2)}</b>
      : /^\/finance\//.test(p) ? <Link key={k + i} href={p} style={{ color: GREEN, fontWeight: 700, textDecoration: "none", borderBottom: "1px dashed rgba(11,122,85,.5)" }}>{p.replace(/^\/finance\/?/, "").replace(/[-/]/g, " ").replace(/\?.*$/, "") || "Home"} ↗</Link>
      : p);
  const blocks: { type: "p" | "ul" | "ol"; items: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { blocks.push({ type: "p", items: [] }); continue; }
    const ul = line.match(/^[-•*]\s+(.*)$/), ol = line.match(/^\d+[.)]\s+(.*)$/);
    const type = ul ? "ul" : ol ? "ol" : "p", body = (ul?.[1] ?? ol?.[1] ?? line);
    const last = blocks[blocks.length - 1];
    if (last && last.type === type && type !== "p") last.items.push(body);
    else if (last && last.type === "p" && type === "p" && last.items.length) last.items.push(body);
    else blocks.push({ type, items: [body] });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {blocks.filter(b => b.items.length).map((b, i) => b.type === "p"
        ? <p key={i} style={{ margin: 0 }}>{inline(b.items.join(" "), `p${i}`)}</p>
        : b.type === "ul"
          ? <ul key={i} style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>{b.items.map((it, j) => <li key={j} style={{ display: "flex", gap: 10 }}><span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: "#C9A24A", marginTop: 9, flex: "none", boxShadow: "0 0 6px rgba(201,162,74,.7)" }} /><span>{inline(it, `u${i}${j}`)}</span></li>)}</ul>
          : <ol key={i} style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>{b.items.map((it, j) => <li key={j} style={{ display: "flex", gap: 10 }}><span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: "50%", background: "#12352D", color: "#E9C27A", fontSize: 12, fontWeight: 800, display: "grid", placeItems: "center", flex: "none" }}>{j + 1}</span><span style={{ paddingTop: 2 }}>{inline(it, `o${i}${j}`)}</span></li>)}</ol>)}
    </div>
  );
}

export default function AnswerCard({ answer }: { answer: Answer & { tool: string; currency?: string; locale?: string } }) {
  const money = (n: number) => formatMoney(n, { currency: answer.currency ?? "INR", locale: answer.locale ?? "en-IN" });
  const cell = (v: string | number) => typeof v === "number" ? money(v) : v;
  const [showTx, setShowTx] = useState(false);
  const tx = answer.transactions ?? [];
  const icon = ICON[answer.tool] ?? ICON.search;
  const help = answer.tool === "help";
  // A bar beside each figure in a one-figure table (balances, top expenses, dues): size at a glance
  const numCol = answer.table && answer.table.columns.length === 2 && answer.table.rows.every(r => typeof r[1] === "number") ? 1 : -1;
  const maxAbs = numCol > 0 ? Math.max(1, ...answer.table!.rows.map(r => Math.abs(r[1] as number))) : 1;
  const day = (s: string) => { const d = new Date(s + "T00:00:00"); return isNaN(+d) ? s : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }); };

  return (
    <div className="ac" style={{ maxWidth: "min(720px, 100%)", background: "#FFFDF8", border: `1px solid ${LINE}`, borderRadius: 22, overflow: "hidden", color: INK, boxShadow: "0 22px 44px -32px rgba(15,43,37,.55), 0 0 0 1px rgba(233,194,122,.12)" }}>
      <style>{`
        .ac-m{flex:1 1 160px;padding:14px 18px;border-radius:16px;background:#fff;border:1px solid ${LINE}}
        .ac-tr:hover{background:#FBF6EA}
        .ac-pill{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;border:1px solid ${LINE};background:#fff;color:${INK};font-size:13px;font-weight:700;text-decoration:none;transition:border-color .15s,box-shadow .15s}
        .ac-pill:hover{border-color:#E9C27A;box-shadow:0 0 14px -4px rgba(233,194,122,.8)}
        .ac a:focus-visible,.ac button:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
      `}</style>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", background: "linear-gradient(120deg,#12352D,#1F4A3F 60%,#2A5A4D)", color: "#fff" }}>
        <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: 12, display: "grid", placeItems: "center", background: "linear-gradient(160deg,#F3D9A2,#D9A94E)", color: "#12352D", flex: "none", boxShadow: "0 0 16px -2px rgba(233,194,122,.7)" }}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={icon.d} /></svg>
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".18em", textTransform: "uppercase", color: "#E9C27A" }}>{help ? "FreBook AI" : `From your books · ${icon.label}`}</div>
          <div style={{ fontFamily: SERIF, fontSize: 19, lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{answer.title}</div>
        </div>
        {answer.period && <span style={{ fontSize: 12, padding: "5px 10px", borderRadius: 999, background: "rgba(255,255,255,.1)", border: "1px solid rgba(233,194,122,.35)", whiteSpace: "nowrap" }}>{answer.period.label || `${day(answer.period.from)} – ${day(answer.period.to)}`}</span>}
      </div>

      {/* The answer in words */}
      <div style={{ padding: "16px 18px", fontSize: 15, lineHeight: 1.65 }}>{help ? <Rich text={answer.summary} /> : answer.summary}</div>

      {/* Key figures */}
      {answer.metrics.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, padding: "0 18px 16px" }}>
          {answer.metrics.map(m => (
            <div key={m.label} className="ac-m" style={m.tone === "good" ? { background: "#EEF7F2", borderColor: "#CDE7DA" } : m.tone === "bad" ? { background: "#FBEDE8", borderColor: "#F0CFC5" } : undefined}>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: MUTED }}>{m.label}</div>
              <div style={{ fontFamily: SERIF, fontSize: 26, marginTop: 2, color: m.tone === "good" ? GREEN : m.tone === "bad" ? RED : INK, fontVariantNumeric: "tabular-nums" }}>{m.label === "Entries" ? m.value : money(m.value)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Table */}
      {answer.table && (
        <div style={{ margin: "0 18px 16px", border: `1px solid ${LINE}`, borderRadius: 16, overflow: "hidden", background: "#fff" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr style={{ background: "#F7F1E4" }}>
                {answer.table.columns.map((c, i) => <th key={c} style={{ padding: "9px 14px", textAlign: i ? "right" : "left", color: GOLD, fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".12em", whiteSpace: "nowrap" }}>{c}</th>)}
              </tr></thead>
              <tbody>
                {answer.table.rows.map((r, i) => (
                  <tr key={i} className="ac-tr" style={{ borderTop: `1px solid #F2ECDF` }}>
                    {r.map((v, j) => {
                      const neg = typeof v === "number" && v < 0;
                      return (
                        <td key={j} style={{ padding: "10px 14px", textAlign: j ? "right" : "left", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", fontWeight: j ? 700 : 500 }}>
                          {j === numCol ? (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 10, justifyContent: "flex-end" }}>
                              <span aria-hidden="true" style={{ width: 90, height: 6, borderRadius: 99, background: "#EFE8DA", overflow: "hidden", display: "inline-flex", justifyContent: neg ? "flex-end" : "flex-start" }}>
                                <i style={{ width: `${(Math.abs(v as number) / maxAbs) * 100}%`, background: neg ? RED : "linear-gradient(90deg,#2F7A57,#C9A24A)", borderRadius: 99 }} />
                              </span>
                              <span style={neg ? { color: RED, background: "#FBEDE8", padding: "2px 8px", borderRadius: 8 } : undefined}>{cell(v)}</span>
                            </span>
                          ) : <span style={neg ? { color: RED } : undefined}>{cell(v)}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* The entries behind it */}
      {tx.length > 0 && (
        <div style={{ margin: "0 18px 16px", border: `1px solid ${LINE}`, borderRadius: 16, overflow: "hidden", background: "#fff" }}>
          <button onClick={() => setShowTx(s => !s)} aria-expanded={showTx} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, textAlign: "left", background: "#F7F1E4", border: "none", color: INK, padding: "10px 14px", cursor: "pointer", fontSize: 13.5, fontWeight: 700, fontFamily: "inherit" }}>
            <span aria-hidden="true">{showTx ? "▾" : "▸"}</span>{showTx ? "Hide" : "Show"} {tx.length} entr{tx.length > 1 ? "ies" : "y"}
          </button>
          {showTx && (
            <div style={{ maxHeight: 340, overflowY: "auto" }}>
              {tx.map(t => (
                <Link key={t.id} href={`/finance/entry/${t.id}`} className="ac-tr" style={{ display: "flex", gap: 12, alignItems: "center", padding: "9px 14px", borderTop: `1px solid #F2ECDF`, textDecoration: "none", color: INK, fontSize: 13.5 }}>
                  <span style={{ color: MUTED, whiteSpace: "nowrap", minWidth: 84, fontSize: 12.5 }}>{day(t.date)}</span>
                  <span style={{ fontSize: 11.5, fontWeight: 800, padding: "2px 8px", borderRadius: 6, background: "#F1EADB", color: GOLD, whiteSpace: "nowrap" }}>{t.entry_no}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.narration || "—"}</span>
                    <span style={{ display: "block", color: MUTED, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.accounts}</span>
                  </span>
                  <span style={{ fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{money(t.amount)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Footer */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "12px 18px", borderTop: `1px solid ${LINE}`, background: "#FBF7EE" }}>
        {answer.links.map(l => <Link key={l.href} href={l.href} className="ac-pill">{l.label} →</Link>)}
        <span style={{ marginLeft: "auto", fontSize: 12, color: MUTED, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: help ? "#C9A24A" : GREEN }} />
          {help ? "Answered by FreBook AI — check figures in your reports" : "Calculated from posted entries"}
        </span>
      </div>
      {answer.note && <div style={{ padding: "0 18px 12px", background: "#FBF7EE", fontSize: 12.5, color: MUTED }}>{answer.note}</div>}
    </div>
  );
}
