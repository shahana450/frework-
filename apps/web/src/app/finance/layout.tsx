"use client";
import { hasPendingFiles } from "@/lib/pendingFile";
import { setActiveCurrency } from "@/lib/money";
import { financeTitle } from "@/lib/dueText";
import { useState, useEffect, useRef, Suspense } from "react";
import { useTally, setTallyBusiness, tallyStatusWord } from "@/lib/tallyConnection";
import { useTallyAutoCatchUp, AUTO_PUSH_EVENT } from "@/lib/tallyAutoCatchUp";
import WindowDock, { openInWindow, sendToDock } from "@/components/finance/WindowDock";
import RecentStrip, { readRecent, rememberRecent, type RecentPage } from "@/components/finance/RecentStrip";
import { useTallyAutoSync, AUTOSYNC_EVENT } from "@/lib/tallyAutoSync";
import InstallApp from "@/components/finance/InstallApp";
import FreBookBuddy from "@/components/finance/FreBookBuddy";
import FreBookGuide from "@/components/finance/FreBookGuide";
import BizSwitcher from "@/components/finance/BizSwitcher";
import SideNav from "@/components/finance/SideNav";
import NavProgress from "@/components/finance/NavProgress";
import { useBrand, BRAND_CSS } from "@/lib/brand";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { PAYMENTS_LIVE } from "@/lib/plans";
import { supabase } from "@/lib/supabase";
import { currentUser } from "@/lib/currentUser";
import { FINANCE_NAV, isActive } from "@/lib/financeNav";
import { FreBookMark, FreBookGlyph } from "@/components/FreBookLogo";
import UpdatePrompt from "@/components/UpdatePrompt";
import { navIconPath } from "@/lib/navIcons";
import { ActiveBusinessProvider, useActiveBusinessStore, setActiveBusiness, readActiveBusiness, getActiveBusiness, rememberedBusiness, tabBusiness } from "@/lib/activeBusiness";


// Navy Prestige type + phone layout for every finance page
const FINANCE_CSS = `

  /* ── Glow tabs ───────────────────────────────────────────── */
  [data-brand]:not([data-brand="cswa"]) .fw-nav { position: relative; transition: background .2s, box-shadow .2s, color .2s; }
  [data-brand]:not([data-brand="cswa"]) .fw-nav:hover { background: linear-gradient(90deg, rgba(233,194,122,0.16), rgba(233,194,122,0.03)) !important; box-shadow: inset 2px 0 0 rgba(233,194,122,0.7), 0 0 18px -8px rgba(233,194,122,0.6); }
  [data-brand]:not([data-brand="cswa"]) .fw-nav.on, [data-brand]:not([data-brand="cswa"]) .fw-nav.on:hover { background: linear-gradient(120deg, #F3D9A2, #D9A94E) !important; color: #0B2C25 !important; box-shadow: 0 0 0 1px rgba(255,236,190,0.6), 0 8px 22px -8px rgba(233,194,122,0.85), 0 0 26px -6px rgba(233,194,122,0.6) !important; }
  [data-brand]:not([data-brand="cswa"]) .sn-tile, [data-brand]:not([data-brand="cswa"]) .sn-wide, [data-brand]:not([data-brand="cswa"]) .sn-row { transition: transform .2s, border-color .2s, box-shadow .2s, background .2s; }
  [data-brand]:not([data-brand="cswa"]) .sn-tile:hover, [data-brand]:not([data-brand="cswa"]) .sn-wide:hover { border-color: rgba(233,194,122,0.7); box-shadow: 0 0 0 1px rgba(233,194,122,0.35), 0 0 26px -6px rgba(233,194,122,0.55), inset 0 1px 0 rgba(255,255,255,0.14); }
  [data-brand]:not([data-brand="cswa"]) .sn-tile:hover .sn-tic, [data-brand]:not([data-brand="cswa"]) .sn-wide:hover .sn-tic { background: linear-gradient(160deg, #F7E3B4, #E0B866); color: #0B2C25; box-shadow: 0 0 16px rgba(233,194,122,0.6); }
  [data-brand]:not([data-brand="cswa"]) .sn-tile.on, [data-brand]:not([data-brand="cswa"]) .sn-wide.on { box-shadow: 0 0 0 1px rgba(255,236,190,0.7), 0 10px 30px -8px rgba(233,194,122,0.7), 0 0 34px -8px rgba(233,194,122,0.65); }
  [data-brand]:not([data-brand="cswa"]) .sn-tile.on .sn-tic, [data-brand]:not([data-brand="cswa"]) .sn-wide.on .sn-tic { box-shadow: 0 0 0 3px rgba(233,194,122,0.25), 0 0 16px rgba(233,194,122,0.5); }
  [data-brand]:not([data-brand="cswa"]) .sn-row:hover { background: linear-gradient(90deg, rgba(233,194,122,0.18), rgba(233,194,122,0.02)); box-shadow: inset 2px 0 0 rgba(233,194,122,0.8); }
  [data-brand]:not([data-brand="cswa"]) .sn-row:hover .sn-ric { color: #F3D9A2; filter: drop-shadow(0 0 6px rgba(233,194,122,0.8)); }
  [data-brand]:not([data-brand="cswa"]) .sn-row.on { background: linear-gradient(120deg, #FFFDF8, #FBEFD3); box-shadow: 0 0 0 1px rgba(233,194,122,0.6), 0 0 22px -6px rgba(233,194,122,0.7); }
  @keyframes fwShine { 0%, 55% { background-position: 130% 0; } 100% { background-position: -130% 0; } }

  /* ── Gold portal: a ripple where you click, the next page opens out of that spot ── */
  .fw-ripple { position: fixed; z-index: 2147483000; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; pointer-events: none; background: radial-gradient(circle, rgba(255,236,190,0.95) 0%, rgba(233,194,122,0.55) 35%, rgba(233,194,122,0) 70%); box-shadow: 0 0 0 2px rgba(233,194,122,0.7); animation: fwRipple .65s cubic-bezier(.2,.8,.2,1) forwards; }
  @keyframes fwRipple { to { transform: scale(22); opacity: 0; box-shadow: 0 0 0 0.3px rgba(233,194,122,0); } }
  .fw-main.fw-portal { animation: fwPortal .7s cubic-bezier(.22,1,.36,1) both; }
  @keyframes fwPortal { from { clip-path: circle(24px at var(--ox,50%) var(--oy,0px)); filter: saturate(1.25) brightness(1.04); } to { clip-path: circle(160vmax at var(--ox,50%) var(--oy,0px)); filter: none; } }
  .fw-burst { position: fixed; z-index: 2147483000; width: 60px; height: 60px; margin: -30px 0 0 -30px; border-radius: 50%; pointer-events: none; border: 2px solid rgba(233,194,122,0.9); box-shadow: 0 0 24px 6px rgba(233,194,122,0.55), inset 0 0 18px rgba(233,194,122,0.5); animation: fwBurst .75s cubic-bezier(.2,.8,.2,1) forwards; }
  @keyframes fwBurst { from { transform: scale(.3); opacity: 1; } to { transform: scale(9); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .fw-ripple, .fw-burst { display: none; } .fw-main.fw-portal { animation: none; } }

@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
.fw-main { background: #F6F1E7; min-height: 100vh; }
.fw-main > div:first-child { background-color: #F6F1E7 !important; }
.fw-main h1 { font-family: 'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif; letter-spacing: -0.01em; }
.fw-main table, .fw-main [data-num] { font-variant-numeric: tabular-nums; }
.fw-main input, .fw-main select, .fw-main textarea, .fw-main button { font-family: inherit; }
.fw-main input:focus-visible, .fw-main select:focus-visible, .fw-main textarea:focus-visible, .fw-main button:focus-visible, .fw-main a:focus-visible { outline: 2px solid #0F2B25; outline-offset: 2px; }
.fw-tabs { display: none; }
.fw-nav { transition: background .15s; }
.fw-nav:hover { background: rgba(255,255,255,0.06); color: #FFFFFF !important; }
.fw-nav.on, .fw-nav.on:hover { background: #C99A4E !important; color: #0F2B25 !important; }
.fw-nav:focus-visible { outline: 2px solid #D9B56F; outline-offset: 2px; }
.fw-side::-webkit-scrollbar { width: 6px; } .fw-side::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 3px; }
.fw-tip { position: fixed; transform: translateY(-50%); background: #0F2B25; border: 1px solid rgba(217,181,111,0.4); color: #FFFFFF; font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 8px; white-space: nowrap; pointer-events: none; z-index: 90; box-shadow: 0 8px 20px -10px rgba(20,26,58,0.6); }
@media (max-width: 760px) {
  .fw-side { display: none !important; }
  .fb-root { height: calc(100dvh - 84px) !important; }
  .fw-main { margin-left: 0 !important; padding-bottom: 84px; }
  .fw-tabs { display: grid; grid-template-columns: repeat(5, minmax(0,1fr)); align-items: center; position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; padding: 8px 8px calc(10px + env(safe-area-inset-bottom)); background: #FFFFFF; border-top: 1px solid #E1E4EE; }
  .fw-tabs a { display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 11px; font-weight: 600; color: #5A6080; text-decoration: none; min-height: 44px; justify-content: center; }
  .fw-tabs a.on, .fw-tabs button.on { color: #0F2B25; font-weight: 800; }
  .fw-tabs button { display: flex; flex-direction: column; align-items: center; gap: 3px; font: inherit; font-size: 11px; font-weight: 600; color: #5A6080; background: none; border: none; min-height: 44px; justify-content: center; cursor: pointer; }
  .fw-side.open { display: flex !important; width: min(320px, 86vw) !important; z-index: 130 !important; box-shadow: 24px 0 50px -20px rgba(0,0,0,.6) !important; }
  .fw-scrim { position: fixed; inset: 0; z-index: 125; background: rgba(6,20,17,.45); }
  .fw-tabs a.plus { justify-self: center; width: 54px; height: 54px; border-radius: 17px; background: #0F2B25; color: #FFFFFF; box-shadow: 0 8px 18px -8px rgba(20,26,58,0.7); }
}
`;

// Labels short enough to sit under an icon on the narrow rail
const SHORT: Record<string, string> = {
  "Dashboard": "Home", "FreBook AI": "FreBook AI", "New Invoice": "+ Invoice", "Collect Payments": "Collect", "Credit Note": "Credit note", "Debit Note": "Debit note",
  "Customers & Suppliers": "Parties", "Import Statement": "Import", "Bank History": "History", "Books & Tally Push": "Books", "Trial Balance": "TB",
  "Chart of Accounts": "Accounts", "Opening Balances": "Opening", "Audit Log": "Audit log", "Profit & Loss": "P&L", "Balance Sheet": "Bal. sheet",
  "Monthly Recap": "Recap", "Analysis & Audit": "Analysis", "GST Returns": "GST", "GST Reconciliation": "GST recon", "Review Queue": "Review",
  "Upload Documents": "Upload", "FreWork AI": "FreBook AI", "Business Details": "Business", "Region & Currency": "Region", "Portal Connect": "Portals",
  "Financial Years": "Years", "Team & Access": "Team", "Tally Sync": "Tally", "CA Dashboard": "CA desk", "New Bill": "+ Bill",
};
const shortLabel = (l: string) => SHORT[l] ?? l;

const WRITE_PAGES = ["/finance/chat-book", "/finance/inbox", "/finance/sales/new", "/finance/purchases/new", "/finance/journals/new", "/finance/tally", "/finance/settings", "/finance/team", "/finance/clients", "/finance/banking/import", "/finance/opening-balances", "/finance/fy", "/finance/integrations", "/finance/portals", "/finance/whatsapp", "/finance/payment", "/finance/expenses", "/finance/credit-note", "/finance/debit-note"];
const UNGUARDED = ["/finance/pricing", "/finance/setup", "/finance/admin", "/finance/help"];

export default function FinanceLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // In-app page switches could hang on "loading" until a refresh (links already load pages fresh — see UpdatePrompt).
  // Buttons that move to another page (router.push / replace, e.g. the FreBook AI buddy) do the same here; changes
  // that stay on the same page (filters, tabs in the address) still switch instantly.
  useEffect(() => {
    const r = router as unknown as { push: (h: string, o?: unknown) => void; replace: (h: string, o?: unknown) => void; __fw?: boolean };
    if (r.__fw) return; r.__fw = true;
    const push = r.push.bind(r), replace = r.replace.bind(r);
    // A file handed to the next page lives in memory only — a fresh load would lose it, so switch in-app then
    const other = (h: string) => { if (hasPendingFiles()) return null; try { const u = new URL(h, location.href); return u.origin === location.origin && u.pathname !== location.pathname ? u.href : null; } catch { return null; } };
    r.push = (h, o) => { const u = other(h); if (u) { document.documentElement.classList.add("fw-leaving"); location.assign(u); } else push(h, o); };
    r.replace = (h, o) => { const u = other(h); if (u) { document.documentElement.classList.add("fw-leaving"); location.replace(u); } else replace(h, o); };
  }, [router]);
  const [bizName, setBizName] = useState("");
  const [bizSwitched, setBizSwitched] = useState<{ from: string; to: string } | null>(null);
  const [india, setIndia] = useState(true);   // GST / TDS / Income-tax menus only for Indian businesses
  const [bizCount, setBizCount] = useState(0);
  const brand = useBrand();
  const [collapsed, setCollapsed] = useState(false);
  // Collapsed menu opens while the pointer is over it (desktop), and closes when it leaves
  const [peek, setPeek] = useState(false);
  // Gold portal: clicking a tab ripples gold where you clicked; the page that opens grows out of that point
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || !a.closest(".fw-side, .fw-recent, .fw-tabs, .fw-back, .fw-qbig")) return;
      const r = document.createElement("span"); r.className = "fw-ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
      document.body.appendChild(r); setTimeout(() => r.remove(), 700);
      if (e.defaultPrevented) return;   // opened as a window instead
      try { sessionStorage.setItem("fw-open-at", JSON.stringify({ x: e.clientX, y: e.clientY, t: Date.now() })); } catch { /* */ }
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, []);
  useEffect(() => {
    let at: { x: number; y: number; t: number } | null = null;
    try { at = JSON.parse(sessionStorage.getItem("fw-open-at") ?? "null"); sessionStorage.removeItem("fw-open-at"); } catch { /* */ }
    if (!at || Date.now() - at.t > 6000 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const main = document.querySelector("main.fw-main") as HTMLElement | null;
    if (!main) return;
    const box = main.getBoundingClientRect();
    main.style.setProperty("--ox", `${at.x - box.left}px`); main.style.setProperty("--oy", `${at.y - box.top}px`);
    main.classList.remove("fw-portal"); void main.offsetWidth; main.classList.add("fw-portal");
    const b = document.createElement("span"); b.className = "fw-burst"; b.style.left = at.x + "px"; b.style.top = at.y + "px";
    document.body.appendChild(b);
    const t = setTimeout(() => { main.classList.remove("fw-portal"); b.remove(); }, 800);
    return () => { clearTimeout(t); b.remove(); };
  }, [pathname]);
  // "Back to …": the pages visited in this tab, so any page can jump back to where you came from
  const [backTo, setBackTo] = useState<{ href: string; label: string } | null>(null);
  const [hereLabel, setHereLabel] = useState("");
  const [recent, setRecent] = useState<RecentPage[]>([]);
  // Phones: the sidebar opens as a drawer from the bottom bar's Menu button
  const [mobNav, setMobNav] = useState(false);
  useEffect(() => { setMobNav(false); }, [pathname]);
  // Minimise / pop out this page: it waits in the dock at the bottom and you go back to where you came from
  const dockThisPage = (minimised: boolean) => {
    const href = pathname + window.location.search;
    sendToDock(href, hereLabel || "Page", minimised);
    window.location.href = backTo && backTo.href !== href ? backTo.href : "/finance";
  };   // phone Home: Workspace, settings and shortcuts shown on request
  useEffect(() => {
    const all = FINANCE_NAV.flatMap(g => g.items);
    const qs = typeof window !== "undefined" ? window.location.search : "";
    const hit = all.find(i => isActive(i, pathname, qs)) ?? all.filter(i => pathname.startsWith(i.href.split("?")[0])).sort((a, b) => b.href.length - a.href.length)[0];
    const label = pathname === "/finance" ? "Home" : hit?.label;
    if (label) document.title = `${label === "FreBook" ? "FreBook AI" : label} · FreBook`;
  }, [pathname]);
  // Installing from any FreBook page installs FreBook (its own name, icon and green theme), not the FreWork site
  useEffect(() => {
    if (!document.querySelector('link[rel="manifest"][href="/frebook.webmanifest"]')) {
      document.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
      const l = document.createElement("link"); l.rel = "manifest"; l.href = "/frebook.webmanifest"; document.head.appendChild(l);
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#12352D");
    // iPhone "Add to Home Screen" uses this picture
    document.querySelectorAll('link[rel="apple-touch-icon"],link[rel="apple-touch-icon-precomposed"]').forEach(x => x.remove());
    const a = document.createElement("link"); a.rel = "apple-touch-icon"; a.href = "/frebook-icon/180?v=4"; document.head.appendChild(a);
  }, []);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const slim = collapsed && !peek && !mobNav;
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const [subChecked, setSubChecked] = useState(false);
  // The app-wide Tally connection (checked once a minute for the whole app)
  const tallyState = useTally();
  const tallyCompany = tallyState.company, tallyConnected = tallyState.status === "connected";
  const [accountant, setAccountant] = useState(false);
  const [reviewCount, setReviewCount] = useState(0);
  const [search, setSearch] = useState("");
  // Shown inside a FreBook window (WindowDock): the page alone, no menus
  const [embedded, setEmbedded] = useState(false);
  // First visit to a page was slow: its code downloads on the click. Fetch the main pages' code in the background a
  // few seconds after FreBook opens, one at a time while the browser is idle, so those clicks open at once.
  useEffect(() => {
    const hrefs = Array.from(new Set([...FINANCE_NAV.flatMap(g => g.items.map(it => it.href))].map(h => h.split("?")[0])));
    let i = 0, stop = false;
    const idle = (fn: () => void) => ("requestIdleCallback" in window ? (window as unknown as { requestIdleCallback: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback(fn, { timeout: 2000 }) : globalThis.setTimeout(fn, 300));
    const step = () => { if (stop || i >= hrefs.length) return; try { router.prefetch(hrefs[i++], { kind: "full" as never }); } catch { /* speed-up only */ } idle(step); };
    const t = window.setTimeout(() => idle(step), 2500);
    return () => { stop = true; window.clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try { if (new URLSearchParams(window.location.search).get("embed") === "1" || window.self !== window.top) return; } catch { return; }
    const qs = window.location.search, href = pathname + qs;
    const all = FINANCE_NAV.flatMap(g => g.items);
    const hit = all.find(i => isActive(i, pathname, qs)) ?? all.filter(i => pathname.startsWith(i.href.split("?")[0])).sort((a, b) => b.href.length - a.href.length)[0];
    const raw = pathname === "/finance" ? "Home" : hit?.label ?? (pathname.replace(/^\/finance\/?/, "").split("/")[0].replace(/-/g, " ") || "Home");
    const label = raw === "FreBook" ? "FreBook AI" : raw.charAt(0).toUpperCase() + raw.slice(1);
    setHereLabel(label);
    if (!/^\/finance\/(select-business|setup)/.test(pathname)) setRecent(rememberRecent(getActiveBusiness().userId ?? "", { href, label }));
    else setRecent(readRecent(getActiveBusiness().userId ?? ""));
    let t: { href: string; label: string }[] = [];
    try { t = JSON.parse(sessionStorage.getItem("fw_trail") ?? "[]"); } catch { /* */ }
    if (t.length && t[t.length - 1].href === href) { /* same page again */ }
    else if (t.length >= 2 && t[t.length - 2].href === href) t.pop();          // went back
    else t.push({ href, label });
    t = t.slice(-25);
    try { sessionStorage.setItem("fw_trail", JSON.stringify(t)); } catch { /* */ }
    const prev = t.length >= 2 ? t[t.length - 2] : null;
    setBackTo(prev && prev.href !== href ? prev : null);
  }, [pathname, search]);
  useEffect(() => { try { setEmbedded(new URLSearchParams(window.location.search).get("embed") === "1" || window.self !== window.top); } catch { setEmbedded(true); } }, []);
  // The one active business (Task 6): resolved here, shown in the header, provided to every page
  const active = useActiveBusinessStore();
  useTallyAutoCatchUp(active.businessId, tallyState);
  useTallyAutoSync(active.businessId, tallyState);
  // View-only (a client, or a CA reviewer): checked with the server for the active business
  const [viewOnly, setViewOnly] = useState(false);
  useEffect(() => {
    if (!active.businessId) return;
    let live = true;
    fetch(`/api/finance/my-role?business_id=${active.businessId}`).then(r => r.ok ? r.json() : null).then(d => { if (live && d) setViewOnly(!d.canPost); }).catch(() => null);
    return () => { live = false; };
  }, [active.businessId]);
  useEffect(() => {
    if (viewOnly && (pathname === "/finance" || WRITE_PAGES.some(w => pathname.startsWith(w)))) router.replace("/finance/client");
  }, [viewOnly, pathname, router]);
  // A referral link used at sign-up is applied once, now that the account exists
  useEffect(() => {
    let code = ""; try { code = localStorage.getItem("fw_ref") ?? ""; } catch { /* */ }
    if (!code) return;
    fetch("/api/finance/referral", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
      .then(r => { if (r.status !== 401) { try { localStorage.removeItem("fw_ref"); } catch { /* */ } } }).catch(() => null);
  }, []);
  const [autoToast, setAutoToast] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    let tm: ReturnType<typeof setTimeout>;
    const on = (e: Event) => { setAutoToast((e as CustomEvent).detail); clearTimeout(tm); tm = setTimeout(() => setAutoToast(null), 8000); };
    // Automatic Tally sync speaks only when something came across or went wrong
    const onSync = (e: Event) => { const d = (e as CustomEvent).detail as { ok: boolean; text: string }; if (!d.ok || !/up to date|no changes/.test(d.text)) on(e); };
    window.addEventListener(AUTO_PUSH_EVENT, on); window.addEventListener(AUTOSYNC_EVENT, onSync);
    return () => { window.removeEventListener(AUTO_PUSH_EVENT, on); window.removeEventListener(AUTOSYNC_EVENT, onSync); clearTimeout(tm); };
  }, []);   // pushes WhatsApp/other-device entries when Auto-push is on

  useEffect(() => { try { setAccountant(localStorage.getItem("fw_nav_mode") === "accountant"); } catch { /* */ } }, []);
  useEffect(() => { setSearch(window.location.search); }, [pathname]);
  useEffect(() => {
    // Waiting-for-review count on the Review Queue item
    currentUser().then(async (user) => {
      if (!user) return;
      const biz = readActiveBusiness(user.id);
      if (!biz) return;
      const { count } = await supabase.from("fw_fin_ai_suggestions").select("id", { count: "exact", head: true }).eq("business_id", biz).eq("status", "pending");
      setReviewCount(count ?? 0);
    });
  }, [pathname, active.businessId]);
  function toggleMode() {
    setAccountant(a => { const next = !a; try { localStorage.setItem("fw_nav_mode", next ? "accountant" : "simple"); } catch { /* */ } return next; });
  }

  // Start-up (access, subscription, active business, currency) runs once per visit, not on every page change —
  // repeating it made each tab switch wait on several requests and re-announce the business to every page
  const booted = useRef(false);
  // A business switch (on any page) updates the name in the menu and the money format, without the full start-up
  const lastBiz = useRef<string | null>(null);
  useEffect(() => {
    if (!active.businessId || !subChecked) return;
    if (active.businessName) setBizName(active.businessName);
    if (lastBiz.current && lastBiz.current !== active.businessId) {
      void supabase.from("fw_fin_businesses").select("name,currency,country").eq("id", active.businessId).maybeSingle().then(({ data: m }) => {
        if (!m) return;
        setBizName(m.name); setActiveCurrency(m.currency, m.country); setIndia(!m.country || m.country === "IN");
      });
    }
    lastBiz.current = active.businessId;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.businessId, active.businessName, subChecked]);
  useEffect(() => {
    if (booted.current && !UNGUARDED.some(p => pathname.startsWith(p))) return;
    currentUser().then(async (user) => {
      if (!user) return;

      // Fast start: the business this tab (or this device) last worked in opens at once from a small note kept here,
      // while the checks below run alongside \u2014 they switch business only if access to this one has gone.
      const bootKey = `fw_boot_${user.id}`;
      const wantNow = (getActiveBusiness().userId === user.id && getActiveBusiness().businessId) || rememberedBusiness(user.id);
      if (!PAYMENTS_LIVE && wantNow && !subChecked) {
        try {
          const c = JSON.parse(localStorage.getItem(bootKey) ?? "null") as { id: string; name: string; currency?: string | null; country?: string | null; count?: number } | null;
          if (c && c.id === wantNow && c.name) {
            setActiveBusiness(user.id, c.id, c.name); setBizName(c.name); setTallyBusiness(c.id, c.name);
            setActiveCurrency(c.currency ?? undefined, c.country ?? undefined); setIndia(!c.country || c.country === "IN");
            if (c.count) setBizCount(c.count);
            setSubChecked(true);
          }
        } catch { /* no note yet: the full start-up below runs first, as before */ }
      }

      // Subscription gate \u2014 skip for unguarded pages
      // Businesses the user owns or was invited to; invited team members work under the owner's plan
      // Right after opening, the sign-in may still be refreshing: if the list fails, refresh the sign-in and ask again
      type Listed = { businesses: { id: string; name: string; role?: string }[]; test: { id: string; name: string; role?: string }[] } | null;
      const ask = async (): Promise<Listed> => { const { data: { session } } = await supabase.auth.getSession(); return fetch("/api/finance/businesses", { headers: { Authorization: `Bearer ${session?.access_token ?? ""}` } }).then(r => r.ok ? r.json() : null).catch(() => null); };
      let listed = await ask();
      for (let i = 0; !listed && i < 2; i++) { await supabase.auth.refreshSession().catch(() => null); await new Promise(res => setTimeout(res, 600 * (i + 1))); listed = await ask(); }
      const visible = listed ? [...listed.businesses, ...listed.test] : [];
      const isTeamMember = visible.some(b => b.role && b.role !== "owner");

      // Before payments go live there is no paywall: everyone uses FreBook on the free trial
      if (PAYMENTS_LIVE && !UNGUARDED.some(p => pathname.startsWith(p)) && !isTeamMember) {
        const { data: sub } = await supabase
          .from("fw_fin_subscriptions")
          .select("status,subscription_ends_at")
          .eq("user_id", user.id)
          .in("status", ["active", "trial"])
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

        let valid = sub && new Date(sub.subscription_ends_at) > new Date();
        // Access granted by an admin before this account existed is switched on at first sign-in
        if (!valid) {
          const r = await fetch("/api/finance/subscription/claim", { method: "POST" }).then(x => x.json()).catch(() => null);
          valid = !!r?.claimed;
        }
        if (!valid) { router.replace("/finance/pricing"); return; }
      }
      // Resolve the active business BEFORE any page mounts: this tab's current one, else the remembered one,
      // as long as the user can still see it (owner or team member); else their first own business.
      const now = getActiveBusiness();
      const want = (now.userId === user.id && now.businessId) || rememberedBusiness(user.id);
      let owned: { id: string; name: string }[] | null = visible;
      if (!listed) ({ data: owned } = await supabase.from("fw_fin_businesses").select("id,name").eq("owner_id", user.id).order("created_at"));
      setBizCount(owned?.length ?? 0);
      let pick: { id: string; name: string } | null | undefined = owned?.find(b => b.id === want);
      if (!pick && want) {
        // A business the user is a team member of (CA desk, invited accountant) — row level security decides
        const { data: member } = await supabase.from("fw_fin_businesses").select("id,name").eq("id", want).maybeSingle();
        pick = member;
      }
      pick = pick ?? owned?.[0];
      // Never switch silently: if this tab was working in another business, show which one is open now
      const had = tabBusiness(user.id);
      if (pick && had && had !== pick.id) {
        const { data: prev } = await supabase.from("fw_fin_businesses").select("name").eq("id", had).maybeSingle();
        setBizSwitched({ to: pick.name, from: (prev as { name?: string } | null)?.name ?? "the previous business" });
      }
      if (pick) { setActiveBusiness(user.id, pick.id, pick.name); setBizName(pick.name); setTallyBusiness(pick.id, pick.name); }
      // Money on every page follows this business's currency (set before any page mounts)
      if (pick) {
        const { data: m } = await supabase.from("fw_fin_businesses").select("currency,country").eq("id", pick.id).maybeSingle();
        setActiveCurrency(m?.currency, m?.country); setIndia(!m?.country || m.country === "IN");
        try { localStorage.setItem(bootKey, JSON.stringify({ id: pick.id, name: pick.name, currency: m?.currency ?? null, country: m?.country ?? null, count: owned?.length ?? 0 })); } catch { /* the next start just isn't instant */ }
      }
      setSubChecked(true);
      if (!UNGUARDED.some(p => pathname.startsWith(p))) booted.current = true;
    });
  }, [pathname]);


  // FreBook (Command Desk) and phones get the narrow icon strip; the arrow still expands it
  useEffect(() => {
    setCollapsed(pathname.startsWith("/finance/chat-book") || window.innerWidth < 760);   // one menu everywhere: the full sidebar (FreBook chat keeps its own)
  }, [pathname]);

  // Don't show sidebar on setup/pricing/admin pages, and wait for sub check
  if (UNGUARDED.some(p => pathname.startsWith(p))) return <ActiveBusinessProvider>{children}</ActiveBusinessProvider>;
  if (embedded || pathname.endsWith("/receipt")) return <ActiveBusinessProvider>{children}{!pathname.endsWith("/receipt") && <FreBookBuddy />}</ActiveBusinessProvider>;   // FreBookBuddy hides itself inside a window   // a window, or a thermal receipt: the page alone
  if (!subChecked) return <div style={{ minHeight: "100vh", background: "#F5F6FA" }} />;

  const sidebarW = collapsed ? 96 : 300;

  return (
    <div data-brand={brand.key} data-page={pathname === "/finance" ? "home" : undefined} style={{ display: "flex", minHeight: "100vh", background: "#F6F1E7", color: "#10241F", fontFamily: "'Manrope',system-ui,sans-serif" }}>
      <title>{brand.key === "frebook" ? financeTitle(pathname, search, bizName) : financeTitle(pathname, search, bizName).replace(/FreWork|FreBook/g, `${brand.name} ${brand.tagline}`)}</title>
      {BRAND_CSS[brand.key] && <style>{BRAND_CSS[brand.key]}</style>}
      <meta name="robots" content="noindex, nofollow" />
      <meta name="description" content="FreBook: chat bookkeeping, GST, reports and Tally sync for your business." />
      <style>{FINANCE_CSS}</style>
      <UpdatePrompt />
      <Suspense fallback={null}><NavProgress /></Suspense>
      {slim && tip && <span className="fw-tip" role="tooltip" style={{ left: sidebarW + 8, top: tip.top }}>{tip.label}</span>}
      {/* Sidebar */}
      {mobNav && <div className="fw-scrim" aria-hidden="true" onClick={() => setMobNav(false)} />}
      <aside className={"fw-side" + (mobNav ? " open" : "")} aria-label="Menu"
        onMouseEnter={() => { if (collapsed && !pathname?.startsWith("/finance/chat-book") && window.matchMedia("(hover: hover) and (min-width: 760px)").matches) { clearTimeout(peekTimer.current); peekTimer.current = setTimeout(() => setPeek(true), 600); } }}
        onMouseLeave={() => { clearTimeout(peekTimer.current); setPeek(false); }}
        style={{
        width: slim ? 96 : 300, boxShadow: peek ? "18px 0 40px -20px rgba(0,0,0,0.55)" : "none", flexShrink: 0,
        background: slim ? "#0F2B25" : "radial-gradient(420px 360px at 0% 55%, rgba(201,162,74,0.20), transparent 70%), radial-gradient(380px 300px at 100% 0%, rgba(93,202,165,0.16), transparent 70%), linear-gradient(175deg, #15463A 0%, #0F3329 45%, #0B2A22 100%)",
        borderRight: "1px solid rgba(217,181,111,0.12)", display: "flex", flexDirection: "column",
        position: "fixed", top: 0, left: 0, bottom: 0, zIndex: 40, transition: "width 0.2s",
        overflowY: "auto", overflowX: "hidden",
      }}>
        {!slim ? (
          <SideNav pathname={pathname} search={search} accountant={accountant} onToggleMode={toggleMode} india={india} bizName={bizName ?? ""} reviewCount={reviewCount}
            hide={i => !!(viewOnly && (i.href === "/finance" || WRITE_PAGES.some(w => i.href.startsWith(w))))}
            tally={{ connected: tallyConnected, word: tallyCompany ? tallyStatusWord(tallyState) : "not connected", company: tallyCompany ?? null, error: tallyState.status === "error" }}
            onCollapse={() => { setPeek(false); setCollapsed(true); }}
            onPrefetch={h => { try { router.prefetch(h.split("?")[0]); } catch { /* speed-up only */ } }}
            logo={brand.logo ? { src: brand.logo, name: brand.name, tagline: brand.tagline } : null} />
        ) : (<>
        {/* Logo + collapse */}
        <div style={{ padding: "0 12px", height: 76, display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.08)", flexShrink: 0 }}>
          {!slim && (
            brand.logo ? (
              <Link href="/finance" title={`${brand.name} ${brand.tagline}`} style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 9, flex: 1, minWidth: 0, marginRight: 8 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={brand.logo} alt="" style={{ width: 52, height: 40, objectFit: "cover", objectPosition: "8% 50%", background: "#FFFFFF", borderRadius: 8, flexShrink: 0 }} />
                <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.1, minWidth: 0 }}>
                  <span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontWeight: 700, fontSize: "1.2rem", color: "#FFFFFF" }}>{brand.name}</span>
                  <span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontStyle: "italic", fontSize: "0.78rem", color: "#C9D0FF" }}>{brand.tagline}</span>
                </span>
              </Link>
            ) :
            <Link href="/finance" style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 8 }}>
              <FreBookMark size={30} />
              <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.15 }}><span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontWeight: 700, fontSize: "1.1rem", color: "#FFFFFF" }}>FreBook</span><span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontStyle: "italic", fontSize: "0.7rem", color: "#D9B56F" }}>Chat in. Books out.</span></span>
            </Link>
          )}
          <button onClick={() => { setPeek(false); setCollapsed(c => !c); }} aria-label={collapsed ? "Pin the menu open" : "Collapse menu"} style={{ width: slim ? 48 : "auto", height: slim ? 48 : "auto", borderRadius: "50%", border: slim ? "1px solid rgba(217,181,111,0.55)" : "none", display: "flex", alignItems: "center", justifyContent: "center", background: "none", color: "#D9B56F", cursor: "pointer", padding: 4, fontSize: "0.9rem", marginLeft: slim ? "auto" : 0, marginRight: slim ? "auto" : 0 }}>
            {slim ? <FreBookGlyph size={34} tone="gold" /> : "←"}
          </button>
        </div>

        {/* Business switcher */}
        {!slim && (
          <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: "0.6rem", color: "#8FA39B", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 4 }}>Active Business</div>
            {bizName && (
              bizCount > 1 ? (
                <BizSwitcher bizName={bizName} />
              ) : (
                <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#FFFFFF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "2px 0", marginBottom: 6 }}>{bizName}</div>
              )
            )}
            <Link href="/finance/setup" style={{
              display: "flex", alignItems: "center", gap: 5, textDecoration: "none",
              color: "#C9D3CE", fontSize: "0.7rem", fontWeight: 600,
              padding: "4px 6px", borderRadius: 6, border: "1px dashed rgba(255,255,255,0.18)",
              transition: "color 0.15s, border-color 0.15s",
            }}>
              <span style={{ fontSize: "0.75rem" }}>＋</span> Add Business
            </Link>
          </div>
        )}

        {/* Tally connection badge */}
        {!slim && tallyCompany && (
          <div style={{ padding: "6px 10px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            <Link href="/finance/tally" style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 6,
              background: "rgba(255,255,255,0.05)",
              border: `1px solid ${tallyConnected ? "rgba(127,224,180,0.35)" : "rgba(255,255,255,0.14)"}`,
              borderRadius: 8, padding: "5px 8px",
            }}>
              <span style={{ fontSize: "0.55rem", color: tallyConnected ? "#7FE0B4" : tallyState.status === "error" ? "#F3A58F" : "#E5B85C", flexShrink: 0 }}>{tallyConnected ? "●" : "○"}</span>
              <div style={{ overflow: "hidden", flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.58rem", color: tallyConnected ? "#7FE0B4" : "#8FA39B", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Tally {tallyStatusWord(tallyState)}
                </div>
                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#FFFFFF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {tallyCompany}
                </div>
              </div>
            </Link>
          </div>
        )}
        {slim && (
          <div style={{ padding: "10px 6px 8px", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            {bizName && (
              <Link href="/finance/select-business" title={`Active business: ${bizName}${bizCount > 1 ? " — switch" : ""}`} style={{ textDecoration: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, maxWidth: "100%" }}>
                <span style={{ position: "relative", width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center", background: "linear-gradient(145deg,#E8C27A,#B07E33)", color: "#0F2B25", fontWeight: 900, fontSize: "0.85rem", letterSpacing: "0.02em", boxShadow: "0 6px 14px -8px rgba(0,0,0,0.6)" }}>
                  {bizName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase()}
                  {bizCount > 1 && <span aria-hidden="true" style={{ position: "absolute", right: -5, bottom: -5, width: 18, height: 18, borderRadius: 999, background: "#0F2B25", border: "1px solid rgba(217,181,111,0.6)", color: "#D9B56F", fontSize: "0.6rem", display: "grid", placeItems: "center" }}>⇄</span>}
                </span>
                <span style={{ fontSize: "0.62rem", fontWeight: 700, color: "#FFFFFF", maxWidth: 84, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bizName}</span>
              </Link>
            )}
            <Link href="/finance/tally" title={tallyCompany ? `Tally: ${tallyCompany} — ${tallyStatusWord(tallyState).toLowerCase()}` : "Connect Tally"} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 999, border: `1px solid ${tallyConnected ? "rgba(127,224,180,0.35)" : "rgba(255,255,255,0.14)"}`, fontSize: "0.6rem", fontWeight: 700, color: tallyConnected ? "#7FE0B4" : "#8FA39B" }}>
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: "currentColor" }} />Tally
            </Link>
          </div>
        )}

        {/* Simple / Accountant view */}
        {!slim && (
          <div style={{ padding: "8px 10px 0" }}>
            <button onClick={toggleMode} title="Accountant view shows journal, ledger, trial balance and other advanced pages" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 8, padding: "5px 8px", color: "#E7ECE9", fontSize: "0.7rem", cursor: "pointer", fontFamily: "inherit" }}>
              <span>{accountant ? "Accountant view" : "Simple view"}</span>
              <span style={{ width: 28, height: 15, borderRadius: 8, background: accountant ? "rgba(217,181,111,0.5)" : "rgba(255,255,255,0.15)", position: "relative", flexShrink: 0 }}>
                <span style={{ position: "absolute", top: 2, left: accountant ? 15 : 2, width: 11, height: 11, borderRadius: "50%", background: accountant ? "#D9B56F" : "#C9D3CE", transition: "left 0.15s" }} />
              </span>
            </button>
          </div>
        )}

        {/* Nav groups */}
        <nav style={{ flex: 1, padding: "8px 0" }}>
          {FINANCE_NAV.map(group => {
            const items = group.items.filter(i => (accountant || !i.accountant) && (india || !i.india) && !(viewOnly && (i.href === "/finance" || WRITE_PAGES.some(w => i.href.startsWith(w)))));
            if (!items.length) return null;
            return (
              <div key={group.label || "top"} style={{ marginBottom: 4 }}>
                {!slim && group.label && (
                  <div style={{ padding: "12px 16px 4px", fontSize: "0.62rem", color: "#8FA39B", textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 800 }}>
                    {group.label}
                  </div>
                )}
                {slim && group.label && <div aria-hidden="true" style={{ height: 1, background: "rgba(255,255,255,0.1)", margin: "10px 18px" }} />}
                {items.map(item => {
                  const active = isActive(item, pathname, search);
                  const badge = item.badge === "review" && reviewCount > 0 ? reviewCount : 0;
                  const isBook = item.href === "/finance/chat-book";
                  return (
                    <Link key={item.href} href={item.href} prefetch={false} aria-label={slim ? item.label : undefined} title={item.label} className={`fw-nav${active ? " on" : ""}`}
                      onPointerDown={() => { try { router.prefetch(item.href.split("?")[0]); } catch { /* speed-up only */ } }}
                      onMouseEnter={e => { try { router.prefetch(item.href.split("?")[0]); } catch { /* speed-up only */ } if (slim && shortLabel(item.label) !== item.label) { const r = e.currentTarget.getBoundingClientRect(); setTip({ label: item.label, top: r.top + r.height / 2 }); } }}
                      onFocus={e => { if (slim) { const r = e.currentTarget.getBoundingClientRect(); setTip({ label: item.label, top: r.top + r.height / 2 }); } }}
                      onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)} style={{
                      display: "flex", flexDirection: slim ? "column" : "row", alignItems: "center", gap: slim ? 4 : 10, position: "relative",
                      margin: slim ? "2px 10px" : "1px 8px", padding: slim ? "9px 2px 8px" : "7px 10px",
                      justifyContent: slim ? "center" : "flex-start", borderRadius: 12,
                      fontSize: slim ? "0.66rem" : "0.82rem", textDecoration: "none",
                      color: active ? "#0F2B25" : "#C9D3CE", fontWeight: active || isBook ? 700 : 500,
                      background: active ? "#C99A4E" : "transparent",
                    }}>
                      <span className="fw-ico" style={{
                        width: 22, height: 22, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                        color: active ? "#0F2B25" : isBook ? "#D9B56F" : "inherit",
                      }}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(item.href)} /></svg>
                      </span>
                      {slim ? <span style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", lineHeight: 1.2 }}>{shortLabel(item.label)}</span> : <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{item.label}</span>}
                      {badge > 0 && <span style={{ background: "#D9B56F", color: "#0F2B25", fontSize: "0.6rem", fontWeight: 800, padding: "1px 6px", borderRadius: 8, position: slim ? "absolute" : "static", top: -2, right: -4 }}>{badge}</span>}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        {/* Bottom links */}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", padding: "8px 0", flexShrink: 0 }}>
          <Link href="/dashboard" title={slim ? "Main Dashboard" : undefined} style={{
            display: "flex", alignItems: "center", gap: slim ? 0 : 8,
            padding: slim ? "8px 0" : "7px 14px",
            justifyContent: slim ? "center" : "flex-start",
            textDecoration: "none", fontSize: "0.78rem", fontWeight: 600,
            color: "#C9D3CE",
            background: "transparent",
            borderLeft: "2px solid rgba(217,181,111,0.5)",
            margin: "0 0 4px",
            transition: "all 0.15s",
          }}>
            <span style={{ fontSize: "0.9rem" }}>🏠</span>
            {!slim && <span>← Main Dashboard</span>}
          </Link>
        </div>
        </>)}
      </aside>

      {/* Main content */}
      {/* Keyed by business: switching business remounts the page, so it can't keep reading or posting to the old one */}
      {autoToast && (
        <div role="status" aria-live="polite" onClick={() => setAutoToast(null)} style={{ position: "fixed", right: 16, bottom: 16, zIndex: 200, maxWidth: 380, padding: "12px 16px", borderRadius: 12, background: autoToast.ok ? "#0F2B25" : "#FFF4E5", color: autoToast.ok ? "#E9F7F0" : "#8A5A00", border: autoToast.ok ? "1px solid rgba(61,220,151,0.4)" : "1px solid #F2D29B", boxShadow: "0 12px 30px rgba(15,43,37,0.25)", fontSize: "0.85rem", fontWeight: 600, lineHeight: 1.45, cursor: "pointer" }}>
          {autoToast.ok ? "✓ " : "⚠ "}{autoToast.text}
        </div>
      )}
      <main key={active.businessId ?? "none"} className="fw-main" style={{ flex: 1, marginLeft: sidebarW, minWidth: 0, transition: "margin-left 0.2s" }}>
        {/* Main icons along the top (FreBook has its own top bar) */}
        {!pathname.startsWith("/finance/chat-book") && (<>
          {pathname !== "/finance" && (
            <div className="fw-backrow">
              {backTo && <Link href={backTo.href} className="fw-back" title={`Back to ${backTo.label}`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                <span>Back to <b>{backTo.label}</b></span>
              </Link>}
              <span className="fw-pagewin">
                <button type="button" className="fw-back" onClick={() => dockThisPage(true)} title="Minimise this page to the dock at the bottom — it stays there while you work on other pages">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 18h12" /></svg><span>Minimise</span>
                </button>
                <button type="button" className="fw-back" onClick={() => dockThisPage(false)} title="Keep this page open in a window on top of other pages">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4h12v12H8zM4 8v12h12" /></svg><span>Pop out</span>
                </button>
              </span>
              <style>{`.fw-backrow{display:flex;align-items:center;gap:8px;padding:10px 22px 0}.fw-pagewin{margin-left:auto;display:flex;gap:6px}button.fw-back{font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:0 14px 0 11px}.fw-back{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 14px 0 10px;border-radius:999px;background:#FFFFFF;border:1px solid #E6DFD0;color:#12352D;font-size:13px;text-decoration:none;box-shadow:0 8px 18px -16px rgba(11,44,37,.7);transition:border-color .15s,transform .15s;max-width:100%}.fw-back span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fw-back b{font-weight:800}.fw-back:hover{border-color:#E9C27A}a.fw-back:hover{transform:translateX(-2px)}.fw-back:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}@media (max-width:760px){.fw-backrow{padding:8px 14px 0}.fw-pagewin{display:none}}`}</style>
            </div>
          )}
          {bizName && pathname !== "/finance" && !/^\/finance\/(portfolio|gst\/desk|ca-dashboard|select-business)/.test(pathname) && <div className="fw-bizbar" title={bizName} style={{ textAlign: "center", padding: "10px 16px 0", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "1.2rem", fontWeight: 700, color: "#12352D", letterSpacing: "0.02em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{bizName}</div>}
          <div style={{ position: "relative" }}>
          {/* Home header: the business and the two main actions. Everything else is in the sidebar (one navigation). */}
          {pathname === "/finance" && !viewOnly && (
            <>
            <div className="fw-hhead">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.22em", color: "#5E6B66" }}>DASHBOARD</div>
                <h1 title={bizName} style={{ margin: "2px 0 0", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "clamp(26px,3vw,38px)", fontWeight: 700, color: "#0B2C25", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{bizName || "Dashboard"}</h1>
              </div>
              <div className="fw-hact">
                <Link href="/finance/sales/new" className="fw-qbig" style={{ background: "#0B2C25", color: "#FFFFFF" }}><span aria-hidden="true" className="fw-qic" style={{ background: "#E9C27A", color: "#0B2C25" }}>＋</span>Create invoice</Link>
                <Link href="/finance/chat-book" className="fw-qbig" style={{ background: "linear-gradient(135deg,#F3D9A2,#E9C27A)", color: "#0B2C25" }}><span aria-hidden="true" className="fw-qic" style={{ background: "#0B2C25", color: "#E9C27A" }}>✎</span>Book an entry</Link>
                <div className="fw-setc" aria-label="Settings">
                  <Link href="/finance/tally" className="fw-tpill" title={tallyConnected ? "Tally connected" : "Set up Tally"}><i style={{ background: tallyConnected ? "#5BD39B" : "#E5B85C" }} />Tally {tallyStatusWord(tallyState).toLowerCase()}</Link>
                  {([["/finance/settings", "Settings"], ["/finance/help", "Help"], ["#signout", "Sign out"]] as const).map(([href, label]) => (
                    <Link key={href} href={href === "#signout" ? "/login" : href} className="fw-ibtn" title={label} aria-label={label} onClick={href === "#signout" ? async e => { e.preventDefault(); if (!window.confirm("Sign out of FreBook on this device?")) return; await supabase.auth.signOut(); window.location.href = "/login"; } : undefined}>
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(href)} /></svg>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
            <style>{`
              .fw-hhead{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:18px 22px 0}
              .fw-hact{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
              .fw-setc{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:999px;background:#0B2C25;box-shadow:0 12px 24px -18px rgba(6,26,22,.8)}
              .fw-tpill{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 12px;border-radius:999px;color:#E9EEEC;font-size:13px;font-weight:700;text-decoration:none;white-space:nowrap}
              .fw-tpill i{width:8px;height:8px;border-radius:50%}
              .fw-tpill:hover,.fw-ibtn:hover{background:rgba(255,255,255,.1)}
              .fw-ibtn{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#E9C27A;text-decoration:none}
              .fw-ibtn:focus-visible,.fw-tpill:focus-visible,.fw-qbig:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
              .fw-qbig{display:inline-flex;align-items:center;gap:10px;height:46px;padding:0 20px 0 8px;border-radius:999px;font-weight:800;font-size:15px;text-decoration:none;box-shadow:0 10px 22px -16px rgba(15,43,37,.7);transition:transform .15s}
              .fw-qbig:hover{transform:translateY(-2px)}
              .fw-qic{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:16px;font-weight:800}
              @media (max-width:760px){.fw-hhead{margin-left:14px;margin-right:14px}.fw-hact{justify-content:flex-start}.fw-setc{display:none}}
              @media (prefers-reduced-motion:reduce){.fw-qbig{transition:none}.fw-qbig:hover{transform:none}}
            `}</style>

            </>
          )}
          <RecentStrip pages={recent} current={pathname + search} />
          </div>
        </>)}
        {bizSwitched && (
          <div role="alert" style={{ margin: "10px 16px 0", padding: "10px 14px", borderRadius: 12, background: "#FFF4DB", border: "1px solid #F2D29B", color: "#5A3A00", fontSize: 13.5, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <b>Now working in {bizSwitched.to}</b><span>(was {bizSwitched.from}). Check the business before you post.</span>
            <Link href="/finance/select-business" style={{ color: "#232A63", fontWeight: 800 }}>Switch business</Link>
            <button onClick={() => setBizSwitched(null)} style={{ marginLeft: "auto", border: "none", background: "none", fontWeight: 800, cursor: "pointer", color: "#5A3A00" }}>OK</button>
          </div>
        )}
        <ActiveBusinessProvider>{children}</ActiveBusinessProvider>
        <WindowDock />
        <InstallApp />
        <FreBookBuddy />
        <FreBookGuide />
      </main>

      {/* Phone tab bar */}
      <nav className="fw-tabs" aria-label="Tabs">
        {[
          { href: "/finance/chat-book", label: "FreBook AI", d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" },
          { href: "/finance/sales", label: "Sales", d: "M7 3h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zM9 8h6M9 12h6" },
          { href: "/finance/chat-book?prefill=", label: "", d: "M12 5v14M5 12h14" },
          { href: "/finance/banking", label: "Bank", d: "M3 8a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18" },
        ].map(t => t.label ? (
          <Link key={t.label} href={t.href} className={pathname === t.href.split("?")[0] ? "on" : ""}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>{t.label}
          </Link>
        ) : (
          <Link key="new" href={t.href} aria-label="New entry" className="plus">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d={t.d} /></svg>
          </Link>
        ))}
        <button type="button" className={mobNav ? "on" : ""} aria-expanded={mobNav} aria-label="Menu" onClick={() => setMobNav(o => !o)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>Menu
        </button>
      </nav>
    </div>
  );
}

