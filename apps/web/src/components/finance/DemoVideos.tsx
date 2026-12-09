"use client";
// "Watch how" — FreBook's demo videos. Home shows them as a strip (can be hidden); Help shows them all, grouped by
// topic, and each topic's own videos beside its answers. A video plays in a window here, or opens on YouTube.
import { useEffect, useState } from "react";
import { DEMO_VIDEOS, TOPIC_LABEL, youtubeUrl, embedUrl, thumbUrl, type DemoVideo } from "@/lib/demoVideos";

const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";

/** Plays one video in a dark window over the page (Esc or the backdrop closes it) */
function Player({ v, onClose }: { v: DemoVideo; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={v.title} onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9800, background: "rgba(6,20,17,.78)", display: "grid", placeItems: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "min(960px, 100%)", background: "#0B2C25", borderRadius: 20, overflow: "hidden", boxShadow: "0 40px 90px -30px rgba(0,0,0,.8)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px 10px 18px", color: "#fff" }}>
          <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".18em", textTransform: "uppercase", color: "#E9C27A" }}>FreBook demo</span>
          <b style={{ flex: 1, fontFamily: SERIF, fontSize: 18, fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.title}</b>
          <a href={youtubeUrl(v.id)} target="_blank" rel="noopener noreferrer" style={{ color: "#E9C27A", fontSize: 13, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>Open on YouTube ↗</a>
          <button type="button" onClick={onClose} aria-label="Close video" style={{ width: 34, height: 34, borderRadius: 10, border: "none", background: "rgba(255,255,255,.1)", color: "#fff", fontSize: 18, cursor: "pointer" }}>×</button>
        </div>
        <div style={{ position: "relative", paddingTop: "56.25%", background: "#000" }}>
          <iframe src={embedUrl(v.id)} title={v.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none" }} />
        </div>
      </div>
    </div>
  );
}

function Card({ v, onPlay, compact }: { v: DemoVideo; onPlay: () => void; compact?: boolean }) {
  const [img, setImg] = useState(true);
  return (
    <button type="button" className={"dv-card" + (compact ? " sm" : "")} onClick={onPlay} title={`Watch: ${v.title}`}>
      <span className="dv-th">
        {/* Designed fallback behind the YouTube picture, so a missing thumbnail still looks right */}
        <span className="dv-fb"><span>{TOPIC_LABEL[v.topic]}</span><b>{v.title}</b></span>
        {img && <img src={thumbUrl(v.id)} alt="" loading="lazy" onError={() => setImg(false)} onLoad={e => { if ((e.target as HTMLImageElement).naturalWidth <= 120) setImg(false); }} />}
        <span className="dv-play" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
      </span>
      <span className="dv-tx"><b>{v.title}</b>{!compact && <small>{v.blurb}</small>}</span>
    </button>
  );
}

const CSS = `
  .dv{font-family:'Manrope',system-ui,sans-serif;color:#0B2C25}
  .dv-head{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
  .dv-head .eb{font-size: 12px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#865C1B}
  .dv-head h2{margin:0;font-family:${SERIF};font-size:22px;font-weight:700;color:#0B2C25}
  .dv-head p{margin:0;font-size:13.5px;color:#5E6B66}
  .dv-tog{margin-left:auto;height:30px;padding:0 12px;border-radius:999px;border:1px solid #E6D6AE;background:#fff;color:#0B2C25;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
  .dv-strip{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 10px;scroll-snap-type:x proximity;scrollbar-width:thin}
  .dv-strip .dv-card{flex:0 0 230px;scroll-snap-align:start}
  .dv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px}
  .dv-card{display:flex;flex-direction:column;gap:8px;padding:8px 8px 12px;border-radius:16px;border:1px solid #EFE2C4;background:#FFFFFF;cursor:pointer;text-align:left;font:inherit;color:inherit;transition:transform .15s,box-shadow .15s,border-color .15s}
  .dv-card:hover{transform:translateY(-2px);border-color:#E9C27A;box-shadow:0 16px 28px -22px rgba(11,44,37,.7)}
  .dv-card:focus-visible,.dv-tog:focus-visible,.dv-chip:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
  .dv-th{position:relative;display:block;aspect-ratio:16/9;border-radius:11px;overflow:hidden;background:linear-gradient(140deg,#12352D,#0B241F)}
  .dv-th img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .dv-fb{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;padding:12px;color:#fff}
  .dv-fb span{font-size: 12px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#E9C27A}
  .dv-fb b{font-family:${SERIF};font-size:18px;font-weight:400;line-height:1.15}
  .dv-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:rgba(233,194,122,.95);color:#0B2C25;box-shadow:0 8px 20px -6px rgba(0,0,0,.6);transition:transform .15s}
  .dv-play svg{margin-left:3px}
  .dv-card:hover .dv-play{transform:translate(-50%,-50%) scale(1.08)}
  .dv-tx{display:flex;flex-direction:column;gap:2px;padding:0 4px}
  .dv-tx b{font-size:14.5px;line-height:1.3}
  .dv-tx small{font-size:12.5px;color:#5E6B66;line-height:1.4}
  .dv-card.sm{padding:6px 6px 10px}.dv-card.sm .dv-tx b{font-size:13.5px}
  .dv-chips{display:flex;flex-wrap:wrap;gap:8px}
  .dv-chip{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 14px 0 6px;border-radius:999px;border:1px solid #E6DFD0;background:#FFFDF8;color:#0B2C25;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}
  .dv-chip i{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:#0B2C25;color:#E9C27A;font-style:normal}
  .dv-chip:hover{border-color:#E9C27A;background:#FFFBF1}
  .dv-grp{display:flex;flex-direction:column;gap:10px}
  .dv-gh{font-size: 12px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#865C1B;display:flex;align-items:center;gap:10px}
  .dv-gh::after{content:"";flex:1;height:1px;background:#E6DFD0}
  @media (prefers-reduced-motion:reduce){.dv-card,.dv-play{transition:none}.dv-card:hover{transform:none}}
`;

/** Home: one scrolling row of all demos, hidden on request (remembered) */
export function DemoStrip() {
  const [play, setPlay] = useState<DemoVideo | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(localStorage.getItem("fw-demos-hidden") === "1"); } catch { /* */ } }, []);
  const toggle = () => setHidden(h => { try { localStorage.setItem("fw-demos-hidden", h ? "0" : "1"); } catch { /* */ } return !h; });
  const list = [...DEMO_VIDEOS].sort((a, b) => a.order - b.order);
  return (
    <section className="dv" aria-label="FreBook demo videos" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <style>{CSS}</style>
      <div className="dv-head">
        <span className="eb">Watch how</span><h2>FreBook in {list.length} short videos</h2>
        {!hidden && <p>Start with “Getting started”, then the one for the job in hand.</p>}
        <button type="button" className="dv-tog" onClick={toggle} aria-expanded={!hidden}>{hidden ? "Show videos" : "Hide"}</button>
      </div>
      {!hidden && <div className="dv-strip">{list.map(v => <Card key={v.id} v={v} onPlay={() => setPlay(v)} compact />)}</div>}
      {play && <Player v={play} onClose={() => setPlay(null)} />}
    </section>
  );
}

/** Help: every demo, grouped by topic */
export function DemoLibrary() {
  const [play, setPlay] = useState<DemoVideo | null>(null);
  const topics = (Object.keys(TOPIC_LABEL) as DemoVideo["topic"][]).map(t => [t, DEMO_VIDEOS.filter(v => v.topic === t).sort((a, b) => a.order - b.order)] as const).filter(([, l]) => l.length);
  return (
    <section className="dv" id="videos" aria-label="Demo videos" style={{ display: "flex", flexDirection: "column", gap: 18, scrollMarginTop: 20 }}>
      <style>{CSS}</style>
      <div>
        <div style={{ fontSize: 13, letterSpacing: "0.24em", color: "#865C1B", fontFamily: SERIF }}>VIDEO GUIDES</div>
        <h2 style={{ margin: "6px 0 6px", fontFamily: SERIF, fontSize: 28, fontWeight: 400, fontStyle: "italic" }}>Watch it done, step by step</h2>
        <p style={{ margin: 0, color: "#5E6B66", fontSize: 15, fontFamily: SERIF }}>Short screen recordings of real FreBook work. Click one to play it here.</p>
      </div>
      {topics.map(([t, list]) => (
        <div key={t} className="dv-grp">
          <div className="dv-gh">{TOPIC_LABEL[t]}</div>
          <div className="dv-grid">{list.map(v => <Card key={v.id} v={v} onPlay={() => setPlay(v)} />)}</div>
        </div>
      ))}
      {play && <Player v={play} onClose={() => setPlay(null)} />}
    </section>
  );
}

/** Help topic: its own videos as small "▶ Watch" buttons under the topic's title */
export function TopicVideos({ topic }: { topic: string }) {
  const [play, setPlay] = useState<DemoVideo | null>(null);
  const list = DEMO_VIDEOS.filter(v => v.topic === topic).sort((a, b) => a.order - b.order);
  if (!list.length) return null;
  return (
    <div className="dv" style={{ marginTop: 14 }}>
      <style>{CSS}</style>
      <div className="dv-chips">
        {list.map(v => <button key={v.id} type="button" className="dv-chip" onClick={() => setPlay(v)}><i aria-hidden="true">▶</i>Watch: {v.title}</button>)}
      </div>
      {play && <Player v={play} onClose={() => setPlay(null)} />}
    </div>
  );
}
