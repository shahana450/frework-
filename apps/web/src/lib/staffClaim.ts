// Staff expense claims: a team member who can't post (Viewer) sends a bill photo or "paid 450 for courier" on
// WhatsApp. Instead of refusing, FreBook files it as a claim — a draft in the owner's Review Queue, owed to the staff
// member (Staff Claims Payable), not taken from cash or bank. The owner approves it there with one tap.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedTransaction } from "./intentEngine";
import { resolveLedgers } from "./ledgerResolve";

export const CLAIMS_LEDGER = "Staff Claims Payable";
const MONEY = /\b(cash|bank|petty|upi|gpay|phonepe|paytm|card)\b/i;

/** The claim's lines: the same expense, but owed to the staff member instead of paid from cash or bank. Exported for tests. */
export function claimLines(p: ParsedTransaction): { account: string; dr: number; cr: number; suggested: string | null }[] {
  const out: { account: string; dr: number; cr: number; suggested: string | null }[] = [];
  let owed = 0;
  for (const l of p.lines) {
    if ((l.credit || 0) > 0 && MONEY.test(l.account)) { owed += l.credit; continue; }
    out.push({ account: l.account, dr: l.debit || 0, cr: l.credit || 0, suggested: l.suggested_type });
  }
  if (owed > 0) out.push({ account: CLAIMS_LEDGER, dr: 0, cr: Math.round(owed * 100) / 100, suggested: "liability" });
  return out;
}

export async function fileStaffClaim(sb: SupabaseClient, bizId: string, staff: { id: string; name: string }, p: ParsedTransaction, original: string): Promise<string> {
  const lines = claimLines(p);
  const dr = lines.reduce((s, l) => s + l.dr, 0), cr = lines.reduce((s, l) => s + l.cr, 0);
  if (!lines.length || Math.abs(dr - cr) > 0.01 || dr <= 0) return "I couldn't read that as an expense. Send it like _paid 450 for courier_ or a photo of the bill.";
  const heads: Record<string, string> = { [CLAIMS_LEDGER]: "current_liability" };
  for (const l of lines) if (l.account !== CLAIMS_LEDGER && l.dr > 0 && !/^(asset|liability|equity|income)$/i.test(l.suggested ?? "")) heads[l.account] = "indirect_expense";
  const res = await resolveLedgers(sb, bizId, lines.map(l => ({ name: l.account, suggestedType: l.suggested })), heads, "Staff claim");
  if (!res.ok) return "I couldn't file that claim — please tell the owner, or send it with the expense type, e.g. _paid 450 for courier charges_.";
  const who = staff.name || "staff";
  const { data: j, error } = await sb.from("fw_fin_journals").insert({
    business_id: bizId, entry_no: `DRAFT-${Date.now().toString(36).toUpperCase()}`, date: p.transaction_date, type: "journal",
    narration: `Expense claim by ${who}: ${p.narrative || original}`.slice(0, 500), status: "draft", total_debit: dr, total_credit: cr, created_by: staff.id,
    party_name: who, source: "staff_claim",
    metadata: { needs_review: [`Expense claim from ${who} — check the bill, then post. It is owed to ${who} (${CLAIMS_LEDGER}) until you pay them.`], staff_claim: { by: staff.id, name: who, original: original.slice(0, 500) } },
  }).select("id").single();
  if (error || !j) return "❌ Couldn't save the claim right now. Please try again in a minute.";
  await sb.from("fw_fin_journal_lines").insert(lines.map((l, i) => ({ journal_id: j.id, account_id: res.ids.get(l.account.trim())?.id ?? res.ids.get(l.account)?.id, dr_amount: l.dr, cr_amount: l.cr, narration: null, sort_order: i + 1 })));
  return `📝 *Claim sent for approval* — ₹${dr.toLocaleString("en-IN")} (${lines.filter(l => l.dr > 0).map(l => l.account).join(", ")}).\nThe owner will see it in the Review Queue. Once approved, it's owed to you until you're paid.`;
}
