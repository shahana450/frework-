import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { buildGstr1, GSTIN_RE, stateCode, STATE_CODES } from "@/lib/gstr1";
import { docsFromTemplate, type TemplateRow } from "@/lib/gstr1Template";
import { logAudit } from "@/lib/audit";
import { fileToShelf, fyOfDate } from "@/lib/shelf";

// GSTR-1 Computation tab.
// POST {action:"override", business_id, journal_id, gstin?, pos?, include?} — corrects one entry for GSTR-1 (saved on
//   the entry; a GSTIN is also saved on the customer so later months pick it up). Amounts are never changed here.
// POST {action:"from_rows", business_id, month, rows} — GSTR-1 straight from a filled computation template.
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const NAME_OF = Object.fromEntries(Object.entries(STATE_CODES).map(([n, c]) => [c, n.replace(/\b\w/g, x => x.toUpperCase())]));

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { action?: string; business_id?: string; journal_id?: string; gstin?: string | null; pos?: string | null; include?: boolean | null; month?: string; rows?: TemplateRow[]; party?: string | null; hsn_by_rate?: Record<string, string> };
    const gate = await requireBusiness(req, b.business_id, { write: true });
    if (gate instanceof NextResponse) return gate;
    const bizId = b.business_id!;

    if (b.action === "override") {
      const { data: j } = await sb.from("fw_fin_journals").select("id,metadata,party_name,contact_id").eq("id", String(b.journal_id ?? "")).eq("business_id", bizId).maybeSingle();
      if (!j) return NextResponse.json({ error: "Entry not found." }, { status: 404 });
      const meta = (j.metadata ?? {}) as Record<string, unknown>;
      const cur = { ...((meta.gstr1 ?? {}) as Record<string, unknown>) };
      if ("gstin" in b) {
        const g = String(b.gstin ?? "").toUpperCase().replace(/\s/g, "");
        if (g && !GSTIN_RE.test(g)) return NextResponse.json({ error: `"${g}" isn't a valid GSTIN (15 characters, like 32ABCDE1234F1Z5).` }, { status: 400 });
        if (g) cur.gstin = g; else delete cur.gstin;
      }
      if ("pos" in b) { const p = stateCode(b.pos ?? ""); if (p) cur.pos = p; else delete cur.pos; }
      if ("include" in b) { if (b.include === null) delete cur.include; else cur.include = !!b.include; }
      const { error } = await sb.from("fw_fin_journals").update({ metadata: { ...meta, gstr1: cur } }).eq("id", j.id).eq("business_id", bizId);
      if (error) return serverError("gst/computation override", error, "Couldn't save the change.");
      // Save the GSTIN on the customer too, so every month's GSTR-1 knows it
      const party = (b.party ?? j.party_name ?? "").trim();
      if (cur.gstin && party) {
        const g = String(cur.gstin), state = NAME_OF[g.slice(0, 2)] ?? null;
        const { data: c } = j.contact_id ? await sb.from("fw_fin_contacts").select("id,gstin").eq("id", j.contact_id).maybeSingle() : await sb.from("fw_fin_contacts").select("id,gstin").eq("business_id", bizId).ilike("name", party).limit(1).maybeSingle();
        if (c) { if (!c.gstin) await sb.from("fw_fin_contacts").update({ gstin: g, state }).eq("id", c.id); }
        else await sb.from("fw_fin_contacts").insert({ business_id: bizId, name: party, type: "customer", gstin: g, state, is_active: true }).then(() => null, () => null);
      }
      await logAudit(sb, { businessId: bizId, actor: gate.user.id, action: "gstr1_override", source: "gst", detail: { journal_id: j.id, ...cur } });
      return NextResponse.json({ ok: true, gstr1: cur });
    }

    if (b.action === "from_rows") {
      const month = String(b.month ?? "");
      if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Choose the month." }, { status: 400 });
      const rows = (b.rows ?? []).slice(0, 20000);
      if (!rows.length) return NextResponse.json({ error: "No rows found in the template." }, { status: 400 });
      const { data: biz } = await sb.from("fw_fin_businesses").select("gstin,state").eq("id", bizId).single();
      const gstin = String(biz?.gstin ?? "").toUpperCase();
      const { docs, problems } = docsFromTemplate(rows, month, biz?.state ?? null, b.hsn_by_rate ?? {});
      const result = buildGstr1(gstin, biz?.state ?? null, month, docs);
      for (const t of problems) result.issues.unshift({ level: "warn", text: t });
      await logAudit(sb, { businessId: bizId, actor: gate.user.id, action: "gstr1_from_template", source: "gst", detail: { month, rows: rows.length } });
      return NextResponse.json({ ...result, fileName: `GSTR1_${gstin || "GSTIN"}_${month.slice(5, 7)}${month.slice(0, 4)}.json` });
    }
    // Save the uploaded computation for the month (kept on the Shelf, GST rack) / read the latest one back
    if (b.action === "save_template" || b.action === "get_template") {
      const month = String(b.month ?? "");
      if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Choose the month." }, { status: 400 });
      const fileName = `GSTR1-template-${month}.json`;
      const { data: biz } = await sb.from("fw_fin_businesses").select("gstin,state").eq("id", bizId).single();
      const gstin = String(biz?.gstin ?? "").toUpperCase();
      const build = (rows: TemplateRow[], hsn: Record<string, string>) => {
        const { docs, problems } = docsFromTemplate(rows, month, biz?.state ?? null, hsn);
        const result = buildGstr1(gstin, biz?.state ?? null, month, docs);
        for (const t of problems) result.issues.unshift({ level: "warn", text: t });
        return { ...result, fileName: `GSTR1_${gstin || "GSTIN"}_${month.slice(5, 7)}${month.slice(0, 4)}.json` };
      };
      if (b.action === "save_template") {
        const rows = (b.rows ?? []).slice(0, 20000);
        if (!rows.length) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
        const result = build(rows, b.hsn_by_rate ?? {});
        const label = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
        const saved_at = new Date().toISOString();
        const body = JSON.stringify({ month, rows, hsn_by_rate: b.hsn_by_rate ?? {}, totals: result.totals, saved_at });
        // A newer save replaces the older one for the month
        await sb.from("fw_fin_shelf_items").update({ deleted_at: saved_at }).eq("business_id", bizId).eq("file_name", fileName).is("deleted_at", null);
        const r = await fileToShelf(sb, { businessId: bizId, actorId: gate.user.id, rack: "gst", title: `GSTR-1 computation (template) · ${label}`, fileName, mime: "application/json",
          bytes: new TextEncoder().encode(body), source: "gstr1", fy: fyOfDate(`${month}-01`), period: label, docType: "GSTR-1 template" });
        if (!r) return NextResponse.json({ error: "Couldn't save it on the Shelf." }, { status: 500 });
        await sb.from("fw_fin_shelf_items").update({ deleted_at: null }).eq("id", r.id);
        await logAudit(sb, { businessId: bizId, actor: gate.user.id, action: "gstr1_template_saved", source: "gst", detail: { month, rows: rows.length } });
        return NextResponse.json({ ok: true, saved_at, ...result });
      }
      const { data: it } = await sb.from("fw_fin_shelf_items").select("file_path,created_at").eq("business_id", bizId).eq("file_name", fileName).is("deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!it) return NextResponse.json({ saved: null });
      const { data: blob } = await sb.storage.from("shelf").download(it.file_path);
      if (!blob) return NextResponse.json({ saved: null });
      const s = JSON.parse(await blob.text()) as { rows: TemplateRow[]; hsn_by_rate?: Record<string, string>; saved_at?: string };
      return NextResponse.json({ saved: { rows: s.rows, hsn_by_rate: s.hsn_by_rate ?? {}, saved_at: s.saved_at ?? it.created_at, ...build(s.rows, s.hsn_by_rate ?? {}) } });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return serverError("gst/computation", e, "Something went wrong.");
  }
}
