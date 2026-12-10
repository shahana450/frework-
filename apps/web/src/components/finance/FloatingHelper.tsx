"use client";
// One floating helper, bottom-right on every finance page. It replaces three things that used to float separately:
// the Guide button, the FreBook mascot and the "Got a bill? Drop it on me" bubble. Tap it for a small menu:
// Guide (setup x/y), Ask FreBook AI, Drop a bill, Hide helper. A bill can also be dragged straight onto it.
// "Hide helper" is remembered on this device; Help & FAQ has the switch to bring it back.
// It stays out of the way of forms: hidden on new invoice / bill / journal pages and edit pages, where it would sit
// over the totals, the preview or the Save buttons.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { openGuide } from "@/components/finance/FreBookGuide";
import { setPendingFiles } from "@/lib/pendingFile";

export const HELPER_HIDDEN_KEY = "fw_helper_hidden";
export const HELPER_EVENT = "fw-helper-visibility";
const POS_KEY = "fw_helper_pos";

/** Show or hide the helper on this device (used by Help & FAQ). */
export function setHelperHidden(hidden: boolean) {
  try { localStorage.setItem(HELPER_HIDDEN_KEY, hidden ? "1" : "0"); } catch { /* private mode: only this visit */ }
  window.dispatchEvent(new CustomEvent(HELPER_EVENT, { detail: { hidden } }));
}
export function readHelperHidden(): boolean {
  try { return localStorage.getItem(HELPER_HIDDEN_KEY) === "1"; } catch { return false; }
}

// Pages where a floating button would cover totals, the invoice preview or Save
const FORM_PAGE = /^\/finance\/(sales\/new|purchases\/new|journals\/new|opening-balances)(\/|$)|\/(new|edit)(\/|$)/;

export default function FloatingHelper() {
  const path = usePathname() ?? "";
  const router = useRouter();
  const [hidden, setHidden] = useState(true);
  const [inFrame, setInFrame] = useState(false);
  const [open, setOpen] = useState(false);
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // Drag anywhere (mouse or finger) — the spot is remembered; a plain tap opens the menu
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);   // distance from the right and bottom edges
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const clamp = (q: { x: number; y: number }) => ({ x: Math.min(Math.max(q.x, 6), window.innerWidth - 72), y: Math.min(Math.max(q.y, 6), window.innerHeight - 72) });
  useEffect(() => {
    try { const q = JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) setPos(clamp(q)); } catch { /* */ }
    const onResize = () => setPos(q => q ? clamp(q) : q);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  function down(e: React.PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    drag.current = { sx: e.clientX, sy: e.clientY, ox: window.innerWidth - r.right, oy: window.innerHeight - r.bottom, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    if (!d.moved) { d.moved = true; setOpen(false); }
    setPos(clamp({ x: d.ox - dx, y: d.oy - dy }));
  }
  function up() {
    const d = drag.current; drag.current = null;
    if (!d) return;
    if (d.moved) { setPos(q => { if (q) try { localStorage.setItem(POS_KEY, JSON.stringify(q)); } catch { /* */ } return q; }); return; }
    setOpen(o => !o);
  }

  useEffect(() => {
    try { setInFrame(window.self !== window.top); } catch { setInFrame(true); }
    setHidden(readHelperHidden());
    const onVis = (e: Event) => setHidden(!!(e as CustomEvent<{ hidden: boolean }>).detail?.hidden);
    const onProg = (e: Event) => setProg((e as CustomEvent<{ done: number; total: number }>).detail ?? null);
    window.addEventListener(HELPER_EVENT, onVis);
    window.addEventListener("fb-guide-progress", onProg);
    const w = window as unknown as { __fbGuideProg?: { done: number; total: number } };
    if (w.__fbGuideProg) setProg(w.__fbGuideProg);
    return () => { window.removeEventListener(HELPER_EVENT, onVis); window.removeEventListener("fb-guide-progress", onProg); };
  }, []);
  useEffect(() => { setOpen(false); }, [path]);
  // Close the menu on Escape or a click elsewhere
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const c = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", k); window.addEventListener("mousedown", c);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("mousedown", c); };
  }, [open]);

  const sendFiles = (fs: File[]) => { if (!fs.length) return; setPendingFiles(fs); router.push("/finance/chat-book?attach=1"); };

  if (hidden || inFrame || FORM_PAGE.test(path) || path.startsWith("/finance/chat-book") || path.startsWith("/finance/select-business")) return null;

  return (
    <div ref={boxRef} className={"fwh" + (pos ? " moved" : "") + (pos && typeof window !== "undefined" && pos.y > window.innerHeight - 340 ? " down" : "") + (pos && typeof window !== "undefined" && pos.x > window.innerWidth - 300 ? " left" : "")} style={pos ? { right: pos.x, bottom: pos.y } : undefined} onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); sendFiles(Array.from(e.dataTransfer.files ?? [])); }}>
      <style>{`
        .fwh{position:fixed;right:22px;bottom:22px;z-index:150;width:60px;height:60px}
        .fwh-btn{position:relative;width:60px;height:60px;border-radius:50%;border:0;padding:0;cursor:grab;touch-action:none;background:#0B1F1A;box-shadow:0 14px 30px -14px rgba(6,26,22,.7);animation:fwhBob 3.2s ease-in-out infinite}
        .fwh-btn:active{cursor:grabbing}
        .fwh-btn::after{content:"";position:absolute;right:1px;bottom:3px;width:12px;height:12px;border-radius:50%;background:#1D9E75;border:2px solid #FFFFFF}
        @keyframes fwhBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
        @keyframes fwhGlow{0%,100%{opacity:.4;transform:scale(1)}50%{opacity:1;transform:scale(1.08)}}
        @keyframes fwhTilt{0%,80%,100%{transform:rotate(0)}85%{transform:rotate(-7deg)}90%{transform:rotate(6deg)}95%{transform:rotate(-3deg)}}
        .fwh-btn img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;pointer-events:none;user-select:none;-webkit-user-drag:none;animation:fwhTilt 6s ease-in-out infinite}
        .fwh-btn::before{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid #5DCAA5;animation:fwhGlow 2.4s ease-in-out infinite}
        .fwh-btn.over::before{border-color:#5DCAA5;inset:-6px;opacity:1}
        .fwh-btn:focus-visible{outline:3px solid #E9C27A;outline-offset:4px}
        .fwh-badge{position:absolute;right:-6px;top:-6px;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:#E9C27A;color:#10241F;font-size:12px;font-weight:800;display:grid;place-items:center;border:2px solid #FFFDF8}
        .fwh-menu{position:absolute;right:0;bottom:calc(100% + 12px);max-height:calc(100vh - 100px);overflow-y:auto;box-sizing:border-box;width:min(260px,calc(100vw - 24px));padding:8px;border-radius:18px;background:#FFFDF8;border:1px solid #E6DFD0;box-shadow:0 24px 50px -18px rgba(6,26,22,.55);display:flex;flex-direction:column;gap:2px}
        .fwh-menu button{display:flex;align-items:center;gap:12px;min-height:44px;padding:8px 12px;border:0;border-radius:12px;background:transparent;color:#10241F;font:inherit;font-size:14.5px;font-weight:700;text-align:left;cursor:pointer}
        .fwh-menu button:hover,.fwh-menu button:focus-visible{background:#F4EEE2;outline:none}
        .fwh-menu .ic{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:#12352D;color:#E9C27A;flex:none}
        .fwh-menu small{display:block;font-size:12px;font-weight:500;color:#5E6B66}
        .fwh-menu hr{border:0;border-top:1px solid #EFE7D6;margin:4px 6px}
        .fwh-menu .quiet{font-weight:600;color:#5E6B66}
        @media (max-width:760px){.fwh:not(.moved){right:14px;bottom:calc(92px + env(safe-area-inset-bottom))}.fwh-btn{width:52px;height:52px}}
        .fwh.down .fwh-menu{bottom:auto;top:calc(100% + 12px)}.fwh.left .fwh-menu{right:auto;left:0}
        @media (prefers-reduced-motion:reduce){.fwh-btn,.fwh-btn img,.fwh-btn::before{animation:none}}
        @media print{.fwh{display:none}}
      `}</style>
      {open && (
        <div className="fwh-menu" role="menu" aria-label="FreBook helper">
          <button role="menuitem" onClick={() => { setOpen(false); openGuide(); }}>
            <span className="ic" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h11a3 3 0 013 3v11H7a3 3 0 01-3-3zM8 9h6M8 13h4" /></svg></span>
            <span>Guide{prog ? ` (${prog.done}/${prog.total})` : ""}<small>Set-up steps and how-tos</small></span>
          </button>
          <button role="menuitem" onClick={() => { setOpen(false); router.push("/finance/chat-book"); }}>
            <span className="ic" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg></span>
            <span>Ask FreBook AI<small>Record or ask in your own words</small></span>
          </button>
          <button role="menuitem" onClick={() => fileRef.current?.click()}>
            <span className="ic" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4M7 9l5-5 5 5M4 15v5h16v-5" /></svg></span>
            <span>Drop a bill<small>Photo, PDF or Excel — or drag it onto me</small></span>
          </button>
          <hr />
          <button role="menuitem" className="quiet" onClick={() => { setOpen(false); setHelperHidden(true); }}>Hide helper<small style={{ marginLeft: "auto" }}>Bring back in Help</small></button>
        </div>
      )}
      <input ref={fileRef} type="file" multiple hidden accept="image/*,.pdf,.xlsx,.xls,.csv,.json,.doc,.docx,.txt"
        onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; setOpen(false); sendFiles(fs); }} />
      <button className={"fwh-btn" + (over ? " over" : "")} aria-haspopup="menu" aria-expanded={open}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(o => !o); } }}
        aria-label={`FreBook helper${prog ? ` — setup ${prog.done} of ${prog.total} done` : ""}`} title="FreBook helper — tap for Guide, FreBook AI, Drop a bill · drag to move">
        <img src="/frebook-face.jpg" alt="" width={60} height={60} draggable={false} />
        {prog && prog.done < prog.total && <span className="fwh-badge" aria-hidden="true">{prog.done}/{prog.total}</span>}
      </button>
    </div>
  );
}
