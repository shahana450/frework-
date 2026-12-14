import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { randomInt, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { normPhone } from "@/lib/whatsapp/format";
import { sendLinkCode } from "@/lib/whatsapp/linkCode";
import { loginToken, userForPhone } from "@/lib/whatsapp/loginLink";

// Sign in with a WhatsApp number already linked to FreWork: a 6-digit code goes to that WhatsApp
// (approved authentication template); typing it back gives a one-time sign-in token.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const FALLBACK = "Or open WhatsApp and send LOGIN to FreBook — it replies with a one-tap sign-in link.";
const tag = (p: string) => createHash("sha256").update(p).digest("hex").slice(0, 16);
const since = (min: number) => new Date(Date.now() - min * 60000).toISOString();
const count = async (action: string, t: string, min: number) =>
  (await supabase.from("fw_fin_audit_log").select("id", { count: "exact", head: true }).eq("action", action).eq("detail->>to", t).gte("created_at", since(min))).count ?? 0;
// ── Sign-up with a new number ──
// A number not linked to any account gets a code too. Nothing is stored: the server signs a short ticket
// (number + code hash + expiry) that the browser sends back with the typed code. A correct code creates the
// account, or signs in to the one this number created before. No email or password needed.
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const sign = (s: string) => createHmac("sha256", KEY).update(`wa-signup:${s}`).digest("base64url");
const codeHash = (p: string, c: string) => createHmac("sha256", KEY).update(`wa-code:${p}:${c}`).digest("base64url");
const makeTicket = (p: string, c: string) => {
  const body = Buffer.from(JSON.stringify({ p, h: codeHash(p, c), e: Date.now() + 10 * 60000 })).toString("base64url");
  return `${body}.${sign(body)}`;
};
function ticketOk(ticket: unknown, p: string, c: string): boolean {
  const [body, sig] = String(ticket ?? "").split(".");
  if (!body || !sig) return false;
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  try { const t = JSON.parse(Buffer.from(body, "base64url").toString()); return t.p === p && t.e > Date.now() && t.h === codeHash(p, c); } catch { return false; }
}
// Codes cost money: at most 4 an hour per number and 10 per address (per server instance)
const hits = new Map<string, number[]>();
const limited = (k: string, max: number) => {
  const now = Date.now(); const a = (hits.get(k) ?? []).filter(x => now - x < 3600000);
  if (a.length >= max) return true; a.push(now); hits.set(k, a); return false;
};
async function signupToken(p: string): Promise<string | null> {
  const email = `${p}@wa.frework.online`;
  const { error } = await supabase.auth.admin.createUser({ email, email_confirm: true, user_metadata: { phone: `+${p}`, mobile: `+${p}`, signup: "whatsapp" } });
  if (error && !/already|registered|exists/i.test(error.message)) { console.error("wa signup", error.message); return null; }
  const { data, error: le } = await supabase.auth.admin.generateLink({ type: "magiclink", email });
  if (le) { console.error("wa signup link", le.message); return null; }
  return data?.properties?.hashed_token ?? null;
}

const log = (businessId: string, actor: string, action: string, t: string) =>
  supabase.from("fw_fin_audit_log").insert({ business_id: businessId, actor, action, source: "whatsapp", detail: { to: t } }).then(() => null, () => null);

export async function POST(req: NextRequest) {
  try {
    const { action, phone, code, ticket } = await req.json().catch(() => ({}));
    const p = normPhone(String(phone ?? ""));
    if (!/^\d{11,15}$/.test(p)) return NextResponse.json({ error: "Enter your WhatsApp number with country code, e.g. 98765 43210 (India)." }, { status: 400 });
    const who = await userForPhone(supabase, p);
    // Same answer whether the number is unknown or not: don't reveal which numbers have accounts
    const t = tag(p);

    if (action === "send") {
      if (who === "none") {
        const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
        if (limited("p:" + p, 4) || limited("i:" + ip, 10)) return NextResponse.json({ error: "Too many codes requested. Try again in an hour, or sign up with email." }, { status: 429 });
        const otp = String(randomInt(100000, 1000000));
        const r = await sendLinkCode(p, otp);
        if (!r.ok) return NextResponse.json({ error: `${r.error.replace(/ — use the LINK message below.*$/, ".")} Sign up with email for now.` }, { status: 502 });
        return NextResponse.json({ ok: true, sent: true, isNew: true, ticket: makeTicket(p, otp) });
      }
      if (who === "many") return NextResponse.json({ error: `This number is linked to more than one FreWork account. Sign in with email instead. ${FALLBACK}` }, { status: 409 });
      if (await count("whatsapp_login_code_sent", t, 60) >= 5) return NextResponse.json({ error: `Too many codes for this number in the last hour. ${FALLBACK}` }, { status: 429 });
      const otp = String(randomInt(100000, 1000000));
      await supabase.from("fw_fin_wa_links").update({ code: otp, code_expires: new Date(Date.now() + 10 * 60000).toISOString() }).eq("phone", p).eq("verified", true);
      const r = await sendLinkCode(p, otp);
      if (!r.ok) return NextResponse.json({ error: `${r.error.replace(/ — use the LINK message below.*$/, ".")} ${FALLBACK}` }, { status: 502 });
      await log(who.businessId, who.userId, "whatsapp_login_code_sent", t);
      return NextResponse.json({ ok: true, sent: true });
    }

    if (action === "verify") {
      const typed = String(code ?? "").replace(/\D/g, "");
      if (who === "none") {
        if (typed.length !== 6 || !ticketOk(ticket, p, typed)) return NextResponse.json({ error: "That code doesn't match or has expired." }, { status: 400 });
        const token = await signupToken(p);
        if (!token) return NextResponse.json({ error: "Couldn't create your account this way. Sign up with email." }, { status: 500 });
        return NextResponse.json({ ok: true, token, isNew: true });
      }
      if (who === "many") return NextResponse.json({ error: "That code doesn't match. Ask for a new one." }, { status: 400 });
      if (await count("whatsapp_login_bad_code", t, 30) >= 5) return NextResponse.json({ error: `Too many wrong codes. Ask for a new one later. ${FALLBACK}` }, { status: 429 });
      const { data: rows } = await supabase.from("fw_fin_wa_links").select("id,code,code_expires").eq("phone", p).eq("verified", true);
      const hit = ((rows ?? []) as { id: string; code: string | null; code_expires: string | null }[])
        .find(r => r.code && r.code === typed && r.code_expires && Date.parse(r.code_expires) > Date.now());
      if (typed.length !== 6 || !hit) { await log(who.businessId, who.userId, "whatsapp_login_bad_code", t); return NextResponse.json({ error: "That code doesn't match or has expired." }, { status: 400 }); }
      await supabase.from("fw_fin_wa_links").update({ code: null, code_expires: null }).eq("phone", p).eq("verified", true);
      const token = await loginToken(supabase, who.userId);
      if (!token) return NextResponse.json({ error: "Couldn't sign you in this way. Use email sign-in." }, { status: 500 });
      await log(who.businessId, who.userId, "whatsapp_login", t);
      return NextResponse.json({ ok: true, token });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    console.error("whatsapp-otp", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
