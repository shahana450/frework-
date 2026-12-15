import { NextRequest, NextResponse } from "next/server";
import { fitVoucherType, type RuleAccount } from "@/lib/journalRules";
import { createClient } from "@supabase/supabase-js";
import type { ParsedTransaction } from "../route";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { resolveLedgers } from "@/lib/ledgerResolve";
import { postJournal, validateEntry, voucherTypeFor, postingErrorMessage } from "@/lib/posting";
import { isCashBankAccount } from "@/lib/journalRules";
import { extractBankRef, findDuplicates, loadBankAccount, importedOnAccount, createBatch } from "@/lib/bankImport";
import { partyDuplicates } from "@/lib/partyDuplicate";
import { voucherKind, isGoodsLedger } from "@/lib/voucherSeries";
import { STATE_CODES } from "@/lib/gstinInfo";

// Runs at the edge nearest the user (Mumbai for India) — next to the database, not across the world
export const runtime = "edge";


const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

type Item = { type_locked?: boolean; ref: string; transaction: ParsedTransaction; original_message?: string; client_key?: string; confirm_duplicate?: boolean; against_invoice_id?: string | null; party_name?: string | null; gst_invoice?: Record<string, unknown> };

// Invoice details from the Sales / Purchase templates (party GSTIN, items): kept on the entry for GSTR-1, ITC and the invoice
const s = (v: unknown, n: number) => v == null || v === "" ? null : String(v).slice(0, n);
const f = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };
function cleanInvoice(g: Record<string, unknown> | undefined) {
  if (!g || typeof g !== "object") return null;
  const items = Array.isArray(g.items) ? (g.items as Record<string, unknown>[]).slice(0, 300).map(i => ({ desc: s(i.desc, 300) ?? "", hsn: s(i.hsn, 8) ?? "", qty: f(i.qty), uqc: s(i.uqc, 8) ?? "NOS", gst_rate: f(i.gst_rate), taxable: f(i.taxable), igst: f(i.igst), cgst: f(i.cgst), sgst: f(i.sgst) })) : [];
  return { customer_gstin: s(g.customer_gstin, 15), supplier_gstin: s(g.supplier_gstin, 15), invoice_no: s(g.invoice_no, 40), party: s(g.party, 200), source: s(g.source, 30), items };
}

// Posts many entries; each one is atomic on its own, so one bad row never blocks the rest
export async function POST(req: NextRequest) {
  try {
    const { items, business_id, account_heads, source: rawSource, bank_account_id: bankIdIn, bank_account_name, card, loan, file_name }: { items: Item[]; business_id: string; account_heads?: Record<string, string>; source?: string; bank_account_id?: string; bank_account_name?: string; card?: boolean; loan?: boolean; file_name?: string } = await req.json();
    let bank_account_id = bankIdIn;
    const source = rawSource === "template" ? "template" : "statement";
    const gate = await requireBusiness(req, business_id, { write: true });
    if (gate instanceof NextResponse) return gate;
    const user_id = gate.user.id;
    if (!items?.length) return NextResponse.json({ error: "Nothing to post." }, { status: 400 });
    if (items.length > 200) return NextResponse.json({ error: "Max 200 entries per request" }, { status: 400 });

    const failures: { ref: string; error: string; code?: string }[] = [];

    // Bank statements: the bank side of every row is the batch's bank account. The row's own lines only give the
    // other ledger — so a row can never make "Bank Charges" (or any non-bank ledger) act as the bank.
    let bank: { id: string; name: string } | null = null, batchId: string | null = null;
    const dupes = new Map<string, string>();
    if (source === "statement") {
      // By name (statement window, Smart Inbox): an existing ledger, or a new one created under Bank Accounts / Current Liabilities (card)
      if (!bank_account_id && bank_account_name?.trim()) {
        const name = bank_account_name.trim();
        if (/\b(charges?|interest|commission|fees?|expenses?)\b/i.test(name)) return NextResponse.json({ error: `"${name}" is an expense ledger, not a bank account. Choose your bank account for this statement.` }, { status: 400 });
        const r = await resolveLedgers(supabase, business_id, [{ name, suggestedType: card || loan ? "liability" : "asset" }], { [name]: loan ? "loan" : card ? "current_liability" : "bank" }, "statement import");
        if (r.ok) bank_account_id = r.ids.get(name)?.id;
      }
      if (!bank_account_id) return NextResponse.json({ error: "Choose the bank account this statement belongs to." }, { status: 400 });
      let bankIsCash = true;
      try { const a = await loadBankAccount(supabase, business_id, bank_account_id, { card: !!card, loan: !!loan, any: true }); bank = { id: a.id, name: a.name }; bankIsCash = isCashBankAccount(a); }
      catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Choose a bank ledger." }, { status: 400 }); }
      const bankKey = bank.name.trim().toLowerCase();
      for (const it of items) {
        const t = it.transaction;
        const amount = Math.round(Math.max(...t.lines.map(l => Math.max(l.debit ?? 0, l.credit ?? 0))) * 100) / 100;
        const others = t.lines.filter(l => l.account.trim().toLowerCase() !== bankKey);
        // Exactly one line must be the other ledger; anything else is ambiguous and is not guessed
        const counter = others.length === 1 ? others[0] : null;
        if (!counter || counter.account.trim().toLowerCase() === bankKey) { failures.push({ ref: it.ref, error: "Choose the ledger for this bank line." }); (it as Item & { skip?: boolean }).skip = true; continue; }
        const out = (counter.debit ?? 0) > 0;          // the other ledger is debited when money goes out of the bank
        t.lines = out
          ? [{ ...counter, debit: amount, credit: 0 }, { account: bank.name, debit: 0, credit: amount, confidence: 1, is_new_account: false, suggested_type: loan ? "liability" : "asset" }]
          : [{ account: bank.name, debit: amount, credit: 0, confidence: 1, is_new_account: false, suggested_type: loan ? "liability" : "asset" }, { ...counter, debit: 0, credit: amount }];
        t.transaction_type = card || loan || !bankIsCash ? "journal" : out ? "payment" : "receipt";
      }
      const live = items.filter(it => !(it as Item & { skip?: boolean }).skip);
      const rows = live.map(it => ({ key: it.ref, date: it.transaction.transaction_date, amount: it.transaction.lines[0].debit ?? 0, ref: extractBankRef(`${it.transaction.narrative ?? ""} ${it.original_message ?? ""}`) }));
      const dates = rows.map(r => r.date).sort();
      const existing = rows.length ? await importedOnAccount(supabase, business_id, bank.id, dates[0], dates[dates.length - 1], rows.map(r => r.ref).filter((x): x is string => !!x)) : [];
      for (const [k, why] of findDuplicates(rows, existing)) dupes.set(k, why);
      for (const r of rows) (live.find(it => it.ref === r.key)!.transaction as ParsedTransaction & { bank_ref?: string | null }).bank_ref = r.ref;
      batchId = await createBatch(supabase, { businessId: business_id, bankAccountId: bank.id, fileName: file_name ?? null, rows: live.length, actorId: gate.user.id });
    }

    // Same party, same day, same amount — as an entry already in the books or an earlier row here — is held back
    if (!bank) {
      const rows = items.filter(it => !(it as Item & { skip?: boolean }).skip).map(it => ({ key: it.ref, date: it.transaction.transaction_date, party: it.transaction.party_name ?? it.party_name ?? null, amount: it.transaction.lines.reduce((s, l) => s + (l.debit ?? 0), 0) }))
        .filter(r => r.party && r.date);
      if (rows.length) {
        const dates = [...new Set(rows.map(r => r.date))];
        const { data: ex } = await supabase.from("fw_fin_journals").select("entry_no,date,party_name,total_debit,metadata").eq("business_id", business_id).eq("status", "posted").is("reversed_by", null).in("date", dates.slice(0, 300)).not("party_name", "is", null).limit(5000);
        // The same row posted before (a re-sent file) is "already posted", not a duplicate of itself
        const ownKeys = new Set(items.map(it => it.client_key).filter(Boolean));
        const found = partyDuplicates(rows, ((ex ?? []) as { entry_no: string; date: string; party_name: string; total_debit: number; metadata: { client_key?: string } | null }[]).filter(e => !ownKeys.has(e.metadata?.client_key)).map(e => ({ date: e.date, party: e.party_name, amount: Number(e.total_debit) || 0, entry_no: e.entry_no })));
        for (const [k, why] of found) dupes.set(k, why);
      }
    }
    const valid = items.filter(it => {
      if ((it as Item & { skip?: boolean }).skip) return false;
      // Possible duplicates are held back unless the user confirmed this row
      if (dupes.has(it.ref) && !it.confirm_duplicate) { failures.push({ ref: it.ref, code: "POSSIBLE_DUPLICATE", error: `Possible duplicate — not posted. ${dupes.get(it.ref)}` }); return false; }
      try {
        validateEntry(it.transaction.lines.map(l => ({ accountId: l.account || "?", dr: l.debit ?? 0, cr: l.credit ?? 0 })), it.transaction.transaction_date);
        return true;
      } catch (e) { failures.push({ ref: it.ref, error: postingErrorMessage(e).message }); return false; }
    });

    const heads: Record<string, string> = { ...(account_heads ?? {}) };
    for (const it of valid) {
      const t = it.transaction, party = (t.party_name ?? it.party_name ?? "").trim();
      const head = t.party_type === "customer" ? "debtors" : t.party_type === "supplier" ? "creditors" : null;
      if (!party || !head) continue;
      const onEntry = t.lines.find(l => l.account.trim().toLowerCase() === party.toLowerCase());
      if (onEntry && !heads[onEntry.account]) heads[onEntry.account] = head;
    }
    const resolved = await resolveLedgers(supabase, business_id, valid.flatMap(it => it.transaction.lines.map(l => ({ name: l.account, suggestedType: l.suggested_type }))), heads, source === "template" ? "template import" : "statement import");
    if (!resolved.ok) return NextResponse.json({ needs_heads: resolved.needHeads, will_create: resolved.willCreate });

    const results: { ref: string; entry_no: string; journal_id: string; already?: boolean }[] = [];

    // Rows posted before with the same client key (double click, retry) are reported, not posted again
    const usedIds = [...new Set([...resolved.ids.values()].map(v => v.id))];
    const accInfo = new Map<string, { type: string | null; sub_type: string | null; group_key: string | null }>();
    for (let i = 0; i < usedIds.length; i += 300) {
      let r = await supabase.from("fw_fin_chart_of_accounts").select("id,type,sub_type,group_key").in("id", usedIds.slice(i, i + 300));
      if (r.error) r = await supabase.from("fw_fin_chart_of_accounts").select("id,type,sub_type").in("id", usedIds.slice(i, i + 300)) as typeof r;
      for (const x of (r.data ?? []) as { id: string; type: string | null; sub_type: string | null; group_key?: string | null }[]) accInfo.set(x.id, { type: x.type, sub_type: x.sub_type, group_key: x.group_key ?? null });
    }
    const keys = valid.map(it => it.client_key).filter((k): k is string => typeof k === "string" && k.length <= 160);
    const done = new Map<string, { id: string; entry_no: string }>();
    for (let i = 0; i < keys.length; i += 100) {
      const { data } = await supabase.from("fw_fin_journals").select("id,entry_no,metadata").eq("business_id", business_id).neq("status", "voided").in("metadata->>client_key", keys.slice(i, i + 100));
      for (const j of (data ?? []) as { id: string; entry_no: string; metadata: { client_key?: string } | null }[]) if (j.metadata?.client_key) done.set(j.metadata.client_key, { id: j.id, entry_no: j.entry_no });
    }
    const CONCURRENCY = 6;
    for (let i = 0; i < valid.length; i += CONCURRENCY) {
      await Promise.all(valid.slice(i, i + CONCURRENCY).map(async it => {
        const t = it.transaction;
        const prior = it.client_key ? done.get(it.client_key) : undefined;
        if (prior) { results.push({ ref: it.ref, entry_no: prior.entry_no, journal_id: prior.id, already: true }); return; }
        try {
          // A bill read as a "payment" with no cash/bank line is a credit purchase (and so on): post the type the lines describe
          const fitted = fitVoucherType(voucherTypeFor(t.transaction_type), t.lines.map(l => ({ account: resolved.ids.get(l.account.trim()) as RuleAccount | undefined, dr: l.debit ?? 0, cr: l.credit ?? 0 })));
          // Purchase voucher only for goods (Purchase Accounts / Stock); an expense is a Journal, or a Payment when paid at
          // once. A type the user chose on the review screen is kept as chosen.
          const vtype = it.type_locked ? voucherTypeFor(t.transaction_type) : voucherKind(fitted, t.lines.map(l => {
            const info = accInfo.get(resolved.ids.get(l.account.trim())?.id ?? "");
            return {
              cashBank: info ? ["bank", "cash"].includes(info.sub_type ?? "") || ["bank", "cash"].includes(info.type ?? "") : /\b(cash in hand|petty cash)\b|^cash$|\bbank\b/i.test(l.account) && !/charges|interest|commission/i.test(l.account),
              dr: l.debit ?? 0, cr: l.credit ?? 0,
              isGoodsPurchase: fitted === "purchase" && (l.debit ?? 0) > 0 && isGoodsLedger(l.account, info?.group_key ?? null),
            };
          }));
          const posted = await postJournal(supabase, {
            businessId: business_id, actorId: user_id, date: t.transaction_date, type: vtype,
            narration: t.narrative || it.original_message?.slice(0, 200) || (source === "template" ? "Template entry" : "Bank statement entry"),
            referenceNo: t.invoice_number, partyName: t.party_name ?? it.party_name ?? null, source, aiGenerated: true, againstInvoiceId: it.against_invoice_id ?? null,
            lines: t.lines.map(l => ({ accountId: resolved.ids.get(l.account.trim())!.id, dr: l.debit ?? 0, cr: l.credit ?? 0 })),
            metadata: { client_key: it.client_key ?? null, original_message: it.original_message, transaction_type: t.transaction_type, confirmed_by: user_id, gst: t.gst ?? null, tds: t.tds ?? null,
              ...(it.gst_invoice && /^(sales|purchase)$/.test(vtype) ? { gst_invoice: cleanInvoice(it.gst_invoice) } : {}),
              ...(bank ? { bank_account_id: bank.id, bank_ref: (t as ParsedTransaction & { bank_ref?: string | null }).bank_ref ?? null, bank_batch_id: batchId } : {}) },
          });
          results.push({ ref: it.ref, entry_no: posted.entryNo, journal_id: posted.id });
        } catch (e) {
          if (it.client_key && /client_key/i.test(e instanceof Error ? e.message : "")) return; // a parallel request already posted it
          const pe = postingErrorMessage(e);
          failures.push({ ref: it.ref, error: pe.message, code: pe.code });
        }
      }));
    }
    // Sales / Purchase template: the party keeps its GSTIN and state on the customer / supplier (GSTR-1 B2B, ITC, next entries)
    const seenParty = new Set<string>();
    for (const it of items) {
      const g = it.gst_invoice as { customer_gstin?: string | null; supplier_gstin?: string | null; party?: string | null } | undefined;
      const gstin = String(g?.customer_gstin || g?.supplier_gstin || "").trim().toUpperCase();
      const name = String(g?.party || it.party_name || "").trim();
      if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin) || !name || seenParty.has(name.toLowerCase())) continue;
      if (!results.some(r => r.ref === it.ref)) continue;
      seenParty.add(name.toLowerCase());
      try {
        const state = STATE_CODES[gstin.slice(0, 2)] ?? null;
        const { data: c } = await supabase.from("fw_fin_contacts").select("id,gstin").eq("business_id", business_id).ilike("name", name.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle();
        if (c && !(c as { gstin?: string | null }).gstin) await supabase.from("fw_fin_contacts").update({ gstin, ...(state ? { state } : {}) }).eq("id", (c as { id: string }).id);
        else if (!c) await supabase.from("fw_fin_contacts").insert({ business_id, name, type: g?.customer_gstin ? "customer" : "supplier", gstin, state, is_active: true, ledger_account_id: resolved.ids.get(name)?.id ?? null });
      } catch { /* the entry is posted; the contact can be fixed later */ }
    }
    return NextResponse.json({ results, failures, created_ledgers: resolved.created, batch_id: batchId });
  } catch (e) {
    return serverError("chat-book/confirm-batch", e, "We couldn't post these entries. Please try again.");
  }
}
