"use client";
// Tax & finance news running along the top of Home, for the business's own country, with its next tax due dates in
// front. Headlines come from /api/tax-news?country=XX (the same feed as the website, per country); a few standard
// reminders for that country show until it loads. Scrolls continuously, pauses on hover / focus, stops for people
// who prefer reduced motion.
import { useEffect, useMemo, useState } from "react";

type News = { id: string; category: string; title: string; url: string; internal?: boolean };
type Due = { key: string; title: string; period: string; due: string; daysLeft: number; href: string };

// Standard reminders per country, shown until live headlines arrive (or if the feed is down)
const FALLBACK: Record<string, [string, string][]> = {
  IN: [["GST", "GSTR-3B due on the 20th for monthly filers — match ITC with GSTR-2B before filing"], ["GST", "GSTR-1 due on the 11th (monthly) — IFF by the 13th for QRMP filers"], ["Income Tax", "TDS for the month is due by the 7th of the next month"], ["Compliance", "MSME suppliers: pay within 45 days or the expense is disallowed under section 43B(h)"], ["GST", "E-invoicing mandatory for B2B invoices above ₹5 crore turnover — IRN from the IRP"]],
  AE: [["VAT", "VAT returns and payment are due by the 28th day after the tax period ends"], ["Corporate Tax", "Corporate tax return and payment: within 9 months of the financial year end"], ["Compliance", "Keep tax invoices and records for at least 5 years (7 for corporate tax)"], ["VAT", "Register for VAT once taxable supplies pass AED 375,000 in 12 months"]],
  SA: [["VAT", "VAT return and payment due by the last day of the month after the period"], ["E-invoicing", "ZATCA e-invoicing (Fatoora): invoices must be generated in an approved solution"], ["Withholding", "Withholding tax return and payment due by the 10th of the following month"], ["Zakat & Tax", "Zakat / income tax return due within 120 days of the year end"]],
  QA: [["Tax", "Corporate income tax return due within 4 months of the year end, filed on Dhareeba"], ["Withholding", "Withholding tax is paid by the 16th of the month after the payment"]],
  OM: [["VAT", "VAT return and payment due within 30 days of the tax period end"], ["Income Tax", "Annual income tax return due within 4 months of the year end"]],
  BH: [["VAT", "VAT return and payment due by the last day of the month after the period"], ["VAT", "Keep VAT records for at least 5 years"]],
  KW: [["Tax", "Income tax declaration due by the 15th day of the 4th month after the year end"], ["Compliance", "Keep audited accounts ready for the declaration"]],
  GB: [["VAT", "VAT return and payment due 1 month and 7 days after the VAT period ends"], ["Payroll", "PAYE and National Insurance due by the 22nd (electronic payment)"], ["Corporation Tax", "Corporation Tax payment due 9 months and 1 day after the year end"], ["Corporation Tax", "Company Tax Return (CT600) due 12 months after the year end"]],
  US: [["Federal Tax", "Estimated tax payments due 15 Apr, 15 Jun, 15 Sep and 15 Jan"], ["Payroll", "Form 941 is due by the end of the month after each quarter"], ["Payroll", "W-2 and 1099-NEC go to the IRS and recipients by 31 January"], ["Federal Tax", "Corporate return (Form 1120) due on the 15th day of the 4th month after year end"]],
  SG: [["GST", "GST return and payment due one month after the end of the accounting period"], ["Corporate Tax", "File Estimated Chargeable Income (ECI) within 3 months of the year end"], ["Corporate Tax", "Form C / C-S due by 30 November each year"], ["Payroll", "CPF contributions due by the 14th of the following month"]],
};
const DOT: Record<string, string> = { "Due date": "#F0D392", GST: "#8FE3C0", VAT: "#8FE3C0", "Income Tax": "#E9C27A", "Corporate Tax": "#E9C27A", "Corporation Tax": "#E9C27A", "Federal Tax": "#E9C27A", Payroll: "#A9C8FF", Compliance: "#F3B8A6", General: "#C9D3CE" };
const when = (n: number) => n < 0 ? `${-n} day${n === -1 ? "" : "s"} overdue` : n === 0 ? "due today" : n === 1 ? "due tomorrow" : `due in ${n} days`;
const dmy = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function NewsTicker({ country = "IN", dues = [] }: { country?: string; dues?: Due[] }) {
  const cc = (country || "IN").toUpperCase();
  const fallback = (FALLBACK[cc] ?? FALLBACK.IN).map(([category, title], i) => ({ id: `f${i}`, category, title, url: "" }));
  const [news, setNews] = useState<News[] | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try { if (sessionStorage.getItem("fw_news_off") === "1") setHidden(true); } catch { /* */ }
    let live = true;
    setNews(null);
    fetch(`/api/tax-news?country=${encodeURIComponent(cc)}`).then(r => r.ok ? r.json() : null).then((d: { items?: News[] } | null) => {
      const list = (d?.items ?? []).filter(i => i.title).slice(0, 14).map(i => ({ ...i, title: i.title.replace(/\s[-–]\s[^-–]{2,40}$/, "") }));
      if (live && list.length) setNews(list);
    }).catch(() => null);
    return () => { live = false; };
  }, [cc]);
  // The next due dates come first — the most useful thing on the strip
  const items = useMemo<News[]>(() => {
    const soon = dues.filter(d => d.daysLeft <= 30).slice(0, 4).map(d => ({ id: `due-${d.key}`, category: "Due date", title: `${d.title} · ${d.period} — ${when(d.daysLeft)} (${dmy(d.due)})`, url: d.href, internal: true }));
    return [...soon, ...(news ?? fallback)];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dues, news, cc]);
  if (hidden || !items.length) return null;
  // The list twice, so the loop joins without a gap
  const run = [...items, ...items];
  return (
    <div className="nt" role="region" aria-label="Tax news and due dates">
      <style>{CSS}</style>
      <span className="nt-tag"><span className="nt-live" aria-hidden="true" />Live <b>· Tax news{cc !== "IN" ? ` · ${cc}` : ""}</b></span>
      <div className="nt-win">
        <div className="nt-track" style={{ animationDuration: `${Math.max(40, items.length * 9)}s` }}>
          {run.map((n, i) => {
            const dup = i >= items.length;
            const inner = <><span className="nt-cat" style={{ color: DOT[n.category] ?? DOT.General }}>{n.category}</span><span>{n.title}</span></>;
            return n.url
              ? <a key={`${n.id}-${i}`} href={n.url} target={n.internal ? undefined : "_blank"} rel={n.internal ? undefined : "noopener noreferrer"} className="nt-item" aria-hidden={dup || undefined} tabIndex={dup ? -1 : undefined}>{inner}{!n.internal && <span className="nt-ext" aria-hidden="true">↗</span>}</a>
              : <span key={`${n.id}-${i}`} className="nt-item" aria-hidden={dup || undefined}>{inner}</span>;
          })}
        </div>
      </div>
      <button className="nt-x" aria-label="Hide news for now" onClick={() => { setHidden(true); try { sessionStorage.setItem("fw_news_off", "1"); } catch { /* */ } }}>×</button>
    </div>
  );
}

const CSS = `
.nt{position:relative;display:flex;align-items:center;gap:0;height:46px;border-radius:16px;overflow:hidden;background:linear-gradient(100deg,#0B231D 0%,#12352D 55%,#1A3F35 100%);border:1px solid rgba(233,194,122,.28);box-shadow:0 14px 30px -22px rgba(6,26,22,.8);color:#EEF2F0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
.nt::before{content:"";position:absolute;inset:0 0 auto 0;height:2px;background:linear-gradient(90deg,transparent,#C9A24A 30%,#F0D392 50%,#C9A24A 70%,transparent)}
.nt-tag{flex-shrink:0;display:flex;align-items:center;gap:8px;height:100%;padding:0 26px 0 14px;background:linear-gradient(150deg,#F0D392,#C9A24A);color:#10241F;font-size:12px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap;clip-path:polygon(0 0,100% 0,calc(100% - 12px) 100%,0 100%)}
.nt-tag b{font-weight:700;letter-spacing:.06em;text-transform:none;font-size:13px}
.nt-live{width:8px;height:8px;border-radius:50%;background:#B4321F;box-shadow:0 0 0 0 rgba(180,50,31,.6);animation:ntPulse 1.6s ease-out infinite}
.nt-win{flex:1;min-width:0;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 4%,#000 94%,transparent);mask-image:linear-gradient(90deg,transparent,#000 4%,#000 94%,transparent)}
.nt-track{display:inline-flex;align-items:center;gap:40px;white-space:nowrap;padding-left:20px;animation:ntRun linear infinite}
.nt:hover .nt-track,.nt:focus-within .nt-track{animation-play-state:paused}
.nt-item{display:inline-flex;align-items:center;gap:10px;font-size:14.5px;color:#EEF2F0;text-decoration:none}
a.nt-item:hover{color:#F0D392}
.nt-cat{font-size: 12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.nt-item+.nt-item::before{content:"◆";color:rgba(233,194,122,.55);font-size: 12px;margin-right:30px}
.nt-ext{color:#C9A24A;font-size:12px}
.nt-x{flex-shrink:0;width:38px;height:100%;border:none;background:transparent;color:#8FA39B;font-size:20px;cursor:pointer}
.nt-x:hover{color:#FFFFFF}
.nt a:focus-visible,.nt button:focus-visible{outline:2px solid #F0D392;outline-offset:-2px}
@keyframes ntRun{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes ntPulse{0%{box-shadow:0 0 0 0 rgba(180,50,31,.6)}70%{box-shadow:0 0 0 8px rgba(180,50,31,0)}100%{box-shadow:0 0 0 0 rgba(180,50,31,0)}}
@media (max-width:640px){.nt{height:42px;border-radius:14px}.nt-tag b{display:none}.nt-tag{padding:0 22px 0 12px}.nt-item{font-size:13.5px}}
@media (prefers-reduced-motion:reduce){.nt-track{animation:none}.nt-win{overflow-x:auto}.nt-live{animation:none}}
`;
