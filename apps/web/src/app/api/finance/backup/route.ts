import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, requireUser, serverError, isAdminEmail } from "@/lib/apiAuth";
import { logAudit } from "@/lib/audit";
import { businessLimit, planLabel, PAYMENTS_LIVE } from "@/lib/plans";
import { buildBackup, readBackup, remapBackup, parentsFirst, insertRows, backupFileName, BACKUP_TABLES } from "@/lib/backup";

// Backup & Restore. GET ?business_id → a .frebook file of that business (through a short-lived download link, so
// big books aren't cut off). POST {action:"upload-url"} → where the browser puts a file to restore;
// POST {action:"restore", path} → a NEW business made from it. Existing books are never changed.
export const maxDuration = 300;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const BUCKET = "shelf";

export async function GET(req: NextRequest) {
  const bizId = new URL(req.url).searchParams.get("business_id");
  const gate = await requireBusiness(req, bizId, { action: "export_data" });
  if (gate instanceof NextResponse) return gate;
  try {
    const { bytes, file } = await buildBackup(sb, bizId!);
    const name = backupFileName(String(file.business.name ?? ""));
    await logAudit(sb, { businessId: bizId!, actor: gate.user.id, action: "backup_download", source: "settings", detail: file.counts });
    const path = `backups/${bizId}/${Date.now()}.frebook`;
    const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: "application/octet-stream", upsert: false });
    if (!up.error) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600, { download: name });
      if (data?.signedUrl) return NextResponse.json({ url: data.signedUrl, name, counts: file.counts, bytes: bytes.length });
    }
    // Storage unavailable: send the file itself (fine for all but very large books)
    return new NextResponse(bytes as unknown as BodyInit, { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return serverError("backup", e, "Couldn't make the backup. Please try again.");
  }
}

export async function POST(req: NextRequest) {
  const user = await requireUser(req);
  if (user instanceof NextResponse) return user;
  const body = await req.json().catch(() => ({})) as { action?: string; path?: string };

  if (body.action === "upload-url") {
    const path = `restores/${user.id}/${crypto.randomUUID()}.frebook`;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return serverError("backup/upload-url", error, "Couldn't start the upload.");
    return NextResponse.json({ path, token: data.token, bucket: BUCKET });
  }

  if (body.action !== "restore") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const path = String(body.path ?? "");
  if (!path.startsWith(`restores/${user.id}/`)) return NextResponse.json({ error: "Upload the backup file again." }, { status: 400 });

  let newBiz: string | null = null;
  const made: { table: string; ids: string[] }[] = [];
  try {
    const dl = await sb.storage.from(BUCKET).download(path);
    if (dl.error || !dl.data) return NextResponse.json({ error: "The uploaded file wasn't found. Upload it again." }, { status: 400 });
    const bytes = new Uint8Array(await dl.data.arrayBuffer());
    await sb.storage.from(BUCKET).remove([path]);
    let file;
    try { file = readBackup(bytes); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 422 }); }

    // The plan's business limit applies to a restored business like any other
    const [{ data: sub }, { count }] = await Promise.all([
      sb.from("fw_fin_subscriptions").select("plan,status,subscription_ends_at").eq("user_id", user.id).maybeSingle(),
      sb.from("fw_fin_businesses").select("id", { count: "exact", head: true }).eq("owner_id", user.id).is("deleted_at", null),
    ]);
    const live = !!sub && (sub.status === "active" || sub.status === "trial") && (!sub.subscription_ends_at || sub.subscription_ends_at > new Date().toISOString());
    const limit = isAdminEmail(user.email) || !PAYMENTS_LIVE ? null : live ? businessLimit(sub!.plan, sub!.status) : 1;
    if (limit !== null && (count ?? 0) >= limit) return NextResponse.json({ error: `Your ${live ? planLabel(sub!.plan) : "free"} plan keeps ${limit} business${limit === 1 ? "" : "es"}. Upgrade to restore this one as another business.`, code: "plan_limit" }, { status: 402 });

    newBiz = crypto.randomUUID();
    const { tables, business } = remapBackup(file, newBiz, user.id);
    const when = new Date(file.exported_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    const name = `${String(business.name ?? "Business")} (restored ${when})`.slice(0, 120);
    const bizRow = { ...business, id: newBiz, owner_id: user.id, name, is_active: true };
    let bErr = (await sb.from("fw_fin_businesses").insert(bizRow)).error;
    // A column this database doesn't have (backup from a newer/older FreBook): leave it out
    for (let i = 0; bErr && i < 10; i++) {
      const col = /'([^']+)' column|column "([^"]+)"/.exec(bErr.message);
      const c = col?.[1] ?? col?.[2];
      if (!c || !(c in bizRow)) break;
      delete (bizRow as Record<string, unknown>)[c];
      bErr = (await sb.from("fw_fin_businesses").insert(bizRow)).error;
    }
    if (bErr) throw new Error(`business: ${bErr.message}`);

    // Entries can't go into a locked year: years are restored open, then locked again once everything is in
    const lockedYears = (tables.fw_fin_financial_years ?? []).filter(y => y.is_locked).map(y => String(y.id));
    for (const y of tables.fw_fin_financial_years ?? []) y.is_locked = false;
    for (const t of BACKUP_TABLES) {
      const rows = tables[t.table];
      if (!rows?.length) continue;
      made.push({ table: t.table, ids: rows.map(r => String(r.id)) });
      for (const layer of parentsFirst(rows)) await insertRows(sb, t.table, layer);
    }
    if (lockedYears.length) await sb.from("fw_fin_financial_years").update({ is_locked: true }).in("id", lockedYears);
    await logAudit(sb, { businessId: newBiz, actor: user.id, action: "backup_restore", source: "settings", detail: { from: String(file.business.name ?? ""), exported_at: file.exported_at, ...file.counts } });
    return NextResponse.json({ ok: true, business_id: newBiz, name, counts: file.counts });
  } catch (e) {
    // Half a restore is worse than none: remove what was added
    if (newBiz) {
      for (const m of [...made].reverse()) for (let i = 0; i < m.ids.length; i += 300) await sb.from(m.table).delete().in("id", m.ids.slice(i, i + 300)).then(() => null, () => null);
      const del = await sb.from("fw_fin_businesses").delete().eq("id", newBiz).then(r => r.error, e => e);
      // Anything the database wouldn't remove: hide the half-made business (purged with other deleted ones)
      if (del) await sb.from("fw_fin_businesses").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", newBiz).then(() => null, () => null);
    }
    return serverError("backup/restore", e, "Couldn't restore this backup. Nothing was changed.");
  }
}
