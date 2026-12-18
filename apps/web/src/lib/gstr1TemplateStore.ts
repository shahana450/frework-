// The GSTR-1 computation sheet saved for a month on the Computation tab (kept on the Shelf as JSON), rebuilt into
// GSTR-1 — used by the Computation tab, GSTR-3B and "upload to the GST portal".
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildGstr1 } from "./gstr1";
import { docsFromTemplate, type TemplateRow } from "./gstr1Template";

export const templateFileName = (month: string) => `GSTR1-template-${month}.json`;

export function buildFromTemplate(gstin: string, state: string | null, month: string, rows: TemplateRow[], hsn: Record<string, string>) {
  const { docs, problems } = docsFromTemplate(rows, month, state, hsn);
  const result = buildGstr1(gstin, state, month, docs);
  for (const t of problems) result.issues.unshift({ level: /outside/.test(t) ? "error" : "warn", text: t });
  return { ...result, fileName: `GSTR1_${gstin || "GSTIN"}_${month.slice(5, 7)}${month.slice(0, 4)}.json` };
}

export async function loadSavedTemplate(sb: SupabaseClient, bizId: string, month: string) {
  const { data: it } = await sb.from("fw_fin_shelf_items").select("file_path,created_at").eq("business_id", bizId).eq("file_name", templateFileName(month)).is("deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!it) return null;
  const { data: blob } = await sb.storage.from("shelf").download(it.file_path);
  if (!blob) return null;
  const s = JSON.parse(await blob.text()) as { rows: TemplateRow[]; hsn_by_rate?: Record<string, string>; saved_at?: string };
  const { data: biz } = await sb.from("fw_fin_businesses").select("gstin,state").eq("id", bizId).single();
  const gstin = String(biz?.gstin ?? "").toUpperCase();
  return { rows: s.rows, hsn_by_rate: s.hsn_by_rate ?? {}, saved_at: s.saved_at ?? it.created_at, ...buildFromTemplate(gstin, biz?.state ?? null, month, s.rows, s.hsn_by_rate ?? {}) };
}
