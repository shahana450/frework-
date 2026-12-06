import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { partyDuplicates } from "@/lib/partyDuplicate";
import { normDoc } from "@/lib/itcMatch";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// Before an upload is posted: which rows are already in the books — posted from this same file earlier (same row key),
// or the same party, date and amount as an entry already there. Read-only; the review screen unticks them.
const shiftDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { business_id?: string; rows?: { key: string; date: string; party?: string | null; amount: number; client_key?: string; ref?: string | null }[] };
    const gate = await requireBusiness(req, b.business_id);
    if (gate instanceof NextResponse) return gate;
    const rows = (b.rows ?? []).slice(0, 2000).filter(r => r && r.key && r.date);
    if (!rows.length) return NextResponse.json({ already: {}, dupes: {} });

    // Posted earlier from this same file
    const already: Record<string, string> = {};
    const keys = rows.map(r => r.client_key).filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 160);
    const byKey = new Map(rows.filter(r => r.client_key).map(r => [r.client_key!, r.key]));
    for (let i = 0; i < keys.length; i += 100) {
      const { data } = await supabase.from("fw_fin_journals").select("entry_no,metadata,reversed_by").eq("business_id", b.business_id!).eq("status", "posted").is("reversed_by", null).in("metadata->>client_key", keys.slice(i, i + 100));
      for (const j of (data ?? []) as { entry_no: string; metadata: { client_key?: string } | null }[]) {
        const k = j.metadata?.client_key ? byKey.get(j.metadata.client_key) : undefined;
        if (k) already[k] = j.entry_no;
      }
    }

    // Same party, same date, same amount as an entry already in the books (not cancelled)
    const dates = [...new Set(rows.map(r => r.date))].slice(0, 400);
    const { data: ex } = await supabase.from("fw_fin_journals").select("entry_no,date,party_name,total_debit,metadata").eq("business_id", b.business_id!).eq("status", "posted").is("reversed_by", null).in("date", dates).not("party_name", "is", null).limit(5000);
    const own = new Set(keys);
    const found = partyDuplicates(rows.filter(r => !already[r.key]).map(r => ({ key: r.key, date: r.date, party: r.party, amount: r.amount })),
      ((ex ?? []) as { entry_no: string; date: string; party_name: string; total_debit: number; metadata: { client_key?: string } | null }[])
        .filter(e => !own.has(e.metadata?.client_key ?? "")).map(e => ({ date: e.date, party: e.party_name, amount: Number(e.total_debit) || 0, entry_no: e.entry_no })));
    // The same bill number from the same supplier (a 2B bill booked earlier from the bill itself)
    const refRows = rows.filter(r => r.ref && !already[r.key] && !found.has(r.key));
    if (refRows.length) {
      const first = [...refRows.map(r => r.date)].sort()[0];
      const { data: had } = await supabase.from("fw_fin_journals").select("entry_no,reference_no,party_name").eq("business_id", b.business_id!).eq("status", "posted").is("reversed_by", null)
        .not("reference_no", "is", null).gte("date", shiftDays(first, -45)).limit(10000);
      const pk = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
      const byRef = new Map<string, { entry_no: string; party: string }[]>();
      for (const j of (had ?? []) as { entry_no: string; reference_no: string; party_name: string | null }[]) {
        const k = normDoc(j.reference_no); if (!k) continue;
        byRef.set(k, [...(byRef.get(k) ?? []), { entry_no: j.entry_no, party: pk(j.party_name) }]);
      }
      for (const r of refRows) {
        const hit = (byRef.get(normDoc(r.ref!)) ?? []).find(h => !h.party || !pk(r.party) || h.party === pk(r.party));
        if (hit) found.set(r.key, `Bill ${r.ref} from this supplier is already in your books as ${hit.entry_no}.`);
      }
    }
    return NextResponse.json({ already, dupes: Object.fromEntries(found) });
  } catch (e) { return serverError("chat-book/dup-check", e, "Couldn't check for duplicates."); }
}
