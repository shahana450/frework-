import { NextRequest, NextResponse, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { getAI, asJson } from "@/lib/ai";
import { checkCredits, addCredits, CREDIT_COST } from "@/lib/credits";
import { helpAnswer } from "@/lib/helpSearch";
import { loadQueryBooks } from "@/lib/intentEngine";
import { runAudit360 } from "@/lib/audit360";
import { glossaryFor, topicFor, guideSystemPrompt, plainFindings, misgroupedParties, type GuideStatus, type PlainFinding } from "@/lib/guide";
import { tagUsage } from "@/lib/usage";

// FreBook Guide: GET → this business's setup status (free). POST → answers a question in plain words (Help Centre,
// glossary and guide topics first — free; the AI only when none fits — 1 credit), or explains the health check (audit)
// in plain words (1 credit; without credits the plain built-in explanations are shown). Read-only: changes nothing.
export const runtime = "nodejs";
export const maxDuration = 60;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function loadStatus(bizId: string): Promise<GuideStatus> {
  const count = (q: PromiseLike<{ count: number | null; error: unknown }>) => Promise.resolve(q).then(r => (r.error ? 0 : r.count ?? 0), () => 0);
  const [{ data: biz }, banks, opening, entries, drafts, stmts, lastStmt, wa, team, susp] = await Promise.all([
    sb.from("fw_fin_businesses").select("*").eq("id", bizId).maybeSingle(),
    count(sb.from("fw_fin_chart_of_accounts").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("sub_type", "bank").eq("is_group", false)),
    sb.from("fw_fin_journals").select("id").eq("business_id", bizId).eq("status", "posted").ilike("narration", "Opening balances%").limit(1),
    count(sb.from("fw_fin_journals").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("status", "posted")),
    count(sb.from("fw_fin_journals").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("status", "draft")),
    count(sb.from("fw_fin_bank_import_batches").select("id", { count: "exact", head: true }).eq("business_id", bizId)),
    sb.from("fw_fin_bank_import_batches").select("created_at").eq("business_id", bizId).order("created_at", { ascending: false }).limit(1),
    sb.from("fw_fin_wa_links").select("verified").eq("business_id", bizId),
    count(sb.from("fw_fin_team_members").select("id", { count: "exact", head: true }).eq("business_id", bizId)),
    sb.from("fw_fin_chart_of_accounts").select("id").eq("business_id", bizId).eq("is_group", false).ilike("name", "%suspense%").limit(1),
  ]);
  // Customers / suppliers named on posted sales and purchases, against their ledgers' groups
  const [{ data: partyRows }, { data: accs }] = await Promise.all([
    sb.from("fw_fin_journals").select("party_name,type").eq("business_id", bizId).eq("status", "posted").in("type", ["sales", "purchase", "credit_note", "debit_note"]).not("party_name", "is", null).limit(5000),
    sb.from("fw_fin_chart_of_accounts").select("id,name,type,sub_type").eq("business_id", bizId).eq("is_group", false).limit(5000),
  ]);
  const misgrouped = misgroupedParties(((partyRows ?? []) as { party_name: string; type: string }[]).map(r => ({ name: r.party_name, type: r.type })), (accs ?? []) as { id: string; name: string; type: string; sub_type: string | null }[]);
  const b = (biz ?? {}) as Record<string, unknown>;
  let suspense = { count: 0, amount: 0, accountId: null as string | null };
  const suspId = (susp.data?.[0]?.id as string | undefined) ?? null;
  if (suspId) {
    const { data: ls } = await sb.from("fw_fin_journal_lines").select("dr_amount,cr_amount").eq("account_id", suspId).limit(2000);
    const net = (ls ?? []).reduce((s, l) => s + Number(l.dr_amount ?? 0) - Number(l.cr_amount ?? 0), 0);
    if (Math.abs(net) >= 1) suspense = { count: (ls ?? []).length, amount: Math.round(net), accountId: suspId };
  }
  const links = (wa.data ?? []) as { verified: boolean }[];
  return {
    business: { name: String(b.name ?? ""), state: (b.state as string) || null, gstin: (b.gstin as string) || null, gstStatus: (b.gst_status ?? b.gst_registration ?? b.tax_status ?? null) as string | null, country: String(b.country ?? "IN") },
    banks, openingDone: (opening.data ?? []).length > 0, entries, drafts,
    statements: { count: stmts, last: (lastStmt.data?.[0]?.created_at as string | undefined) ?? null },
    whatsapp: { linked: links.some(l => l.verified), pending: links.some(l => !l.verified) },
    tally: { company: (b.tally_company as string) || null },
    team, suspense, misgrouped,
  };
}

export async function GET(req: NextRequest) {
  try {
    const bizId = req.nextUrl.searchParams.get("business_id");
    const gate = await requireBusiness(req, bizId);
    if (gate instanceof NextResponse) return gate;
    tagUsage(bizId, gate.user.id);
    return NextResponse.json({ status: await loadStatus(bizId!) });
  } catch (e) { return serverError("guide status", e, "Couldn't load your setup status."); }
}

type Reply = { reply: string; source: "glossary" | "help" | "topic" | "ai" | "fallback"; href?: string; cta?: string; steps?: string[]; credits?: string };

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({})) as { business_id?: string; mode?: "ask" | "audit"; question?: string; page?: string };
    const bizId = body.business_id ?? null;
    const gate = await requireBusiness(req, bizId);
    if (gate instanceof NextResponse) return gate;
    tagUsage(bizId, gate.user.id);

    if (body.mode === "audit") return NextResponse.json(await explainAudit(req, bizId!, gate.user.email));

    const q = String(body.question ?? "").trim().slice(0, 600);
    if (!q) return NextResponse.json({ error: "Type your question." }, { status: 400 });

    // Free answers first: a word explained, a Help Centre article, or a guide topic for a short question
    const g = glossaryFor(q);
    if (g) return NextResponse.json({ reply: `${g.term}: ${g.plain}`, source: "glossary" } satisfies Reply);
    const help = helpAnswer(q);
    if (help) return NextResponse.json({ reply: help.body || help.reply, source: "help", href: help.href, cta: "Read the full guide" } satisfies Reply);
    const topic = topicFor(q);
    if (topic && q.split(/\s+/).length <= 5) return NextResponse.json({ reply: topic.intro, steps: topic.steps, source: "topic", href: topic.href, cta: topic.cta } satisfies Reply);

    // The AI, with this business's status, in plain words — 1 credit
    const credit = await checkCredits(sb, bizId, gate.user.email, CREDIT_COST.question, "this question");
    if (!credit.ok) {
      return NextResponse.json(topic
        ? { reply: topic.intro, steps: topic.steps, source: "topic", href: topic.href, cta: topic.cta, credits: credit.error } satisfies Reply
        : { reply: "I couldn't find a ready answer for that, and the AI needs credits to answer it. The Help Centre has step-by-step guides, or ask FreWork support on WhatsApp.", source: "fallback", href: "/finance/help", cta: "Open Help Centre", credits: credit.error } satisfies Reply);
    }
    const status = await loadStatus(bizId!).catch(() => null);
    const res = await getAI().messages.create({ model: "claude-sonnet-4-6", max_tokens: 700, system: guideSystemPrompt(String(body.page ?? ""), status), messages: [{ role: "user", content: q }] }, { timeout: 40000 }).catch(e => { console.error("guide ai", e); return null; });
    const text = res?.content?.[0]?.type === "text" ? res.content[0].text.trim() : "";
    if (!text) {
      return NextResponse.json(topic
        ? { reply: topic.intro, steps: topic.steps, source: "topic", href: topic.href, cta: topic.cta } satisfies Reply
        : { reply: "The AI is busy right now — please ask again in a minute, or open the Help Centre.", source: "fallback", href: "/finance/help", cta: "Open Help Centre" } satisfies Reply);
    }
    after(() => addCredits(sb, credit.ownerId, CREDIT_COST.question));
    return NextResponse.json({ reply: text, source: "ai", ...(topic ? { href: topic.href, cta: topic.cta } : {}) } satisfies Reply);
  } catch (e) { return serverError("guide", e, "The Guide couldn't answer right now."); }
}

/** The health check in plain words: the worst findings, each with what it means and what to do. */
async function explainAudit(req: NextRequest, bizId: string, email: string | null | undefined): Promise<{ score?: number; fy?: string; findings: (PlainFinding & { todo?: string })[]; ai: boolean; credits?: string; error?: string }> {
  const today = new Date().toLocaleDateString("en-CA");
  const { data: fy } = await sb.from("fw_fin_financial_years").select("id,label,start_date,end_date").eq("business_id", bizId).lte("start_date", today).gte("end_date", today).maybeSingle();
  if (!fy) return { findings: [], ai: false, error: "Set up your financial year first (Settings → Financial year)." };
  const [books, drafts, opening] = await Promise.all([
    loadQueryBooks(sb, bizId, fy.end_date),
    sb.from("fw_fin_journals").select("id", { count: "exact", head: true }).eq("business_id", bizId).eq("status", "draft").gte("date", fy.start_date).lte("date", fy.end_date),
    sb.from("fw_fin_journals").select("id").eq("business_id", bizId).eq("status", "posted").eq("date", fy.start_date).ilike("narration", "Opening balances%").limit(1),
  ]);
  if (books.error) return { findings: [], ai: false, error: "Couldn't read your books for the check." };
  const report = runAudit360(books.accounts, books.journals, { from: fy.start_date, to: fy.end_date }, { today, drafts: drafts.count ?? 0, openingPosted: (opening.data ?? []).length > 0 });
  const findings: (PlainFinding & { todo?: string })[] = plainFindings(report.checks);
  const base = { score: report.score, fy: fy.label as string };
  if (!findings.length) return { ...base, findings, ai: false };

  // The AI rewrites each finding for a non-accountant, with one thing to do — 1 credit
  const credit = await checkCredits(sb, bizId, email, CREDIT_COST.question, "explaining the health check");
  if (!credit.ok) return { ...base, findings, ai: false, credits: credit.error };
  const res = await getAI().messages.create(asJson({
    model: "claude-sonnet-4-6", max_tokens: 1200,
    system: "You explain accounting check results to a small-business owner with no accounting knowledge. For each finding give: \"plain\" — what it means in one or two short sentences of everyday words (no jargon; if a term is unavoidable, explain it in brackets), and \"todo\" — one simple thing to do in FreBook. Reply JSON only: {\"items\":[{\"id\":\"...\",\"plain\":\"...\",\"todo\":\"...\"}]}. Keep each id exactly as given. Never invent numbers.",
    messages: [{ role: "user", content: JSON.stringify(findings.map(f => ({ id: f.id, problem: f.title, detail: f.plain, area: f.area, entries: f.count }))) }],
  }), { timeout: 40000 }).catch(e => { console.error("guide audit ai", e); return null; });
  const raw = res?.content?.[0]?.type === "text" ? res.content[0].text : "";
  try {
    const items = (JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}").items ?? []) as { id: string; plain?: string; todo?: string }[];
    const byId = new Map(items.map(i => [i.id, i]));
    if (!byId.size) return { ...base, findings, ai: false };
    after(() => addCredits(sb, credit.ownerId, CREDIT_COST.question));
    return { ...base, ai: true, findings: findings.map(f => { const x = byId.get(f.id); return x ? { ...f, plain: String(x.plain ?? f.plain).slice(0, 400), todo: x.todo ? String(x.todo).slice(0, 240) : undefined } : f; }) };
  } catch { return { ...base, findings, ai: false }; }
}
