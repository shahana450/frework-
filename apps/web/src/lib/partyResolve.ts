// Finds the saved customer / supplier a message means, when it gives only a GSTIN or a short name.
import type { SupabaseClient } from "@supabase/supabase-js";

export type Party = { name: string; gstin: string | null };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The saved party with this GSTIN: from Customers & Suppliers, else from a past entry made for it (and the GSTIN is then saved on that party). */
export async function partyByGstin(sb: SupabaseClient, businessId: string, gstin: string): Promise<Party | null> {
  const g = gstin.toUpperCase();
  const { data: cs } = await sb.from("fw_fin_contacts").select("name,gstin").eq("business_id", businessId).ilike("gstin", `%${g}%`).limit(1);
  const c = (cs ?? [])[0] as { name: string } | undefined;
  if (c) return { name: c.name, gstin: g };
  const { data: js } = await sb.from("fw_fin_journals").select("party_name").eq("business_id", businessId).neq("status", "voided").not("party_name", "is", null)
    .or(`metadata->>customer_gstin.eq.${g},metadata->>original_message.ilike.*${g}*`).order("date", { ascending: false }).limit(10);
  const name = ((js ?? []) as { party_name: string | null }[]).map(j => (j.party_name ?? "").trim()).find(n => n && !/\d{2}[A-Z]{5}\d{4}/i.test(n));
  if (!name) return null;
  await sb.from("fw_fin_contacts").update({ gstin: g }).eq("business_id", businessId).ilike("name", name.replace(/[%_]/g, "\\$&")).is("gstin", null);
  return { name, gstin: g };
}

/** Saved parties a typed name could mean: the exact one, else every party whose name starts with or contains it. Exported for tests. */
export function matchParty(typed: string, parties: Party[]): { exact: Party | null; options: Party[] } {
  const t = norm(typed);
  if (!t) return { exact: null, options: [] };
  const exact = parties.find(p => norm(p.name) === t) ?? null;
  if (exact) return { exact, options: [exact] };
  if (t.length < 3) return { exact: null, options: [] };
  const seen = new Set<string>();
  const options = parties.filter(p => { const n = norm(p.name); const hit = n.startsWith(t) || n.includes(t) || (n.length >= 4 && t.startsWith(n)); if (!hit || seen.has(n)) return false; seen.add(n); return true; });
  return { exact: null, options };
}
