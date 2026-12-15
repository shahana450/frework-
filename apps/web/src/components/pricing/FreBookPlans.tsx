"use client";
// FreBook plan cards, the credit-value ladder, a plan finder and the credits explainer — shared by the public
// pricing page and the in-app plans page, so both always show the same plans from lib/plans.ts.
import { useMemo, useState } from "react";
import { FREBOOK_PLANS_LIST, rupeesPer100Credits, creditSavingPct, recommendPlan, type Billing, type FreBookPlan } from "@/lib/plans";

export type PlanCta = { label: string; onClick: () => void; disabled?: boolean; current?: boolean; note?: string };

const fmt = (n: number) => n.toLocaleString("en-IN");
const PLANS = FREBOOK_PLANS_LIST;


const CSS = `
.fbp { --ink:#10201B; --muted:#5B6B64; --line:#E1E6E2; --paper:#F5F7F4; --card:#FFFFFF; --forest:#0F2B25; --forest2:#17392F; --green:#0B7A55; --greenSoft:#E2F4EC; --gold:#C9A24A; --goldSoft:#F7EED8;
  color: var(--ink); display: flex; flex-direction: column; gap: 28px; font-variant-numeric: tabular-nums; }
.fbp * { box-sizing: border-box; }
.fbp-serif { font-family: 'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif; }
.fbp-toggle { align-self: center; display: inline-flex; padding: 4px; border-radius: 999px; background: var(--card); border: 1px solid var(--line); box-shadow: 0 8px 24px -16px rgba(15,43,37,.4); }
.fbp-toggle button { height: 40px; padding: 0 20px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-weight: 800; font-size: 14px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.fbp-toggle button[aria-checked="true"] { background: var(--forest); color: #fff; }
.fbp-toggle button:focus-visible, .fbp-cta:focus-visible, .fbp-step button:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }
.fbp-chip { font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 999px; background: var(--greenSoft); color: var(--green); white-space: nowrap; }
.fbp-toggle button[aria-checked="true"] .fbp-chip { background: var(--gold); color: var(--forest); }

.fbp-grid { display: grid; gap: 14px; grid-template-columns: repeat(5, minmax(0,1fr)); align-items: stretch; }
/* 3 + 2 and 2 + 2 + 1 rows stay centred */
@media (max-width: 1180px) { .fbp-grid { grid-template-columns: repeat(6, minmax(0,1fr)); } .fbp-card { grid-column: span 2; } .fbp-card:nth-child(4) { grid-column: 2 / span 2; } }
@media (max-width: 760px) { .fbp-grid { grid-template-columns: repeat(4, minmax(0,1fr)); } .fbp-card, .fbp-card:nth-child(4) { grid-column: span 2; } .fbp-card:nth-child(5) { grid-column: 2 / span 2; } }
@media (max-width: 520px) { .fbp-grid { grid-template-columns: minmax(0,1fr); } .fbp-card, .fbp-card:nth-child(4), .fbp-card:nth-child(5) { grid-column: auto; } }
.fbp-card { position: relative; display: flex; flex-direction: column; gap: 14px; padding: 22px 18px 18px; border-radius: 22px; background: var(--card); border: 1px solid var(--line); transition: transform .18s, box-shadow .18s; }
.fbp-card:hover { transform: translateY(-4px); box-shadow: 0 24px 50px -30px rgba(15,43,37,.55); }
.fbp-card.pop { background: linear-gradient(165deg, var(--forest) 0%, var(--forest2) 100%); color: #fff; border-color: var(--forest); box-shadow: 0 30px 60px -30px rgba(15,43,37,.8); }
.fbp-card.best { border: 2px solid var(--gold); }
.fbp-ribbon { position: absolute; top: -12px; left: 50%; transform: translateX(-50%); padding: 4px 12px; border-radius: 999px; font-size: 10.5px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase; white-space: nowrap; background: var(--gold); color: var(--forest); }
.fbp-name { font-size: 12px; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: var(--green); }
.pop .fbp-name { color: var(--gold); }
.fbp-aud { font-size: 12.5px; color: var(--muted); margin-top: 3px; min-height: 18px; }
.pop .fbp-aud, .pop .fbp-sub { color: rgba(255,255,255,.68); }
.fbp-price { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; margin-top: 2px; }
.fbp-price b { font-size: 38px; line-height: 1; letter-spacing: -.02em; font-weight: 700; }
.fbp-price s { font-size: 15px; color: var(--muted); }
.fbp-price span { font-size: 12px; color: var(--muted); }
.pop .fbp-price span, .pop .fbp-price s { color: rgba(255,255,255,.6); }
.fbp-sub { font-size: 12px; font-weight: 700; color: var(--green); min-height: 16px; }
.fbp-sub.ref { color: #8A5A00; }
.pop .fbp-sub.save { color: #9FE3C4; }
.fbp-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.fbp-stat { border-radius: 14px; padding: 10px 10px 8px; background: var(--paper); }
.pop .fbp-stat { background: rgba(255,255,255,.08); }
.fbp-stat b { display: block; font-size: 20px; font-weight: 900; letter-spacing: -.02em; }
.fbp-stat small { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.pop .fbp-stat small { color: rgba(255,255,255,.6); }
.fbp-value { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--muted); padding-top: 2px; }
.pop .fbp-value { color: rgba(255,255,255,.7); }
.fbp-save { font-size: 11px; font-weight: 900; padding: 3px 8px; border-radius: 999px; background: var(--goldSoft); color: #7A5A12; white-space: nowrap; }
.pop .fbp-save { background: var(--gold); color: var(--forest); }
.fbp-perday { font-size: 12.5px; line-height: 1.4; color: var(--muted); flex: 1; }
.pop .fbp-perday { color: rgba(255,255,255,.75); }
.fbp-cta { margin-top: auto; height: 46px; border-radius: 14px; border: 0; font: inherit; font-weight: 800; font-size: 14.5px; cursor: pointer; background: var(--forest); color: #fff; transition: transform .15s, filter .15s; }
.fbp-cta:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.1); }
.fbp-cta:disabled { cursor: default; opacity: .55; }
.pop .fbp-cta { background: var(--gold); color: var(--forest); }
.fbp-cta.cur { background: var(--greenSoft); color: var(--green); border: 1px solid var(--green); opacity: 1; }
.fbp-note { text-align: center; font-size: 11px; color: var(--muted); margin-top: -6px; }
.pop .fbp-note { color: rgba(255,255,255,.6); }

.fbp-panels { display: grid; gap: 14px; grid-template-columns: 1.1fr 1fr; }
@media (max-width: 900px) { .fbp-panels { grid-template-columns: minmax(0,1fr); } }
.fbp-panel { background: var(--card); border: 1px solid var(--line); border-radius: 22px; padding: 22px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.fbp-eyebrow { font-size: 11px; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: var(--gold); }
.fbp-panel h3 { margin: 0; font-size: 21px; font-weight: 700; letter-spacing: -.01em; text-wrap: balance; }
.fbp-ladder { display: grid; grid-template-columns: repeat(5, minmax(0,1fr)); gap: 10px; align-items: end; height: 170px; padding-top: 8px; }
.fbp-bar { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; height: 100%; }
.fbp-bar i { display: block; width: 100%; max-width: 64px; border-radius: 10px 10px 4px 4px; background: linear-gradient(180deg, var(--green), #0A5E43); transition: height .5s cubic-bezier(.22,1,.36,1); }
.fbp-bar.top i { background: linear-gradient(180deg, var(--gold), #A9832F); }
.fbp-bar b { font-size: 13px; font-weight: 900; }
.fbp-bar small { font-size: 11px; color: var(--muted); font-weight: 700; text-align: center; }
.fbp-step { display: flex; flex-direction: column; gap: 6px; }
.fbp-step label { display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; }
.fbp-step label output { color: var(--green); font-weight: 900; }
.fbp-step input[type=range] { width: 100%; accent-color: var(--green); }
.fbp-reco { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 16px; border-radius: 16px; background: var(--forest); color: #fff; }
.fbp-reco div { flex: 1; min-width: 160px; }
.fbp-reco small { display: block; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--gold); font-weight: 900; }
.fbp-reco b { font-size: 20px; }
.fbp-reco button { height: 40px; padding: 0 16px; border-radius: 12px; border: 0; background: var(--gold); color: var(--forest); font: inherit; font-weight: 900; cursor: pointer; }
.fbp-uses { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
.fbp-use { display: flex; gap: 10px; align-items: flex-start; padding: 12px; border-radius: 14px; background: var(--paper); font-size: 13px; line-height: 1.4; }
.fbp-use b { flex: none; min-width: 34px; height: 26px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900; background: var(--forest); color: #fff; }
.fbp-use.free b { background: var(--greenSoft); color: var(--green); }
@media (prefers-reduced-motion: reduce) { .fbp-card, .fbp-cta, .fbp-bar i { transition: none; } .fbp-card:hover { transform: none; } }
`;

export function FreBookPlans({ billing, onBilling, cta, discountPct = 0 }: {
  billing: Billing; onBilling: (b: Billing) => void; cta: (plan: FreBookPlan) => PlanCta; discountPct?: number;
}) {
 const [acts, setActs] = useState(300);
  const reco = useMemo(() => recommendPlan(1, acts), [acts]);
  const maxValue = Math.max(...PLANS.map(p => p.credits / p.price));

  return (
    <div className="fbp">
      <style>{CSS}</style>
      <div role="radiogroup" aria-label="Billing" className="fbp-toggle">
        {(["monthly", "yearly"] as const).map(b => (
          <button key={b} role="radio" aria-checked={billing === b} onClick={() => onBilling(b)}>
            {b === "monthly" ? "Monthly" : <>Yearly <span className="fbp-chip">2 months free</span></>}
          </button>
        ))}
      </div>

      <div className="fbp-grid">
        {PLANS.map(plan => {
          const base = billing === "yearly" ? plan.yearly : plan.price;
          const now = discountPct ? Math.round(base - plan.price * discountPct / 100) : null;
          const save = creditSavingPct(plan);
          const perDay = Math.round(plan.credits / 30);
          const c = cta(plan);
          const cls = `fbp-card${plan.badge === "Most popular" ? " pop" : ""}${plan.badge === "Best value" ? " best" : ""}`;
          return (
            <article key={plan.id} className={cls} aria-label={`${plan.name} plan`}>
              {plan.badge && <span className="fbp-ribbon">{plan.badge}</span>}
              <div>
                <div className="fbp-name">{plan.name}</div>
                <div className="fbp-aud">{plan.audience}</div>
              </div>
              <div>
                <div className="fbp-price">
                  {now !== null && <s>₹{fmt(base)}</s>}
                  <b className="fbp-serif">₹{fmt(now ?? base)}</b>
                  <span>/{billing === "yearly" ? "year" : "month"} + GST</span>
                </div>
                {now !== null
                  ? <div className="fbp-sub ref">with your referral discount</div>
                  : <div className={`fbp-sub${billing === "yearly" ? " save" : ""}`} style={billing === "yearly" ? undefined : { color: "inherit", opacity: .6, fontWeight: 600 }}>
                      {billing === "yearly" ? `₹${fmt(Math.round(plan.yearly / 12))}/month · save ₹${fmt(plan.price * 12 - plan.yearly)}` : `or ₹${fmt(plan.yearly)} a year`}
                    </div>}
              </div>
              <div className="fbp-stats">
                <div className="fbp-stat"><b>{fmt(perDay)}</b><small>AI actions/day</small></div>
                <div className="fbp-stat"><b>{fmt(plan.credits)}</b><small>AI credits/mo</small></div>
              </div>
              <div className="fbp-value">
                <span>₹{rupeesPer100Credits(plan)} per 100 credits</span>
                {save > 0 && <span className="fbp-save">{save}% cheaper</span>}
              </div>
              <div className="fbp-perday">About <b>{perDay}</b> AI entries, bills or questions a day. Any number of businesses, sharing the credits.</div>
              <button className={`fbp-cta${c.current ? " cur" : ""}`} onClick={c.onClick} disabled={c.disabled || c.current}>{c.current ? "✓ Your plan" : c.label}</button>
              {c.note && <div className="fbp-note">{c.note}</div>}
            </article>
          );
        })}
      </div>

      <div className="fbp-panels">
        <section className="fbp-panel" aria-labelledby="fbp-ladder-h">
          <div className="fbp-eyebrow">Grow and save</div>
          <h3 id="fbp-ladder-h" className="fbp-serif">The bigger the plan, the more AI credits per rupee</h3>
          <div className="fbp-ladder" role="img" aria-label={PLANS.map(p => `${p.name}: ${Math.round(p.credits / p.price * 100)} credits per ₹100`).join("; ")}>
            {PLANS.map((p, i) => {
              const v = p.credits / p.price;
              return (
                <div key={p.id} className={`fbp-bar${i === PLANS.length - 1 ? " top" : ""}`}>
                  <b>{Math.round(v * 100)}</b>
                  <i style={{ height: `${Math.round((v / maxValue) * 100)}px` }} />
                  <small>{p.name}</small>
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>AI credits you get for every ₹100. A CA Practice credit costs {creditSavingPct(PLANS[PLANS.length - 1])}% less than a Starter credit.</div>
        </section>

        <section className="fbp-panel" aria-labelledby="fbp-find-h">
          <div className="fbp-eyebrow">Plan finder</div>
          <h3 id="fbp-find-h" className="fbp-serif">Which plan fits you?</h3>
         <div className="fbp-step">
            <label htmlFor="fbp-acts">AI entries, bills and questions a month <output>{fmt(acts)}</output></label>
            <input id="fbp-acts" type="range" min={50} max={15000} step={50} value={acts} onChange={e => setActs(Number(e.target.value))} />
          </div>
          <div className="fbp-reco" aria-live="polite">
            <div>
              <small>Best fit</small>
              <b className="fbp-serif">{reco.name}</b> · ₹{fmt(billing === "yearly" ? Math.round(reco.yearly / 12) : reco.price)}/month
            </div>
            {(() => { const c = cta(reco); return c.current ? <span style={{ fontWeight: 800 }}>✓ Your plan</span> : <button onClick={c.onClick} disabled={c.disabled}>{c.label}</button>; })()}
          </div>
        </section>
      </div>

      <section className="fbp-panel" aria-labelledby="fbp-uses-h">
        <div className="fbp-eyebrow">How AI credits work</div>
        <h3 id="fbp-uses-h" className="fbp-serif">You only pay credits when the AI works for you</h3>
        <div className="fbp-uses">
          <div className="fbp-use"><b>1</b>A chat or WhatsApp entry</div>
          <div className="fbp-use"><b>1</b>A bill or invoice read by AI</div>
          <div className="fbp-use"><b>1</b>A question about your books</div>
          <div className="fbp-use"><b>1</b>A WhatsApp voice note</div>
          <div className="fbp-use"><b>2</b>A statement page read by AI (PDF or photo)</div>
          <div className="fbp-use free"><b>Free</b>Excel/CSV statements, sales & purchase templates, invoices, manual entries, reports, GST working and Tally</div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>You&apos;ll see a note when 80% of the month&apos;s credits are used. At 100% the AI pauses until next month; everything else keeps working.</div>
      </section>

      <section className="fbp-panel" aria-labelledby="fbp-month-h">
        <div className="fbp-eyebrow">What a month covers</div>
        <h3 id="fbp-month-h" className="fbp-serif">How much each plan does in a month</h3>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}>
                <th style={{ padding: "6px 8px 6px 0" }}>Plan</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Entries, bills or questions</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Per day</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>or PDF statement pages</th>
                <th style={{ padding: "6px 0 6px 8px" }}>Suits</th>
              </tr>
            </thead>
            <tbody>
              {PLANS.map(p => (
                <tr key={p.id} style={{ borderTop: "1px solid rgba(127,127,127,.22)" }}>
                  <td style={{ padding: "8px 8px 8px 0", fontWeight: 800, whiteSpace: "nowrap" }}>{p.name} <span style={{ fontWeight: 400, color: "var(--muted)" }}>₹{fmt(p.price)}</span></td>
                  <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{fmt(p.credits)}</td>
                  <td style={{ padding: "8px", textAlign: "right" }}>~{fmt(Math.floor(p.credits / 30))}</td>
                  <td style={{ padding: "8px", textAlign: "right" }}>~{fmt(Math.floor(p.credits / 3))}</td>
                  <td style={{ padding: "8px 0 8px 8px", color: "var(--muted)" }}>{p.audience}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Mix them as you like: e.g. on Starter, 15 entries + 5 bills + 2 questions a day plus 20 statement pages still leaves about 250 credits spare. Statement pages include AI ledger suggestions. Excel/CSV statements and templates cost far less, since reading them is free.</div>
      </section>
    </div>
  );
}
