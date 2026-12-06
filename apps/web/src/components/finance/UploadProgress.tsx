"use client";
// Progress for bulk uploads (bank statements, sales / purchase sheets, bills): the stage, an animated bar with % and
// "N of M", the steps (done / now / next) and the time taken. Without a total it shows a moving "working" bar.
import { useEffect, useState } from "react";

export type ProgressProps = {
  title: string;                 // what is happening now, e.g. "Posting entries"
  done?: number; total?: number; // counts, when known
  pct?: number;                  // or a percentage, when that's what we have
  steps?: string[]; step?: number;   // e.g. ["Read file", "Check", "Post"], and the index of the current one
  note?: string;                 // a line under the bar
  dark?: boolean;                // on a dark background
};

const fmtTime = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`);

export default function UploadProgress({ title, done, total, pct, steps, step = 0, note, dark }: ProgressProps) {
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs(s => s + 1), 1000); return () => clearInterval(t); }, []);
  const known = typeof pct === "number" || (typeof done === "number" && !!total);
  const p = Math.max(0, Math.min(100, Math.round(typeof pct === "number" ? pct : total ? ((done ?? 0) / total) * 100 : 0)));
  const ink = dark ? "#FFFFFF" : "#10241F", muted = dark ? "#C9D3CE" : "#5E6B66";

  return (
    <div className={"up" + (dark ? " dark" : "")} role="status" aria-live="polite" aria-label={`${title}${known ? ` — ${p}%` : ""}`}>
      <style>{`
        .up{width:100%;display:flex;flex-direction:column;gap:10px;padding:16px 18px;border-radius:18px;background:#FFFDF8;border:1px solid #EAE1CF;box-shadow:0 18px 40px -30px rgba(15,43,37,.55);text-align:left}
        .up.dark{background:rgba(255,255,255,.06);border-color:rgba(233,199,126,.3);box-shadow:none}
        .up-top{display:flex;align-items:center;gap:12px}
        .up-spin{flex:none;width:34px;height:34px;border-radius:50%;border:3px solid rgba(201,162,74,.25);border-top-color:#C9A24A;animation:upSpin 0.9s linear infinite}
        .up-t{flex:1;min-width:0}
        .up-t b{display:block;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:17px;line-height:1.25}
        .up-t small{display:block;font-size:12.5px;margin-top:2px}
        .up-pct{font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:26px;font-variant-numeric:tabular-nums}
        .up-bar{position:relative;height:10px;border-radius:99px;background:rgba(18,53,45,.08);overflow:hidden}
        .up.dark .up-bar{background:rgba(255,255,255,.1)}
        .up-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:99px;background:linear-gradient(90deg,#12352D,#0B7A55 55%,#C9A24A);transition:width .5s cubic-bezier(.22,1,.36,1);overflow:hidden}
        .up-bar i::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(-45deg,rgba(255,255,255,.22) 0 8px,transparent 8px 16px);background-size:22px 22px;animation:upStripe .8s linear infinite}
        .up-bar.ind i{width:38%!important;animation:upSlide 1.3s ease-in-out infinite}
        .up-steps{display:flex;gap:6px;flex-wrap:wrap}
        .up-step{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid #EAE1CF;color:#8A938F;background:#FFFFFF}
        .up.dark .up-step{background:transparent;border-color:rgba(255,255,255,.18);color:#8FA39B}
        .up-step.done{background:#E2F4EC;border-color:#BFE3D1;color:#0B7A55}
        .up.dark .up-step.done{background:rgba(91,211,155,.15);border-color:rgba(91,211,155,.35);color:#9FE3C4}
        .up-step.now{background:#12352D;border-color:#12352D;color:#F6EFE2}
        .up.dark .up-step.now{background:#E9C27A;border-color:#E9C27A;color:#12352D}
        @keyframes upSpin{to{transform:rotate(360deg)}}
        @keyframes upStripe{to{background-position:22px 0}}
        @keyframes upSlide{0%{left:-38%}100%{left:100%}}
        @media (prefers-reduced-motion:reduce){.up-spin,.up-bar i::after,.up-bar.ind i{animation:none}.up-bar.ind i{left:0;width:100%!important;opacity:.4}}
      `}</style>
      <div className="up-top">
        <span className="up-spin" aria-hidden="true" />
        <div className="up-t" style={{ color: ink }}>
          <b>{title}</b>
          <small style={{ color: muted }}>{typeof done === "number" && total ? `${done.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}` : "Working…"} · {fmtTime(secs)}</small>
        </div>
        {known && <span className="up-pct" style={{ color: ink }}>{p}%</span>}
      </div>
      <div className={"up-bar" + (known ? "" : " ind")}><i style={{ width: `${Math.max(p, known ? 3 : 0)}%` }} /></div>
      {steps?.length ? (
        <div className="up-steps">
          {steps.map((s, i) => <span key={s} className={"up-step" + (i < step ? " done" : i === step ? " now" : "")}>{i < step ? "✓" : i + 1} {s}</span>)}
        </div>
      ) : null}
      {note && <div style={{ fontSize: 12.5, color: muted }}>{note}</div>}
    </div>
  );
}
