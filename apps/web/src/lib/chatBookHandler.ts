// FreBook chat handler, shared by the Node route (messages with files) and the Edge route (typed messages).
// It never imports the file readers itself — the Node route passes them in — so it can run at the edge.
import { tagFeature } from "./usage";
import { quickQuery } from "./quickQuery";
import { KHATA_RULES } from "./khata";
import { affordAmount, affordCheck } from "./affordCheck";
import { cashEntryWarnings } from "./checks";
import { isInterSupply, fixGstSplit } from "./gstSplitFix";
import { NextRequest, NextResponse, after } from "next/server";
import { relevantAccounts } from "@/lib/aiLedgers";
import { planCashSale, customerGstin } from "@/lib/saleSplit";
import { partyByGstin, matchParty, type Party } from "@/lib/partyResolve";
import { createClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import { getAI, asJson } from "@/lib/ai";
import { compactHistory } from "@/lib/aiHistory";
import { checkCredits, addCredits, creditNote, CREDIT_COST } from "@/lib/credits";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { intentSystemFor, loadBusinessContext, interpret as interpretWith, loadQueryBooks as loadBooksWith, accountListForAI, type AiIntent } from "@/lib/intentEngine";
import { TOOLS, runTool, resolvePeriod, monthPeriod, type Tool, type Period } from "@/lib/bookQueries";
import { mergeSameLedgerLines } from "@/lib/frebook/mergeLines";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);
const anthropic = getAI();


import type { Attachment } from "@/lib/attachments";
import { fileHash, aiCacheKey, aiCacheGet, aiCachePut } from "@/lib/aiCache";
import { fileToShelf, fyOfDate } from "@/lib/shelf";
import { validateDraft, looksLikeInjection, INJECTION_REPLY } from "@/lib/frebook/validateDraft";
import { tagUsage } from "@/lib/usage";

// ── POST ───────────────────────────────────────────────────────────────────────
// The 80% credits note rides on a header, so every reply below can stay as it is
export async function handleChatBook(req: NextRequest, deps: { readAttachment?: (f: File) => Promise<Attachment> } = {}) {
  const meter: { note: string | null } = { note: null };
  const res = await handleChatBookInner(req, deps, meter);
  if (meter.note) res.headers.set("x-credit-note", encodeURIComponent(meter.note));
  return res;
}

async function handleChatBookInner(req: NextRequest, deps: { readAttachment?: (f: File) => Promise<Attachment> }, meter: { note: string | null }) {
  try {
    let message = "", business_id = "", user_id = "", session_id: string | null = null;
    let bulk = false, fromShelf = false; // template bulk review: read the row only, don't save a chat session
    let splitOnly = false; // one page of a big bill PDF: just list its vouchers (even one) for the page's bulk review
    let attachment: Attachment | null = null;
    let uploaded: File | null = null;
    let clientHistory: unknown = null;

    const ct = req.headers.get("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      message = (form.get("message") as string) ?? "";
      business_id = (form.get("business_id") as string) ?? "";
      user_id = (form.get("user_id") as string) ?? "";
      session_id = (form.get("session_id") as string) || null;
      try { clientHistory = JSON.parse((form.get("history") as string) || "null"); } catch { /* ignore */ }
      splitOnly = form.get("split_only") === "1";
      bulk = form.get("bulk") === "1";
      fromShelf = form.get("from_shelf") === "1";   // already on the Shelf — don't file it again   // Smart Inbox: many bills in one go — no chat session, not counted as chat messages
      const file = form.get("file") as File | null;
      if (file?.size) {
        if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "File too large (max 15 MB)." }, { status: 413 });
        if (!deps.readAttachment) return NextResponse.json({ error: "Attach files through the main FreBook route." }, { status: 400 });
        attachment = await deps.readAttachment(file);
        uploaded = file;
      }
    } else {
      const body = await req.json();
      ({ message, business_id, user_id } = body);
      session_id = body.session_id ?? null;
      clientHistory = body.history ?? null;
      bulk = body.bulk === true;
    }

    if (!message && !attachment) return NextResponse.json({ error: "message required" }, { status: 400 });
    const gate = await requireBusiness(req, business_id, { write: true });
    if (gate instanceof NextResponse) return gate;
    tagUsage(business_id, gate.user.id);
    user_id = gate.user.id;
    if (!message) message = "Book this transaction from the attached document.";
    if (looksLikeInjection(message)) return NextResponse.json({ error: INJECTION_REPLY, code: "INSTRUCTION_REFUSED" }, { status: 422 });

    // A plain report question ("profit this month", "GST payable", "bank balance"): answered from the books — no AI, no credit
    if (!attachment && !bulk && !splitOnly) {
      const todayQ = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      // "Can I afford ₹2 lakh of stock now?" — a 30-day cash forecast from the books
      const spend = affordAmount(message);
      if (spend) { const r = await affordCheck(supabase, business_id, spend, todayQ).catch(() => null); if (r) return NextResponse.json({ answer: r.answer, session_id }); }
      const { data: fyQ } = await supabase.from("fw_fin_financial_years").select("label,start_date,end_date").eq("business_id", business_id).eq("is_current", true).maybeSingle();
      const fyP: Period = fyQ ? { from: fyQ.start_date, to: fyQ.end_date, label: `FY ${String(fyQ.label).replace(/^FY\s*/i, "")}` } : { from: "2000-01-01", to: todayQ, label: "all time" };
      const q = quickQuery(message, todayQ, fyP);
      if (q) {
        const [books, bizQ] = await Promise.all([loadBooksWith(supabase, business_id, [q.p.to, todayQ].sort().pop()!), loadBusinessContext(supabase, business_id)]);
        if (!books.error) {
          const answer = runTool(q.tool, books.accounts, books.journals, {}, { p: q.p, p2: q.p, today: todayQ }, { currency: bizQ.baseCurrency, locale: bizQ.country === "IN" ? "en-IN" : "en-US" });
          return NextResponse.json({ answer: { ...answer, tool: q.tool, note: [answer.note, "Answered straight from your reports — no AI credit used."].filter(Boolean).join(" ") }, session_id });
        }
      }
    }

    // AI credits: 1 per entry, bill or question. Listing the vouchers in a PDF is free — each is charged when drafted.
    const credit = await checkCredits(supabase, business_id, gate.user.email, CREDIT_COST.chat, attachment ? "reading this bill" : "this message");
    if (!credit.ok) return NextResponse.json({ error: credit.error, code: "credit_limit", upgrade: credit.upgrade, used: credit.used, allowance: credit.allowance }, { status: 402 });
    let charged = false;
    const charge = () => {
      if (charged || splitOnly) return;
      charged = true;
      meter.note = creditNote(credit.used, credit.allowance, credit.trial);
      after(() => addCredits(supabase, credit.ownerId, CREDIT_COST.chat));
    };

    // Every document given to FreBook is also kept on the Shelf (Bills & Invoices rack) — saved after the reply is sent
    if (uploaded && !fromShelf) {
      const file = uploaded, bytes = new Uint8Array(await uploaded.arrayBuffer()), note = message && !/^book this transaction/i.test(message) ? message.slice(0, 300) : null, actor = user_id;
      after(() => fileToShelf(supabase, { businessId: business_id, actorId: actor, rack: "bills", title: file.name, fileName: file.name, mime: file.type, bytes, source: bulk ? "inbox" : "frebook", fy: fyOfDate(new Date().toISOString().slice(0, 10)), notes: note }));
    }

    // One parallel round to the database: rate limit, saved conversation, ledgers, financial year, business
    const hourAgo = new Date(Date.now() - 3600000).toISOString();
    const [{ count }, { data: sess }, { data: accounts }, { data: fy }, { data: biz }] = await Promise.all([
      bulk ? Promise.resolve({ count: 0 }) : supabase.from("fw_fin_chat_sessions").select("id", { count: "exact", head: true }).eq("user_id", user_id).eq("business_id", business_id).gte("created_at", hourAgo),
      session_id ? supabase.from("fw_fin_chat_sessions").select("messages").eq("id", session_id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("fw_fin_chart_of_accounts").select("name,type,sub_type").eq("business_id", business_id).eq("is_group", false).limit(200),
      supabase.from("fw_fin_financial_years").select("id,label,start_date,end_date,is_locked").eq("business_id", business_id).eq("is_current", true).maybeSingle(),
      loadBusinessContext(supabase, business_id).then(d => ({ data: d })),
    ]);
    if ((count ?? 0) >= 60) return NextResponse.json({ error: "Rate limit: 60 messages/hour." }, { status: 429 });

    // Session history; a new conversation gets its id now so the reply needn't wait for the save
    let history: { role: "user" | "assistant"; content: string }[] = [];
    const sessionId = session_id ?? crypto.randomUUID();
    const isNewSession = !session_id;
    if (sess?.messages) history = (sess.messages as typeof history).slice(-16);
    // Saves the conversation after the response has gone out (upsert: a quick follow-up never loses history)
    const owner = user_id, firstTitle = message.slice(0, 60);
    const saveSession = (newHistory: { role: "user" | "assistant"; content: string }[]) => after(async () => {
      const { error } = await supabase.from("fw_fin_chat_sessions").upsert({
        id: sessionId, user_id: owner, business_id, messages: newHistory, updated_at: new Date().toISOString(), ...(isNewSession ? { title: firstTitle } : {}),
      }, { onConflict: "id" });
      if (error) console.error("chat-book session save failed", error.message);
    });
    // The page's own copy of the conversation covers sessions that weren't saved
    if (!history.length && Array.isArray(clientHistory)) {
      history = clientHistory
        .filter((h): h is { role: "user" | "assistant"; content: string } =>
          !!h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string" && h.content.length > 0)
        .map(h => ({ role: h.role, content: h.content.slice(0, 4000) }))
        .slice(-12);
    }

    // Only the ledgers this message can involve (big books: cash/bank, tax, everyday heads, named ones) — fewer tokens per call
    tagFeature(attachment ? "chat: bill / document read" : "chat: entry or question");
    const accountList = accountListForAI(relevantAccounts(accounts ?? [], `${message} ${attachment?.text?.slice(0, 6000) ?? attachment?.name ?? ""} ${history.slice(-4).map(h => h.content).join(" ")}`));

    const today = new Date().toLocaleDateString("en-CA");
    const contextHeader = [
      `Today: ${today}.`,
      `Business: ${biz.name || "unknown"}, Country: ${biz.country}, State: ${biz.state ?? "not set"}, Tax ID: ${biz.gstin ?? "not set"}, Base currency: ${biz.baseCurrency}.`,
      `Financial Year: ${fy?.label ?? "unknown"} (${fy?.start_date} to ${fy?.end_date})${fy?.is_locked ? " — PERIOD LOCKED" : ""}.`,
      `Available Accounts: ${accountList || "none yet — do not name any bank, party or ledger the user didn't say; leave it for the user to choose"}.`,
      attachment ? `\nAttached file: ${attachment.name}.${attachment.text ? `\nFile contents:\n${attachment.text}` : " (see attached document)"}` : "",
    ].filter(Boolean).join(" ");

    // Detect pending clarification
    const lastAssistant = history.length > 0 ? history[history.length - 1] : null;
    const pendingQ = lastAssistant?.role === "assistant" && !lastAssistant.content.trim().startsWith("{") ? lastAssistant.content.trim() : null;

    let claudeMessages: Anthropic.MessageParam[];
    let userTurn: string;

    if (pendingQ) {
      // Only the turns since the last finished entry belong to this transaction
      let start = 0;
      history.forEach((h, i) => { if (h.role === "assistant" && h.content.trim().startsWith("{")) start = i + 1; });
      const thread = history.slice(start);
      const priorUser = thread.filter(h => h.role === "user").map(h => h.content).join("; ");
      const askedSoFar = thread.filter(h => h.role === "assistant").map(h => h.content).join(" | ");
      userTurn = `${contextHeader}\n\nThis is a follow-up in an ongoing conversation about ONE transaction.\nWhat the user said so far: "${priorUser}".\nQuestions you already asked: "${askedSoFar}".\nThe user's latest answer: "${message}".\nCombine everything above — do not ask again for anything already given. Return the full JSON for this ONE transaction with every fact gathered so far; leave "missing" empty unless something essential is still genuinely unknown.`;
      claudeMessages = [{ role: "user", content: userTurn }];
    } else {
      userTurn = `${contextHeader}\n\nUser message: ${message}`;
      claudeMessages = [
        // Only the last 3 exchanges: enough for follow-ups, far less for the model to read
        ...compactHistory(history, 6).map(h => ({ role: h.role, content: h.content } as Anthropic.MessageParam)),
        { role: "user", content: userTurn },
      ];
    }

    if (attachment?.blocks.length) {
      const last = claudeMessages[claudeMessages.length - 1];
      claudeMessages[claudeMessages.length - 1] = { role: "user", content: [...attachment.blocks, { type: "text", text: last.content as string }] };
    }

    // A PDF/photo may hold several vouchers (one per page or several per page). List them all first;
    // more than one → the page opens bulk review, where each voucher is drafted and posted separately.
    if (attachment && !pendingQ) {
      try {
        // The same file read before for this business: its voucher list comes from the cache — no AI call
        const splitKey = uploaded ? aiCacheKey("split", business_id, await fileHash(await uploaded.arrayBuffer())) : null;
        const cachedSplit = splitKey ? await aiCacheGet<string>(supabase, splitKey) : null;
        const split = cachedSplit ? { content: [{ type: "text" as const, text: cachedSplit }] } : await anthropic.messages.create(asJson({
          model: "claude-sonnet-4-6", max_tokens: 8000,
          system: `You list the separate accounting vouchers inside a document for an Indian business (${biz.name || "the business"}, state ${biz.state ?? "unknown"}, GSTIN ${biz.gstin ?? "none"}).
A voucher = one invoice, bill, receipt, payment voucher, journal voucher, credit/debit note or expense slip. Read EVERY page. Pages that continue the same voucher are ONE voucher.
If the document is a bank statement or passbook, reply {"kind":"bank_statement"} only.
Otherwise reply JSON only: {"kind":"vouchers","vouchers":["..."]} — one plain sentence per voucher with every fact shown: type (sale/purchase/expense/receipt/payment/journal/credit note/debit note), date (YYYY-MM-DD), party name, voucher/invoice number, description, taxable value, GST rate and amounts (CGST/SGST/IGST), total, TDS if shown, and how it was paid (cash/bank name/credit) if shown. Example: "Purchase bill B-552 dated 2026-09-03 from XYZ Suppliers for raw material, taxable 50000 plus 12% GST (CGST 3000, SGST 3000), total 56000, on credit".
Never invent facts; leave out what is not shown.
${KHATA_RULES}
For a handwritten book page, each line is one voucher sentence, e.g. "Sale on credit dated 2026-12-05 to Ravi for rice, total 1200".`,
          messages: [{ role: "user", content: [...attachment.blocks, { type: "text", text: `File: ${attachment.name}.${attachment.text ? `\nContents:\n${attachment.text.slice(0, 60000)}` : ""}\nUser note: ${message}\nList the vouchers.` }] }],
        }));
        const sraw = split.content[0].type === "text" ? split.content[0].text : "";
        const sj = JSON.parse(sraw.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as { kind?: string; vouchers?: unknown[] };
        if (splitKey && !cachedSplit && (sj.kind === "vouchers" || sj.kind === "bank_statement")) after(() => aiCachePut(supabase, splitKey, sraw, business_id, "split"));
        const list = (sj.vouchers ?? []).filter((v): v is string => typeof v === "string" && v.trim().length > 8).map(v => v.trim().slice(0, 600));
        if (splitOnly) return NextResponse.json({ multi: { file: attachment.name, sentences: sj.kind === "vouchers" ? list : [] } });
        if (sj.kind === "vouchers" && list.length > 1) {
          const note = message && !/^book this transaction/i.test(message) ? ` (user note: ${message.slice(0, 200)})` : "";
          return NextResponse.json({ multi: { file: attachment.name, sentences: list.slice(0, 200).map((v, i) => `Voucher ${i + 1} from ${attachment!.name}: ${v}${note}`) } });
        }
      } catch (e) { console.error("chat-book voucher split", e); /* fall back to reading it as one voucher */ }
    }

    // A long list (dozens of expenses) needs room for every line in the reply, or it is cut off and unreadable
    const lastText = JSON.stringify(claudeMessages[claudeMessages.length - 1]?.content ?? "");
    const big = lastText.length > 900 || (lastText.match(/\\n/g) ?? []).length > 12;
    const response = await anthropic.messages.create(asJson({
      model: "claude-sonnet-4-6", max_tokens: big ? 16000 : 1500,
      system: intentSystemFor(biz), messages: claudeMessages,
    }), { timeout: big ? 110000 : 45000, maxRetries: 1 }).catch(e => { console.error("chat-book intent", e); return null; });
    if (!response) return NextResponse.json({ error: "FreBook’s AI is slow right now — please send that again." }, { status: 503 });
    charge();

    let raw = response.content[0].type === "text" ? response.content[0].text.trim() : "";
    // Sometimes the model answers in words (e.g. a bill line with no payment mode). Ask once more for the JSON,
    // putting whatever is unknown into "missing" so the draft asks the user instead of failing.
    if (!/\{[\s\S]*\}/.test(raw) && response.stop_reason !== "max_tokens") {
      const again = await anthropic.messages.create(asJson({
        model: "claude-sonnet-4-6", max_tokens: 1500, system: intentSystemFor(biz),
        messages: [...claudeMessages, { role: "assistant", content: raw || "…" }, { role: "user", content: "Reply with the JSON object only, in the required format. Book it as a transaction; list anything unknown (such as how it was paid) in \"missing\" instead of asking in words." }],
      }), { timeout: 45000, maxRetries: 1 }).catch(() => null);
      const t = again?.content[0]?.type === "text" ? again.content[0].text.trim() : "";
      if (/\{[\s\S]*\}/.test(t)) raw = t;
    }
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch || (response.stop_reason === "max_tokens" && !/\}\s*$/.test(raw))) return NextResponse.json({ error: response.stop_reason === "max_tokens"
      ? "That list is too long to book in one message. Send it in parts of about 40 lines, or use the Journal template (Excel) for long lists."
      : "I couldn't understand that. Try describing it as e.g. \"Paid ₹25,000 rent from my bank account\"." }, { status: 422 });

    let ai: AiIntent;
    try { ai = JSON.parse(jsonMatch[0]); } catch { return NextResponse.json({ error: "I couldn't understand that. Please rephrase." }, { status: 422 }); }

    // A general question (about FreBook, how to do something, accounting / GST / tax): answered in words, not figures
    if (ai.kind === "help") {
      const { guideSystemPrompt } = await import("@/lib/guide");
      const r = await anthropic.messages.create({
        model: "claude-sonnet-4-6", max_tokens: 900,
        system: guideSystemPrompt("/finance/chat-book", null) + `
About FreBook: an AI bookkeeping app by FreWork (frework.online) for small businesses. People book entries by chatting or on WhatsApp ("paid rent 25000 from HDFC"), upload bills, bank statements and sales / purchase sheets, and FreBook drafts the vouchers, posts them, keeps GST (GSTR-1, 3B, 2B match), makes invoices, reports (P&L, Balance Sheet), a 360° audit, and syncs with Tally and Zoho Books.
Business: ${biz.name || "this business"} (${biz.country}${biz.state ? `, ${biz.state}` : ""}).
Format: plain text. Use "- " for bullet points and "1. " for steps; **bold** for key words; mention pages by their path like /finance/tally so they become links. No tables, no headings.`,
        messages: [...compactHistory(history, 4).map(h => ({ role: h.role, content: h.content } as Anthropic.MessageParam)), { role: "user", content: message }],
      }, { timeout: 45000, maxRetries: 1 }).catch(e => { console.error("chat-book help", e); return null; });
      const text = r?.content[0]?.type === "text" ? r.content[0].text.trim() : "";
      if (!text) return NextResponse.json({ error: "FreBook’s AI is slow right now — please ask again." }, { status: 503 });
      const answer = { tool: "help", title: ai.topic ? String(ai.topic).slice(0, 80) : "FreBook AI", summary: text, metrics: [], links: [{ label: "Help Centre", href: "/finance/help" }] };
      saveSession([...history, { role: "user" as const, content: message }, { role: "assistant" as const, content: text.slice(0, 3000) }].slice(-20));
      return NextResponse.json({ answer, session_id: sessionId });
    }

    // A question about the books: compute the answer from posted entries
    if (ai.kind === "query") {
      const tool = (TOOLS as readonly string[]).includes(ai.tool ?? "") ? ai.tool as Tool : "search";
      const fyPeriod: Period = fy ? { from: fy.start_date, to: fy.end_date, label: `FY ${fy.label.replace(/^FY\s*/i, "")}` } : { from: "2000-01-01", to: today, label: "all time" };
      const defaultP = tool === "compare" ? monthPeriod(today, 0) : fyPeriod;
      const p = resolvePeriod(ai.period, defaultP);
      const p2 = resolvePeriod(ai.period2, tool === "compare" ? monthPeriod(p.from, -1) : fyPeriod);
      const loadUntil = [p.to, p2.to, today].sort().pop()!;
      const books = await loadBooksWith(supabase, business_id, loadUntil);
      if (books.error) return serverError("chat-book/query", books.error, "I couldn't read your books right now. Please try again.");
      const answer = runTool(tool, books.accounts, books.journals, ai.params ?? {}, { p, p2, today }, { currency: biz.baseCurrency, locale: biz.country === "IN" ? "en-IN" : "en-US" });
      const newHistory = [...history, { role: "user" as const, content: message }, { role: "assistant" as const, content: JSON.stringify({ kind: "answer", tool, summary: answer.summary }) }].slice(-20);
      saveSession(newHistory);
      return NextResponse.json({ answer: { ...answer, tool }, session_id: sessionId });
    }
    const parsed = await interpretWith(supabase, ai, accounts ?? [], business_id, today, biz);
    // The AI proposes; the validation layer decides (entity resolution, no silent ledgers, narration fidelity, GST, amounts)
    const verdict = validateDraft({
      message, history: history.filter(h => h.role === "user").map(h => h.content),
      draft: { lines: parsed.lines, narrative: parsed.narrative, party_name: parsed.party_name },
      ledgers: (accounts ?? []) as { name: string; type?: string; sub_type?: string | null }[],
      business: { gstin: biz.gstin, country: biz.country }, draftsInMessage: 1,
    });
    parsed.lines = parsed.lines.map((l, i) => ({ ...l, account: verdict.lines[i]?.account ?? l.account, is_new_account: verdict.lines[i]?.is_new_account ?? l.is_new_account }));
    parsed.lines = mergeSameLedgerLines(parsed.lines);
    parsed.narrative = verdict.narration;
    for (const b of verdict.blocked) parsed.warnings.unshift(`⛔ ${b}`);

    // The party: a GSTIN or a short name in the message means a saved customer / supplier when one matches
    let partyGstin: string | null = null;
    if (biz.country === "IN" || !biz.country) {
      const accs = (accounts ?? []) as { name: string; type?: string; sub_type?: string | null }[];
      const party = (parsed.party_name ?? "").trim();
      const typedG = customerGstin(parsed.party_gstin, message, null, biz.gstin);
      const rename = (to: string) => {
        if (party) parsed.lines = parsed.lines.map(l => l.account.trim().toLowerCase() === party.toLowerCase() ? { ...l, account: to, is_new_account: !accs.some(a => a.name.trim().toLowerCase() === to.toLowerCase()) } : l);
        parsed.party_name = to;
      };
      if (typedG) {
        partyGstin = typedG;
        const hit = await partyByGstin(supabase, business_id, typedG);
        if (hit && hit.name.toLowerCase() !== party.toLowerCase()) { rename(hit.name); parsed.warnings.push(`ℹ GSTIN ${typedG} is your saved party “${hit.name}”.`); }
      } else if (party && !accs.some(a => a.name.trim().toLowerCase() === party.toLowerCase())) {
        const { data: cs } = await supabase.from("fw_fin_contacts").select("name,gstin").eq("business_id", business_id).eq("is_active", true).limit(2000);
        const parties: Party[] = [...((cs ?? []) as Party[]), ...accs.filter(a => /receivable|payable|debtor|creditor/i.test(`${a.sub_type ?? ""} ${a.type ?? ""}`)).map(a => ({ name: a.name, gstin: null }))];
        const m = matchParty(party, parties);
        const pick = m.exact ?? (m.options.length === 1 ? m.options[0] : null);
        if (pick) { if (pick.name !== party) { rename(pick.name); parsed.warnings.push(`ℹ “${party}” taken as your saved party “${pick.name}”. Change it in the ledger box if that's wrong.`); } partyGstin = pick.gstin ?? null; }
        else if (m.options.length > 1) parsed.warnings.push(`⚠ “${party}” matches more than one saved party: ${m.options.slice(0, 5).map(o => o.name).join(", ")}. Pick the right one in the ledger box, or keep it as a new party.`);
      } else if (party) {
        const { data: c } = await supabase.from("fw_fin_contacts").select("gstin").eq("business_id", business_id).ilike("name", party.replace(/[%_]/g, "\\$&")).limit(1).maybeSingle();
        partyGstin = (c as { gstin?: string | null } | null)?.gstin ?? null;
      }
    }

    // IGST or CGST + SGST by rule: the party's GSTIN state vs ours; no GSTIN → the place of supply if named, else CGST + SGST
    if (biz.country === "IN" || !biz.country) {
      const inter = isInterSupply(biz.gstin, partyGstin ?? parsed.party_gstin, message);
      if (inter !== null) {
        const fixed = fixGstSplit(parsed.lines, inter, ((accounts ?? []) as { name: string }[]).map(a => a.name));
        if (fixed.changed) {
          parsed.lines = fixed.lines;
          const t = (re: RegExp) => fixed.lines.filter(l => re.test(l.account)).reduce((s, l) => s + Math.abs((Number(l.debit) || 0) - (Number(l.credit) || 0)), 0);
          if (parsed.gst) parsed.gst = { ...parsed.gst, igst: t(/\bigst\b/i), cgst: t(/\bcgst\b/i), sgst: t(/\b(s|ut)gst\b/i), transaction_type: inter ? "inter" : "intra" };
          parsed.warnings.push(inter
            ? `ℹ IGST used: ${partyGstin ? `the party's GSTIN is from another state (${partyGstin.slice(0, 2)})` : "the place of supply is another state"}.`
            : `ℹ CGST + SGST used: ${partyGstin ? "the party's GSTIN is from your state" : "no party GSTIN or other-state place of supply given"}.`);
        }
      }
    }

    // A cash / bank sale to a customer with a GSTIN posts as two entries — say so on the draft
    if ((biz.country === "IN" || !biz.country) && /sale/i.test(parsed.transaction_type ?? "") && !/return|credit/i.test(parsed.transaction_type ?? "")) {
      const accs = (accounts ?? []) as { name: string; type?: string; sub_type?: string | null }[];
      const g = partyGstin;
      if (g) parsed.party_gstin = g;
      const cb = (n: string) => { const a = accs.find(x => x.name.trim().toLowerCase() === n.trim().toLowerCase()); return a && (a.sub_type === "bank" || a.sub_type === "cash") ? true : undefined; };
      const plan = planCashSale(parsed, g, cb);
      if (plan) {
        // Show both entries as drafts: 1) the B2B sales invoice to the customer, 2) the receipt from them
        const isNew = (n: string) => !accs.some(a => a.name.trim().toLowerCase() === n.trim().toLowerCase());
        const mark = (ls: typeof plan.sale) => ls.map(l => ({ ...l, is_new_account: isNew(l.account) }));
        const receipt = { ...parsed, transaction_type: "receipt", amount: plan.received, lines: mark(plan.receipt), party_gstin: null,
          gst: { applicable: false, rate: 0, taxable_value: 0, cgst: 0, sgst: 0, igst: 0, transaction_type: null },
          tds: { applicable: false, section: null, rate: 0, amount: 0, net_payment: 0 },
          narrative: `Received from ${plan.customer} against the sales invoice`, warnings: [], more: undefined };
        parsed.lines = mark(plan.sale);
        parsed.narrative = `${parsed.narrative || "Sale"} (B2B, GSTIN ${plan.gstin})`;
        parsed.warnings.push(`ℹ Customer GSTIN ${plan.gstin}: booked as a B2B sales invoice to ${plan.customer}, with the receipt of ₹${plan.received.toLocaleString("en-IN")} from them as the next entry.`);
        parsed.more = [receipt, ...(parsed.more ?? [])];
      }
    }

    // Period lock check
    if (parsed.status === "complete" && fy?.is_locked) {
      parsed.warnings.push("⚠ This accounting period is locked. Transaction cannot be posted without administrator authorization.");
    }

    // Duplicate detection
    let duplicate = null;
    if (parsed.status === "complete" && parsed.transaction_date && parsed.amount > 0) {
      const { data: dupes } = await supabase.from("fw_fin_journals").select("id,entry_no,date,narration,type").eq("business_id", business_id).eq("date", parsed.transaction_date).eq("status", "posted").limit(10);
      if (dupes?.length) {
        const match = dupes.find(d => {
          const amtMatch = d.narration?.toLowerCase().includes(String(Math.round(parsed.amount)));
          const partyMatch = parsed.party_name ? d.narration?.toLowerCase().includes(parsed.party_name.toLowerCase()) : false;
          return amtMatch || partyMatch;
        });
        if (match) duplicate = { entry_no: match.entry_no, date: match.date, narration: match.narration };
      }
    }

    // Cash rules, at the moment of entry: s.40A(3) cash expense over ₹10,000, s.269ST ₹2 lakh cash received, s.269SS/T cash loans
    {
      const accBy = new Map(((accounts ?? []) as { name: string; type: string; sub_type: string | null }[]).map(a => [a.name.trim().toLowerCase(), a]));
      const cashLines = parsed.lines.map(l => { const a = accBy.get(l.account.trim().toLowerCase()); return { name: l.account, type: a?.type ?? l.suggested_type ?? "", sub_type: a?.sub_type ?? null, dr: l.debit || 0, cr: l.credit || 0 }; });
      for (const w of cashEntryWarnings(cashLines, parsed.transaction_date || undefined)) parsed.warnings.push(w);
    }

    if (bulk) return NextResponse.json({ parsed, verdict, session_id: null, duplicate, fy_locked: !!fy?.is_locked });

    // Many sales typed one by one today: point to invoices / the sales template, which cost no credits
    if (!attachment && /sale/i.test(parsed.transaction_type ?? "") && !/return|credit/i.test(parsed.transaction_type ?? "")) {
      const dayStart = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T00:00:00+05:30`).toISOString();
      const { count: salesToday } = await supabase.from("fw_fin_journals").select("id", { count: "exact", head: true })
        .eq("business_id", business_id).eq("source", "ai_copilot").eq("type", "sales").gte("created_at", dayStart);
      if ((salesToday ?? 0) >= 9) parsed.warnings.push("💡 Making many sales today? Create them as invoices (/finance/invoices) or upload your sales register with the Sales template — both are free and use no AI credits.");
    }

    // Persist session
    const histContent = message + (attachment ? ` [Attached ${attachment.name}: ${parsed.document_summary ?? "document"}]` : "");
    const assistantContent = parsed.status === "needs_clarification" && parsed.needs_clarification.length > 0 ? parsed.needs_clarification[0] : raw;
    const newHistory = [...history, { role: "user" as const, content: histContent }, { role: "assistant" as const, content: assistantContent }].slice(-20);

    saveSession(newHistory);
    return NextResponse.json({ parsed, verdict, session_id: sessionId, duplicate, fy_locked: !!fy?.is_locked });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/Gemini (429|503)|high demand|overloaded/i.test(msg)) return serverError("chat-book", e, "The AI is busy right now. Please try again in a minute.");
    return serverError("chat-book", e, "I couldn't process that. Please try again.");
  }
}