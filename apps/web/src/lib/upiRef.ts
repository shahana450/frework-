// UPI auto-match: every payment reminder's UPI link carries a short reference for that customer ("FB7K2Q9D") in the
// payment note. Banks print the note in the statement narration, so when the money arrives the reference says who
// paid — the receipt goes to that customer's ledger without guessing.
export function upiRef(bizId: string, party: string): string {
  let h = 2166136261;
  for (const ch of `${bizId}|${party.trim().toLowerCase()}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return "FB" + h.toString(36).toUpperCase().padStart(6, "0").slice(-6);
}

/** Every FreBook reference in a bank narration (banks may run it into other text: "UPI/412233/FB7K2Q9D/…"). */
export const upiRefsIn = (text: string): string[] => [...new Set((text.toUpperCase().match(/FB[0-9A-Z]{6}/g) ?? []))];

/** The ledger a narration's reference points to, from the business's ledger names; null if none matches. */
export function ledgerForUpiRef(bizId: string, narration: string, ledgerNames: string[]): string | null {
  const refs = upiRefsIn(narration);
  if (!refs.length) return null;
  for (const n of ledgerNames) if (refs.includes(upiRef(bizId, n))) return n;
  return null;
}

/** A UPI pay link that carries the reference in its note. */
export function upiPayLink(vpa: string, payee: string, amount: number, ref: string, invoices: string): string {
  const note = `${ref} ${invoices}`.trim().slice(0, 60);
  return `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payee)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
}
