// FreBook Guide: the setup checklist, plain-language help topics, a glossary and plain explanations of audit
// findings — written for a shop owner, not an accountant. No database or UI code here, so it is easy to test.

export type GuideStatus = {
  business: { name: string; state: string | null; gstin: string | null; gstStatus: string | null; country: string };
  banks: number;
  openingDone: boolean;
  entries: number;
  drafts: number;
  statements: { count: number; last: string | null };
  whatsapp: { linked: boolean; pending: boolean };
  tally: { company: string | null };
  team: number;
  suspense: { count: number; amount: number; accountId: string | null };
  /** Customers / suppliers (named on sales and purchases) whose ledger is in another group, e.g. Fixed Assets */
  misgrouped?: Misgrouped[];
};

export type Misgrouped = { accountId: string; name: string; group: string; should: "debtors" | "creditors" };
const PARTY_OK = new Set(["trade_receivables", "trade_payables", "bank", "cash"]);
const GROUP_WORD: Record<string, string> = { fixed_asset: "Fixed Assets", current_asset: "Current Assets", stock: "Stock", sales: "Sales", purchase: "Purchase", indirect_income: "Income", indirect_expense: "Expenses", direct_expense: "Direct Expenses", capital: "Capital", loan: "Loans", duties: "Duties & Taxes", advances: "Loans & Advances", current_liability: "Current Liabilities" };

/** Parties on posted sales / purchases whose ledger isn't under Sundry Debtors / Creditors (or bank / cash). */
export function misgroupedParties(parties: { name: string; type: string }[], accounts: { id: string; name: string; type: string; sub_type: string | null }[]): Misgrouped[] {
  const byName = new Map(accounts.map(a => [a.name.trim().toLowerCase(), a]));
  const out = new Map<string, Misgrouped>();
  for (const p of parties) {
    const a = byName.get(p.name.trim().toLowerCase());
    if (!a || PARTY_OK.has(a.sub_type ?? "") || PARTY_OK.has(a.type) || out.has(a.id)) continue;
    out.set(a.id, { accountId: a.id, name: a.name, group: GROUP_WORD[a.sub_type ?? ""] ?? GROUP_WORD[a.type] ?? (a.sub_type || a.type), should: /purchase|debit_note/.test(p.type) ? "creditors" : "debtors" });
  }
  return [...out.values()];
}

export type SetupStep = { id: string; title: string; why: string; done: boolean; optional?: boolean; href: string; cta: string };

/** The setup checklist, in the order a new business should do it. */
export function setupSteps(s: GuideStatus): SetupStep[] {
  const india = (s.business.country || "IN") === "IN";
  const detailsDone = !!s.business.state && (!india || !!s.business.gstin || /not|unreg|none|no/i.test(s.business.gstStatus ?? ""));
  return [
    { id: "details", title: "Fill in your business details", why: india ? "Your state and GST number decide which tax goes on every bill (CGST + SGST, or IGST). No GST number? Just choose “Not registered”." : "Your country and tax number decide which tax goes on every bill.", done: detailsDone, href: "/finance/settings", cta: "Open business details" },
    { id: "bank", title: "Add your bank account", why: "So FreBook knows where your money comes in and goes out. Add each bank account you use for the business.", done: s.banks > 0, href: "/finance/banking", cta: "Add a bank" },
    { id: "opening", title: "Enter your opening balances", why: "What you had on the first day — cash, bank balance, what customers owed you and what you owed suppliers. Then your totals start from the right number.", done: s.openingDone, href: "/finance/opening-balances", cta: "Enter opening balances" },
    { id: "first", title: "Record your first entry", why: "Just type what happened, like “Paid rent 15000 from bank”, or send a photo of a bill. FreBook writes the accounting for you.", done: s.entries > 0, href: "/finance/chat-book", cta: "Open FreBook chat" },
    { id: "statement", title: "Upload a bank statement", why: "Download it as Excel from your net banking and upload it. FreBook turns every line into an entry and suggests what each one was.", done: s.statements.count > 0, href: "/finance/banking/import", cta: "Upload a statement" },
    { id: "whatsapp", title: "Link WhatsApp", why: "Then you can send bills, voice notes and questions like “profit this month” from your phone.", done: s.whatsapp.linked, optional: true, href: "/finance/whatsapp", cta: s.whatsapp.pending ? "Finish linking" : "Link WhatsApp" },
    { id: "tally", title: "Connect Tally", why: "Only if you or your accountant use Tally. FreBook can send entries to Tally and bring Tally data in.", done: !!s.tally.company, optional: true, href: "/finance/tally", cta: "Connect Tally" },
    { id: "team", title: "Invite your accountant", why: "Give your CA or staff their own login, so you never share your password. You choose what they can do.", done: s.team > 0, optional: true, href: "/finance/team", cta: "Invite someone" },
  ];
}

export function setupProgress(steps: SetupStep[]): { done: number; total: number; pct: number; next: SetupStep | null } {
  const must = steps.filter(x => !x.optional);
  const done = steps.filter(x => x.done).length;
  const next = must.find(x => !x.done) ?? steps.find(x => !x.done) ?? null;
  return { done, total: steps.length, pct: Math.round((done / steps.length) * 100), next };
}

/** Things that need attention now, in plain words. A "fix" can be done from the Guide in one tap. */
export type Attention = { text: string; href: string; cta: string; level: "warn" | "info"; fix?: { accountId: string; head: "debtors" | "creditors"; label: string } };
export function attention(s: GuideStatus): Attention[] {
  const out: Attention[] = [];
  for (const m of (s.misgrouped ?? []).slice(0, 5)) {
    const who = m.should === "debtors" ? "a customer" : "a supplier", to = m.should === "debtors" ? "Sundry Debtors" : "Sundry Creditors";
    out.push({ level: "warn", text: `“${m.name}” is ${who}, but its ledger is filed under ${m.group}. Your balance sheet shows what they ${m.should === "debtors" ? "owe you" : "are owed"} in the wrong place, and Tally refuses entries for them. Move it to ${to} (and change its group in Tally too: Alter → Ledger).`,
      href: `/finance/chart-of-accounts`, cta: "Open chart of accounts", fix: { accountId: m.accountId, head: m.should, label: `Move to ${to}` } });
  }
  if (s.suspense.count > 0) out.push({ level: "warn", text: `${s.suspense.count} bank ${s.suspense.count === 1 ? "entry is" : "entries are"} parked in “Suspense” — FreBook didn't know what ${s.suspense.count === 1 ? "it was" : "they were"}. Tell it, and your profit and tax will be right.`, href: s.suspense.accountId ? `/finance/ledger?account=${s.suspense.accountId}` : "/finance/ledger", cta: "Sort them out" });
  if (s.drafts > 0) out.push({ level: "warn", text: `${s.drafts} draft ${s.drafts === 1 ? "entry is" : "entries are"} waiting for your OK. Drafts don't count in your reports until you post them.`, href: "/finance/review", cta: "Review drafts" });
  if (s.statements.last) {
    const days = Math.floor((Date.now() - new Date(s.statements.last).getTime()) / 86400000);
    if (days > 35) out.push({ level: "info", text: `Your last bank statement was uploaded ${days} days ago. Upload the latest one so your bank balance matches.`, href: "/finance/banking/import", cta: "Upload statement" });
  }
  if (s.whatsapp.pending && !s.whatsapp.linked) out.push({ level: "info", text: "Your WhatsApp link isn't finished — send the code shown on the WhatsApp page to the FreBook number.", href: "/finance/whatsapp", cta: "Finish linking" });
  return out;
}

export type GuideTopic = { id: string; title: string; icon: string; intro: string; steps: string[]; tips?: string[]; href: string; cta: string; keywords: RegExp };

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "start", title: "Getting started", icon: "🚀",
    intro: "FreBook keeps your accounts for you. You tell it what happened in plain words; it does the accounting, GST and reports.",
    steps: ["Fill in your business details (name, state, GST number if you have one).", "Add your bank account.", "Enter what you had on day one — cash, bank balance, dues (opening balances).", "From then on, just tell FreBook what happens: sales, purchases, expenses, payments.", "Check “Reports” any time for profit, what customers owe you and what you owe."],
    href: "/finance/chat-book", cta: "Start with FreBook chat", keywords: /\b(start|begin|new|first|setup|set up|how (do|to) (i )?use|getting started)\b/i,
  },
  {
    id: "whatsapp", title: "WhatsApp", icon: "💬",
    intro: "Use FreBook from WhatsApp like chatting with an accountant: send a bill photo, a voice note, or ask “how much do customers owe?”.",
    steps: ["Open FreBook → WhatsApp.", "Type your mobile number and tap “Send code”.", "You'll get a 6-digit code. Send “LINK” and the code (for example LINK 482913) to the FreBook WhatsApp number.", "Done — now send bills, voice notes or questions any time. FreBook asks before it posts anything.", "Turn on the daily summary and payment reminders on the same page if you want them."],
    tips: ["Reply YES to post a draft, NO to cancel.", "Type HELP on WhatsApp to see everything it can do."],
    href: "/finance/whatsapp", cta: "Open WhatsApp settings", keywords: /\b(whats ?app|wa|link (my )?(number|phone)|voice note|link code)\b/i,
  },
  {
    id: "tally", title: "Tally", icon: "🔗",
    intro: "If you or your accountant use Tally, FreBook can send your entries into Tally and read Tally data — no typing twice.",
    steps: ["Open TallyPrime on the same computer and open your company.", "In Tally press F1 (Help) → Settings → Connectivity. Set “TallyPrime acts as” to Both and note the port (usually 9000).", "In FreBook open Tally, enter that port and tap Connect.", "Choose the Tally company that belongs to this business.", "Tap “Push to Tally” to send entries, or switch on Auto-push to send new ones by themselves."],
    tips: ["Tally must stay open while FreBook talks to it.", "“Can't reach Tally” usually means Tally is closed, the port is different, or a firewall is blocking it."],
    href: "/finance/tally", cta: "Open Tally", keywords: /\b(tally|tallyprime|push|port 9000|xml)\b/i,
  },
  {
    id: "bank", title: "Bank & reconciliation", icon: "🏦",
    intro: "Reconciliation just means checking that your books and your bank agree. FreBook does the matching — you only look at what doesn't match.",
    steps: ["Download your bank statement as Excel (or PDF) from net banking.", "FreBook → Banking → Import. Upload it and choose the bank.", "FreBook suggests what each line was (sale, rent, salary…). Change anything that's wrong and post.", "Banking → Reconcile shows lines that are in the bank but not in your books (or the other way round).", "Lines marked “Suspense” mean FreBook wasn't sure — tell it what they were."],
    tips: ["Excel and CSV statements are free and exact. PDFs use AI credits.", "Customer payments are matched to their invoices automatically when the name and amount fit."],
    href: "/finance/banking/reconcile", cta: "Open reconciliation", keywords: /\b(bank|reconcil\w*|recon|statement|brs|match(ing)?|suspense|unmatched)\b/i,
  },
  {
    id: "gst", title: "GST", icon: "🧾",
    intro: "GST is the tax on what you sell and buy. FreBook works it out from your bills and invoices and prepares your returns.",
    steps: ["Make sales invoices in FreBook (or record them by chat) — GST is added for you.", "Record purchase bills — the GST you paid on them is your “input credit” (ITC), which reduces the tax you pay.", "Each month open GST: GSTR-1 lists your sales; GSTR-3B is the summary and tax payment.", "Match GSTR-2B (what your suppliers reported) to your bills so you don't miss any credit."],
    tips: ["Same state customer: CGST + SGST. Other state: IGST. FreBook decides this from the GST number."],
    href: "/finance/gst", cta: "Open GST", keywords: /\b(gst\w*|gstr|itc|input (tax )?credit|2b|3b|e-?invoice|e-?way)\b/i,
  },
  {
    id: "audit", title: "Health check (audit)", icon: "🩺",
    intro: "The health check reads all your entries and points out mistakes before your accountant or the tax office does.",
    steps: ["Open the health check (Audit 360), or tap “Check my books” here.", "Green is fine, amber needs a look, red needs fixing.", "Each problem tells you which entries are involved and how to fix them.", "Fix, then run it again — the score goes up."],
    href: "/finance/audit360", cta: "Open Audit 360", keywords: /\b(audit\w*|health|check (my )?books|mistake|error|wrong|score|360)\b/i,
  },
  {
    id: "invoice", title: "Invoices & payments", icon: "📄",
    intro: "Make a GST invoice in a minute, send it on WhatsApp, and FreBook tracks who has paid.",
    steps: ["Sales → New invoice. Pick the customer (or type a new name), add items and amounts.", "Save — FreBook adds GST, numbers the invoice and makes a PDF.", "Share it on WhatsApp or email straight from the invoice.", "When the money arrives, record it (or upload the bank statement) — the invoice shows as paid."],
    href: "/finance/invoices", cta: "Open invoices", keywords: /\b(invoice|bill to|receipt|customer owe|receivable|due|payment reminder|quotation)\b/i,
  },
];

export const GLOSSARY: { term: string; plain: string }[] = [
  { term: "Ledger", plain: "A page for one thing — one customer, one bank, rent, sales. It lists every rupee in and out for that thing." },
  { term: "Entry (voucher / journal)", plain: "One record of something that happened, like a sale or a payment." },
  { term: "Debit / Credit", plain: "The two sides of every entry. Money coming into the bank is a debit to the bank; you don't need to remember this — FreBook does it." },
  { term: "Opening balance", plain: "What you had or owed on the first day you start using FreBook." },
  { term: "Reconciliation", plain: "Checking that two records agree — your books and your bank statement, or your bills and the GST portal." },
  { term: "Suspense", plain: "A waiting room for entries FreBook couldn't place. Tell it what they were and they move to the right place." },
  { term: "GSTIN", plain: "Your 15-character GST number. The first two digits are your state code." },
  { term: "ITC (input tax credit)", plain: "GST you paid on purchases. You subtract it from the GST you collected, so you only pay the difference." },
  { term: "GSTR-1", plain: "The monthly list of your sales sent to the GST portal." },
  { term: "GSTR-3B", plain: "The monthly GST summary — tax collected, tax credit, and what you pay." },
  { term: "GSTR-2B", plain: "What your suppliers reported about their sales to you. Used to check your input credit." },
  { term: "TDS", plain: "Tax deducted at source — a small part of a payment held back and paid to the government, like on rent or professional fees." },
  { term: "Profit & Loss (P&L)", plain: "Income minus expenses for a period — did you make money?" },
  { term: "Balance Sheet", plain: "A snapshot of what the business owns and owes on a date." },
  { term: "Trial balance", plain: "A list of every ledger's balance. If debits equal credits, the books add up." },
  { term: "Draft", plain: "An entry waiting for your OK. It isn't in your reports until you post it." },
];

/** The topic that best fits a question, or null. */
export function topicFor(question: string): GuideTopic | null {
  const q = question.toLowerCase();
  let best: GuideTopic | null = null, hits = 0;
  for (const t of GUIDE_TOPICS) {
    const n = (q.match(new RegExp(t.keywords.source, "gi")) ?? []).length;
    if (n > hits) { best = t; hits = n; }
  }
  return best;
}

/** A glossary word asked about directly ("what is ITC", "meaning of suspense"). */
export function glossaryFor(question: string): { term: string; plain: string } | null {
  const q = question.toLowerCase();
  if (!/\b(what('?s| is| are| does)|meaning|means|explain|define)\b/.test(q)) return null;
  return GLOSSARY.find(g => g.term.toLowerCase().split(/[\s/()]+/).filter(w => w.length > 2).some(w => new RegExp(`\\b${w.replace(/[^a-z0-9-]/g, "")}\\b`).test(q))) ?? null;
}

const SECTION_PLAIN: Record<string, string> = {
  books: "Your books themselves",
  ca: "Things an accountant checks",
  cash_law: "Cash rules in tax law",
  gstr1: "Your sales vs what you told GST (GSTR-1)",
  gstr3b: "Your GST summary (GSTR-3B)",
  gstr2b: "Your purchase bills vs what suppliers reported (GSTR-2B)",
  tds_received: "Tax deducted on money you received",
  tds_deducted: "Tax you deducted on payments",
};

/** Where to go to fix a finding, by its section and wording. */
export function fixHrefFor(check: { section: string; title: string; summary: string }): string {
  const t = `${check.title} ${check.summary}`.toLowerCase();
  if (/suspense|unclassified|unknown/.test(t)) return "/finance/ledger";
  if (/draft/.test(t)) return "/finance/review";
  if (/opening/.test(t)) return "/finance/opening-balances";
  if (/bank|reconcil/.test(t)) return "/finance/banking/reconcile";
  if (/tds/.test(t) || check.section.startsWith("tds")) return "/finance/tds";
  if (check.section.startsWith("gstr") || /gst|itc/.test(t)) return "/finance/gst";
  return "/finance/audit360";
}

export type PlainFinding = { id: string; level: "fail" | "warn"; title: string; plain: string; area: string; count: number; href: string };

/** Audit findings that need attention, worst first, each with a plain one-line explanation (no AI needed). */
export function plainFindings(checks: { id: string; section: string; title: string; status: string; summary: string; items?: unknown[] }[], limit = 6): PlainFinding[] {
  return checks
    .filter(c => c.status === "fail" || c.status === "warn")
    .sort((a, b) => (a.status === b.status ? (b.items?.length ?? 0) - (a.items?.length ?? 0) : a.status === "fail" ? -1 : 1))
    .slice(0, limit)
    .map(c => ({ id: c.id, level: c.status as "fail" | "warn", title: c.title, plain: c.summary, area: SECTION_PLAIN[c.section] ?? "Your books", count: c.items?.length ?? 0, href: fixHrefFor(c) }));
}

/** Instructions for the AI when it answers a Guide question: plain words for a non-accountant. */
export function guideSystemPrompt(page: string, s: GuideStatus | null): string {
  const facts = s ? [
    `Business: ${s.business.name}, country ${s.business.country}, state ${s.business.state ?? "not set"}, GSTIN ${s.business.gstin ?? "none"}.`,
    `Setup: bank accounts ${s.banks}; opening balances ${s.openingDone ? "done" : "not done"}; entries ${s.entries}; drafts waiting ${s.drafts}; bank statements uploaded ${s.statements.count}${s.statements.last ? ` (last ${s.statements.last.slice(0, 10)})` : ""}; WhatsApp ${s.whatsapp.linked ? "linked" : "not linked"}; Tally ${s.tally.company ? `linked to “${s.tally.company}”` : "not connected"}; team members ${s.team}; entries in Suspense ${s.suspense.count}.`,
  ].join("\n") : "";
  return `You are FreBook Guide, the helper inside FreBook (bookkeeping and GST app for small businesses in India and abroad).
The person may be a shop owner with no accounting knowledge. Answer in very simple words, like explaining to a friend.
- Short: 2–6 lines, or numbered steps (max 6). No jargon; if you must use a term (ledger, ITC, GSTR-3B…), explain it in brackets in a few words.
- Tell them exactly where to tap in FreBook (menu → page → button). Pages: FreBook chat (/finance/chat-book), Banking (/finance/banking), Bank import (/finance/banking/import), Reconcile (/finance/banking/reconcile), Opening balances (/finance/opening-balances), WhatsApp (/finance/whatsapp), Tally (/finance/tally), GST (/finance/gst), Audit 360 (/finance/audit360), Invoices (/finance/invoices), Reports (/finance/reports), Team (/finance/team), Settings (/finance/settings), Help Centre (/finance/help).
- Use the facts below about THIS business to make the answer specific (e.g. “your WhatsApp isn't linked yet”).
- Never invent numbers, laws or features. If you're not sure, say so and point to the Help Centre or FreWork support on WhatsApp.
- You cannot change anything yourself; tell them which button to press.
The person is on page: ${page || "unknown"}.
${facts}`;
}
