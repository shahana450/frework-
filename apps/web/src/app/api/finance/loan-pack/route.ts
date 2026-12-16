import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { buildTrialBalance, loadBookLines } from "@/lib/books";
import { loadQueryBooks } from "@/lib/intentEngine";
import { computeCashFlow } from "@/lib/cashFlow";
import { yearFigures, project, ratios, type YearFigures } from "@/lib/loanPack";
import { buildStyledWorkbook, type SheetSpec } from "@/lib/styledWorkbook";
import { logAudit } from "@/lib/audit";

// GET ?business_id&fy_id[&growth=15] → Loan-ready pack (Excel): summary, operating statement, balance sheet
// analysis, ratios, projections, cash flow and the assumptions behind them. Built from the books; no AI.
export const maxDuration = 60;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const minusYear = (iso: string) => `${+iso.slice(0, 4) - 1}${iso.slice(4)}`;

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const bizId = q.get("business_id");
  const gate = await requireBusiness(req, bizId, { action: "export_data" });
  if (gate instanceof NextResponse) return gate;
  try {
    const fyId = q.get("fy_id");
    const growth = Math.min(1, Math.max(-0.5, (Number(q.get("growth") ?? 15) || 0) / 100));
    const fyq = fyId && !fyId.startsWith("auto-")
      ? sb.from("fw_fin_financial_years").select("label,start_date,end_date").eq("id", fyId).eq("business_id", bizId!).maybeSingle()
      : sb.from("fw_fin_financial_years").select("label,start_date,end_date").eq("business_id", bizId!).eq("is_current", true).maybeSingle();
    const [{ data: fy }, { data: biz }] = await Promise.all([fyq, sb.from("fw_fin_businesses").select("*").eq("id", bizId!).single()]);
    const today = new Date().toISOString().slice(0, 10);
    const y = today.slice(5) >= "04-01" ? +today.slice(0, 4) : +today.slice(0, 4) - 1;
    const start = fy?.start_date ?? `${y}-04-01`, end = fy?.end_date ?? `${y + 1}-03-31`;
    const pStart = minusYear(start), pEnd = minusYear(end);

    const { lines, accounts, error } = await loadBookLines(sb, bizId!, end);
    if (error) return serverError("loan-pack", error, "Couldn't read your books.");
    const sub = new Map(accounts.map(a => [a.id, a.sub_type ?? null]));
    const tb = (s: string, e: string) => buildTrialBalance(accounts, lines, s, e).map(r => ({ ...r, sub_type: sub.get(r.id) ?? null }));
    const b = (biz ?? {}) as Record<string, string | null>;
    const taxRate = /company|private|pvt|ltd|opc/i.test(`${b.business_type ?? ""} ${b.legal_name ?? b.name ?? ""}`) ? 0.25 : 0.30;
    const prevHas = lines.some(l => l.date >= pStart && l.date <= pEnd);
    const cur = yearFigures(tb(start, end), taxRate), prev = prevHas ? yearFigures(tb(pStart, pEnd), taxRate) : null;
    const p1 = project(cur, growth, taxRate), p2 = project(p1, growth, taxRate);
    const books = await loadQueryBooks(sb, bizId!, end);
    const cf = books.error ? null : computeCashFlow(books.accounts, books.journals, start, end);

    const name = String(b.legal_name || b.name || "Business");
    const fyLabel = fy?.label ? `FY ${String(fy.label).replace(/^FY\s*/i, "")}` : `FY ${y}-${String(y + 1).slice(2)}`;
    const ys = +start.slice(0, 4);
    const yl = (n: number) => `FY ${n}-${String(n + 1).slice(2)}`;
    const cols = [prev ? `${yl(ys - 1)} (actual)` : null, `${fyLabel} (actual${end > today ? ", to date" : ""})`, `${yl(ys + 1)} (projected)`, `${yl(ys + 2)} (projected)`].filter(Boolean) as string[];
    const years: YearFigures[] = [...(prev ? [prev] : []), cur, p1, p2];
    const row = (label: string, f: (y: YearFigures) => number) => [label, ...years.map(f)];
    const head = (title: string, period: string, heads: string[]) => [[title], [name], [period], [], heads];

    const operating: SheetSpec = { name: "Operating Statement", widths: [42, 18, 18, 18, 18], moneyFrom: 1, rows: [
      ...head("OPERATING STATEMENT (CMA Form II style)", "Amounts in ₹", ["Particulars", ...cols]),
      ["I. Income"], row("Net sales (excluding GST)", y => y.sales), row("Other income", y => y.otherIncome), row("Total income", y => y.sales + y.otherIncome),
      ["II. Costs"], row("Purchases / direct costs", y => y.purchases), row("Gross profit", y => y.grossProfit),
      row("Operating expenses", y => y.expenses), row("Interest & finance costs", y => y.interest), row("Depreciation", y => y.depreciation),
      row("Profit before tax", y => y.pbt), row(`Tax (estimated at ${Math.round(taxRate * 100)}%)`, y => y.tax), row("Profit after tax", y => y.pat),
      row("Cash accruals (PAT + depreciation)", y => y.pat + y.depreciation),
    ] };
    const bsa: SheetSpec = { name: "Balance Sheet Analysis", widths: [42, 18, 18, 18, 18], moneyFrom: 1, rows: [
      ...head("BALANCE SHEET ANALYSIS (CMA Form III style)", `As at year end · amounts in ₹`, ["Particulars", ...cols]),
      ["I. Liabilities"], row("Sundry creditors (trade)", y => y.creditors), row("Bank borrowings — CC / OD", y => y.bankBorrowing),
      row("Statutory dues (GST, TDS)", y => y.duties), row("Other current liabilities", y => y.otherCurrentLiab),
      row("Total current liabilities", y => y.creditors + y.bankBorrowing + y.duties + y.otherCurrentLiab),
      row("Term loans", y => y.termLoans), row("Net worth (capital + profit)", y => y.netWorth),
      row("Total liabilities", y => y.creditors + y.bankBorrowing + y.duties + y.otherCurrentLiab + y.termLoans + y.netWorth),
      ["II. Assets"], row("Cash & bank", y => y.cashBank), row("Receivables (debtors)", y => y.receivables), row("Stock", y => y.stock),
      row("Other current assets", y => y.otherCurrent), row("Total current assets", y => y.cashBank + y.receivables + y.stock + y.otherCurrent),
      row("Fixed assets (net)", y => y.fixedAssets), row("Total assets", y => y.cashBank + y.receivables + y.stock + y.otherCurrent + y.fixedAssets),
      row("Working capital gap (CA − CL excl. bank borrowing)", y => y.cashBank + y.receivables + y.stock + y.otherCurrent - (y.creditors + y.duties + y.otherCurrentLiab)),
    ] };
    const rs = years.map(y => ratios(y));
    const rrow = (label: string, f: (r: ReturnType<typeof ratios>) => number | null) => [label, ...rs.map(f)];
    const ratioSheet: SheetSpec = { name: "Key Ratios", widths: [42, 18, 18, 18, 18], moneyFrom: 99, rows: [
      ...head("KEY RATIOS", "Banks usually look for: current ratio ≥ 1.33, TOL/TNW ≤ 3, DSCR ≥ 1.5", ["Ratio", ...cols]),
      rrow("Current ratio", r => r.currentRatio), rrow("Quick ratio", r => r.quickRatio), rrow("Debt–equity (term loans / net worth)", r => r.debtEquity),
      rrow("TOL / TNW", r => r.tolTnw), rrow("Net profit margin %", r => r.netMargin), rrow("Interest cover (times)", r => r.interestCover),
      rrow("DSCR (term loans repaid over 5 years)", r => r.dscr),
    ] };
    const r = rs[prev ? 1 : 0];
    const summary: SheetSpec = { name: "Loan Summary", widths: [44, 40], moneyFrom: 99, rows: [
      ["LOAN APPLICATION SUMMARY (MUDRA / bank style)"], [name], [`Prepared from FreBook books · ${fyLabel}`], [], ["Item", "Detail"],
      ["Business name", name], ["Constitution", b.business_type ?? ""], ["GSTIN", b.gstin ?? ""], ["PAN", b.pan ?? ""],
      ["Address", [b.address, b.city, b.state, b.pincode].filter(Boolean).join(", ")], ["Phone / email", [b.phone, b.email].filter(Boolean).join(" · ")],
      ["Turnover (this year)", `₹${cur.sales.toLocaleString("en-IN")}`], ["Profit after tax (this year)", `₹${cur.pat.toLocaleString("en-IN")}`],
      ["Net worth", `₹${cur.netWorth.toLocaleString("en-IN")}`], ["Existing term loans", `₹${cur.termLoans.toLocaleString("en-IN")}`], ["Existing CC / OD", `₹${cur.bankBorrowing.toLocaleString("en-IN")}`],
      ["Current ratio", String(r.currentRatio ?? "—")], ["DSCR (estimate)", String(r.dscr ?? "—")],
      ["MUDRA category (by loan amount)", "Shishu up to ₹50,000 · Kishore up to ₹5 lakh · Tarun up to ₹10 lakh · Tarun Plus up to ₹20 lakh"],
      ["Loan amount requested", "(fill in)"], ["Purpose of loan", "(fill in — e.g. working capital, machinery)"], ["Repayment period", "(fill in)"],
    ] };
    const cfSheet: SheetSpec | null = cf ? { name: "Cash Flow", widths: [46, 20], moneyFrom: 1, rows: [
      ["CASH FLOW STATEMENT"], [name], [fyLabel], [], ["Particulars", "Amount (₹)"],
      ["Opening cash & bank", Math.round(cf.opening)], ["OPERATING ACTIVITIES"], ...cf.items.filter(i => i.section === "operating").map(i => [i.name, Math.round(i.amount)]), ["Net cash from operating activities", Math.round(cf.operating)],
      ["INVESTING ACTIVITIES"], ...cf.items.filter(i => i.section === "investing").map(i => [i.name, Math.round(i.amount)]), ["Net cash from investing activities", Math.round(cf.investing)],
      ["FINANCING ACTIVITIES"], ...cf.items.filter(i => i.section === "financing").map(i => [i.name, Math.round(i.amount)]), ["Net cash from financing activities", Math.round(cf.financing)],
      ["Closing cash & bank", Math.round(cf.closing)],
    ] } : null;
    const assumptions: SheetSpec = { name: "Assumptions", widths: [90], moneyFrom: 99, rows: [
      ["ASSUMPTIONS & NOTES"], [name], [fyLabel], [], ["Note"],
      [`Projections: sales grow ${Math.round(growth * 100)}% a year; purchases and expenses keep this year's share of sales; interest and depreciation stay the same; receivables, stock and creditors grow with sales.`],
      [`Tax is estimated at ${Math.round(taxRate * 100)}% of profit before tax — replace with the actual tax computation.`],
      ["Interest is read from ledgers named interest / finance cost / bank charges; depreciation from ledgers named depreciation."],
      ["CC / OD is read from loan ledgers named OD, overdraft or cash credit; other loans are treated as term loans."],
      ["DSCR assumes term loans are repaid evenly over 5 years. Use the bank's actual repayment schedule."],
      [end > today ? `This year's figures are to date (${today}), not a full year.` : "This year's figures are for the full financial year."],
      ["Prepared automatically from the books in FreBook. Have your CA review it before submitting to a bank."],
    ] };
    const sheets = [summary, operating, bsa, ratioSheet, ...(cfSheet ? [cfSheet] : []), assumptions];
    const bytes = await buildStyledWorkbook(sheets, `${name} · Loan pack · ${fyLabel}`);
    await logAudit(sb, { businessId: bizId!, actor: gate.user.id, action: "loan_pack", source: "reports", detail: { fy: fyLabel, growth } });
    const file = `${name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40)}-Loan-Pack-${fyLabel.replace(/\s+/g, "")}.xlsx`;
    return new NextResponse(bytes as unknown as BodyInit, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return serverError("loan-pack", e, "Couldn't make the loan pack. Please try again.");
  }
}
