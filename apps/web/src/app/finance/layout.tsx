"use client";
import { hasPendingFiles } from "@/lib/pendingFile";
import { setActiveCurrency } from "@/lib/money";
import { financeTitle } from "@/lib/dueText";
import { useState, useEffect, useRef, Suspense } from "react";
import { useTally, setTallyBusiness, tallyStatusWord } from "@/lib/tallyConnection";
import { useTallyAutoCatchUp, AUTO_PUSH_EVENT } from "@/lib/tallyAutoCatchUp";
import WindowDock, { openInWindow, sendToDock } from "@/components/finance/WindowDock";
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
  [data-brand]:not([data-brand="cswa"]) .fw-topicons { background: linear-gradient(180deg, rgba(255,253,247,0.94), rgba(251,245,232,0.9)); border-color: #EBDDBB; box-shadow: 0 1px 0 rgba(255,255,255,0.9) inset, 0 -1px 0 rgba(233,194,122,0.25) inset, 0 14px 34px -22px rgba(154,107,34,0.55), 0 0 0 1px rgba(233,194,122,0.12); }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a { transition: background .22s, color .22s, transform .22s, box-shadow .22s; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a::before { content: ""; position: absolute; inset: -4px 2px; border-radius: 16px; background: radial-gradient(60% 70% at 50% 35%, rgba(233,194,122,0.38), rgba(233,194,122,0) 70%); opacity: 0; transition: opacity .25s; pointer-events: none; z-index: -1; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a:hover::before, [data-brand]:not([data-brand="cswa"]) .fw-topicons a:focus-visible::before { opacity: 1; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a .ic { background: linear-gradient(160deg, #FFFBF1, #F3E6C8); border: 1px solid rgba(233,194,122,0.45); box-shadow: 0 1px 0 rgba(255,255,255,0.95) inset, 0 4px 10px -6px rgba(154,107,34,0.55); }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a:hover { background: transparent; transform: translateY(-1px); }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a:hover .ic { background: linear-gradient(160deg, #F7E3B4, #E9C27A); color: #0B2C25; border-color: #E9C27A; box-shadow: 0 0 0 3px rgba(233,194,122,0.22), 0 8px 20px -6px rgba(201,162,74,0.85); }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on { background: linear-gradient(160deg, #1F4A3F, #0B2C25 70%); color: #FFFFFF; box-shadow: 0 0 0 1px rgba(233,194,122,0.55), 0 10px 26px -8px rgba(201,162,74,0.7), 0 0 22px -6px rgba(233,194,122,0.55); overflow: hidden; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on::before { inset: 0; border-radius: inherit; opacity: 1; z-index: 0; background: linear-gradient(105deg, transparent 30%, rgba(255,236,190,0.28) 48%, transparent 66%); background-size: 260% 100%; animation: fwShine 3.8s ease-in-out infinite; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on > * { position: relative; z-index: 1; }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on .ic { background: linear-gradient(160deg, #F7E3B4, #E0B866); color: #0B2C25; border-color: #F3D9A2; box-shadow: 0 0 0 3px rgba(233,194,122,0.25), 0 0 18px rgba(233,194,122,0.65); }
  [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on::after { background: #F3D9A2; box-shadow: 0 0 10px 2px rgba(243,217,162,0.9); width: 22px; margin-left: -11px; z-index: 1; }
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
  @media (prefers-reduced-motion: reduce) { .fw-ripple, .fw-burst { display: none; } .fw-main.fw-portal, [data-brand]:not([data-brand="cswa"]) .fw-topicons a.on::before { animation: none; } }
  .fw-topicons { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; gap: 2px; overflow-x: auto; margin: 10px 16px 0; padding: 6px; background: rgba(255,255,255,0.88); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid #E6DFD0; border-radius: 18px; box-shadow: 0 10px 28px -20px rgba(15,43,37,0.55); scrollbar-width: none; }
  .fw-topicons::-webkit-scrollbar { display: none; }
  .fw-groups { display: grid; grid-template-columns: repeat(12, minmax(0,1fr)); gap: 12px; margin: 12px 16px 0; }
  .fw-grp { background: #FFFFFF; border: 1px solid #ECE5D6; border-radius: 16px; padding: 10px 12px 10px; min-width: 0; }
  .fw-grp-h { font-size: 10.5px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: #5E6B66; margin: 0 0 6px 2px; }
  .fw-grp-row { display: flex; justify-content: space-around; gap: 2px; flex-wrap: wrap; }
  .fw-grp a { display: flex; flex-direction: column; align-items: center; gap: 5px; min-width: 64px; padding: 6px 4px; border-radius: 12px; text-decoration: none; color: #4A5752; font-size: 11.5px; font-weight: 600; text-align: center; line-height: 1.2; transition: background .18s; }
  .fw-grp a .ic { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: #F4EEE2; color: #0F2B25; transition: background .18s, transform .18s; }
  .fw-grp a:hover, .fw-grp a:focus-visible { background: #FBF7EE; color: #0F2B25; outline: none; }
  .fw-grp a:hover .ic { background: linear-gradient(160deg,#F3E4C2,#E5CE9C); transform: translateY(-2px); }
  .fw-grp a.on { color: #0F2B25; font-weight: 800; }
  .fw-grp a.on .ic { background: #0F2B25; color: #D9B56F; box-shadow: 0 0 0 2px #D9B56F inset; }
  @media (max-width: 1100px) { .fw-grp { grid-column: span 6 !important; } }
  @media (max-width: 640px) { .fw-groups { grid-template-columns: minmax(0,1fr); } .fw-grp { grid-column: span 1 !important; } }
  .fw-topnudge { position: absolute; top: 50%; transform: translateY(-50%); z-index: 31; width: 30px; height: 30px; border-radius: 50%; border: 1px solid #E6DFD0; background: #FFFFFF; color: #0F2B25; font-size: 20px; line-height: 1; font-weight: 700; cursor: pointer; box-shadow: 0 6px 16px -8px rgba(15,43,37,0.55); display: grid; place-items: center; padding: 0 0 2px; }
  .fw-topnudge:hover { background: #F4EEE2; }
  @media (hover: none) { .fw-topnudge { display: none; } }
  .fw-topicons a .win { position: absolute; top: 2px; right: 4px; width: 18px; height: 18px; border-radius: 6px; display: none; align-items: center; justify-content: center; font-size: 12px; background: #12352D; color: #FFFFFF; cursor: pointer; }
  .fw-topicons a:hover .win { display: flex; }
  @media (hover: none) { .fw-topicons a .win { display: none !important; } }
  .fw-topicons a { position: relative; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 70px; padding: 7px 10px 8px; border-radius: 13px; text-decoration: none; color: #4A5752; font-size: 11.5px; font-weight: 700; white-space: nowrap; transition: background .18s, color .18s, transform .18s; }
  .fw-topicons a .ic { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; background: #F4EEE2; color: #0F2B25; transition: background .18s, color .18s, transform .18s; }
  .fw-topicons a:hover, .fw-topicons a:focus-visible { background: #FBF7EE; color: #0F2B25; outline: none; }
  .fw-topicons a:hover .ic { background: linear-gradient(160deg,#F3E4C2,#E5CE9C); transform: translateY(-2px); box-shadow: 0 6px 14px -8px rgba(154,107,34,0.7); }
  .fw-topicons a:active { transform: scale(0.95); }
  .fw-topicons a:active .ic { transform: translateY(0) scale(0.96); }
  .fw-topicons a .ic { box-shadow: 0 1px 0 rgba(255,255,255,0.8) inset, 0 2px 6px -4px rgba(15,43,37,0.4); }
  .fw-topicons a:focus-visible { box-shadow: 0 0 0 2px #C99A4E; }
  .fw-topicons a.on { background: linear-gradient(160deg,#1B4237,#0F2B25); color: #FFFFFF; box-shadow: 0 8px 18px -10px rgba(15,43,37,0.7); }
  .fw-topicons a.on .ic { background: rgba(217,181,111,0.18); color: #E8C27A; }
  .fw-topicons a.on::after { content: ""; position: absolute; bottom: 3px; left: 50%; width: 16px; height: 3px; margin-left: -8px; border-radius: 3px; background: #D9B56F; }
  .fw-topicons a.grp { margin-left: 10px; }
  .fw-topicons a.grp::before { content: ""; position: absolute; left: -6px; top: 22%; height: 56%; width: 1px; background: #E6DFD0; }
  @media (max-width: 760px) { .fw-topicons { position: static; margin: 8px 10px 0; border-radius: 16px; padding: 4px; box-shadow: none; } .fw-topicons a { min-width: 58px; padding: 5px 4px 6px; font-size: 10.5px; gap: 3px; } .fw-topicons a .ic { width: 28px; height: 28px; border-radius: 9px; } .fw-topicons a.on::after { bottom: 2px; } }
  @media (prefers-reduced-motion: reduce) { .fw-topicons a, .fw-topicons a .ic { transition: none; } }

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
  .fw-tabs a.on { color: #0F2B25; font-weight: 800; }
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

// A client given view-only access sees reports and documents, never the tools that record or change entries
const VIEW_ONLY_ICONS = ["/finance/books", "/finance/journals", "/finance/ledger", "/finance/receivables", "/finance/payables", "/finance/reports?tab=trial_balance", "/finance/reports?tab=profit_loss", "/finance/reports?tab=balance_sheet", "/finance/gst/returns", "/finance/shelf", "/finance/audit360", "/finance/help"];
const WRITE_PAGES = ["/finance/chat-book", "/finance/inbox", "/finance/sales/new", "/finance/purchases/new", "/finance/journals/new", "/finance/tally", "/finance/settings", "/finance/team", "/finance/clients", "/finance/banking/import", "/finance/opening-balances", "/finance/fy", "/finance/integrations", "/finance/portals", "/finance/whatsapp", "/finance/payment", "/finance/expenses", "/finance/credit-note", "/finance/debit-note"];
const UNGUARDED = ["/finance/pricing", "/finance/setup", "/finance/admin", "/finance/help"];

// Home shows the sections grouped; spans are columns of a 12-column grid
const HOME_GROUPS = [
  { label: "Workspace", span: 3, items: ["/finance", "/finance/portfolio", "/finance/chat-book", "/finance/inbox"] },
  { label: "Transactions", span: 4, items: ["/finance/sales/new", "/finance/purchases/new", "/finance/receivables", "/finance/payables", "/finance/banking"] },
  { label: "Books", span: 2, items: ["/finance/books", "/finance/journals", "/finance/ledger"] },
  { label: "Reports", span: 3, items: ["/finance/reports?tab=trial_balance", "/finance/reports?tab=profit_loss", "/finance/reports?tab=balance_sheet", "/finance/cfo", "/finance/mis"] },
  { label: "Compliance", span: 2, items: ["/finance/gst/returns", "/finance/audit360"] },
  { label: "Reconciliations", span: 4, items: ["/finance/banking/reconcile", "/finance/gst/reconcile", "/finance/gst/itc", "/finance/audit"] },
  { label: "Inventory & files", span: 2, items: ["/finance/inventory", "/finance/shelf"] },
  { label: "Settings", span: 4, items: ["/finance/tally", "/finance/settings", "/finance/help", "#signout"] },
];
// Home-only shortcuts that are not in the one-line strip
const HOME_EXTRA = [
  { href: "/finance/mis", label: "MIS Report" },
  { href: "/finance/banking/reconcile", label: "Bank Recon" },
  { href: "/finance/gst/reconcile", label: "GSTR-1 / 3B vs Books" },
  { href: "/finance/gst/itc", label: "ITC vs 2B" },
  { href: "/finance/audit", label: "Analysis & Audit" },
  { href: "#signout", label: "Sign out" },
];
const TOP_ICONS = [
  { href: "/finance", label: "Home" },
  { href: "/finance/portfolio", label: "All businesses" },
  { href: "/finance/cfo", label: "Analysis" },
  { href: "/finance/chat-book", label: "FreBook AI" },
  { href: "/finance/inbox", label: "Smart Inbox" },
  { href: "/finance/sales/new", label: "Invoice" },
  { href: "/finance/purchases/new", label: "Bill" },
  { href: "/finance/books", label: "Books" },
  { href: "/finance/journals", label: "Journal" },
  { href: "/finance/ledger", label: "Ledger" },
  { href: "/finance/banking", label: "Banking" },
  { href: "/finance/receivables", label: "Receivables" },
  { href: "/finance/payables", label: "Payables" },
  { href: "/finance/reports?tab=trial_balance", label: "TB" },
  { href: "/finance/reports?tab=profit_loss", label: "P&L" },
  { href: "/finance/reports?tab=balance_sheet", label: "Balance Sheet" },
  { href: "/finance/gst/returns", label: "GST" },
  { href: "/finance/audit360", label: "Audit" },
  { href: "/finance/inventory", label: "Stock" },
  { href: "/finance/shelf", label: "Shelf" },
  { href: "/finance/tally", label: "Tally" },
  { href: "/finance/settings", label: "Settings" },
  { href: "/finance/help", label: "Help" },
];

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
  // Top icon bar wider than the screen: the mouse wheel scrolls it sideways, and ‹ › show when there's more
  // The bar element itself (set when it mounts), so the listeners attach once per bar — never on every render
  const [topEl, setTopEl] = useState<HTMLElement | null>(null);
  const topRef = useRef<HTMLElement | null>(null);
  topRef.current = topEl;
  const [topMore, setTopMore] = useState<{ l: boolean; r: boolean }>({ l: false, r: false });
  useEffect(() => {
    const el = topEl;
    if (!el) return;
    // Only when an arrow actually appears or goes — a new object every time re-rendered the layout without end
    const update = () => { const l = el.scrollLeft > 4, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 4; setTopMore(p => (p.l === l && p.r === r ? p : { l, r })); };
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;   // trackpads already scroll sideways
      e.preventDefault();
      el.scrollBy({ left: e.deltaY, behavior: "auto" });
    };
    // Hover-scroll: the pointer near either end glides the bar that way (faster nearer the edge); away from the ends it stops
    const EDGE = 90;
    let speed = 0, raf = 0;
    const tick = () => { if (!speed) { raf = 0; return; } el.scrollLeft += speed; raf = requestAnimationFrame(tick); };
    const onMove = (e: MouseEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left;
      speed = x < EDGE ? -Math.ceil(((EDGE - x) / EDGE) * 14) : x > r.width - EDGE ? Math.ceil(((x - (r.width - EDGE)) / EDGE) * 14) : 0;
      if (speed && !raf) raf = requestAnimationFrame(tick);
    };
    const onLeave = () => { speed = 0; };
    update();
    el.addEventListener("scroll", update, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("mousemove", onMove, { passive: true });
    el.addEventListener("mouseleave", onLeave, { passive: true });
    window.addEventListener("resize", update);
    return () => { speed = 0; cancelAnimationFrame(raf); el.removeEventListener("scroll", update); el.removeEventListener("wheel", onWheel); el.removeEventListener("mousemove", onMove); el.removeEventListener("mouseleave", onLeave); window.removeEventListener("resize", update); };
  }, [topEl]);
  const nudgeTop = (dir: 1 | -1) => topRef.current?.scrollBy({ left: dir * Math.max(240, (topRef.current?.clientWidth ?? 600) * 0.6), behavior: "smooth" });
  // Collapsed menu opens while the pointer is over it (desktop), and closes when it leaves
  const [peek, setPeek] = useState(false);
  const [showModules, setShowModules] = useState(false);
  const [mobTools, setMobTools] = useState(false);
  // Workspace panel minimised to one slim row — remembered, so it stays that way on every page and visit
  const [wsMin, setWsMin] = useState(false);
  useEffect(() => { try { setWsMin(localStorage.getItem("fw-ws-min") === "1"); } catch { /* */ } }, []);
  // Workspace items open as FreBook windows (minimise / maximise / close) on a computer; Ctrl/⌘-click or a phone opens the page itself
  const asWindow = (e: React.MouseEvent, href: string) => href !== "/finance" && !e.ctrlKey && !e.metaKey && typeof window !== "undefined" && window.innerWidth >= 760;
  const toggleWs = () => setWsMin(v => { try { localStorage.setItem("fw-ws-min", v ? "0" : "1"); } catch { /* */ } return !v; });
  // Gold portal: clicking a tab ripples gold where you clicked; the page that opens grows out of that point
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || !a.closest(".fw-topicons, .fw-side, .fw-wtile, .fw-qchip, .fw-tabs, .fw-back, .fw-groups, .fw-qbig")) return;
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
  useEffect(() => { try { setShowModules(localStorage.getItem("fw-home-modules") === "1"); } catch { /* */ } }, []);
  const toggleModules = () => setShowModules(v => { try { localStorage.setItem("fw-home-modules", v ? "0" : "1"); } catch { /* */ } return !v; });
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const slim = collapsed && !peek;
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
    const hrefs = Array.from(new Set([...TOP_ICONS.map(t => t.href), ...FINANCE_NAV.flatMap(g => g.items.map(it => it.href))].map(h => h.split("?")[0])));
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
      <aside className="fw-side"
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
          {topMore.l && pathname !== "/finance" && <button type="button" className="fw-topnudge" aria-label="Scroll the menu left" onClick={() => nudgeTop(-1)} style={{ left: 22 }}>‹</button>}
          {topMore.r && pathname !== "/finance" && <button type="button" className="fw-topnudge" aria-label="Scroll the menu right" onClick={() => nudgeTop(1)} style={{ right: 22 }}>›</button>}
          {/* Home: the sections grouped into panels (other pages keep the one-line strip) */}
          {pathname === "/finance" && !viewOnly ? (
            <>
            {/* Home header: title + the two main actions, Workspace and Settings cards, then the special features.
                On a phone all of it waits behind "More tools" — the composer and the bottom bar cover the everyday things. */}
            <button type="button" className="fw-mtools" aria-expanded={mobTools} onClick={() => setMobTools(v => !v)}>
              <span aria-hidden="true">{mobTools ? "−" : "＋"}</span>{mobTools ? "Hide tools" : "More tools · Workspace, reports, settings"}
            </button>
            <div className={"fw-homebits" + (mobTools ? " open" : "")}>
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
            <div className="fw-hrow">
              <div className={"fw-work" + (wsMin ? " mini" : "")}>
                <div className="fw-whead"><span>Start here</span><b>Workspace</b>
                  <button type="button" className="fw-wmin" onClick={toggleWs} aria-expanded={!wsMin} title={wsMin ? "Show the full Workspace" : "Minimise the Workspace to one row"}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={wsMin ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} /></svg>{wsMin ? "Expand" : "Minimise"}
                  </button>
                </div>
                <div className="fw-wgrid">
                  {([["/finance", "Home", "Today at a glance"], ["/finance/portfolio", "All businesses", "Switch or compare"], ["/finance/chat-book", "FreBook AI", "Ask your books"], ["/finance/inbox", "Smart Inbox", "Drop bills, statements"], ["/finance/banking", "Banking", "Bank & loan statements"], ["/finance/trade?tab=sales", "Sales", "Invoices & sales sheets"], ["/finance/trade?tab=purchases", "Purchases & Expenses", "Bills & expense sheets"], ["/finance/books", "Books", "Every entry, Tally push"], ["/finance/journals", "Journal", "Vouchers & new entry"], ["/finance/reports?tab=balance_sheet", "Financial Statements", "P&L, Balance Sheet"]] as const).map(([href, label, sub]) => (
                    <Link key={href} href={href} className={"fw-wtile" + (href === "/finance" ? " on" : "")} title={`${label} — ${sub}`} onClick={e => { if (asWindow(e, href)) { e.preventDefault(); openInWindow(href, label); } }}>
                      {href !== "/finance" && <span className="win" role="button" tabIndex={-1} title={`Open ${label} as a full page`} aria-label={`Open ${label} as a full page`} onClick={e => { e.preventDefault(); e.stopPropagation(); window.location.href = href; }}>↗</span>}
                      <span className="ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(href)} /></svg></span>
                      <span className="tx"><b>{label}</b><small>{sub}</small></span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
            <div className="fw-quick">
              {[
                ["Smart Inbox", "/finance/inbox"], ["Bank Recon", "/finance/banking/reconcile"], ["GSTR vs Books", "/finance/gst/reconcile"],
                ["ITC vs 2B", "/finance/gst/itc"], ["360° Audit", "/finance/audit360"], ["CFO Analysis", "/finance/cfo"],
                ["Financial Statements", "/finance/reports?tab=balance_sheet"], ["MIS", "/finance/mis"], ["Shelf", "/finance/shelf"], ["History", "/finance/history"],
              ].filter(([, h]) => india || !h.startsWith("/finance/gst")).map(([label, href]) => (
                <Link key={href} href={href} className="fw-qchip" onClick={e => { if (asWindow(e, href)) { e.preventDefault(); openInWindow(href, label); } }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(href.split("?")[0])} /></svg>{label}</Link>
              ))}
            </div>
            </div>
            <style>{`
              .fw-mtools{display:none}
              @media (max-width:760px){
                .fw-homebits{display:none}.fw-homebits.open{display:block;padding-bottom:8px}
                .fw-mtools{display:flex;align-items:center;justify-content:center;gap:8px;margin:12px 14px 0;width:calc(100% - 28px);height:44px;border-radius:14px;border:1px dashed #D9C79A;background:#FFFBF1;color:#0B2C25;font:inherit;font-size:14.5px;font-weight:700;cursor:pointer}
                .fw-mtools span{color:#9A6B22;font-size:18px}
                .fw-homebits .fw-hhead>div:first-child{display:none}
              }
              .fw-hhead{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:18px 22px 0}
              .fw-hrow{display:flex;gap:14px;flex-wrap:wrap;margin:16px 22px 0}
              .fw-work{flex:1 1 100%;display:flex;flex-direction:column;gap:12px;padding:16px 18px 18px;border-radius:24px;background:linear-gradient(145deg,#FFFBF1,#F6EAD0);border:1px solid #EFE2C4;box-shadow:0 14px 30px -24px rgba(11,44,37,.35)}
        .fw-whead{display:flex;align-items:baseline;gap:12px}
        .fw-whead span{font-size:11px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#9A6B22}
        .fw-whead b{font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:22px;color:#0B2C25}
        .fw-wgrid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
        .fw-wtile{display:flex;align-items:center;gap:12px;padding:12px 14px;min-height:64px;transition:transform .15s,border-color .15s,box-shadow .15s;border-radius:16px;background:#FFFFFF;border:1px solid #EFE2C4;text-decoration:none;color:#0B2C25;min-width:0}
        .fw-wtile .tx{min-width:0;flex:1}
        .fw-wtile b{display:block;font-size:14.5px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .fw-wtile small{display:block;font-size:12px;color:#5E6B66;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
        .fw-wtile .ic{width:40px;height:40px;border-radius:12px;background:#0B2C25;color:#E9C27A;display:grid;place-items:center;flex:none}
        .fw-wtile.on{background:#0B2C25;color:#FFFFFF;border-color:#0B2C25}.fw-wtile.on small{color:#B9D0C7}.fw-wtile.on .ic{background:#E9C27A;color:#0B2C25}
        .fw-wtile:hover{border-color:#E9C27A;box-shadow:0 12px 22px -18px rgba(11,44,37,.6)}
        .fw-hact{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
        .fw-setc{display:flex;align-items:center;gap:6px;padding:5px 6px 5px 6px;border-radius:999px;background:#0B2C25;box-shadow:0 12px 24px -18px rgba(6,26,22,.8)}
        .fw-tpill{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 12px;border-radius:999px;color:#E9EEEC;font-size:12.5px;font-weight:700;text-decoration:none;white-space:nowrap}
        .fw-tpill i{width:8px;height:8px;border-radius:50%}
        .fw-tpill:hover,.fw-ibtn:hover{background:rgba(255,255,255,.1)}
        .fw-ibtn{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#E9C27A;text-decoration:none}
        .fw-wtile:focus-visible,.fw-ibtn:focus-visible,.fw-tpill:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        .fw-wtile{position:relative}
        .fw-wtile .win{position:absolute;top:5px;right:6px;width:24px;height:24px;border-radius:8px;display:grid;place-items:center;font-size:13px;color:#9A6B22;background:#FFF6E2;opacity:0;transition:opacity .15s;cursor:pointer}
        .fw-wtile:hover .win{opacity:1}.fw-wtile .win:hover{background:#E9C27A;color:#0B2C25}
        .fw-wtile.on .win{display:none}
        @media (hover:none){.fw-wtile .win{opacity:.85}}
        .fw-wmin{margin-left:auto;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;border:1px solid #E6D6AE;background:#FFFFFF;color:#0B2C25;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
        .fw-wmin:hover{border-color:#C9A24A}.fw-wmin:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        .fw-work.mini{padding:10px 14px;gap:8px}
        .fw-work.mini .fw-whead b{font-size:17px}
        .fw-work.mini .fw-wgrid{display:flex;gap:8px;overflow-x:auto;scrollbar-width:thin;padding-bottom:2px}
        .fw-work.mini .fw-wtile{flex:none;flex-direction:row;align-items:center;min-height:0;gap:8px;padding:5px 14px 5px 5px;border-radius:999px}
        .fw-work.mini .fw-wtile .ic{width:30px;height:30px;border-radius:50%}
        .fw-work.mini .fw-wtile small,.fw-work.mini .fw-wtile .win{display:none}
        .fw-work.mini .fw-wtile b{font-size:13px;white-space:nowrap}
              .fw-quick{display:flex;gap:10px;flex-wrap:wrap;margin:16px 22px 0}
              .fw-qbig{display:inline-flex;align-items:center;gap:10px;height:46px;padding:0 20px 0 8px;border-radius:999px;font-weight:800;font-size:15px;text-decoration:none;box-shadow:0 10px 22px -16px rgba(15,43,37,.7);transition:transform .15s}
              .fw-qbig:hover{transform:translateY(-2px)}
              .fw-qic{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:16px;font-weight:800}
              .fw-qchip{display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 16px;border-radius:999px;border:1px solid #E6DFD0;background:#FFFFFF;color:#0B2C25;font-size:14px;font-weight:600;text-decoration:none;white-space:nowrap}
              .fw-qchip svg{color:#9A6B22}.fw-qchip:hover{border-color:#E9C27A;background:#FFFBF1}
              .fw-wtile:hover{transform:translateY(-2px)}
              
              @media (max-width:1180px){.fw-wtile{flex-direction:column;align-items:flex-start;gap:8px;padding:12px}.fw-wtile small{display:none}.fw-wtile b{white-space:normal;font-size:13.5px}}
              @media (max-width:860px){.fw-wgrid{grid-template-columns:repeat(3,minmax(0,1fr))}}
              @media (max-width:760px){.fw-hhead,.fw-hrow,.fw-quick{margin-left:14px;margin-right:14px}.fw-work{padding:12px}.fw-wgrid{grid-template-columns:repeat(2,minmax(0,1fr))}.fw-wtile{flex-direction:row;align-items:center}.fw-wtile small{display:block}.fw-hact{justify-content:flex-start}}
            `}</style>

            </>
          ) : (
          <nav ref={setTopEl} className="fw-topicons" aria-label="Main sections">
            {(viewOnly ? [{ href: "/finance/client", label: "Home" }, ...TOP_ICONS.filter(t => VIEW_ONLY_ICONS.includes(t.href))] : TOP_ICONS).filter(t => india || !t.href.startsWith("/finance/gst")).map(t => {
              const on = t.href.includes("?") ? pathname + search === t.href : t.href === "/finance" ? pathname === "/finance" : pathname.startsWith(t.href);
              return (
                <Link key={t.href} href={t.href} onClick={e => { if (e.shiftKey) { e.preventDefault(); openInWindow(t.href, t.label); } }} className={[on ? "on" : "", ["/finance/books", "/finance/reports?tab=trial_balance", "/finance/gst/returns"].includes(t.href) ? "grp" : ""].join(" ").trim() || undefined} title={t.label} aria-current={on ? "page" : undefined}>
                  <span className="ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(t.href)} /></svg></span>
                  <span>{t.label}</span>
                  <span className="win" role="button" tabIndex={-1} title={`Open ${t.label} in a window (or Shift+click)`} aria-label={`Open ${t.label} in a window`}
                    onClick={e => { e.preventDefault(); e.stopPropagation(); openInWindow(t.href, t.label); }}>⧉</span>
                </Link>
              );
            })}
            {/* Sign out — the side menu is hidden on phones, so it lives here too */}
            <a href="/login" className="grp" title="Sign out" onClick={async e => { e.preventDefault(); if (!window.confirm("Sign out of FreBook on this device?")) return; await supabase.auth.signOut(); window.location.href = "/login"; }}>
              <span className="ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H4" /></svg></span>
              <span>Sign out</span>
            </a>
          </nav>
          )}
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
        {pathname === "/finance" && !viewOnly && (
          <section aria-label="Modules" style={{ margin: "8px 0 28px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "0 22px" }}>
              <h2 style={{ margin: 0, fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 24, fontWeight: 700, color: "#0B2C25" }}>Modules</h2>
              <button type="button" onClick={toggleModules} aria-expanded={showModules} style={{ height: 34, padding: "0 16px", borderRadius: 999, border: "1px solid #E6DFD0", background: "#FFFFFF", color: "#12352D", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>{showModules ? "Hide modules" : "Show modules"}</button>
            </div>
            {showModules && <nav className="fw-groups" aria-label="Main sections">
              {HOME_GROUPS.map(g => ({ ...g, items: g.items.filter(h => india || !h.startsWith("/finance/gst")).map(h => [...TOP_ICONS, ...HOME_EXTRA].find(t => t.href === h)!).filter(Boolean) })).filter(g => g.items.length).map(g => (
                <section key={g.label} className="fw-grp" style={{ gridColumn: `span ${g.span}` }}>
                  <div className="fw-grp-h">{g.label}</div>
                  <div className="fw-grp-row">
                    {g.items.map(t => {
                      const on = t.href === "/finance" ? pathname === "/finance" : pathname.startsWith(t.href);
                      return (
                        <Link key={t.href} href={t.href === "#signout" ? "/login" : t.href} prefetch={t.href === "#signout" ? false : undefined} onClick={async e => { if (t.href === "#signout") { e.preventDefault(); if (!window.confirm("Sign out of FreBook on this device?")) return; await supabase.auth.signOut(); window.location.href = "/login"; return; } if (e.shiftKey) { e.preventDefault(); openInWindow(t.href, t.label); } }} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
                          <span className="ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(t.href)} /></svg></span>
                          <span>{t.href === "/finance/chat-book" ? "FreBook AI" : t.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
            </nav>}
          </section>
        )}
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
          { href: "/finance/reports?tab=profit_loss", label: "Reports", d: "M4 20V10M10 20V4M16 20v-7" },
        ].map(t => t.label ? (
          <Link key={t.label} href={t.href} className={pathname === t.href.split("?")[0] ? "on" : ""}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>{t.label}
          </Link>
        ) : (
          <Link key="new" href={t.href} aria-label="New entry" className="plus">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d={t.d} /></svg>
          </Link>
        ))}
      </nav>
    </div>
  );
}

