import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { ParsedTransaction } from "../route";
import { resolveLedgers } from "@/lib/ledgerResolve";
import { postJournal, validateEntry, voucherTypeFor, postingErrorMessage } from "@/lib/posting";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { can } from "@/lib/permissions";
import { canonicalName } from "@/lib/frebook/validateDraft";
import { voucherKind } from "@/lib/voucherSeries";
import { inferHead, headFromType } from "@/lib/ledgerHeads";
import { planCashSale, customerGstin } from "@/lib/saleSplit";
import { STATE_CODES } from "@/lib/gstinInfo";

const canonKeyOf = (s: string) => canonicalName(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isGstLedger = (s: string) => /\b(cgst|sgst|igst|utgst|gst|cess)\b/i.test(s);
const suggestedHead = (name: string, type?: string | null) => (inferHead(name) ?? headFromType(type)).key;

// Runs at the edge nearest the user (Mumbai for India) — next to the database, not across the world
export const runtime = "edge";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { transaction, business_id, session_id, original_message, force_post: forceRequested, account_heads, client_key }: {
      client_key?: string;
      transaction: ParsedTransaction;
      business_id: string;
      session_id: string | null;
      original_message: string;
      force_post?: boolean;
      account_heads?: Record<string, string>;
    } = body;

    const gate = await requireBusiness(req, business_id, { write: true });
    if (gate instanceof NextResponse) return gate;
    const user_id = gate.user.id;
    // Only the owner or an admin may post into a locked period
    const force_post = !!forceRequested && can(gate.role, "lock");

    // Idempotency: the same chat entry is posted only once, however many times it is sent
    const key = typeof client_key === "string" && client_key.length <= 120 ? client_key : null;
    const already = async () => {
      if (!key) return null;
      const { data } = await supabase.from("fw_fin_journals").select("id,entry_no").eq("business_id", business_id).eq("metadata->>client_key", key).neq("status", "voided").limit(1).maybeSingle();
      return data ? NextResponse.json({ success: true, already_posted: true, journal_id: data.id, entry_no: data.entry_no }) : null;
    };
    const prior = await already();
    if (prior) return prior;

    if (!transaction?.lines?.length) {
      return NextResponse.json({ error: "Nothing to post." }, { status: 400 });
    }

    // Check the amounts before creating any ledgers
    try { validateEntry(transaction.lines.map(l => ({ accountId: l.account || "?", dr: l.debit ?? 0, cr: l.credit ?? 0 })), transaction.transaction_date); }
    catch (e) { const p = postingErrorMessage(e); return NextResponse.json({ error: p.message }, { status: p.status }); }

    // The same gate as drafting, enforced here so nothing reaches the books by skipping the draft card
    const [{ data: bizRow }, { data: existing }] = await Promise.all([
      supabase.from("fw_fin_businesses").select("gstin,country").eq("id", business_id).maybeSingle(),
      supabase.from("fw_fin_chart_of_accounts").select("name,type,sub_type").eq("business_id", business_id).eq("is_group", false).limit(5000),
    ]);
    const gstin = (bizRow as { gstin?: string | null } | null)?.gstin ?? null;
    const country = (bizRow as { country?: string | null } | null)?.country ?? "IN";
    if (country === "IN" && !(gstin && gstin.trim().length >= 15) && transaction.lines.some(l => isGstLedger(l.account) && ((l.debit ?? 0) || (l.credit ?? 0)))) {
      return NextResponse.json({ error: "This business has no GSTIN, so GST can't be charged or claimed. Remove the GST lines, or add your GSTIN in Business Details if you're registered.", code: "GST_UNREGISTERED" }, { status: 422 });
    }
    // A cash / bank sale to a customer with a GSTIN: a B2B invoice to the customer, then the receipt from them
    const accOf = (n: string) => (existing ?? []).find(x => canonKeyOf(x.name) === canonKeyOf(n)) as { name: string; type?: string; sub_type?: string | null } | undefined;
    const isCashBankAcc = (n: string) => { const a = accOf(n); return a && (a.sub_type === "bank" || a.sub_type === "cash" || /^(cash|bank)$/i.test(a.type ?? "")) ? true : undefined; };
    const escLike = (s: string) => s.replace(/[%_]/g, "\\$&");
    const { data: savedCust } = transaction.party_name?.trim() && /sale/i.test(transaction.transaction_type ?? "")
      ? await supabase.from("fw_fin_contacts").select("id,gstin").eq("business_id", business_id).ilike("name", escLike(transaction.party_name.trim())).limit(1).maybeSingle()
      : { data: null };
    const custGstin = customerGstin(transaction.party_gstin, original_message, (savedCust as { gstin?: string | null } | null)?.gstin, gstin);
    const plan = country === "IN" ? planCashSale(transaction, custGstin, isCashBankAcc) : null;
    const saleGstin = country === "IN" && /sale/i.test(transaction.transaction_type ?? "") && !/return|credit/i.test(transaction.transaction_type ?? "") ? custGstin : null;
    const saleLines = plan ? plan.sale : transaction.lines;
    const allLines = plan ? [...plan.sale, ...plan.receipt] : transaction.lines;
    const heads: Record<string, string> = { ...(account_heads ?? {}) };
    if (plan && !accOf(plan.customer) && !heads[plan.customer]) heads[plan.customer] = "debtors";   // the customer's ledger goes under Sundry Debtors

    // No silent ledger creation: every new ledger needs its group confirmed by the user
    const have = new Set((existing ?? []).map(a => canonKeyOf(a.name)));
    const unconfirmed = [...new Set(allLines.map(l => l.account.trim()))].filter(n => !have.has(canonKeyOf(n)) && !heads[n]);
    if (unconfirmed.length) {
      return NextResponse.json({ needs_heads: unconfirmed.map(account => ({ account, suggested: suggestedHead(account, allLines.find(l => l.account.trim() === account)?.suggested_type) })), will_create: [] });
    }

    const resolved = await resolveLedgers(supabase, business_id, allLines.map(l => ({ name: l.account, suggestedType: l.suggested_type })), heads);
    if (!resolved.ok) return NextResponse.json({ needs_heads: resolved.needHeads, will_create: resolved.willCreate });

    const narration = transaction.narrative || original_message?.slice(0, 200) || "FreBook entry";
    const resolvedLines = saleLines.map(l => {
      const acc = resolved.ids.get(l.account.trim())!;
      return { account_id: acc.id, account_name: acc.name, dr_amount: l.debit ?? 0, cr_amount: l.credit ?? 0, fc_dr: l.fc_debit, fc_cr: l.fc_credit };
    });

    let posted;
    try {
      posted = await postJournal(supabase, {
        businessId: business_id, actorId: user_id, date: transaction.transaction_date,
        type: plan ? "sales" : voucherKind(voucherTypeFor(transaction.transaction_type), transaction.lines.map(l => { const a = (existing ?? []).find(x => canonKeyOf(x.name) === canonKeyOf(l.account)) as { sub_type?: string | null; type?: string } | undefined; return { cashBank: a?.sub_type === "bank" || a?.sub_type === "cash" || /^(cash|bank)$/i.test(a?.type ?? "") || /\b(cash in hand|petty cash)\b|^cash$|\bbank\b/i.test(l.account) && !/charges|interest|commission/i.test(l.account), dr: l.debit ?? 0, cr: l.credit ?? 0, isGoodsPurchase: transaction.transaction_type === "purchase" && /^purchases?\b|purchase a\/c|stock|raw material/i.test(l.account) }; })), narration, referenceNo: transaction.invoice_number,
        partyName: transaction.party_name, source: "ai_copilot", aiGenerated: true, force: force_post,
        lines: resolvedLines.map(l => ({ accountId: l.account_id, dr: l.dr_amount, cr: l.cr_amount, fcDr: l.fc_dr, fcCr: l.fc_cr })),
        currency: transaction.fx?.currency ?? null, exchangeRate: transaction.fx?.rate ?? null,
        checkDuplicate: req.headers.get("x-confirm-duplicate") !== "1",
        metadata: {
          client_key: key,
          original_message, ai_narrative: transaction.narrative, transaction_type: transaction.transaction_type,
          party: transaction.party_name, gst: transaction.gst, tds: transaction.tds, ai_confidence: transaction.confidence,
          warnings: transaction.warnings, document_summary: transaction.document_summary ?? null, confirmed_by: user_id, fx: transaction.fx ?? null,
          ...(saleGstin ? { customer_gstin: saleGstin } : {}), ...(plan ? { split_from_cash_sale: true } : {}),
        },
      });
    } catch (e) {
      // Two sends at the same moment: the database lets only one through — return that one
      if (key && /client_key/i.test(e instanceof Error ? e.message : "")) { const won = await already(); if (won) return won; }
      const p = postingErrorMessage(e);
      if (p.status === 500) return serverError("chat-book/confirm", e, p.message);
      return NextResponse.json({ error: p.message, code: p.code, duplicate: p.duplicate }, { status: p.status });
    }
    const journal = { id: posted.id };
    let entryNo = posted.entryNo;
    let receiptNo: string | null = null;
    if (saleGstin && transaction.party_name?.trim()) {
      // The customer keeps their GSTIN (GSTR-1 reports the sale as B2B against it)
      const custName = transaction.party_name.trim();
      const { data: cust } = await supabase.from("fw_fin_contacts").select("id,gstin").eq("business_id", business_id).ilike("name", escLike(custName)).limit(1).maybeSingle();
      const state = STATE_CODES[saleGstin.slice(0, 2)] ?? null;
      if (cust && !(cust as { gstin?: string | null }).gstin) await supabase.from("fw_fin_contacts").update({ gstin: saleGstin, ...(state ? { state } : {}) }).eq("id", (cust as { id: string }).id);
      else if (!cust) await supabase.from("fw_fin_contacts").insert({ business_id, name: custName, type: "customer", gstin: saleGstin, state, is_active: true, ledger_account_id: resolved.ids.get(custName)?.id ?? null }).then(() => null, () => null);
    }
    if (plan) {
      // 2. The receipt: cash / bank received from the customer against the invoice
      try {
        const rc = await postJournal(supabase, {
          businessId: business_id, actorId: user_id, date: transaction.transaction_date, type: "receipt",
          narration: `Received from ${plan.customer} against ${entryNo}`, referenceNo: entryNo, partyName: plan.customer, source: "ai_copilot", aiGenerated: true, force: force_post,
          lines: plan.receipt.map(l => ({ accountId: resolved.ids.get(l.account.trim())!.id, dr: l.debit ?? 0, cr: l.credit ?? 0 })),
          checkDuplicate: false,
          metadata: { client_key: key ? `${key}:receipt` : null, receipt_for: journal.id, original_message, confirmed_by: user_id, split_from_cash_sale: true },
        });
        receiptNo = rc.entryNo;
        entryNo = `${entryNo} + ${rc.entryNo}`;
      } catch (e) {
        const p = postingErrorMessage(e);
        return NextResponse.json({ success: true, journal_id: journal.id, entry_no: entryNo, receipt_error: `The sales invoice ${entryNo} is posted, but the receipt couldn't be: ${p.message} Record the receipt from ${plan.customer} separately.` });
      }
    }
    const totalDr = posted.total, totalCr = posted.total;
    const created = resolved.created;

    // Update session with posted entry reference
    if (session_id) {
      const { data: sess } = await supabase.from("fw_fin_chat_sessions").select("messages").eq("id", session_id).single();
      if (sess?.messages) {
        const msgs = sess.messages as { role: string; content: string }[];
        msgs.push({ role: "assistant", content: `✓ Posted: ${entryNo}` });
        await supabase.from("fw_fin_chat_sessions").update({ messages: msgs.slice(-20), updated_at: new Date().toISOString() }).eq("id", session_id);
      }
    }

    return NextResponse.json({
      success: true,
      journal_id: journal.id,
      entry_no: entryNo,
      lines: resolvedLines,
      total_dr: totalDr,
      total_cr: totalCr,
      created_ledgers: created,
      ...(plan ? { split: { invoice: posted.entryNo, receipt: receiptNo, customer: plan.customer, gstin: plan.gstin, amount: plan.received } } : {}),
    });
  } catch (e) {
    return serverError("chat-book/confirm", e, "We couldn't post this entry. Nothing was saved — please try again.");
  }
}
