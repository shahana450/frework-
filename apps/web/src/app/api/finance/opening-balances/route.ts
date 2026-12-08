import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getAI } from "@/lib/ai";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { can } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { readAttachment } from "@/lib/attachments";
import { LEDGER_HEADS, inferHead } from "@/lib/ledgerHeads";
import { resolveLedgers, makeFinder } from "@/lib/ledgerResolve";
import { postJournal, reverseJournal, postingErrorMessage } from "@/lib/posting";
import { planOpening, cleanHead, type TbRow } from "@/lib/openingTb";
import { tagUsage } from "@/lib/usage";

export const maxDuration = 120;
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const keyFor = (fyId: string) => `opening:${fyId}`;
// The opening entry in force for a year: its key starts with opening:<fy> (edits add a suffix) and it isn't reversed
async function currentOpening(bizId: string, fyId: string) {
  const { data } = await supabase.from("fw_fin_journals").select("id,entry_no,date,total_debit,metadata,reversed_by,reversal_of,status").eq("business_id", bizId).like("metadata->>client_key", `${keyFor(fyId)}%`).eq("status", "posted").is("reversed_by", null).is("reversal_of", null).order("created_at", { ascending: false }).limit(1);
  return (data ?? [])[0] as { id: string; entry_no: string; date: string; total_debit: number } | undefined;
}

const PROMPT = `This is a TRIAL BALANCE (or balance sheet + P&L) of a business at the end of its financial year.
List EVERY ledger with its closing balance. Do not total, skip or merge ledgers; skip only group subtotal / grand total rows.
For each ledger choose its group key from: ${LEDGER_HEADS.map(h => `${h.key} (${h.label})`).join(", ")}.
Opening stock is a trading (P&L) item: give it head "purchase". Closing stock, if shown (in the TB, P&L or balance sheet), goes in "closing_stock" — not as a row.
Return ONLY JSON: {"as_on":"YYYY-MM-DD or null","closing_stock":0,"rows":[{"ledger":"","head":"","debit":0,"credit":0}]}`;

// Existing ledger → its group key, so the user's own chart wins over the AI's guess
const headOfAccount = (a: { type: string; sub_type: string | null; name: string }) =>
  LEDGER_HEADS.find(h => h.type === a.type && h.sub_type === a.sub_type)?.key ?? inferHead(a.name)?.key ?? (a.type === "income" ? "indirect_income" : a.type === "expense" ? "indirect_expense" : a.type === "equity" ? "capital" : a.type === "liability" ? "current_liability" : "current_asset");

export async function GET(req: NextRequest) {
  try {
    const bizId = new URL(req.url).searchParams.get("business_id");
    const gate = await requireBusiness(req, bizId);
    if (gate instanceof NextResponse) return gate;
    tagUsage(bizId, gate.user.id);
    const { data: fys } = await supabase.from("fw_fin_financial_years").select("id,label,start_date,end_date,is_current,is_locked").eq("business_id", bizId!).order("start_date", { ascending: false });
    const sp = new URL(req.url).searchParams;
    // Every ledger with its opening balance for one year (from the opening entry in force)
    // One ledger's opening balance in the current year (for the ledger edit dialog)
    if (sp.get("view") === "one") {
      const fy = (fys ?? []).find(f => f.is_current) ?? (fys ?? [])[0];
      const cur = fy ? await currentOpening(bizId!, fy.id) : undefined;
      let net = 0;
      if (cur) { const { data: ls } = await supabase.from("fw_fin_journal_lines").select("dr_amount,cr_amount").eq("journal_id", cur.id).eq("account_id", sp.get("account_id") ?? ""); for (const l of ls ?? []) net += (Number(l.dr_amount) || 0) - (Number(l.cr_amount) || 0); }
      net = Math.round(net * 100) / 100;
      return NextResponse.json({ fy: fy?.label ?? null, as_on: fy?.start_date ?? null, amount: Math.abs(net), side: net < 0 ? "cr" : "dr" });
    }
    if (sp.get("view") === "ledgers") {
      const fyId = sp.get("fy_id") ?? "";
      const accounts: { id: string; name: string; type: string; sub_type: string | null }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("fw_fin_chart_of_accounts").select("id,name,type,sub_type").eq("business_id", bizId!).eq("is_group", false).order("name").range(from, from + 999);
        if (error) return serverError("opening-balances ledgers", error, "Couldn't load the ledgers.");
        accounts.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      const cur = fyId ? await currentOpening(bizId!, fyId) : undefined;
      const bal = new Map<string, { dr: number; cr: number }>();
      if (cur) {
        const { data: ls } = await supabase.from("fw_fin_journal_lines").select("account_id,dr_amount,cr_amount").eq("journal_id", cur.id);
        for (const l of ls ?? []) { const b = bal.get(l.account_id) ?? { dr: 0, cr: 0 }; b.dr += Number(l.dr_amount) || 0; b.cr += Number(l.cr_amount) || 0; bal.set(l.account_id, b); }
      }
      return NextResponse.json({ entry: cur ? { id: cur.id, entry_no: cur.entry_no } : null, ledgers: accounts.map(a => { const b = bal.get(a.id) ?? { dr: 0, cr: 0 }; const net = Math.round((b.dr - b.cr) * 100) / 100; return { ...a, head: headOfAccount(a), dr: net > 0 ? net : 0, cr: net < 0 ? -net : 0 }; }) });
    }
    const posted = (await Promise.all((fys ?? []).map(async f => { const c = await currentOpening(bizId!, f.id); return c ? { ...c, fy: f.id } : null; }))).filter(Boolean) as { id: string; entry_no: string; date: string; total_debit: number; fy: string }[];
    const { data: biz } = await supabase.from("fw_fin_businesses").select("entity_type,business_type").eq("id", bizId!).maybeSingle();
    return NextResponse.json({ fys: fys ?? [], posted: posted.map(p => ({ id: p.id, entry_no: p.entry_no, date: p.date, total: p.total_debit, fy_id: p.fy })), entity: (biz as { entity_type?: string; business_type?: string } | null)?.entity_type ?? (biz as { business_type?: string } | null)?.business_type ?? null });
  } catch (e) {
    return serverError("opening-balances", e, "Couldn't load opening balances.");
  }
}

export async function POST(req: NextRequest) {
  try {
    // 1) Read a trial balance file with AI
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData();
      const bizId = String(form.get("business_id") ?? "");
      const gate = await requireBusiness(req, bizId, { write: true });
      if (gate instanceof NextResponse) return gate;
      tagUsage(bizId, gate.user.id);
      const file = form.get("file") as File | null;
      if (!file?.size) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
      if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "File too large (max 15 MB)." }, { status: 413 });
      const att = await readAttachment(file);
      const res = await getAI().messages.create({ model: "claude-sonnet-4-6", max_tokens: 16000, messages: [{ role: "user", content: [...att.blocks, { type: "text", text: `${PROMPT}${att.text ? `\n\nFile contents:\n${att.text}` : ""}` }] }] });
      const raw = res.content[0]?.type === "text" ? res.content[0].text : "";
      let d: { as_on?: string | null; closing_stock?: number; rows?: TbRow[] };
      try { d = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? ""); } catch { return NextResponse.json({ error: "I couldn't read a trial balance in that file. Try a clearer PDF or the Excel export." }, { status: 422 }); }
      const { data: accounts } = await supabase.from("fw_fin_chart_of_accounts").select("id,name,type,sub_type").eq("business_id", bizId).eq("is_group", false).limit(2000);
      const find = makeFinder(accounts ?? []);
      const rows = (d.rows ?? []).filter(r => r?.ledger && ((+r.debit || 0) || (+r.credit || 0))).slice(0, 1000).map(r => {
        const hit = find(r.ledger) as { id: string; name: string; type: string; sub_type: string | null } | undefined;
        return { ledger: hit?.name ?? String(r.ledger).trim().slice(0, 120), head: hit ? headOfAccount(hit) : cleanHead(r.head) || inferHead(r.ledger)?.key || "", debit: Math.abs(+r.debit || 0), credit: Math.abs(+r.credit || 0), existing: !!hit };
      });
      return NextResponse.json({ rows, as_on: d.as_on ?? null, closing_stock: Math.abs(+(d.closing_stock ?? 0)) || 0, file: file.name });
    }

    // 2) Post the reviewed rows as one opening entry
    const body = await req.json().catch(() => ({})) as { mode?: string; lines?: { account_id: string; dr: number; cr: number }[]; business_id?: string; fy_id?: string; rows?: TbRow[]; retained?: string; retained_head?: string; closing_stock?: number; stock_ledger?: string; small_difference_to?: string; difference_to?: string | null; preview?: boolean };
    const bizId = body.business_id;
    const gate = await requireBusiness(req, bizId, { write: true });
    if (gate instanceof NextResponse) return gate;
    tagUsage(bizId, gate.user.id);
    // 2a) Edit: every ledger's opening balance typed on the page. The entry in force is reversed and a new one posted —
    //     history is never rewritten.
    // 2b) One ledger's opening balance (from the ledger create / edit dialog): the year's opening entry is re-posted with
    //     that ledger changed; any imbalance goes to "Difference in Opening Balances" (as Tally does) until the rest is entered.
    if (body.mode === "one") {
      if (!can(gate.role, "post")) return NextResponse.json({ error: "Your role can't change opening balances." }, { status: 403 });
      const one = body as unknown as { account_id?: string; amount?: number; side?: "dr" | "cr"; fy_id?: string };
      const fyQ = supabase.from("fw_fin_financial_years").select("id,label,start_date,is_locked").eq("business_id", bizId!);
      const { data: fy } = one.fy_id ? await fyQ.eq("id", one.fy_id).maybeSingle() : await fyQ.eq("is_current", true).maybeSingle();
      if (!fy) return NextResponse.json({ error: "Add a financial year first (Settings → Financial Years)." }, { status: 400 });
      if (fy.is_locked && !can(gate.role, "lock")) return NextResponse.json({ error: `FY ${fy.label.replace(/^FY\s*/i, "")} is locked.` }, { status: 403 });
      const { data: acc } = await supabase.from("fw_fin_chart_of_accounts").select("id,type").eq("business_id", bizId!).eq("id", one.account_id ?? "").maybeSingle();
      if (!acc) return NextResponse.json({ error: "Ledger not found." }, { status: 404 });
      if (acc.type === "income" || acc.type === "expense") return NextResponse.json({ error: "Income and expense ledgers start each year at nil — no opening balance." }, { status: 400 });
      const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
      const amount = r2(Math.abs(Number(one.amount) || 0));
      const prior = await currentOpening(bizId!, fy.id);
      const bal = new Map<string, number>();
      if (prior) { const { data: ls } = await supabase.from("fw_fin_journal_lines").select("account_id,dr_amount,cr_amount").eq("journal_id", prior.id); for (const l of ls ?? []) bal.set(l.account_id, r2((bal.get(l.account_id) ?? 0) + (Number(l.dr_amount) || 0) - (Number(l.cr_amount) || 0))); }
      const diffRes = await resolveLedgers(supabase, bizId!, [{ name: "Difference in Opening Balances" }], { "Difference in Opening Balances": "capital" }, "Opening balances");
      const diffId = diffRes.ok ? diffRes.ids.get("Difference in Opening Balances")?.id : undefined;
      if (!diffId) return NextResponse.json({ error: "Couldn't set up the opening-difference ledger." }, { status: 500 });
      bal.delete(diffId);
      bal.set(acc.id, one.side === "cr" ? -amount : amount);
      const net = r2([...bal.values()].reduce((s, v) => s + v, 0));
      if (net !== 0) bal.set(diffId, -net);
      const lines = [...bal].filter(([, v]) => v !== 0).map(([id, v]) => ({ accountId: id, dr: v > 0 ? v : 0, cr: v < 0 ? -v : 0 }));
      if (prior) await reverseJournal(supabase, bizId!, gate.user.id, prior.id, "Opening balance changed from the ledger", fy.start_date);
      let entryNo: string | null = null;
      if (lines.length >= 2) {
        const posted = await postJournal(supabase, { businessId: bizId!, actorId: gate.user.id, date: fy.start_date, type: "journal", narration: `Opening balances as on ${fy.start_date}${prior ? ` (revised; replaces ${prior.entry_no})` : ""}`,
          source: "opening_balances", force: fy.is_locked, reviewed: true, lines, metadata: { client_key: `${keyFor(fy.id)}:o${Date.now()}`, opening: true, replaces: prior?.id ?? null } });
        entryNo = posted.entryNo;
      }
      await logAudit(supabase, { businessId: bizId!, actor: gate.user.id, action: "opening_balance_ledger", source: "opening_balances", detail: { fy: fy.label, account: acc.id, amount, side: one.side ?? "dr", entry_no: entryNo, difference: net } });
      return NextResponse.json({ ok: true, entry_no: entryNo, difference: net });
    }
    if (body.mode === "edit") {
      if (!can(gate.role, "post")) return NextResponse.json({ error: "Your role can't change opening balances." }, { status: 403 });
      const { data: fy } = await supabase.from("fw_fin_financial_years").select("id,label,start_date,is_locked").eq("business_id", bizId!).eq("id", body.fy_id ?? "").maybeSingle();
      if (!fy) return NextResponse.json({ error: "Choose the financial year." }, { status: 400 });
      if (fy.is_locked && !can(gate.role, "lock")) return NextResponse.json({ error: `FY ${fy.label.replace(/^FY\s*/i, "")} is locked. Only the owner or an admin can change it.` }, { status: 403 });
      const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
      const lines = (body.lines ?? []).map(l => ({ accountId: String(l.account_id), dr: r2(l.dr), cr: r2(l.cr) })).filter(l => l.dr > 0 || l.cr > 0);
      if (lines.some(l => l.dr < 0 || l.cr < 0 || (l.dr > 0 && l.cr > 0))) return NextResponse.json({ error: "Each ledger opens either in debit or in credit." }, { status: 400 });
      const ids = [...new Set(lines.map(l => l.accountId))];
      if (ids.length) { const { data: own } = await supabase.from("fw_fin_chart_of_accounts").select("id").eq("business_id", bizId!).in("id", ids); if ((own ?? []).length !== ids.length) return NextResponse.json({ error: "Some ledgers weren't found." }, { status: 400 }); }
      const dr = r2(lines.reduce((s, l) => s + l.dr, 0)), cr = r2(lines.reduce((s, l) => s + l.cr, 0));
      if (Math.abs(dr - cr) >= 0.01) return NextResponse.json({ error: `Debits ₹${dr.toLocaleString("en-IN")} and credits ₹${cr.toLocaleString("en-IN")} differ by ₹${Math.abs(dr - cr).toLocaleString("en-IN")}.` }, { status: 422 });
      const prior = await currentOpening(bizId!, fy.id);
      if (!lines.length && !prior) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
      if (prior) await reverseJournal(supabase, bizId!, gate.user.id, prior.id, "Opening balances edited", fy.start_date);
      let entryNo: string | null = null, total = 0;
      if (lines.length >= 2) {
        const posted = await postJournal(supabase, { businessId: bizId!, actorId: gate.user.id, date: fy.start_date, type: "journal", narration: `Opening balances as on ${fy.start_date}${prior ? ` (revised; replaces ${prior.entry_no})` : ""}`,
          source: "opening_balances", force: fy.is_locked, reviewed: true, lines, metadata: { client_key: `${keyFor(fy.id)}:e${Date.now()}`, opening: true, replaces: prior?.id ?? null } });
        entryNo = posted.entryNo; total = posted.total;
      }
      await logAudit(supabase, { businessId: bizId!, actor: gate.user.id, action: "opening_balances_edited", source: "opening_balances", detail: { fy: fy.label, replaced: prior?.entry_no ?? null, entry_no: entryNo, lines: lines.length, total } });
      return NextResponse.json({ ok: true, entry_no: entryNo, replaced: prior?.entry_no ?? null, total });
    }
    const rows = (body.rows ?? []).slice(0, 1000);
    const missingHead = rows.filter(r => r.ledger?.trim() && !cleanHead(r.head)).map(r => r.ledger);
    const plan = planOpening(rows.map(r => ({ ...r, head: cleanHead(r.head) })), { retained: (body.retained || "Capital Account").trim(), retainedHead: cleanHead(body.retained_head) || "capital", closingStock: body.closing_stock, stockLedger: (body.stock_ledger || "").trim() || undefined, differenceTo: body.difference_to || null });
    // A few rupees out (e.g. paise left off a typed figure) → to the named ledger when the caller allows it
    if (plan.difference !== 0 && !body.difference_to && body.small_difference_to && Math.abs(plan.difference) < 10) {
      body.difference_to = body.small_difference_to.trim();
      Object.assign(plan, planOpening(rows.map(r => ({ ...r, head: cleanHead(r.head) })), { retained: (body.retained || "Capital Account").trim(), retainedHead: cleanHead(body.retained_head) || "capital", closingStock: body.closing_stock, stockLedger: (body.stock_ledger || "").trim() || undefined, differenceTo: body.difference_to }));
    }
    if (body.preview) return NextResponse.json({ plan, missing_head: missingHead });
    if (missingHead.length) return NextResponse.json({ error: `Choose a group for: ${missingHead.slice(0, 8).join(", ")}${missingHead.length > 8 ? "…" : ""}`, missing_head: missingHead }, { status: 400 });
    if (plan.difference !== 0 && !body.difference_to) return NextResponse.json({ error: `Debits and credits differ by ₹${Math.abs(plan.difference).toLocaleString("en-IN")}. Fix the rows, or choose a ledger for the difference.`, plan }, { status: 422 });
    if (plan.lines.length < 2) return NextResponse.json({ error: "Nothing to post." }, { status: 400 });

    const { data: fy } = await supabase.from("fw_fin_financial_years").select("id,label,start_date,is_locked").eq("business_id", bizId!).eq("id", body.fy_id ?? "").maybeSingle();
    if (!fy) return NextResponse.json({ error: "Choose the financial year these balances open." }, { status: 400 });
    if (fy.is_locked && !can(gate.role, "lock")) return NextResponse.json({ error: `FY ${fy.label.replace(/^FY\s*/i, "")} is locked. Only the owner or an admin can post into it.` }, { status: 403 });
    const key = keyFor(fy.id);
    const prior = await currentOpening(bizId!, fy.id);
    if (prior) return NextResponse.json({ error: `Opening balances for FY ${fy.label.replace(/^FY\s*/i, "")} are already posted as ${prior.entry_no}. Reverse that entry first to post them again.` }, { status: 409 });

    const heads = Object.fromEntries(plan.lines.map(l => [l.ledger, l.head]));
    const resolved = await resolveLedgers(supabase, bizId!, plan.lines.map(l => ({ name: l.ledger })), heads, "Opening balances");
    if (!resolved.ok) return NextResponse.json({ error: `Choose a group for: ${resolved.needHeads.map(h => h.account).join(", ")}` }, { status: 400 });
    const posted = await postJournal(supabase, {
      businessId: bizId!, actorId: gate.user.id, date: fy.start_date, type: "journal", narration: `Opening balances as on ${fy.start_date} (brought forward from last year's trial balance)`,
      source: "opening_balances", force: fy.is_locked,
      lines: plan.lines.map(l => ({ accountId: resolved.ids.get(l.ledger.trim())!.id, dr: l.dr, cr: l.cr })),
      metadata: { client_key: `${key}:t${Date.now()}`, opening: true, profit_carried: plan.profit, closing_stock: plan.closingStock, difference: plan.difference, difference_to: body.difference_to ?? null },
    }).catch(e => { throw e; });
    await logAudit(supabase, { businessId: bizId!, actor: gate.user.id, action: "opening_balances", source: "opening_balances", detail: { fy: fy.label, entry_no: posted.entryNo, lines: plan.lines.length, total: posted.total } });
    return NextResponse.json({ ok: true, entry_no: posted.entryNo, journal_id: posted.id, created: resolved.created, total: posted.total });
  } catch (e) {
    const p = postingErrorMessage(e);
    if (p.status !== 500) return NextResponse.json({ error: p.message }, { status: p.status });
    return serverError("opening-balances", e, "Couldn't post the opening balances. Nothing was saved.");
  }
}
