import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";

// Fixed assets in the books (made in FreBook or imported from Tally) for a year: each asset ledger's balance at the start,
// what was added (with dates — the half-rate rule needs them), what was sold or written off, and any depreciation
// already posted for this year. Read only; the depreciation entry is posted through journals/post.
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
export const dynamic = "force-dynamic";

type Line = { account_id: string; dr_amount: number | null; cr_amount: number | null;
  fw_fin_journals: { id: string; date: string; entry_no: string; narration: string | null; status: string; reversed_by: string | null; reversal_of: string | null; metadata: Record<string, unknown> | null } };

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const bizId = sp.get("business_id") ?? "", from = sp.get("from") ?? "", to = sp.get("to") ?? "";
    const gate = await requireBusiness(req, bizId);
    if (gate instanceof NextResponse) return gate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return NextResponse.json({ error: "Choose the year." }, { status: 400 });

    const { data: accs, error } = await sb.from("fw_fin_chart_of_accounts").select("id,name,sub_type,type").eq("business_id", bizId).eq("is_group", false).eq("sub_type", "fixed_asset").limit(2000);
    if (error) throw error;
    // Accumulated-depreciation ledgers sit under Fixed Assets too, but they are not assets
    const assets = (accs ?? []).filter(a => !/accumulated|acc\.?\s*dep|provision for dep|depreciation (reserve|fund)/i.test(a.name));
    if (!assets.length) return NextResponse.json({ assets: [], posted: [] });

    const lines: Line[] = [];
    for (let page = 0; page < 50; page++) {
      const { data, error: e } = await sb.from("fw_fin_journal_lines")
        .select("account_id,dr_amount,cr_amount,fw_fin_journals!inner(id,date,entry_no,narration,status,reversed_by,reversal_of,metadata,business_id)")
        .in("account_id", assets.map(a => a.id)).eq("fw_fin_journals.business_id", bizId).eq("fw_fin_journals.status", "posted").lte("fw_fin_journals.date", to)
        .range(page * 1000, page * 1000 + 999);
      if (e) throw e;
      lines.push(...((data ?? []) as unknown as Line[]));
      if ((data ?? []).length < 1000) break;
    }

    // Credits that are depreciation (the entry debits a Depreciation ledger — e.g. booked in Tally and imported) are not sales
    const creditJournals = [...new Set(lines.filter(l => Number(l.cr_amount ?? 0) > 0 && String(l.fw_fin_journals.date).slice(0, 10) >= from).map(l => l.fw_fin_journals.id))];
    const depJournals = new Set<string>();
    for (let i = 0; i < creditJournals.length; i += 200) {
      const { data } = await sb.from("fw_fin_journal_lines").select("journal_id,dr_amount,fw_fin_chart_of_accounts(name)").in("journal_id", creditJournals.slice(i, i + 200)).gt("dr_amount", 0);
      for (const r of (data ?? []) as unknown as { journal_id: string; fw_fin_chart_of_accounts: { name: string } | null }[])
        if (/depreciation|amorti[sz]ation/i.test(r.fw_fin_chart_of_accounts?.name ?? "")) depJournals.add(r.journal_id);
    }
    for (const l of lines) if (/depreciation/i.test(l.fw_fin_journals.narration ?? "") && Number(l.cr_amount ?? 0) > 0) depJournals.add(l.fw_fin_journals.id);
    const posted = new Map<string, { id: string; entry_no: string; date: string }>();
    const out = assets.map(a => {
      let opening = 0, fromTally = false;
      const additions: { date: string; amount: number; entry_no: string }[] = [], sales: { date: string; amount: number; entry_no: string }[] = [];
      let depThisYear = 0; const booked: string[] = [];
      for (const l of lines.filter(x => x.account_id === a.id)) {
        const j = l.fw_fin_journals, date = String(j.date).slice(0, 10), net = Number(l.dr_amount ?? 0) - Number(l.cr_amount ?? 0);
        if ((j.metadata as { tally?: unknown } | null)?.tally) fromTally = true;
        const isOpening = /^opening balance/i.test(j.narration ?? "") || (j.metadata as { opening?: unknown } | null)?.opening != null;
        const dep = (j.metadata as { depreciation?: { from?: string } } | null)?.depreciation;
        if (date < from || (isOpening && date <= from)) { opening += net; continue; }
        // Depreciation already posted for this year (and not cancelled)
        if ((dep && dep.from === from) || (net < 0 && depJournals.has(j.id))) { if (!j.reversed_by && !j.reversal_of) { depThisYear += -net; if (dep) posted.set(j.id, { id: j.id, entry_no: j.entry_no, date }); else booked.push(j.entry_no); } continue; }
        if (net > 0) additions.push({ date, amount: Math.round(net * 100) / 100, entry_no: j.entry_no });
        else if (net < 0) sales.push({ date, amount: Math.round(-net * 100) / 100, entry_no: j.entry_no });
      }
      return { id: a.id, name: a.name, source: fromTally ? "tally" : "frebook", opening: Math.round(opening * 100) / 100, additions, sales, depreciation_posted: Math.round(depThisYear * 100) / 100, booked_in: [...new Set(booked)] };
    }).sort((x, y) => x.name.localeCompare(y.name));
    return NextResponse.json({ assets: out, posted: [...posted.values()] });
  } catch (e) { return serverError("fixed-assets", e, "Couldn't read the fixed assets."); }
}
