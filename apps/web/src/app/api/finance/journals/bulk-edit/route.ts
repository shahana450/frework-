import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { postJournal, reverseJournal, voucherTypeFor, postingErrorMessage } from "@/lib/posting";
import { logAudit } from "@/lib/audit";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
export const maxDuration = 60;

// Change the voucher type and / or swap one ledger for another on many posted entries at once. Posted entries can't be
// rewritten, so each is corrected the usual way: the corrected copy is posted (same date, amounts, narration), then the
// original is reversed — the audit log keeps both and the reason. Owner, admin and accountant only.
const TYPES = ["journal", "payment", "receipt", "sales", "purchase", "contra", "debit_note", "credit_note"];
type JRow = { id: string; entry_no: string; date: string; status: string; type: string; narration: string | null; reference_no: string | null; party_name: string | null; reversed_by: string | null; reversal_of: string | null; metadata: Record<string, unknown> | null;
  fw_fin_journal_lines: { account_id: string; dr_amount: number | null; cr_amount: number | null; narration?: string | null }[] };

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { business_id?: string; journal_ids?: string[]; reason?: string; type?: string | null; from_account_id?: string | null; to_account_id?: string | null };
    const gate = await requireBusiness(req, b.business_id, { action: "reverse" });
    if (gate instanceof NextResponse) return gate;
    const bizId = b.business_id!;
    const why = String(b.reason ?? "").trim();
    const type = b.type ? String(b.type) : null;
    const swap = b.from_account_id && b.to_account_id && b.from_account_id !== b.to_account_id ? { from: b.from_account_id, to: b.to_account_id } : null;
    if (!Array.isArray(b.journal_ids) || !b.journal_ids.length) return NextResponse.json({ error: "Choose the entries to change." }, { status: 400 });
    if (b.journal_ids.length > 100) return NextResponse.json({ error: "Change up to 100 entries at a time." }, { status: 400 });
    if (type && !TYPES.includes(type)) return NextResponse.json({ error: "Choose a voucher type from the list." }, { status: 400 });
    if (!type && !swap) return NextResponse.json({ error: "Choose a new voucher type or a ledger to change." }, { status: 400 });
    if (why.length < 4) return NextResponse.json({ error: "Type why you are changing these entries (for the audit trail)." }, { status: 400 });
    if (swap) {
      const { data: acc } = await supabase.from("fw_fin_chart_of_accounts").select("id,is_group").eq("business_id", bizId).in("id", [swap.from, swap.to]);
      if ((acc ?? []).length !== 2 || (acc ?? []).some(a => a.is_group)) return NextResponse.json({ error: "Choose ledgers of this business (not a group)." }, { status: 400 });
    }

    const { data, error } = await supabase.from("fw_fin_journals")
      .select("id,entry_no,date,status,type,narration,reference_no,party_name,reversed_by,reversal_of,metadata,fw_fin_journal_lines(account_id,dr_amount,cr_amount,narration)")
      .eq("business_id", bizId).in("id", b.journal_ids);
    if (error) return serverError("journals/bulk-edit", error, "Couldn't load these entries. Nothing was changed.");

    const results: { id: string; entry_no: string; ok: boolean; new_entry_no?: string; error?: string }[] = [];
    for (const j of (data ?? []) as unknown as JRow[]) {
      const skip = (e: string) => results.push({ id: j.id, entry_no: j.entry_no, ok: false, error: e });
      if (j.status !== "posted") { skip("Only posted entries can be changed here."); continue; }
      if (j.reversed_by) { skip("Already cancelled or corrected."); continue; }
      if (j.reversal_of) { skip("This is a cancellation entry; it can't be changed."); continue; }
      const touches = swap ? j.fw_fin_journal_lines.some(l => l.account_id === swap.from) : false;
      const newType = type ?? j.type;
      if (!touches && newType === j.type) { skip(swap ? "Doesn't use the ledger being replaced." : "Already this voucher type."); continue; }
      const lines = j.fw_fin_journal_lines.map(l => ({ accountId: swap && l.account_id === swap.from ? swap.to : l.account_id, dr: Number(l.dr_amount) || 0, cr: Number(l.cr_amount) || 0, narration: l.narration ?? undefined }));
      let fixed;
      try {
        fixed = await postJournal(supabase, {
          businessId: bizId, actorId: gate.user.id, date: j.date, type: voucherTypeFor(newType), narration: j.narration || `Correction of ${j.entry_no}`,
          referenceNo: j.reference_no || j.entry_no, partyName: j.party_name, source: "correction", lines, reviewed: true,
          metadata: { ...(j.metadata ?? {}), client_key: undefined, corrects: j.entry_no, corrects_id: j.id, reason: why, bulk_edit: { type: type ?? undefined, swap: swap ?? undefined } },
        });
      } catch (e) { skip(postingErrorMessage(e).message); continue; }
      try {
        const rev = await reverseJournal(supabase, bizId, gate.user.id, j.id, `Corrected by ${fixed.entryNo} — ${why}`.slice(0, 300), j.date);
        await logAudit(supabase, { businessId: bizId, actor: gate.user.id, action: "correct", source: "books_bulk", journalId: j.id, reason: why.slice(0, 300),
          detail: { original: j.entry_no, reversal: rev.entryNo, corrected: fixed.entryNo, from_type: j.type, to_type: newType, swap } });
        results.push({ id: j.id, entry_no: j.entry_no, ok: true, new_entry_no: fixed.entryNo });
      } catch (e) {
        await supabase.from("fw_fin_journals").update({ status: "voided" }).eq("id", fixed.id);   // allowed within minutes of posting: never both, never neither
        skip(`Couldn't cancel the original: ${e instanceof Error ? e.message.replace(/^FW_\w+:\s*/, "") : "database error"}. Nothing was changed.`);
      }
    }
    const done = results.filter(r => r.ok).length;
    return NextResponse.json({ changed: done, failed: results.length - done, results });
  } catch (e) { return serverError("journals/bulk-edit", e, "Couldn't change these entries. Nothing was changed."); }
}
