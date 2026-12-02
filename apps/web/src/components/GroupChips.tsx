"use client";
// One-tap group choice for a new ledger: the common groups as buttons, everything else under "Other".
import { LEDGER_HEADS } from "@/lib/ledgerHeads";

const QUICK: { key: string; label: string }[] = [
  { key: "debtors", label: "Customer (Debtor)" },
  { key: "creditors", label: "Supplier (Creditor)" },
  { key: "indirect_expense", label: "Expense" },
  { key: "indirect_income", label: "Income" },
  { key: "sales", label: "Sales" },
  { key: "purchase", label: "Purchase" },
  { key: "fixed_asset", label: "Fixed asset" },
  { key: "stock", label: "Stock" },
  { key: "bank", label: "Bank" },
  { key: "cash", label: "Cash" },
  { key: "capital", label: "Capital" },
];

/** Best first guess for a new ledger from its name and which side of cash/bank it sits on. */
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

/** The same choice as one small dropdown — for long lists of new ledgers, where a row of chips each would crowd the screen. */
export function GroupSelect({ value, onChange, label }: { value: string; onChange: (key: string) => void; label?: string }) {
  return (
    <select aria-label={label ?? "Ledger group"} value={value} onChange={e => e.target.value && onChange(e.target.value)}
      style={{ height: 36, minWidth: 0, width: "100%", borderRadius: 10, border: "1px solid #D9CDB2", background: "#FFFFFF", color: "#10241F", padding: "0 10px", fontSize: 13.5, fontFamily: "inherit", fontWeight: 600, cursor: "pointer" }}>
      {!value && <option value="">Choose…</option>}
      <optgroup label="Common">{QUICK.map(q => <option key={q.key} value={q.key}>{q.label}</option>)}</optgroup>
      <optgroup label="All groups">{LEDGER_HEADS.filter(x => !QUICK.some(q => q.key === x.key)).map(x => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
    </select>
  );
}

export default function GroupChips({ value, onChange, compact }: { value: string; onChange: (key: string) => void; compact?: boolean }) {
  const inQuick = QUICK.some(q => q.key === value);
  const h = compact ? 28 : 32;
  return (
    <div role="radiogroup" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {QUICK.map(q => {
        const on = q.key === value;
        return (
          <button key={q.key} type="button" role="radio" aria-checked={on} onClick={() => onChange(q.key)}
            style={{ height: h, padding: "0 12px", borderRadius: 999, border: `1px solid ${on ? "#0F2B25" : "#D9CDB2"}`, background: on ? "#0F2B25" : "#FFFFFF", color: on ? "#FFFFFF" : "#2E3B36", fontWeight: on ? 800 : 600, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>
            {on ? "✓ " : ""}{q.label}
          </button>
        );
      })}
      <select aria-label="Other group" value={inQuick ? "" : value} onChange={e => e.target.value && onChange(e.target.value)}
        style={{ height: h, borderRadius: 999, border: `1px solid ${!inQuick && value ? "#0F2B25" : "#D9CDB2"}`, background: !inQuick && value ? "#0F2B25" : "#FFFFFF", color: !inQuick && value ? "#FFFFFF" : "#2E3B36", padding: "0 10px", fontSize: 12.5, fontFamily: "inherit", fontWeight: 600 }}>
        <option value="">Other…</option>
        {LEDGER_HEADS.filter(x => !QUICK.some(q => q.key === x.key)).map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
      </select>
    </div>
  );
}
