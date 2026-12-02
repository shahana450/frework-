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
  plan: "price", plans: "price", pricing: "price", cost: "price", subscription: "price", pay: "price", payment: "price", trial: "price", fee: "price", fees: "price",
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

/** The best-matching Help Centre answer, or null when nothing fits well enough. */
export function helpAnswer(text: string): { q: string; reply: string } | null {
  const want = new Set(words(text));
  if (!want.size) return null;
  let best: { qa: QA; topic: string; score: number } | null = null;
  for (const topic of HELP) for (const qa of topic.items) {
    const qw = new Set(words(qa.q)), aw = new Set(words(qa.a.join(" ")));
    let score = 0;
    for (const w of want) { if (qw.has(w)) score += 3; else if (aw.has(w)) score += 1; }
    score = score / Math.sqrt(qw.size + 2);
    if (!best || score > best.score) best = { qa, topic: topic.id, score };
  }
  if (!best || best.score < 1.2) return null;
  const { qa } = best;
  const pic = qa.pic;
  const extra = pic?.kind === "steps" ? "\n\n" + pic.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")
    : pic?.kind === "path" ? `\n\nGo to: ${pic.path.join(" → ")}` : "";
  const link = qa.link ? `\n${qa.link.label}: frework.online${qa.link.href}` : "";
  return { q: qa.q, reply: `*${qa.q}*\n${qa.a.join("\n\n")}${extra}${link}\n\nMore help: ${HELP_URL}#${best.topic}` };
}

/** What to send when a how-to question has no good match: point to the Help Centre. */
export const HELP_FALLBACK = `I couldn't find a ready answer for that. The Help Centre has step-by-step guides: ${HELP_URL}\nStill stuck? WhatsApp or call our team on +91 95390 28318.`;
