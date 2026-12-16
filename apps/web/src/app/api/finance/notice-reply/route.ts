import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { getAI, asJson } from "@/lib/ai";
import { readAttachmentLean } from "@/lib/attachments";
import { loadQueryBooks, loadBusinessContext } from "@/lib/intentEngine";
import { checkCredits, addCredits } from "@/lib/credits";
import { tagUsage } from "@/lib/usage";
import { fileToShelf, fyOfDate } from "@/lib/shelf";

// GST / income-tax notice reply drafter: the AI reads the notice together with the business's month-by-month figures
// from its books (sales, output GST, input credit), lists each point the officer raises against what the books show,
// and drafts a point-wise reply for the CA to check and edit. 3 AI credits. The notice is filed on the Shelf.
export const maxDuration = 120;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const COST = 3;
const r0 = (n: number) => Math.round(n);

/** Month-by-month GST figures from the books (last 24 months). */
function monthly(accounts: { id: string; name: string; type: string }[], journals: { date: string; type: string; lines: { account_id: string; dr: number; cr: number }[] }[], from: string) {
  const acc = new Map(accounts.map(a => [a.id, a]));
  const gst = (id: string) => /\b(cgst|sgst|igst|utgst|gst|cess)\b/i.test(acc.get(id)?.name ?? "");
  const m = new Map<string, { sales: number; outTax: number; purchases: number; itc: number }>();
  for (const j of journals) {
    if (j.date < from) continue;
    const k = j.date.slice(0, 7), x = m.get(k) ?? { sales: 0, outTax: 0, purchases: 0, itc: 0 };
    const isSale = /sale|credit_note/i.test(j.type), isBuy = /purchase|expense|debit_note|payment|journal/i.test(j.type);
    for (const l of j.lines) {
      const a = acc.get(l.account_id); if (!a) continue;
      if (isSale && gst(l.account_id)) x.outTax += (+l.cr || 0) - (+l.dr || 0);
      else if (isSale && a.type === "income") x.sales += (+l.cr || 0) - (+l.dr || 0);
      else if (isBuy && gst(l.account_id) && (+l.dr || 0) > 0) x.itc += +l.dr;
      else if (isBuy && a.type === "expense") x.purchases += (+l.dr || 0) - (+l.cr || 0);
    }
    m.set(k, x);
  }
  return [...m.entries()].sort().map(([k, v]) => `${k}: sales ${r0(v.sales)}, output GST ${r0(v.outTax)}, purchases/expenses ${r0(v.purchases)}, input GST ${r0(v.itc)}`).join("\n");
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const bizId = String(form.get("business_id") ?? "");
    const gate = await requireBusiness(req, bizId, { write: true });
    if (gate instanceof NextResponse) return gate;
    tagUsage(bizId, gate.user.id, "gst notice reply");
    const file = form.get("file") as File | null;
    if (!file?.size) return NextResponse.json({ error: "Attach the notice (PDF or photo)." }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "File too large (max 15 MB)." }, { status: 413 });
    const credit = await checkCredits(sb, bizId, gate.user.email, COST, "reading this notice");
    if (!credit.ok) return NextResponse.json({ error: credit.error, code: "credit_limit" }, { status: 402 });

    const bytes = Buffer.from(await file.arrayBuffer());
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const from = new Date(Date.parse(today) - 730 * 86400000).toISOString().slice(0, 10);
    const [att, books, biz] = await Promise.all([readAttachmentLean(bytes, file.name, file.type), loadQueryBooks(sb, bizId, today), loadBusinessContext(sb, bizId)]);
    if (books.error) return serverError("notice-reply", books.error, "Couldn't read your books.");
    const figures = monthly(books.accounts, books.journals, from);

    const system = `You are an experienced Indian GST and income-tax practitioner helping a small business reply to a notice.
Read the notice. Compare what the officer says with the business's own month-by-month figures (from its books, given below).
Reply with JSON only:
{"notice_type": "e.g. ASMT-10 / DRC-01 / DRC-01A / REG-03 / Income-tax 143(1) / 148A", "section": "", "reference": "notice / DIN number", "period": "e.g. FY 2023-24 or Apr–Jun 2024", "reply_due": "YYYY-MM-DD or null", "amount_demanded": number or null,
 "summary": "2–3 plain sentences: what the notice is about and what it asks",
 "issues": [{"issue": "", "notice_says": "", "books_show": "", "explanation": "likely reason for the difference and how to explain it"}],
 "documents_needed": ["documents to attach"],
 "reply_letter": "a formal, point-wise reply to the officer: business name and GSTIN, notice reference and date, each point answered using the books figures, documents enclosed, request to drop the proceedings; use [square brackets] for anything not known"}
Never invent figures: use only those in the notice or in the books. Where the books agree with the notice, say the tax is payable and suggest paying it with interest (DRC-03) instead of disputing.`;
    const user = `Business: ${biz.name}, GSTIN ${biz.gstin ?? "not set"}, state ${biz.state ?? "-"}.
Books — monthly figures (₹):
${figures || "No entries in the last 24 months."}

The notice file: ${att.name}.${att.text ? `\nText:\n${att.text.slice(0, 40000)}` : ""}`;
    const res = await getAI().messages.create(asJson({ model: "claude-sonnet-4-6", max_tokens: 6000, system, messages: [{ role: "user", content: [...att.blocks, { type: "text", text: user }] }] }), { timeout: 110000, maxRetries: 1 });
    const raw = res.content[0]?.type === "text" ? res.content[0].text : "";
    let out: Record<string, unknown>;
    try { out = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? ""); } catch { return NextResponse.json({ error: "Couldn't read this notice. Try a clearer PDF or photo." }, { status: 422 }); }
    await addCredits(sb, credit.ownerId, COST);

    // Keep the notice on the Shelf, with its reply-by date in the due dates
    const due = typeof out.reply_due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(out.reply_due) ? out.reply_due : null;
    await fileToShelf(sb, { businessId: bizId, actorId: gate.user.id, rack: "notices", title: `${String(out.notice_type ?? "Notice")} ${String(out.period ?? "")}`.trim().slice(0, 120), fileName: file.name, mime: file.type, bytes: new Uint8Array(bytes),
      source: "upload", fy: fyOfDate(today), docType: String(out.notice_type ?? "Notice").slice(0, 60), reference: String(out.reference ?? "").slice(0, 80) || null,
      replyDue: due, amount: typeof out.amount_demanded === "number" ? out.amount_demanded : null, aiSummary: String(out.summary ?? "").slice(0, 1000) }).catch(() => null);
    return NextResponse.json({ ok: true, ...out, credits_used: COST });
  } catch (e) {
    return serverError("notice-reply", e, "Couldn't draft the reply. Please try again.");
  }
}
