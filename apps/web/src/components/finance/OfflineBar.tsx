"use client";
// Offline mode: registers the service worker (pages and data saved while online), shows when the screen is a saved
// copy, and posts entries made offline as soon as the internet is back.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { FINANCE_NAV } from "@/lib/financeNav";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { queuedEntries, syncQueued, discardQueued, retryQueued, QUEUE_EVENT, type QueuedEntry } from "@/lib/offlineQueue";

const ago = (t: number) => {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

export default function OfflineBar() {
  const [online, setOnline] = useState(true);
  const [savedAt, setSavedAt] = useState(0);
  const [queue, setQueue] = useState<QueuedEntry[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    if ("serviceWorker" in navigator && window.self === window.top && location.hostname !== "localhost") {
      navigator.serviceWorker.register("/sw.js").catch(() => null);
      // Once a day (and after each update) while online: save every FreBook page so any tab opens offline
      navigator.serviceWorker.ready.then(reg => {
        const stamp = `${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"}|${new Date().toDateString()}`;
        if (!navigator.onLine || localStorage.getItem("fb-warm-at") === stamp) return;
        const urls = [...new Set(["/finance", "/finance/journals/new", ...FINANCE_NAV.flatMap(g => g.items.map(i => i.href))])];
        setTimeout(() => { reg.active?.postMessage({ type: "fb-warm", urls }); localStorage.setItem("fb-warm-at", stamp); }, 8000);
        // And this year's reports for the open business, read exactly as the Reports page reads them (so the saved copy matches)
        setTimeout(async () => {
          try {
            const { data } = await supabase.auth.getSession();
            const uid = data.session?.user.id; if (!uid) return;
            const biz = (readActiveBusiness(uid) ?? "").replace(/﻿/g, "").trim(); if (!biz) return;
            await supabase.from("fw_fin_businesses").select("name,business_type").eq("id", biz).maybeSingle();
            const { data: fys } = await supabase.from("fw_fin_financial_years").select("id,label,is_current,start_date,end_date").eq("business_id", biz).order("start_date", { ascending: false });
            const today = new Date().toISOString().slice(0, 10);
            const fy = ((fys ?? []) as { id: string; start_date: string; end_date: string }[]).find(f => f.start_date <= today && f.end_date >= today);
            if (fy) await fetch(`/api/finance/reports?business_id=${biz}&fy_id=${fy.id}&from=${fy.start_date}&to=${fy.end_date}&report=all`);
          } catch { /* best effort */ }
        }, 20000);
      }).catch(() => null);
      navigator.serviceWorker.addEventListener("message", e => { if (e.data?.type === "fb-offline-served") setSavedAt(a => Math.max(a, Number(e.data.at) || 0)); });
    }
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setUserId(s?.user.id ?? null);
      // Signed out: saved pages and data are removed from this device
      if (ev === "SIGNED_OUT") navigator.serviceWorker?.controller?.postMessage({ type: "fb-clear" });
    });
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    // Offline, a tab switch can't fetch the next page in the background: open it as a full page from the saved copy
    const onClick = (e: MouseEvent) => {
      if (navigator.onLine || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault(); e.stopPropagation();
      location.assign(url.href);
    };
    document.addEventListener("click", onClick, true);
    const refresh = () => setQueue(queuedEntries());
    const on = () => { setOnline(true); setSavedAt(0); };
    const off = () => setOnline(false);
    refresh();
    window.addEventListener("online", on); window.addEventListener("offline", off);
    window.addEventListener(QUEUE_EVENT, refresh); window.addEventListener("storage", refresh);
    return () => { document.removeEventListener("click", onClick, true); sub.subscription.unsubscribe(); window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener(QUEUE_EVENT, refresh); window.removeEventListener("storage", refresh); };
  }, []);

  const mine = queue.filter(q => !q.user_id || q.user_id === userId);
  const waiting = mine.filter(q => !q.error), rejected = mine.filter(q => q.error);

  // Back online (or opened with entries waiting): post them
  useEffect(() => {
    if (!online || !userId || !waiting.length) return;
    let live = true;
    const t = setTimeout(async () => {
      setNote(`Posting ${waiting.length} entr${waiting.length === 1 ? "y" : "ies"} made offline…`);
      const r = await syncQueued(userId);
      if (!live) return;
      setNote(r.posted || r.failed ? `${r.posted ? `✓ Posted ${r.posted} entr${r.posted === 1 ? "y" : "ies"} made offline.` : ""}${r.failed ? ` ${r.failed} couldn't be posted — see below.` : ""}` : "");
      if (r.posted) setTimeout(() => live && setNote(""), 8000);
    }, 1500);
    return () => { live = false; clearTimeout(t); };
  }, [online, userId, waiting.length]);

  if (online && !note && !rejected.length && !waiting.length) return null;
  const tone = !online ? { bg: "#3B3320", fg: "#FFF6DD" } : rejected.length ? { bg: "#7A2318", fg: "#FFFFFF" } : { bg: "#12352D", fg: "#FFFFFF" };
  const btn: React.CSSProperties = { border: "1px solid rgba(255,255,255,.45)", background: "transparent", color: "inherit", borderRadius: 8, padding: "3px 10px", fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" };

  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 14, zIndex: 7500, maxWidth: "min(720px, calc(100vw - 24px))", background: tone.bg, color: tone.fg, borderRadius: 14, padding: "10px 14px", boxShadow: "0 18px 40px -18px rgba(0,0,0,.55)", fontSize: 13.5, lineHeight: 1.45, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ flex: 1, minWidth: 220 }}>
          {!online
            ? <><b>You&apos;re offline.</b> {savedAt ? `Showing data saved ${ago(savedAt)}.` : "Pages you opened earlier still work."} New entries are kept on this device and posted when you&apos;re back. AI chat, bill reading and Tally need internet.</>
            : note || (rejected.length ? <b>{rejected.length} entr{rejected.length === 1 ? "y" : "ies"} made offline couldn&apos;t be posted.</b> : null)}
          {!online && waiting.length > 0 && <> <b>{waiting.length} waiting to sync.</b></>}
        </span>
        {mine.length > 0 && <button style={btn} onClick={() => setOpen(o => !o)}>{open ? "Hide" : "Show entries"}</button>}
      </div>
      {open && mine.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 220, overflowY: "auto" }}>
          {mine.map(q => (
            <div key={q.key} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: "rgba(255,255,255,.08)", borderRadius: 8, padding: "6px 8px" }}>
              <span style={{ flex: 1, minWidth: 200 }}>{q.label}{q.error ? <><br /><span style={{ opacity: 0.85 }}>⚠ {q.error}</span></> : <span style={{ opacity: 0.75 }}> · waiting</span>}</span>
              {q.error && <button style={btn} onClick={() => retryQueued(q.key)}>Try again</button>}
              <button style={btn} onClick={() => discardQueued(q.key)}>Discard</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
