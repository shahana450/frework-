// Pure helpers for FreBook on WhatsApp: reading commands and writing replies. No database or network.
import type { ParsedTransaction } from "../intentEngine";

export type Command =
  | { type: "link"; code: string } | { type: "yes" } | { type: "post_anyway" } | { type: "no" } | { type: "help" }
  | { type: "switch" } | { type: "pick"; n: number } | { type: "login" } | { type: "text"; text: string };

export function parseCommand(raw: string): Command {
  const t = raw.trim(), up = t.toUpperCase().replace(/[.!]+$/, "");
  const link = up.match(/^LINK\s*(\d{6})$/);
  if (link) return { type: "link", code: link[1] };
  if (["YES", "Y", "OK", "POST", "HAN", "HA", "HAAN", "CONFIRM", "👍"].includes(up)) return { type: "yes" };
  if (up === "POST ANYWAY") return { type: "post_anyway" };
  if (["NO", "N", "CANCEL", "NAHI", "NAI", "VENDA"].includes(up)) return { type: "no" };
  if (["HELP", "HI", "HELLO", "MENU", "START", "?"].includes(up)) return { type: "help" };
  if (["SWITCH", "BUSINESS", "CHANGE BUSINESS"].includes(up)) return { type: "switch" };
  if (["LOGIN", "LOG IN", "SIGN IN", "SIGN UP", "SIGNUP", "JOIN", "START", "REGISTER", "DASHBOARD", "OPEN APP", "OPEN DASHBOARD", "APP"].includes(up)) return { type: "login" };
  if (/^([1-9]|[1-9]\d)$/.test(up)) return { type: "pick", n: Number(up) };
  return { type: "text", text: t };
}

/** International digits only; Indian 10-digit numbers get 91. */
export function normPhone(p: string): string {
  const d = (p ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d;
}

export const money = (n: number, cur = "INR") => (cur === "INR" ? "₹" : cur + " ") + Number(n).toLocaleString(cur === "INR" ? "en-IN" : "en-US", Number.isInteger(Number(n)) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });   // ₹3,676.50, not ₹3,676.5

export function helpText(bizName: string): string {
  return [
    `📒 *FreBook* · ${bizName}`,
    "",
    "*Record* — just type it:",
    "• Paid rent 25000 from bank",
    "• Sold goods to Asha 11800 incl GST, on credit",
    "• 200 ka petrol cash mein",
    "• Send a photo/PDF of a bill",
    "",
    "*Ask* —",
    "• Profit this month",
    "• Who owes me?",
    "• Cash and bank balance",
    "• GST collected last month",
    "• GST filing status",
    "",
    "Reply *YES* to post a draft, *NO* to drop it. *SWITCH* to change business.",
    "*LOGIN* — a one-tap link to open your FreBook dashboard.",
    "*LIST* — overdue customers, with ready-to-send reminders.",
    "*GSTR1 JSON August 2026* — the GSTR-1 file for the portal, as a download link.",
  ].join("\n");
}

/** 23 Jul 2025 — an ISO date turns into a tappable link on phones, this doesn't. */
export function waDate(iso: string): string {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return isNaN(+d) ? String(iso) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The entry's lines, the same ledger on the same side added together (no "Purchase, Purchase"). */
export function entryLines(lines: ParsedTransaction["lines"], cur = "INR"): string[] {
  const side = (k: "debit" | "credit") => {
    const m = new Map<string, number>();
    for (const l of lines) { const v = Number(l[k]) || 0; if (v) { const name = `${l.account}${l.item ? ` (${l.item})` : ""}`; m.set(name, (m.get(name) ?? 0) + v); } }
    return [...m];
  };
  const dr = side("debit"), cr = side("credit");
  return [
    ...dr.map(([n, v]) => `➕ Dr *${n}* — ${money(v, cur)}`),
    ...cr.map(([n, v]) => `➖ Cr *${n}* — ${money(v, cur)}`),
  ];
}

/** The draft as a WhatsApp message, with any compliance problems first. */
export function draftText(p: ParsedTransaction, bad: { title: string; detail: string }[], cur = "INR"): string {
  const out: string[] = [];
  if (bad.length) {
    out.push("⚠️ *Check before posting*");
    for (const b of bad) out.push(`• *${b.title}* — ${b.detail}`);
    out.push("");
  }
  out.push(`📝 *Draft entry*`, `📅 ${waDate(p.transaction_date)}`);
  if (p.narrative) out.push(`_${p.narrative.slice(0, 160)}_`);
  out.push("", ...entryLines(p.lines, cur));
  const notes = p.warnings.filter(w => !/locked/i.test(w)).slice(0, 3);
  if (notes.length) out.push("", ...notes.map(w => `ℹ️ ${w}`));
  if (p.warnings.some(w => /locked/i.test(w))) out.push("", "🔒 This period is locked — post it from the app (owner/admin).");
  else out.push("", "Reply *YES* to post · *NO* to cancel");
  return out.filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
}

/** A book answer (from bookQueries) as a short WhatsApp message. */
export function answerText(a: { title: string; summary: string; table?: { columns: string[]; rows: (string | number)[][] } }, cur = "INR"): string {
  const out = [`📊 *${a.title}*`, a.summary];
  if (a.table?.rows.length) {
    out.push("");
    for (const r of a.table.rows.slice(0, 8)) out.push("• " + r.map(c => (typeof c === "number" ? money(c, cur) : String(c))).join(" · "));
    if (a.table.rows.length > 8) out.push(`…and ${a.table.rows.length - 8} more in the app.`);
  }
  return out.join("\n");
}
