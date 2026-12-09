"use client";
// "Recently opened": the last pages this person visited in FreBook (kept on this device, per user). It replaces the long
// top icon bar — the sidebar is the one main navigation; this strip is only a quick way back.
import Link from "next/link";
import { navIconPath } from "@/lib/navIcons";

export type RecentPage = { href: string; label: string };
const key = (userId: string) => `fw_recent:${userId || "anon"}`;

export function readRecent(userId: string): RecentPage[] {
  try { const v = JSON.parse(localStorage.getItem(key(userId)) ?? "[]"); return Array.isArray(v) ? v.filter(x => x && typeof x.href === "string" && typeof x.label === "string") : []; }
  catch { return []; }
}
/** Puts a page at the front of the list (one entry per page), keeping the last few. */
export function rememberRecent(userId: string, page: RecentPage, keep = 7): RecentPage[] {
  const list = [page, ...readRecent(userId).filter(p => p.href !== page.href)].slice(0, keep);
  try { localStorage.setItem(key(userId), JSON.stringify(list)); } catch { /* private mode: the strip just stays short */ }
  return list;
}

export default function RecentStrip({ pages, current }: { pages: RecentPage[]; current: string }) {
  const shown = pages.filter(p => p.href !== current).slice(0, 6);
  if (!shown.length) return null;
  return (
    <nav className="fw-recent" aria-label="Recently opened">
      <style>{`
        .fw-recent{display:flex;align-items:center;gap:8px;margin:10px 22px 0;overflow-x:auto;scrollbar-width:none}
        .fw-recent::-webkit-scrollbar{display:none}
        .fw-recent>span{flex:none;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6B5A2E}
        .fw-recent a{flex:none;display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 13px 0 10px;border-radius:999px;border:1px solid #E6DFD0;background:#FFFDF8;color:#12352D;font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap}
        .fw-recent a svg{color:#865C1B}
        .fw-recent a:hover{border-color:#E9C27A;background:#FFFFFF}
        .fw-recent a:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        @media (max-width:760px),(pointer:coarse){.fw-recent{margin:8px 14px 0}.fw-recent a{height:40px}}
      `}</style>
      <span>Recently opened</span>
      {shown.map(p => (
        <Link key={p.href} href={p.href} title={p.label}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navIconPath(p.href.split("?")[0])} /></svg>
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
