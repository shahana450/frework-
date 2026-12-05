import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { reverseJournal, postingErrorMessage } from "@/lib/posting";
import { logAudit } from "@/lib/audit";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
export const maxDuration = 60;

// Delete posted entries the accountant's way: posted entries can't be erased (the database keeps them unchangeable),
// so each one is cancelled by a reversing entry dated the same day — the books, reports and GST for that period drop it
// exactly — and the audit log keeps who deleted it, when, why, and a copy of the entry. Owner, admin and accountant only.
type JRow = { id: string; entry_no: string; date: string; status: string; narration: string | null; total_debit: number | null; reversed_by: string | null; reversal_of: string | null;
  fw_fin_journal_lines: { dr_amount: number | null; cr_amount: number | null; fw_fin_chart_of_accounts: { name: string } | null }[] };

export async function POST(req: NextRequest) {
  try {
    const { business_id, journal_ids, reason } = await req.json().catch(() => ({}));
    const gate = await requireBusiness(req, business_id, { action: "reverse" });
    if (gate instanceof NextResponse) return gate;
    const why = String(reason ?? "").trim();
    if (!Array.isArray(journal_ids) || !journal_ids.length) return NextResponse.json({ error: "Choose the entries to delete." }, { status: 400 });
    if (why.length < 4) return NextResponse.json({ error: "Type why these entries are being deleted (for the audit trail)." }, { status: 400 });
    if (journal_ids.length > 200) return NextResponse.json({ error: "Delete up to 200 entries at a time." }, { status: 400 });

    const { data, error } = await supabase.from("fw_fin_journals")
      .select("id,entry_no,date,status,narration,total_debit,reversed_by,reversal_of,fw_fin_journal_lines(dr_amount,cr_amount,fw_fin_chart_of_accounts(name))")
      .eq("business_id", business_id).in("id", journal_ids);
    if (error) return serverError("journals/delete-bulk", error, "Couldn't load these entries. Nothing was changed.");

    const results: { id: string; entry_no: string; ok: boolean; cancelled_by?: string; error?: string }[] = [];
    for (const j of (data ?? []) as unknown as JRow[]) {
      if (j.status !== "posted") { results.push({ id: j.id, entry_no: j.entry_no, ok: false, error: "Only posted entries can be deleted here (drafts are deleted on the Review page)." }); continue; }
      if (j.reversed_by) { results.push({ id: j.id, entry_no: j.entry_no, ok: false, error: "Already deleted." }); continue; }
      if (j.reversal_of) { results.push({ id: j.id, entry_no: j.entry_no, ok: false, error: "This is a cancellation entry; it stays with the entry it cancels." }); continue; }
      try {
        const rev = await reverseJournal(supabase, business_id, gate.user.id, j.id, `Deleted: ${why}`.slice(0, 300), j.date);
        await logAudit(supabase, {
          businessId: business_id, actor: gate.user.id, action: "delete_entry", source: "books", journalId: j.id, reason: why.slice(0, 300),
          detail: { entry_no: j.entry_no, date: j.date, total: Number(j.total_debit ?? 0), narration: j.narration, cancelled_by: rev.entryNo,
            lines: (j.fw_fin_journal_lines ?? []).map(l => ({ ledger: l.fw_fin_chart_of_accounts?.name ?? "?", dr: Number(l.dr_amount ?? 0), cr: Number(l.cr_amount ?? 0) })) },
        });
        results.push({ id: j.id, entry_no: j.entry_no, ok: true, cancelled_by: rev.entryNo });
      } catch (e) {
        const p = postingErrorMessage(e);
        results.push({ id: j.id, entry_no: j.entry_no, ok: false, error: p.status === 500 ? "Couldn't delete this entry." : p.message });
      }
    }
    const done = results.filter(r => r.ok).length;
    return NextResponse.json({ deleted: done, failed: results.length - done, results });
  } catch (e) { return serverError("journals/delete-bulk", e, "Couldn't delete these entries. Please try again."); }
}
