import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireUser, isAdminEmail, serverError } from "@/lib/apiAuth";
import { allowanceFor, usedFrom, grantTrialCredits, CREDITS_START } from "@/lib/credits";
import { TRIAL_GRANT } from "@/lib/plans";

// Staff only: AI credits per account — who is on the free-trial allowance, how much is used — and granting more
// free-trial credits (300 at a time) when someone asks.
export const dynamic = "force-dynamic";
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function staff(req: NextRequest) {
  const user = await requireUser(req);
  if (user instanceof NextResponse) return user;
  if (!isAdminEmail(user.email)) return NextResponse.json({ error: "This account isn't on the staff list." }, { status: 403 });
  return user;
}

type Row = { owner_id: string; month: string; pages: number | null };

export async function GET(req: NextRequest) {
  try {
    const u = await staff(req);
    if (u instanceof NextResponse) return u;
    const { data: usage, error } = await sb.from("fw_fin_statement_usage").select("owner_id,month,pages").gte("month", CREDITS_START).limit(5000);
    if (error) return NextResponse.json({ accounts: [], setup_needed: "The usage table isn't set up yet." });
    const byOwner = new Map<string, Row[]>();
    for (const r of (usage ?? []) as Row[]) byOwner.set(r.owner_id, [...(byOwner.get(r.owner_id) ?? []), r]);
    const ids = [...byOwner.keys()];
    const [{ data: subs }, { data: users }] = await Promise.all([
      ids.length ? sb.from("fw_fin_subscriptions").select("user_id,plan,status,subscription_ends_at").in("user_id", ids) : Promise.resolve({ data: [] }),
      ids.length ? sb.from("fw_users").select("id,name,email").in("id", ids) : Promise.resolve({ data: [] }),
    ]);
    const subOf = new Map((subs ?? []).map(s => [s.user_id as string, s]));
    const userOf = new Map((users ?? []).map(x => [x.id as string, x]));
    const accounts = ids.map(id => {
      const sub = subOf.get(id) ?? null;
      const { trial } = allowanceFor(sub);
      const { used, granted } = usedFrom(byOwner.get(id)!, trial);
      const { allowance } = allowanceFor(sub, new Date(), granted);
      const who = userOf.get(id) as { name?: string; email?: string } | undefined;
      return { owner_id: id, name: who?.name ?? "", email: who?.email ?? "", plan: sub?.plan ?? null, status: sub?.status ?? null, trial, used, granted, allowance };
    }).sort((a, b) => (b.used / (b.allowance || 1)) - (a.used / (a.allowance || 1)));
    return NextResponse.json({ accounts, grant: TRIAL_GRANT });
  } catch (e) { return serverError("admin credits", e); }
}

export async function POST(req: NextRequest) {
  try {
    const u = await staff(req);
    if (u instanceof NextResponse) return u;
    const b = await req.json().catch(() => ({}));
    let ownerId = typeof b.owner_id === "string" ? b.owner_id : "";
    if (!ownerId && typeof b.email === "string" && b.email.includes("@")) {
      const { data } = await sb.from("fw_users").select("id").ilike("email", b.email.trim()).maybeSingle();
      ownerId = (data?.id as string | undefined) ?? "";
      if (!ownerId) return NextResponse.json({ error: "No FreWork account with that email." }, { status: 404 });
    }
    if (!ownerId) return NextResponse.json({ error: "Choose an account." }, { status: 400 });
    const credits = Math.min(5000, Math.max(1, Math.round(Number(b.credits) || TRIAL_GRANT)));
    const total = await grantTrialCredits(sb, ownerId, credits);
    if (total === null) return NextResponse.json({ error: "Couldn't add the credits. Is the usage table set up?" }, { status: 500 });
    console.info(`admin ${u.email} granted ${credits} trial credits to ${ownerId} (total granted ${total})`);
    return NextResponse.json({ ok: true, owner_id: ownerId, granted: total });
  } catch (e) { return serverError("admin credits grant", e); }
}
