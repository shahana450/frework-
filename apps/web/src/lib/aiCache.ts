// Never pay twice for the same reading: an AI result is kept against the file's fingerprint (SHA-256), for that
// business and purpose. The same statement or bill uploaded again is answered from here — no AI call, no credits.
// Works without the table too (every call is best effort), so the app runs before the migration is applied.
import type { SupabaseClient } from "@supabase/supabase-js";

const KEEP_DAYS = 120;

export async function fileHash(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export const aiCacheKey = (purpose: string, scope: string, hash: string) => `${purpose}:${scope || "-"}:${hash}`;

export async function aiCacheGet<T>(sb: SupabaseClient, key: string): Promise<T | null> {
  try {
    const { data, error } = await sb.from("fw_fin_ai_cache").select("result,created_at").eq("key", key).maybeSingle();
    if (error || !data) return null;
    if (Date.now() - new Date(data.created_at as string).getTime() > KEEP_DAYS * 86400000) return null;
    return (data.result as T) ?? null;
  } catch { return null; }
}

export async function aiCachePut(sb: SupabaseClient, key: string, result: unknown, businessId?: string | null, purpose?: string): Promise<void> {
  try {
    await sb.from("fw_fin_ai_cache").upsert({ key, business_id: businessId || null, purpose: purpose ?? key.split(":")[0], result, created_at: new Date().toISOString() }, { onConflict: "key" });
  } catch { /* best effort */ }
}
