"use client";
// Utilities → GST tools: GSTIN check with return filing status, statutory due dates, GST late fee & interest.
import { useMemo, useState } from "react";
import { dueDates, lateFee } from "@/lib/gstDates";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const fyNow = () => { const d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; };
const fmtD = (iso: string) => { const d = new Date(iso + "T00:00:00"); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const dayDiff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);
const today = () => new Date().toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");

type Details = { gstin: string; legalName?: string; tradeName?: string; address?: string; state?: string; pan?: string; status?: string; registrationType?: string; registeredOn?: string; businessType?: string; note?: string | null; error?: string };
type Ret = { form: string; period: string; status: string; arn: string | null; filedOn: string | null; details?: { mode?: string | null } };

// ── GSTIN check & filing status ───────────────────────────────────────────────────────────────────────────
export function GstinCheck() {
  const [g, setG] = useState("");
  const [fy, setFy] = useState(fyNow());
  const [busy, setBusy] = useState(false);
  const [det, setDet] = useState<Details | null>(null);
  const [rets, setRets] = useState<Ret[] | null>(null);
  const [err, setErr] = useState<{ text: string; retry?: boolean } | null>(null);
  const [checked, setChecked] = useState<{ g: string; fy: number } | null>(null);

  const run = async (gstin = g, year = fy) => {
    const v = gstin.toUpperCase().replace(/\s/g, "");
    if (v.length !== 15) { setErr({ text: "A GSTIN has 15 characters, e.g. 32ABCDE1234F1Z5." }); return; }
    setBusy(true); setErr(null); setDet(null); setRets(null);
    const [d, t] = await Promise.all([
      fetch(`/api/finance/gstin-lookup?gstin=${v}`).then(r => r.json()).catch(() => ({ error: "Couldn't reach FreBook." })),
      fetch(`/api/finance/gst-track?gstin=${v}&fy=${year}`).then(async r => ({ ok: r.ok, body: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, body: { error: "Couldn't reach FreBook.", retry: true } })),
    ]);
    setBusy(false);
    if ((d as Details).error) { setErr({ text: (d as Details).error! }); return; }
    setDet(d as Details);
    if (t.ok) setRets((t.body as { returns: Ret[] }).returns ?? []);
    else setErr({ text: (t.body as { error?: string }).error ?? "Couldn't read the filing record.", retry: (t.body as { retry?: boolean }).retry });
    setChecked({ g: v, fy: year });
  };

  // Month-by-month grid for GSTR-1 and GSTR-3B (quarterly filers show against the quarter's last month)
  const grid = useMemo(() => {
    if (!rets || !checked) return null;
    const y = checked.fy, now = today();
    const months = Array.from({ length: 12 }, (_, i) => { const m = (3 + i) % 12, yr = m < 3 ? y + 1 : y; return { key: `${yr}-${pad(m + 1)}`, label: `${MON[m]} ${String(yr).slice(2)}`, m, yr }; });
    const find = (form: string, key: string) => rets.find(r => r.form === form && r.period === key);
    const quarterly = rets.some(r => r.form === "GSTR-3B" && /-(03|06|09|12)$/.test(r.period)) && !rets.some(r => r.form === "GSTR-3B" && /-(01|02|04|05|07|08|10|11)$/.test(r.period));
    const due = (form: string, m: number, yr: number) => { const n = new Date(yr, m + 1, 1); const day = form === "GSTR-1" ? (quarterly ? 13 : 11) : quarterly ? 22 : 20; return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(day)}`; };
    const cell = (form: string, mo: typeof months[number]) => {
      if (quarterly && ![2, 5, 8, 11].includes(mo.m)) {
        const iff = form === "GSTR-1" ? rets.find(r => /IFF/i.test(r.form) && r.period === mo.key) : null;
        return iff ? { kind: "filed" as const, text: `IFF ${iff.filedOn ? fmtD(iff.filedOn) : ""}`, arn: iff.arn } : { kind: "na" as const, text: "—" };
      }
      const r = find(form, mo.key), dd = due(form, mo.m, mo.yr);
      if (r) { const late = r.filedOn && r.filedOn > dd ? dayDiff(dd, r.filedOn) : 0; return { kind: late ? "late" as const : "filed" as const, text: r.filedOn ? fmtD(r.filedOn) : "Filed", sub: late ? `${late} day${late > 1 ? "s" : ""} late` : "on time", arn: r.arn }; }
      if (dd >= now) return { kind: "future" as const, text: `due ${fmtD(dd)}` };
      return { kind: "missing" as const, text: "Not filed", sub: `due was ${fmtD(dd)}` };
    };
    const rows = months.map(mo => ({ ...mo, g1: cell("GSTR-1", mo), g3: cell("GSTR-3B", mo) }));
    const count = (k: "g1" | "g3") => ({ filed: rows.filter(r => r[k].kind === "filed" || r[k].kind === "late").length, late: rows.filter(r => r[k].kind === "late").length, missing: rows.filter(r => r[k].kind === "missing").length });
    const others = rets.filter(r => r.form !== "GSTR-1" && r.form !== "GSTR-3B" && !/IFF/i.test(r.form));
    return { rows, quarterly, s1: count("g1"), s3: count("g3"), others };
  }, [rets, checked]);

  const active = det?.status ? /active/i.test(det.status) : null;
  return (
    <div className="ut-col">
      <section className="ut-card">
        <h3>GSTIN check &amp; filing status</h3>
        <p className="ut-sub">Any GSTIN: registration details and which GSTR-1 / GSTR-3B returns were filed, and when. Useful before paying a supplier whose ITC you'll claim. From the public GST record; nothing is saved.</p>
        <form className="gx-form" onSubmit={e => { e.preventDefault(); void run(); }}>
          <div className="ut-in gx-g"><input value={g} onChange={e => setG(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15))} placeholder="32ABCDE1234F1Z5" aria-label="GSTIN" autoCapitalize="characters" spellCheck={false} /></div>
          <div className="ut-seg">{[fyNow(), fyNow() - 1, fyNow() - 2].map(y => <button key={y} type="button" className={y === fy ? "on" : ""} onClick={() => { setFy(y); if (checked) void run(checked.g, y); }}>FY {y}-{String(y + 1).slice(2)}</button>)}</div>
          <button className="gx-go" disabled={busy || g.length !== 15}>{busy ? "Checking…" : "Check"}</button>
        </form>
        {err && <div className="gx-err">{err.text}{err.retry && <button type="button" onClick={() => void run()}>Try again</button>}</div>}
      </section>

      {det && (
        <section className="ut-card gx-det">
          <div className="gx-head">
            <div style={{ minWidth: 0 }}>
              <div className="gx-name">{det.legalName || det.tradeName || "Name not available"}</div>
              {det.tradeName && det.legalName && det.tradeName !== det.legalName && <div className="gx-trade">Trade name: {det.tradeName}</div>}
              <div className="gx-mono">{det.gstin}</div>
            </div>
            {det.status && <span className={"gx-pill " + (active ? "ok" : "bad")}>{det.status}</span>}
          </div>
          <dl className="gx-dl">
            {det.registrationType && <><dt>Registration</dt><dd>{det.registrationType === "composition" ? "Composition" : "Regular"}</dd></>}
            {det.state && <><dt>State</dt><dd>{det.state}</dd></>}
            {det.pan && <><dt>PAN</dt><dd className="gx-mono">{det.pan}</dd></>}
            {det.registeredOn && <><dt>Registered on</dt><dd>{det.registeredOn}</dd></>}
            {det.address && <><dt>Address</dt><dd>{det.address}</dd></>}
          </dl>
          {det.note && <p className="ut-note">{det.note}</p>}
        </section>
      )}

      {grid && checked && (
        <section className="ut-card">
          <div className="gx-sum">
            <h3>Returns, FY {checked.fy}-{String(checked.fy + 1).slice(2)}{grid.quarterly ? " · quarterly filer (QRMP)" : ""}</h3>
            <span className={"gx-pill " + (grid.s3.missing ? "bad" : grid.s3.late ? "warn" : "ok")}>GSTR-3B: {grid.s3.filed} filed{grid.s3.late ? `, ${grid.s3.late} late` : ""}{grid.s3.missing ? `, ${grid.s3.missing} not filed` : ""}</span>
            <span className={"gx-pill " + (grid.s1.missing ? "bad" : grid.s1.late ? "warn" : "ok")}>GSTR-1: {grid.s1.filed} filed{grid.s1.late ? `, ${grid.s1.late} late` : ""}{grid.s1.missing ? `, ${grid.s1.missing} not filed` : ""}</span>
          </div>
          <div className="ut-scroll">
            <table className="gx-t">
              <thead><tr><th>Period</th><th>GSTR-1</th><th>GSTR-3B</th></tr></thead>
              <tbody>{grid.rows.map(r => (
                <tr key={r.key}><td><b>{r.label}</b></td>
                  {[r.g1, r.g3].map((c, i) => <td key={i} className={"gx-c " + c.kind} title={"arn" in c && c.arn ? `ARN ${c.arn}` : undefined}><span>{c.text}</span>{"sub" in c && c.sub && <small>{c.sub}</small>}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
          {grid.others.length > 0 && <p className="ut-note"><b>Other returns:</b> {grid.others.map(o => `${o.form} ${o.period}${o.filedOn ? ` (filed ${fmtD(o.filedOn)})` : ""}`).join(" · ")}</p>}
          <p className="ut-note">Late means filed after the usual due date (GSTR-1 on the 11th, GSTR-3B on the 20th; quarterly: 13th and 22nd/24th). Extended due dates notified by CBIC aren't taken into account. Hover a date for its ARN.</p>
        </section>
      )}
    </div>
  );
}

// ── Due dates ─────────────────────────────────────────────────────────────────────────────────────────────
export function DueDates() {
  const t = new Date();
  const [ym, setYm] = useState({ y: t.getFullYear(), m: t.getMonth() + 1 });
  const rows = dueDates(ym.y, ym.m), now = today();
  const shift = (n: number) => setYm(({ y, m }) => { const k = y * 12 + (m - 1) + n; return { y: Math.floor(k / 12), m: (k % 12) + 1 }; });
  return (
    <section className="ut-card">
      <div className="gx-sum">
        <h3>Due dates, {MON[ym.m - 1]} {ym.y}</h3>
        <div className="gx-nav"><button type="button" onClick={() => shift(-1)} aria-label="Previous month">←</button><button type="button" onClick={() => setYm({ y: t.getFullYear(), m: t.getMonth() + 1 })}>This month</button><button type="button" onClick={() => shift(1)} aria-label="Next month">→</button></div>
      </div>
      <ul className="dd-list">
        {rows.map((r, i) => { const n = dayDiff(now, r.date); return (
          <li key={i} className={n < 0 ? "past" : n <= 3 ? "soon" : ""}>
            <time>{new Date(r.date + "T00:00:00").getDate()}<small>{MON[ym.m - 1]}</small></time>
            <div><b>{r.what}</b><span>{r.who}</span></div>
            <em className={"dd-tag " + r.tag.replace(/\s/g, "").toLowerCase()}>{r.tag}</em>
            <i>{n < 0 ? "passed" : n === 0 ? "today" : `in ${n} day${n > 1 ? "s" : ""}`}</i>
          </li>); })}
      </ul>
      <p className="ut-note">Usual statutory dates. CBIC and CBDT sometimes extend them by notification, so check before relying on a date. Payroll dates are for EPF and ESIC.</p>
    </section>
  );
}

// ── GST late fee & interest ───────────────────────────────────────────────────────────────────────────────
export function LateFee() {
  const t = today();
  const [due, setDue] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-20`; });
  const [filed, setFiled] = useState(t);
  const [nil, setNil] = useState(false);
  const [to, setTo] = useState<"small" | "mid" | "large">("small");
  const [tax, setTax] = useState(0);
  const r = lateFee({ due, filed, nil, turnover: to, tax, igstOnly: false });
  return (
    <div className="ut-two">
      <section className="ut-card">
        <h3>GSTR-3B / GSTR-1 filed late</h3>
        <div className="ut-grid">
          <label className="ut-f"><span>Due date</span><div className="ut-in"><input type="date" value={due} onChange={e => setDue(e.target.value)} /></div></label>
          <label className="ut-f"><span>Filed (or will file) on</span><div className="ut-in"><input type="date" value={filed} onChange={e => setFiled(e.target.value)} /></div></label>
          <div className="ut-f"><span>Return</span><div className="ut-seg"><button type="button" className={!nil ? "on" : ""} onClick={() => setNil(false)}>With tax / sales</button><button type="button" className={nil ? "on" : ""} onClick={() => setNil(true)}>Nil return</button></div></div>
          {!nil && <div className="ut-f"><span>Last year's turnover</span><div className="ut-seg wrap"><button type="button" className={to === "small" ? "on" : ""} onClick={() => setTo("small")}>Up to ₹1.5 cr</button><button type="button" className={to === "mid" ? "on" : ""} onClick={() => setTo("mid")}>₹1.5–5 cr</button><button type="button" className={to === "large" ? "on" : ""} onClick={() => setTo("large")}>Over ₹5 cr</button></div></div>}
          <label className="ut-f"><span>Tax paid in cash late (₹)</span><div className="ut-in"><i>₹</i><input inputMode="decimal" value={tax || ""} placeholder="0" onChange={e => setTax(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} /></div><small>Net cash liability after ITC; interest is on this</small></label>
        </div>
      </section>
      <section className="ut-card dark">
        <div className="ut-verdict">{r.days ? <>{r.days} day{r.days > 1 ? "s" : ""} late: pay <b>{inr(r.fee + r.interest)}</b></> : "Not late: no fee or interest."}</div>
        <div className="ut-kv"><span>Late fee ({nil ? "₹20" : "₹50"} a day, capped at {inr(r.cap)})</span><b>{inr(r.fee)}</b></div>
        <div className="ut-kv"><span>· CGST / SGST</span><b>{inr(r.fee / 2)} / {inr(r.fee / 2)}</b></div>
        <div className="ut-kv"><span>Interest at 18% a year (section 50)</span><b>{inr(r.interest)}</b></div>
        <p className="ut-note">Late fee under section 47 as reduced by CBIC notifications (₹20/day nil, ₹50/day others; caps ₹500 nil, ₹2,000 / ₹5,000 / ₹10,000 by turnover). GSTR-1 late fee is paid with the next GSTR-3B. An estimate: the portal's figure is final.</p>
      </section>
    </div>
  );
}

export const GST_CSS = `
.gx-form{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.gx-g{flex:1 1 220px;max-width:320px}.gx-g input{font-family:'IBM Plex Mono',ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase}
.gx-go{height:42px;padding:0 22px;border-radius:12px;border:none;background:#12352D;color:#fff;font:inherit;font-weight:700;cursor:pointer}.gx-go:disabled{opacity:.5;cursor:default}
.gx-err{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 14px;border-radius:12px;background:#FDECEA;color:#9B2C1F;font-size:14px}
.gx-err button{height:32px;padding:0 14px;border-radius:99px;border:1px solid #9B2C1F;background:#fff;color:#9B2C1F;font:inherit;font-weight:700;cursor:pointer}
.gx-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.gx-name{font-size:20px;font-weight:700;line-height:1.25}.gx-trade{font-size:13.5px;color:#5E6B66;margin-top:2px}
.gx-mono{font-family:'IBM Plex Mono',ui-monospace,monospace;font-size:13px;color:#5E6B66;margin-top:4px}
.gx-pill{display:inline-flex;align-items:center;height:26px;padding:0 11px;border-radius:99px;font-size:12.5px;font-weight:700;white-space:nowrap}
.gx-pill.ok{background:#E3F6EE;color:#0B7A55}.gx-pill.warn{background:#FFF4DB;color:#865C1B}.gx-pill.bad{background:#FDECEA;color:#B4321F}
.gx-dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 18px;margin:0;font-size:14px}.gx-dl dt{color:#5E6B66}.gx-dl dd{margin:0}
.gx-sum{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center}.gx-sum h3{flex:1 1 260px}
.gx-t{width:100%;border-collapse:collapse;font-size:13.5px;min-width:520px}
.gx-t th{text-align:left;font-size:12px;color:#5E6B66;padding:8px 10px;border-bottom:1px solid #E6DFD0}
.gx-t td{padding:8px 10px;border-bottom:1px solid #F0E9DA}
.gx-c span{display:block}.gx-c small{display:block;font-size:11.5px;opacity:.8}
.gx-c.filed{color:#0B7A55}.gx-c.late{color:#865C1B;background:#FFF9EA}.gx-c.missing{color:#B4321F;background:#FEF3F1;font-weight:700}.gx-c.future,.gx-c.na{color:#8A938F}
.gx-nav{display:flex;gap:6px}.gx-nav button{height:34px;padding:0 12px;border-radius:99px;border:1px solid #E6DFD0;background:#fff;font:inherit;font-size:13px;cursor:pointer}
.dd-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.dd-list li{display:grid;grid-template-columns:52px minmax(0,1fr) auto auto;gap:14px;align-items:center;padding:11px 4px;border-top:1px solid #F0E9DA}
.dd-list li.past{opacity:.5}.dd-list li.soon time{background:#B4321F;color:#fff}
.dd-list time{display:flex;flex-direction:column;align-items:center;justify-content:center;width:48px;height:48px;border-radius:12px;background:#12352D;color:#fff;font-size:18px;font-weight:700;line-height:1}
.dd-list time small{font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;margin-top:2px;opacity:.85}
.dd-list b{display:block;font-size:14.5px}.dd-list span{display:block;font-size:12.5px;color:#5E6B66}
.dd-list i{font-style:normal;font-size:12.5px;color:#5E6B66;white-space:nowrap}
.dd-tag{font-style:normal;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:99px;background:#EEF3F1;color:#12352D}
.dd-tag.gst{background:#E3F6EE;color:#0B7A55}.dd-tag.tds{background:#FFF4DB;color:#865C1B}.dd-tag.incometax{background:#EEE8FB;color:#5B3FA6}.dd-tag.payroll{background:#E8F0FB;color:#2B5A9E}
@media (max-width:620px){.dd-list li{grid-template-columns:48px minmax(0,1fr)}.dd-list li em,.dd-list li i{grid-column:2}}
`;
