"use client";
// Unsaved changes on a form: warns before the page is left — a link inside FreBook (Save as draft / Discard / Stay)
// or closing / reloading the tab (the browser's own "Leave site?" box).
import { useEffect, useRef, useState } from "react";

export default function UnsavedGuard({ enabled, what = "entry", onSaveDraft }: { enabled: boolean; what?: string; onSaveDraft?: () => Promise<unknown> | unknown }) {
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const on = useRef(enabled); on.current = enabled;

  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (!on.current) return; e.preventDefault(); e.returnValue = ""; };
    // Clicks on links inside the app: hold them and ask first
    const click = (e: MouseEvent) => {
      if (!on.current || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault(); e.stopPropagation();
      setNext(url.pathname + url.search + url.hash);
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, []);

  if (!next) return null;
  const go = () => { on.current = false; window.location.href = next; };
  const btn: React.CSSProperties = { height: 42, padding: "0 18px", borderRadius: 999, border: "1px solid #D9C79A", background: "#fff", color: "#10241F", fontWeight: 700, fontSize: 14.5, cursor: "pointer", fontFamily: "inherit" };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ug-t" onClick={() => !busy && setNext(null)} style={{ position: "fixed", inset: 0, zIndex: 9900, background: "rgba(6,20,17,.55)", display: "grid", placeItems: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "min(440px,100%)", background: "#FFFDF8", borderRadius: 20, padding: "22px 22px 18px", boxShadow: "0 30px 70px -30px rgba(0,0,0,.6)", fontFamily: "'Manrope',system-ui,sans-serif", color: "#10241F" }}>
        <h2 id="ug-t" style={{ margin: "0 0 6px", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 22, fontWeight: 400, fontStyle: "italic" }}>You have an unsaved {what}</h2>
        <p style={{ margin: "0 0 18px", color: "#5E6B66", fontSize: 14.5, lineHeight: 1.55 }}>If you leave now, what you typed is lost.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button type="button" style={btn} onClick={() => setNext(null)} disabled={busy} autoFocus>Stay</button>
          <button type="button" style={{ ...btn, color: "#B4321F", borderColor: "#F0CFC5" }} onClick={go} disabled={busy}>Discard</button>
          {onSaveDraft && <button type="button" style={{ ...btn, background: "#12352D", borderColor: "#12352D", color: "#F3D9A2" }} disabled={busy}
            onClick={async () => { setBusy(true); try { await onSaveDraft(); } finally { setBusy(false); setNext(null); } }}>{busy ? "Saving…" : "Save as draft"}</button>}
        </div>
      </div>
    </div>
  );
}
