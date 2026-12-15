// The ledgers worth showing the AI for one message. Big books have hundreds of ledgers; sending all of them with
// every chat entry is most of the cost of the call. The AI only needs the ones that can appear in this entry:
// cash and bank, tax ledgers, the everyday heads, and any ledger or party whose name the message (or its file) mentions.
// Small books (≤ cap ledgers) are sent whole. Pure.
type Acc = { name: string; type: string; sub_type?: string | null };

const CORE = /\b(cash|bank|petty|gst|cgst|sgst|igst|utgst|vat|cess|tds|tcs|round(ing)?\s*off|sales?|purchases?|capital|drawings?|rent|salar(y|ies)|wages|electricity|telephone|internet|fuel|travel|conveyance|repairs?|stationery|printing|bank charges|interest|discount|commission|freight|transport|office expenses?|professional|audit|insurance|suspense|depreciation|opening)\b/i;
const STOP = new Set("the and for with from paid received sold bought to of on in at by a an is was are rs inr rupees amount bill invoice cash bank via through using today yesterday please entry".split(" "));
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
const isMoney = (a: Acc) => a.sub_type === "bank" || a.sub_type === "cash" || a.type === "bank" || a.type === "cash";

export function relevantAccounts<T extends Acc>(accounts: T[], text: string, cap = 45): T[] {
  // Small books go whole; bigger ones send only the ledgers the message points at (plus bank/cash and core ledgers)
  if (accounts.length <= 50) return accounts;
  const want = new Set(words(text));
  const scored = accounts.map((a, i) => {
    const aw = words(a.name);
    let score = 0;
    for (const w of aw) {
      if (want.has(w)) score += 3;
      else if (w.length >= 4 && [...want].some(x => x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) score += 1;   // "travelling" ~ "travel"
    }
    if (isMoney(a)) score += 2;
    if (CORE.test(a.name)) score += 1;
    return { a, i, score };
  });
  const keep = scored.filter(s => s.score > 0).sort((x, y) => y.score - x.score || x.i - y.i).slice(0, cap);
  // Keep the books' own order, so the list reads the same way it always did
  return keep.sort((x, y) => x.i - y.i).map(s => s.a);
}
