import { NextRequest, NextResponse, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { getAI, asJson } from "@/lib/ai";
import { checkCredits, addCredits } from "@/lib/credits";
import { tagUsage } from "@/lib/usage";

// AI recommendation for review rows: the best ledger for each row's main line (from this business's chart of accounts,
// or a clear new name) and the voucher type by its nature. About 1 AI credit per 10 rows. Changes nothing itself.
export const runtime = "nodejs";
export const maxDuration = 60;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const TYPES = ["sales", "purchase", "journal", "payment", "receipt", "contra", "debit_note", "credit_note"];
type Row = { key: string; narration: string; party?: string | null; amount: number; ledger?: string | null; paid_from?: string | null; kind?: string | null };
export type Suggestion = { key: string; ledger: string; new: boolean; voucher_type: string; reason: string };

const SYSTEM = `You are an Indian chartered accountant classifying transactions for a small business.
For each row choose:
- "ledger": the best ledger for the row's main line (what was bought / spent on / sold), picked from LEDGERS when one fits (copy its name exactly). If none fits, give a short, standard new ledger name (e.g. "Advertisement & Marketing", "Professional Fees", "Rent", "Telephone & Internet", "Freight Inward") and set "new": true.
- "voucher_type": by the nature of the transaction (Tally practice):
  sales = goods or services sold (also cash sales) · purchase = ONLY goods bought for resale or production (stock, raw material, trading goods) ·
  journal = an expense or fixed asset bought on credit, or an adjustment · payment = anything paid at once from cash or bank ·
  receipt = money received that is not a sale · contra = cash ↔ bank only · debit_note = goods returned to a supplier / supplier credit note · credit_note = sales return.
- "reason": max 12 words, plain English.
Use the narration, party name and amount. A supplier like a food / stone / trading company supplying stock → Purchase ledger and purchase. Telecom, internet, advertising (e.g. Just Dial), software, consultants, CA fees, rent → the matching expense ledger and journal (or payment if paid_from is cash/bank).
Reply JSON only: {"items":[{"key":"...","ledger":"...","new":false,"voucher_type":"journal","reason":"..."}]} with every key exactly as given.`;

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { business_id?: string; rows?: Row[] };
    const gate = await requireBusiness(req, b.business_id);
    if (gate instanceof NextResponse) return gate;
    tagUsage(b.business_id, gate.user.id);
    const rows = (b.rows ?? []).filter(r => r && r.key).slice(0, 300);
    if (!rows.length) return NextResponse.json({ items: [] });

    const cost = Math.max(1, Math.ceil(rows.length / 10));
    const credit = await checkCredits(sb, b.business_id!, gate.user.email, cost, `AI suggestions for ${rows.length} rows`);
    if (!credit.ok) return NextResponse.json({ error: credit.error, code: "credit_limit" }, { status: 402 });

    // The ledgers a row's main line can go to: everything except customers, suppliers, cash, bank and tax
    const { data: accs } = await sb.from("fw_fin_chart_of_accounts").select("name,type,sub_type").eq("business_id", b.business_id!).eq("is_group", false).limit(3000);
    const ledgers = ((accs ?? []) as { name: string; type: string; sub_type: string | null }[])
      .filter(a => !["trade_receivables", "trade_payables", "bank", "cash"].includes(a.sub_type ?? "") && !/\b(gst|cgst|sgst|igst|cess|tds|tcs)\b|round.?off|suspense/i.test(a.name))
      .map(a => `${a.name} [${a.sub_type || a.type}]`).slice(0, 400);
    const known = new Set(((accs ?? []) as { name: string }[]).map(a => a.name.toLowerCase()));

    const out: Suggestion[] = [];
    for (let i = 0; i < rows.length; i += 40) {
      const chunk = rows.slice(i, i + 40);
      const res = await getAI().messages.create(asJson({
        model: "claude-sonnet-4-6", max_tokens: 4000, system: SYSTEM,
        messages: [{ role: "user", content: `LEDGERS:\n${ledgers.join("\n") || "(none yet)"}\n\nROWS:\n${JSON.stringify(chunk.map(r => ({ key: r.key, narration: (r.narration ?? "").slice(0, 160), party: r.party ?? null, amount: r.amount, current_ledger: r.ledger ?? null, paid_from: r.paid_from ?? null, sheet_kind: r.kind ?? null })))}` }],
      }), { timeout: 50000 }).catch(e => { console.error("suggest-ledgers ai", e); return null; });
      const raw = res?.content?.[0]?.type === "text" ? res.content[0].text : "";
      try {
        const items = (JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}").items ?? []) as Partial<Suggestion>[];
        for (const it of items) {
          if (!it.key || !it.ledger || !chunk.some(r => r.key === it.key)) continue;
          const vt = TYPES.includes(String(it.voucher_type)) ? String(it.voucher_type) : "journal";
          const ledger = String(it.ledger).replace(/\s*\[[^\]]*\]\s*$/, "").trim().slice(0, 80);
          out.push({ key: it.key, ledger, new: !known.has(ledger.toLowerCase()), voucher_type: vt, reason: String(it.reason ?? "").slice(0, 120) });
        }
      } catch { /* a chunk the AI couldn't answer is just left without suggestions */ }
    }
    if (!out.length) return NextResponse.json({ error: "The AI is busy right now — try again in a minute." }, { status: 503 });
    after(() => addCredits(sb, credit.ownerId, cost));
    return NextResponse.json({ items: out, credits: cost });
  } catch (e) { return serverError("chat-book/suggest-ledgers", e, "Couldn't get suggestions right now."); }
}
