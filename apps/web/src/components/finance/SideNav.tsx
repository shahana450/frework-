"use client";
// The open (wide) finance menu: brand + quick create, the business card, four big tiles for the main places,
// each menu group in its own glass card, and Accountant view at the bottom. The narrow rail stays in layout.tsx.
import { useActiveBusinessStore } from "@/lib/activeBusiness";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FINANCE_NAV, isActive, type NavItem } from "@/lib/financeNav";
import { navIconPath } from "@/lib/navIcons";
import { FreBookGlyph, FreBookWordmark } from "@/components/FreBookLogo";
import BizSwitcher from "@/components/finance/BizSwitcher";
import { supabase } from "@/lib/supabase";

const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
const TILES = ["/finance", "/finance/chat-book", "/finance/inbox", "/finance/portfolio"];
const HIDE_IN_GROUPS = ["/finance/sales/new", "/finance/purchases/new"];   // in the + menu instead
const RENAME: Record<string, string> = { "Credit Note": "Credit Notes", "Debit Note": "Debit Notes", "New Bill": "Bills" };

// Zoho Books connection for the business on screen (from Integrations); Tally's status comes live from the layout
function useZohoStatus(): "connected" | "error" | "off" | null {
  const { businessId } = useActiveBusinessStore();
  const [st, setSt] = useState<"connected" | "error" | "off" | null>(null);
  useEffect(() => {
    if (!businessId) return;
    let live = true;
    fetch(`/api/finance/connectors?business_id=${encodeURIComponent(businessId)}`).then(r => r.ok ? r.json() : null).then((d: { connections?: { provider: string; status: string; last_error: string | null }[] } | null) => {
      if (!live) return;
      const z = d?.connections?.find(c => c.provider === "zoho_books");
      setSt(!z ? "off" : z.last_error || /error|expired|failed/i.test(z.status) ? "error" : /disconnect|off|pending/i.test(z.status) ? "off" : "connected");
    }).catch(() => live && setSt(null));
    return () => { live = false; };
  }, [businessId]);
  return st;
}

// AI credits left for the business on screen (same source as the dashboard card)
function useCreditsLeft(): { left: number; allowance: number } | null {
  const { businessId } = useActiveBusinessStore();
  const [v, setV] = useState<{ left: number; allowance: number } | null>(null);
  useEffect(() => {
    if (!businessId) return;
    let live = true;
    fetch(`/api/finance/credits?business_id=${encodeURIComponent(businessId)}`).then(r => r.ok ? r.json() : null)
      .then((d: { balance?: { left: number; allowance: number } | null } | null) => { if (live && d?.balance) setV({ left: d.balance.left, allowance: d.balance.allowance }); }).catch(() => null);
    return () => { live = false; };
  }, [businessId]);
  return v;
}

export default function SideNav({ pathname, search, accountant, onToggleMode, india, hide, bizName, tally, reviewCount, onCollapse, onPrefetch, logo, pinned = true }: {
  pathname: string | null; search: string; accountant: boolean; onToggleMode: () => void; india: boolean;
  hide: (i: NavItem) => boolean;   // view-only and similar filters from the layout
  bizName: string; tally: { connected: boolean; word: string; company: string | null; error: boolean };
  reviewCount: number; onCollapse: () => void; onPrefetch: (href: string) => void; logo?: { src: string; name: string; tagline: string } | null; pinned?: boolean;
}) {
  const zoho = useZohoStatus();
  const credits = useCreditsLeft();
  const [plus, setPlus] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const plusRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!plus) return;
    const off = (e: MouseEvent) => { if (!plusRef.current?.contains(e.target as Node)) setPlus(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPlus(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [plus]);

  const visible = (i: NavItem) => (accountant || !i.accountant) && (india || !i.india) && !hide(i);
  const top = FINANCE_NAV[0].items.filter(visible);
  const tiles = TILES.map(h => top.find(i => i.href === h)).filter(Boolean) as NavItem[];
  const wide = top.filter(i => !TILES.includes(i.href));
  const initials = bizName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "··";
  const icon = (href: string, size = 19) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(href)} /></svg>;
  const link = (i: NavItem, cls: string, children: React.ReactNode) => {
    const on = isActive(i, pathname ?? "", search);
    return <Link key={i.href} href={i.href} prefetch={false} className={`${cls}${on ? " on" : ""}`} aria-current={on ? "page" : undefined} title={i.label}
      onPointerDown={() => onPrefetch(i.href)} onMouseEnter={() => onPrefetch(i.href)}>{children}</Link>;
  };

  return (
    <div className="sn">
      <style>{CSS}</style>
      <div className="sn-top">
        <Link href="/finance" className="sn-brand" aria-label="FreBook home">
          {logo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logo.src} alt="" className="sn-logo-img" />
            : <FreBookGlyph size={54} tone="gold" />}
          <span style={{ minWidth: 0 }}><b>{logo ? logo.name : <FreBookWordmark size={25} dark />}</b><i>{logo?.tagline ?? "Chat in. Books out."}</i></span>
        </Link>
        <div ref={plusRef} style={{ position: "relative" }}>
          <button className="sn-plus" aria-label="Create new" aria-expanded={plus} onClick={() => setPlus(p => !p)}>+</button>
          {plus && (
            <div className="sn-menu" role="menu">
              {[["/finance/chat-book", "Record with FreBook AI"], ["/finance/sales/new", "New invoice"], ["/finance/purchases/new", "New bill"], ["/finance/expenses", "Expense"], ["/finance/payment", "Payment / receipt"], ["/finance/journals/new", "Journal entry"], ["/finance/banking/import", "Import bank statement"]].map(([h, l]) => (
                <Link key={h} href={h} role="menuitem" onClick={() => setPlus(false)}>{icon(h, 17)}{l}</Link>
              ))}
            </div>
          )}
        </div>
        <button className="sn-col" onClick={onCollapse} aria-label={pinned ? "Auto-hide menu" : "Keep menu open"} title={pinned ? "Auto-hide: show icons, open on hover" : "Keep the menu open"}>{pinned ? "←" : "📌"}</button>
      </div>

      {/* Click: the list of your businesses drops down right here — search, switch, or add one */}
      <BizSwitcher bizName={bizName} trigger={(open, toggle) => (
        <button type="button" className={"sn-biz" + (open ? " open" : "")} onClick={toggle} aria-haspopup="listbox" aria-expanded={open} title={`${bizName} — switch business`}>
          <span className="sn-ini">{initials}</span>
          <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
            <b>{bizName || "Choose a business"}</b>
            <span className="sn-tally"><span aria-hidden="true" style={{ background: tally.connected ? "#5BD39B" : tally.error ? "#F3A58F" : "#E5B85C" }} />Tally {tally.word.toLowerCase()}</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="M6 9l6 6 6-6" /></svg>
        </button>
      )} />

      {(() => {
        // One quiet line: green when nothing needs attention, amber when something does; click for the details
        const low = !!credits && credits.left <= credits.allowance * 0.15;
        const issues = [tally.error ? "Tally" : "", zoho === "error" ? "Zoho Books" : "", low ? "AI credits low" : ""].filter(Boolean);
        const pct = credits && credits.allowance ? Math.max(0, Math.min(100, (credits.left / credits.allowance) * 100)) : 0;
        return (
          <div className="sn-conn" aria-label="Connections and AI credits">
            <button type="button" className="sn-stat" aria-expanded={statusOpen} onClick={() => setStatusOpen(o => !o)}>
              <span className="dot" style={{ background: issues.length ? "#E5B85C" : "#5BD39B" }} />
              <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>{issues.length ? `Needs attention · ${issues.join(", ")}` : "All good"}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ transform: statusOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {statusOpen && <>
              <Link href="/finance/tally" className="sn-crow" title={tally.company ? `Tally company: ${tally.company}` : "Connect Tally"}>
                <span className="dot" style={{ background: tally.connected ? "#5BD39B" : tally.error ? "#F3A58F" : "#E5B85C" }} />
                <b>Tally</b><span className="st">{tally.connected ? (tally.company ? tally.company : "connected") : tally.word.toLowerCase()}</span>
              </Link>
              <Link href="/finance/integrations" className="sn-crow" title="Zoho Books">
                <span className="dot" style={{ background: zoho === "connected" ? "#5BD39B" : zoho === "error" ? "#F3A58F" : "#A3B5AE" }} />
                <b>Zoho Books</b><span className="st">{zoho === "connected" ? "connected" : zoho === "error" ? "needs attention" : zoho === "off" ? "not connected" : "…"}</span>
              </Link>
            </>}
            <Link href="/finance/pricing" className="sn-meter" title="AI credits — plans and top-ups">
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>AI credits</b><span>{credits ? `${credits.left.toLocaleString("en-IN")} left` : "…"}</span></span>
              <span className="bar" aria-hidden="true"><i style={{ width: `${pct}%`, background: low ? "#F3A58F" : "linear-gradient(90deg,#5BD39B,#E9C27A)" }} /></span>
            </Link>
          </div>
        );
      })()}

      <nav aria-label="Finance" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="sn-tiles">
          {tiles.map(i => link(i, "sn-tile", <><span className="sn-tic">{icon(i.href, 20)}</span><span>{i.label}</span></>))}
        </div>
        {wide.length > 0 && (
          <div className="sn-group">
            <div className="sn-gl">{FINANCE_NAV[0].label}</div>
            {wide.map(i => {
              const badge = i.badge === "review" && reviewCount > 0 ? reviewCount : 0;
              return link(i, "sn-row", <><span className="sn-ric">{icon(i.href)}</span><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.label}</span>{badge > 0 && <span className="sn-badge">{badge}</span>}</>);
            })}
          </div>
        )}

        {FINANCE_NAV.slice(1).map(g => {
          const items = g.items.filter(i => visible(i) && !HIDE_IN_GROUPS.includes(i.href));
          if (!items.length) return null;
          return (
            <div key={g.label} className="sn-group">
              <div className="sn-gl">{g.label}</div>
              {items.map(i => {
                const badge = i.badge === "review" && reviewCount > 0 ? reviewCount : 0;
                return link(i, "sn-row", <><span className="sn-ric">{icon(i.href)}</span><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{RENAME[i.label] ?? i.label}</span>{badge > 0 && <span className="sn-badge">{badge}</span>}</>);
              })}
            </div>
          );
        })}
      </nav>

      <div className="sn-bottom">
        <button className="sn-mode" onClick={onToggleMode} role="switch" aria-checked={accountant} title="Accountant view shows journal, ledger, trial balance and other advanced pages">
          <span>{accountant ? "Accountant view" : "Simple view"}</span>
          <span className={"sn-sw" + (accountant ? " on" : "")}><span /></span>
        </button>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
          <Link href="/dashboard" className="sn-main">← Main dashboard</Link>
          <button type="button" className="sn-main" style={{ border: "none", background: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: 0 }}
            onClick={async () => { if (!window.confirm("Sign out of FreBook on this device?")) return; await supabase.auth.signOut(); window.location.href = "/login"; }}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.sn{display:flex;flex-direction:column;gap:12px;padding:16px 10px 14px;min-height:100%;box-sizing:border-box;color:#FFFFFF;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
.sn-top{display:flex;align-items:center;gap:10px}
.sn-brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:#FFFFFF;flex:1;min-width:0}
.sn-brand b{display:block;font-family:${SERIF};font-size:20px;line-height:1.05;font-weight:700}
.sn-brand i{display:block;font-family:${SERIF};font-size:12.5px;color:#C9D3CE;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sn-logo{width:40px;height:40px;flex-shrink:0;border-radius:12px;display:grid;place-items:center;background:linear-gradient(150deg,#F0D392,#D2A85A);color:#12352D;box-shadow:0 10px 22px -12px rgba(0,0,0,.6)}
.sn-logo-img{width:40px;height:40px;object-fit:cover;border-radius:12px;background:#FFFFFF;flex-shrink:0}
.sn-plus{width:38px;height:38px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#E9C27A;font-size:22px;line-height:1;cursor:pointer;display:grid;place-items:center}
.sn-plus:hover{background:rgba(255,255,255,.14)}
.sn-col{width:28px;height:28px;border:none;background:none;color:#A3B5AE;cursor:pointer;font-size:15px;padding:0}
.sn-col:hover{color:#E9C27A}
.sn-menu{position:absolute;top:52px;right:0;z-index:80;width:250px;padding:8px;border-radius:16px;background:#FFFDF8;box-shadow:0 24px 50px -18px rgba(0,0,0,.6);display:flex;flex-direction:column}
.sn-menu a{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;color:#10241F;text-decoration:none;font-size:14.5px}
.sn-menu a:hover,.sn-menu a:focus-visible{background:#F4EEE2;outline:none}
.sn-menu a svg{color:#865C1B}
.sn-biz{width:100%;font:inherit;cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:16px;text-decoration:none;color:#FFFFFF;background:linear-gradient(160deg,rgba(255,255,255,.12),rgba(255,255,255,.04));border:1px solid rgba(255,255,255,.14);box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}
.sn-biz:hover,.sn-biz.open{border-color:rgba(233,194,122,.5)}
.sn-biz b{display:block;font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sn-biz>svg{color:#C9D3CE;flex-shrink:0}
.sn-ini{width:36px;height:36px;flex-shrink:0;border-radius:11px;display:grid;place-items:center;background:rgba(255,255,255,.1);font-weight:800;font-size:15px}
.sn-tally{display:flex;align-items:center;gap:6px;font-size:12.5px;color:#F3B8A6;margin-top:2px}
.sn-tally span{width:8px;height:8px;border-radius:50%}
        .sn-conn{display:flex;flex-direction:column;gap:2px;margin:-4px 0 2px;padding:6px;border-radius:14px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08)}
        .sn-crow{display:flex;align-items:center;gap:8px;min-height:40px;box-sizing:border-box;padding:6px 8px;border-radius:10px;color:#E8EFEB;text-decoration:none;font-size:13px;min-width:0}
        .sn-crow:hover{background:rgba(255,255,255,0.07)}
        .sn-crow .dot{width:8px;height:8px;border-radius:50%;flex:none}
        .sn-crow b{font-weight:800;flex:none}
        .sn-crow .st{margin-left:auto;color:#B9C8C2;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:60%}
        .sn-stat{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:6px 8px;border:none;border-radius:10px;background:transparent;color:#E8EFEB;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
        .sn-stat:hover{background:rgba(255,255,255,0.07)}
        .sn-stat .dot{width:9px;height:9px;border-radius:50%;flex:none;box-shadow:0 0 8px currentColor}
        .sn-meter{display:flex;flex-direction:column;gap:5px;padding:6px 8px 8px;border-radius:10px;color:#DCE6E2;text-decoration:none;font-size:13px}
        .sn-meter b{font-weight:800}
        .sn-meter:hover{background:rgba(255,255,255,0.07)}
        .sn-meter .bar{display:block;height:5px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden}
        .sn-meter .bar i{display:block;height:100%;border-radius:99px}
.sn-tiles{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.sn-tile{display:flex;flex-direction:row;align-items:center;gap:7px;padding:7px 8px 7px 7px;min-height:48px;min-width:0;box-sizing:border-box;border-radius:14px;text-decoration:none;color:#FFFFFF;font-size:12.5px;line-height:1.2;font-weight:700;background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.10);transition:transform .15s,border-color .15s}
.sn-tile:hover{transform:translateY(-1px);border-color:rgba(233,194,122,.45)}
.sn-tile span:last-child{overflow:hidden;text-overflow:ellipsis;min-width:0}
.sn-tic{width:28px;height:28px;flex-shrink:0;border-radius:10px;display:grid;place-items:center;background:rgba(255,255,255,.10);color:#FFFFFF}
.sn-tile.on{background:#FFFDF8;color:#10241F;border-color:#FFFDF8;box-shadow:0 10px 22px -14px rgba(0,0,0,.55)}
.sn-tile.on .sn-tic{background:#12352D;color:#E9C27A}
.sn-wide{display:flex;align-items:center;gap:10px;padding:8px 12px 8px 8px;border-radius:14px;text-decoration:none;color:#FFFFFF;font-size:13.5px;font-weight:700;background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.12)}
.sn-wide>span:last-child{color:#C9D3CE}
.sn-wide.on{background:#FFFDF8;color:#10241F}.sn-wide.on .sn-tic{background:#12352D;color:#E9C27A}
.sn-group{display:flex;flex-direction:column;gap:1px;padding:10px 6px 6px;border-radius:16px;background:linear-gradient(160deg,rgba(255,255,255,.08),rgba(255,255,255,.025));border:1px solid rgba(255,255,255,.10)}
.sn-gl{font-size:12px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#B9C7C1;padding:0 10px 4px}
.sn-row{display:flex;align-items:center;gap:11px;min-height:36px;box-sizing:border-box;padding:6px 10px;border-radius:10px;text-decoration:none;color:#EEF2F0;font-size:13.5px;font-weight:600}
.sn-row:hover{background:rgba(255,255,255,.07)}
.sn-row.on{background:#FFFDF8;color:#10241F}
.sn-row.on .sn-ric{color:#865C1B}
.sn-ric{width:18px;display:grid;place-items:center;color:#DCE6E2;flex-shrink:0}
.sn-badge{background:#E9C27A;color:#10241F;font-size: 12px;font-weight:800;padding:1px 7px;border-radius:999px}
.sn-bottom{margin-top:auto;display:flex;flex-direction:column;gap:10px;padding-top:8px}
.sn-mode{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:10px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.14);background:linear-gradient(160deg,rgba(255,255,255,.10),rgba(255,255,255,.03));color:#FFFFFF;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.sn-sw{width:46px;height:26px;border-radius:999px;background:rgba(255,255,255,.2);position:relative;flex-shrink:0;transition:background .15s}
.sn-sw span{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#FFFFFF;transition:left .15s}
.sn-sw.on{background:#E9C27A}.sn-sw.on span{left:23px;background:#12352D}
.sn-main{display:inline-flex;align-items:center;min-height:40px;font-size:13px;color:#A9BAB3;text-decoration:none;text-align:center}
.sn-main:hover{color:#E9C27A}
.sn a:focus-visible,.sn button:focus-visible{outline:2px solid #E9C27A;outline-offset:2px}
@media (prefers-reduced-motion:reduce){.sn-tile{transition:none}}
`;
