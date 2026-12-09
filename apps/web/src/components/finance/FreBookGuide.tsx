"use client";
// FreBook Guide: a "Guide" button on every FreBook page that opens a helper panel written for people who aren't
// accountants — a setup checklist with progress, things that need attention, plain-language topics (WhatsApp, Tally,
// bank & reconciliation, GST, health check, invoices), a words-explained list, a health check explained in plain
// words, and a box to ask anything. New businesses see it open by itself once, as a welcome walk-through.
// It only explains and opens pages — anything that changes the books happens on those pages, after the user confirms.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useActiveBusinessStore } from "@/lib/activeBusiness";
import { useTally, connectTally, tallyStatusWord } from "@/lib/tallyConnection";
import { setupSteps, setupProgress, attention, GUIDE_TOPICS, GLOSSARY, type GuideStatus, type PlainFinding } from "@/lib/guide";

type Tab = "start" | "ask" | "topics" | "health" | "words";
type Msg = { who: "me" | "guide"; text: string; steps?: string[]; href?: string; cta?: string; source?: string; credits?: string };
type Audit = { score?: number; fy?: string; findings: (PlainFinding & { todo?: string })[]; ai: boolean; credits?: string; error?: string };

/** Opens the Guide from anywhere: window.dispatchEvent(new CustomEvent("fb-guide-open", { detail: { tab: "topics", topic: "tally" } })) */
export const openGuide = (detail: { tab?: Tab; topic?: string; ask?: string } = {}) => window.dispatchEvent(new CustomEvent("fb-guide-open", { detail }));

const SUGGEST: [RegExp, string[]][] = [
  [/banking|reconcile/, ["Why doesn't my bank balance match?", "What is Suspense?", "How do I upload a bank statement?"]],
  [/gst/, ["What is ITC?", "What is the difference between GSTR-1 and GSTR-3B?", "How do I match GSTR-2B?"]],
  [/tally/, ["How do I connect Tally?", "Tally says it can't connect — what do I do?"]],
  [/whatsapp/, ["How do I link WhatsApp?", "What can I do on WhatsApp?"]],
  [/audit/, ["What does the health score mean?", "How do I fix a red item?"]],
  [/invoice|sales/, ["How do I send an invoice on WhatsApp?", "How do I record a customer payment?"]],
];
const DEFAULT_SUGGEST = ["How do I start?", "How do I link WhatsApp?", "How do I connect Tally?", "What is reconciliation?"];

const CSS = `
.fbg-pill{position:fixed;right:104px;bottom:34px;z-index:149;display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 16px 0 8px;border-radius:999px;border:1px solid #E6DFD0;background:#FFFDF8;color:#12352D;font:inherit;font-weight:800;font-size:14px;cursor:pointer;box-shadow:0 14px 30px -16px rgba(15,43,37,.55);transition:transform .15s}
.fbg-pill:hover{transform:translateY(-2px)}
.fbg-pill:focus-visible,.fbg-x:focus-visible,.fbg-tab:focus-visible,.fbg-btn:focus-visible,.fbg-chip:focus-visible{outline:3px solid #C9A24A;outline-offset:2px}
.fbg-ring{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:10px;font-weight:900;color:#12352D}
.fbg-ring span{width:22px;height:22px;border-radius:50%;background:#FFFDF8;display:grid;place-items:center}
.fbg-scrim{position:fixed;inset:0;z-index:300;background:rgba(10,24,20,.28)}
.fbg{position:fixed;top:0;right:0;bottom:0;z-index:301;width:min(440px,100vw);display:flex;flex-direction:column;background:#FBF8F1;color:#10241F;box-shadow:-24px 0 60px -30px rgba(10,24,20,.6);animation:fbgIn .22s ease-out}
@keyframes fbgIn{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}
.fbg-head{padding:16px 18px 0;background:linear-gradient(160deg,#12352D,#0D2923);color:#fff}
.fbg-top{display:flex;align-items:center;gap:10px}
.fbg-top h2{margin:0;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:21px;font-weight:700;flex:1}
.fbg-top small{display:block;font-family:system-ui,sans-serif;font-size:12px;font-weight:500;color:#B9C8C2;margin-top:2px}
.fbg-x{width:34px;height:34px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#fff;font-size:18px;cursor:pointer}
.fbg-tabs{display:flex;gap:2px;margin-top:14px;overflow-x:auto;scrollbar-width:none}
.fbg-tab{flex:none;height:38px;padding:0 12px;border:0;border-radius:10px 10px 0 0;background:transparent;color:#C9D3CE;font:inherit;font-weight:800;font-size:13px;cursor:pointer}
.fbg-tab[aria-selected="true"]{background:#FBF8F1;color:#12352D}
.fbg-body{flex:1;overflow-y:auto;padding:16px 18px 22px;display:flex;flex-direction:column;gap:12px}
.fbg-card{background:#FFFDF8;border:1px solid #E6DFD0;border-radius:16px;padding:14px}
.fbg-card h3{margin:0 0 6px;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:17px}
.fbg-muted{color:#5E6B66;font-size:13px;line-height:1.5}
.fbg-bar{height:8px;border-radius:99px;background:#EDE6D6;overflow:hidden}.fbg-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#3E7D62,#12352D);transition:width .5s}
.fbg-step{display:flex;gap:11px;align-items:flex-start;padding:11px 12px;border-radius:14px;background:#FFFDF8;border:1px solid #E6DFD0}
.fbg-step.next{border:2px solid #C9A24A;background:#FFF9EA}
.fbg-step.done{opacity:.72}
.fbg-tick{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:900;border:2px solid #C9C2B2;color:#5E6B66}
.done .fbg-tick{background:#0B7A55;border-color:#0B7A55;color:#fff}
.next .fbg-tick{border-color:#C9A24A;color:#9A6B22}
.fbg-step b{display:block;font-size:14px}
.fbg-step p{margin:3px 0 7px;font-size:12.5px;color:#5E6B66;line-height:1.45}
.fbg-opt{font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#9A6B22;margin-left:6px}
.fbg-btn{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 13px;border-radius:10px;border:0;background:#12352D;color:#F7EFD9;font:inherit;font-weight:800;font-size:13px;text-decoration:none;cursor:pointer}
.fbg-btn.ghost{background:transparent;color:#12352D;border:1px solid #12352D}
.fbg-btn.gold{background:linear-gradient(160deg,#F0D392,#C9A24A);color:#10241F}
.fbg-btn:disabled{opacity:.5;cursor:default}
.fbg-alert{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:14px;font-size:13px;line-height:1.45}
.fbg-alert.warn{background:#FFF4DB;border:1px solid #F2D29B;color:#5C3E00}
.fbg-alert.info{background:#E9F3EE;border:1px solid #C8E2D5;color:#12352D}
.fbg-chips{display:flex;flex-wrap:wrap;gap:6px}
.fbg-chip{border:1px solid #E6DFD0;background:#FFFDF8;color:#12352D;border-radius:999px;padding:7px 11px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;text-align:left}
.fbg-msgs{display:flex;flex-direction:column;gap:10px}
.fbg-msg{max-width:92%;padding:10px 13px;border-radius:14px;font-size:13.5px;line-height:1.5;white-space:pre-wrap}
.fbg-msg.me{align-self:flex-end;background:#12352D;color:#fff;border-bottom-right-radius:4px}
.fbg-msg.guide{align-self:flex-start;background:#FFFDF8;border:1px solid #E6DFD0;border-bottom-left-radius:4px}
.fbg-msg ol{margin:8px 0 0;padding-left:20px;white-space:normal}.fbg-msg li{margin:3px 0}
.fbg-src{display:inline-block;margin-top:8px;font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#9A6B22}
.fbg-ask{display:flex;gap:8px;padding:12px 18px 16px;border-top:1px solid #E6DFD0;background:#FBF8F1}
.fbg-ask input{flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid #D9D1BF;background:#fff;padding:0 13px;font:inherit;font-size:14px;color:#10241F}
.fbg-topic{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:left;padding:12px;border-radius:14px;border:1px solid #E6DFD0;background:#FFFDF8;cursor:pointer;font:inherit;color:#10241F}
.fbg-topic .ic{flex:none;width:38px;height:38px;border-radius:12px;display:grid;place-items:center;font-size:19px;background:#F3E8D2}
.fbg-topic b{display:block;font-size:14.5px}.fbg-topic span{font-size:12.5px;color:#5E6B66;line-height:1.4}
.fbg-ol{margin:8px 0 0;padding-left:20px;font-size:13.5px;line-height:1.55}.fbg-ol li{margin:4px 0}
.fbg-tip{font-size:12.5px;color:#5E6B66;padding:8px 10px;border-radius:10px;background:#F5F0E4;margin-top:6px}
.fbg-score{display:flex;align-items:center;gap:14px}
.fbg-score .num{width:70px;height:70px;border-radius:50%;display:grid;place-items:center;font-family:'Book Antiqua',Georgia,serif;font-size:24px;font-weight:700}
.fbg-find{border-left:4px solid #C2321F;padding:11px 12px;border-radius:12px;background:#FFFDF8;border-top:1px solid #E6DFD0;border-right:1px solid #E6DFD0;border-bottom:1px solid #E6DFD0}
.fbg-find.warn{border-left-color:#C9A24A}
.fbg-find b{font-size:14px}.fbg-find p{margin:5px 0;font-size:13px;line-height:1.5;color:#3E4B46}
.fbg-todo{font-size:13px;font-weight:700;color:#12352D;margin:6px 0 8px}
.fbg-word{padding:10px 12px;border-radius:12px;background:#FFFDF8;border:1px solid #E6DFD0}.fbg-word b{font-size:14px}.fbg-word p{margin:3px 0 0;font-size:13px;color:#3E4B46;line-height:1.45}
@media (max-width:760px){.fbg-pill{right:80px;bottom:106px;height:40px;padding:0 13px 0 6px;font-size:13px}.fbg{width:100vw}}
@media (prefers-reduced-motion:reduce){.fbg,.fbg-pill,.fbg-bar i{animation:none;transition:none}}
`;

export default function FreBookGuide() {
  const path = usePathname() ?? "";
  const { businessId, businessName } = useActiveBusinessStore();   // mounted beside the page, outside its provider
  const tally = useTally({ autoConnect: false });   // the layout already keeps Tally connected
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("start");
  const [status, setStatus] = useState<GuideStatus | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState(false);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [wordQ, setWordQ] = useState("");
  const [inFrame, setInFrame] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixMsg, setFixMsg] = useState("");
  // One tap: move a customer / supplier ledger to its proper group (the change is kept in the audit log)
  async function fixGroup(fix: { accountId: string; head: string; label: string }) {
    if (!businessId) return;
    setFixing(fix.accountId); setFixMsg("");
    const r = await fetch("/api/finance/ledger-edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: businessId, account_id: fix.accountId, head: fix.head }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setFixing(null);
    setFixMsg(r?.ok ? `✓ Done — ${fix.label.replace(/^Move/, "moved")}. Change its group in Tally too (Alter → Ledger), then push again.` : (d.error ?? "Couldn't change the group."));
    if (r?.ok) load();
  }
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoadErr("");
    const r = await fetch(`/api/finance/guide?business_id=${encodeURIComponent(businessId)}`).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    if (r?.ok && d.status) setStatus(d.status as GuideStatus); else setLoadErr(d.error ?? "Couldn't load your setup status.");
  }, [businessId]);

  useEffect(() => { try { setInFrame(window.self !== window.top); } catch { setInFrame(true); } }, []);
  useEffect(() => { setStatus(null); setAudit(null); setMsgs([]); load(); }, [load]);
  // Welcome walk-through: opens by itself once per business while setup is mostly not done
  useEffect(() => {
    if (!status || !businessId || inFrame) return;
    const key = `fbg-welcomed:${businessId}`;
    let seen = false; try { seen = localStorage.getItem(key) === "1"; } catch { seen = true; }
    if (seen) return;
    if (setupProgress(setupSteps(status)).done <= 2) { setWelcome(true); setTab("start"); setOpen(true); }
    try { localStorage.setItem(key, "1"); } catch { /* */ }
  }, [status, businessId, inFrame]);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ tab?: Tab; topic?: string; ask?: string }>).detail ?? {};
      setOpen(true); setTab(d.tab ?? (d.topic ? "topics" : d.ask ? "ask" : "start")); if (d.topic) setTopic(d.topic); if (d.ask) void ask(d.ask);
    };
    window.addEventListener("fb-guide-open", onOpen);
    return () => window.removeEventListener("fb-guide-open", onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);
  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs, asking]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  const steps = useMemo(() => (status ? setupSteps(status) : []), [status]);
  const prog = useMemo(() => setupProgress(steps), [steps]);
  const alerts = useMemo(() => (status ? attention(status) : []), [status]);
  const suggestions = (SUGGEST.find(([re]) => re.test(path))?.[1] ?? DEFAULT_SUGGEST);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || !businessId || asking) return;
    setTab("ask"); setQ(""); setAsking(true);
    setMsgs(m => [...m, { who: "me", text: question }]);
    const r = await fetch("/api/finance/guide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: businessId, mode: "ask", question, page: path }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setAsking(false);
    setMsgs(m => [...m, r?.ok ? { who: "guide", text: d.reply, steps: d.steps, href: d.href, cta: d.cta, source: d.source, credits: d.credits } : { who: "guide", text: d.error ?? "I couldn't answer just now — please try again." }]);
  }

  async function runAudit() {
    if (!businessId) return;
    setAuditing(true);
    const r = await fetch("/api/finance/guide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: businessId, mode: "audit" }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setAuditing(false);
    setAudit(r?.ok ? d as Audit : { findings: [], ai: false, error: d.error ?? "Couldn't run the check right now." });
  }

  // Form pages (new invoice, bill, journal, edits): the floating button would sit over the totals — hidden there
  const formPage = /\/(new|edit)(\/|$)/.test(path);
  if (inFrame || !businessId || formPage || path.startsWith("/finance/select-business")) return null;
  const ringBg = `conic-gradient(#0B7A55 ${prog.pct * 3.6}deg, #E6DFD0 0)`;
  const topicObj = GUIDE_TOPICS.find(t => t.id === topic) ?? null;
  const go = () => setOpen(false);

  return (
    <>
      <style>{CSS}</style>
      {!open && !path.startsWith("/finance/chat-book") && (   /* the chat page keeps its corner for the message box */
        <button className="fbg-pill" onClick={() => { setOpen(true); setWelcome(false); }} aria-label={`Open FreBook Guide${status ? ` — setup ${prog.done} of ${prog.total} done` : ""}`}>
          <span className="fbg-ring" style={{ background: status ? ringBg : "#E6DFD0" }}><span>{status ? `${prog.done}/${prog.total}` : "?"}</span></span>
          Guide
        </button>
      )}
      {open && (
        <>
          <div className="fbg-scrim" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside className="fbg" role="dialog" aria-modal="true" aria-label="FreBook Guide">
            <div className="fbg-head">
              <div className="fbg-top">
                <h2>FreBook Guide<small>Help in plain words{businessName ? ` · ${businessName}` : ""}</small></h2>
                <button className="fbg-x" onClick={() => setOpen(false)} aria-label="Close Guide">×</button>
              </div>
              <div className="fbg-tabs" role="tablist">
                {([["start", "Set up"], ["ask", "Ask"], ["topics", "How-to"], ["health", "Health check"], ["words", "Words explained"]] as [Tab, string][]).map(([t, l]) => (
                  <button key={t} role="tab" aria-selected={tab === t} className="fbg-tab" onClick={() => { setTab(t); if (t === "topics") setTopic(null); }}>{l}</button>
                ))}
              </div>
            </div>

            <div className="fbg-body">
              {tab === "start" && (
                <>
                  {welcome && (
                    <div className="fbg-card" style={{ background: "linear-gradient(160deg,#FFF9EA,#FFFDF8)", borderColor: "#E9D49E" }}>
                      <h3>Welcome to FreBook 👋</h3>
                      <p className="fbg-muted" style={{ margin: 0 }}>I&apos;ll help you get set up — about 10 minutes, and no accounting knowledge needed. Do the steps below in order; tap any step to go straight there. You can open me any time from the <b>Guide</b> button.</p>
                    </div>
                  )}
                  {loadErr && <div className="fbg-alert warn">{loadErr} <button className="fbg-btn ghost" onClick={load}>Try again</button></div>}
                  {!status && !loadErr && <p className="fbg-muted">Checking your setup…</p>}
                  {status && (
                    <>
                      <div className="fbg-card">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                          <h3 style={{ margin: 0 }}>Your setup</h3>
                          <b style={{ fontSize: 13, color: "#0B7A55" }}>{prog.done} of {prog.total} done</b>
                        </div>
                        <div className="fbg-bar" aria-hidden="true"><i style={{ width: `${prog.pct}%` }} /></div>
                        {prog.next && <p className="fbg-muted" style={{ margin: "8px 0 0" }}>Next: <b style={{ color: "#12352D" }}>{prog.next.title}</b></p>}
                        {!prog.next && <p className="fbg-muted" style={{ margin: "8px 0 0" }}>All set! 🎉 Now just tell FreBook what happens each day.</p>}
                      </div>
                      {fixMsg && <div className={`fbg-alert ${fixMsg.startsWith("✓") ? "info" : "warn"}`} role="status">{fixMsg}</div>}
                      {alerts.map((a, i) => (
                        <div key={i} className={`fbg-alert ${a.level}`}><span>{a.level === "warn" ? "⚠️ " : "ℹ️ "}{a.text}</span>{a.fix
                          ? <button className="fbg-btn" style={{ alignSelf: "flex-start" }} disabled={fixing === a.fix.accountId} onClick={() => fixGroup(a.fix!)}>{fixing === a.fix.accountId ? "Moving…" : a.fix.label}</button>
                          : <Link href={a.href} onClick={go} className="fbg-btn" style={{ alignSelf: "flex-start" }}>{a.cta} →</Link>}</div>
                      ))}
                      {steps.map(s => {
                        const isNext = prog.next?.id === s.id;
                        return (
                          <div key={s.id} className={`fbg-step${s.done ? " done" : ""}${isNext ? " next" : ""}`}>
                            <span className="fbg-tick" aria-hidden="true">{s.done ? "✓" : steps.indexOf(s) + 1}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <b>{s.title}{s.optional && <span className="fbg-opt">Optional</span>}{s.done && <span className="fbg-opt" style={{ color: "#0B7A55" }}>Done</span>}</b>
                              <p>{s.why}</p>
                              {s.id === "tally" && !s.done && <p style={{ marginTop: -4 }}>Tally on this computer: <b>{tallyStatusWord(tally)}</b></p>}
                              {!s.done && <Link href={s.href} onClick={go} className={`fbg-btn${isNext ? " gold" : " ghost"}`}>{s.cta} →</Link>}
                            </div>
                          </div>
                        );
                      })}
                      <div className="fbg-card">
                        <h3>Stuck somewhere?</h3>
                        <p className="fbg-muted" style={{ margin: "0 0 10px" }}>Ask me anything in your own words — “how do I add my bank?”, “what is GST input credit?”.</p>
                        <button className="fbg-btn" onClick={() => setTab("ask")}>Ask a question</button>
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === "ask" && (
                <>
                  {!msgs.length && (
                    <div className="fbg-card">
                      <h3>Ask me anything</h3>
                      <p className="fbg-muted" style={{ margin: "0 0 10px" }}>Type in your own words. Most answers are free; when the AI has to think it uses 1 AI credit.</p>
                      <div className="fbg-chips">{suggestions.map(s => <button key={s} className="fbg-chip" onClick={() => ask(s)}>{s}</button>)}</div>
                    </div>
                  )}
                  <div className="fbg-msgs" aria-live="polite">
                    {msgs.map((m, i) => (
                      <div key={i} className={`fbg-msg ${m.who}`}>
                        {m.text}
                        {m.steps?.length ? <ol>{m.steps.map((s, j) => <li key={j}>{s}</li>)}</ol> : null}
                        {m.href && <div style={{ marginTop: 9 }}><Link href={m.href} onClick={go} className="fbg-btn">{m.cta ?? "Open"} →</Link></div>}
                        {m.who === "guide" && m.source && <div className="fbg-src">{m.source === "ai" ? "AI answer · 1 credit" : "Free answer"}</div>}
                        {m.credits && <div className="fbg-tip">{m.credits}</div>}
                      </div>
                    ))}
                    {asking && <div className="fbg-msg guide">Thinking…</div>}
                    <div ref={endRef} />
                  </div>
                  {msgs.length > 0 && <div className="fbg-chips">{suggestions.slice(0, 3).map(s => <button key={s} className="fbg-chip" onClick={() => ask(s)}>{s}</button>)}</div>}
                </>
              )}

              {tab === "topics" && !topicObj && GUIDE_TOPICS.map(t => (
                <button key={t.id} className="fbg-topic" onClick={() => setTopic(t.id)}>
                  <span className="ic" aria-hidden="true">{t.icon}</span>
                  <span style={{ flex: 1 }}><b>{t.title}</b><span>{t.intro}</span></span>
                </button>
              ))}
              {tab === "topics" && topicObj && (
                <div className="fbg-card">
                  <button className="fbg-chip" onClick={() => setTopic(null)} style={{ marginBottom: 10 }}>← All topics</button>
                  <h3>{topicObj.icon} {topicObj.title}</h3>
                  <p className="fbg-muted" style={{ margin: 0 }}>{topicObj.intro}</p>
                  {topicObj.id === "tally" && (
                    <div className="fbg-alert info" style={{ marginTop: 10 }}>
                      <span>Tally on this computer: <b>{tallyStatusWord(tally)}</b>{status?.tally.company ? ` · this business sends to “${status.tally.company}”` : ""}</span>
                      <button className="fbg-btn" style={{ alignSelf: "flex-start" }} disabled={tally.status === "connecting"} onClick={() => connectTally({})}>{tally.status === "connecting" ? "Checking…" : "Test the connection"}</button>
                    </div>
                  )}
                  {topicObj.id === "whatsapp" && status && (
                    <div className={`fbg-alert ${status.whatsapp.linked ? "info" : "warn"}`} style={{ marginTop: 10 }}>{status.whatsapp.linked ? "✓ Your WhatsApp is linked to this business." : status.whatsapp.pending ? "You started linking — send the code to finish." : "Your WhatsApp isn't linked yet."}</div>
                  )}
                  {topicObj.id === "bank" && status && (
                    <div className="fbg-alert info" style={{ marginTop: 10 }}>{status.statements.count ? `${status.statements.count} statement${status.statements.count === 1 ? "" : "s"} uploaded${status.statements.last ? `, last on ${new Date(status.statements.last).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}.` : "No bank statement uploaded yet."}{status.suspense.count ? ` ${status.suspense.count} entries are waiting in Suspense.` : ""}</div>
                  )}
                  <ol className="fbg-ol">{topicObj.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                  {topicObj.tips?.map((t, i) => <div key={i} className="fbg-tip">💡 {t}</div>)}
                  <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                    <Link href={topicObj.href} onClick={go} className="fbg-btn">{topicObj.cta} →</Link>
                    <button className="fbg-btn ghost" onClick={() => ask(`Help me with ${topicObj.title.toLowerCase()} for my business`)}>Ask about my case</button>
                  </div>
                </div>
              )}

              {tab === "health" && (
                <>
                  <div className="fbg-card">
                    <h3>Check my books</h3>
                    <p className="fbg-muted" style={{ margin: "0 0 10px" }}>I&apos;ll read all your entries for this year and tell you, in plain words, what looks wrong and how to fix it. Nothing is changed.</p>
                    <button className="fbg-btn gold" onClick={runAudit} disabled={auditing}>{auditing ? "Checking your books…" : audit ? "Check again" : "Check my books"}</button>
                  </div>
                  {audit?.error && <div className="fbg-alert warn">{audit.error}</div>}
                  {audit && !audit.error && (
                    <>
                      <div className="fbg-card fbg-score">
                        <div className="num" style={{ background: `conic-gradient(${(audit.score ?? 0) >= 80 ? "#0B7A55" : (audit.score ?? 0) >= 50 ? "#C9A24A" : "#C2321F"} ${(audit.score ?? 0) * 3.6}deg,#EDE6D6 0)` }}><span style={{ width: 56, height: 56, borderRadius: "50%", background: "#FFFDF8", display: "grid", placeItems: "center" }}>{audit.score ?? "–"}</span></div>
                        <div><b style={{ fontSize: 15 }}>{(audit.score ?? 0) >= 80 ? "Your books look healthy" : (audit.score ?? 0) >= 50 ? "A few things to fix" : "Needs attention"}</b><div className="fbg-muted">Score out of 100{audit.fy ? ` · ${audit.fy}` : ""}. {audit.findings.length ? `${audit.findings.length} thing${audit.findings.length === 1 ? "" : "s"} to look at.` : "Nothing to fix. 🎉"}</div></div>
                      </div>
                      {audit.credits && <div className="fbg-tip">{audit.credits}</div>}
                      {audit.findings.map(f => (
                        <div key={f.id} className={`fbg-find${f.level === "warn" ? " warn" : ""}`}>
                          <b>{f.level === "fail" ? "🔴" : "🟡"} {f.title}</b>
                          <div className="fbg-muted" style={{ fontSize: 11.5 }}>{f.area}{f.count ? ` · ${f.count} entr${f.count === 1 ? "y" : "ies"}` : ""}</div>
                          <p>{f.plain}</p>
                          {f.todo && <div className="fbg-todo">👉 {f.todo}</div>}
                          <Link href={f.href} onClick={go} className="fbg-btn ghost">Fix this →</Link>
                        </div>
                      ))}
                      {audit.findings.length > 0 && <div className="fbg-src" style={{ marginTop: 0 }}>{audit.ai ? "Explained by AI · 1 credit" : "Built-in explanations · free"}</div>}
                      <Link href="/finance/audit360" onClick={go} className="fbg-btn ghost" style={{ alignSelf: "flex-start" }}>See the full report →</Link>
                    </>
                  )}
                </>
              )}

              {tab === "words" && (
                <>
                  <input value={wordQ} onChange={e => setWordQ(e.target.value)} placeholder="Search a word, e.g. ITC" aria-label="Search words" style={{ height: 42, borderRadius: 12, border: "1px solid #D9D1BF", padding: "0 12px", font: "inherit", fontSize: 14, background: "#fff", color: "#10241F" }} />
                  {GLOSSARY.filter(g => !wordQ || `${g.term} ${g.plain}`.toLowerCase().includes(wordQ.toLowerCase())).map(g => (
                    <div key={g.term} className="fbg-word"><b>{g.term}</b><p>{g.plain}</p></div>
                  ))}
                  <button className="fbg-btn ghost" style={{ alignSelf: "flex-start" }} onClick={() => ask(wordQ ? `What does ${wordQ} mean?` : "Explain accounting words I should know")}>Ask about another word</button>
                </>
              )}
            </div>

            {(tab === "ask" || tab === "start") && (
              <form className="fbg-ask" onSubmit={e => { e.preventDefault(); ask(q); }}>
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask in your own words…" aria-label="Ask the Guide" maxLength={600} />
                <button className="fbg-btn" style={{ height: 44 }} disabled={!q.trim() || asking}>Ask</button>
              </form>
            )}
          </aside>
        </>
      )}
    </>
  );
}
