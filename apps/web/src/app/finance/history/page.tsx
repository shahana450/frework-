"use client";
// History — everything given to FreBook, kept for future reference: FreBook chats, attachments (bills and files
// uploaded) and Smart Inbox files. Grouped by day, newest first, with file-type badges and one-click View / Download.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { HT, SERIF } from "@/components/finance/PageHero";

type Chat = { id: string; title: string | null; created_at: string; updated_at: string | null };
type Msg = { role: string; content: string };
type FileItem = { id: string; rack: string; title: string; file_name: string | null; size_bytes: number | null; source: string; fy: string | null; created_at: string };
type Tab = "chats" | "files" | "inbox";

const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
const day = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const size = (b: number | null) => b == null ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

/** "Today", "Yesterday", "Earlier this week", then month names — the list reads like a diary */
function groupOf(iso: string): string {
  const d = new Date(iso), t = new Date();
  const a = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime(), b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((a - b) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "Earlier this week";
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}
function grouped<T extends { created_at: string }>(items: T[]): [string, T[]][] {
  const out: [string, T[]][] = [];
  for (const it of items) { const g = groupOf(it.created_at); const last = out[out.length - 1]; if (last && last[0] === g) last[1].push(it); else out.push([g, [it]]); }
  return out;
}
/** The file's kind, for its badge */
function kindOf(f: FileItem): { ext: string; bg: string; fg: string } {
  const n = (f.file_name || f.title).toLowerCase();
  if (/\.pdf$/.test(n)) return { ext: "PDF", bg: "#FBE4DF", fg: "#A2321F" };
  if (/\.(xlsx|xls|csv)$/.test(n)) return { ext: n.endsWith(".csv") ? "CSV" : "XLS", bg: "#DFF1E7", fg: "#0B6B47" };
  if (/\.(png|jpe?g|webp|gif|heic)$/.test(n)) return { ext: "IMG", bg: "#E1ECF8", fg: "#1F5791" };
  if (/\.docx?$/.test(n)) return { ext: "DOC", bg: "#E4E6F7", fg: "#2F3C8F" };
  if (/2b|gstr/i.test(n)) return { ext: "GST", bg: "#F6ECD3", fg: "#8A5F12" };
  return { ext: "FILE", bg: "#EEEAE0", fg: "#5E6B66" };
}
const sourceLabel = (s: string) => s === "frebook" ? "From FreBook chat" : s === "inbox" ? "Smart Inbox" : "Uploaded";

const I = {
  chat: "M4 5h16v11H8l-4 4z",
  clip: "M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
  down: "M12 4v11M7 10l5 5 5-5M5 20h14",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  chev: "M9 6l6 6-6 6",
};
const Ico = ({ d, s = 16 }: { d: string; s?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export default function HistoryPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("chats");
  const [q, setQ] = useState("");
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [open, setOpen] = useState<{ id: string; msgs: Msg[] | null } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const id = (readActiveBusiness(user.id) ?? "").trim();
      if (!id) { router.push("/finance/setup"); return; } setBizId(id);
    });
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "files" || t === "inbox" || t === "chats") setTab(t);
  }, [router]);
  useEffect(() => {
    if (!bizId) return;
    fetch(`/api/finance/history?business_id=${bizId}`).then(r => r.json()).then(j => j.error ? setErr(j.error) : setChats(j.chats)).catch(() => setErr("Couldn't load the history."));
    fetch(`/api/finance/shelf?business_id=${bizId}`).then(r => r.json()).then(j => setFiles(j.items ?? [])).catch(() => setFiles([]));
  }, [bizId]);

  const attachments = useMemo(() => (files ?? []).filter(f => f.source === "frebook" || f.source === "upload"), [files]);
  const inbox = useMemo(() => (files ?? []).filter(f => f.source === "inbox"), [files]);
  const needle = q.trim().toLowerCase();
  const shownChats = (chats ?? []).filter(c => !needle || (c.title ?? "").toLowerCase().includes(needle));
  const shownFiles = (tab === "inbox" ? inbox : attachments).filter(f => !needle || `${f.title} ${f.file_name ?? ""}`.toLowerCase().includes(needle));

  function pick(t: Tab) {
    setTab(t); setOpen(null);
    try { const u = new URL(window.location.href); u.searchParams.set("tab", t); window.history.replaceState(window.history.state, "", u.toString()); } catch { /* */ }
  }
  async function openChat(id: string) {
    if (open?.id === id) { setOpen(null); return; }
    setOpen({ id, msgs: null });
    const j = await fetch(`/api/finance/history?business_id=${bizId}&chat=${id}`).then(r => r.json()).catch(() => ({}));
    setOpen({ id, msgs: Array.isArray(j.messages) ? j.messages : [] });
  }
  async function download(id: string, inline = false) {
    const j = await fetch(`/api/finance/shelf?business_id=${bizId}&download=${id}${inline ? "&inline=1" : ""}`).then(r => r.json()).catch(() => ({}));
    if (j.url) window.open(j.url, "_blank", "noopener"); else setErr(j.error ?? "Couldn't open the file.");
  }

  const tabs: { k: Tab; label: string; sub: string; n: number | null; d: string }[] = [
    { k: "chats", label: "FreBook chats", sub: "Conversations with the AI", n: chats?.length ?? null, d: I.chat },
    { k: "files", label: "Attachments", sub: "Bills & files you attached", n: files ? attachments.length : null, d: I.clip },
    { k: "inbox", label: "Smart Inbox", sub: "Statements, sheets, bulk bills", n: files ? inbox.length : null, d: I.inbox },
  ];
  const loading = tab === "chats" ? chats == null : files == null;
  const empty = tab === "chats" ? !shownChats.length : !shownFiles.length;

  return (
    <div className="hs" style={{ minHeight: "100vh", background: HT.cream, color: HT.ink }}>
      <style>{`
        .hs{font-family:'Manrope',system-ui,sans-serif}
        .hs-hero{background:radial-gradient(120% 140% at 0% 0%,#1E4A40 0%,#12352D 45%,#0B241F 100%);color:#fff;padding:26px clamp(16px,3vw,32px) 22px}
        .hs-hin{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
        .hs-eye{font-size:11.5px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:${HT.gold}}
        .hs-h1{margin:4px 0 0;font-family:${SERIF};font-weight:400;font-size:clamp(28px,3.4vw,40px);line-height:1.1;text-wrap:balance}
        .hs-h1 em{color:#E3C47E}
        .hs-sub{margin:6px 0 0;color:#C6D5CF;font-size:14px;max-width:62ch}
        .hs-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
        .hs-tab{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:18px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;cursor:pointer;text-align:left;font:inherit;transition:background .15s,border-color .15s,transform .15s}
        .hs-tab:hover{background:rgba(255,255,255,.1);transform:translateY(-1px)}
        .hs-tab.on{background:#FFFDF8;color:${HT.ink};border-color:#FFFDF8;box-shadow:0 16px 30px -20px rgba(0,0,0,.6)}
        .hs-tab .ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:rgba(233,194,122,.16);color:#E9C27A;flex:none}
        .hs-tab.on .ic{background:${HT.ink};color:#E9C27A}
        .hs-tab .tx{flex:1;min-width:0}.hs-tab b{display:block;font-size:15px}.hs-tab small{display:block;font-size:12px;opacity:.72;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .hs-tab .n{font-family:${SERIF};font-size:28px;font-variant-numeric:tabular-nums;line-height:1}
        .hs-main{max-width:1120px;margin:0 auto;padding:18px clamp(14px,3vw,32px) 80px;display:flex;flex-direction:column;gap:14px}
        .hs-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
        .hs-search{display:flex;align-items:center;gap:8px;flex:1 1 280px;max-width:420px;height:42px;padding:0 14px;border-radius:999px;border:1px solid ${HT.line};background:#FFFDF8;color:${HT.muted}}
        .hs-search:focus-within{border-color:${HT.gold};box-shadow:0 0 0 3px rgba(201,162,74,.18)}
        .hs-search input{flex:1;border:none;outline:none;background:transparent;font:inherit;font-size:14px;color:${HT.ink}}
        .hs-count{margin-left:auto;font-size:13px;color:${HT.muted}}
        .hs-grp{display:flex;flex-direction:column;gap:8px}
        .hs-gh{display:flex;align-items:center;gap:10px;font-size:11.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${HT.goldInk};margin-top:6px}
        .hs-gh::after{content:"";flex:1;height:1px;background:${HT.line}}
        .hs-card{background:#FFFDF8;border:1px solid ${HT.line};border-radius:18px;overflow:hidden;box-shadow:0 14px 30px -28px rgba(11,44,37,.5)}
        .hs-row{display:flex;align-items:center;gap:14px;padding:12px 16px;border-top:1px solid ${HT.line};transition:background .12s}
        .hs-card>.hs-row:first-child,.hs-card>div:first-child>.hs-row{border-top:none}
        .hs-row:hover{background:#FBF6EA}
        .hs-badge{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;font-size:11px;font-weight:800;letter-spacing:.06em;flex:none}
        .hs-ava{width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none;box-shadow:0 0 0 2px #9FE1CB}
        .hs-t{flex:1;min-width:0}
        .hs-t b{display:block;font-size:14.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .hs-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
        .hs-chip{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:#F2ECDF;color:#5E6B66;font-size:11.5px;font-weight:600}
        .hs-chip.src{background:#E6F1EC;color:#0B6B47}
        .hs-time{font-size:12.5px;color:${HT.muted};white-space:nowrap;font-variant-numeric:tabular-nums;text-align:right}
        .hs-acts{display:flex;gap:6px}
        .hs-btn{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 13px;border-radius:999px;border:1px solid ${HT.line};background:#fff;color:${HT.ink};font:inherit;font-size:13px;font-weight:700;cursor:pointer;transition:border-color .12s,background .12s}
        .hs-btn:hover{border-color:${HT.gold};background:#FFFBF1}
        .hs-btn.dark{background:${HT.ink};border-color:${HT.ink};color:#fff}.hs-btn.dark:hover{background:#1C3E36}
        .hs-btn:focus-visible,.hs-tab:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        .hs-conv{padding:14px 16px 18px 74px;display:flex;flex-direction:column;gap:8px;background:#F7F2E7;border-top:1px dashed ${HT.line}}
        .hs-empty{padding:44px 20px;text-align:center;color:${HT.muted};display:flex;flex-direction:column;align-items:center;gap:10px}
        .hs-empty .ic{width:56px;height:56px;border-radius:18px;display:grid;place-items:center;background:#F2ECDF;color:${HT.goldInk}}
        .hs-skel{height:68px;border-top:1px solid ${HT.line};background:linear-gradient(90deg,#FFFDF8 0%,#F4EEE1 50%,#FFFDF8 100%);background-size:200% 100%;animation:hsSk 1.2s linear infinite}
        @keyframes hsSk{to{background-position:-200% 0}}
        @media (prefers-reduced-motion:reduce){.hs-skel{animation:none}.hs-tab{transition:none}}
        @media (max-width:760px){
          .hs-tabs{gap:8px}
          .hs-tab{flex-direction:column;align-items:flex-start;gap:6px;padding:10px}.hs-tab small{display:none}.hs-tab .ic{width:32px;height:32px}.hs-tab b{font-size:12.5px}.hs-tab .n{font-size:22px}
          .hs-row{flex-wrap:wrap;gap:10px}.hs-time{order:3;text-align:left;flex-basis:100%;padding-left:58px;margin-top:-6px}
          .hs-acts{order:4;padding-left:58px}.hs-btn span{display:none}.hs-btn{padding:0 10px}
          .hs-conv{padding-left:16px}
        }
      `}</style>

      <header className="hs-hero">
        <div className="hs-hin">
          <div>
            <div className="hs-eye">FreBook · History</div>
            <h1 className="hs-h1">Everything you gave FreBook, <em>kept for reference</em></h1>
            <p className="hs-sub">Every chat, every bill or file attached and every Smart Inbox upload — newest first, grouped by day.</p>
          </div>
          <div className="hs-tabs" role="tablist" aria-label="History lists">
            {tabs.map(t => (
              <button key={t.k} role="tab" aria-selected={tab === t.k} className={"hs-tab" + (tab === t.k ? " on" : "")} onClick={() => pick(t.k)}>
                <span className="ic"><Ico d={t.d} s={19} /></span>
                <span className="tx"><b>{t.label}</b><small>{t.sub}</small></span>
                <span className="n">{t.n ?? "–"}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="hs-main">
        <div className="hs-bar">
          <label className="hs-search"><Ico d={I.search} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={tab === "chats" ? "Search chats…" : "Search files by name…"} aria-label="Search" />
          </label>
          {!loading && <span className="hs-count">{tab === "chats" ? shownChats.length : shownFiles.length} {needle ? "found" : "in all"}</span>}
        </div>
        {err && <div role="alert" style={{ color: "#8A2A1A", fontSize: 14, background: "#FBE4DF", borderRadius: 12, padding: "10px 14px" }}>{err}</div>}

        {loading ? (
          <div className="hs-card">{[0, 1, 2, 3].map(i => <div key={i} className="hs-skel" style={i === 0 ? { borderTop: "none" } : undefined} />)}</div>
        ) : empty ? (
          <div className="hs-card"><div className="hs-empty">
            <span className="ic"><Ico d={tabs.find(t => t.k === tab)!.d} s={24} /></span>
            <b style={{ color: HT.ink, fontFamily: SERIF, fontSize: 19 }}>{needle ? "Nothing matches that search" : tab === "chats" ? "No chats yet" : tab === "inbox" ? "No Smart Inbox files yet" : "No attachments yet"}</b>
            <span style={{ fontSize: 13.5 }}>{needle ? "Try another word from the name." : tab === "chats" ? "Conversations with FreBook AI will be kept here." : "Files you give FreBook are kept here from now on."}</span>
          </div></div>
        ) : tab === "chats" ? (
          grouped(shownChats).map(([g, list]) => (
            <section key={g} className="hs-grp" aria-label={g}>
              <div className="hs-gh">{g}</div>
              <div className="hs-card">
                {list.map(c => (
                  <div key={c.id}>
                    <div className="hs-row">
                      <img className="hs-ava" src="/frebook-face.jpg" alt="" width={44} height={44} />
                      <div className="hs-t"><b>{c.title || "Untitled chat"}</b>
                        <div className="hs-meta"><span className="hs-chip src">FreBook AI</span>{c.updated_at && c.updated_at.slice(0, 10) !== c.created_at.slice(0, 10) && <span className="hs-chip">Last message {day(c.updated_at)}</span>}</div>
                      </div>
                      <div className="hs-time">{g === "Today" || g === "Yesterday" ? time(c.created_at) : day(c.created_at)}</div>
                      <div className="hs-acts">
                        <button className={"hs-btn" + (open?.id === c.id ? " dark" : "")} aria-expanded={open?.id === c.id} onClick={() => openChat(c.id)}>
                          <Ico d={open?.id === c.id ? "M6 15l6-6 6 6" : I.chev} s={15} /><span>{open?.id === c.id ? "Close" : "Open"}</span>
                        </button>
                      </div>
                    </div>
                    {open?.id === c.id && (
                      <div className="hs-conv">
                        {open.msgs == null ? <div style={{ color: HT.muted, fontSize: 13 }}>Opening…</div>
                          : !open.msgs.length ? <div style={{ color: HT.muted, fontSize: 13 }}>No messages saved in this chat.</div>
                          : open.msgs.map((m, k) => m.role === "user"
                            ? <div key={k} style={{ alignSelf: "flex-end", maxWidth: "75%", background: "#0F2B25", color: "#FFFFFF", borderRadius: "16px 16px 4px 16px", padding: "9px 14px", fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{m.content}</div>
                            : <div key={k} style={{ alignSelf: "flex-start", display: "flex", gap: 8, alignItems: "flex-start", maxWidth: "85%" }}>
                                <img src="/frebook-face.jpg" alt="" width={28} height={28} style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover", flexShrink: 0, boxShadow: "0 0 0 2px #9FE1CB" }} />
                                <Reply text={m.content} />
                              </div>
                          )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))
        ) : (
          grouped(shownFiles).map(([g, list]) => (
            <section key={g} className="hs-grp" aria-label={g}>
              <div className="hs-gh">{g}</div>
              <div className="hs-card">
                {list.map(f => {
                  const k = kindOf(f);
                  return (
                    <div key={f.id} className="hs-row">
                      <span className="hs-badge" style={{ background: k.bg, color: k.fg }}>{k.ext}</span>
                      <div className="hs-t"><b title={f.title}>{f.title}</b>
                        <div className="hs-meta">
                          <span className="hs-chip src">{sourceLabel(f.source)}</span>
                          {f.fy && <span className="hs-chip">FY {f.fy}</span>}
                          {f.size_bytes != null && <span className="hs-chip">{size(f.size_bytes)}</span>}
                        </div>
                      </div>
                      <div className="hs-time">{g === "Today" || g === "Yesterday" ? time(f.created_at) : `${day(f.created_at)} · ${time(f.created_at)}`}</div>
                      <div className="hs-acts">
                        <button className="hs-btn" onClick={() => download(f.id, true)} title="View"><Ico d={I.eye} s={15} /><span>View</span></button>
                        <button className="hs-btn dark" onClick={() => download(f.id)} title="Download"><Ico d={I.down} s={15} /><span>Download</span></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>
    </div>
  );
}

// One FreBook reply as it looked in the chat: a drafted entry card, a "Posted" chip, or plain text
type Draft = { action?: string; transaction_type?: string; transaction_date?: string; amount?: number; payment_account?: string | null; counter_account?: string | null; party_name?: string | null; invoice_number?: string | null; narrative?: string | null; question?: string | null; clarification_question?: string | null;
  gst?: { applicable?: boolean; rate?: number } | null; tds?: { applicable?: boolean; section?: string | null; amount?: number } | null; lines?: { account: string; debit?: number; credit?: number }[] | null };
const rs = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const nice = (s?: string) => (s ?? "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
function Reply({ text }: { text: string }) {
  const bubble: React.CSSProperties = { background: "#FFFFFF", border: `1px solid ${HT.line}`, borderRadius: "4px 16px 16px 16px", padding: "9px 14px", fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word", color: HT.ink };
  const posted = text.match(/^✓\s*Posted:\s*(.+)$/);
  if (posted) return <span style={{ background: "#E3F3EC", color: "#0B5E42", borderRadius: 999, padding: "5px 12px", fontSize: 13, fontWeight: 600 }}>✓ Posted · {posted[1]}</span>;
  let d: Draft | null = null;
  const raw = text.trim().replace(/^```(?:json)?|```$/g, "").trim();
  if (raw.startsWith("{")) { try { d = JSON.parse(raw); } catch { d = null; } }
  if (!d || typeof d !== "object") return <div style={bubble}>{text}</div>;
  const q = d.clarification_question ?? d.question;
  const lines = d.lines?.length ? d.lines : d.amount ? [
    { account: d.counter_account ?? "—", debit: /receipt|sale|income/i.test(d.action ?? d.transaction_type ?? "") ? 0 : d.amount, credit: /receipt|sale|income/i.test(d.action ?? d.transaction_type ?? "") ? d.amount : 0 },
    { account: d.payment_account ?? "—", debit: /receipt|sale|income/i.test(d.action ?? d.transaction_type ?? "") ? d.amount : 0, credit: /receipt|sale|income/i.test(d.action ?? d.transaction_type ?? "") ? 0 : d.amount },
  ] : [];
  return (
    <div style={{ ...bubble, whiteSpace: "normal", padding: 0, overflow: "hidden", minWidth: 280 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 14px", background: "#F6F1E7", borderBottom: `1px solid ${HT.line}`, fontSize: 13 }}>
        <strong style={{ fontWeight: 600 }}>{nice(d.action ?? d.transaction_type) || "Entry"}</strong>
        <span style={{ color: HT.muted }}>{d.transaction_date ? new Date(d.transaction_date + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : ""}</span>
      </div>
      {q && <div style={{ padding: "10px 14px", fontSize: 14 }}>{q}</div>}
      {lines.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
          <thead><tr style={{ color: HT.muted, fontSize: 11.5, textTransform: "uppercase", letterSpacing: "0.06em" }}><th style={{ textAlign: "left", padding: "8px 14px 4px", fontWeight: 500 }}>Account</th><th style={{ textAlign: "right", padding: "8px 8px 4px", fontWeight: 500 }}>Debit</th><th style={{ textAlign: "right", padding: "8px 14px 4px", fontWeight: 500 }}>Credit</th></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i} style={{ borderTop: `1px solid ${HT.line}` }}><td style={{ padding: "7px 14px" }}>{l.account}</td><td style={{ textAlign: "right", padding: "7px 8px" }}>{l.debit ? rs(l.debit) : ""}</td><td style={{ textAlign: "right", padding: "7px 14px" }}>{l.credit ? rs(l.credit) : ""}</td></tr>)}</tbody>
        </table>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 14px 11px", fontSize: 12.5, color: HT.muted, borderTop: lines.length ? `1px solid ${HT.line}` : undefined }}>
        {d.party_name && <span>Party: {d.party_name}</span>}
        {d.invoice_number && <span>· Ref {d.invoice_number}</span>}
        {d.gst?.applicable && <span>· GST {d.gst.rate}%</span>}
        {d.tds?.applicable && <span>· TDS {d.tds.section ?? ""} {d.tds.amount ? rs(d.tds.amount) : ""}</span>}
        {d.narrative && <span style={{ flexBasis: "100%" }}>{d.narrative}</span>}
        {!d.party_name && !d.invoice_number && !d.gst?.applicable && !d.tds?.applicable && !d.narrative && <span>{d.amount ? `Amount ${rs(d.amount)}` : "Draft"}</span>}
      </div>
    </div>
  );
}
