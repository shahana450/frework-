import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { buildTrialBalance, buildPL, loadBookLines, statementAmount } from "@/lib/books";
import { loadQueryBooks } from "@/lib/intentEngine";
import { cashFindings, personalFindings, depreciationProposals } from "@/lib/checks";
import { entityOf, compute } from "@/lib/itrPack";
import { sec, yearLabel, actName } from "@/lib/itAct";
import { buildStyledWorkbook, type SheetSpec } from "@/lib/styledWorkbook";
import { logAudit } from "@/lib/audit";

// GET ?business_id&fy_id → ITR-ready pack (Excel): computation of income, add-backs with their entries, income-tax
// depreciation schedule, s.43B dues, TDS / advance tax credits, and what to check against 26AS / AIS. No AI.
export const maxDuration = 60;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const bizId = q.get("business_id");
  const gate = await requireBusiness(req, bizId, { action: "export_data" });
  if (gate instanceof NextResponse) return gate;
  try {
    const fyId = q.get("fy_id");
    const [{ data: fy }, { data: biz }] = await Promise.all([
      fyId && !fyId.startsWith("auto-") ? sb.from("fw_fin_financial_years").select("label,start_date,end_date").eq("id", fyId).eq("business_id", bizId!).maybeSingle()
        : sb.from("fw_fin_financial_years").select("label,start_date,end_date").eq("business_id", bizId!).eq("is_current", true).maybeSingle(),
      sb.from("fw_fin_businesses").select("*").eq("id", bizId!).single(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const y = today.slice(5) >= "04-01" ? +today.slice(0, 4) : +today.slice(0, 4) - 1;
    const start = fy?.start_date ?? `${y}-04-01`, end = fy?.end_date ?? `${y + 1}-03-31`;
    const ys = +start.slice(0, 4), fyLabel = `FY ${ys}-${String(ys + 1).slice(2)}`, ay = yearLabel(start);
    const [{ lines, accounts, error }, books] = await Promise.all([loadBookLines(sb, bizId!, end), loadQueryBooks(sb, bizId!, end)]);
    if (error || books.error) return serverError("itr-pack", error ?? books.error, "Couldn't read your books.");
    const tb = buildTrialBalance(accounts, lines, start, end);
    const pl = buildPL(tb);
    const b = (biz ?? {}) as Record<string, string | null>;
    const name = String(b.legal_name || b.name || "Business");
    const entity = entityOf(b.business_type, name);
    const acc = books.accounts.map(a => ({ id: a.id, name: a.name, type: a.type, sub_type: a.sub_type }));

    const cash = cashFindings(acc, books.journals, start, end).filter(f => f.rule === "40A(3)");
    const personal = personalFindings(acc, books.journals, start, end);
    const itDep = depreciationProposals(acc, books.journals, start, end, true);
    const bookDep = tb.filter(r => r.group === "indirect_expense" && /depreciation/i.test(r.name)).reduce((s, r) => s + statementAmount(r), 0);
    const dues = tb.filter(r => (r.group === "duties" || r.group === "current_liability") && /(gst|cgst|sgst|igst|tds|tcs|\bpf\b|provident|esi|professional tax|bonus|gratuity|leave encash)/i.test(r.name) && !/input|receivable|itc|credit ledger/i.test(r.name) && statementAmount(r) > 0);
    const tds = tb.filter(r => r.group === "current_asset" && /tds|tcs/i.test(r.name) && /receivable|deducted|credit|advance|recoverable/i.test(r.name));
    const adv = tb.filter(r => r.group === "current_asset" && /advance tax|self.?assessment/i.test(r.name));
    const sum = (rs: typeof tb) => rs.reduce((s, r) => s + statementAmount(r), 0);
    const c = compute(entity, pl.netProfit, cash.reduce((s, f) => s + f.amount, 0), sum(dues), bookDep, itDep.reduce((s, d) => s + d.amount, 0), personal.reduce((s, p) => s + p.amount, 0), sum(tds), sum(adv), start);

    const head = (title: string, heads: string[]) => [[title], [name], [`${fyLabel} · ${ay}`], [], heads];
    const comp: SheetSpec = { name: "Computation", widths: [70, 20], moneyFrom: 1, rows: [
      ...head("COMPUTATION OF INCOME (draft)", ["Particulars", "Amount (₹)"]),
      ["Net profit as per books", c.netProfit], ["Add:"], ...c.addBacks.map(x => [`   ${x.label}`, Math.round(x.amount)]),
      ["Less:"], ...c.deductions.map(x => [`   ${x.label}`, Math.round(x.amount)]),
      ["Total income (business)", c.taxable], [`Tax — ${c.basis}`, c.tax],
      ["Less: TDS / TCS credit (as per books — match with 26AS)", c.tdsCredit], ["Less: Advance / self-assessment tax paid", c.advanceTax],
      [c.payable >= 0 ? "Tax payable" : "Refund due", Math.abs(c.payable)],
    ] };
    const dis: SheetSpec = { name: "Add-backs detail", widths: [14, 36, 18, 40], moneyFrom: 2, rows: [
      ...head("ADD-BACKS — ENTRIES", ["Date", "Party / ledger", "Amount (₹)", "Why"]),
      [`Cash payments over ₹10,000 a day — ${sec("40A(3)", start)}`], ...cash.map(f => [f.date, f.party, f.amount, `Entries ${f.entries.join(", ")}`]),
      ["Possible personal expenses"], ...personal.map(p => [p.date, `${p.ledger} (${p.entry})`, p.amount, p.why]),
      [`Statutory dues unpaid at year end — ${sec("43B", start)}`], ...dues.map(r => [end, r.name, Math.round(statementAmount(r)), "Allowed only if paid by the return due date"]),
    ] };
    const dep: SheetSpec = { name: "Depreciation (IT)", widths: [34, 16, 16, 16, 18, 16], moneyFrom: 1, rows: [
      ...head("DEPRECIATION AS PER INCOME-TAX ACT (WDV)", ["Asset", "Opening WDV", "Added ≥180 days", "Added <180 days", "Rate", "Depreciation"]),
      ...itDep.map(d => [d.asset, d.opening, d.added, d.addedLate, d.rateLabel, d.amount]),
      ["Total", "", "", "", "", itDep.reduce((s, d) => s + d.amount, 0)],
    ] };
    const notes: SheetSpec = { name: "Check before filing", widths: [100], moneyFrom: 99, rows: [
      ["CHECK BEFORE FILING"], [name], [`${fyLabel} · ${ay}`], [], ["Item"],
      [`Download ${start >= "2026-04-01" ? "Form 168 (annual information statement, formerly 26AS)" : "Form 26AS"} and AIS from the income-tax portal; match TDS/TCS credits and any income shown there with the books.`],
      [`${sec("43B", start)}: GST, TDS, PF/ESI, bonus and similar dues are allowed only when paid by the return due date — remove from the add-back what was paid in time.`],
      ["MSME rule (old s.43B(h)): payments to MSME suppliers outstanding beyond 45 days (15 without agreement) at year end are disallowed — see Payables → MSME."],
      ["Depreciation uses Income-tax WDV block rates by the asset's name; check the blocks, and that opening WDV matches last year's return."],
      [`Tax shown is under the new regime for a ${entity === "company" ? `domestic company (${sec("115BAA", start)})` : entity === "firm" ? "firm / LLP" : "proprietor (business income only — add other income, deductions and choose old/new regime)"}.`],
      [`Section numbers are under the ${actName(start)}${start >= "2026-04-01" ? " (old 1961 numbers in brackets)" : ""}.`],
      ["Prepared automatically from FreBook books — a draft for your CA, not a filed return."],
    ] };
    const bytes = await buildStyledWorkbook([comp, dis, dep, notes], `${name} · ITR pack · ${ay}`);
    await logAudit(sb, { businessId: bizId!, actor: gate.user.id, action: "itr_pack", source: "reports", detail: { fy: fyLabel } });
    const file = `${name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40)}-ITR-Pack-${ay.replace(/\s+/g, "")}.xlsx`;
    return new NextResponse(bytes as unknown as BodyInit, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return serverError("itr-pack", e, "Couldn't make the ITR pack. Please try again.");
  }
}
