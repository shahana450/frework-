import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, requireUser, serverError } from "@/lib/apiAuth";
import { loadBalance, addTopup } from "@/lib/credits";
import { TOPUP_PACKS, topupById, topupPaise, planLabel } from "@/lib/plans";
import { logAudit } from "@/lib/audit";

// AI credits for the business on screen (charged to its owner):
//   GET  → balance (used / allowance / left, trial or plan, top-ups left) and the packs on sale
//   POST {action:"order", pack}   → a Razorpay order for a top-up pack (+18% GST)
//   POST {action:"verify", …}     → checks Razorpay's signature and the order, then adds the credits — once per payment
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const keys = () => ({ id: process.env.RAZORPAY_KEY_ID?.trim() ?? "", secret: process.env.RAZORPAY_KEY_SECRET?.trim() ?? "" });

async function ownerOf(bizId: string): Promise<string | null> {
  const { data } = await sb.from("fw_fin_businesses").select("owner_id").eq("id", bizId).maybeSingle();
  return (data?.owner_id as string | undefined) ?? null;
}

export async function GET(req: NextRequest) {
  try {
    const bizId = req.nextUrl.searchParams.get("business_id");
    // Without a business (the FreWork dashboard): the signed-in person's own credits
    let owner: string | null;
    if (bizId) { const gate = await requireBusiness(req, bizId); if (gate instanceof NextResponse) return gate; owner = await ownerOf(bizId); }
    else { const u = await requireUser(req); if (u instanceof NextResponse) return u; owner = u.id; }
    const bal = owner ? await loadBalance(sb, owner) : null;
    const { data: sub } = owner ? await sb.from("fw_fin_subscriptions").select("plan,status").eq("user_id", owner).maybeSingle() : { data: null };
    const resets = new Date(); resets.setMonth(resets.getMonth() + 1, 1);
    return NextResponse.json({
      balance: bal, plan: sub?.plan ? planLabel(sub.plan) : null, resets_on: bal && !bal.trial ? resets.toISOString().slice(0, 10) : null,
      packs: TOPUP_PACKS, payments_ready: !!(keys().id && keys().secret),
    });
  } catch (e) { return serverError("credits", e, "Couldn't load your AI credits."); }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { action?: string; business_id?: string; pack?: string; razorpay_payment_id?: string; razorpay_order_id?: string; razorpay_signature?: string };
    const gate = await requireBusiness(req, b.business_id);
    if (gate instanceof NextResponse) return gate;
    const owner = await ownerOf(b.business_id!);
    if (!owner) return NextResponse.json({ error: "This business has no owner account." }, { status: 400 });
    const k = keys();
    if (!k.id || !k.secret) return NextResponse.json({ error: "Online payment isn't switched on yet — ask FreWork support on WhatsApp to add credits." }, { status: 503 });
    const auth = Buffer.from(`${k.id}:${k.secret}`).toString("base64");

    if (b.action === "order") {
      const pack = topupById(b.pack), paise = pack ? topupPaise(pack.id) : null;
      if (!pack || !paise) return NextResponse.json({ error: "Choose a credit pack." }, { status: 400 });
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: paise, currency: "INR", receipt: `cr_${pack.id}_${owner.slice(0, 8)}_${Date.now()}`, notes: { kind: "credits", pack: pack.id, credits: String(pack.credits), owner_id: owner, business_id: b.business_id!, user_id: gate.user.id } }),
      });
      if (!res.ok) return serverError("credits/order", await res.text(), "Couldn't start the payment. Please try again.");
      const order = await res.json();
      return NextResponse.json({ order_id: order.id, key_id: k.id, amount_paise: paise, pack });
    }

    if (b.action === "verify") {
      const { razorpay_payment_id: pay, razorpay_order_id: oid, razorpay_signature: sig } = b;
      const expected = crypto.createHmac("sha256", k.secret).update(`${oid}|${pay}`).digest("hex");
      if (!pay || !oid || typeof sig !== "string" || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig)))
        return NextResponse.json({ error: "Payment could not be verified." }, { status: 400 });
      const or = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(oid)}`, { headers: { Authorization: `Basic ${auth}` } });
      if (!or.ok) return serverError("credits/verify", await or.text(), "Payment could not be verified. Contact support if money was deducted.");
      const order = await or.json();
      const pack = topupById(order.notes?.pack);
      if (order.notes?.kind !== "credits" || order.notes?.owner_id !== owner || !pack) return NextResponse.json({ error: "This payment isn't a credit top-up for this account." }, { status: 403 });
      if (order.status !== "paid" && Number(order.amount_paid ?? 0) < Number(order.amount ?? 1)) {
        // Captured but not reflected on the order yet: check the payment itself
        const pr = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(pay)}`, { headers: { Authorization: `Basic ${auth}` } });
        const p = pr.ok ? await pr.json() : null;
        if (!p || !["captured", "authorized"].includes(p.status) || p.order_id !== oid) return NextResponse.json({ error: "The payment hasn't completed yet. If money was deducted, it will be refunded or added within a day." }, { status: 402 });
      }
      // Once per payment, even if the browser sends it twice
      const { data: seen } = await sb.from("fw_fin_audit_log").select("id").eq("action", "credits_topup").contains("detail", { payment_id: pay }).limit(1);
      if (!seen?.length) {
        const total = await addTopup(sb, owner, pack.credits);
        if (total === null) return serverError("credits/verify", "topup write failed", "Payment received but credits couldn't be added — contact support with payment id " + pay);
        await logAudit(sb, { businessId: b.business_id!, actor: gate.user.id, action: "credits_topup", source: "razorpay", detail: { payment_id: pay, order_id: oid, pack: pack.id, credits: pack.credits, paise: order.amount } });
      }
      return NextResponse.json({ ok: true, added: pack.credits, balance: await loadBalance(sb, owner) });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) { return serverError("credits", e, "Couldn't complete that. Please try again."); }
}
