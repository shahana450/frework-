import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { loadBookLines, groupOf } from "@/lib/books";
import { pnlFromBalances } from "@/lib/finance/pnl";

// Insights for a financial year, worked out on the server with the same engine as every report (the browser used to
// pull every journal line itself and timed out on big books — and then showed ₹0 as if the year were empty).
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const bizId = sp.get("business_id") ?? "", from = sp.get("from") ?? "", to = sp.get("to") ?? "";
    const gate = await requireBusiness(req, bizId);
    if (gate instanceof NextResponse) return gate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return NextResponse.json({ error: "Choose the year." }, { status: 400 });

    const books = await loadBookLines(sb, bizId, to);
    if (books.error) return NextResponse.json({ error: "Couldn't load your books.", detail: books.error }, { status: 503 });
    const acc = new Map(books.accounts.map(a => [a.id, a]));
    const months = new Map<string, Map<string, { dr: number; cr: number }>>();   // month → group → totals
    const byAcc = new Map<string, { name: string; group: string; dr: number; cr: number }>();
    let cash = 0, gstOut = 0, gstIn = 0;
    for (const l of books.lines) {
      const a = acc.get(l.account_id); if (!a) continue;
      const g = groupOf(a);
      // Cash & bank and GST: balances to the year end
      if (a.sub_type === "bank" || a.sub_type === "cash" || a.type === "bank" || a.type === "cash") cash += l.dr - l.cr;
      if (/\b(c|s|i|ut)?gst\b/i.test(a.name)) { if (g === "duties" || g === "current_liability") gstOut += l.cr - l.dr; else if (g === "current_asset") gstIn += l.dr - l.cr; }
      if (l.date < from || !["sales", "indirect_income", "purchase", "indirect_expense"].includes(g)) continue;
      const m = l.date.slice(0, 7), mm = months.get(m) ?? new Map(); const t = mm.get(g) ?? { dr: 0, cr: 0 };
      t.dr += l.dr; t.cr += l.cr; mm.set(g, t); months.set(m, mm);
      const b = byAcc.get(a.id) ?? { name: a.name, group: g, dr: 0, cr: 0 }; b.dr += l.dr; b.cr += l.cr; byAcc.set(a.id, b);
    }
    const monthRows = [...months.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([month, mm]) => {
      const p = pnlFromBalances([...mm.entries()].map(([group, t]) => ({ group, ...t })));
      return { month, revenue: p.totalIncome, expenses: p.totalExpenses, profit: p.netProfit };
    });
    const year = pnlFromBalances([...byAcc.values()]);
    const accs = [...byAcc.values()];
    const top = (income: boolean) => accs.filter(a => (["sales", "indirect_income"].includes(a.group)) === income)
      .map(a => ({ name: a.name, amount: Math.round((income ? a.cr - a.dr : a.dr - a.cr) * 100) / 100, type: income ? "income" : "expense" }))
      .filter(a => a.amount > 0).sort((x, y) => y.amount - x.amount).slice(0, 5);
    return NextResponse.json({
      pnl: year, months: monthRows, topRevenue: top(true), topExpenses: top(false),
      cashBalance: Math.round(cash * 100) / 100, gstPayable: Math.max(0, Math.round((gstOut - gstIn) * 100) / 100),
      entries: books.lines.length,
    });
  } catch (e) { return serverError("insights", e, "Couldn't load your books."); }
}
