"use client";
import { penaltyFor } from "@/lib/penaltyClock";
import { activeCountry, cur, formatINR } from "@/lib/money";
import { dueChip } from "@/lib/dueText";
// FreBook home — a desk, read top to bottom: the question, books at a glance, what needs you today, what's coming up.
// Cream ground, deep green and gold. Every figure comes from /api/finance/dashboard.
import { useState, useEffect } from "react";
import { useTally, tallyLabel } from "@/lib/tallyConnection";
import Link from "next/link";
import { useBrand } from "@/lib/brand";
import { useRouter } from "next/navigation";
import { gstReturnLink } from "@/lib/gstIntent";
import { setPendingFiles } from "@/lib/pendingFile";
import NewsTicker from "@/components/finance/NewsTicker";
import TypeLine from "@/components/finance/TypeLine";
import type { Dashboard } from "@/lib/dashboard";
import { periodLabel } from "@/lib/finance/fy";

const LIGHT = {
  ground: "#F4EFE4", tile: "#FFFDF8", line: "#E6DFD0", ink: "#10241F", muted: "#5E6B66",
  green: "#12352D", greenSoft: "#E4ECE8", gold: "#865C1B", goldSoft: "#F3E8D2", goldLine: "#C99A4E",
  pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#C2321F", negSoft: "#FDECEA", warn: "#8A5A00", warnSoft: "#FFF4DB",
  // Books at a glance: FreBook's deep green panel
  gBg: "#12352D", gBorder: "none", gShadow: "none", gInk: "#F4EFE4", gStrong: "#FFFFFF", gMuted: "#B9C7C1", gHead: "#D9B56F",
  gRule: "rgba(255,255,255,0.14)", gRuleSoft: "rgba(255,255,255,0.1)", gNeg: "#F3A58F", gPos: "#A8F0CF", gBtnLine: "rgba(255,255,255,0.25)", gBtnBg: "transparent",
};
// BooksAI's Home: Sapphire & Platinum, light — white cards, sapphire type and accents, a soft blue summary panel
const SAPPHIRE: typeof LIGHT = {
  ground: "#EEF2FA", tile: "#FFFFFF", line: "#DCE3F0", ink: "#0D1E52", muted: "#5B6785",
  green: "#1F4FD1", greenSoft: "#E8EEFB", gold: "#2F5BD8", goldSoft: "#EAF0FF", goldLine: "#9DB3EA",
  pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#C2321F", negSoft: "#FDECEA", warn: "#8A5A00", warnSoft: "#FFF4DB",
  gBg: "linear-gradient(135deg,#F4F7FF 0%,#E7EEFF 100%)", gBorder: "1px solid #D3DDF5", gShadow: "0 18px 40px -30px rgba(31,79,209,0.55)",
  gInk: "#22305C", gStrong: "#0D1E52", gMuted: "#6A7696", gHead: "#2F5BD8",
  gRule: "#C9D5F2", gRuleSoft: "#DCE4F7", gNeg: "#C2321F", gPos: "#0B7A55", gBtnLine: "#C3D1F2", gBtnBg: "#FFFFFF",
};
let C = LIGHT;
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";

type TaxDesk = {
  links: { portal: string; identifier: string; status: string; last_sync_at: string | null; provider: string }[];
  statuses: { portal: string; kind: string; form: string; period: string; status: string; arn: string | null; filed_on: string | null; amount: number | null; demo: boolean }[];
  notices: { id: string; title: string; authority: string | null; reply_due: string | null; amount: number | null }[];
};
type Props = { dash: (Dashboard & { taxDesk?: TaxDesk }) | null; bizName: string; greeting: string; controls: React.ReactNode; dashErr?: string; onRetry?: () => void; gst?: React.ReactNode; tallyPanel?: React.ReactNode };

// Icon and accent colour for each Key numbers tile
const KPI_LOOK: Record<string, { c: string; d: string }> = {
  "Income": { c: "#5DCAA5", d: "M4 17l6-6 4 4 6-7M15 8h5v5" },
  "Expenses": { c: "#F0A08C", d: "M4 7l6 6 4-4 6 7M15 16h5v-5" },
  "Net result": { c: "#0B2C25", d: "M4 20h16M7 16V10M12 16V5M17 16v-4" },
  "Cash & bank": { c: "#E9C27A", d: "M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18" },
  "Receivables": { c: "#7FC8E8", d: "M12 4v12M7 11l5 5 5-5M5 20h14" },
  "Payables": { c: "#E7B86F", d: "M12 20V8M7 13l5-5 5 5M5 4h14" },
};

export default function HomeDesk({ dash, bizName, greeting, controls, dashErr, onRetry, gst, tallyPanel }: Props) {
  const india = activeCountry() === "IN";
  const b = useBrand();
  const brand = b.name;
  C = b.key === "cswa" ? SAPPHIRE : LIGHT;
  const router = useRouter();
  const tally = useTally();
  const [mode, setMode] = useState<"record" | "ask">("record");
  // Opened from WhatsApp: recording happens in the chat, so only "Ask" is offered here
  const [fromWa, setFromWa] = useState(false);
  useEffect(() => { try { if (sessionStorage.getItem("fw_from_wa") === "1") { setFromWa(true); setMode("ask"); } } catch { /* */ } }, []);
  const [text, setText] = useState("");
  const [allDues, setAllDues] = useState(false);
  const [allNeeds, setAllNeeds] = useState(false);
  // "More" (news, GST status, Smart Inbox, Tax desk, Tally, Insight) stays closed unless this person opened it last time
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { try { setMoreOpen(localStorage.getItem("fw_home_more") === "1"); } catch { /* */ } }, []);
  // A GST return request opens the GST page on that return and month; everything else goes to the FreBook chat
  const go = (t: string) => { const v = t.trim(); if (!v) return; const gst = gstReturnLink(v); router.push(gst ?? `/finance/chat-book?q=${encodeURIComponent(v)}`); };

  // Figures as accountants write them: grouped, no symbol (the card says the unit), negatives in brackets
  const locale = dash?.locale ?? "en-IN";
  const num = (n: number | undefined | null) => n == null ? "—" : (() => { const s = `${cur()}${Math.round(Math.abs(n)).toLocaleString(locale)}`; return n < 0 ? `(${s})` : s; })();
  const money = (n: number | undefined | null) => n == null ? "—" : formatINR(Math.round(n), { decimals: false });

  const income = dash?.revenue ?? 0, spent = dash?.expenses ?? 0, profit = dash?.profit ?? 0;
  const ratioNote = income > 0 && spent > 0
    ? spent > income ? `Expenses are about ${(spent / income).toFixed(spent / income >= 10 ? 0 : 1).replace(/\.0$/, "")}× income so far.` : `Expenses are ${Math.round((spent / income) * 100)}% of income — ${Math.round((profit / income) * 100)}% margin.`
    : income === 0 && spent > 0 ? "No income recorded yet this period." : "";
  const dues = dash?.compliance ?? [];
  const today = new Date();

  // Needs you today: overdue filings first, then the books' own alerts
  const needs: { tone: "bad" | "warn" | "info"; title: string; sub: string; action: string; href: string; primary?: boolean }[] = [];
  for (const d of dues.filter(x => x.daysLeft < 0 && !x.filed).slice(0, 2)) {
    // Without the GST portal linked FreBook can't know whether it was filed — never call it late on a guess
    if (!(dash as unknown as { portalKnown?: boolean })?.portalKnown && /GSTR/i.test(d.title)) { needs.push({ tone: "warn", title: `${d.title} for ${d.period} — was due ${new Date(d.due + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`, sub: "Status unknown — connect the GST portal to check whether it was filed", action: "Connect portal", href: "/finance/portals" }); continue; }
    needs.push({ tone: "bad", title: `${d.title} for ${d.period} is overdue`, sub: `Due ${new Date(d.due + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · late fee running`, action: "Prepare return", href: d.href, primary: true });
  }
  for (const a of dash?.alerts ?? []) {
    if (needs.length >= 4) break;
    const [title, ...rest] = a.text.split(/(?<=[.—])\s+/);
    needs.push({ tone: a.tone, title: title.replace(/[.—]$/, ""), sub: rest.join(" "), action: a.action, href: a.href });
  }

  const tile: React.CSSProperties = { background: C.tile, border: `1px solid ${C.line}`, borderRadius: 18, padding: 20, display: "flex", flexDirection: "column", gap: 12, minWidth: 0 };
  const eyebrow: React.CSSProperties = { fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: C.gold };
  const h2: React.CSSProperties = { margin: 0, fontFamily: SERIF, fontSize: 21, fontWeight: 700, color: C.ink };
  const ghostBtn: React.CSSProperties = { alignSelf: "flex-start", fontSize: 12.5, fontWeight: 700, padding: "7px 12px", borderRadius: 9, border: `1px solid ${C.line}`, background: "#FFFFFF", color: C.ink, textDecoration: "none", whiteSpace: "nowrap" };

  return (
    <div className="hd" style={{ display: "flex", flexDirection: "column", gap: 18, color: C.ink }}>
      <style>{`
        .hd-main { display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1.2fr); }
        .hd-glance { display: grid; gap: 28px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .hd-dues { display: grid; gap: 12px; grid-template-columns: repeat(5, minmax(0, 1fr)); }
        .hd-bottom { display: grid; gap: 18px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .hd-lower { display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
        @media (max-width: 1100px) { .hd-main { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .hd-main > :last-child { grid-column: 1 / -1; } .hd-lower { grid-template-columns: minmax(0, 1fr); } .hd-dues { grid-template-columns: repeat(3, minmax(0, 1fr)); } .hd-bottom { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 640px) {
          .hd-glance, .hd-bottom { grid-template-columns: minmax(0, 1fr); }
          .hd-dues { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 72%; overflow-x: auto; scrollbar-width: none; }
          .hd-main { grid-template-columns: minmax(0, 1fr) !important; } .hd-main > :last-child { grid-column: auto; } .hd-entry textarea { min-height: 70px !important; font-size: 17px !important; } .hd-tip, .hd-sugg { display: none; }
          .hd-h1 { font-size: 26px !important; }
        }
        .hd-pulse { position: relative; overflow: hidden; border-radius: 22px; padding: clamp(16px, 1.8vw, 22px); background: radial-gradient(700px 300px at 100% 0%, rgba(233,194,122,0.14), rgba(233,194,122,0) 60%), linear-gradient(160deg, #0A1F1B 0%, #0C2622 60%, #0F2E28 100%); color: #FFFFFF; display: flex; flex-direction: column; gap: 14px; box-shadow: 0 30px 60px -34px rgba(6,26,22,0.75); }
        .hd-pulse::before { content: ""; position: absolute; inset: 0; pointer-events: none; background-image: radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px); background-size: 18px 18px; mask-image: linear-gradient(180deg, #000, transparent 70%); -webkit-mask-image: linear-gradient(180deg, #000, transparent 70%); }
        .hd-pulse > * { position: relative; }
        .hd-glass { min-width: 0; border-radius: 18px; padding: 16px 18px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.10); display: flex; flex-direction: column; gap: 4px; color: #FFFFFF; }
        .hd-pill-ic { width: 38px; height: 38px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.04); color: #DCE9E3; display: flex; align-items: center; justify-content: center; }
        .hd-pill-ic:hover { background: rgba(255,255,255,0.1); }
        .hd-hero::after { content: ""; position: absolute; right: -40px; top: -20px; width: 62%; height: 120%; pointer-events: none; background-image: radial-gradient(rgba(233,194,122,0.55) 1.2px, transparent 1.6px); background-size: 14px 14px; -webkit-mask-image: radial-gradient(ellipse 60% 45% at 65% 55%, #000 10%, transparent 70%); mask-image: radial-gradient(ellipse 60% 45% at 65% 55%, #000 10%, transparent 70%); transform: skewY(-8deg); opacity: .85; }
        .hd-hero > * { position: relative; z-index: 1; }
        @media (max-width: 640px) { .hd-hero::after { display: none; } }
        .hd-dshort, .hd-s { display: none; }
        @media (max-width: 640px) {
          .hd-hero { padding: 22px 18px 18px !important; border-radius: 24px !important; }
          .hd-dlong, .hd-tag, .hd-l { display: none; } .hd-dshort, .hd-s { display: inline; }
          .hd-date { font-size: 12px !important; letter-spacing: .2em !important; }
          .hd-h1 { font-size: 30px !important; line-height: 1.1 !important; }
          .hd-bizline { flex-direction: column; align-items: flex-start !important; gap: 6px !important; }
          .hd-biz { font-size: 13.5px; letter-spacing: .02em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .hd-tallyco { display: none; }
          .hd-controls { margin-left: 0 !important; width: 100%; display: grid !important; grid-template-columns: auto minmax(0,1fr); gap: 8px !important; margin-top: 6px; }
          .hd-controls > * { min-width: 0; }
          .hd-fylab { display: none; }
          .hd-controls > label { padding: 0 5px !important; }
          .hd-controls > select { width: 100%; height: 40px !important; border-radius: 999px !important; padding: 0 14px !important; }
          .hd-controls > [role=group] { grid-column: 1 / -1; display: flex !important; width: 100%; overflow-x: auto; scrollbar-width: none; -webkit-mask-image: linear-gradient(90deg,#000 85%,transparent); mask-image: linear-gradient(90deg,#000 85%,transparent); }
          .hd-controls > [role=group]::-webkit-scrollbar { display: none; }
          .hd-controls > [role=group] > * { flex-shrink: 0; }
          .hd-entry { margin-top: 16px !important; padding: 12px 14px 14px !important; border-radius: 20px !important; }
          .hd-acts { display: grid !important; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px !important; }
          .hd-acts > .chip { justify-content: center; padding: 0 8px !important; height: 40px !important; font-size: 13.5px !important; }
          .hd-go { grid-column: 1 / -1; margin-left: 0 !important; width: 100%; justify-content: space-between; height: 52px !important; font-size: 16px !important; }
        }
        .hd-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
        .hd-headact { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
        .hd-headact > .hd-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .fw-qbig { display: inline-flex; align-items: center; gap: 9px; height: 40px; padding: 0 16px 0 6px; border-radius: 999px; font-weight: 800; font-size: 14px; text-decoration: none; white-space: nowrap; box-shadow: 0 10px 22px -16px rgba(15,43,37,.7); transition: transform .15s; }
        .fw-qbig:hover { transform: translateY(-2px); }
        .fw-qic { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-size: 14px; font-weight: 800; }
        .hd-kpis { display: grid; gap: 10px; grid-template-columns: repeat(6, minmax(0, 1fr)); }
        @media (max-width: 1500px) { .hd-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
        @media (max-width: 640px) { .hd-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } }
        .hd-kpi { position: relative; overflow: hidden; min-width: 0; border-radius: 16px; padding: 13px 14px 12px; background: linear-gradient(145deg, rgba(255,255,255,0.075), rgba(255,255,255,0.02)); border: 1px solid rgba(255,255,255,0.11); display: flex; flex-direction: column; gap: 6px; text-decoration: none; }
        .hd-kpi::after { content: ""; position: absolute; left: 14px; right: 14px; bottom: 0; height: 2px; border-radius: 2px; background: var(--ac); opacity: .55; }
        .hd-kpi:hover { border-color: rgba(233,194,122,0.4); }
        .hd-kpi .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .hd-kpi .kic { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; flex: none; color: var(--ac); background: color-mix(in srgb, var(--ac) 16%, transparent); }
        .hd-kpi .lab { font-size: 12.5px; font-weight: 600; color: #C6D8D0; }
        .hd-kpi .val { font-family: ${SERIF}; font-size: clamp(18px, 1.55vw, 24px); font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
        .hd-kpi .note { font-size: 12px; color: #B9D0C7; line-height: 1.35; }
        .hd-kpi.hero { background: linear-gradient(145deg, #FFFBF1, #F3E3BF); border-color: transparent; box-shadow: 0 16px 34px -20px rgba(233,194,122,0.7); }
        .hd-kpi.hero .lab, .hd-kpi.hero .note { color: #5B4A2A; }
        .hd-kpi.hero::after { display: none; }
        .hd-kpi.hero .kic { color: #0B2C25; background: rgba(11,44,37,0.10); }
        .hd-more { border-radius: 20px; border: 1px solid ${C.line}; background: ${C.tile}; padding: 4px 18px 18px; }
        .hd-more:not([open]) { padding-bottom: 4px; }
        .hd-more > summary { list-style: none; display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; min-height: 52px; padding-top: 14px; box-sizing: border-box; cursor: pointer; }
        .hd-more > summary::-webkit-details-marker { display: none; }
        .hd-more > summary .chev { margin-left: auto; align-self: center; color: ${C.muted}; transition: transform .15s; }
        .hd-more[open] > summary .chev { transform: rotate(180deg); }
        .hd-more > summary:focus-visible { outline: 2px solid ${C.goldLine}; outline-offset: 4px; border-radius: 8px; }
        @media (max-width: 640px) { .hd-headact { justify-content: flex-start; width: 100%; } .hd-headact > .hd-controls { width: 100%; } .hd-cta { flex: 1 1 auto; justify-content: center; } .hd-ask { font-size: 26px !important; } .hd-more { padding: 4px 14px 14px; } }
        @media (prefers-reduced-motion: reduce) { .fw-qbig { transition: none; } .fw-qbig:hover { transform: none; } }
        .hd-rec { background: ${C.tile}; border: 1px solid ${C.line}; border-radius: 22px; overflow: hidden; box-shadow: 0 18px 36px -30px rgba(11,44,37,.45); }
        .hd-rec-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: 18px 22px 14px; border-bottom: 1px solid ${C.line}; }
        .hd-rec-all { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid ${C.line}; background: #FFFFFF; color: ${C.ink}; font-size: 13.5px; font-weight: 700; text-decoration: none; white-space: nowrap; }
        .hd-rec-all:hover { border-color: ${C.goldLine}; }
        .hd-rec-empty { padding: 18px 22px 22px; font-size: 14px; color: ${C.muted}; }
        .hd-rec-list { list-style: none; margin: 0; padding: 6px 10px 10px; }
        .hd-rec-list li + li { border-top: 1px dashed ${C.line}; }
        .hd-rec-row { display: grid; grid-template-columns: 52px 38px minmax(0,1fr) auto 18px; align-items: center; gap: 14px; padding: 12px 12px; border-radius: 14px; text-decoration: none; color: ${C.ink}; transition: background .15s; }
        .hd-rec-row:hover { background: #F7F1E4; }
        .hd-rec-row:hover .hd-rec-go { color: ${C.ink}; transform: translateX(2px); }
        .hd-rec-row:focus-visible { outline: 2px solid ${C.goldLine}; outline-offset: -2px; }
        .hd-rec-date { width: 52px; height: 52px; border-radius: 14px; background: ${C.green}; color: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; }
        .hd-rec-date b { font-family: ${SERIF}; font-size: 20px; font-weight: 700; }
        .hd-rec-date small { font-size: 12px; font-weight: 800; letter-spacing: .1em; color: #E9C27A; margin-top: 4px; }
        .hd-rec-ic { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; }
        .hd-rec-txt { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
        .hd-rec-txt .n { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hd-rec-txt .m { font-size: 12.5px; color: ${C.muted}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hd-rec-amt { font-family: ${SERIF}; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
        .hd-rec-go { color: #B9B2A2; transition: transform .15s, color .15s; }
        @media (max-width: 640px) { .hd-rec-head { padding: 16px 16px 12px; } .hd-rec-list { padding: 4px 6px 8px; } .hd-rec-row { grid-template-columns: 46px minmax(0,1fr) auto; gap: 12px; padding: 12px 8px; } .hd-rec-ic, .hd-rec-go, .hd-rec-txt .no { display: none; } .hd-rec-date { width: 46px; height: 46px; } .hd-rec-amt { font-size: 16px; } }
        @media (prefers-reduced-motion: reduce) { .hd-rec-row, .hd-rec-go { transition: none; } }
        .hd a.lift, .hd button.lift { transition: transform .15s, box-shadow .15s, border-color .15s; }
        .hd a.lift:hover, .hd button.lift:hover { transform: translateY(-2px); box-shadow: 0 12px 24px -16px rgba(18,53,45,0.45); }
        .hd .chip:hover { border-color: ${C.green}; color: ${C.green}; }
        .hd .glink { color: #E8DCC2; } .hd .glink:hover { color: #FFFFFF; }
        .hd :focus-visible { outline: 2px solid ${C.goldLine}; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { .hd .lift { transition: none !important } }
      `}</style>

      {/* 1 · Header: the business, the year and the two main actions */}
      <header className="hd-head">
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ ...eyebrow, color: "#7A5A1E" }}>Dashboard</span>
          <h1 className="hd-h1" title={bizName} style={{ margin: 0, fontFamily: SERIF, fontSize: "clamp(22px,2.3vw,30px)", fontWeight: 700, color: C.ink, lineHeight: 1.15, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>
            <Link href="/finance/select-business" title="Switch business" style={{ color: "inherit", textDecoration: "none" }}>{bizName}<span aria-hidden="true" style={{ color: "#865C1B", marginLeft: 8, fontSize: "0.6em" }}>⇄</span></Link>
          </h1>
          <span className="hd-tally" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: C.muted }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: tally.status === "connected" ? "#2E9E6E" : "#A9B1AD" }} />{tallyLabel(tally)}
          </span>
        </div>
        <div className="hd-headact">
          <div className="hd-controls">{controls}</div>
          <Link href="/finance/sales/new" className="fw-qbig hd-cta" style={{ background: "#0B2C25", color: "#FFFFFF" }}><span aria-hidden="true" className="fw-qic" style={{ background: "#E9C27A", color: "#0B2C25" }}>＋</span>Create invoice</Link>
          <Link href="/finance/chat-book" className="fw-qbig hd-cta" style={{ background: "linear-gradient(135deg,#F3D9A2,#E9C27A)", color: "#0B2C25" }}><span aria-hidden="true" className="fw-qic" style={{ background: "#0B2C25", color: "#E9C27A" }}>✎</span>Book an entry</Link>
        </div>
      </header>

      {dashErr && <div role="alert" style={{ ...tile, flexDirection: "row", alignItems: "center", color: C.warn, background: C.warnSoft, borderColor: "#FFE2A8" }}>{dashErr}{onRetry && <button onClick={onRetry} style={{ marginLeft: "auto", minHeight: 40, border: `1px solid ${C.warn}`, background: "transparent", color: C.warn, borderRadius: 9, padding: "6px 14px", cursor: "pointer", fontWeight: 700 }}>Try again</button>}</div>}

      {/* 2 · Key numbers, then 3 · what needs you and what's coming — one deep panel */}
      <section aria-labelledby="pulse" className="hd-pulse">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="pulse" style={{ margin: 0, fontFamily: SERIF, fontSize: 21, fontWeight: 700, color: "#FFFFFF" }}>Key numbers</h2>
            <span style={{ fontSize: 13, color: "#B9D0C7" }}>{dash?.period.label ?? "This year"} · figures in brackets are negative</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Link href="/finance/journals" aria-label="Search entries" className="hd-pill-ic"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16.5 16.5 21 21" /></svg></Link>
            <Link href="/finance/reminders" aria-label="Reminders" className="hd-pill-ic" style={{ position: "relative" }}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4" /></svg>{needs.length > 0 && <span style={{ position: "absolute", top: 10, right: 11, width: 8, height: 8, borderRadius: 999, background: "#E9C27A", boxShadow: "0 0 8px #E9C27A" }} />}</Link>
          </div>
        </div>

        <div className="hd-kpis">
          {([
            { k: "Income", v: income, href: "/finance/reports?tab=profit_loss", note: periodLabel((dash?.period as { to?: string } | undefined)?.to ?? "9999-12-31"), warn: "" },
            { k: "Expenses", v: spent, href: "/finance/reports?tab=profit_loss", note: income > 0 ? `${spent > income ? "About " + (spent / income).toFixed(1).replace(/\.0$/, "") + "×" : Math.round((spent / income) * 100) + "% of"} income` : "This year", warn: "" },
            { k: "Net result", v: profit, href: "/finance/reports?tab=profit_loss", note: income === 0 && spent === 0 ? "Nothing posted yet" : profit < 0 ? "Net loss" : "Net profit", warn: "", hero: true },
            { k: "Cash & bank", v: dash?.cash, href: "/finance/banking", note: "Position today", warn: (dash?.cash ?? 0) < 0 ? "Overdrawn — check missing receipts" : "" },
            { k: "Receivables", v: dash?.receivables, href: "/finance/receivables", note: "Customers owe you", warn: (dash?.receivables ?? 0) < 0 ? "Customers in credit — check advances" : "" },
            { k: "Payables", v: dash?.payables, href: "/finance/payables", note: "You owe suppliers", warn: (dash?.payables ?? 0) < 0 ? "Suppliers in debit — check advances" : "" },
          ] as { k: string; v: number | undefined; href: string; note: string; warn: string; hero?: boolean }[]).map(t => (
            <Link key={t.k} href={t.href} className={"lift hd-kpi" + (t.hero ? " hero" : "")} style={{ ["--ac" as string]: KPI_LOOK[t.k]?.c ?? "#E9C27A" } as React.CSSProperties}>
              <span className="top"><span className="lab">{t.k}</span><span className="kic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={KPI_LOOK[t.k]?.d ?? "M4 12h16"} /></svg></span></span>
              <span className="val" style={{ color: t.hero ? ((t.v ?? 0) < 0 ? "#B3261E" : "#0B5E42") : (t.v ?? 0) < 0 ? "#FFB4A8" : "#FFFFFF" }}>{dash ? num(t.v) : "—"}</span>
              <span className="note">{t.warn ? <span style={{ color: t.hero ? "#9A1F18" : "#FFC7BE" }}>⚠ {t.warn}</span> : t.note}</span>
            </Link>
          ))}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
          <div className="hd-glass" style={{ flex: "2 1 460px", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <h3 id="needs" style={{ margin: 0, fontFamily: SERIF, fontSize: 18, fontWeight: 700, color: "#FFFFFF" }}>Needs you today</h3>
              {needs.length > 0 && <span style={{ width: 32, height: 32, borderRadius: 999, border: "1px solid #E9C27A", color: "#E9C27A", fontFamily: SERIF, fontSize: 15, display: "grid", placeItems: "center" }}>{needs.length}</span>}
            </div>
            {!dash ? <span style={{ fontSize: 13, color: "#B9D0C7" }}>Checking your books…</span>
              : needs.length === 0 ? <span style={{ fontSize: 14, color: "#A8F0CF", fontWeight: 700 }}>✓ Nothing needs you right now.</span>
              : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
                {(allNeeds ? needs : needs.slice(0, 2)).map((n, i) => (
                  <div key={i} style={{ display: "flex", gap: 12, padding: "11px 13px", borderRadius: 12, background: "rgba(0,0,0,0.18)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <span aria-hidden="true" style={{ fontFamily: SERIF, color: "#E9C27A", fontSize: 16, minWidth: 18 }}>{["I", "II", "III", "IV", "V", "VI"][i] ?? i + 1}</span>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: "#FFFFFF", lineHeight: 1.4 }}>{n.title}</span>
                      {n.sub && <span style={{ fontSize: 13, color: "#C6D8D0" }}>{n.sub}</span>}
                      <Link href={n.href} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", minHeight: 40, fontSize: 13.5, fontWeight: 800, color: "#E9C27A", textDecoration: "none" }}>{n.action} →</Link>
                    </div>
                  </div>
                ))}
              </div>}
            {needs.length > 2 && <button onClick={() => setAllNeeds(v => !v)} style={{ height: 40, borderRadius: 999, border: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: "#FFFFFF", fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" }}>{allNeeds ? "Show fewer" : `View all ${needs.length} items`}</button>}
          </div>
          <div className="hd-glass" style={{ flex: "1 1 300px", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <h3 id="coming" style={{ margin: 0, fontFamily: SERIF, fontSize: 18, fontWeight: 700, color: "#FFFFFF" }}>Coming up</h3>
              {dues.length > 3 && <button onClick={() => setAllDues(s => !s)} style={{ minHeight: 40, border: "none", background: "none", padding: "0 4px", cursor: "pointer", fontSize: 13, fontWeight: 700, color: "#E9C27A", fontFamily: "inherit" }}>{allDues ? "Fewer" : `All ${dues.length} →`}</button>}
            </div>
            {!dash ? <span style={{ fontSize: 13, color: "#B9D0C7" }}>Checking…</span>
              : dues.length === 0 ? <span style={{ fontSize: 13.5, color: "#A8F0CF", fontWeight: 600 }}>✓ Nothing due in the next few weeks.</span>
              : (allDues ? dues : dues.slice(0, 3)).map(d => {
                const unknown = d.daysLeft < 0 && !d.filed && /GSTR/i.test(d.title) && !(dash as unknown as { portalKnown?: boolean })?.portalKnown;
                const late = d.daysLeft < 0 && !d.filed && !unknown;
                const chip = d.filed ? "Filed ✓" : unknown ? "Status unknown" : late ? "Overdue" : d.daysLeft <= 3 ? dueChip(d.daysLeft) : `${d.daysLeft} days`;
                const dt = new Date(d.due + "T00:00:00");
                return (
                  <Link key={d.key} href={d.href} title={d.note} className="lift" style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 12px", borderRadius: 14, background: "linear-gradient(145deg, #FFFBF1, #F3E3BF)", color: "#0B2C25", textDecoration: "none", opacity: d.filed ? 0.85 : 1 }}>
                    <span style={{ width: 42, height: 42, borderRadius: 11, background: "#0B2C25", color: "#FFFFFF", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flex: "none" }}>
                      <span style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 700, lineHeight: 1 }}>{String(dt.getDate()).padStart(2, "0")}</span>
                      <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.1em", color: "#E9C27A" }}>{dt.toLocaleDateString("en-IN", { month: "short" }).toUpperCase()}</span>
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 700, fontSize: 14 }}>{d.title}</span>
                      <span style={{ display: "block", fontSize: 12, color: "#5B4A2A", overflowWrap: "anywhere" }}>{d.period}{d.amount ? ` · ${money(d.amount)}` : ""}</span>
                      {(() => { const pen = !unknown && d.daysLeft <= 10 ? penaltyFor(d) : null; return pen ? <span title={pen.text} style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: late ? "#B3261E" : "#8A5A00" }}>⏱ {pen.short}</span> : null; })()}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: late ? "#B3261E" : "#0B2C25", color: "#FFFFFF", whiteSpace: "nowrap" }}>{chip}</span>
                  </Link>
                );
              })}
          </div>
        </div>
      </section>
      {dash?.complianceSetup?.country === "IN" && (!dash.complianceSetup.gst || !dash.complianceSetup.tds) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!dash.complianceSetup.gst && <Link href="/finance/settings/business" style={{ ...ghostBtn, borderStyle: "dashed" }}>＋ Add GSTIN for GSTR-1 / 3B reminders</Link>}
          {!dash.complianceSetup.tds && <Link href="/finance/settings/business" style={{ ...ghostBtn, borderStyle: "dashed" }}>＋ Add TAN for TDS reminders</Link>}
        </div>
      )}

      {/* 4 · Record / Ask */}
      <section aria-labelledby="hd-ask" className="hd-hero" style={{ position: "relative", overflow: "hidden", background: C.green, borderRadius: 22, padding: "clamp(18px,2.2vw,26px)", color: "#F4EFE4", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)" }}>
        <span aria-hidden="true" style={{ position: "absolute", right: -10, top: -40, fontFamily: SERIF, fontSize: 220, lineHeight: 1, color: "rgba(255,255,255,0.05)", pointerEvents: "none" }}>{cur().trim() || "₹"}</span>
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="hd-date" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, fontWeight: 800, letterSpacing: "0.22em", textTransform: "uppercase", color: "#D9B56F", whiteSpace: "nowrap" }}>
            <span aria-hidden="true" style={{ width: 28, height: 1.5, background: "#D9B56F" }} />
            <span className="hd-dlong">{today.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
            <span className="hd-dshort">{today.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
            <span className="hd-tag" style={{ letterSpacing: "0.04em", textTransform: "none", fontStyle: "italic", fontWeight: 600, color: "#D5DEDA", marginLeft: 6 }}>· Chat in. Books out.</span>
          </span>
          <h2 id="hd-ask" className="hd-ask" style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: "clamp(22px, 2.4vw, 32px)", lineHeight: 1.15, textWrap: "balance", color: "#FFFDF8" }}>
            {greeting}. What happened in the business <span style={{ fontStyle: "italic", color: "#D9B56F" }}>today</span>?
          </h2>
          <TypeLine className="hd-type" lead={`${brand} can`} style={{ fontFamily: SERIF, fontSize: "clamp(15px, 1.3vw, 17px)", color: "#DCE6E2", minHeight: "1.5em" }}
            phrases={india
              ? ["record a sale from one sentence", "read your bank statement line by line", "draft GSTR-1 and GSTR-3B", "match purchases with GSTR-2B", "chase payments on WhatsApp", "value your closing stock", "check TDS against Form 26AS", "push entries to Tally"]
              : ["record a sale from one sentence", "read your bank statement line by line", "chase payments on WhatsApp", "value your closing stock", "spot duplicate entries", "prepare your P&L and balance sheet"]} />
        </div>
        <div className="hd-entry" style={{ position: "relative", marginTop: 20, background: "#FBF7EE", borderRadius: 20, padding: "14px 18px 16px", color: C.ink, boxShadow: "0 24px 50px -30px rgba(0,0,0,0.6)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div role="tablist" style={{ display: "flex", gap: 2, padding: 3, borderRadius: 999, background: "#EFE6D3" }}>
              {(fromWa ? ["ask"] as const : ["record", "ask"] as const).map(m => (
                <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} style={{ height: 40, padding: "0 18px", borderRadius: 999, border: "none", cursor: "pointer", fontWeight: 800, fontSize: 13.5, background: mode === m ? C.green : "transparent", color: mode === m ? "#FFFFFF" : C.muted }}>
                  {m === "record" ? "Record" : "Ask"}
                </button>
              ))}
            </div>
            <span className="hd-tip" style={{ fontSize: 12.5, color: C.muted }}>{mode === "record" ? `Write it the way you'd say it — ${brand} drafts the voucher.` : "Ask anything about your books."}</span>
          </div>
          <textarea id="hd-chat" aria-label="Describe a transaction or ask a question" rows={2} value={text} onChange={e => { setText(e.target.value); const t = e.currentTarget; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 320) + "px"; }}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(text); } }}
            placeholder={mode === "record" ? (india ? "e.g. Paid office rent ₹25,000 from the bank for October" : `e.g. Paid office rent ${cur()}2,500 from the bank for October`) : "e.g. Who owes me for more than 60 days?"}
            style={{ width: "100%", minHeight: 70, resize: "vertical", boxSizing: "border-box", border: "none", outline: "none", background: "transparent", padding: "10px 2px", fontSize: 17, lineHeight: 1.5, color: C.ink, fontFamily: SERIF }} />
          <div className="hd-acts" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
            {!fromWa && <label title="Attach a bill, invoice, bank or loan statement, GSTR-2B or an Excel template — FreBook AI reads it" className="chip" style={{ height: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.ink}`, background: C.ink, color: "#FFFFFF", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E9C27A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 01-7.1-7.1l8.6-8.6a3.3 3.3 0 014.7 4.7l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9" /></svg>
              <span className="hd-l">Attach file</span><span className="hd-s">Attach</span>
              <input type="file" multiple accept="image/*,.pdf,.xlsx,.xls,.csv,.json,.doc,.docx,.txt" style={{ display: "none" }} onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (!fs.length) return; setPendingFiles(fs); router.push("/finance/chat-book?attach=1"); }} />
            </label>}
            {!fromWa && <Link href="/finance/chat-book?templates=1" title="Many entries at once: download the Excel template, fill it, attach it" className="chip" style={{ height: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.goldLine}`, background: "#FFF6E3", display: "inline-flex", alignItems: "center", gap: 7, color: C.ink, textDecoration: "none", fontSize: 13, fontWeight: 700 }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16v16H4zM4 10h16M10 4v16" /></svg>
              <span className="hd-l">Bulk entries · Excel template</span><span className="hd-s">Excel</span>
            </Link>}
            {!fromWa && <Link href="/finance/chat-book?snap=1" aria-label="Snap a bill" title="Take a photo of a bill" className="chip" style={{ height: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${C.line}`, background: "#FFFFFF", display: "inline-flex", alignItems: "center", gap: 7, color: C.ink, textDecoration: "none", fontSize: 13, fontWeight: 600 }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              <span className="hd-l">Snap a bill</span><span className="hd-s">Snap</span>
            </Link>}
            {(mode === "record" ? (india ? ["Received ₹1.2L from a customer", "Paid salaries for last month", "Bought stationery ₹1,800 in cash"] : [`Received ${cur()}12,000 from a customer`, "Paid salaries for last month", `Bought stationery ${cur()}180 in cash`]) : ["Who owes me for more than 60 days?", "Profit this month vs last month", "GST collected last month"]).map(c => (
              <button key={c} className="chip hd-sugg" onClick={() => mode === "ask" ? go(c) : setText(c)} style={{ height: 40, padding: "0 14px", borderRadius: 999, border: `1px dashed ${C.goldLine}`, background: "transparent", color: C.muted, fontSize: 12.5, cursor: "pointer" }}>{c}</button>
            ))}
            <button className="hd-go" onClick={() => go(text)} disabled={!text.trim()} style={{ marginLeft: "auto", height: 48, flexShrink: 0, padding: "0 8px 0 22px", borderRadius: 999, border: "none", background: C.green, color: "#FFFFFF", fontWeight: 800, fontSize: 15, cursor: text.trim() ? "pointer" : "default", opacity: text.trim() ? 1 : 0.75, display: "inline-flex", alignItems: "center", gap: 12 }}>
              {mode === "record" ? "Draft entry" : "Ask"}
              <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 999, background: "#D9B56F", color: C.green, display: "grid", placeItems: "center", fontSize: 16 }}>→</span>
            </button>
          </div>
        </div>
      </section>

      {/* 5 · Recent entries — date tile, what kind of voucher, the narration, the amount */}
      <section aria-labelledby="recent" className="hd-rec">
        <div className="hd-rec-head">
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ ...eyebrow, color: "#7A5A1E" }}>Latest in your books</span>
            <h2 id="recent" style={{ ...h2, fontSize: 21 }}>Recent entries</h2>
          </div>
          <Link href="/finance/books" className="hd-rec-all">Day book <span aria-hidden="true">→</span></Link>
        </div>
        {!dash ? <div className="hd-rec-empty">Loading…</div>
          : dash.recent.length === 0 ? <div className="hd-rec-empty">No posted entries yet. <Link href="/finance/chat-book" style={{ color: C.green, fontWeight: 700 }}>Record one →</Link></div>
          : <ol className="hd-rec-list">
            {dash.recent.slice(0, 6).map(t => {
              const k = (t.type || "journal").toLowerCase().replace(/[\s-]+/g, "_");
              const kind = ({
                sales: { l: "Sale", c: "#0B7A55", bg: "#E3F6EE", d: "M7 3h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zM9 8h6M9 12h6M9 16h3" },
                sale: { l: "Sale", c: "#0B7A55", bg: "#E3F6EE", d: "M7 3h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zM9 8h6M9 12h6M9 16h3" },
                purchase: { l: "Purchase", c: "#865C1B", bg: "#F6ECD6", d: "M4 7h16l-1.5 11a2 2 0 01-2 1.7H7.5a2 2 0 01-2-1.7zM9 7V5a3 3 0 016 0v2" },
                receipt: { l: "Receipt", c: "#0B7A55", bg: "#E3F6EE", d: "M12 19V5M6 13l6 6 6-6" },
                payment: { l: "Payment", c: "#B3261E", bg: "#FCE9E6", d: "M12 5v14M6 11l6-6 6 6" },
                contra: { l: "Contra", c: "#12352D", bg: "#E4ECE8", d: "M4 8h13l-3-3M20 16H7l3 3" },
                credit_note: { l: "Credit note", c: "#B3261E", bg: "#FCE9E6", d: "M7 3h10v18H7zM10 12h4" },
                debit_note: { l: "Debit note", c: "#865C1B", bg: "#F6ECD6", d: "M7 3h10v18H7zM10 12h4M12 10v4" },
              } as Record<string, { l: string; c: string; bg: string; d: string }>)[k] ?? { l: k === "journal" ? "Journal" : k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " "), c: "#12352D", bg: "#E4ECE8", d: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h4" };
              const dt = new Date(t.date + "T00:00:00");
              const text = (t.narration || t.entry_no || "").trim();
              return (
                <li key={t.id}>
                  <Link href={`/finance/entry/${t.id}`} className="hd-rec-row">
                    <span className="hd-rec-date" aria-label={dt.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}>
                      <b>{String(dt.getDate()).padStart(2, "0")}</b><small>{dt.toLocaleDateString("en-IN", { month: "short" }).toUpperCase()}</small>
                    </span>
                    <span className="hd-rec-ic" style={{ background: kind.bg, color: kind.c }} aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={kind.d} /></svg>
                    </span>
                    <span className="hd-rec-txt">
                      <span className="n" title={text}>{text.charAt(0).toUpperCase() + text.slice(1)}</span>
                      <span className="m"><span style={{ color: kind.c, fontWeight: 700 }}>{kind.l}</span>{t.entry_no && t.entry_no !== text ? <span className="no"> · {t.entry_no}</span> : null}</span>
                    </span>
                    <span className="hd-rec-amt">{num(t.amount)}</span>
                    <svg className="hd-rec-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                  </Link>
                </li>
              );
            })}
          </ol>}
      </section>

      {/* 6 · More — closed by default */}
      <details className="hd-more" open={moreOpen} onToggle={e => { const o = (e.currentTarget as HTMLDetailsElement).open; setMoreOpen(o); try { localStorage.setItem("fw_home_more", o ? "1" : "0"); } catch { /* */ } }}>
        <summary>
          <span style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 700, color: C.ink }}>More</span>
          <span style={{ fontSize: 13, color: C.muted }}>News, GST returns, Smart Inbox, Tax desk, Tally, Insight</span>
          <svg className="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingTop: 16 }}>
          <NewsTicker country={dash?.complianceSetup?.country ?? activeCountry()} dues={dues} />
          {gst && <section aria-label="GST returns status" style={{ ...tile, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <h2 style={{ ...h2, fontSize: 17 }}>GST returns</h2>
            {gst}
          </section>}
          <div className="hd-bottom">
            <section aria-labelledby="quick" style={tile}>
              <h2 id="quick" style={{ ...h2, fontSize: 18 }}>Quick add</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {[{ t: "Sale", href: "/finance/sales/new" }, { t: "Purchase", href: "/finance/purchases/new" }, { t: "Receipt", href: "/finance/chat-book?prefill=Received%20" }, { t: "Payment", href: "/finance/payment" }].map((q, i) => (
                  <Link key={q.t} href={q.href} className="lift" style={{ display: "grid", placeItems: "center", height: 44, borderRadius: 10, textDecoration: "none", fontWeight: 800, fontSize: 13.5, background: i === 0 ? C.green : C.goldSoft, color: i === 0 ? "#FFFFFF" : C.ink }}>+ {q.t}</Link>
                ))}
              </div>
            </section>
            <Link href="/finance/inbox" className="lift" style={{ ...tile, border: `1.5px dashed ${C.goldLine}`, background: "transparent", textDecoration: "none", color: C.ink }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.ink} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V4M7 9l5-5 5 5M4 15v5h16v-5" /></svg>
              <h2 style={{ ...h2, fontSize: 18 }}>Smart Inbox</h2>
              <span style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5 }}>Drop bank statements, bills and invoices — {brand} reads them and drafts the entries for you to confirm.</span>
              <span style={{ marginTop: "auto", fontSize: 13.5, fontWeight: 700, color: "#7A5A1E" }}>Open Smart Inbox →</span>
            </Link>
            {(() => {
              const td = dash?.taxDesk ?? { links: [], statuses: [], notices: [] };
              const gstLinked = td.links.some(l => l.portal === "gst" && l.status === "linked"), itLinked = td.links.some(l => l.portal === "it" && l.status === "linked");
              const unfiled = td.statuses.filter(s => s.portal === "gst" && s.status === "not_filed").length;
              return (
                <section aria-labelledby="taxdesk" style={tile}>
                  <h2 id="taxdesk" style={{ ...h2, fontSize: 18 }}>Tax desk</h2>
                  <span style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5 }}>
                    {!gstLinked && !itLinked ? "Connect the GST and Income-tax portals to see filing status and notices here." : `${gstLinked ? (unfiled ? `${unfiled} GST return${unfiled > 1 ? "s" : ""} not filed.` : "GST returns up to date.") : "GST portal not connected."} ${itLinked ? "Income-tax portal connected." : ""}`}
                    {" "}{td.notices.length ? `${td.notices.length} notice${td.notices.length > 1 ? "s are" : " is"} saved on your Shelf.` : "No open notices."}
                  </span>
                  {td.notices.slice(0, 2).map(n => (
                    <Link key={n.id} href="/finance/shelf?rack=notices" style={{ fontSize: 13, fontWeight: 700, color: C.ink, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>• {n.title}{n.reply_due ? ` — reply by ${new Date(n.reply_due + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</Link>
                  ))}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: "auto" }}>
                    <Link href="/finance/portals" style={ghostBtn}>Portal Connect →</Link>
                    <Link href="/finance/shelf?rack=notices" style={ghostBtn}>Notices</Link>
                  </div>
                </section>
              );
            })()}
          </div>
          {tallyPanel}
          <section aria-labelledby="insight" style={{ ...tile, background: C.goldSoft, border: "none" }}>
            <span style={{ ...eyebrow, color: "#7A5A1E" }}>Insight</span>
            <h2 id="insight" style={{ ...h2, fontSize: 19, lineHeight: 1.3 }}>{dash?.insight ? dash.insight.text : dash ? "Nothing unusual in the recent spending" : "Reading your books…"}</h2>
            {dash?.insight ? (() => {
              const spark = dash.insight.spark, max = Math.max(1, ...spark);
              return (
                <>
                  <svg viewBox="0 0 280 60" preserveAspectRatio="none" style={{ width: "100%", height: 60 }} aria-hidden="true">
                    <polyline fill="none" stroke={C.gold} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" points={spark.map((v, i) => `${(i / Math.max(1, spark.length - 1)) * 270 + 5},${55 - (v / max) * 48}`).join(" ")} />
                    {spark.length > 0 && <circle cx={275} cy={55 - (spark[spark.length - 1] / max) * 48} r="4" fill={C.gold} />}
                  </svg>
                  <div style={{ display: "flex", gap: 14, fontSize: 13.5, fontWeight: 700 }}>
                    <Link href={`/finance/chat-book?q=${encodeURIComponent(`Why is ${dash.insight.account} higher this month?`)}`} style={{ color: C.green, minHeight: 40, display: "inline-flex", alignItems: "center" }}>See why →</Link>
                    <Link href={dash.insight.href} style={{ color: "#7A5A1E", minHeight: 40, display: "inline-flex", alignItems: "center" }}>Open ledger</Link>
                  </div>
                </>
              );
            })() : <span style={{ fontSize: 13, color: C.muted }}>Each expense is compared with its 6-month average; anything 30% higher shows here.</span>}
          </section>
        </div>
      </details>
    </div>
  );
}
