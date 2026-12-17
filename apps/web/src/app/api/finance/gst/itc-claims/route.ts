import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { docKey } from "@/lib/itcClaims";
import type { TwoBDoc } from "@/lib/itcMatch";
import { logAudit } from "@/lib/audit";

// GSTR-3B ITC chosen from GSTR-2B. GET ?business_id → every saved claim / carried-forward invoice.
// POST {business_id, month, docs, claimed: keys[], ineligible?: keys[]} → saves the month: chosen = claimed in this
// month; not chosen = carried forward (offered again next month); ineligible = never offered again.
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const NEEDS = "Saving ITC choices needs a one-time setup: run 2026-12-17_itc_claims.sql in Supabase.";
const missing = (m?: string) => /fw_fin_itc_claims|does not exist|schema cache/i.test(m ?? "");

export async function GET(req: NextRequest) {
  const bizId = new URL(req.url).searchParams.get("business_id");
  const gate = await requireBusiness(req, bizId);
  if (gate instanceof NextResponse) return gate;
  const { data, error } = await sb.from("fw_fin_itc_claims").select("*").eq("business_id", bizId!).limit(20000);
  if (error) return missing(error.message) ? NextResponse.json({ saved: [], setup_needed: NEEDS }) : serverError("itc-claims", error);
  return NextResponse.json({ saved: data ?? [] });
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { business_id?: string; month?: string; docs?: (TwoBDoc & { firstPeriod?: string })[]; claimed?: string[]; ineligible?: string[] };
    const gate = await requireBusiness(req, b.business_id, { write: true });
    if (gate instanceof NextResponse) return gate;
    const month = String(b.month ?? "");
    if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Choose the month." }, { status: 400 });
    const claimed = new Set(b.claimed ?? []), inel = new Set(b.ineligible ?? []);
    const rows = (b.docs ?? []).slice(0, 20000).map(d => {
      const key = docKey(d);
      const status = inel.has(key) ? "ineligible" : claimed.has(key) ? "claimed" : "deferred";
      return {
        business_id: b.business_id, doc_key: key, gstin: d.gstin, supplier: d.supplier?.slice(0, 200) ?? null, doc_no: d.docNo?.slice(0, 60) ?? null,
        doc_date: /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null, is_note: !!d.note, rcm: !!d.rcm,
        taxable: d.taxable || 0, igst: d.igst || 0, cgst: d.cgst || 0, sgst: d.sgst || 0, cess: d.cess || 0,
        first_period: d.firstPeriod && /^\d{4}-\d{2}$/.test(d.firstPeriod) ? d.firstPeriod : month,
        status, claimed_period: status === "claimed" ? month : null, updated_at: new Date().toISOString(),
      };
    });
    if (!rows.length) return NextResponse.json({ error: "No GSTR-2B invoices to save." }, { status: 400 });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from("fw_fin_itc_claims").upsert(rows.slice(i, i + 500), { onConflict: "business_id,doc_key" });
      if (error) return missing(error.message) ? NextResponse.json({ error: NEEDS }, { status: 503 }) : serverError("itc-claims save", error, "Couldn't save the ITC choices.");
    }
    const n = (s: string) => rows.filter(r => r.status === s).length;
    await logAudit(sb, { businessId: b.business_id!, actor: gate.user.id, action: "itc_claims", source: "gst", detail: { month, claimed: n("claimed"), carried: n("deferred"), ineligible: n("ineligible") } });
    return NextResponse.json({ ok: true, claimed: n("claimed"), carried: n("deferred"), ineligible: n("ineligible") });
  } catch (e) {
    return serverError("itc-claims", e, "Couldn't save the ITC choices.");
  }
}
