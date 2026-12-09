// The one place a profit & loss is worked out from ledger balances. Every page (Dashboard, CFO, Insights, Reports, MIS,
// Audit) goes through this, so they all agree for the same business and year.
// Income ledgers have a credit nature: income = credit − debit. Expense ledgers have a debit nature: expense = debit − credit.
export type PnlGroup = "sales" | "indirect_income" | "purchase" | "indirect_expense";
export type PnlRow = { group: string; dr: number; cr: number };
export type Pnl = {
  revenue: number;          // sales / direct income
  otherIncome: number;      // indirect income
  totalIncome: number;
  directCosts: number;      // purchases / direct expenses
  grossProfit: number;      // revenue − direct costs
  indirectExpenses: number;
  totalExpenses: number;
  netProfit: number;        // gross profit + other income − indirect expenses
  grossMargin: number | null;   // % of revenue; null when no direct costs are booked (a 100% margin would mislead)
  netMargin: number | null;     // % of total income
  hasDirectCosts: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
export const incomeOf = (dr: number, cr: number) => (cr || 0) - (dr || 0);
export const expenseOf = (dr: number, cr: number) => (dr || 0) - (cr || 0);

export function pnlFromBalances(rows: PnlRow[]): Pnl {
  let revenue = 0, otherIncome = 0, directCosts = 0, indirectExpenses = 0, direct = false;
  for (const r of rows) {
    if (r.group === "sales") revenue += incomeOf(r.dr, r.cr);
    else if (r.group === "indirect_income") otherIncome += incomeOf(r.dr, r.cr);
    else if (r.group === "purchase") { directCosts += expenseOf(r.dr, r.cr); direct = true; }
    else if (r.group === "indirect_expense") indirectExpenses += expenseOf(r.dr, r.cr);
  }
  revenue = r2(revenue); otherIncome = r2(otherIncome); directCosts = r2(directCosts); indirectExpenses = r2(indirectExpenses);
  const grossProfit = r2(revenue - directCosts), totalIncome = r2(revenue + otherIncome), netProfit = r2(grossProfit + otherIncome - indirectExpenses);
  const hasDirectCosts = direct && Math.abs(directCosts) >= 0.005;
  return {
    revenue, otherIncome, totalIncome, directCosts, grossProfit, indirectExpenses, totalExpenses: r2(directCosts + indirectExpenses), netProfit,
    grossMargin: revenue > 0 && hasDirectCosts ? Math.round((grossProfit / revenue) * 1000) / 10 : null,
    netMargin: totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : null,
    hasDirectCosts,
  };
}
