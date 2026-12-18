"use client";
// File GSTR-1 on the GST portal from FreBook: prepare (save + proceed, then the portal's own summary next to ours) →
// EVC OTP to the authorised signatory → File. Filing can't be undone, so the last step needs a tick and the OTP.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** Every error the GST portal listed, with the invoice / note it belongs to. Exported for tests. */
export function portalErrorList(report: unknown): { doc: string; msg: string }[] {
  const out: { doc: string; msg: string }[] = [];
  const walk = (x: unknown, doc: string) => {
    if (Array.isArray(x)) { x.forEach(y => walk(y, doc)); return; }
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    const here = [o.inum ?? o.nt_num, o.ctin].filter(Boolean).join(" · ") || doc;
    const msg = o.error_msg ?? o.error_message;
    if (typeof msg === "string" && msg) out.push({ doc: here || "Return", msg: `${msg}${o.error_cd ? ` (${o.error_cd})` : ""}` });
    for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, here);
  };
  walk(report, "");
  return out;
}
import Link from "next/link";
import type { Gstr1 } from "@/lib/gstr1";
import type { Gstr1Summary } from "@/lib/gstTaxpayer";

const C = { line: "#E6DFD0", ink: "#10241F", muted: "#5E6B66", primary: "#12352D", pos: "#0B7A55", posSoft: "#E3F6EE", neg: "#B4321F", negSoft: "#FDECEA", warn: "#865C1B", warnSoft: "#FFF4DB" };
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const fmt = (n: number | undefined) => (n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Step = "start" | "preparing" | "review" | "otp" | "filing" | "filed";

export default function Gstr1FilePanel({ bizId, month, monthLabel, ours, blocked, source = "books" }: { bizId: string; month: string; monthLabel: string; ours: Gstr1["totals"]; blocked: number; source?: "books" | "template" }) {
  const [step, setStep] = useState<Step>("start");
  const [err, setErr] = useState("");
  const [portalErrors, setPortalErrors] = useState<unknown>(null);
  const [reconnect, setReconnect] = useState(false);
  const [summary, setSummary] = useState<Gstr1Summary | null>(null);
  const [pan, setPan] = useState("");
  const [otp, setOtp] = useState("");
  const [sure, setSure] = useState(false);
  const [arn, setArn] = useState("");
  const [who, setWho] = useState<{ name: string; gstin: string } | null>(null);
  const [okBiz, setOkBiz] = useState(false);
  useEffect(() => { supabase.from("fw_fin_businesses").select("name,gstin").eq("id", bizId).maybeSingle().then(({ data }) => setWho(data ? { name: data.name, gstin: String(data.gstin ?? "") } : null)); setOkBiz(false); }, [bizId, month]);

  const call = async (body: Record<string, unknown>) => {
    const r = await fetch("/api/finance/gst-file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, month, source, ...body }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "That didn't go through."); setReconnect(!!d.reconnect); setPortalErrors(d.portal_errors ?? null); }
    return r.ok ? d : null;
  };

  async function prepare() {
    setErr(""); setPortalErrors(null); setStep("preparing");
    const d = await call({ action: "prepare" });
    if (!d) { setStep("start"); return; }
    setSummary(d.summary); setStep("review");
  }
  async function sendOtp() {
    setErr("");
    if (await call({ action: "otp", pan })) setStep("otp");
  }
  async function file() {
    setErr(""); setStep("filing");
    const d = await call({ action: "file", pan, otp, confirm: true });
    setOtp("");
    if (!d) { setStep("otp"); return; }
    setArn(d.arn ?? ""); setStep("filed");
  }

  // The portal's figures next to FreBook's, by section
  const ourBy = new Map(ours.map(t => [t.section.toUpperCase().replace(/[^A-Z]/g, ""), t]));
  const portalRows = (summary?.sec_sum ?? []).filter(s => (s.ttl_rec ?? 0) > 0 || (s.ttl_val ?? 0) > 0);
  const input: React.CSSProperties = { height: 40, borderRadius: 10, border: `1px solid ${C.line}`, padding: "0 12px", fontSize: 14, color: C.ink };
  const primary: React.CSSProperties = { height: 40, padding: "0 18px", borderRadius: 10, border: "none", background: C.primary, color: "#FFFFFF", fontWeight: 800, fontSize: 14, cursor: "pointer" };

  return (
    <section aria-label="File GSTR-1 on the GST portal" style={{ background: "#FFFDF8", border: `1px solid ${C.line}`, borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <b style={{ fontSize: 15 }}>File on the GST portal</b>
        <span style={{ fontSize: 12.5, color: C.muted }}>{source === "template" ? "Uploads the saved computation sheet." : "Uploads FreBook's GSTR-1 from your books."} Needs the portal connected (OTP) and, to file, the signatory&apos;s EVC OTP.</span>
      </div>

      {step === "filed" ? (
        <div style={{ padding: "14px 16px", borderRadius: 10, background: C.posSoft, color: C.pos, fontWeight: 700 }}>
          ✅ GSTR-1 for {monthLabel} filed.{arn ? <> ARN <span style={{ fontFamily: MONO }}>{arn}</span>.</> : " The ARN will show once the portal confirms it."} It now shows as Filed ✓ on your home page.
        </div>
      ) : step === "start" || step === "preparing" ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, lineHeight: 1.5, width: "100%" }}>
            <input type="checkbox" checked={okBiz} onChange={e => setOkBiz(e.target.checked)} style={{ marginTop: 3 }} />
            <span>Upload to the GST portal for <b>{who?.name ?? "this business"}</b>, GSTIN <b style={{ fontFamily: MONO }}>{who?.gstin || "—"}</b>, return period <b>{monthLabel}</b>. These invoices belong to this GSTIN and month.</span>
          </label>
          <button onClick={prepare} disabled={step === "preparing" || blocked > 0 || !okBiz} style={{ ...primary, opacity: step === "preparing" || blocked > 0 || !okBiz ? 0.5 : 1 }}>
            {step === "preparing" ? "Uploading to the portal…" : "1. Upload to the portal & get its summary"}
          </button>
          <span style={{ fontSize: 12.5, color: C.muted }}>{blocked > 0 ? `Fix the ${blocked} problem${blocked === 1 ? "" : "s"} above first.` : "Saves the return as a draft on the portal. Nothing is filed yet."}</span>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>2. Check the portal&apos;s summary — this is what will be filed</div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
              <thead><tr style={{ background: "#F8F3E8", color: C.muted, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                {["Section", "Docs", "Portal value", "Portal tax", "FreBook value", ""].map((h, i) => <th key={i} style={{ padding: "8px 12px", textAlign: i < 2 ? "left" : "right" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {portalRows.length === 0 ? <tr><td colSpan={6} style={{ padding: 12, color: C.muted }}>Nil return — no outward supplies for {monthLabel}.</td></tr>
                  : portalRows.map(s => {
                    const ourT = ourBy.get(s.sec_nm.toUpperCase().replace(/[^A-Z]/g, ""));
                    const match = !ourT || Math.abs((ourT.taxable ?? 0) - (s.ttl_val ?? 0)) < 1;
                    return (
                      <tr key={s.sec_nm} style={{ borderTop: `1px solid ${C.line}` }}>
                        <td style={{ padding: "8px 12px", fontWeight: 700 }}>{s.sec_nm}</td>
                        <td style={{ padding: "8px 12px" }}>{s.ttl_rec ?? 0}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right", fontFamily: MONO }}>{fmt(s.ttl_val)}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right", fontFamily: MONO }}>{fmt(s.ttl_tax ?? (s.ttl_igst ?? 0) + (s.ttl_cgst ?? 0) + (s.ttl_sgst ?? 0))}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right", fontFamily: MONO, color: C.muted }}>{ourT ? fmt(ourT.taxable) : "—"}</td>
                        <td style={{ padding: "8px 12px", textAlign: "right" }}>{ourT && <span style={{ fontSize: 12, fontWeight: 800, padding: "2px 7px", borderRadius: 999, background: match ? C.posSoft : C.warnSoft, color: match ? C.pos : C.warn }}>{match ? "Matches" : "Differs"}</span>}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>3. File with EVC</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input id="gst-pan" aria-label="Authorised signatory PAN" placeholder="Signatory PAN" value={pan} onChange={e => setPan(e.target.value.toUpperCase().slice(0, 10))} style={{ ...input, width: 160, letterSpacing: 1, fontWeight: 700 }} autoComplete="off" />
            <button onClick={sendOtp} disabled={!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)} style={{ ...primary, background: "#FFFDF8", color: C.primary, border: `1px solid ${C.primary}`, opacity: /^[A-Z]{5}\d{4}[A-Z]$/.test(pan) ? 1 : 0.5 }}>{step === "otp" ? "Send again" : "Send EVC OTP"}</button>
            {step !== "review" && <input id="gst-evc" aria-label="EVC OTP" inputMode="numeric" placeholder="6-digit OTP" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} style={{ ...input, width: 140, letterSpacing: 4, fontWeight: 800 }} autoComplete="one-time-code" />}
          </div>
          {step !== "review" && (
            <>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, lineHeight: 1.5 }}>
                <input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} style={{ marginTop: 3 }} />
                I have checked the portal&apos;s summary above. File GSTR-1 for {monthLabel} — once filed it can&apos;t be changed (corrections go in a later month&apos;s amendment).
              </label>
              <div><button onClick={file} disabled={!sure || otp.length !== 6 || step === "filing"} style={{ ...primary, background: C.pos, opacity: !sure || otp.length !== 6 || step === "filing" ? 0.5 : 1 }}>{step === "filing" ? "Filing…" : `File GSTR-1 for ${monthLabel}`}</button></div>
            </>
          )}
        </>
      )}

      {err && (
        <div role="alert" style={{ padding: "10px 12px", borderRadius: 10, background: C.negSoft, color: C.neg, fontSize: 13.5, fontWeight: 600 }}>
          {err} {reconnect && <Link href="/finance/shelf?rack=gst" style={{ color: C.primary }}>Open Shelf → GST portal →</Link>}
          {portalErrors != null && (() => {
            const list = portalErrorList(portalErrors);
            return list.length
              ? <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, fontWeight: 400, color: C.ink, maxHeight: 240, overflow: "auto", lineHeight: 1.55 }}>{list.slice(0, 50).map((e, i) => <li key={i}><b>{e.doc}</b>: {e.msg}</li>)}</ul>
              : <details style={{ marginTop: 8, fontWeight: 400, color: C.ink }}><summary style={{ cursor: "pointer" }}>The portal&apos;s full reply</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 220, overflow: "auto" }}>{JSON.stringify(portalErrors, null, 2)}</pre></details>;
          })()}
          {portalErrors != null && <div style={{ marginTop: 8, fontSize: 12.5, fontWeight: 400, color: C.ink }}>The portal now holds this as a <b>draft</b> for GSTIN {who?.gstin} · {monthLabel} — nothing is filed. Correct the invoices and upload again (it replaces them), or remove the draft on the GST portal (Returns → GSTR-1 → Reset).</div>}
        </div>
      )}
    </section>
  );
}
