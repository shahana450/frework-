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
export { guessGroup, isFirmName } from "@/lib/groupGuess";
import { guessGroup } from "@/lib/groupGuess";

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
