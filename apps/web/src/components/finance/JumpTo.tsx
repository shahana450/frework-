"use client";
// "Jump to": open any FreBook page from any page — Ctrl+K (⌘K on Mac) or the button, type a few letters, Enter.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FINANCE_NAV } from "@/lib/financeNav";
import { navIconPath } from "@/lib/navIcons";

type Dest = { href: string; label: string; group: string; words?: string };
const EXTRA: Dest[] = [
  { href: "/finance/utilities#gstin", label: "GSTIN check & filing status", group: "Utilities", words: "gstin search verify supplier return filed gstr" },
  { href: "/finance/utilities#tax", label: "Income tax calculator", group: "Utilities", words: "old new regime slab" },
  { href: "/finance/utilities#advance", label: "Advance tax", group: "Utilities", words: "234c instalment" },
  { href: "/finance/utilities#due", label: "Due dates", group: "Utilities", words: "calendar gstr tds deadline" },
  { href: "/finance/utilities#latefee", label: "GST late fee & interest", group: "Utilities", words: "penalty delay 3b" },
  { href: "/finance/utilities#gst", label: "GST calculator", group: "Utilities", words: "add remove cgst sgst igst" },
  { href: "/finance/utilities#tds", label: "TDS rates", group: "Utilities", words: "194 393 section" },
  { href: "/finance/utilities#hra", label: "HRA exemption", group: "Utilities" },
  { href: "/finance/utilities#emi", label: "Loan EMI", group: "Utilities" },
  { href: "/finance/utilities#words", label: "Amount in words", group: "Utilities", words: "cheque" },
  { href: "/finance/gst", label: "GSTR-1", group: "GST", words: "outward return json" },
];

export default function JumpTo({ india = true }: { india?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const all = useMemo<Dest[]>(() => {
    const nav = FINANCE_NAV.flatMap(g => g.items.filter(i => india || !i.india).map(i => ({ href: i.href, label: i.label, group: g.label })));
    const seen = new Set<string>();
    return [...nav, ...EXTRA.filter(e => india || e.group !== "GST")].filter(d => { const k = d.href + d.label; if (seen.has(k)) return false; seen.add(k); return true; });
  }, [india]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return all;
    const score = (d: Dest) => { const l = d.label.toLowerCase(), all2 = `${l} ${d.group.toLowerCase()} ${d.words ?? ""}`; return l.startsWith(t) ? 0 : l.split(/\W+/).some(w => w.startsWith(t)) ? 1 : all2.includes(t) ? 2 : t.split(/\s+/).every(w => all2.includes(w)) ? 3 : 9; };
    return all.map(d => [d, score(d)] as const).filter(x => x[1] < 9).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  }, [q, all]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(o => !o); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (open) { setQ(""); setAt(0); setTimeout(() => input.current?.focus(), 20); } }, [open]);
  useEffect(() => { setAt(0); }, [q]);

  const go = (d?: Dest) => {
    if (!d) return;
    setOpen(false);
    const [path, hash] = d.href.split("#");
    if (hash && window.location.pathname === path) { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }
    else router.push(d.href);
  };

  return (<>
    <button type="button" className="fw-jump" onClick={() => setOpen(true)} aria-label="Jump to a page (Ctrl+K)" title="Jump to any page (Ctrl+K)">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <span>Jump to</span><kbd>Ctrl K</kbd>
    </button>
    {open && (
      <div className="fw-jx" role="dialog" aria-modal="true" aria-label="Jump to a page" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
        <div className="fw-jx-box">
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Type a page: GST, ledger, TDS, payables…" aria-label="Page to open"
            onKeyDown={e => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") { e.preventDefault(); setAt(a => Math.min(hits.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setAt(a => Math.max(0, a - 1)); }
              else if (e.key === "Enter") go(hits[at]);
            }} />
          <ul role="listbox">
            {hits.slice(0, 40).map((d, i) => (
              <li key={d.href + d.label} role="option" aria-selected={i === at}>
                <button type="button" className={i === at ? "on" : ""} onMouseEnter={() => setAt(i)} onClick={() => go(d)} ref={el => { if (i === at && el) el.scrollIntoView({ block: "nearest" }); }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(d.href.split(/[?#]/)[0])} /></svg>
                  <b>{d.label}</b><small>{d.group}</small>
                </button>
              </li>
            ))}
            {!hits.length && <li className="none">No page matches “{q}”.</li>}
          </ul>
          <p className="fw-jx-foot">↑ ↓ to move · Enter to open · Esc to close</p>
        </div>
      </div>
    )}
    <style>{`
      .fw-jump{flex:none;display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 8px 0 12px;border-radius:999px;border:1px solid #12352D;background:#12352D;color:#F6F1E7;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
      .fw-jump kbd{font:600 11px/1 ui-monospace,monospace;background:rgba(255,255,255,.14);border-radius:6px;padding:4px 6px;color:#E9C987}
      .fw-jump:hover{background:#0F2B25}.fw-jump:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
      .fw-jx{position:fixed;inset:0;z-index:300;background:rgba(10,30,25,.45);display:flex;justify-content:center;align-items:flex-start;padding:12vh 16px 16px}
      .fw-jx-box{width:min(620px,100%);background:#FFFDF8;border:1px solid #E6DFD0;border-radius:18px;box-shadow:0 30px 80px -30px rgba(0,0,0,.6);overflow:hidden;display:flex;flex-direction:column;max-height:70vh}
      .fw-jx-box input{border:none;border-bottom:1px solid #E6DFD0;padding:18px 20px;font:inherit;font-size:17px;outline:none;background:transparent;color:#10241F}
      .fw-jx-box ul{list-style:none;margin:0;padding:6px;overflow-y:auto}
      .fw-jx-box li button{width:100%;display:flex;align-items:center;gap:10px;padding:10px 12px;border:none;border-radius:10px;background:none;font:inherit;font-size:14.5px;color:#10241F;cursor:pointer;text-align:left}
      .fw-jx-box li button svg{color:#865C1B;flex:none}.fw-jx-box li button b{font-weight:600;flex:1}
      .fw-jx-box li button small{font-size:12px;color:#6B5A2E}
      .fw-jx-box li button.on{background:#12352D;color:#fff}.fw-jx-box li button.on small,.fw-jx-box li button.on svg{color:#E9C987}
      .fw-jx-box li.none{padding:14px;color:#5E6B66;font-size:14px}
      .fw-jx-foot{margin:0;padding:8px 16px;border-top:1px solid #E6DFD0;font-size:12px;color:#5E6B66}
      @media (max-width:760px){.fw-jump kbd{display:none}}
    `}</style>
  </>);
}
