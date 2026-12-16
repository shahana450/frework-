// Loan-ready pack: from the books, the figures a bank asks for — operating statement (CMA Form II style), balance
// sheet analysis (Form III style), key ratios, two years of projections and a MUDRA-style summary. Two years
// side by side (last year, this year). A starting point for the banker: a CA should review it before it is filed.
import { statementAmount, type TBRow } from "./books";

const r0 = (n: number) => Math.round(n);
type Row = TBRow & { sub_type?: string | null };

export type YearFigures = {
  sales: number; otherIncome: number; purchases: number; expenses: number; interest: number; depreciation: number;
  grossProfit: number; pbt: number; tax: number; pat: number;
  cashBank: number; receivables: number; stock: number; otherCurrent: number; fixedAssets: number;
  creditors: number; duties: number; otherCurrentLiab: number; bankBorrowing: number; termLoans: number; netWorth: number;
  totalAssets: number;
};

const amt = (rows: Row[], f: (r: Row) => boolean) => rows.filter(f).reduce((s, r) => s + statementAmount(r), 0);
const OD = /\b(od|overdraft|cash credit|cc limit|cc a\/?c)\b/i;

/** One year's figures from its trial balance. Tax is estimated at `taxRate` of profit (shown as an assumption). */
export function yearFigures(tb: Row[], taxRate: number): YearFigures {
  const sales = amt(tb, r => r.group === "sales");
  const otherIncome = amt(tb, r => r.group === "indirect_income");
  const purchases = amt(tb, r => r.group === "purchase");
  const allExp = amt(tb, r => r.group === "indirect_expense");
  const interest = amt(tb, r => r.group === "indirect_expense" && /interest|finance cost|bank charges/i.test(r.name));
  const depreciation = amt(tb, r => r.group === "indirect_expense" && /depreciation|amorti[sz]ation/i.test(r.name));
  const expenses = allExp - interest - depreciation;
  const grossProfit = sales - purchases;
  const pbt = grossProfit + otherIncome - allExp;
  const tax = pbt > 0 ? pbt * taxRate : 0;
  const ca = tb.filter(r => r.group === "current_asset");
  const cashBank = amt(ca, r => r.sub_type === "cash" || r.sub_type === "bank" || /\b(cash|bank)\b/i.test(r.name) && !/charges|interest/i.test(r.name));
  const receivables = amt(ca, r => r.sub_type === "trade_receivables" || /debtor|receivable/i.test(r.name));
  const stock = amt(ca, r => /stock|inventory|closing stock/i.test(r.name));
  const totalCA = amt(ca, () => true);
  const loans = tb.filter(r => r.group === "loan");
  const bankBorrowing = amt(loans, r => OD.test(r.name)) + amt(tb, r => r.group === "current_liability" && OD.test(r.name));
  const termLoans = amt(loans, r => !OD.test(r.name));
  const creditors = amt(tb, r => r.group === "current_liability" && !OD.test(r.name) && (r.sub_type === "trade_payables" || /creditor|payable|supplier/i.test(r.name)));
  const duties = amt(tb, r => r.group === "duties");
  const otherCurrentLiab = amt(tb, r => r.group === "current_liability" && !OD.test(r.name)) - creditors;
  const netWorth = amt(tb, r => r.group === "capital") + pbt;   // capital + this year's profit (before tax provision)
  const fixedAssets = amt(tb, r => r.group === "fixed_asset");
  return {
    sales: r0(sales), otherIncome: r0(otherIncome), purchases: r0(purchases), expenses: r0(expenses), interest: r0(interest), depreciation: r0(depreciation),
    grossProfit: r0(grossProfit), pbt: r0(pbt), tax: r0(tax), pat: r0(pbt - tax),
    cashBank: r0(cashBank), receivables: r0(receivables), stock: r0(stock), otherCurrent: r0(totalCA - cashBank - receivables - stock), fixedAssets: r0(fixedAssets),
    creditors: r0(creditors), duties: r0(duties), otherCurrentLiab: r0(otherCurrentLiab), bankBorrowing: r0(bankBorrowing), termLoans: r0(termLoans), netWorth: r0(netWorth),
    totalAssets: r0(totalCA + fixedAssets),
  };
}

/** Next year from this one: sales grow by `growth`, costs keep their share of sales, interest and depreciation stay. */
export function project(y: YearFigures, growth: number, taxRate: number): YearFigures {
  const k = 1 + growth, s = y.sales || 1;
  const sales = y.sales * k, purchases = sales * (y.purchases / s), expenses = sales * (y.expenses / s), otherIncome = y.otherIncome;
  const pbt = sales - purchases + otherIncome - expenses - y.interest - y.depreciation, tax = pbt > 0 ? pbt * taxRate : 0, pat = pbt - tax;
  const wc = (n: number) => n * k;
  return {
    ...y, sales: r0(sales), purchases: r0(purchases), expenses: r0(expenses), otherIncome: r0(otherIncome),
    grossProfit: r0(sales - purchases), pbt: r0(pbt), tax: r0(tax), pat: r0(pat),
    receivables: r0(wc(y.receivables)), stock: r0(wc(y.stock)), creditors: r0(wc(y.creditors)),
    fixedAssets: r0(Math.max(0, y.fixedAssets - y.depreciation)), netWorth: r0(y.netWorth + pat),
    cashBank: r0(y.cashBank + pat + y.depreciation - (wc(y.receivables) - y.receivables) - (wc(y.stock) - y.stock) + (wc(y.creditors) - y.creditors)),
  };
}

export type Ratios = { currentRatio: number | null; quickRatio: number | null; debtEquity: number | null; tolTnw: number | null; netMargin: number | null; interestCover: number | null; dscr: number | null };
const div = (a: number, b: number) => (b ? Math.round((a / b) * 100) / 100 : null);

/** DSCR assumes term loans are repaid over `repayYears` (the bank's real schedule may differ). */
export function ratios(y: YearFigures, repayYears = 5): Ratios {
  const ca = y.cashBank + y.receivables + y.stock + y.otherCurrent;
  const cl = y.creditors + y.duties + y.otherCurrentLiab + y.bankBorrowing;
  const tol = cl + y.termLoans;
  return {
    currentRatio: div(ca, cl), quickRatio: div(ca - y.stock, cl), debtEquity: div(y.termLoans, y.netWorth), tolTnw: div(tol, y.netWorth),
    netMargin: y.sales ? Math.round((y.pat / y.sales) * 1000) / 10 : null, interestCover: div(y.pbt + y.interest, y.interest),
    dscr: div(y.pat + y.depreciation + y.interest, y.interest + (y.termLoans / repayYears)),
  };
}
