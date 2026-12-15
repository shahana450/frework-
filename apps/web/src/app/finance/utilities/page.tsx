"use client";
// Utilities: stand-alone tools (GSTIN check & filing status, due dates, GST late fee, income tax, advance tax, HRA, GST, TDS rates, EMI, amount in words).
// Nothing here reads or writes the business's books. Only the GSTIN check calls out (to the public GST record).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { HT, SERIF } from "@/components/finance/PageHero";
import { GstinCheck, DueDates, LateFee, GST_CSS } from "./GstTools";
import { computeTax, EMPTY_TAX, advanceTax, hraExemption, gstSplit, emi, inWords, type TaxInput, type AgeBand } from "@/lib/taxCalc";

type Tool = "gstin" | "due" | "latefee" | "gst" | "tax" | "advance" | "hra" | "tds" | "emi" | "words";
const TOOLS: { key: Tool; label: string; blurb: string; group: string; isNew?: boolean }[] = [
  { key: "gstin", label: "GSTIN check", blurb: "Registration and GSTR-1 / 3B filing status", group: "GST & compliance", isNew: true },
  { key: "due", label: "Due dates", blurb: "GST, TDS and income-tax dates by month", group: "GST & compliance", isNew: true },
  { key: "latefee", label: "Late fee & interest", blurb: "GSTR-3B / GSTR-1 filed late", group: "GST & compliance", isNew: true },
  { key: "gst", label: "GST calculator", blurb: "Add or remove GST, CGST/SGST/IGST", group: "GST & compliance" },
  { key: "tax", label: "Income tax", blurb: "Old vs new regime, side by side", group: "Income tax" },
  { key: "advance", label: "Advance tax", blurb: "Instalments and 234C interest", group: "Income tax" },
  { key: "hra", label: "HRA exemption", blurb: "Section 10(13A)", group: "Income tax" },
  { key: "tds", label: "TDS rates", blurb: "New 393 sections, with the old ones", group: "Income tax" },
  { key: "emi", label: "Loan EMI", blurb: "Monthly instalment and interest", group: "Everyday money" },
  { key: "words", label: "Amount in words", blurb: "Lakh and crore, for cheques", group: "Everyday money" },
];
const GROUPS = [...new Set(TOOLS.map(t => t.group))];
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const num = (s: string) => { const v = Number(String(s).replace(/[,₹\s]/g, "")); return isFinite(v) ? v : 0; };

function Money({ label, value, onChange, hint, neg }: { label: string; value: number; onChange: (n: number) => void; hint?: string; neg?: boolean }) {
  const [txt, setTxt] = useState(value ? value.toLocaleString("en-IN") : "");
  useEffect(() => { if (num(txt) !== value) setTxt(value ? value.toLocaleString("en-IN") : ""); }, [value]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="ut-f">
      <span>{label}</span>
      <div className="ut-in"><i>₹</i><input inputMode="decimal" value={txt} placeholder="0"
        onChange={e => { const t = e.target.value.replace(neg ? /[^\d.,-]/g : /[^\d.,]/g, ""); setTxt(t); onChange(num(t)); }}
        onBlur={() => setTxt(value ? value.toLocaleString("en-IN") : "")} /></div>
      {hint && <small>{hint}</small>}
    </label>
  );
}
function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="ut-f"><span>{label}</span>
      <div className="ut-seg">{options.map(([v, l]) => <button key={v} type="button" className={v === value ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}</div>
    </div>
  );
}
const Card = ({ title, sub, children, dark }: { title?: string; sub?: string; children: ReactNode; dark?: boolean }) => (
  <section className={"ut-card" + (dark ? " dark" : "")}>{title && <h3>{title}</h3>}{sub && <p className="ut-sub">{sub}</p>}{children}</section>
);

// ── Income tax ────────────────────────────────────────────────────────────────────────────────────────────
function IncomeTax() {
  const [t, setT] = useState<TaxInput>(EMPTY_TAX);
  const [fy, setFy] = useState("2026-27");
  const set = (k: keyof TaxInput) => (v: number) => setT(s => ({ ...s, [k]: v }));
  const nw = useMemo(() => computeTax({ ...t, regime: "new" }), [t]);
  const od = useMemo(() => computeTax({ ...t, regime: "old" }), [t]);
  const better = nw.total === od.total ? null : nw.total < od.total ? "new" : "old";
  const saving = Math.abs(nw.total - od.total);
  const Res = ({ r, name }: { r: typeof nw; name: string }) => (
    <div className={"ut-res" + (better === r.regime ? " best" : "")}>
      <div className="ut-res-h"><b>{name}</b>{better === r.regime && <em>Lower tax</em>}</div>
      <div className="ut-big">{inr(r.total)}</div>
      <small>{(r.effectiveRate * 100).toFixed(1)}% of gross income · {inr(r.total / 12)} a month</small>
      <table className="ut-steps"><tbody>{r.steps.map(s => <tr key={s.label} className={/^(Taxable|Total)/.test(s.label) ? "k" : ""}><td>{s.label}</td><td>{s.amount < 0 ? "− " + inr(-s.amount) : inr(s.amount)}</td></tr>)}</tbody></table>
    </div>
  );
  return (
    <div className="ut-two">
      <div className="ut-col">
        <Card title="About you">
          <div className="ut-grid">
            <Pick label="Financial year" value={fy} onChange={setFy} options={[["2025-26", "FY 2025-26"], ["2026-27", "FY 2026-27"]]} />
            <Pick<AgeBand> label="Age" value={t.age} onChange={v => setT(s => ({ ...s, age: v }))} options={[["below60", "Below 60"], ["60to80", "60–80"], ["above80", "80+"]]} />
          </div>
        </Card>
        <Card title="Income" sub="Yearly figures. Leave blank what doesn't apply.">
          <div className="ut-grid">
            <Money label="Gross salary" value={t.salary} onChange={set("salary")} hint="Standard deduction is applied for you" />
            <Money label="Business / profession" value={t.business} onChange={set("business")} hint="Net profit, or the 44AD / 44ADA figure" neg />
            <Money label="House property" value={t.houseProperty} onChange={set("houseProperty")} hint="Loss as a minus, e.g. −2,00,000 home-loan interest" neg />
            <Money label="Interest & other income" value={t.otherIncome} onChange={set("otherIncome")} />
            <Money label="Short-term gains on shares (111A)" value={t.stcg111A} onChange={set("stcg111A")} hint="Taxed at 20%" />
            <Money label="Long-term gains on shares (112A)" value={t.ltcg112A} onChange={set("ltcg112A")} hint="12.5% above ₹1.25 lakh" />
            <Money label="Other long-term gains" value={t.otherLtcg} onChange={set("otherLtcg")} hint="Property, gold etc., 12.5%" />
          </div>
        </Card>
        <Card title="Deductions & exemptions" sub="Old regime uses all of these. New regime allows only the employer's NPS (80CCD(2)).">
          <div className="ut-grid">
            <Money label="80C (PF, PPF, ELSS, LIC…)" value={t.ded80C} onChange={set("ded80C")} hint="Up to ₹1.5 lakh" />
            <Money label="80D health insurance" value={t.ded80D} onChange={set("ded80D")} />
            <Money label="80CCD(1B) own NPS" value={t.ded80CCD1B} onChange={set("ded80CCD1B")} hint="Up to ₹50,000" />
            <Money label="80CCD(2) employer NPS" value={t.ded80CCD2} onChange={set("ded80CCD2")} hint="Allowed in both regimes" />
            <Money label="80TTA / 80TTB savings interest" value={t.ded80TTA} onChange={set("ded80TTA")} />
            <Money label="Other deductions (80E, 80G…)" value={t.dedOther} onChange={set("dedOther")} />
            <Money label="HRA exemption" value={t.hraExempt} onChange={set("hraExempt")} hint="Work it out in the HRA tool" />
            <Money label="Professional tax" value={t.professionalTax} onChange={set("professionalTax")} />
          </div>
        </Card>
      </div>
      <div className="ut-col ut-sticky">
        <Card dark>
          <div className="ut-verdict">{better ? <>The <b>{better} regime</b> saves you <b>{inr(saving)}</b></> : nw.total === 0 ? "No tax in either regime" : "Both regimes give the same tax"}</div>
          <div className="ut-pair"><Res r={nw} name="New regime" /><Res r={od} name="Old regime" /></div>
          <p className="ut-note">For resident individuals, FY {fy}. Slabs as in Finance Act 2025, unchanged for FY 2026-27. An estimate: check the final figure with your CA before filing.</p>
        </Card>
      </div>
    </div>
  );
}

// ── Advance tax ───────────────────────────────────────────────────────────────────────────────────────────
function AdvanceTax() {
  const [tax, setTax] = useState(0), [tds, setTds] = useState(0);
  const [paid, setPaid] = useState<number[]>([0, 0, 0, 0]);
  const [pres, setPres] = useState(false);
  const [fy, setFy] = useState("2026");
  const net = Math.max(0, tax - tds);
  const cum = paid.map((_, i) => paid.slice(0, i + 1).reduce((s, v) => s + v, 0));
  const a = advanceTax(net, pres ? [cum[3]] : cum, Number(fy), pres);
  return (
    <div className="ut-two">
      <div className="ut-col">
        <Card title="Your estimate" sub="Use the Income tax tool for the year's total tax, then take off TDS / TCS.">
          <div className="ut-grid">
            <Pick label="Financial year" value={fy} onChange={setFy} options={[["2025", "FY 2025-26"], ["2026", "FY 2026-27"]]} />
            <Pick label="Income type" value={pres ? "p" : "n"} onChange={v => setPres(v === "p")} options={[["n", "Regular"], ["p", "Presumptive 44AD / 44ADA"]]} />
            <Money label="Total tax for the year" value={tax} onChange={setTax} />
            <Money label="TDS / TCS already deducted" value={tds} onChange={setTds} />
          </div>
        </Card>
        <Card title="Advance tax paid so far" sub="Amount paid in each instalment (not the running total).">
          <div className="ut-grid">
            {(pres ? [3] : [0, 1, 2, 3]).map(i => <Money key={i} label={["By 15 June", "By 15 September", "By 15 December", "By 15 March"][i]} value={paid[i]} onChange={v => setPaid(p => p.map((x, k) => k === i ? v : x))} />)}
          </div>
        </Card>
      </div>
      <div className="ut-col ut-sticky">
        <Card dark>
          <div className="ut-verdict">{!a.applies ? <>Net tax is under ₹10,000: <b>no advance tax needed</b></> : <>Advance tax payable: <b>{inr(net)}</b></>}</div>
          {a.applies && <table className="ut-sched"><thead><tr><th>Due date</th><th>Pay by then</th><th>Paid</th><th>Interest 234C</th></tr></thead>
            <tbody>{a.rows.map(r => <tr key={r.due}><td>{r.due}<small>{Math.round(r.cumPct * 100)}% of tax</small></td><td>{inr(r.due_amount)}</td><td>{inr(r.paid)}</td><td className={r.interest ? "bad" : ""}>{r.interest ? inr(r.interest) : "—"}</td></tr>)}</tbody></table>}
          {a.applies && <div className="ut-kv"><span>Interest u/s 234C so far</span><b className={a.interest234C ? "bad" : ""}>{inr(a.interest234C)}</b></div>}
          {a.applies && <div className="ut-kv"><span>Still to pay</span><b>{inr(Math.max(0, net - cum[3]))}</b></div>}
          <p className="ut-note">234C: 1% a month on the shortfall: 3 months for each of the first three instalments, 1 month for March. No interest if 12% is paid by June and 36% by September. If less than 90% is paid by 31 March, 234B interest also applies (1% a month).</p>
        </Card>
      </div>
    </div>
  );
}

// ── HRA ───────────────────────────────────────────────────────────────────────────────────────────────────
function Hra() {
  const [basic, setBasic] = useState(0), [hra, setHra] = useState(0), [rent, setRent] = useState(0), [metro, setMetro] = useState(true);
  const [per, setPer] = useState<"y" | "m">("m");
  const k = per === "m" ? 12 : 1;
  const r = hraExemption(basic * k, hra * k, rent * k, metro);
  return (
    <div className="ut-two">
      <Card title="Salary and rent">
        <div className="ut-grid">
          <Pick label="Enter amounts" value={per} onChange={setPer} options={[["m", "Monthly"], ["y", "Yearly"]]} />
          <Pick label="City" value={metro ? "m" : "n"} onChange={v => setMetro(v === "m")} options={[["m", "Metro (50%)"], ["n", "Other (40%)"]]} />
          <Money label="Basic + DA" value={basic} onChange={setBasic} />
          <Money label="HRA received" value={hra} onChange={setHra} />
          <Money label="Rent paid" value={rent} onChange={setRent} />
        </div>
        <p className="ut-note">Metro: Delhi, Mumbai, Kolkata, Chennai. HRA exemption is available only in the old regime.</p>
      </Card>
      <Card dark>
        <div className="ut-verdict">Exempt HRA for the year: <b>{inr(r.exempt)}</b></div>
        <div className="ut-kv"><span>Taxable HRA</span><b>{inr(r.taxable)}</b></div>
        <p className="ut-sub light">The exemption is the lowest of:</p>
        {[["HRA actually received", r.limits[0]], ["Rent paid − 10% of basic + DA", r.limits[1]], [`${metro ? 50 : 40}% of basic + DA`, r.limits[2]]].map(([l, v]) => (
          <div key={l as string} className={"ut-kv" + (v === r.exempt && r.exempt > 0 ? " hit" : "")}><span>{l}</span><b>{inr(v as number)}</b></div>
        ))}
      </Card>
    </div>
  );
}

// ── GST ───────────────────────────────────────────────────────────────────────────────────────────────────
function Gst() {
  const [amt, setAmt] = useState(0), [rate, setRate] = useState(18), [incl, setIncl] = useState(false), [inter, setInter] = useState(false);
  const g = gstSplit(amt, rate, incl, inter);
  const two = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className="ut-two">
      <Card title="Amount">
        <div className="ut-grid">
          <Money label={incl ? "Amount including GST" : "Amount before GST"} value={amt} onChange={setAmt} />
          <Pick label="Amount is" value={incl ? "i" : "e"} onChange={v => setIncl(v === "i")} options={[["e", "Without GST"], ["i", "With GST"]]} />
          <Pick label="Supply" value={inter ? "i" : "s"} onChange={v => setInter(v === "i")} options={[["s", "Same state"], ["i", "Other state"]]} />
        </div>
        <div className="ut-f"><span>GST rate</span><div className="ut-seg wrap">{[0, 0.25, 3, 5, 12, 18, 28, 40].map(r => <button key={r} type="button" className={r === rate ? "on" : ""} onClick={() => setRate(r)}>{r}%</button>)}</div></div>
        <p className="ut-note">From 22 September 2025 most goods are at 5% or 18%, with 40% for luxury and sin goods. 12% and 28% remain for older invoices.</p>
      </Card>
      <Card dark>
        <div className="ut-verdict">Invoice total: <b>{two(g.total)}</b></div>
        <div className="ut-kv"><span>Taxable value</span><b>{two(g.base)}</b></div>
        {inter ? <div className="ut-kv"><span>IGST @ {rate}%</span><b>{two(g.igst)}</b></div> : <>
          <div className="ut-kv"><span>CGST @ {rate / 2}%</span><b>{two(g.cgst)}</b></div>
          <div className="ut-kv"><span>SGST @ {rate / 2}%</span><b>{two(g.sgst)}</b></div></>}
        <div className="ut-kv"><span>Total GST</span><b>{two(g.tax)}</b></div>
      </Card>
    </div>
  );
}

// ── TDS rates ─────────────────────────────────────────────────────────────────────────────────────────────
// [new section (Income-tax Act 2025), old section (1961), payment, rate, threshold]
const TDS: [string, string, string, string, string][] = [
  ["392", "192", "Salary", "Average rate (slab)", "Above the basic exemption"],
  ["393(1) · 5(ii)", "194A", "Interest from bank, co-op bank, post office", "10%", "₹50,000 (₹1 lakh for senior citizens)"],
  ["393(1) · 5(iii)", "194A", "Interest from others", "10%", "₹10,000 in the year"],
  ["393(1) · 6(i)", "194C", "Contractors", "1% individual / HUF · 2% others", "₹30,000 single bill or ₹1 lakh in the year"],
  ["393(1) · 1(ii)", "194H", "Commission or brokerage", "2%", "₹20,000 in the year"],
  ["393(1) · 2(ii)", "194I", "Rent: land, building, furniture", "10%", "₹50,000 a month"],
  ["393(1) · 2(ii)", "194I", "Rent: plant & machinery", "2%", "₹50,000 a month"],
  ["393(1) · 3(i)", "194-IA", "Buying immovable property", "1%", "Price ₹50 lakh or more"],
  ["393(1) · 2(i)", "194-IB", "Rent paid by individuals / HUF (no audit)", "2%", "₹50,000 a month"],
  ["393(1) · 6(iii)", "194J", "Professional fees", "10%", "₹50,000 in the year"],
  ["393(1) · 6(iii)", "194J", "Technical services, royalty for films, call centres", "2%", "₹50,000 in the year"],
  ["393(1) · 6(iii)", "194J", "Director's fees", "10%", "No threshold"],
  ["393(1) · 8(ii)", "194Q", "Buying goods (buyer turnover over ₹10 crore)", "0.1%", "Above ₹50 lakh from one seller in the year"],
  ["393(1) · 8(iv)", "194R", "Business perquisites", "10%", "₹20,000 in the year"],
  ["393(3) · 7", "194T", "Salary, interest, commission to partners", "10%", "₹20,000 in the year"],
  ["393(3) · 5", "194N", "Cash withdrawals", "2%", "Above ₹1 crore in the year (₹3 crore co-op societies)"],
  ["397(2)", "206AA", "Payee without PAN", "20% (5% on goods / e-commerce), or the higher rate", "Applies over the normal rate"],
];
function TdsRates() {
  const [q, setQ] = useState("");
  const rows = TDS.filter(r => !q || r.join(" ").toLowerCase().includes(q.toLowerCase()));
  return (
    <Card title="TDS rates, FY 2026-27 (Income-tax Act 2025)" sub="Common payments by a business to residents. New section with the table serial number, and the old 1961 section it replaces.">
      <input className="ut-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search: rent, contractor, 194J, 393…" aria-label="Search TDS sections" />
      <div className="ut-scroll"><table className="ut-tds"><thead><tr><th>New section · Table Sl.</th><th>Old</th><th>Payment</th><th>Rate</th><th>Deduct when payment exceeds</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td><b>{r[0]}</b></td><td className="old">{r[1]}</td><td>{r[2]}</td><td className="rate">{r[3]}</td><td>{r[4]}</td></tr>)}</tbody></table></div>
      <p className="ut-note">The Income-tax Act 2025 applies to payments made or credited from 1 April 2026; use the old section for earlier payments. Section 393 TDS is listed by sub-section and table serial number. The serial numbers follow published section-by-section guides, not an official CBDT table, so check them against the Act before quoting them in a return.</p>
    </Card>
  );
}
// ── EMI ───────────────────────────────────────────────────────────────────────────────────────────────────
function Emi() {
  const [p, setP] = useState(1000000), [rate, setRate] = useState(9), [yrs, setYrs] = useState(20);
  const e = emi(p, rate, yrs * 12);
  const share = e.totalPaid ? (p / e.totalPaid) * 100 : 100;
  return (
    <div className="ut-two">
      <Card title="Loan">
        <div className="ut-grid">
          <Money label="Loan amount" value={p} onChange={setP} />
          <label className="ut-f"><span>Interest rate (% a year)</span><div className="ut-in"><input inputMode="decimal" value={rate} onChange={e => setRate(num(e.target.value))} /><i>%</i></div></label>
          <label className="ut-f"><span>Tenure (years)</span><div className="ut-in"><input inputMode="numeric" value={yrs} onChange={e => setYrs(Math.min(40, num(e.target.value)))} /><i>yrs</i></div></label>
        </div>
      </Card>
      <Card dark>
        <div className="ut-verdict">Monthly EMI: <b>{inr(e.emi)}</b></div>
        <div className="ut-bar"><i style={{ width: share + "%" }} /></div>
        <div className="ut-kv"><span>Principal</span><b>{inr(p)}</b></div>
        <div className="ut-kv"><span>Total interest</span><b>{inr(e.interest)}</b></div>
        <div className="ut-kv"><span>Total paid over {yrs} years</span><b>{inr(e.totalPaid)}</b></div>
      </Card>
    </div>
  );
}

// ── Amount in words ───────────────────────────────────────────────────────────────────────────────────────
function Words() {
  const [v, setV] = useState(0);
  const [copied, setCopied] = useState(false);
  const w = inWords(v);
  return (
    <div className="ut-two">
      <Card title="Amount"><div className="ut-grid"><Money label="Amount (paise after the point)" value={v} onChange={x => { setV(x); setCopied(false); }} /></div></Card>
      <Card dark>
        <p className="ut-words">{w}</p>
        <button type="button" className="ut-copy" onClick={() => { void navigator.clipboard?.writeText(w); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
      </Card>
    </div>
  );
}

const CSS = `
.ut-wrap{max-width:1240px;margin:0 auto;padding:22px clamp(14px,3vw,28px) 70px;display:flex;flex-direction:column;gap:18px;font-family:${SERIF};color:${HT.ink}}
.ut-tools{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.ut-tool{display:flex;flex-direction:column;gap:3px;text-align:left;padding:12px 14px;border-radius:14px;border:1px solid ${HT.line};background:${HT.paper};cursor:pointer;font:inherit;color:${HT.ink};transition:border-color .15s,transform .15s}
.ut-tool:hover{border-color:${HT.gold};transform:translateY(-1px)}
.ut-tool b{font-size:15px}.ut-tool small{font-size:12px;color:${HT.muted};line-height:1.35}
.ut-tool.on{background:${HT.green};border-color:${HT.green};color:#fff}.ut-tool.on small{color:#B9C7C1}
.ut-two{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:18px;align-items:start}
.ut-col{display:flex;flex-direction:column;gap:18px;min-width:0}
.ut-sticky{position:sticky;top:16px}
.ut-card{background:${HT.paper};border:1px solid ${HT.line};border-radius:20px;padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0}
.ut-card.dark{background:linear-gradient(165deg,#16342D,#0F2620);border-color:#24403A;color:#F6F1E7}
.ut-card h3{margin:0;font-size:18px;font-weight:700}
.ut-sub{margin:-6px 0 0;font-size:13px;color:${HT.muted}}.ut-sub.light{color:#B9C7C1;margin:4px 0 0}
.ut-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px 14px}
.ut-f{display:flex;flex-direction:column;gap:5px;min-width:0}
.ut-f>span{font-size:13px;font-weight:700}
.ut-f small{font-size:11.5px;color:${HT.muted};line-height:1.35}
.ut-in{display:flex;align-items:center;height:42px;border:1px solid ${HT.line};border-radius:12px;background:#fff;padding:0 12px;gap:6px}
.ut-in:focus-within{border-color:${HT.gold};box-shadow:0 0 0 3px rgba(201,162,74,.18)}
.ut-in i{font-style:normal;color:${HT.muted};font-size:14px}
.ut-in input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:inherit;font-size:15px;font-variant-numeric:tabular-nums;color:${HT.ink}}
.ut-seg{display:flex;gap:4px;padding:3px;border-radius:12px;background:#F1EADB;min-height:42px;box-sizing:border-box}
.ut-seg.wrap{flex-wrap:wrap}
.ut-seg button{flex:1;border:none;background:transparent;border-radius:9px;font:inherit;font-size:13.5px;padding:6px 10px;cursor:pointer;color:${HT.ink};white-space:nowrap}
.ut-seg button.on{background:${HT.green};color:#fff}
.ut-verdict{font-size:19px;line-height:1.35}.ut-verdict b{color:#E9C987;font-weight:700}
.ut-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.ut-res{border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:4px;background:rgba(255,255,255,.03);min-width:0}
.ut-res.best{border-color:#E9C987;background:rgba(233,201,135,.08)}
.ut-res-h{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:14px}
.ut-res-h em{font-style:normal;font-size:11px;font-weight:700;background:#E9C987;color:${HT.ink};padding:2px 8px;border-radius:99px}
.ut-big{font-size:clamp(24px,2.6vw,32px);font-variant-numeric:tabular-nums}
.ut-res small{font-size:12px;color:#B9C7C1}
.ut-steps{width:100%;border-collapse:collapse;margin-top:8px;font-size:12.5px;font-variant-numeric:tabular-nums}
.ut-steps td{padding:4px 0;border-top:1px solid rgba(255,255,255,.07);color:#DCE6E1}.ut-steps td:last-child{text-align:right;white-space:nowrap;padding-left:8px}
.ut-steps tr.k td{color:#fff;font-weight:700}
.ut-note{margin:0;font-size:12px;line-height:1.5;color:${HT.muted}}.ut-card.dark .ut-note{color:#9FB2AB}
.ut-kv{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-top:1px solid rgba(255,255,255,.08);font-size:14.5px;font-variant-numeric:tabular-nums}
.ut-kv b{font-weight:700}.ut-kv.hit b{color:#E9C987}.ut-kv.hit span::after{content:" ← lowest";color:#E9C987;font-size:12px}
.bad{color:${HT.rose} !important}
.ut-sched{width:100%;border-collapse:collapse;font-size:13.5px;font-variant-numeric:tabular-nums}
.ut-sched th{text-align:left;font-size:11.5px;font-weight:700;color:#B9C7C1;padding:6px 6px 6px 0;letter-spacing:.04em}
.ut-sched td{padding:8px 6px 8px 0;border-top:1px solid rgba(255,255,255,.08)}.ut-sched td small{display:block;color:#9FB2AB;font-size:11px}
.ut-search{height:42px;border:1px solid ${HT.line};border-radius:12px;padding:0 14px;font:inherit;font-size:14.5px;outline:none;max-width:360px}
.ut-scroll{overflow-x:auto}
.ut-tds{width:100%;border-collapse:collapse;font-size:14px;min-width:760px}
.ut-tds th{text-align:left;font-size:12px;color:${HT.muted};padding:8px 10px;border-bottom:1px solid ${HT.line}}
.ut-tds td{padding:10px;border-bottom:1px solid #F0E9DA;vertical-align:top}.ut-tds td.old{color:${HT.muted};white-space:nowrap}.ut-tds td.rate{font-weight:700;color:${HT.goldInk};white-space:nowrap}
.ut-tds tr:hover td{background:#FBF7EE}
.ut-bar{height:10px;border-radius:99px;background:${HT.rose};overflow:hidden}.ut-bar i{display:block;height:100%;background:${HT.mint}}
.ut-words{font-size:20px;line-height:1.5;margin:0}
.ut-copy{align-self:flex-start;height:38px;padding:0 18px;border-radius:99px;border:none;background:#E9C987;color:${HT.ink};font:inherit;font-weight:700;cursor:pointer}
@media (max-width:980px){.ut-two{grid-template-columns:minmax(0,1fr)}.ut-sticky{position:static}}
@media (max-width:560px){.ut-pair{grid-template-columns:minmax(0,1fr)}}
`;

export default function UtilitiesPage() {
  const [tool, setTool] = useState<Tool>("gstin");
  const [q, setQ] = useState("");
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1) as Tool; if (TOOLS.some(t => t.key === h)) setTool(h); };
    read(); window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const pick = (k: Tool) => { setTool(k); history.replaceState(null, "", "#" + k); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const cur = TOOLS.find(t => t.key === tool)!;
  const shown = TOOLS.filter(t => !q || `${t.label} ${t.blurb} ${t.group}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div style={{ minHeight: "100vh", background: HT.cream }}>
      <style>{CSS + GST_CSS + LAYOUT_CSS}</style>
      <div className="uh">
        <div className="uh-in">
          <span className="uh-eye">Utilities · free tools, not linked to your books</span>
          <h1>{cur.label}</h1>
          <p>{cur.blurb}</p>
        </div>
      </div>
      <div className="ul">
        <aside className="ul-rail" aria-label="Tools">
          <input className="ul-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a tool…" aria-label="Find a tool" />
          {GROUPS.map(g => { const items = shown.filter(t => t.group === g); if (!items.length) return null; return (
            <div key={g} className="ul-grp">
              <div className="ul-gl">{g}</div>
              {items.map(t => (
                <button key={t.key} type="button" className={"ul-it" + (tool === t.key ? " on" : "")} onClick={() => pick(t.key)} aria-current={tool === t.key ? "page" : undefined}>
                  <span><b>{t.label}</b>{t.isNew && <em>New</em>}</span><small>{t.blurb}</small>
                </button>
              ))}
            </div>); })}
        </aside>
        <main className="ut-wrap ul-main">
          {tool === "gstin" && <GstinCheck />}
          {tool === "due" && <DueDates />}
          {tool === "latefee" && <LateFee />}
          {tool === "tax" && <IncomeTax />}
          {tool === "advance" && <AdvanceTax />}
          {tool === "hra" && <Hra />}
          {tool === "gst" && <Gst />}
          {tool === "tds" && <TdsRates />}
          {tool === "emi" && <Emi />}
          {tool === "words" && <Words />}
        </main>
      </div>
    </div>
  );
}

const LAYOUT_CSS = `
.uh{background:radial-gradient(600px 260px at 85% 0%,rgba(201,162,74,.22),transparent 70%),linear-gradient(170deg,#16342D,#0F2620);color:#F6F1E7}
.uh-in{max-width:1320px;margin:0 auto;padding:26px clamp(16px,3vw,32px) 28px}
.uh-eye{font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:#E9C987}
.uh h1{margin:8px 0 4px;font-family:${SERIF};font-style:italic;font-weight:400;font-size:clamp(30px,3.6vw,44px);line-height:1.1;text-wrap:balance}
.uh p{margin:0;color:#B9C7C1;font-size:15px}
.ul{max-width:1320px;margin:0 auto;display:grid;grid-template-columns:260px minmax(0,1fr);gap:8px;align-items:start;padding:0 clamp(8px,2vw,20px)}
.ul-rail{position:sticky;top:12px;margin-top:22px;display:flex;flex-direction:column;gap:14px;max-height:calc(100vh - 24px);overflow-y:auto;padding:4px 4px 20px}
.ul-q{height:40px;border:1px solid ${HT.line};border-radius:12px;padding:0 12px;font:inherit;font-size:14px;background:#fff;outline:none}.ul-q:focus{border-color:${HT.gold}}
.ul-grp{display:flex;flex-direction:column;gap:3px}
.ul-gl{font-size:11.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6B5A2E;padding:0 10px 4px}
.ul-it{display:flex;flex-direction:column;gap:1px;text-align:left;padding:9px 12px;border-radius:12px;border:1px solid transparent;background:none;font:inherit;color:${HT.ink};cursor:pointer}
.ul-it span{display:flex;align-items:center;gap:7px}.ul-it b{font-size:14.5px;font-weight:600}
.ul-it em{font-style:normal;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;background:#E9C987;color:${HT.ink};padding:1px 7px;border-radius:99px}
.ul-it small{font-size:12px;color:${HT.muted};line-height:1.35}
.ul-it:hover{background:${HT.paper};border-color:${HT.line}}
.ul-it.on{background:${HT.green};color:#fff}.ul-it.on small{color:#B9C7C1}
.ul-it:focus-visible{outline:3px solid ${HT.gold};outline-offset:1px}
.ul-main{max-width:none;margin:0;padding-top:22px}
@media (max-width:900px){
  .ul{grid-template-columns:minmax(0,1fr)}
  .ul-rail{position:static;max-height:none;margin-top:14px;flex-direction:row;overflow-x:auto;gap:6px;padding:2px 4px 6px}
  .ul-q,.ul-gl,.ul-it small{display:none}
  .ul-grp{flex-direction:row;gap:6px}
  .ul-it{flex:none;border-color:${HT.line};background:${HT.paper};padding:8px 14px;border-radius:99px}
  .ul-main{padding-top:10px}
}
`;