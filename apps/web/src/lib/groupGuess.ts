// Picks the likely ledger group for a new ledger name (pure, shared by the review screens and tests).

/** Ends like a company or firm: Pvt Ltd, Private Limited, LLP, & Co, Associates, Traders, Enterprises, Industries, Agencies… */
export function isFirmName(name: string): boolean {
  return /\b(pvt\.?|private|ltd\.?|limited|llp|l\.l\.p|& ?co\.?|and co|company|corporation|corp\.?|inc\.?|associates|traders?|trading co|enterprises?|industries|agencies|agency|brothers|bros\.?|sons|builders and developers|developers)\b/i.test(name);
}

export function guessGroup(name: string, side?: "in" | "out" | "party" | null): string {
  const n = name.toLowerCase();
  if (/accumulated depreciation|acc\.? ?dep|provision for depreciation|depreciation (reserve|fund)/.test(n)) return "fixed_asset";
  if (/credit\s*card/.test(n)) return "current_liability";
  if (/\b(bank|hdfc|icici|sbi|axis|kotak|federal|canara|pnb|yes bank|idfc|indusind)\b/.test(n)) return "bank";
  // Cash in hand — but not cash sales / purchases / discounts
  if (/\b(cash|petty cash|cash[- ]in[- ]hand)\b/.test(n) && !/\b(sales?|purchases?|discount|credit|deposit)\b/.test(n)) return "cash";
  if (/\b(gst|cgst|sgst|igst|tds|tcs|cess)\b/.test(n)) return "duties";
  // Round off on a bill is a small indirect expense (or income) — never the supplier, even on the credit side
  if (/\bround(ing)?[\s-]*off\b|\brounding\b/.test(n)) return "indirect_expense";
  // A firm's name is a customer or supplier, whatever words it holds ("Calicut Land Mark Builders Pvt Ltd" is not land or
  // a building; "Kerala Sales Agencies" is not sales income)
  if (isFirmName(n)) return side === "in" ? "debtors" : "creditors";
  // Things owned and used for years — before the expense words, so "Furniture & Fixtures" isn't an expense
  if (/\b(plant|machiner(y|ies)|furniture|fixtures?|fittings|computers?|laptops?|printers?|vehicles?|motor car|car|scooter|building|land|equipments?|air ?conditioners?|\bac\b|generator|inverter|mobile phones?|tools?|moulds?|electrical installations?|office equipment)\b/.test(n) && !/\b(repairs?|maintenance|hire|rent|charges?|expenses?|accessor(y|ies))\b/.test(n)) return "fixed_asset";
  if (/\b(stock|inventory|stock[- ]in[- ]hand|closing stock|opening stock|raw materials?|finished goods|work in progress|wip)\b/.test(n)) return "stock";
  if (/\b(sales?|revenue)\b|\bb2[bc] ?sales?\b/.test(n)) return "sales";
  if (/\b(purchases?)\b/.test(n)) return "purchase";
  if (/\b(capital|drawings?)\b/.test(n)) return "capital";
  if (/\b(loan|od|overdraft)\b/.test(n)) return "loan";
  // Income words first: "Boat Rent Income", "Rent received" are income, not rent expense
  if (/\b(income|received|receipts?|interest earned|rebate)\b/.test(n) && !/\b(tax|tds|gst)\b/.test(n)) return "indirect_income";
  if (/\b(rent|salary|salaries|wages|electricity|power|telephone|internet|fuel|petrol|diesel|repairs?|stationery|printing|travel|conveyance|freight|transport|loading|unloading|food|tea|office|maintenance|insurance|fees?|charges?|expenses?|advertis\w*|commission paid|bonus)\b/.test(n)) return "indirect_expense";
  if (/\b(interest received|commission received|discount received|income|rebate)\b/.test(n)) return "indirect_income";
  const business = /\b(traders?|trading|enterprises?|agenc(y|ies)|stores?|ltd|limited|pvt|private|llp|& ?co|company|industries|suppliers?|distributors?|marketing|associates|solutions|services|corp|corporation|inc|co)\b\.?/.test(n);
  if (side === "party") return "creditors";             // the party credited on a supplier bill
  if (side === "in") return "debtors";                 // someone paid us
  if (side === "out") return business ? "creditors" : "indirect_expense";
  return business ? "creditors" : "indirect_expense";
}
