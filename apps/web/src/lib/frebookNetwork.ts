// FreBook Network: when a business posts a sale to a customer whose GSTIN belongs to another FreBook business, the
// customer gets the bill as a purchase waiting for one-tap acceptance — same invoice, amount and GST on both sides.
// Only the invoice itself is shared (number, date, taxable value, GST, total, the seller's name and GSTIN) — never
// the seller's books. Nothing is posted in the buyer's books until the buyer accepts it.
import type { SupabaseClient } from "@supabase/supabase-js";
import { entryGstin } from "./gstr1Source";

export const NETWORK = "frebook_network";
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Acc = { id: string; name: string; type: string; sub_type: string | null; is_group?: boolean | null };
export type NetLine = { ledger: string; head: string; dr: number; cr: number };

/** The seller's sale split into taxable value, GST and total (from the posted lines). Exported for tests. */
export function saleParts(lines: { name: string; type: string; dr: number; cr: number }[]) {
  const tax = (re: RegExp) => r2(lines.filter(l => re.test(l.name)).reduce((s, l) => s + l.cr - l.dr, 0));
  const igst = tax(/\bigst\b/i), cgst = tax(/\bcgst\b/i), sgst = tax(/\b(sgst|utgst)\b/i);
  const total = r2(lines.reduce((s, l) => s + l.dr, 0));
  return { igst, cgst, sgst, total, taxable: r2(total - igst - cgst - sgst) };
}

/** The purchase entry proposed to the buyer, on the buyer's own ledgers where they exist. Exported for tests. */
export function purchaseLines(p: ReturnType<typeof saleParts>, buyer: Acc[], supplier: string): NetLine[] {
  const live = buyer.filter(a => !a.is_group);
  const find = (re: RegExp, fallback: string) => live.find(a => re.test(a.name))?.name ?? fallback;
  const purchase = live.find(a => a.sub_type === "purchase")?.name ?? find(/^purchases?\b/i, "Purchase");
  const out: NetLine[] = [{ ledger: purchase, head: "purchase", dr: p.taxable, cr: 0 }];
  if (p.igst) out.push({ ledger: find(/(input.*\bigst\b|\bigst\b.*(input|itc|receivable))/i, "Input IGST"), head: "duties", dr: p.igst, cr: 0 });
  if (p.cgst) out.push({ ledger: find(/(input.*\bcgst\b|\bcgst\b.*(input|itc|receivable))/i, "Input CGST"), head: "duties", dr: p.cgst, cr: 0 });
  if (p.sgst) out.push({ ledger: find(/(input.*\b(sgst|utgst)\b|\b(sgst|utgst)\b.*(input|itc|receivable))/i, "Input SGST"), head: "duties", dr: p.sgst, cr: 0 });
  out.push({ ledger: supplier, head: "creditors", dr: 0, cr: p.total });
  return out.filter(l => l.dr > 0 || l.cr > 0);
}

/** Called after a sale is posted. Never throws: the sale is already posted, the network is a bonus. */
export async function deliverToNetwork(sb: SupabaseClient, sellerBiz: string, journalId: string): Promise<number> {
  try {
    const [{ data: j }, { data: seller }] = await Promise.all([
      sb.from("fw_fin_journals").select("id,date,entry_no,reference_no,party_name,contact_id,metadata,type,status").eq("id", journalId).eq("business_id", sellerBiz).maybeSingle(),
      sb.from("fw_fin_businesses").select("name,legal_name,gstin,gst_trade_name").eq("id", sellerBiz).maybeSingle(),
    ]);
    if (!j || j.status !== "posted" || !/sale/i.test(String(j.type)) || !seller?.gstin) return 0;
    const meta = (j.metadata ?? {}) as Record<string, unknown>;
    let gstin = String((meta.gst_invoice as { customer_gstin?: string } | undefined)?.customer_gstin ?? meta.customer_gstin ?? "").toUpperCase();
    if (!GSTIN.test(gstin) && j.contact_id) gstin = String((await sb.from("fw_fin_contacts").select("gstin").eq("id", j.contact_id).maybeSingle()).data?.gstin ?? "").toUpperCase();
    if (!GSTIN.test(gstin)) gstin = (entryGstin(meta, seller.gstin) ?? "").toUpperCase();
    if (!GSTIN.test(gstin) || gstin === String(seller.gstin).toUpperCase()) return 0;

    const { data: buyers } = await sb.from("fw_fin_businesses").select("id").eq("gstin", gstin).is("deleted_at", null).neq("id", sellerBiz);
    if (!buyers?.length) return 0;

    const { data: rows } = await sb.from("fw_fin_journal_lines").select("account_id,dr_amount,cr_amount").eq("journal_id", journalId);
    const raw = (rows ?? []) as { account_id: string; dr_amount: number; cr_amount: number }[];
    const { data: names } = await sb.from("fw_fin_chart_of_accounts").select("id,name,type").in("id", [...new Set(raw.map(l => l.account_id))]);
    const byId = new Map(((names ?? []) as { id: string; name: string; type: string }[]).map(a => [a.id, a]));
    const lines = raw.map(l => ({ name: byId.get(l.account_id)?.name ?? "", type: byId.get(l.account_id)?.type ?? "", dr: Number(l.dr_amount) || 0, cr: Number(l.cr_amount) || 0 }));
    const parts = saleParts(lines);
    if (parts.total <= 0) return 0;
    const sellerName = String(seller.gst_trade_name || seller.legal_name || seller.name || "Supplier").trim();
    const invoiceNo = String(j.reference_no || j.entry_no || "");

    let n = 0;
    for (const b of buyers as { id: string }[]) {
      // The buyer's own ledger for this supplier (by GSTIN), else a new one named after the seller
      const { data: c } = await sb.from("fw_fin_contacts").select("name,ledger_account_id").eq("business_id", b.id).eq("gstin", seller.gstin).limit(1).maybeSingle();
      let supplier = sellerName;
      if (c?.ledger_account_id) supplier = String((await sb.from("fw_fin_chart_of_accounts").select("name").eq("id", c.ledger_account_id).maybeSingle()).data?.name ?? c.name ?? sellerName);
      else if (c?.name) supplier = c.name;
      const { data: accs } = await sb.from("fw_fin_chart_of_accounts").select("id,name,type,sub_type,is_group").eq("business_id", b.id).limit(2000);
      const item = {
        business_id: b.id, provider: NETWORK, external_id: journalId, kind: "purchase", date: j.date,
        description: `Bill ${invoiceNo} from ${sellerName} (GSTIN ${seller.gstin}) — via FreBook Network`.slice(0, 300),
        party: supplier, amount: parts.total, currency: "INR",
        lines: purchaseLines(parts, (accs ?? []) as Acc[], supplier),
      };
      const { error } = await sb.from("fw_fin_feed_items").upsert(item, { onConflict: "business_id,provider,external_id", ignoreDuplicates: true });
      if (!error) n++;
    }
    return n;
  } catch (e) {
    console.error("frebook network", e instanceof Error ? e.message : e);
    return 0;
  }
}
