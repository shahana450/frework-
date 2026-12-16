import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { loadQueryBooks } from "@/lib/intentEngine";
import { cashFindings, personalFindings, priceFindings, depreciationProposals, recurringGaps } from "@/lib/checks";
import { fileToShelf, fyOfDate } from "@/lib/shelf";

// Checks page: cash rules, personal spending, supplier price rises, year-end proposals, licences. GET runs them for
// the chosen year (no AI); POST {licence} files a licence or registration on the Shelf with its expiry date.
export const maxDuration = 60;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const bizId = q.get("business_id");
  const gate = await requireBusiness(req, bizId);
  if (gate instanceof NextResponse) return gate;
  try {
    const fyId = q.get("fy_id");
    const { data: fy } = fyId && !fyId.startsWith("auto-")
      ? await sb.from("fw_fin_financial_years").select("id,label,start_date,end_date").eq("id", fyId).eq("business_id", bizId!).maybeSingle()
      : await sb.from("fw_fin_financial_years").select("id,label,start_date,end_date").eq("business_id", bizId!).eq("is_current", true).maybeSingle();
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const y = today.slice(5) >= "04-01" ? +today.slice(0, 4) : +today.slice(0, 4) - 1;
    const start = fy?.start_date ?? `${y}-04-01`, end = fy?.end_date ?? `${y + 1}-03-31`;
    const [books, purch, lic] = await Promise.all([
      loadQueryBooks(sb, bizId!, end),
      sb.from("fw_fin_journals").select("date,party_name,metadata").eq("business_id", bizId!).eq("status", "posted").gte("date", start).lte("date", end).not("metadata->gst_invoice", "is", null).limit(3000),
      sb.from("fw_fin_shelf_items").select("id,title,reference,authority,reply_due,status,file_name").eq("business_id", bizId!).eq("rack", "registrations").is("deleted_at", null).not("reply_due", "is", null).order("reply_due"),
    ]);
    if (books.error) return serverError("checks", books.error, "Couldn't read your books.");
    const accounts = books.accounts.map(a => ({ id: a.id, name: a.name, type: a.type, sub_type: a.sub_type }));
    const purchases = ((purch.data ?? []) as { date: string; party_name: string | null; metadata: { gst_invoice?: { supplier_gstin?: string | null; items?: { desc?: string; qty?: number; rate?: number; taxable?: number }[] } } | null }[])
      .filter(p => p.metadata?.gst_invoice?.items?.length && (p.metadata.gst_invoice.supplier_gstin !== undefined || true))
      .map(p => ({ date: p.date, party: p.party_name ?? "Supplier", items: p.metadata!.gst_invoice!.items! }));
    const upTo = end < today ? end : today;
    return NextResponse.json({
      period: { from: start, to: end, label: fy?.label ? `FY ${String(fy.label).replace(/^FY\s*/i, "")}` : `FY ${y}-${String(y + 1).slice(2)}`, fy_id: fy?.id ?? null },
      cash: cashFindings(accounts, books.journals, start, end),
      personal: personalFindings(accounts, books.journals, start, end),
      prices: priceFindings(purchases),
      depreciation: depreciationProposals(accounts, books.journals, start, end),
      gaps: recurringGaps(accounts, books.journals, start, upTo),
      licences: lic.data ?? [],
    });
  } catch (e) {
    return serverError("checks", e, "Couldn't run the checks.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const bizId = String(form.get("business_id") ?? "");
    const gate = await requireBusiness(req, bizId, { write: true });
    if (gate instanceof NextResponse) return gate;
    const file = form.get("file") as File | null;
    const title = String(form.get("title") ?? "").trim().slice(0, 120);
    const expiry = String(form.get("expiry") ?? "");
    if (!title) return NextResponse.json({ error: "Name the licence, e.g. FSSAI licence or Trade licence." }, { status: 400 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return NextResponse.json({ error: "Choose the expiry (renewal) date." }, { status: 400 });
    if (!file?.size) return NextResponse.json({ error: "Attach the certificate (photo or PDF)." }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "File too large (max 10 MB)." }, { status: 413 });
    const r = await fileToShelf(sb, {
      businessId: bizId, actorId: gate.user.id, rack: "registrations", title, fileName: file.name, mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()),
      source: "upload", fy: fyOfDate(new Date().toISOString().slice(0, 10)), docType: "Licence / registration",
      reference: String(form.get("number") ?? "").trim().slice(0, 80) || null, authority: String(form.get("authority") ?? "").trim().slice(0, 120) || null, replyDue: expiry,
    });
    if (!r) return NextResponse.json({ error: "Couldn't save it on the Shelf. Try again." }, { status: 500 });
    // A file filed before under another rack is moved, not duplicated: make sure this copy carries the expiry
    await sb.from("fw_fin_shelf_items").update({ reply_due: expiry, status: "open", rack: "registrations", title }).eq("id", r.id).eq("business_id", bizId);
    return NextResponse.json({ ok: true, id: r.id });
  } catch (e) {
    return serverError("checks/licence", e, "Couldn't save the licence.");
  }
}
