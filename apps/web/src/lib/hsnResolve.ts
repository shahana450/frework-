// Fills in the HSN / SAC for sales that were booked without one, so GSTR-1 never needs it typed per invoice.
// Order: the code on the invoice → the month's code from the GST page box → the business's Items (by item or
// sales-ledger name, or its only code) → what earlier invoices on the same sales ledger used → AI, from the
// ledger name and the business. An AI pick is saved as an Item named after the ledger, so it is reused (and can
// be corrected in Items) instead of being guessed again.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Doc, Item } from "./gstr1";
import { getAI, asJson, aiConfigured } from "./ai";

const VALID = /^\d{4,8}$/;
const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
type Pick = { hsn: string; from: string; desc?: string };

/** Pure part: resolve from the month box, saved items and learned ledgers. Returns the keys still unresolved. */
export function fillFromKnown(docs: Doc[], known: { byName: Map<string, Pick>; only: Pick | null; monthCode: string | null }): Set<string> {
  // Learned: a sales ledger whose other invoices carry an HSN
  const learned = new Map<string, Map<string, number>>();
  for (const d of docs) for (const i of d.items) if (i.ledger && i.hsn && VALID.test(i.hsn)) {
    const m = learned.get(key(i.ledger)) ?? new Map<string, number>();
    m.set(i.hsn, (m.get(i.hsn) ?? 0) + Math.abs(i.taxable)); learned.set(key(i.ledger), m);
  }
  const missing = new Set<string>();
  const set = (i: Item, p: Pick) => { i.hsn = p.hsn; i.hsnFrom = p.from; if (!i.desc && p.desc) i.desc = p.desc; };
  for (const d of docs) for (const i of d.items) {
    if (i.hsn && VALID.test(i.hsn)) continue;
    if (known.monthCode) { set(i, { hsn: known.monthCode, from: "the code you entered for this month" }); continue; }
    const byItem = known.byName.get(key(i.desc)) ?? known.byName.get(key(i.ledger));
    if (byItem) { set(i, byItem); continue; }
    const l = i.ledger ? learned.get(key(i.ledger)) : undefined;
    if (l?.size) { const best = [...l].sort((a, b) => b[1] - a[1])[0][0]; set(i, { hsn: best, from: `earlier invoices on “${i.ledger}”` }); continue; }
    if (known.only) { set(i, known.only); continue; }
    missing.add(key(i.ledger) || key(i.desc) || "sales");
  }
  return missing;
}

/** Fills missing HSN / SAC codes on the documents (in place). Returns notes for the GST page. */
export async function fillHsn(sb: SupabaseClient, bizId: string, docs: Doc[], opts: { monthCode?: string | null; bizName?: string | null; ai?: boolean } = {}): Promise<string[]> {
  if (!docs.some(d => d.items.some(i => !i.hsn || !VALID.test(i.hsn)))) return [];
  const { data: rows } = await sb.from("fw_fin_items").select("name,hsn,is_service").eq("business_id", bizId);
  const items = ((rows ?? []) as { name: string; hsn: string | null; is_service: boolean | null }[]).filter(r => r.hsn && VALID.test(r.hsn.trim()));
  const byName = new Map(items.map(r => [key(r.name), { hsn: r.hsn!.trim(), from: `your item “${r.name}”`, desc: r.name }]));
  const codes = [...new Set(items.map(r => r.hsn!.trim()))];
  const only = codes.length === 1 ? { hsn: codes[0], from: `your item “${items[0].name}” (the business's only HSN / SAC)`, desc: items[0].name } : null;
  const monthCode = opts.monthCode && VALID.test(opts.monthCode.trim()) ? opts.monthCode.trim() : null;

  const missing = fillFromKnown(docs, { byName, only, monthCode });
  const notes: string[] = [];
  if (missing.size && opts.ai !== false && aiConfigured()) {
    // Ask with the ledger names as written in the books
    const original = new Map<string, string>(); for (const d of docs) for (const i of d.items) { const k = key(i.ledger) || key(i.desc); if (k && missing.has(k) && !original.has(k)) original.set(k, (i.ledger || i.desc || "").trim()); }
    const ledgers = [...missing].map(k => original.get(k) || k);
    const picks = await aiPick(opts.bizName ?? "", ledgers, items.map(r => `${r.name} = ${r.hsn}`)).catch(e => { console.error("hsn ai", e); return {} as Record<string, { hsn: string; desc: string }>; });
    const saved: string[] = [];
    for (const [k, p] of Object.entries(picks)) {
      if (!p?.hsn || !VALID.test(p.hsn) || !missing.has(key(k))) continue;
      // Name the Item after the sales ledger as it is written in the books
      const name = docs.flatMap(d => d.items).find(i => key(i.ledger) === key(k) || key(i.desc) === key(k))?.ledger ?? k;
      const rate = docs.flatMap(d => d.items).find(i => key(i.ledger) === key(k))?.rate;
      // Items are unique by name (any case): update a same-named item that has no code, else add one
      const row = { hsn: p.hsn, is_service: /^99/.test(p.hsn), unit: /^99/.test(p.hsn) ? "NA" : "NOS", ...(rate && rate > 0 ? { gst_rate: rate } : {}), updated_at: new Date().toISOString() };
      const { data: ex } = await sb.from("fw_fin_items").select("id").eq("business_id", bizId).ilike("name", name.replace(/[%_]/g, "\\$&")).limit(1);
      if (ex?.[0]) await sb.from("fw_fin_items").update(row).eq("id", (ex[0] as { id: string }).id).then(() => null, () => null);
      else await sb.from("fw_fin_items").insert({ business_id: bizId, name, ...row }).then(() => null, () => null);
      byName.set(key(k), { hsn: p.hsn, from: `FreBook AI, saved as item “${name}”`, desc: p.desc || name });
      saved.push(`“${name}” → ${p.hsn}${p.desc ? ` (${p.desc})` : ""}`);
    }
    fillFromKnown(docs, { byName, only, monthCode: null });
    if (saved.length) notes.push(`FreBook AI chose the HSN / SAC for ${saved.join("; ")}. They're saved under Items, so later months use them. Check them once and correct them in Items if needed.`);
  }
  // One line per source, so the user knows where each code came from
  const used = new Map<string, Set<string>>();
  for (const d of docs) for (const i of d.items) if (i.hsnFrom && !/FreBook AI/.test(i.hsnFrom)) { const s = used.get(i.hsnFrom) ?? new Set(); s.add(i.hsn!); used.set(i.hsnFrom, s); }
  for (const [from, s] of used) notes.push(`HSN / SAC ${[...s].join(", ")} filled from ${from} for sales booked without one.`);
  return notes;
}

async function aiPick(bizName: string, ledgers: string[], known: string[]): Promise<Record<string, { hsn: string; desc: string }>> {
  const system = `You are an Indian GST expert. For each sales ledger of a business, give the most likely HSN code (goods) or SAC (services, starting 99) that its sales fall under. Use 6 digits for SAC and 4-8 digits for HSN. If a ledger is generic like "Sales" or "Sales Account", infer from the business name and its known items. Reply with JSON only: {"<ledger exactly as given>": {"hsn": "998311", "desc": "Management consulting services"}}.`;
  const user = `Business: ${bizName || "(name not given)"}\nKnown items with codes: ${known.length ? known.join("; ") : "none"}\nSales ledgers needing a code:\n${ledgers.map(l => `- ${l}`).join("\n")}`;
  const r = await getAI().messages.create(asJson({ model: "claude-sonnet-4-6", max_tokens: 800, system, messages: [{ role: "user", content: user }] as never }), { timeout: 30000 });
  const txt = r.content[0]?.type === "text" ? r.content[0].text : "";
  const obj = JSON.parse(txt.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as Record<string, { hsn?: unknown; desc?: unknown }>;
  const out: Record<string, { hsn: string; desc: string }> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = { hsn: String(v?.hsn ?? "").replace(/\D/g, ""), desc: String(v?.desc ?? "").slice(0, 60) };
  return out;
}
