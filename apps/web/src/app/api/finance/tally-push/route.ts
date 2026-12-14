import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { tallyGroupFor } from "@/lib/ledgerHeads";
import { voucherXml, ledgerMastersXml, openingBalancesXml, billRefOf } from "@/lib/integrations/tally";
import { checkTallyTarget } from "@/lib/tallyTarget";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

type JRow = {
  id: string; entry_no: string; date: string; narration: string | null; type: string; metadata?: Record<string, unknown> | null;
  reversal_of?: string | null; reversed_by?: string | null;
  fw_fin_journal_lines: { dr_amount: number; cr_amount: number; fw_fin_chart_of_accounts: { name: string; type: string; sub_type: string | null } | null }[];
};

// Builds Tally XML for FreWork entries. The browser sends it to Tally through the local bridge,
// because Tally runs on the user's PC and isn't reachable from the server.
export async function POST(req: NextRequest) {
  try {
    const { journal_ids, business_id, company_name } = await req.json();
    const gate = await requireBusiness(req, business_id, { action: "integrate" });
    if (gate instanceof NextResponse) return gate;
    if (!Array.isArray(journal_ids) || !journal_ids.length) return NextResponse.json({ error: "Choose entries to push." }, { status: 400 });

    const { data, error } = await supabase.from("fw_fin_journals")
      .select("id,entry_no,date,narration,type,metadata,reversal_of,reversed_by,fw_fin_journal_lines(dr_amount,cr_amount,fw_fin_chart_of_accounts(name,type,sub_type))")
      .in("id", journal_ids.slice(0, 200)).eq("business_id", business_id).eq("status", "posted").not("entry_no", "like", "TLY-%").order("date");   // imported from Tally: never sent back
    if (error) return serverError("tally-push", error, "We couldn't prepare these entries for Tally.");
    if (!data?.length) return NextResponse.json({ error: "None of these entries can be pushed (only posted entries can)." }, { status: 404 });

    // B5 — push only into the Tally company linked to THIS business
    let bizRow = await supabase.from("fw_fin_businesses").select("name,legal_name,tally_company").eq("id", business_id).single();
    const hasLink = !bizRow.error;
    if (bizRow.error) bizRow = await supabase.from("fw_fin_businesses").select("name,legal_name").eq("id", business_id).single() as typeof bizRow;
    const b = (bizRow.data ?? {}) as { name?: string; legal_name?: string | null; tally_company?: string | null };
    const target = checkTallyTarget(hasLink ? (b.tally_company ?? null) : undefined, company_name, b.legal_name ?? b.name ?? "This business");
    if (!target.ok) return NextResponse.json({ error: target.error, code: "TALLY_COMPANY_MISMATCH" }, { status: target.status });
    const company = target.company;

    const all = data as unknown as JRow[];
    // Deleted entries never go to Tally as reversal vouchers:
    //  · deleted before it reached Tally → nothing to send (neither the entry nor its cancellation)
    //  · deleted after it was in Tally → the cancellation deletes the original voucher in Tally instead
    const origIds = [...new Set(all.map(j => j.reversal_of).filter((x): x is string => !!x))];
    const sent = new Set<string>();
    const askIds = [...new Set([...all.map(j => j.id), ...origIds])];
    for (let i = 0; i < askIds.length; i += 300) {
      const { data: done } = await supabase.from("fw_fin_integration_sync").select("journal_id,status").eq("business_id", business_id).eq("provider", "tally").in("journal_id", askIds.slice(i, i + 300));
      for (const d of done ?? []) if (d.status !== "failed") sent.add(d.journal_id);
    }
    const origs = new Map<string, JRow>();
    if (origIds.length) {
      const { data: od } = await supabase.from("fw_fin_journals").select("id,entry_no,date,narration,type,metadata,fw_fin_journal_lines(dr_amount,cr_amount,fw_fin_chart_of_accounts(name,type,sub_type))").eq("business_id", business_id).in("id", origIds);
      for (const o of (od ?? []) as unknown as JRow[]) origs.set(o.id, o);
    }
    const asEntry = (j: JRow) => ({ id: j.id, entry_no: j.entry_no, date: j.date, narration: j.narration ?? "", type: j.type,
      billRef: billRefOf(j.narration, j.metadata as Parameters<typeof billRefOf>[1]),
      lines: (j.fw_fin_journal_lines ?? []).map(l => ({ dr: Number(l.dr_amount) || 0, cr: Number(l.cr_amount) || 0, account: l.fw_fin_chart_of_accounts })) });
    const special: object[] = [];
    const rows: JRow[] = [];
    for (const j of all) {
      if (j.reversal_of) {
        const o = origs.get(j.reversal_of);
        if (!o || !sent.has(o.id)) { special.push({ id: j.id, entry_no: j.entry_no, date: j.date, skip: "Cancels an entry that was never in Tally — nothing to send." }); continue; }
        const vt = (voucherXml(asEntry(o), company).match(/VCHTYPE="([^"]+)"/) ?? [])[1] ?? "Journal";
        special.push({ id: j.id, entry_no: j.entry_no, date: j.date, cancel: { id: o.id, entry_no: o.entry_no, date: o.date, voucherType: vt } });
        continue;
      }
      if (j.reversed_by && !sent.has(j.id)) { special.push({ id: j.id, entry_no: j.entry_no, date: j.date, skip: "Deleted in FreBook before it reached Tally — nothing to send." }); continue; }
      rows.push(j);
    }
    // Which of these is the opening-balances entry (looked up separately so it can never block a push)
    const { data: op } = await supabase.from("fw_fin_journals").select("id").eq("business_id", business_id).in("id", rows.map(r => r.id)).eq("source", "opening_balances");
    const openingIds = new Set((op ?? []).map(o => o.id));
    // The opening-balances entry goes to Tally as ledger opening balances, everything else as vouchers
    const vouchers: object[] = [...special, ...rows.map(j => openingIds.has(j.id) ? ({
      id: j.id, entry_no: j.entry_no, date: j.date, narration: j.narration, type: j.type, opening: true,
      line_count: (j.fw_fin_journal_lines ?? []).length,
      xml: openingBalancesXml((j.fw_fin_journal_lines ?? []).map(l => ({ dr: Number(l.dr_amount) || 0, cr: Number(l.cr_amount) || 0, account: l.fw_fin_chart_of_accounts })), company),
    }) : ({
      id: j.id, entry_no: j.entry_no, date: j.date, narration: j.narration, type: j.type,
      line_count: (j.fw_fin_journal_lines ?? []).length,
      xml: voucherXml({
        id: j.id, entry_no: j.entry_no, date: j.date, narration: j.narration ?? "", type: j.type,
        billRef: billRefOf(j.narration, j.metadata as Parameters<typeof billRefOf>[1]),
        lines: (j.fw_fin_journal_lines ?? []).map(l => ({ dr: Number(l.dr_amount) || 0, cr: Number(l.cr_amount) || 0, account: l.fw_fin_chart_of_accounts })),
      }, company),
    }))];

    const ledgers = new Map<string, { type: string; group: string }>();
    for (const j of rows) for (const l of j.fw_fin_journal_lines ?? []) {
      const a = l.fw_fin_chart_of_accounts;
      if (a?.name) ledgers.set(a.name, { type: a.type ?? "expense", group: tallyGroupFor(a.name, a.type ?? "expense", a.sub_type ?? null) });
    }
    const all_ledger_names = [...ledgers].map(([name, v]) => ({ name, type: v.type, group: v.group }));
    return NextResponse.json({ vouchers, all_ledger_names, masters_xml: ledgerMastersXml(all_ledger_names, company) });
  } catch (e) {
    return serverError("tally-push", e, "We couldn't prepare these entries for Tally.");
  }
}
