// "How do I add my accountant?" on WhatsApp (or in chat) → the closest Help Centre answer, written for a chat
// message, with the Help Centre link for more. Questions about the books themselves ("how much do customers owe?")
// are left alone — those are answered from the entries.
import { HELP, type QA } from "./helpContent";

const HELP_URL = "frework.online/help";
const STOP = new Set("a an the i my me we our you your to of in on for and or is are was be can do does how what where why when which who it this that with from by at as into about there any some please pls frebook app using use".split(" "));
// Words that mean the same thing in these questions
const SYN: Record<string, string> = { accountant: "team", staff: "team", employee: "team", ca: "team", partner: "team", invite: "team", user: "team", users: "team",
  bill: "bills", bills: "bills", purchase: "bills", purchases: "bills", invoice: "invoice", invoices: "invoice", sale: "invoice", sales: "invoice",
  statement: "bank", statements: "bank", passbook: "bank", gstr: "gst", gstr1: "gst", gstr3b: "gst", "3b": "gst", "2b": "gst", returns: "gst", return: "gst",
  plan: "price", plans: "price", pricing: "price", cost: "price", costs: "price", subscription: "price", trial: "price", fee: "price", fees: "price", charge: "price", charges: "price", rate: "price", rates: "price", tariff: "price",
  bulk: "bulk", many: "bulk", multiple: "bulk", several: "bulk", lot: "bulk", template: "bulk", excel: "bulk", inbox: "inbox", connect: "connect", link: "connect", setup: "connect", install: "connect",
  password: "security", safe: "security", secure: "security", privacy: "security", data: "security", delete: "remove", cancel: "remove", unlink: "remove",
  opening: "opening", balances: "opening", tally: "tally", whatsapp: "whatsapp", wa: "whatsapp", photo: "bills", scan: "bills", upload: "bills" };
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)).map(w => SYN[w] ?? w.replace(/(ies)$/, "y").replace(/s$/, ""));

/** True when the message asks how to use FreBook (not a transaction, not a question for the books). */
export function isAppQuestion(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (!t || /\d[\d,]{3,}/.test(t)) return false;                                       // amounts → a transaction
  if (/\bhow (much|many)\b/.test(t)) return false;   // a books question
  // "What is my cash balance?", "profit this month?" — figures from the books, unless they ask how to do something
  if (/\b(owe|owes|outstanding|balance|profit|loss|turnover|receivables?|payables?|total|spent|earned|this month|last month|this year)\b/.test(t) && !/\bhow (do|can|to|should)\b|\bwhere (is|do|can)\b/.test(t)) return false;
  return /^(how|where|why|can|could|is there|do you|does|what is|what are|what's|help|steps|guide|explain|tell me)\b|\b(how (do|can|to|should)|where (is|do|can)|steps to|not working|unable to|can't|cannot|error|problem with)\b/.test(t);
}

/** A short message that only names a FreBook feature — "Smart inbox", "Fee structure?", "Tally" — is a help question too. */
export function isTopicWord(text: string): boolean {
  const t = text.toLowerCase().trim();
  if (!t || /\d/.test(t) || t.split(/\s+/).length > 4) return false;
  return /\b(smart\s*inbox|inbox|tally|fees?|pric(e|es|ing)|plans?|subscription|trial|charges|bulk|template|whatsapp|help|support|settings|login|password|team|opening balances?|e-?invoice|e-?way|shelf|reconcil\w*|install)\b/.test(t);
}

// Rare words decide the match ("tally", "bulk", "inbox"); common ones ("connect", "how") barely count
const DOCS = HELP.flatMap(t => t.items.map(qa => ({ qa, topic: t.id, qw: new Set(words(qa.q)), aw: new Set(words(qa.a.join(" "))) })));
const DF = new Map<string, number>();
for (const d of DOCS) for (const w of new Set([...d.qw, ...d.aw])) DF.set(w, (DF.get(w) ?? 0) + 1);
const idf = (w: string) => Math.log(1 + DOCS.length / (1 + (DF.get(w) ?? 0)));

/** The best-matching Help Centre answer, or null when nothing fits well enough. */
export function helpAnswer(text: string): { q: string; reply: string; body: string; href: string } | null {
  const want = new Set(words(text));
  if (!want.size) return null;
  let best: { qa: QA; topic: string; score: number } | null = null;
  for (const d of DOCS) {
    let score = 0;
    for (const w of want) { if (d.qw.has(w)) score += 3 * idf(w); else if (d.aw.has(w)) score += idf(w); }
    score = score / Math.sqrt(d.qw.size + 2);
    if (!best || score > best.score) best = { qa: d.qa, topic: d.topic, score };
  }
  if (!best || best.score < 2) return null;
  const { qa } = best;
  const pic = qa.pic;
  const extra = pic?.kind === "steps" ? "\n\n" + pic.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")
    : pic?.kind === "path" ? `\n\nGo to: ${pic.path.join(" → ")}` : "";
  const link = qa.link ? `\n${qa.link.label}: frework.online${qa.link.href}` : "";
  return { q: qa.q, reply: `*${qa.q}*\n${qa.a.join("\n\n")}${extra}${link}\n\nMore help: ${HELP_URL}#${best.topic}`,
    // For the FreBook AI chat: the same answer as a card, opening the page it talks about (or the Help Centre topic)
    body: `${qa.a.join("\n\n")}${extra}`, href: qa.link?.href ?? `/help#${best.topic}` };
}

/** What to send when a how-to question has no good match: point to the Help Centre. */
export const HELP_FALLBACK = `I couldn't find a ready answer for that. The Help Centre has step-by-step guides: ${HELP_URL}\nStill stuck? WhatsApp or call our team on +91 95390 28318.`;
