// Money formatting by the business's currency and locale (not hard-coded ₹).
export type MoneyFormat = { currency: string; locale: string };
export const DEFAULT_MONEY: MoneyFormat = { currency: "INR", locale: "en-IN" };

export type NegativeStyle = "brackets" | "minus";
/** Money in the business's currency. Negatives in brackets by default — (₹8,46,902) — the accounting convention used across FreBook. */
export function formatMoney(n: number, f: MoneyFormat = DEFAULT_MONEY, opts: { decimals?: boolean; negativeStyle?: NegativeStyle } = {}): string {
  const v = Number(n) || 0;
  const decimals = opts.decimals ?? Math.abs(v) % 1 !== 0;
  let abs: string;
  try { abs = new Intl.NumberFormat(f.locale, { style: "currency", currency: f.currency, minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 }).format(Math.abs(v)); }
  catch { abs = `${f.currency} ${Math.abs(v).toFixed(decimals ? 2 : 0)}`; }
  if (v >= 0 || Math.abs(v) < (decimals ? 0.005 : 0.5)) return abs;
  return (opts.negativeStyle ?? "brackets") === "brackets" ? `(${abs})` : `\u2212${abs}`;
}

// The open business's currency in the browser. The finance layout sets it when the business loads,
// so every page can show $ / AED / € for a non-Indian business instead of a hard-coded ₹.
let active: MoneyFormat = DEFAULT_MONEY;
let activeCountryCode = "IN";
export function setActiveCurrency(currency?: string | null, country?: string | null) {
  const code = String(currency || "INR").toUpperCase();
  activeCountryCode = String(country || (code === "INR" ? "IN" : "")).toUpperCase();
  active = { currency: code, locale: code === "INR" || country === "IN" ? "en-IN" : "en-US" };
}
export const activeMoney = (): MoneyFormat => active;
/** Country of the open business ("IN" for India) — Indian tax screens show only for India. */
export const activeCountry = (): string => activeCountryCode;
/** The currency sign for the open business, e.g. "₹", "$", "AED". */
export function cur(): string {
  try { return new Intl.NumberFormat(active.locale, { style: "currency", currency: active.currency }).formatToParts(0).find(p => p.type === "currency")?.value ?? "₹"; }
  catch { return active.currency; }
}

/** One formatter for money on every page: the open business's currency, negatives in brackets. */
export function formatINR(n: number, opts: { decimals?: boolean; negativeStyle?: NegativeStyle } = {}): string {
  return formatMoney(n, active, opts);
}
