"use client";
// AI credits on the dashboard: what's left (ring), used of allowance, trial or plan, when it resets, top-ups left —
// and "Add credits": top-up packs paid with Razorpay (credits never expire, added the moment payment is confirmed).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useActiveBusiness } from "@/lib/activeBusiness";
import { TOPUP_PACKS } from "@/lib/plans";

type Bal = { used: number; allowance: number; left: number; trial: boolean; topupLeft: number; granted: number; planCredits: number };
type Pack = { id: string; credits: number; price: number; label: string; badge?: string };
type Rzp = new (opts: Record<string, unknown>) => { open(): void };
const rzp = () => (window as unknown as { Razorpay?: Rzp }).Razorpay;

const n = (x: number) => Math.round(x).toLocaleString("en-IN");
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";

export default function CreditsCard() {
  const { businessId } = useActiveBusiness();
  const [bal, setBal] = useState<Bal | null>(null);
  const [plan, setPlan] = useState<string | null>(null);
  const [resets, setResets] = useState<string | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState("");

  const load = useCallback(async () => {
    if (!businessId) return;
    const r = await fetch(`/api/finance/credits?business_id=${encodeURIComponent(businessId)}`).catch(() => null);
    const d = await r?.json().catch(() => null);
    setLoaded(true);
    if (!r?.ok || !d) { setLoadErr(d?.error ?? "Couldn't load your balance just now."); return; }
    setLoadErr(d.balance ? "" : "Credit counting starts once the database update 2026-12-06_ai_credits.sql is run in Supabase — until then AI use isn't counted.");
    setBal(d.balance ?? null); setPlan(d.plan ?? null); setResets(d.resets_on ?? null); setPacks(d.packs ?? []); setReady(!!d.payments_ready);
  }, [businessId]);
  useEffect(() => { void load(); }, [load]);

  async function buy(pack: Pack) {
    if (!businessId) return;
    setBusy(pack.id); setMsg("");
    try {
      if (!rzp()) await new Promise<void>((res, rej) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => res(); s.onerror = () => rej(new Error("Couldn't load the payment window.")); document.head.appendChild(s); });
      const r = await fetch("/api/finance/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "order", business_id: businessId, pack: pack.id }) });
      const o = await r.json();
      if (!r.ok) throw new Error(o.error ?? "Couldn't start the payment.");
      const total = (o.amount_paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
      new (rzp()!)({
        key: o.key_id, order_id: o.order_id, amount: o.amount_paise, currency: "INR", name: "FreBook",
        description: `${n(pack.credits)} AI credits — ₹${total} incl. GST`, theme: { color: "#12352D" },
        handler: async (resp: Record<string, string>) => {
          const v = await fetch("/api/finance/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", business_id: businessId, ...resp }) });
          const d = await v.json().catch(() => ({}));
          if (!v.ok) { setMsg(d.error ?? "We couldn't confirm the payment."); return; }
          setMsg(`✓ ${n(d.added)} credits added.`); setOpen(false); void load();
        },
        modal: { ondismiss: () => setBusy(null) },
      }).open();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Payment failed."); }
    finally { setBusy(null); }
  }

  if (!businessId) return null;
  const known = !!bal;
  const bl: Bal = bal ?? { used: 0, allowance: 0, left: 0, trial: true, topupLeft: 0, granted: 0, planCredits: 0 };
  const pk: Pack[] = packs.length ? packs : (TOPUP_PACKS as unknown as Pack[]);
  const pct = bl.allowance ? Math.min(100, Math.round((bl.left / bl.allowance) * 100)) : 0;
  const tone = pct > 40 ? "#5BD39B" : pct > 15 ? "#E9C27A" : "#F3A58F";
  const label = bl.trial ? "Free trial credits" : `${plan ?? "Plan"} · this month`;

  return (
    <section id="credits" aria-label="AI credits" className="cc" style={{ scrollMarginTop: 90 }}>
      <style>{`
        .cc{position:relative;display:flex;align-items:center;gap:22px;flex-wrap:wrap;padding:20px 24px;border-radius:24px;color:#FFFFFF;background:radial-gradient(120% 140% at 100% 0%,#24584A 0%,#12352D 55%,#0C2620 100%);box-shadow:0 22px 46px -30px rgba(12,38,32,.9);overflow:hidden}
        .cc::after{content:"";position:absolute;right:-40px;top:-40px;width:180px;height:180px;border-radius:50%;background:radial-gradient(circle,rgba(233,199,126,.22),transparent 70%);pointer-events:none}
        .cc-ring{flex:none;width:92px;height:92px;border-radius:50%;display:grid;place-items:center}
        .cc-ring>div{width:74px;height:74px;border-radius:50%;background:#12352D;display:grid;place-items:center;text-align:center;line-height:1.05}
        .cc-ring b{font-family:${SERIF};font-size:20px}.cc-ring small{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#B9C8C2}
        .cc-main{flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:4px}
        .cc-eye{font-size:11.5px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#E9C27A}
        .cc-big{font-family:${SERIF};font-size:clamp(1.6rem,3vw,2.2rem);font-weight:700;line-height:1.1}
        .cc-big span{font-family:system-ui,sans-serif;font-size:14px;font-weight:500;color:#B9C8C2;margin-left:6px}
        .cc-sub{font-size:13px;color:#C9D3CE}
        .cc-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:6px;max-width:420px}.cc-bar i{display:block;height:100%;border-radius:99px}
        .cc-act{display:flex;gap:10px;flex-wrap:wrap;position:relative;z-index:1}
        .cc-btn{height:44px;padding:0 18px;border-radius:12px;border:none;background:linear-gradient(160deg,#F0D392,#C9A24A);color:#10241F;font-weight:900;font-size:14px;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:8px}
        .cc-ghost{height:44px;padding:0 16px;border-radius:12px;border:1px solid rgba(255,255,255,.28);background:transparent;color:#FFFFFF;font-weight:700;font-size:13.5px;text-decoration:none;display:inline-flex;align-items:center}
        .cc-btn:focus-visible,.cc-ghost:focus-visible,.cc-pack button:focus-visible{outline:3px solid #E9C27A;outline-offset:2px}
        .cc-scrim{position:fixed;inset:0;z-index:9000;background:rgba(10,24,20,.45);display:flex;align-items:center;justify-content:center;padding:16px}
        .cc-modal{width:100%;max-width:560px;background:#FBF8F1;color:#10241F;border-radius:22px;padding:22px;display:flex;flex-direction:column;gap:14px;box-shadow:0 30px 80px -30px rgba(0,0,0,.6)}
        .cc-modal h3{margin:0;font-family:${SERIF};font-size:22px}
        .cc-packs{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .cc-pack{position:relative;border:1px solid #E6DFD0;border-radius:18px;padding:18px 16px 16px;background:#FFFDF8;display:flex;flex-direction:column;gap:6px}
        .cc-pack.best{border:2px solid transparent;background:linear-gradient(#FFFDF8,#FBF4E4) padding-box,linear-gradient(140deg,#F0D392,#C9A24A) border-box}
        .cc-pack .tag{position:absolute;top:-10px;left:16px;font-size:10.5px;font-weight:900;letter-spacing:.06em;padding:3px 10px;border-radius:999px;background:#C9A24A;color:#10241F}
        .cc-pack b{font-family:${SERIF};font-size:28px}.cc-pack .pr{font-size:15px;font-weight:800}.cc-pack small{color:#5E6B66;font-size:12.5px}
        .cc-pack button{margin-top:8px;height:40px;border-radius:11px;border:none;background:#12352D;color:#F7EFD9;font-weight:800;cursor:pointer;font-family:inherit}
        .cc-uses{font-size:12.5px;color:#5E6B66;line-height:1.55;background:#F3ECDD;border-radius:12px;padding:10px 12px}
        @media (max-width:520px){.cc-packs{grid-template-columns:1fr}.cc{padding:18px}}
      `}</style>
      <div className="cc-ring" style={{ background: `conic-gradient(${tone} ${pct * 3.6}deg, rgba(255,255,255,.12) 0)` }} role="img" aria-label={`${pct}% of AI credits left`}>
        <div><span><b>{known ? `${pct}%` : "—"}</b><br /><small>left</small></span></div>
      </div>
      <div className="cc-main">
        <span className="cc-eye">✨ AI credits</span>
        <span className="cc-big">{known ? n(bl.left) : loaded ? "—" : "…"}{known && <span>left of {n(bl.allowance)}</span>}</span>
        {!known && <span className="cc-sub">{loaded ? loadErr : "Loading your balance…"}</span>}
        {known && <span className="cc-sub">{label} · {n(bl.used)} used{bl.topupLeft ? ` · ${n(bl.topupLeft)} top-up credits included` : ""}{resets ? ` · resets ${new Date(resets).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</span>}
        <div className="cc-bar" aria-hidden="true"><i style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${tone}, #E9C27A)` }} /></div>
        {msg && <span role="status" style={{ fontSize: 13, fontWeight: 700, color: msg.startsWith("✓") ? "#9FE3C4" : "#F3B8A6" }}>{msg}</span>}
      </div>
      <div className="cc-act">
        <button className="cc-btn" onClick={() => { setOpen(true); setMsg(""); }}>＋ Add credits</button>
        {bl.trial && <Link href="/finance/pricing" className="cc-ghost">See plans</Link>}
      </div>

      {open && (
        <div className="cc-scrim" onClick={() => !busy && setOpen(false)}>
          <div className="cc-modal" role="dialog" aria-modal="true" aria-label="Add AI credits" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h3 style={{ flex: 1 }}>Add AI credits</h3>
              <button onClick={() => setOpen(false)} aria-label="Close" style={{ border: "none", background: "none", fontSize: 22, cursor: "pointer", color: "#5E6B66" }}>×</button>
            </div>
            <span style={{ fontSize: 14, color: "#5E6B66" }}>Top-up credits never expire — they're used after your {bl.trial ? "trial" : "monthly"} credits. Prices + 18% GST.</span>
            <div className="cc-packs">
              {pk.map(p => (
                <div key={p.id} className={"cc-pack" + (p.badge ? " best" : "")}>
                  {p.badge && <span className="tag">{p.badge}</span>}
                  <small>{p.label}</small>
                  <b>{n(p.credits)}</b><small>AI credits</small>
                  <span className="pr">₹{n(p.price)} <small>+ GST · ₹{(p.price / p.credits * 100).toFixed(0)} per 100</small></span>
                  {ready
                    ? <button onClick={() => buy(p)} disabled={!!busy}>{busy === p.id ? "Opening payment…" : `Buy for ₹${n(p.price)}`}</button>
                    : <a href={`https://wa.me/919539028318?text=${encodeURIComponent(`Please add ${p.credits} AI credits (₹${p.price} + GST) to my FreBook account.`)}`} target="_blank" rel="noreferrer" style={{ marginTop: 8, height: 40, borderRadius: 11, background: "#12352D", color: "#F7EFD9", fontWeight: 800, display: "grid", placeItems: "center", textDecoration: "none" }}>Request on WhatsApp</a>}
                </div>
              ))}
            </div>
            <div className="cc-uses"><b>What uses credits:</b> a chat or WhatsApp entry, a question, a bill read or a voice note uses 1; an AI-read statement page uses 2. <b>Free:</b> Excel/CSV statements, sales &amp; purchase templates, invoices, manual entries and reports.</div>
            {msg && <span role="alert" style={{ fontSize: 13, fontWeight: 700, color: "#B4321F" }}>{msg}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
