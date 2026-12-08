import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";

// Duplicates found in Tally: which of those vouchers FreBook holds too, so a copy can be cancelled on both sides.
// A voucher is FreBook's when Tally keeps FreBook's id ("frework-<id>"), the narration carries "[FW entry-no]", or it was
// imported from Tally (same type, number and date). Read only — the deletion itself goes through journals/delete-bulk.
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

type In = { key: string; fw_id?: string | null; fw_no?: string | null; date: string; type: string; number: string; total: number };
type J = { id: string; entry_no: string; date: string; total_debit: number | null; status: string; reversed_by: string | null; metadata: { tally?: { voucher_type?: string; voucher_number?: string } } | null };

export async function POST(req: NextRequest) {
  try {
    const { business_id, vouchers } = await req.json().catch(() => ({})) as { business_id?: string; vouchers?: In[] };
    const gate = await requireBusiness(req, business_id ?? "");
    if (gate instanceof NextResponse) return gate;
    const list = (Array.isArray(vouchers) ? vouchers : []).slice(0, 2000);
    if (!list.length) return NextResponse.json({ matches: {} });

    const ids = [...new Set(list.map(v => v.fw_id).filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
    const nos = [...new Set(list.map(v => v.fw_no).filter((x): x is string => !!x))];
    const dates = [...new Set(list.map(v => v.date))];
    const cols = "id,entry_no,date,total_debit,status,reversed_by,metadata";
    const [byId, byNo, byDate] = await Promise.all([
      ids.length ? sb.from("fw_fin_journals").select(cols).eq("business_id", business_id!).in("id", ids) : Promise.resolve({ data: [] }),
      nos.length ? sb.from("fw_fin_journals").select(cols).eq("business_id", business_id!).in("entry_no", nos) : Promise.resolve({ data: [] }),
      sb.from("fw_fin_journals").select(cols).eq("business_id", business_id!).in("date", dates.slice(0, 400)).not("metadata->tally", "is", null).limit(5000),
    ]);
    const idMap = new Map(((byId.data ?? []) as J[]).map(j => [j.id, j]));
    const noMap = new Map(((byNo.data ?? []) as J[]).map(j => [j.entry_no, j]));
    const imported = (byDate.data ?? []) as J[];
    const used = new Set<string>();
    const matches: Record<string, { id: string; entry_no: string; deleted: boolean; how: string }> = {};
    const take = (key: string, j: J | undefined, how: string) => { if (!j || used.has(j.id)) return false; used.add(j.id); matches[key] = { id: j.id, entry_no: j.entry_no, deleted: !!j.reversed_by || j.status !== "posted", how }; return true; };
    for (const v of list) {
      if (v.fw_id && take(v.key, idMap.get(v.fw_id), "pushed from FreBook")) continue;
      if (v.fw_no && take(v.key, noMap.get(v.fw_no), "pushed from FreBook")) continue;
      const lc = (s: string | undefined) => (s ?? "").trim().toLowerCase();
      take(v.key, imported.find(j => !used.has(j.id) && String(j.date).slice(0, 10) === v.date && lc(j.metadata?.tally?.voucher_number) === lc(v.number) && lc(j.metadata?.tally?.voucher_type) === lc(v.type) && Math.abs(Number(j.total_debit ?? 0) - v.total) < 1), "imported from Tally");
    }
    return NextResponse.json({ matches });
  } catch (e) { return serverError("tally/duplicates", e, "Couldn't check FreBook for these vouchers."); }
}
