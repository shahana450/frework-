import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireUser, isAdminEmail, serverError } from "@/lib/apiAuth";
import { aiCostUsd, WA_BUSINESS_INR } from "@/lib/usage";
import { planById } from "@/lib/plans";

// Staff only: what each account cost us in a month — AI (by model and tokens) and WhatsApp messages, measured per
// business and added up per owner — against what they pay. Calls logged before business tagging (or from untagged
// tools) are shared out by each account's AI credits that month, and shown separately as "shared".
export const dynamic = "force-dynamic";
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const USD_INR = 85;

type Row = { business_id: string | null; kind: string; provider: string; model: string; calls: number; input_tokens: number; output_tokens: number };

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req);
    if (user instanceof NextResponse) return user;
    if (!isAdminEmail(user.email)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const now = new Date();
    const ym = /^\d{4}-\d{2}$/.test(req.nextUrl.searchParams.get("month") ?? "") ? req.nextUrl.searchParams.get("month")! : now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const since = new Date(Date.UTC(y, m - 1, 1, -5, -30)), until = new Date(Date.UTC(y, m, 1, -5, -30));   // IST month

    let setup: string | null = null;
    let rows: Row[] = [];
    const r = await sb.rpc("fw_usage_by_business", { p_since: since.toISOString(), p_until: until.toISOString() });
    if (r.error) {
      setup = "Run 2026-12-08_usage_by_user.sql in Supabase to measure cost per user. Until then every cost below is shared out by AI credits.";
      const s = await sb.rpc("fw_usage_summary", { p_since: since.toISOString() });
      rows = ((s.data ?? []) as (Omit<Row, "business_id"> & { day: string })[]).filter(x => String(x.day).startsWith(ym)).map(x => ({ ...x, business_id: null }));
    } else rows = (r.data ?? []) as Row[];
    const costOf = (x: Row) => x.kind === "ai" ? aiCostUsd(x.model, Number(x.input_tokens), Number(x.output_tokens)) * USD_INR : x.kind === "wa_business" ? Number(x.calls) * WA_BUSINESS_INR : 0;

    // Per business
    const perBiz = new Map<string, { ai: number; wa: number; calls: number; tokens: number; claude: number }>();
    let sharedPool = 0, sharedCalls = 0;
    for (const x of rows) {
      const inr = costOf(x);
      if (!x.business_id) { sharedPool += inr; if (x.kind === "ai") sharedCalls += Number(x.calls); continue; }
      const b = perBiz.get(x.business_id) ?? { ai: 0, wa: 0, calls: 0, tokens: 0, claude: 0 };
      if (x.kind === "ai") { b.ai += inr; b.calls += Number(x.calls); b.tokens += Number(x.input_tokens) + Number(x.output_tokens); if (x.provider === "anthropic") b.claude += inr; }
      else b.wa += inr;
      perBiz.set(x.business_id, b);
    }

    // Owners: businesses, AI credits used this month, plan, contact
    const [{ data: bizRows }, { data: usage }] = await Promise.all([
      sb.from("fw_fin_businesses").select("id,name,owner_id").limit(10000),
      sb.from("fw_fin_statement_usage").select("owner_id,month,pages").eq("month", ym).limit(10000),
    ]);
    const bizOwner = new Map(((bizRows ?? []) as { id: string; name: string; owner_id: string }[]).map(b => [b.id, b]));
    const credits = new Map(((usage ?? []) as { owner_id: string; pages: number }[]).map(u => [u.owner_id, Number(u.pages ?? 0)]));
    type Acc = { owner_id: string; businesses: { id: string; name: string; inr: number }[]; ai: number; wa: number; claude: number; calls: number; tokens: number; credits: number };
    const acc = new Map<string, Acc>();
    const get = (id: string) => { let a = acc.get(id); if (!a) { a = { owner_id: id, businesses: [], ai: 0, wa: 0, claude: 0, calls: 0, tokens: 0, credits: credits.get(id) ?? 0 }; acc.set(id, a); } return a; };
    for (const [bid, b] of perBiz) {
      const biz = bizOwner.get(bid);
      if (!biz?.owner_id) { sharedPool += b.ai + b.wa; sharedCalls += b.calls; continue; }
      const a = get(biz.owner_id);
      a.ai += b.ai; a.wa += b.wa; a.claude += b.claude; a.calls += b.calls; a.tokens += b.tokens;
      a.businesses.push({ id: bid, name: biz.name ?? "", inr: b.ai + b.wa });
    }
    for (const [id] of credits) get(id);
    const ids = [...acc.keys()];
    const [{ data: subs }, { data: users }] = await Promise.all([
      ids.length ? sb.from("fw_fin_subscriptions").select("user_id,plan,status").in("user_id", ids) : Promise.resolve({ data: [] }),
      ids.length ? sb.from("fw_users").select("id,name,email").in("id", ids) : Promise.resolve({ data: [] }),
    ]);
    const subOf = new Map(((subs ?? []) as { user_id: string; plan: string | null; status: string | null }[]).map(s => [s.user_id, s]));
    const userOf = new Map(((users ?? []) as { id: string; name: string | null; email: string | null }[]).map(u => [u.id, u]));
    const totalCredits = [...acc.values()].reduce((s, a) => s + a.credits, 0);

    const accounts = [...acc.values()].map(a => {
      const sub = subOf.get(a.owner_id), who = userOf.get(a.owner_id);
      const shared = totalCredits ? sharedPool * (a.credits / totalCredits) : 0;
      const measured = a.ai + a.wa, total = measured + shared;
      const paid = sub?.status === "active" ? planById(sub.plan)?.price ?? 0 : 0;
      return {
        owner_id: a.owner_id, name: who?.name ?? "", email: who?.email ?? "", plan: sub?.plan ? planById(sub.plan)?.name ?? sub.plan : null, status: sub?.status ?? null,
        businesses: a.businesses.sort((p, q) => q.inr - p.inr).map(b => ({ ...b, inr: Math.round(b.inr * 100) / 100 })),
        credits: a.credits, calls: a.calls, tokens: a.tokens,
        aiInr: Math.round(a.ai * 100) / 100, waInr: Math.round(a.wa * 100) / 100, claudeInr: Math.round(a.claude * 100) / 100,
        measuredInr: Math.round(measured * 100) / 100, sharedInr: Math.round(shared * 100) / 100, totalInr: Math.round(total * 100) / 100,
        revenueInr: paid, marginInr: Math.round((paid - total) * 100) / 100,
        perCreditInr: a.credits ? Math.round((total / a.credits) * 1000) / 1000 : null,
      };
    }).filter(a => a.totalInr > 0 || a.credits > 0).sort((p, q) => q.totalInr - p.totalInr);

    const sum = (k: "measuredInr" | "sharedInr" | "totalInr" | "revenueInr") => Math.round(accounts.reduce((s, a) => s + a[k], 0) * 100) / 100;
    return NextResponse.json({
      month: ym, label: new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }), setup, usdInr: USD_INR,
      totals: { accounts: accounts.length, measuredInr: sum("measuredInr"), sharedInr: sum("sharedInr"), unassignedInr: totalCredits ? 0 : Math.round(sharedPool * 100) / 100, totalInr: sum("totalInr"), revenueInr: sum("revenueInr"), credits: totalCredits, sharedCalls },
      accounts,
    });
  } catch (e) {
    return serverError("admin/user-costs", e, "Couldn't work out the cost per user.");
  }
}
