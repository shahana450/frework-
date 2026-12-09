// Amount in words, Indian system (lakh / crore), for invoices: never "undefined", whatever the number.
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`);
const three = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", n % 100 ? two(n % 100) : ""].filter(Boolean).join(" ");

/** A whole number in Indian words: 1,23,45,678 → "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight" */
export function indianWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (!Number.isFinite(n) || n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore) parts.push(`${indianWords(crore)} Crore`);     // above 99 crore: "One Lakh Crore", "Five Hundred Crore"
  const lakh = Math.floor((n % 10000000) / 100000), thousand = Math.floor((n % 100000) / 1000), rest = n % 1000;
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return parts.join(" ");
}

/** 1,180.50 → "Rupees One Thousand One Hundred Eighty and Fifty Paise Only"; negatives start with "Minus". */
export function amountInWords(amount: number, currency = "Rupees", subunit = "Paise"): string {
  const v = Number(amount);
  if (!Number.isFinite(v)) return `${currency} Zero Only`;
  const cents = Math.round(Math.abs(v) * 100), whole = Math.floor(cents / 100), paise = cents % 100;
  const sign = v < 0 && cents > 0 ? "Minus " : "";
  return `${sign}${currency} ${indianWords(whole)}${paise ? ` and ${two(paise)} ${subunit}` : ""} Only`;
}
