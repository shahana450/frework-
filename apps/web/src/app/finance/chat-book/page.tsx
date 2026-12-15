"use client";
import { FreBookWordmark } from "@/components/FreBookLogo";
import { featureHelp, smallTalk } from "@/lib/featureHelp";
import { helpAnswer, isAppQuestion, isTopicWord } from "@/lib/helpSearch";
import { splitDated } from "@/lib/splitDated";
import { gstReturnLink } from "@/lib/gstIntent";
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { takePendingFiles } from "@/lib/pendingFile";
import { supabase } from "@/lib/supabase";
import { currentUser } from "@/lib/currentUser";
import type { ParsedTransaction } from "@/app/api/finance/chat-book/route";
import { LEDGER_HEADS } from "@/lib/ledgerHeads";
import GroupChips, { guessGroup } from "@/components/GroupChips";
import LedgerPicker, { type Ledger } from "@/components/LedgerPicker";
import StatementModal, { type StatementDraft } from "./StatementModal";
import type { Dashboard } from "@/lib/dashboard";
const SERIF_F = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
import ReviewChecks from "./ReviewChecks";
import BulkTemplateModal, { type BulkDraft } from "./BulkTemplateModal";
import type { Verdict } from "@/lib/frebook/validateDraft";
import { postWarnings } from "@/lib/frebook/postWarnings";
import { saveDrafts, loadDrafts, isOpenDraft, pickDrafts, type StoredMsg } from "@/lib/frebook/draftStore";
import SimpleTemplateModal, { type SimpleDraft } from "./SimpleTemplateModal";
import { loadDraft, clearDraft, type ImportDraft } from "@/lib/importDraft";
import ResumeDraftBar from "@/components/finance/ResumeDraftBar";
import { parseSimpleGrid, parseCashBankGrid, SIMPLE_HEADERS, CASHBANK_HEADERS, type SimpleEntry } from "@/lib/simpleTemplate";
import { type TradeContext } from "@/lib/tradeTemplate";
import { downloadTradeTemplate, readEntriesFile, tradeKindOf } from "@/lib/tradeTemplateXlsx";
import { setPendingFiles } from "@/lib/pendingFile";
import { rememberJustPosted } from "@/lib/justPosted";
import InstallApp from "./InstallApp";
import AnswerCard from "./AnswerCard";
import type { Answer } from "@/lib/bookQueries";
import { readActiveBusiness } from "@/lib/activeBusiness";
import { useTally, tallyAutoPushOn, setTallyAutoPush, tallyLabel } from "@/lib/tallyConnection";
import { pushToTally } from "@/lib/tallyPushRun";

// ── Types ─────────────────────────────────────────────────────────────────────
type Role = "user" | "ai" | "system";
type MsgStatus = "pending" | "confirmed" | "edited" | "cancelled" | "posted";
type ChatMessage = {
  id: string;
  role: Role;
  text?: string;
  transaction?: ParsedTransaction;
  verdict?: Verdict;
  status?: MsgStatus;
  entryNo?: string;
  journalId?: string;
  ledgerAccountIds?: { id: string; name: string }[];
  needsHeads?: { account: string; suggested: string }[];
  willCreate?: { account: string; head: string }[];
  createdLedgers?: { name: string; head: string }[];
  postArgs?: { sessId: string | null; originalMsg: string };
  answer?: Answer & { tool: string };
  help?: { title: string; body: string; href?: string }[];
  duplicate?: { entry_no: string; date: string; narration: string } | null;
  fyLocked?: boolean;
  timestamp: number;
};
type Session = { id: string; title: string; created_at: string };

// ── Constants ──────────────────────────────────────────────────────────────────
const BG = "#F5F6FA", SIDEBAR = "#FFFFFF", CARD = "#FFFFFF";
const BORDER = "#E1E4EE", GOLD = "#232A63", GREEN = "#0B7A55";
const RED = "#C2321F", BLUE = "#1F5EFF", PURPLE = "#5B4BC4", AMBER = "#8A5A00";
const TEXT = "#141A3A", MUTED = "rgba(20,26,58,0.70)";
const MONO = "'IBM Plex Mono', 'Fira Code', monospace";
let creditNoteShown = false;   // the "AI credits left" note appears once per visit

// The business's own currency (set once the business loads); examples below are written in rupees and converted
let CUR = { code: "INR", locale: "en-IN" };
const sym = () => new Intl.NumberFormat(CUR.locale, { style: "currency", currency: CUR.code }).formatToParts(0).find(p => p.type === "currency")?.value ?? "₹";
const fmt = (n: number) => new Intl.NumberFormat(CUR.locale, { style: "currency", currency: CUR.code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0);
const ex = (s: string) => CUR.code === "INR" ? s : s.replace(/₹([\d,]+)/g, (_m, d: string) => sym() + Number(d.replace(/,/g, "")).toLocaleString(CUR.locale));

const TXN_LABELS: Record<string, string> = {
  expense_payment:"Expense Payment", bank_receipt:"Bank Receipt", credit_purchase:"Credit Purchase",
  credit_sale:"Credit Sale", cash_sale:"Cash Sale", cash_purchase:"Cash Purchase",
  bank_payment_to_supplier:"Supplier Payment", bank_receipt_from_customer:"Customer Receipt",
  capital_introduced:"Capital Introduced", drawings:"Owner Drawings", bank_transfer:"Bank Transfer",
  fixed_asset_purchase:"Fixed Asset Purchase", depreciation:"Depreciation", salary_payment:"Salary Payment",
  advance_from_customer:"Advance from Customer", advance_to_supplier:"Advance to Supplier",
  loan_received:"Loan Received", loan_repayment:"Loan Repayment", interest_income:"Interest Income",
  gst_payment:"GST Payment", tds_payment:"TDS Payment", bad_debt:"Bad Debt",
  journal_adjustment:"Journal Adjustment",
  purchase:"Purchase", asset_purchase:"Asset Purchase", sale:"Sale", receipt_from_customer:"Customer Receipt",
  payment_to_supplier:"Supplier Payment", other_income:"Other Income",
};

const TXN_ICONS: Record<string, string> = {
  expense_payment:"💸", bank_receipt:"💰", credit_purchase:"🛒", credit_sale:"📦",
  cash_sale:"💵", cash_purchase:"🛍", bank_payment_to_supplier:"🏦", bank_receipt_from_customer:"📥",
  capital_introduced:"🏛", drawings:"🏠", bank_transfer:"↔", fixed_asset_purchase:"🖥",
  depreciation:"📉", salary_payment:"👩‍💼", advance_from_customer:"⬇", advance_to_supplier:"⬆",
  loan_received:"💳", loan_repayment:"📤", interest_income:"📈", gst_payment:"🧾",
  tds_payment:"🏛", bad_debt:"❌", journal_adjustment:"⚙",
  purchase:"🛒", asset_purchase:"🖥", sale:"📦", receipt_from_customer:"📥", payment_to_supplier:"🏦", other_income:"📈",
};

// Line icons for the start-screen tiles (Bento style)
const TILE_ICON: Record<string, string> = {
  "Money paid": "M12 19V5M6 11l6-6 6 6", "Money received": "M12 5v14M6 13l6 6 6-6",
  "Snap a bill": "M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7", "Upload bill or statement": "M12 15V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3",
  "Who owes me?": "M4 7h16M4 12h10M4 17h6", "Profit this month": "M4 20V10M10 20V4M16 20v-7", "Biggest expenses": "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4",
};

// ── Excel entry template ───────────────────────────────────────────────────────

async function downloadTemplate() {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet([
    SIMPLE_HEADERS,
    ["01-04-2026", "Rent", 25000, "", "Office rent for April"],
    ["", "Bank Account", "", 25000, ""],
    ["02-04-2026", "Cash", 11800, "", "Sale to Asha Traders"],
    ["", "Sales", "", 10000, ""],
    ["", "Output GST", "", 1800, ""],
  ]);
  ws["!cols"] = [{ wch: 13 }, { wch: 30 }, { wch: 14 }, { wch: 14 }, { wch: 40 }];
  const help = XLSX.utils.aoa_to_sheet([
    ["FreBook bulk template — how to fill"],
    [""],
    ["• Write each entry like a journal: one row per ledger, debits and credits."],
    ["• Date (DD-MM-YYYY) goes on the FIRST row of an entry. Leave it blank on the rows below that belong to the same entry."],
    ["• Particulars: the ledger name (e.g. Rent, your bank ledger, Cash, Sales, Asha Traders). New names are created after you confirm their group."],
    ["• Debit / Credit: the amount in one of the two columns. Each entry's debits must equal its credits."],
    ["• Narration: optional, on the first row of the entry."],
    ["• Delete the sample rows, then upload the file in FreBook with the 📎 button. You review every entry before anything is posted."],
  ]);
  help["!cols"] = [{ wch: 120 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Entries");
  XLSX.utils.book_append_sheet(wb, help, "Instructions");
  XLSX.writeFile(wb, "FreBook-Bulk-Template.xlsx");
}

// Cash / bank receipts & payments: one row per entry
async function downloadCashBankTemplate() {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet([
    CASHBANK_HEADERS,
    ["01-04-2026", "Receipt", "HDFC Bank", "Asha Traders", 50000, "Received against INV-101"],
    ["02-04-2026", "Payment", "Cash", "Office Rent", 25000, "Rent for April"],
    ["03-04-2026", "Payment", "HDFC Bank", "Salary", 42000, "Salary to Anu"],
    ["04-04-2026", "Receipt", "Cash", "Sales", 11800, "Cash sale"],
  ]);
  ws["!cols"] = [{ wch: 13 }, { wch: 17 }, { wch: 20 }, { wch: 28 }, { wch: 14 }, { wch: 40 }];
  const help = XLSX.utils.aoa_to_sheet([
    ["FreBook receipts & payments template — how to fill"],
    [""],
    ["• One row = one entry."],
    ["• Date: DD-MM-YYYY."],
    ["• Receipt/Payment: write Receipt (money came in) or Payment (money went out)."],
    ["• Cash/Bank: write Cash, or your bank ledger name exactly as in your books (e.g. HDFC Bank)."],
    ["• Party / Ledger: who paid you or whom you paid (customer, supplier), or the expense/income head (Rent, Salary, Sales)."],
    ["• Amount: the full amount, no currency sign needed."],
    ["• Narration: optional."],
    ["• Receipt posts Dr Cash/Bank, Cr Party. Payment posts Dr Party, Cr Cash/Bank."],
    ["• Delete the sample rows, then upload the file in FreBook with the 📎 button. You review every entry before anything is posted."],
  ]);
  help["!cols"] = [{ wch: 120 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Entries");
  XLSX.utils.book_append_sheet(wb, help, "Instructions");
  XLSX.writeFile(wb, "FreBook-Receipts-Payments-Template.xlsx");
}


// The business's GSTIN state and country, for the GST split in the Sales / Purchase templates
let TRADE_CTX: TradeContext = {};

// The simple template, read exactly (null when the file isn't laid out that way)
async function parseSimpleTemplate(file: File): Promise<SimpleEntry[] | null> {
  return readEntriesFile(file, TRADE_CTX);
}

// Returns one plain-language line per row, or null when the file isn't the FreWork template
async function parseTemplate(file: File): Promise<string[] | null> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets["Entries"] ?? wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { raw: false, dateNF: "yyyy-mm-dd", defval: "" });
  if (!rows.length) return null;
  const keys = Object.keys(rows[0]).map(k => k.toLowerCase());
  if (!(keys.some(k => k.startsWith("type")) && keys.some(k => k.startsWith("amount")) && keys.some(k => k.startsWith("date")))) return null;
  const col = (r: Record<string, unknown>, prefix: string) => {
    const k = Object.keys(r).find(x => x.toLowerCase().startsWith(prefix.toLowerCase()));
    return k ? String(r[k] ?? "").trim() : "";
  };
  return rows.filter(r => col(r, "Amount") || col(r, "Description")).map((r, i) => {
    const rate = parseFloat(col(r, "GST Rate")) || 0;
    const incl = /^y/i.test(col(r, "Amount Includes"));
    const parts = [
      `Template row ${i + 1}: ${col(r, "Type") || "Transaction"}`,
      col(r, "Date") && `dated ${col(r, "Date")}`,
      col(r, "Party") && `party ${col(r, "Party")}`,
      col(r, "Invoice") && `invoice/bill no ${col(r, "Invoice")}`,
      col(r, "Description") && `for ${col(r, "Description")}`,
      col(r, "Amount") && `amount ${col(r, "Amount")}${rate ? ` ${incl ? "including" : "plus"} ${rate}% GST` : " (no GST)"}`,
      col(r, "Payment Mode") && `payment mode ${col(r, "Payment Mode")}`,
      col(r, "Bank Account") && `via ${col(r, "Bank Account")}`,
      col(r, "TDS") && `TDS section ${col(r, "TDS")}`,
      col(r, "Notes") && `note: ${col(r, "Notes")}`,
    ];
    return parts.filter(Boolean).join(", ");
  });
}

// ── Main Page ──────────────────────────────────────────────────────────────────
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
/** A bank statement says so in its name or on its first pages; a file of bills doesn't. */
async function looksLikeStatement(file: File): Promise<boolean> {
  if (/statement|stmt|passbook|e-?statement|account\s*history/i.test(file.name)) return true;
  try {
    const { pdfPagesText } = await import("@/lib/pdfUnlock");
    const txt = (await pdfPagesText(await file.arrayBuffer())).slice(0, 2).join("\n");
    return /(opening|closing|available)\s+balance|account\s+statement|statement\s+of\s+account|withdrawals?\b[\s\S]{0,200}deposits?\b/i.test(txt);
  } catch { return true; }   // password-protected and the like: the statement reader handles those
}

export default function FreBookPage() {
  const router = useRouter();
  // Each kind of file goes to its own page: statements → Banking, sales / purchase sheets → their tabs
  const openStatementInBanking = (file: File) => { setPendingFiles([file]); router.push("/finance/banking/import"); };
  // After a review window posts, closing it opens Books on just those entries (push to Tally, or see auto-push)
  const justPostedRef = useRef(false);
  const toBooksIfPosted = () => { if (justPostedRef.current) { justPostedRef.current = false; router.push("/finance/books?just=1"); } };
  const [userId, setUserId] = useState<string | null>(null);
  const [bizId, setBizId] = useState<string | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [bizName, setBizName] = useState("");
  // Start screen figures (Books at a glance, Needs you today)
  const [deskDash, setDeskDash] = useState<Dashboard | null>(null);
  const [allNeeds, setAllNeeds] = useState(false);
  useEffect(() => {
    if (!bizId) return;
    let off = false;
    // Last figures at once from this device, fresh ones when they arrive
    const key = `fw_desk_dash_${bizId}`;
    try { const c = JSON.parse(localStorage.getItem(key) ?? "null"); if (c) setDeskDash(c as Dashboard); } catch { /* */ }
    fetch(`/api/finance/dashboard?business_id=${bizId}`).then(r => r.ok ? r.json() : null).then(d => { if (!off && d && !d.error) { setDeskDash(d as Dashboard); try { localStorage.setItem(key, JSON.stringify(d)); } catch { /* full */ } } }).catch(() => null);
    return () => { off = true; };
  }, [bizId]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSession, setCurrentSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [autoPost, setAutoPost] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [editingMsg, setEditingMsg] = useState<string | null>(null);
  const [editLines, setEditLines] = useState<ParsedTransaction["lines"]>([]);
  const [editDate, setEditDate] = useState("");
  const [editNarration, setEditNarration] = useState("");
  const [listening, setListening] = useState(false);
  const [rowQueue, setRowQueue] = useState<string[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  const [statementFile, setStatementFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const stmtRef = useRef<HTMLInputElement>(null);   // "Bank statement" in Quick start: opens the statement reader directly
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // The message box grows with the text (never below its set minimum), up to ~420 px; beyond that it scrolls
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const min = parseFloat(getComputedStyle(el).minHeight) || 0;
    el.style.height = `${Math.max(min, Math.min(el.scrollHeight + 2, 420))}px`;
    el.style.overflowY = el.scrollHeight > 420 ? "auto" : "hidden";
  }, [input]);
  // The box grows as you type; back to its normal size once the message is sent
  useEffect(() => { if (!input && inputRef.current) inputRef.current.style.height = ""; }, [input]);
  // Files attached on Home arrive here and are read as if dropped into this chat
  const chatReady = !!bizId && messages.some(m => m.id === "welcome");
  useEffect(() => {
    if (!chatReady) return;
    const files = takePendingFiles(); if (!files.length) return;
    window.history.replaceState(null, "", "/finance/chat-book");
    // One after another, a moment after the page settles, so each is read with the chat fully set up
    const t = setTimeout(() => { void (async () => { for (const f of files) await handleFile(f); })(); }, 400);
    return () => clearTimeout(t);
  }, [chatReady]);
  const recognitionRef = useRef<unknown>(null);
  const voiceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [voiceInterim, setVoiceInterim] = useState("");
  const [voiceMsg, setVoiceMsg] = useState("");
  const [voiceLang, setVoiceLangState] = useState("en-IN");
  useEffect(() => { try { const l = localStorage.getItem("fw_voice_lang"); if (l) setVoiceLangState(l); } catch { /* */ } }, []);
  const setVoiceLang = (l: string) => { setVoiceLangState(l); try { localStorage.setItem("fw_voice_lang", l); } catch { /* */ } };
  useEffect(() => () => { (recognitionRef.current as { abort?: () => void } | null)?.abort?.(); }, []);
  const bizIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [pickedHeads, setPickedHeads] = useState<Record<string, Record<string, string>>>({});

  // ── Init ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    currentUser().then(async (user) => {
      if (!user) { router.replace("/login"); return; }
      setUserId(user.id); userIdRef.current = user.id;
      const saved = (readActiveBusiness(user.id) ?? "").trim();
      if (!saved) { router.push("/finance/setup"); return; }
      setBizId(saved); bizIdRef.current = saved;
      const loadLedgers = async () => {
        let r = await supabase.from("fw_fin_chart_of_accounts").select("name,type,sub_type,group_key").eq("business_id", saved).eq("is_group", false).order("name");
        if (r.error) r = await supabase.from("fw_fin_chart_of_accounts").select("name,type,sub_type").eq("business_id", saved).eq("is_group", false).order("name") as typeof r;
        setLedgers((r.data ?? []) as Ledger[]);
      };
      loadLedgers();
      // Ledgers renamed or regrouped on another page show here when you come back
      const onVis = () => { if (document.visibilityState === "visible") loadLedgers(); };
      document.addEventListener("visibilitychange", onVis);
      const { data: biz } = await supabase.from("fw_fin_businesses").select("name,currency,country,gstin,state").eq("id", saved).single();
      if (biz) {
        TRADE_CTX = { homeGstin: (biz as { gstin?: string | null }).gstin ?? null, homeState: (biz as { state?: string | null }).state ?? null, country: biz.country ?? "IN" };
        const code = String(biz.currency ?? "INR").toUpperCase();
        CUR = { code, locale: code === "INR" || biz.country === "IN" ? "en-IN" : "en-US" };
        setBizName(biz.name);
      }
      loadSessions(user.id, saved);
    });
  }, []);

  async function loadSessions(uid: string, bid: string) {
    const { data } = await supabase.from("fw_fin_chat_sessions").select("id,title,created_at").eq("user_id", uid).eq("business_id", bid).order("created_at", { ascending: false }).limit(30);
    setSessions(data ?? []);
  }

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [messages]);

  // ── New chat ───────────────────────────────────────────────────────────────
  function newChat() {
    setResumed(false);
    // Drafts carried into a new chat count like restored ones: the start screen shows, with the resume bar
    messages.forEach(m => restoredIds.current.add(m.id));
    setCurrentSession(null);
    // Unposted drafts carry over to the new chat — they leave only when posted or cancelled (B17)
    setMessages(prev => [{ id: "welcome", role: "system", text: ex(`Hello! I'm FreBook, your chat bookkeeper for **${bizName}**. Tell me any transaction in plain language and I'll convert it into a proper journal entry.\n\n**Examples:**\n• "Paid office rent ₹25,000 from the bank"\n• "Sold goods to ABC Ltd for ₹1,18,000 including 18% GST on credit"\n• "Received ₹50,000 from customer Rahul against INV-101"\n• "Paid salary ₹75,000 through bank"\n\n**Or ask your books:**\n• "How much am I owed?" · "Show expenses above ₹10,000 this month" · "Why did profit fall?" · "GST collected last month"`), timestamp: Date.now() }, ...(pickDrafts(prev as unknown as StoredMsg[]) as unknown as ChatMessage[])]);
  }

  const restoredRef = useRef(false);
  // Drafts brought back from the last visit don't hide the start screen; a bar offers to resume them
  const restoredIds = useRef<Set<string>>(new Set());
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    if (!bizName) return;
    newChat();
    // B17 — bring back drafts that weren't posted before a reload / in another tab
    if (!restoredRef.current && bizIdRef.current) {
      restoredRef.current = true;
      const back = loadDrafts(localStorage, bizIdRef.current) as unknown as ChatMessage[];
      back.forEach(m => restoredIds.current.add(m.id));
      if (back.length) setMessages(prev => [...prev, ...back, { id: `s-restored-${Date.now()}`, role: "system", text: `↩ Restored ${back.filter(m => m.role === "ai").length} unposted draft(s) from your last visit.`, timestamp: Date.now() }]);
    }
  }, [bizName]);
  // Keep the unposted drafts saved as they change (posted or cancelled ones drop out)
  useEffect(() => { if (bizIdRef.current && restoredRef.current) saveDrafts(localStorage, bizIdRef.current, messages as unknown as StoredMsg[]); }, [messages]);
  const openDrafts = messages.filter(m => isOpenDraft(m as unknown as StoredMsg)).length;
  // Leaving FreBook with unposted drafts: ask — keep them for later, discard them, or stay
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  useEffect(() => {
    if (!openDrafts) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a"); if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("/") || href.startsWith("/finance/chat-book") || a.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); e.stopPropagation(); setLeaveTo(href);
    };
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    document.addEventListener("click", onClick, true); window.addEventListener("beforeunload", onUnload);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("beforeunload", onUnload); };
  }, [openDrafts]);

  // Handoff from the dashboard command box: ?q= sends straight away, ?prefill= fills the box
  const handoffDone = useRef(false);
  const [snapHint, setSnapHint] = useState(false);
  const [violations, setViolations] = useState<Record<string, string[]>>({});
  const [bulk, setBulk] = useState<{ fileName: string; fileKey: string; sentences: string[]; initialRows?: BulkDraft["rows"] } | null>(null);
  // The last bulk review left this session — reopened from the "Back to bulk review" chip (its progress is kept per file)
  const [lastBulk, setLastBulk] = useState<{ fileName: string; fileKey: string; sentences: string[] } | null>(null);
  // B14 — one in-app confirmation listing every warning, instead of stacked browser pop-ups
  const [confirmPost, setConfirmPost] = useState<{ msgId: string; warnings: string[]; run: () => void } | null>(null);
  const [simpleBulk, setSimpleBulk] = useState<{ fileName: string; fileKey: string; entries: SimpleEntry[]; initialDone?: Record<number, string> } | null>(null);
  // Statement / template imports left unfinished on this device, offered to resume
  const [pendingDrafts, setPendingDrafts] = useState<ImportDraft[]>([]);
  const [statementResume, setStatementResume] = useState<StatementDraft | null>(null);
  useEffect(() => {
    if (!bizId) return;
    void Promise.all((["statement", "bulk-template", "simple-template"] as const).map(k => loadDraft(k, bizId)))
      .then(ds => setPendingDrafts(ds.filter((d): d is ImportDraft => !!d && d.pending > 0)));
  }, [bizId]);
  const postingRef = useRef(new Set<string>());
  const tally = useTally();
  const tallyRef = useRef(tally); tallyRef.current = tally;
  const [autoPush, setAutoPush] = useState(false);
  useEffect(() => { setAutoPush(tallyAutoPushOn(bizId ?? "")); }, [tally.company, bizId]);
  const toggleAutoPush = () => { const b = bizIdRef.current; if (!b) return; const on = !autoPush; setTallyAutoPush(b, on); setAutoPush(on); };

  // Auto-push: send just-posted entries to the linked Tally company
  async function autoPushToTally(journals: { id: string; date: string; entryNo: string }[]) {
    const t = tallyRef.current, bid = bizIdRef.current;
    if (!bid || !journals.length || !tallyAutoPushOn(bid)) return;
    const say = (text: string) => setMessages(prev => [...prev, { id: `tp-${Date.now()}-${Math.random()}`, role: "system", text, timestamp: Date.now() }]);
    const what = journals.length === 1 ? journals[0].entryNo : `${journals.length} entries`;
    if (t.status !== "connected" || !t.company) { say(`⚠ Auto-push is on, but Tally isn't connected right now, so ${what} wasn't sent. Open Tally, reconnect on the Tally page, then push from Books.`); return; }
    say(`⇡ Sending ${what} to Tally (${t.company})…`);
    const r = await pushToTally({ bizId: bid, ids: journals.map(j => j.id), dates: Object.fromEntries(journals.map(j => [j.id, j.date])), company: t.company, port: t.port, educational: t.educational });
    if (journals.length === 1) {
      const res = r.results[journals[0].id];
      say(res && "at" in res ? `✓ ${what} pushed to Tally (${t.company}).` : `⚠ ${what} posted in FreBook but not pushed to Tally: ${res && "error" in res ? res.error : r.message} You can push it later from Books.`);
    } else say(r.ok === journals.length ? `✓ ${r.ok} entries pushed to Tally (${t.company}).` : `⚠ ${r.message}${r.failed ? " Push the rest from Books." : ""}`);
  }
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => {
    if (!bizName || handoffDone.current) return;
    handoffDone.current = true;
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get("q")?.trim(), prefill = sp.get("prefill");
    if (sp.get("templates")) { window.history.replaceState(null, "", "/finance/chat-book"); setTplOpen(true); setTimeout(() => document.querySelector(".fb-many")?.scrollIntoView({ behavior: "smooth", block: "center" }), 300); return; }
    if (sp.get("snap")) { window.history.replaceState(null, "", "/finance/chat-book"); setSnapHint(true); return; }
    if (!q && prefill == null) return;
    window.history.replaceState(null, "", "/finance/chat-book");
    if (q) setTimeout(() => sendMessage(q), 0);
    else { setInput(prefill ?? ""); setTimeout(() => inputRef.current?.focus(), 50); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizName]);

  async function loadSession(sessId: string) {
    setCurrentSession(sessId);
    const { data } = await supabase.from("fw_fin_chat_sessions").select("messages,title").eq("id", sessId).single();
    if (!data?.messages) return;
    const msgs: ChatMessage[] = [];
    for (const m of data.messages as { role: string; content: string }[]) {
      msgs.push({ id: `h-${Math.random()}`, role: m.role === "user" ? "user" : "ai", text: m.content, timestamp: Date.now() });
    }
    setMessages(msgs);
  }

  // ── Voice input ────────────────────────────────────────────────────────────
  // Keeps listening through pauses, shows words as they're heard, and says why when it can't listen
  function stopVoice() {
    (recognitionRef.current as { stop: () => void } | null)?.stop();
    recognitionRef.current = null; setListening(false); setVoiceInterim("");
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
  }
  function toggleVoice() {
    if (listening) { stopVoice(); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) { setVoiceMsg("Voice input needs Chrome or Edge (on iPhone, use the keyboard's 🎤 key instead)."); return; }
    const r = new SR();
    // Android Chrome repeats growing phrases in continuous mode, so phones listen one sentence at a time
    const android = /Android/i.test(navigator.userAgent);
    r.lang = voiceLang; r.continuous = !android; r.interimResults = true; r.maxAlternatives = 1;
    const base = input.trim();
    let finals = "";
    // Adds a phrase without repeating words already there ("Saleem" then "Saleem a salary" → "Saleem a salary")
    const merge = (sofar: string, next: string) => {
      const a = sofar.trim(), b = next.trim();
      if (!a) return b; if (!b) return a;
      const la = a.toLowerCase(), lb = b.toLowerCase();
      if (lb.startsWith(la)) return b;                 // the new phrase already contains everything so far
      if (la.endsWith(lb) || la.includes(lb)) return a; // nothing new
      const aw = a.split(/\s+/), bw = b.split(/\s+/);
      for (let k = Math.min(aw.length, bw.length); k > 0; k--) {   // overlap: end of what we have = start of the new phrase
        if (aw.slice(-k).join(" ").toLowerCase() === bw.slice(0, k).join(" ").toLowerCase()) return [...aw, ...bw.slice(k)].join(" ");
      }
      return `${a} ${b}`;
    };
    const idle = () => { if (voiceTimer.current) clearTimeout(voiceTimer.current); voiceTimer.current = setTimeout(stopVoice, 6000); };
    r.onstart = () => { setVoiceMsg(""); idle(); };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finals = merge(finals, t); else interim = t;
      }
      if (interim && merge(finals, interim) === finals) interim = "";
      setInput([base, finals].filter(Boolean).join(" "));
      setVoiceInterim(interim.trim());
      idle();                                  // 6 s of silence ends listening
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onerror = (e: any) => {
      const why: Record<string, string> = {
        "not-allowed": "Microphone is blocked. Click the 🔒 icon in the address bar → allow Microphone, then try again.",
        "service-not-allowed": "Microphone is blocked for this site. Allow it in the browser's site settings.",
        "no-speech": "Didn't hear anything — tap the mic and speak a little closer.",
        "audio-capture": "No microphone found. Check it's plugged in and not used by another app.",
        "network": "Voice needs an internet connection to the browser's speech service. Check your connection.",
        "language-not-supported": "This language isn't supported by your browser's voice input.",
      };
      if (e.error !== "aborted") setVoiceMsg(why[e.error] ?? `Voice input stopped (${e.error}).`);
      stopVoice();
    };
    r.onend = () => { setListening(false); setVoiceInterim(""); if (voiceTimer.current) clearTimeout(voiceTimer.current); inputRef.current?.focus(); };
    try { r.start(); recognitionRef.current = r; setListening(true); setVoiceMsg(""); }
    catch { setVoiceMsg("Couldn't start the microphone. Close other tabs using it and try again."); }
  }

  // ── Send message ───────────────────────────────────────────────────────────
  const sendMessage = useCallback(async (text: string, file?: File) => {
    const bid = bizIdRef.current; const uid = userIdRef.current;
    if (!bid || !uid || (!text.trim() && !file)) return;
    // "Prepare GSTR-1 Oct 2026" is not a transaction: open the GST page on that return and month
    if (!file) { const gst = gstReturnLink(text); if (gst) { router.push(gst); return; } }
    // "What can you do?" / "How do I reconcile the bank?" — answered here, not drafted as an entry
    // Several lines with different dates ("Sales / 30-04-2025 25000 / 31-05-2025 35000") → one entry per date
    if (!file) { const parts = splitDated(text); if (parts) { setInput(""); setMessages(prev => [...prev, { id: `u-${Date.now()}`, role: "user", text: text.trim(), timestamp: Date.now() }, { id: `s-${Date.now()}`, role: "system", text: `📅 ${parts.length} different dates — ${parts.length} entries, opened together for review.`, timestamp: Date.now() }]); setBulk({ fileName: "Your message", fileKey: `msg-${Date.now()}`, sentences: parts }); return; } }
    if (!file) { const hi = smallTalk(text); if (hi) { const now = Date.now(); setMessages(prev => [...prev, { id: `u-${now}`, role: "user", text: text.trim(), timestamp: now }, { id: `h-${now}`, role: "ai", help: [{ title: "", body: hi }], timestamp: now }]); setInput(""); return; } }
    // "How do I connect Tally?", "Smart inbox", "Fee structure?" — the Help Centre answer, with a link for more
    if (!file && (isAppQuestion(text) || isTopicWord(text))) { const ans = helpAnswer(text); if (ans) { const now = Date.now(); setMessages(prev => [...prev, { id: `u-${now}`, role: "user", text: text.trim(), timestamp: now }, { id: `h-${now}`, role: "ai", help: [{ title: ans.q, body: ans.body, href: ans.href }, { title: "More help", body: "Step-by-step guides for every part of FreBook.", href: "/help" }], timestamp: now }]); setInput(""); return; } }
    if (!file) { const help = featureHelp(text); if (help) { const now = Date.now(); setMessages(prev => [...prev, { id: `u-${now}`, role: "user", text: text.trim(), timestamp: now }, { id: `h-${now}`, role: "ai", help, timestamp: now }]); setInput(""); return; } }
    (recognitionRef.current as { stop: () => void } | null)?.stop(); recognitionRef.current = null; setListening(false); setVoiceInterim("");
    setLoading(true);

    // Recent conversation sent with every request so follow-up answers keep their context
    const history = messages.filter(m => m.role === "user" || m.role === "ai").slice(-12).map(m => ({
      role: m.role === "user" ? "user" as const : "assistant" as const,
      content: m.role === "user" ? (m.text ?? "")
        : m.transaction?.status === "needs_clarification" ? (m.text ?? m.transaction.needs_clarification[0] ?? "")
        : m.answer ? JSON.stringify({ kind: "answer", tool: m.answer.tool, summary: m.answer.summary })
        : m.transaction ? JSON.stringify({ status: "complete", narrative: m.transaction.narrative, amount: m.transaction.amount, party_name: m.transaction.party_name, invoice_number: m.transaction.invoice_number, document_summary: m.transaction.document_summary ?? null })
        : (m.text ?? ""),
    })).filter(h => h.content);

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: [text.trim(), file ? `📎 ${file.name}` : ""].filter(Boolean).join("\n"), timestamp: Date.now() };
    setMessages(prev => [...prev, userMsg]);
    setInput("");

    // Uploads over ~4.5 MB never reach the server. A big PDF is almost always a statement: the statement reader
    // splits it into small pieces in the browser. Anything else gets a clear message, not a generic error.
    if (file && file.size > 4 * 1024 * 1024) {
      if ((/\.pdf$/i.test(file.name) || file.type === "application/pdf") && !(await looksLikeStatement(file))) {
        // A big file of bills (usually scanned): read each page as a picture, then review all vouchers together
        const note = (id: string, t: string) => setMessages(prev => [...prev.filter(x => x.id !== id), { id, role: "system", text: t, timestamp: Date.now() }]);
        const nid = `s-${Date.now()}`;
        try {
          const { pdfPageImages } = await import("@/lib/pdfUnlock");
          note(nid, `📄 ${file.name} is ${(file.size / 1048576).toFixed(1)} MB — reading it page by page…`);
          const pages = (await pdfPageImages(await file.arrayBuffer())).slice(0, 40);
          const found: string[][] = new Array(pages.length).fill([]);
          let done = 0;
          const readPage = async (i: number) => {
            const fd = new FormData();
            fd.append("message", text || "Book this transaction"); fd.append("business_id", bid); fd.append("user_id", uid);
            fd.append("split_only", "1"); fd.append("bulk", "1");
            fd.append("file", new File([pages[i]], `${file.name.replace(/\.pdf$/i, "")} p${i + 1}.jpg`, { type: "image/jpeg" }));
            const r = await fetch("/api/finance/chat-book", { method: "POST", body: fd }).then(x => x.json()).catch(() => null) as { multi?: { sentences?: string[] } } | null;
            found[i] = r?.multi?.sentences ?? [];
            note(nid, `📄 ${file.name}: read ${++done} of ${pages.length} pages…`);
          };
          for (let i = 0; i < pages.length; i += 3) await Promise.all([i, i + 1, i + 2].filter(j => j < pages.length).map(readPage));
          const sentences = found.flat().map((v, i) => `Voucher ${i + 1} from ${file.name}: ${v}`);
          if (!sentences.length) throw new Error("no vouchers");
          note(nid, `📄 ${file.name}: found ${sentences.length} voucher${sentences.length > 1 ? "s" : ""} on ${pages.length} pages — opening bulk review so each one is posted separately.`);
          setBulk({ fileName: file.name, fileKey: `${file.name}-${file.size}-${file.lastModified}`, sentences });
        } catch {
          note(nid, `⚠ Couldn't read the bills in ${file.name}. Try a smaller PDF, or a photo of each bill.`);
        }
      } else if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
        setStatementFile(file);
        setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `🏦 ${file.name} is ${(file.size / 1048576).toFixed(1)} MB — too big to send in one piece, so it's opened as a bank statement and read page by page. If it isn't a statement, send it as a photo or a smaller PDF.`, timestamp: Date.now() }]);
      } else {
        setMessages(prev => [...prev, { id: `err-${Date.now()}`, role: "system", text: `⚠ ${file.name} is ${(file.size / 1048576).toFixed(1)} MB — files must be under 4 MB here. Send a smaller photo, or for a spreadsheet use Banking → Import.`, timestamp: Date.now() }]);
      }
      setLoading(false);
      return;
    }

    try {
      let body: FormData | string;
      if (file) {
        const fd = new FormData();
        fd.append("message", text || "Book this transaction"); fd.append("business_id", bid);
        fd.append("user_id", uid); if (currentSession) fd.append("session_id", currentSession);
        fd.append("history", JSON.stringify(history));
        fd.append("file", file);
        body = fd;
      } else {
        body = JSON.stringify({ message: text, business_id: bid, user_id: uid, session_id: currentSession, history });
      }

      const res = await fetch(file ? "/api/finance/chat-book" : "/api/finance/chat-book/fast", { method: "POST", body, ...(file ? {} : { headers: { "Content-Type": "application/json" } }) });
      // A server timeout replies with a plain-text page, not JSON
      const data = await res.json().catch(() => ({ error: res.status === 504 || res.status >= 500 ? "FreBook took too long to answer — please send that again." : "Something went wrong — please send that again." }));
      if (!res.ok) throw new Error(data.error ?? "Error");
      // 80% of the month's AI credits used: say so once per visit
      const creditNote = res.headers.get("x-credit-note");
      if (creditNote && !creditNoteShown) {
        creditNoteShown = true;
        setMessages(prev => [...prev, { id: `c-${Date.now()}`, role: "system", text: `ℹ️ ${decodeURIComponent(creditNote)}`, timestamp: Date.now() }]);
      }

      // A document with several vouchers → review them all in the bulk table
      if (data.multi?.sentences?.length) {
        const m = data.multi as { file: string; sentences: string[] };
        setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📄 ${m.file}: found ${m.sentences.length} vouchers — opening bulk review so each one is posted separately.`, timestamp: Date.now() }]);
        setBulk({ fileName: m.file, fileKey: `${m.file}-${file?.size ?? 0}-${file?.lastModified ?? Date.now()}`, sentences: m.sentences });
        setLoading(false);
        return;
      }

      const { parsed, verdict, session_id, duplicate, fy_locked } = data as { parsed: ParsedTransaction; verdict?: Verdict; session_id: string; duplicate: ChatMessage["duplicate"]; fy_locked: boolean };
      if (!currentSession && session_id) {
        setCurrentSession(session_id);
        if (uid && bid) loadSessions(uid, bid);
      }

      if (data.answer) {
        setMessages(prev => [...prev, { id: `q-${Date.now()}`, role: "ai", answer: data.answer, timestamp: Date.now() }]);
        return;
      }

      if (file && parsed.document_kind === "bank_statement") {
        setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: "🏦 This is a bank statement — opening it in Banking → Import.", timestamp: Date.now() }]);
        openStatementInBanking(file);
        return;
      }

      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`, role: "ai", transaction: parsed, verdict,
        status: parsed.status === "needs_clarification" ? "pending" : "pending",
        duplicate, fyLocked: fy_locked, timestamp: Date.now(),
        text: parsed.status === "needs_clarification" ? parsed.needs_clarification[0] : undefined,
      };

      // Items on different dates come back as one draft per date
      const extra: ChatMessage[] = (parsed.more ?? []).map((p, i) => ({ id: `a-${Date.now()}-${i + 1}`, role: "ai", transaction: p, status: "pending", timestamp: Date.now() }));
      if (extra.length) aiMsg.transaction = { ...parsed, more: undefined };
      // Auto-post mode
      if (autoPost && parsed.status === "complete" && !fy_locked && !duplicate && !extra.length) {
        await postTransaction(parsed, session_id, text, aiMsg.id);
      } else {
        setMessages(prev => [...prev, ...(extra.length ? [{ id: `s-${Date.now()}`, role: "system" as const, text: `📅 Your items are on ${extra.length + 1} different dates, so they're ${extra.length + 1} separate entries below.`, timestamp: Date.now() }] : []), aiMsg, ...extra]);
      }
    } catch (e) {
      setMessages(prev => [...prev, { id: `err-${Date.now()}`, role: "system", text: `⚠ ${e instanceof Error ? e.message : "Error"}`, timestamp: Date.now() }]);
    } finally {
      setLoading(false);
    }
  }, [currentSession, autoPost, messages]);

  // ── File upload: FreWork template → row queue, anything else → AI reads it ──
  async function handleFile(file: File) {
    // A GSTR-2B / 2A from the GST portal is not an entry: it goes on the Shelf (GST rack) for ITC matching
    const ret = file.name.match(/gstr[-_ ]?(2b|2a)/i);
    if (ret && bizId) {
      const kind = `GSTR-${ret[1].toUpperCase()}`;
      const pm = file.name.match(/(?:^|[^0-9])(0[1-9]|1[0-2])(20\d{2})(?![0-9])/);
      const period = pm ? `${pm[2]}-${pm[1]}` : "";
      const label = period ? new Date(`${period}-01`).toLocaleString("en-IN", { month: "short", year: "numeric" }) : "";
      setMessages(prev => [...prev, { id: `u-${Date.now()}`, role: "user", text: `📎 ${file.name}`, timestamp: Date.now() }]);
      const fd = new FormData();
      fd.append("business_id", bizId); fd.append("file", file); fd.append("rack", "gst"); fd.append("source", "chat-book");
      fd.append("title", `${kind}${label ? ` ${label}` : ""}`); if (period) fd.append("period", period);
      const r = await fetch("/api/finance/shelf", { method: "POST", body: fd }).catch(() => null);
      setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", timestamp: Date.now(),
        text: r?.ok
          ? `📚 ${kind}${label ? ` for ${label}` : ""} saved on the Shelf (GST rack) — it isn't a voucher, so nothing was booked. Open ITC vs 2B (/finance/gst/itc) and press “2B from the Shelf” to match it with your purchase bills.`
          : `⚠ Couldn't save ${file.name} to the Shelf. Upload it in ITC vs 2B (/finance/gst/itc) instead.` }]);
      if (ret[1].toLowerCase() === "2b") {
        setMessages(prev => [...prev, { id: `s2-${Date.now()}`, role: "system", timestamp: Date.now(), text: "🧾 Opening its bills in Purchases & Expenses — review and post the ones not in your books yet." }]);
        setPendingFiles([file]);
        router.push("/finance/trade?tab=purchases");
      }
      return;
    }
    if (/statement|stmt|passbook|e-?statement|loan/i.test(file.name)) {
      setMessages(prev => [...prev, { id: `u-${Date.now()}`, role: "user", text: `📎 ${file.name}` , timestamp: Date.now() }, { id: `s-${Date.now()}`, role: "system", text: "🏦 Opening it in Banking → Import.", timestamp: Date.now() }]);
      openStatementInBanking(file);
      return;
    }
    if (/\.(xlsx|xls|csv)$/i.test(file.name)) {
      try {
        const simple = await parseSimpleTemplate(file);
        // A Sales or Purchase sheet is reviewed in its own tab
        const tk = tradeKindOf(simple);
        if (simple && tk) {
          setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📊 ${file.name}: ${tk === "sales" ? "sales" : "purchases & expenses"} — opening the ${tk === "sales" ? "Sales" : "Purchases & Expenses"} tab.`, timestamp: Date.now() }]);
          setPendingFiles([file]);
          router.push(`/finance/trade?kind=${tk === "sales" ? "sales" : "purchases"}`);
          return;
        }
        if (simple) {
          setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📊 ${file.name}: ${simple.length} entr${simple.length === 1 ? "y" : "ies"} found — opening review.`, timestamp: Date.now() }]);
          setSimpleBulk({ fileName: file.name, fileKey: `${file.name}-${file.size}-${file.lastModified}`, entries: simple });
          return;
        }
        const rows = await parseTemplate(file);
        if (rows?.length) {
          // Many rows → review them all in one table and post together; a single row stays in the chat
          if (rows.length > 1) {
            setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📊 ${file.name}: ${rows.length} entries found — opening bulk review.`, timestamp: Date.now() }]);
            setBulk({ fileName: file.name, fileKey: `${file.name}-${file.size}-${file.lastModified}`, sentences: rows });
            return;
          }
          setBatchTotal(rows.length); setRowQueue(rows);
          setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📊 ${file.name}: ${rows.length} entry found.`, timestamp: Date.now() }]);
          return;
        }
      } catch { /* not a readable template — let the AI read it */ }
    }
    sendMessage(input, file);
  }

  // Sends the next template row once the previous one is answered (pauses on a question)
  useEffect(() => {
    if (loading || !rowQueue.length) return;
    const last = messages[messages.length - 1];
    if (last?.role === "ai" && last.transaction?.status === "needs_clarification") return;
    const [next, ...rest] = rowQueue;
    setRowQueue(rest);
    sendMessage(next);
  }, [rowQueue, loading, messages, sendMessage]);

  // ── Post transaction ───────────────────────────────────────────────────────
  async function postTransaction(transaction: ParsedTransaction, sessId: string | null, originalMsg: string, msgId: string, accountHeads?: Record<string, string>) {
    const bid = bizIdRef.current; const uid = userIdRef.current;
    if (!bid || !uid) return;
    // One chat entry posts once: ignore repeat clicks while it's sending or after it's posted
    if (postingRef.current.has(msgId) || messagesRef.current.find(m => m.id === msgId)?.status === "posted") return;
    postingRef.current.add(msgId);

    setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: "confirmed" } : m));
    try {
      const res = await fetch("/api/finance/chat-book/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // client_key makes the server post this entry at most once, even if the request is sent again
        body: JSON.stringify({ transaction, business_id: bid, user_id: uid, session_id: sessId, original_message: originalMsg, account_heads: accountHeads, client_key: `${uid}:${msgId}` }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.needs_heads) {
        // New ledger whose group isn't obvious — ask on the card, then post again
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: "pending", transaction, needsHeads: data.needs_heads, willCreate: data.will_create, postArgs: { sessId, originalMsg } } : m));
        return;
      }
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: "posted", needsHeads: undefined, entryNo: data.entry_no, journalId: data.journal_id, transaction, createdLedgers: data.created_ledgers, ledgerAccountIds: ((data.lines ?? []) as { account_id: string; account_name: string }[]).map(l => ({ id: l.account_id, name: l.account_name })) } : m));
      if (data.journal_id && !data.already_posted) void autoPushToTally([{ id: data.journal_id, date: transaction.transaction_date, entryNo: data.entry_no ?? "Entry" }]);
    } catch (e) {
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: "pending" } : m));
      setMessages(prev => [...prev, { id: `err-${Date.now()}`, role: "system", text: `⚠ Post failed: ${e instanceof Error ? e.message : "Error"}`, timestamp: Date.now() }]);
    } finally {
      postingRef.current.delete(msgId);
    }
  }

  function startEdit(msg: ChatMessage) {
    if (!msg.transaction) return;
    setEditingMsg(msg.id);
    setEditLines(JSON.parse(JSON.stringify(msg.transaction.lines)));
    setEditDate(msg.transaction.transaction_date);
    setEditNarration(msg.transaction.narrative ?? "");
  }

  function applyEdit(msgId: string) {
    setMessages(prev => prev.map(m => {
      if (m.id !== msgId || !m.transaction) return m;
      return { ...m, status: "edited", transaction: { ...m.transaction, transaction_date: editDate, narrative: editNarration, lines: editLines } };
    }));
    setEditingMsg(null);
  }

  const handleKey = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(input); } };

  // Live words while listening, the reason when it can't listen, and the language to listen in
  const voiceBar = (listening || voiceInterim || voiceMsg) ? (
    <div role="status" aria-live="polite" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: "0.82rem", padding: "8px 12px", borderRadius: 12, background: voiceMsg ? "#FDECEA" : "#EEF6F1", color: voiceMsg ? "#C2321F" : "#0B7A55" }}>
      {listening && <span className="fb-mic-dot" aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: "#C2321F", flexShrink: 0 }} />}
      <span style={{ flex: 1, minWidth: 160 }}>{voiceMsg || (voiceInterim ? <>Hearing: <i style={{ color: "#10241F" }}>{voiceInterim}</i></> : "Listening… speak now. It stops after a few seconds of silence.")}</span>
      <select aria-label="Voice language" value={voiceLang} onChange={e => { setVoiceLang(e.target.value); if (listening) { stopVoice(); } }} style={{ height: 36, minWidth: 150, padding: "0 28px 0 10px", lineHeight: "normal", boxSizing: "border-box", borderRadius: 9, border: "1px solid #D8CDB4", background: "#FFFFFF", color: "#10241F", fontSize: "0.85rem", fontWeight: 600, fontFamily: "inherit" }}>
        {[["en-IN", "English (India)"], ["hi-IN", "हिन्दी"], ["ml-IN", "മലയാളം"], ["ta-IN", "தமிழ்"], ["ar-AE", "العربية"], ["en-US", "English (US)"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {listening ? <button onClick={stopVoice} style={{ height: 36, padding: "0 14px", borderRadius: 8, border: "none", background: "#C2321F", color: "#FFFFFF", fontWeight: 700, fontSize: "0.78rem", cursor: "pointer", fontFamily: "inherit" }}>Stop</button>
        : <button onClick={() => setVoiceMsg("")} aria-label="Dismiss" style={{ width: 36, height: 36, background: "none", border: "none", cursor: "pointer", color: "inherit", fontSize: "1.25rem", lineHeight: 1 }}>×</button>}
    </div>
  ) : null;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="fb-root" style={{ height: "100dvh", display: "flex", flexDirection: "column", background: BG, color: TEXT, fontFamily: "'Manrope',system-ui,sans-serif", overflow: "hidden" }}>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
      {/* Top nav */}
      <nav className="fb-top" style={{ borderBottom: "1px solid rgba(217,181,111,0.18)", padding: "0 1rem", display: "flex", alignItems: "center", gap: "0.6rem", height: 60, background: "#0F2B25", flexShrink: 0, zIndex: 20, overflowX: "auto", paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={() => setSidebarOpen(o => !o)} aria-label="Previous chats" style={{ background: "none", border: "none", color: "#C9D3CE", cursor: "pointer", fontSize: "1.1rem", padding: "4px 8px" }}>☰</button>
        <Link href="/finance" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><img src="/frebook-face.jpg" alt="" aria-hidden="true" width={30} height={30} style={{ width: 30, height: 30, borderRadius: "50%", objectFit: "cover", boxShadow: "0 0 0 2px #5DCAA5" }} /><FreBookWordmark size={23} dark /><span className="fb-tag" style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontStyle: "italic", fontSize: "0.85rem", color: "#D9B56F" }}>Chat in. Books out.</span></Link>
                <Link href="/finance/select-business" title="Switch business" className="fb-bizpill" style={{ marginLeft: 10, fontSize: "0.78rem", fontWeight: 700, color: "#E7ECE9", border: "1px solid rgba(217,181,111,0.3)", background: "rgba(255,255,255,0.04)", padding: "6px 12px", borderRadius: 999, whiteSpace: "nowrap", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{bizName}</span> <span aria-hidden="true" style={{ color: "#D9B56F", flexShrink: 0 }}>⇄</span></Link>
        {/* Tally status + auto-push */}
        <div className="fb-tallybox" style={{ marginLeft: 6, display: "flex", alignItems: "center", gap: 0, border: "1px solid rgba(217,181,111,0.3)", background: "rgba(255,255,255,0.04)", borderRadius: 999, height: 32, flexShrink: 0, overflow: "hidden" }}>
          <Link href="/finance/tally?redirect=/finance/chat-book" title={tally.status === "connected" ? (tally.company ? `Connected to Tally company "${tally.company}"` : tally.companies.length ? "Tally is open — choose which company to push into" : tally.message || "Tally is running but no company is open — open your company in Tally") : "Connect Tally"}
            style={{ display: "flex", alignItems: "center", gap: 7, padding: "0 12px", height: "100%", textDecoration: "none", fontSize: "0.78rem", fontWeight: 700, color: "#E7ECE9", whiteSpace: "nowrap" }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: tally.status === "connected" ? "#3DDC97" : tally.status === "connecting" ? "#D9B56F" : "#8A968F", boxShadow: tally.status === "connected" ? "0 0 0 3px rgba(61,220,151,0.18)" : "none" }} />
            {(() => { const l = tallyLabel(tally); const [a, ...b] = l.split(" · "); return <>{a}{b.length ? <> · <span style={{ color: tally.status === "connected" && tally.company ? "#D9B56F" : "#F0A792", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}>{b.join(" · ")}</span></> : null}</>; })()}
          </Link>
          {tally.status === "connected" && tally.company && (
            <button onClick={toggleAutoPush} role="switch" aria-checked={autoPush}
              title={autoPush ? "Every entry you post is sent to Tally straight away. Click to turn off." : "Turn on to send every posted entry to Tally straight away."}
              style={{ display: "flex", alignItems: "center", gap: 7, height: "100%", padding: "0 12px 0 10px", border: "none", borderLeft: "1px solid rgba(217,181,111,0.25)", background: autoPush ? "rgba(61,220,151,0.12)" : "transparent", color: autoPush ? "#3DDC97" : "#C9D3CE", cursor: "pointer", fontFamily: "inherit", fontSize: "0.76rem", fontWeight: 800, whiteSpace: "nowrap" }}>
              <span aria-hidden="true" style={{ width: 26, height: 15, borderRadius: 999, background: autoPush ? "#3DDC97" : "rgba(255,255,255,0.22)", position: "relative", transition: "background .15s" }}>
                <span style={{ position: "absolute", top: 2, left: autoPush ? 13 : 2, width: 11, height: 11, borderRadius: 999, background: autoPush ? "#0F2B25" : "#FFFFFF", transition: "left .15s" }} />
              </span>
              Auto-push {autoPush ? "on" : "off"}
            </button>
          )}
        </div>
        {/* The business you're working in, in the middle of the bar */}
        <div className="fb-bizname" title={bizName} style={{ flex: 1, minWidth: 0, textAlign: "center", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "1.15rem", fontWeight: 700, color: "#F4EFE4", letterSpacing: "0.02em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", padding: "0 12px" }}>{bizName}</div>
        <div className="fb-spacer" aria-hidden="true" style={{ flex: 1, display: "none" }} />
        {/* Keep the bar on one line: the tagline and the middle business name give way first (the name is in the pill already) */}
        <style>{`.fb-tag{white-space:nowrap}
          @media (max-width: 1750px) { .fb-tag { display: none !important; } }
          @media (max-width: 1600px) { .fb-bizname { display: none !important; } .fb-spacer { display: block !important; } }
          @media (max-width: 1350px) { .fb-toplink { padding: 6px 7px !important; } }`}</style>
        <InstallApp />
        {[
          { href: "/finance/journals", label: "Journal" },
          { href: "/finance/ledger", label: "Ledger" },
          { href: "/finance/reports?tab=trial_balance", label: "TB" },
          { href: "/finance/reports?tab=profit_loss", label: "P&L" },
          { href: "/finance/reports?tab=balance_sheet", label: "BS" },
          { href: "/finance/audit", label: "Analysis" },
        ].map(l => (
          <Link key={l.label} href={l.href} className="fb-toplink" style={{ fontSize: "0.82rem", fontWeight: 600, color: "#E7ECE9", textDecoration: "none", padding: "6px 10px", borderRadius: 8, whiteSpace: "nowrap" }}>{l.label}</Link>
        ))}
      </nav>

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>

        {/* Sidebar */}
        {sidebarOpen && (
          <aside className="fb-hist" style={{ width: 232, borderRight: `1px solid ${BORDER}`, background: SIDEBAR, display: "flex", flexDirection: "column", flexShrink: 0, overflow: "hidden" }}>
            <div style={{ padding: "0.75rem" }}>
              <button onClick={newChat} style={{ width: "100%", background: GOLD, color: "#F5F6FA", border: "none", padding: "8px 0", borderRadius: 9, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                ✦ New Chat
              </button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: "0 0.5rem 0.5rem" }}>
              {sessions.length === 0 && <div style={{ fontSize: "0.75rem", color: MUTED, padding: "0.5rem 0.5rem" }}>No sessions yet</div>}
              {sessions.map(s => (
                <button key={s.id} onClick={() => loadSession(s.id)} style={{ width: "100%", textAlign: "left", background: currentSession === s.id ? "rgba(35,42,99,0.1)" : "transparent", border: `1px solid ${currentSession === s.id ? "rgba(35,42,99,0.25)" : "transparent"}`, color: currentSession === s.id ? GOLD : TEXT, padding: "7px 8px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: "0.76rem", marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {s.title || "Untitled session"}
                </button>
              ))}
            </div>
            <div style={{ padding: "0.5rem 0.75rem", borderTop: `1px solid ${BORDER}`, fontSize: "0.75rem", color: MUTED }}>
              Nothing posts until you confirm it.
            </div>
            <div style={{ padding: "0.5rem 0.75rem 0.75rem", display: "flex", flexDirection: "column", gap: 6 }}>
              <Link href="/finance/select-business" style={{ fontSize: "0.78rem", fontWeight: 700, color: TEXT, textDecoration: "none" }}>⇄ Switch business</Link>
              <button onClick={async () => { if (!window.confirm("Sign out of FreBook on this device?")) return; await supabase.auth.signOut(); window.location.href = "/login"; }}
                style={{ textAlign: "left", background: "none", border: "none", padding: 0, fontSize: "0.78rem", fontWeight: 700, color: "#B4321F", cursor: "pointer", fontFamily: "inherit" }}>↪ Sign out</button>
            </div>
      <style>{`
        .fb-hist{background:linear-gradient(180deg,#123A31 0%,#0D2A23 100%) !important;border-right:1px solid rgba(217,181,111,.14) !important;color:#E9E2D2}
        .fb-hist > div:first-child{padding:14px 12px 10px !important}
        .fb-hist > div:first-child button{background:#D9B56F !important;color:#0B1F1A !important;height:40px;padding:0 !important;border-radius:12px !important;font-size:.88rem !important;box-shadow:0 10px 22px -14px rgba(217,181,111,.8)}
        .fb-hist > div:first-child button:hover{background:#E6C687 !important}
        .fb-hist > div:nth-child(2){padding:2px 8px 8px !important}
        .fb-hist > div:nth-child(2)::before{content:"Recent chats";display:block;padding:6px 8px 8px;font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:rgba(217,181,111,.75)}
        .fb-hist > div:nth-child(2) > button{color:#DCE6E1 !important;background:transparent !important;border:1px solid transparent !important;border-radius:10px !important;padding:9px 10px !important;font-size:.82rem !important;line-height:1.3;margin-bottom:2px !important;transition:background .15s}
        .fb-hist > div:nth-child(2) > button:hover{background:rgba(255,255,255,.06) !important}
        .fb-hist > div:nth-child(2) > button[style*="rgba(35, 42, 99"]{background:rgba(217,181,111,.14) !important;border-color:rgba(217,181,111,.35) !important;color:#F6E7C4 !important}
        .fb-hist > div:nth-child(2) > div{color:rgba(220,230,225,.6) !important}
        .fb-hist > div:nth-child(3){border-top:1px solid rgba(255,255,255,.08) !important;color:rgba(220,230,225,.6) !important;font-size:.74rem !important;padding:10px 14px 6px !important}
        .fb-hist > div:nth-child(4){padding:4px 14px 14px !important;gap:8px !important}
        .fb-hist > div:nth-child(4) a{color:#E9E2D2 !important}
        .fb-hist > div:nth-child(4) button{color:#F0A792 !important}
      `}</style>
          </aside>
        )}

        {/* Command Desk — clean start screen until the first message */}
        {!resumed && !messages.some(m => m.role !== "system" && !restoredIds.current.has(m.id)) && !loading && rowQueue.length === 0 ? (
          <div className="fb-desk" style={{ flex: 1, minWidth: 0, overflowY: "auto", background: "#F6F1E7" }}>
            {openDrafts > 0 && (
              <div role="status" style={{ background: "#FFF4DB", color: "#8A5A00", padding: "10px clamp(16px, 4vw, 48px)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: "0.88rem", fontWeight: 600 }}>
                <span>📝 {openDrafts} unposted draft{openDrafts === 1 ? "" : "s"} from your last visit — post or cancel {openDrafts === 1 ? "it" : "them"}.</span>
                <button onClick={() => setResumed(true)} style={{ marginLeft: "auto", height: 32, padding: "0 16px", borderRadius: 999, border: "none", background: "#0B1F1A", color: "#FFFFFF", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Open draft{openDrafts === 1 ? "" : "s"} →</button>
              </div>
            )}
            {/* Night desk: centred greeting, the composer, books at a glance and what needs you */}
            <section className="fb-night" style={{ background: "#0B1F1A", color: "#F6F1E7", padding: "clamp(28px, 5vw, 60px) clamp(16px, 4vw, 48px) clamp(32px, 5vw, 64px)" }}>
              <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
                <img src="/frebook-avatar.jpg" alt="FreBook, your virtual accountant" width={112} height={112} className="fb-hero-av" style={{ width: 112, height: 112, borderRadius: "50%", objectFit: "cover", objectPosition: "50% 22%", boxShadow: "0 0 0 3px #0B1F1A, 0 0 0 5px #5DCAA5, 0 0 40px 6px rgba(93,202,165,0.35)" }} />
                <div className="fb-date" style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 12, fontWeight: 700, letterSpacing: "0.3em", textTransform: "uppercase", color: "#D9B56F", whiteSpace: "nowrap" }}>
                  <span aria-hidden="true" className="fb-dline" style={{ width: 40, height: 1, background: "#D9B56F" }} />
                  <span className="fb-dlong">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", " ·")}</span>
                  <span className="fb-dshort">{new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).replace(",", " ·")}</span>
                  <span aria-hidden="true" className="fb-dline" style={{ width: 40, height: 1, background: "#D9B56F" }} />
                </div>
                <h1 className="fb-h1" style={{ margin: 0, fontFamily: SERIF_F, fontWeight: 400, lineHeight: 1.05, color: "#F6F1E7", fontSize: "clamp(2.4rem, 5.6vw, 4.4rem)", textWrap: "balance" }}>
                  {(() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; })()}.<br />
                  <span style={{ fontStyle: "italic", color: "#D9B56F" }}>What happened today?</span>
                </h1>
                <div style={{ fontSize: "0.95rem", color: "#B9C7C1" }}>{bizName}{tally.status === "connected" ? " · synced from Tally" : ""}</div>

                {/* Composer card */}
                <div style={{ width: "min(940px, 100%)", marginTop: 22, background: "#F6F1E7", borderRadius: 26, padding: 8, boxShadow: "0 30px 70px -30px rgba(0,0,0,0.8)", color: "#10241F", textAlign: "left" }}>
                  <div style={{ border: "1px solid #E4D9C2", borderRadius: 20, padding: "16px 18px 18px", background: "#F8F3E9" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div role="tablist" style={{ display: "flex", gap: 2, background: "#EADFC8", borderRadius: 999, padding: 4 }}>
                        {(["Record", "Ask"] as const).map(m => {
                          const on = (m === "Ask") === /^(how|what|who|which|show|list|why|when)\b|\?$/i.test(input.trim());
                          return (
                            <button key={m} role="tab" aria-selected={on} onClick={() => { if (m === "Ask" && !input) setInput("What's my cash today?"); if (m === "Record" && on === false && /\?$/.test(input.trim())) setInput(""); inputRef.current?.focus(); }} style={{ height: 34, padding: "0 18px", borderRadius: 999, border: "none", cursor: "pointer", fontWeight: 800, fontSize: "0.84rem", background: on ? "#0B1F1A" : "transparent", color: on ? "#FFFFFF" : "#4D5B56", fontFamily: "inherit" }}>{m}</button>
                          );
                        })}
                      </div>
                      <span className="fb-more" style={{ marginLeft: "auto", fontSize: "0.78rem", color: "#5E6B66" }}>Nothing posts until you confirm</span>
                    </div>
                    <textarea
                      ref={inputRef}
                      value={input}
                      onChange={e => setInput(e.target.value)}
                      onKeyDown={handleKey}
                      autoFocus
                      aria-label="Describe a transaction or ask a question"
                      placeholder={ex("Paid office rent ₹25,000 from the bank — or ask: how much do customers owe me?")}
                      rows={3}
                      style={{ width: "100%", boxSizing: "border-box", background: "transparent", border: "none", padding: "16px 2px 10px", color: "#10241F", fontSize: "1.3rem", fontFamily: SERIF_F, outline: "none", resize: "none", lineHeight: 1.5 }}
                    />
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input ref={fileRef} type="file" accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.csv,.txt" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
                      {[
                        { t: "Attach bill, invoice, statement, Excel or photo", d: "M21 11.5l-8.6 8.6a5 5 0 01-7.1-7.1l8.6-8.6a3.5 3.5 0 015 5l-8.6 8.6a2 2 0 01-2.8-2.8l7.9-7.9", run: () => fileRef.current?.click() },
                        { t: "Snap a bill with your camera", d: "M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7", run: () => cameraRef.current?.click() },
                        { t: listening ? "Stop voice input" : "Voice input", d: listening ? "M7 7h10v10H7z" : "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3", run: toggleVoice },
                      ].map(b => (
                        <button key={b.t} onClick={b.run} title={b.t} aria-label={b.t} className="fb-round" style={{ width: 44, height: 44, borderRadius: "50%", border: "1px solid #E0D6C1", background: listening && b.t.startsWith("Stop") ? "#FDECEA" : "#FFFFFF", color: listening && b.t.startsWith("Stop") ? "#C2321F" : "#2E3B36", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={b.d} /></svg>
                        </button>
                      ))}
                      <button onClick={() => sendMessage(input)} disabled={!input.trim()} style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, background: "#0B1F1A", border: "none", color: "#FFFFFF", padding: "0 8px 0 24px", height: 50, borderRadius: 999, cursor: input.trim() ? "pointer" : "default", fontWeight: 800, fontSize: "0.98rem", fontFamily: "inherit", opacity: input.trim() ? 1 : 0.7 }}>
                        {/^(how|what|who|which|show|list|why|when)\b|\?$/i.test(input.trim()) ? "Ask" : "Draft entry"} <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: "50%", background: "#D9B56F", color: "#0B1F1A", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>→</span>
                      </button>
                    </div>
                    {voiceBar && <div style={{ paddingTop: 10 }}>{voiceBar}</div>}
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 6 }}>
                  {["Received ₹1.2L from a customer", "Paid salaries for last month", "Bought stationery ₹1,800 in cash"].map(ex).map(t => (
                    <button key={t} className="fb-nchip" onClick={() => { setInput(t); inputRef.current?.focus(); }} style={{ height: 36, padding: "0 16px", borderRadius: 999, border: "1px solid #2C4A41", background: "#10302A", color: "#E7ECE9", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t}</button>
                  ))}
                </div>

                <details className="fb-many" open={tplOpen || undefined} style={{ width: "min(940px, 100%)", textAlign: "left", marginTop: 4 }}>
                  <summary className="fb-many-sum" style={{ cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", gap: 14, margin: "0 auto", width: "fit-content", maxWidth: "100%", padding: "12px 22px 12px 12px", borderRadius: 999, background: "linear-gradient(135deg,#F3D9A2,#E9C27A)", color: "#10241F", boxShadow: "0 16px 32px -18px rgba(233,194,122,0.9)" }}>
                    <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 999, background: "#0F2B25", color: "#E9C27A", display: "grid", placeItems: "center", flex: "none" }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v16H4zM4 10h16M10 4v16" /></svg>
                    </span>
                    <span style={{ display: "flex", flexDirection: "column", textAlign: "left" }}>
                      <b style={{ fontSize: "0.98rem" }}>Many entries at once — download the Excel template</b>
                      <span style={{ fontSize: "0.76rem", opacity: 0.8 }}>Journal · Receipts & payments · bank statement · Smart Inbox{pendingDrafts.length ? ` · ${pendingDrafts.length} unfinished import${pendingDrafts.length > 1 ? "s" : ""}` : ""}</span>
                    </span>
                    <span aria-hidden="true" style={{ fontSize: 18, fontWeight: 800 }}>▾</span>
                  </summary>
                  <div style={{ marginTop: 12, background: "#F6F1E7", borderRadius: 18, color: "#10241F" }}>
                  {/* Quick start: many entries at once (Excel templates) and the other ways in */}
                  <div className="fb-quick" style={{ borderTop: "1px solid #E7DDC8", padding: "14px 14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
                    <input ref={stmtRef} type="file" accept=".pdf,.xlsx,.xls,.csv" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) setStatementFile(f); e.target.value = ""; }} />
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.12em", color: "#8A6420" }}>MANY ENTRIES AT ONCE</span>
                      <span style={{ fontSize: "0.75rem", color: "#5E6B66" }}>Fill in Excel → attach with 📎 → review → post</span>
                    </div>
                    {/* Templates in three groups — each a column with a coloured header, each template one row with its download */}
                    <div className="tpl-groups">
                      {([
                        { title: "Journal & cash", tag: "Any entry", tone: "#0F2B25", tint: "#E8F2EC", icon: "M4 5h16M4 10h16M4 15h10M4 20h7", items: [
                          ["Journal entries", "One row per ledger · Dr / Cr", downloadTemplate],
                          ["Receipts & payments", "Cash or bank in / out · one row each", downloadCashBankTemplate],
                        ] },
                        { title: "Sales", tag: "GSTR-1 ready", tone: "#865C1B", tint: "#FBF0D9", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", items: [
                          ["Invoice-wise", "One row per invoice · taxable + GST %", () => downloadTradeTemplate("sales", false)],
                          ["Item-wise", "One row per item · qty, rate, HSN", () => downloadTradeTemplate("sales", true)],
                        ] },
                        { title: "Purchases", tag: "ITC ready", tone: "#2F5E8C", tint: "#E7EEF7", icon: "M5 7h14l-1.5 12h-11zM9 7a3 3 0 016 0", items: [
                          ["Invoice-wise", "One row per bill · taxable + GST %", () => downloadTradeTemplate("purchase", false)],
                          ["Item-wise", "One row per item · qty, rate, HSN", () => downloadTradeTemplate("purchase", true)],
                        ] },
                      ] as const).map(g => (
                        <section key={g.title} className="tpl-card" style={{ ["--tone" as string]: g.tone, ["--tint" as string]: g.tint }}>
                          <header className="tpl-head">
                            <span className="tpl-ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={g.icon} /></svg></span>
                            <span className="tpl-title">{g.title}</span>
                            <span className="tpl-tag">{g.tag}</span>
                          </header>
                          {g.items.map(([label, sub, fn]) => (
                            <button key={label} type="button" className="tpl-row" onClick={() => void fn()} title={`Download the ${g.title} — ${label} template (Excel)`}>
                              <span className="tpl-txt"><b>{label}</b><small>{sub}</small></span>
                              <span className="tpl-dl" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Excel</span>
                            </button>
                          ))}
                        </section>
                      ))}
                    </div>
                    <style>{`
                      .tpl-groups{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
                      @media (max-width:900px){.tpl-groups{grid-template-columns:minmax(0,1fr)}}
                      .tpl-card{display:flex;flex-direction:column;border-radius:18px;background:#FFFFFF;border:1px solid #E6DCC6;overflow:hidden;box-shadow:0 10px 24px -22px rgba(15,43,37,.6)}
                      .tpl-head{display:flex;align-items:center;gap:10px;padding:12px 14px;background:linear-gradient(180deg,var(--tint),#FFFFFF);border-bottom:1px solid #EFE7D6}
                      .tpl-ic{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;background:var(--tone);color:#FFFFFF;flex-shrink:0}
                      .tpl-title{flex:1;font-family:'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif;font-size:1.05rem;font-weight:700;color:#10241F}
                      .tpl-tag{font-size: 0.75rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:var(--tint);color:var(--tone);white-space:nowrap}
                      .tpl-row{display:flex;align-items:center;gap:12px;width:100%;padding:11px 14px;border:none;border-top:1px solid #F3EDE0;background:transparent;text-align:left;font-family:inherit;cursor:pointer;transition:background .15s}
                      .tpl-row:first-of-type{border-top:none}
                      .tpl-row:hover,.tpl-row:focus-visible{background:#FBF7EE;outline:none}
                      .tpl-txt{flex:1;min-width:0}
                      .tpl-txt b{display:block;font-size:.9rem;color:#10241F}
                      .tpl-txt small{display:block;font-size: 0.75rem;color:#5E6B66;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
                      .tpl-dl{flex-shrink:0;display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 12px;border-radius:999px;background:var(--tone);color:#FFFFFF;font-size: 0.75rem;font-weight:800;transition:transform .15s,box-shadow .15s}
                      .tpl-row:hover .tpl-dl{transform:translateY(-1px);box-shadow:0 6px 14px -8px var(--tone)}
                      @media (prefers-reduced-motion:reduce){.tpl-row,.tpl-dl{transition:none}.tpl-row:hover .tpl-dl{transform:none}}
                    `}</style>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.12em", color: "#8A6420", marginRight: 2 }}>OR</span>
                      {([
                        ["🏦", "Bank statement", "PDF or Excel — every row, ready to book", () => stmtRef.current?.click()],
                        ["📷", "Snap a bill", "Photo → purchase entry", () => cameraRef.current?.click()],
                        ["📥", "Smart Inbox", "Drop a whole folder of bills", () => router.push("/finance/inbox")],
                      ] as const).map(([ic, label, tip, run]) => (
                        <button key={label} onClick={run} title={tip} className="fb-qchip"
                          style={{ height: 34, padding: "0 13px", borderRadius: 999, border: "1px solid #E0D6C1", background: "#FFFDF8", color: "#2E3B36", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span aria-hidden="true">{ic}</span>{label}
                        </button>
                      ))}
                      {pendingDrafts.length > 0 && (
                        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", borderRadius: 999, background: "#FFF4DB", color: "#8A5A00", fontSize: "0.75rem", fontWeight: 800 }}>📝 {pendingDrafts.length} unfinished import{pendingDrafts.length > 1 ? "s" : ""} — see above</span>
                      )}
                    </div>
                  </div>
                  </div>
                </details>
              </div>

              {/* Your books, one tap away */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "10px 0" }}>
                <span style={{ fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.12em", color: "#8A6420", marginRight: 2 }}>OPEN</span>
                {([["/finance/books", "Books", "M4 5a2 2 0 012-2h5v18H6a2 2 0 01-2-2zM13 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5z"], ["/finance/journals", "Journal", "M6 3h12v18H6zM9 8h6M9 12h6M9 16h4"], ["/finance/reports?tab=balance_sheet", "Financial Statements", "M4 20V10M10 20V4M16 20v-7M22 20H2"]] as const).map(([href, label, d]) => (
                  <Link key={href} href={href} className="fb-qchip"
                    style={{ height: 34, padding: "0 14px", borderRadius: 999, border: "1px solid #0F2B25", background: "#0F2B25", color: "#FFFFFF", fontSize: "0.8rem", fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#E9C27A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>{label}
                  </Link>
                ))}
              </div>

              {/* Books at a glance */}
              <div style={{ maxWidth: 1180, margin: "clamp(40px, 6vw, 72px) auto 0", display: "flex", flexDirection: "column", gap: 22 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                  <span aria-hidden="true" style={{ flex: 1, height: 1, background: "#24403A" }} />
                  <h2 style={{ margin: 0, fontFamily: SERIF_F, fontWeight: 400, fontSize: "clamp(1.4rem, 2.6vw, 1.9rem)", color: "#F6F1E7", display: "flex", alignItems: "center", gap: 14 }}><span aria-hidden="true" style={{ color: "#D9B56F", fontSize: 12 }}>◆</span>Books at a glance<span aria-hidden="true" style={{ color: "#D9B56F", fontSize: 12 }}>◆</span></h2>
                  <span aria-hidden="true" style={{ flex: 1, height: 1, background: "#24403A" }} />
                </div>
                {(() => {
                  const n = (v: number | undefined) => v == null ? "—" : (() => { const s = Math.round(Math.abs(v)).toLocaleString("en-IN"); return v < 0 ? `(${s})` : s; })();
                  const d = deskDash;
                  const neg = "#F3A58F";
                  const darkCard: React.CSSProperties = { background: "#10241F", border: "1px solid #24403A", borderRadius: 24, padding: "26px 26px 24px", display: "flex", flexDirection: "column", gap: 14, minWidth: 0, textDecoration: "none", color: "#F6F1E7" };
                  const label: React.CSSProperties = { fontSize: 12, fontWeight: 700, letterSpacing: "0.22em", textTransform: "uppercase" };
                  const big: React.CSSProperties = { fontFamily: SERIF_F, fontSize: "clamp(2rem, 3.6vw, 3rem)", lineHeight: 1.05, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" };
                  const fit = (txt: string, rem: number, vw: number) => { const k = Math.min(1, 9 / Math.max(9, txt.length)); return `clamp(1.4rem, ${(vw * k).toFixed(2)}vw, ${(rem * k).toFixed(2)}rem)`; };
                  const profitTxt = d ? `${(d.profit ?? 0) < 0 ? "(" : ""}₹${Math.round(Math.abs(d.profit ?? 0)).toLocaleString("en-IN")}${(d.profit ?? 0) < 0 ? ")" : ""}` : "—";
                  return (
                    <>
                      <div className="fb-glance" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 18 }}>
                        <Link href="/finance/reports?tab=profit_loss" style={{ ...darkCard, background: "#D9B96F", border: "none", color: "#10241F" }}>
                          <span style={label}>{(d?.profit ?? 0) < 0 ? "Net loss" : "Net profit"} · {d?.period.label ?? "This year"}</span>
                          <span style={{ ...big, fontSize: fit(profitTxt, 3.8, 4.6) }}>{profitTxt}</span>
                          <span style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", borderTop: "1px solid rgba(16,36,31,0.18)", paddingTop: 12, fontSize: "0.88rem" }}><span>Income {n(d?.revenue)}</span><span>Expenses {n(d?.expenses)}</span></span>
                        </Link>
                        <Link href="/finance/banking" style={darkCard}>
                          <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}><span style={{ ...label, color: "#B9C7C1" }}>Cash &amp; bank</span>{(d?.cash ?? 0) < 0 && <span style={{ fontSize: 12, fontWeight: 800, padding: "3px 10px", borderRadius: 999, background: neg, color: "#3A120A" }}>Overdrawn</span>}</span>
                          <span style={{ ...big, fontSize: fit(String(n(d?.cash)), 3, 3.6), color: (d?.cash ?? 0) < 0 ? neg : "#F6F1E7", margin: "auto 0" }}>{n(d?.cash)}</span>
                          <span style={{ fontSize: "0.88rem", color: "#D9B56F", fontWeight: 600 }}>Check bank balances →</span>
                        </Link>
                        <div style={{ ...darkCard, gap: 0 }}>
                          <Link href="/finance/receivables" style={{ display: "flex", flexDirection: "column", gap: 8, color: "inherit", textDecoration: "none", paddingBottom: 16, borderBottom: "1px solid #24403A" }}>
                            <span style={{ ...label, color: "#B9C7C1" }}>Receivables</span>
                            <span style={{ ...big, fontSize: "clamp(1.5rem, 2.6vw, 2.1rem)", color: (d?.receivables ?? 0) < 0 ? neg : "#F6F1E7" }}>{n(d?.receivables)}</span>
                          </Link>
                          <Link href="/finance/payables" style={{ display: "flex", flexDirection: "column", gap: 8, color: "inherit", textDecoration: "none", paddingTop: 16 }}>
                            <span style={{ ...label, color: "#B9C7C1" }}>Payables</span>
                            <span style={{ ...big, fontSize: "clamp(1.5rem, 2.6vw, 2.1rem)", color: (d?.payables ?? 0) < 0 ? neg : "#F6F1E7" }}>{n(d?.payables)}</span>
                          </Link>
                        </div>
                      </div>
                      <div style={{ textAlign: "right", fontSize: "0.8rem", color: "#8FA39B", marginTop: -8 }}>Amounts in ₹ · (brackets) = negative</div>

                      {(d?.alerts?.length ?? 0) > 0 && (
                        <section aria-labelledby="fb-needs" style={{ background: "#F6F1E7", color: "#10241F", borderRadius: 26, padding: "clamp(20px, 3vw, 32px)", marginTop: 18 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingBottom: 14, borderBottom: "1px solid #E4D9C2" }}>
                            <h2 id="fb-needs" style={{ margin: 0, fontFamily: SERIF_F, fontWeight: 400, fontSize: "clamp(1.4rem, 2.4vw, 1.8rem)" }}>Needs you today</h2>
                            {d!.alerts.length > 2 && <button onClick={() => setAllNeeds(v => !v)} style={{ height: 36, padding: "0 16px", borderRadius: 999, border: "1px solid #10241F", background: "transparent", fontWeight: 700, fontSize: "0.85rem", cursor: "pointer", fontFamily: "inherit", color: "#10241F" }}>{allNeeds ? "Show fewer" : `View all ${d!.alerts.length}`}</button>}
                          </div>
                          {(allNeeds ? d!.alerts : d!.alerts.slice(0, 2)).map((a, i) => (
                            <div key={i} style={{ display: "grid", gridTemplateColumns: "56px minmax(0,1fr) auto", gap: 12, alignItems: "center", padding: "18px 0", borderBottom: i < (allNeeds ? d!.alerts.length : Math.min(2, d!.alerts.length)) - 1 ? "1px solid #E4D9C2" : "none" }}>
                              <span aria-hidden="true" style={{ fontFamily: SERIF_F, fontSize: "1.9rem", color: "#865C1B" }}>{["I", "II", "III", "IV", "V", "VI", "VII", "VIII"][i] ?? i + 1}</span>
                              <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                                <span style={{ fontWeight: 700, fontSize: "0.98rem", lineHeight: 1.45 }}>{a.text.split(/(?<=[.—])\s+/)[0].replace(/[.—]$/, "")}</span>
                                <span style={{ fontSize: "0.86rem", color: "#5E6B66" }}>{a.text.split(/(?<=[.—])\s+/).slice(1).join(" ")}</span>
                              </span>
                              <Link href={a.href} style={{ height: 42, padding: "0 20px", borderRadius: 999, background: "#0B1F1A", color: "#FFFFFF", fontWeight: 800, fontSize: "0.88rem", textDecoration: "none", display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }}>{a.action}</Link>
                            </div>
                          ))}
                        </section>
                      )}
                    </>
                  );
                })()}
              </div>
            </section>

            <div style={{ maxWidth: 1180, margin: "0 auto", padding: "clamp(28px, 5vw, 56px) clamp(16px, 4vw, 48px)", display: "flex", flexDirection: "column", gap: 48 }}>
              {snapHint && <button onClick={() => { setSnapHint(false); cameraRef.current?.click(); }} style={{ height: 64, borderRadius: 16, border: "none", background: "#0F2B25", color: "#FFFFFF", fontSize: "1.05rem", fontWeight: 800, cursor: "pointer" }}>📷 Open camera to snap a bill</button>}

              {/* Record */}
              <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.16em", color: "#8A6420" }}>RECORD</div>
                    <h2 style={{ margin: "6px 0 0", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "clamp(1.5rem, 3vw, 2.1rem)", fontWeight: 700, color: "#10241F" }}>Start an entry in one tap</h2>
                  </div>
                  <Link href="/finance/sales/new" style={{ color: "#8A6420", fontWeight: 800, fontSize: "0.9rem", textDecoration: "none" }}>All voucher types →</Link>
                </div>
                <div className="fb-tiles6" style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0,1fr))", gap: 14 }}>
                  {[
                    { label: "Money paid", sub: "Rent, salary, supplier", d: "M7 17L17 7M9 7h8v8", run: () => { setInput("Paid "); inputRef.current?.focus(); } },
                    { label: "Money received", sub: "Customer, loan, capital", d: "M17 7L7 17M15 17H7V9", run: () => { setInput("Received "); inputRef.current?.focus(); } },
                    { label: "Snap a bill", sub: "Photo to purchase entry", d: "M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M8 9h8M8 12h8M8 15h5", run: () => cameraRef.current?.click() },
                    { label: "Sales invoice", sub: "Raise with GST", d: "M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4", run: () => router.push("/finance/sales/new") },
                    { label: "Purchase bill", sub: "Supplier bill, ITC", d: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9", run: () => router.push("/finance/purchases/new") },
                    { label: "Bank transfer", sub: "Contra entry", d: "M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4", run: () => { setInput("Transferred "); inputRef.current?.focus(); } },
                  ].map(t => (
                    <button key={t.label} onClick={t.run} className="fb-tile" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14, textAlign: "left", background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: 18, padding: "20px 18px 22px", color: "#10241F", cursor: "pointer", fontFamily: "inherit", minHeight: 170 }}>
                      <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: "50%", background: "#0F2B25", color: "#D9B56F", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ fontSize: "1rem", fontWeight: 700 }}>{t.label}</span>
                        <span style={{ fontSize: "0.8rem", color: "#5E6B66", lineHeight: 1.4 }}>{t.sub}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Ask */}
              <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.16em", color: "#8A6420" }}>ASK YOUR BOOKS</div>
                  <h2 style={{ margin: "6px 0 0", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "clamp(1.5rem, 3vw, 2.1rem)", fontWeight: 700, color: "#10241F" }}>Answers with the ledgers behind them</h2>
                </div>
                <div className="fb-ask" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 14 }}>
                  {[
                    { label: "Who owes me?", sub: "Receivables by age", q: "How much am I owed?", d: "M9 11a3 3 0 100-6 3 3 0 000 6zM3 20a6 6 0 0112 0M17 14a3 3 0 100 6 3 3 0 000-6z" },
                    { label: "Profit this month", sub: "Versus last month", q: "Profit this month vs last month", d: "M4 17l6-6 4 4 6-8M14 7h6v6" },
                    { label: "Biggest expenses", sub: "Top heads this month", q: "Biggest expenses this month", d: "M12 3a9 9 0 109 9h-9zM14 3.3A9 9 0 0120.7 10H14z" },
                    { label: "Cash position", sub: "Cash & bank, today", q: "What's my cash and bank balance today?", d: "M3 7h18v10H3zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6 10v.01M18 14v.01" },
                    { label: "GST payable", sub: "Output tax less ITC", q: "GST payable this month — output tax less input credit", d: "M19 5L5 19M7 9a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z" },
                    { label: "Upcoming dues", sub: "Bills, EMIs, TDS", q: "What payments are due in the next 30 days?", d: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3" },
                  ].map(t => (
                    <button key={t.label} onClick={() => sendMessage(t.q)} className="fb-tile" style={{ display: "flex", alignItems: "center", gap: 16, textAlign: "left", background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: 16, padding: "16px 18px", color: "#10241F", cursor: "pointer", fontFamily: "inherit" }}>
                      <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 12, background: "#F3E8D2", color: "#8A6420", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>
                      </span>
                      <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "1.08rem", fontWeight: 700 }}>{t.label}</span>
                        <span style={{ fontSize: "0.8rem", color: "#5E6B66" }}>{t.sub}</span>
                      </span>
                      <span aria-hidden="true" style={{ color: "#8A6420", fontSize: "1.1rem" }}>→</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Footer strip */}
              <div className="fb-more" style={{ background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: 16, padding: "18px 24px", display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: "1.1rem", fontWeight: 700, color: "#10241F", flex: 1, minWidth: 220 }}>Your books, in conversation.</span>
                <Link href="/finance/whatsapp" style={{ color: "#2E3B36", fontSize: "0.85rem", textDecoration: "none" }}>💬 Entries via WhatsApp</Link>
                <button onClick={downloadTemplate} style={{ background: "none", border: "none", color: "#2E3B36", cursor: "pointer", fontFamily: "inherit", fontSize: "0.85rem", padding: 0 }}>⬇ Journal template</button>
                <button onClick={downloadCashBankTemplate} style={{ background: "none", border: "none", color: "#2E3B36", cursor: "pointer", fontFamily: "inherit", fontSize: "0.85rem", padding: 0 }}>⬇ Receipts &amp; payments template</button>
                {sessions.length > 0 && <button onClick={() => setSidebarOpen(true)} style={{ background: "none", border: "none", color: "#2E3B36", cursor: "pointer", fontFamily: "inherit", fontSize: "0.85rem", padding: 0 }}>🕘 Previous chats ({sessions.length})</button>}
              </div>
            </div>
          </div>
        ) : (
        <div className="fb-conv" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          <div className="fb-chead">
            <div style={{ minWidth: 0 }}>
              <div className="fb-ceye">Conversation</div>
              <h2 className="fb-ctitle">Your books, <i>in their own words</i></h2>
            </div>
            {openDrafts > 0 && (
              <div className="fb-dpill" role="status">
                <span className="dot" aria-hidden="true" />
                <span><b>{openDrafts} unposted draft{openDrafts === 1 ? "" : "s"}</b>: post or cancel {openDrafts === 1 ? "it" : "them"}</span>
                <button onClick={() => { const el = chatRef.current?.querySelector("[data-draft]"); el?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>Review</button>
              </div>
            )}
          </div>
          {openDrafts > 0 && (
            <div role="status" className="fb-banner" style={{ margin: "0.6rem 1.25rem 0", padding: "8px 12px", borderRadius: 10, background: "#FFF4DB", color: "#8A5A00", fontSize: "0.8rem", fontWeight: 600 }}>
              {openDrafts} unposted draft{openDrafts === 1 ? "" : "s"} — post or cancel {openDrafts === 1 ? "it" : "them"}. They're kept on this device if you leave.
            </div>
          )}
          {/* Messages */}
          <div ref={chatRef} className="fb-thread" style={{ flex: 1, overflowY: "auto", background: "#F6F1E7" }}>
            <div style={{ maxWidth: 880, margin: "0 auto", padding: "1.5rem clamp(12px, 3vw, 28px) 2rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
            {/* The intro card is left out of the thread: the chat box on the left already shows the examples */}
            {messages.filter(m => m.id !== "welcome").map(msg => (
              <div key={msg.id} className="fb-msg" data-draft={msg.transaction && msg.status === "pending" ? "1" : undefined}>
                {/* Welcome — a compact intro with tappable examples */}
                {msg.role === "system" && msg.id === "welcome" && (
                  <div style={{ background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: 20, overflow: "hidden", boxShadow: "0 18px 40px -30px rgba(15,43,37,0.5)" }}>
                    <div style={{ background: "#0F2B25", color: "#FFFFFF", padding: "18px 22px", display: "flex", alignItems: "center", gap: 14 }}>
                      <span aria-hidden="true" style={{ width: 42, height: 42, borderRadius: "50%", background: "#D9B56F", color: "#0F2B25", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontWeight: 700, fontSize: "1.2rem", flexShrink: 0 }}>F</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: SERIF, fontSize: "1.25rem", fontWeight: 700 }}>Your bookkeeper for <span style={{ color: "#D9B56F" }}>{bizName}</span></div>
                        <div style={{ fontSize: "0.85rem", color: "#C9D3CE" }}>Say what happened — I&apos;ll draft the entry and wait for your OK.</div>
                      </div>
                    </div>
                    <div className="fb-welcome" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 0 }}>
                      {([["Record", "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", ["Paid office rent ₹25,000 from the bank", "Sold goods to ABC Ltd for ₹1,18,000 incl. 18% GST on credit", "Received ₹50,000 from Rahul against INV-101"]],
                         ["Ask your books", "M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01", ["How much am I owed?", "Expenses above ₹10,000 this month", "GST collected last month"]]] as const).map(([title, d, items], gi) => (
                        <div key={title} style={{ padding: "16px 20px 18px", borderLeft: gi ? "1px solid #EFE8D9" : "none", display: "flex", flexDirection: "column", gap: 10 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8A6420" }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>{title}
                          </div>
                          {items.map(ex).map(t => (
                            <button key={t} onClick={() => { setInput(t); inputRef.current?.focus(); }} className="fb-ex" style={{ textAlign: "left", background: "#FBF8F1", border: "1px solid #EFE8D9", borderRadius: 12, padding: "9px 12px", fontSize: "0.86rem", color: "#10241F", cursor: "pointer", fontFamily: "inherit", lineHeight: 1.4 }}>{t}</button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* User bubble */}
                {msg.role === "user" && /^📎 /.test(msg.text ?? "") && (() => {
                  const name = (msg.text ?? "").replace(/^📎 /, "");
                  const kind = /\.(xlsx|xls|csv)$/i.test(name) ? "Excel sheet" : /\.pdf$/i.test(name) ? "PDF" : /\.(jpe?g|png|webp|heic)$/i.test(name) ? "Photo" : /\.json$/i.test(name) ? "JSON file" : "File";
                  return (
                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <div className="fb-file">
                        <span className="ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16" /></svg></span>
                        <span style={{ minWidth: 0 }}><b>{name}</b><small>{kind}</small></span>
                      </div>
                    </div>
                  );
                })()}
                {msg.role === "user" && !/^📎 /.test(msg.text ?? "") && (
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <div className="fb-ububble" style={{ maxWidth: "min(78%, 560px)", background: "#0F2B25", color: "#FFFFFF", borderRadius: "18px 18px 6px 18px", padding: "11px 16px", fontSize: "0.95rem", lineHeight: 1.55, boxShadow: "0 10px 24px -18px rgba(15,43,37,0.7)", whiteSpace: "pre-wrap", overflowWrap: "break-word", minWidth: 0 }}>
                      {msg.text}
                    </div>
                  </div>
                )}

                {/* Other system notes — a quiet centred pill */}
                {msg.role === "system" && msg.id !== "welcome" && (() => {
                  const t = msg.text ?? "";
                  // A GSTR-2B / 2A saved on the Shelf: a card with the period, and the way to match it
                  const twoB = t.match(/^📚 (GSTR-2[AB])(?: for ([A-Za-z]{3,9} \d{4}))? saved on the Shelf/);
                  if (twoB) return (
                    <div className="fb-ai"><span className="fb-f" aria-hidden="true">F</span>
                      <div className="fb-shelf">
                        <div className="l"><b>{twoB[1].replace("GSTR-", "")}</b><small>{(twoB[2] ?? "").toUpperCase()}</small></div>
                        <div className="r">
                          <div className="fb-ceye" style={{ color: "#865C1B" }}>Saved on the Shelf · GST rack</div>
                          <h3>{twoB[1]}{twoB[2] ? ` for ${twoB[2]}` : ""}</h3>
                          <p>It isn&apos;t a voucher, so nothing was booked. Open ITC vs 2B and press “2B from the Shelf” to match it with your purchase bills.</p>
                          <Link href="/finance/gst/itc" className="fb-dark">Open ITC vs 2B →</Link>
                        </div>
                      </div>
                    </div>
                  );
                  // A sheet read in the chat: a row with what happens next
                  const sheet = t.match(/^📊 (.+?): (.+?)(?: — | – )(.+)$/);
                  if (sheet) return (
                    <div className="fb-ai"><span className="fb-f" aria-hidden="true">F</span>
                      <div className="fb-sheet"><span className="n">{sheet[1]}<small>{sheet[2]}</small></span><span className="tag">● {sheet[3].replace(/\.$/, "").replace(/^opening the /, "Opening ").replace(/^opening /, "Opening ")}</span></div>
                    </div>
                  );
                  return (
                  <div className="fb-note" style={{ display: "flex", justifyContent: "center" }}>
                    <div style={{ maxWidth: "90%", background: "#EFE8D9", borderRadius: 999, padding: "7px 16px", fontSize: "0.82rem", color: "#2E3B36", lineHeight: 1.5, whiteSpace: "pre-wrap", textAlign: "center" }}
                      dangerouslySetInnerHTML={{ __html: (msg.text ?? "").replace(/</g, "&lt;").replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>") }} />
                  </div>
                  );
                })()}

                {/* FreBook explaining its own features */}
                {msg.role === "ai" && msg.help && (
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <img src="/frebook-face.jpg" alt="" aria-hidden="true" className="fb-av" width={32} height={32} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0, boxShadow: "0 0 0 2px #FFFFFF, 0 0 0 3px #9FE1CB" }} />
                    <div style={{ flex: 1, minWidth: 0, maxWidth: 720, background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: "6px 18px 18px 18px", padding: "14px 16px", display: "grid", gap: 12 }}>
                      {(msg.help.length > 3 || msg.help[0]?.title) && <div style={{ fontSize: "0.98rem", color: "#10241F" }}>{msg.help.length > 3 ? "Here's what I can do for you:" : "Here's how:"}</div>}
                      {msg.help.map(h => (
                        <div key={h.title} style={{ display: "grid", gap: 3 }}>
                          {h.title && <div style={{ fontWeight: 700, color: "#0F2B25", fontSize: "0.93rem" }}>{h.title}</div>}
                          <div style={{ color: "#2E3B36", fontSize: "0.9rem", lineHeight: 1.55, whiteSpace: "pre-line" }}>{h.body}</div>
                          {h.href && h.href !== "/finance/chat-book" && <a href={h.href} style={{ color: "#8A6420", fontSize: "0.85rem", fontWeight: 600 }}>Open {h.title} →</a>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Answer from the books */}
                {msg.role === "ai" && msg.answer && (
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <img src="/frebook-face.jpg" alt="" aria-hidden="true" className="fb-av" width={32} height={32} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0, boxShadow: "0 0 0 2px #FFFFFF, 0 0 0 3px #9FE1CB" }} />
                    <div style={{ flex: 1, minWidth: 0 }}><AnswerCard answer={msg.answer} /></div>
                  </div>
                )}

                {/* AI response */}
                {msg.role === "ai" && !msg.answer && !msg.help && (msg.transaction || msg.text) && (
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <img src="/frebook-face.jpg" alt="" aria-hidden="true" className="fb-av" width={32} height={32} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0, boxShadow: "0 0 0 2px #FFFFFF, 0 0 0 3px #9FE1CB" }} />
                    <div style={{ flex: 1, minWidth: 0, maxWidth: 720, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                      {/* Clarification question */}
                      {msg.transaction?.status === "needs_clarification" && (
                        <div style={{ alignSelf: "flex-start", background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: "6px 18px 18px 18px", padding: "12px 16px", boxShadow: "0 10px 24px -20px rgba(15,43,37,0.6)" }}>
                          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "#8A6420", marginBottom: 4 }}>One quick question</div>
                          <div style={{ fontSize: "0.98rem", color: "#10241F", lineHeight: 1.55 }}>{msg.text ?? msg.transaction.needs_clarification[0]}</div>
                        </div>
                      )}

                      {/* A plain reply with no entry */}
                      {!msg.transaction && msg.text && (
                        <div style={{ alignSelf: "flex-start", background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: "6px 18px 18px 18px", padding: "12px 16px", fontSize: "0.98rem", color: "#10241F", lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{msg.text}</div>
                      )}
                      {/* Compliance + smart checks, shown above the entry so they're read before posting */}
                      {msg.transaction && msg.transaction.status === "complete" && msg.status !== "posted" && msg.status !== "cancelled" && (
                        <ReviewChecks bizId={bizId}
                          date={editingMsg === msg.id ? editDate : msg.transaction.transaction_date}
                          lines={(editingMsg === msg.id ? editLines : msg.transaction.lines).map(l => ({ account: l.account, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 }))}
                          onResult={r => setViolations(v => ({ ...v, [msg.id]: r.checks.filter(c => c.tone === "bad").map(c => c.title) }))} />
                      )}
                      {/* Transaction card */}
                      {msg.transaction && msg.transaction.status === "complete" && (
                        <TransactionCard
                          msg={msg}
                          editing={editingMsg === msg.id}
                          editLines={editLines}
                          editDate={editDate}
                          editNarration={editNarration}
                          onEditLines={setEditLines}
                          onEditDate={setEditDate}
                          onEditNarration={setEditNarration}
                          onStartEdit={() => startEdit(msg)}
                          onApplyEdit={() => applyEdit(msg.id)}
                          onCancelEdit={() => setEditingMsg(null)}
                          onConfirm={() => {
                            const tx = editingMsg === msg.id
                              ? { ...msg.transaction!, transaction_date: editDate, narrative: editNarration, lines: editLines }
                              : msg.transaction!;
                            const lastUser = [...messages].reverse().find(m => m.role === "user");
                            const run = () => postTransaction(tx, currentSession, lastUser?.text ?? "", msg.id, pickedHeads[msg.id]);
                            const warnings = postWarnings({ compliance: violations[msg.id], questions: msg.verdict?.questions, duplicate: msg.duplicate });
                            if (warnings.length) { setConfirmPost({ msgId: msg.id, warnings, run }); return; }
                            run();
                          }}
                          onSwapAccount={alt => setMessages(prev => prev.map(m => {
                            if (m.id !== msg.id || !m.transaction) return m;
                            const from = m.transaction.counter_account;
                            return { ...m, status: "edited", transaction: {
                              ...m.transaction, counter_account: alt, account_confidence: 1,
                              alternatives: [...(from ? [from] : []), ...(m.transaction.alternatives ?? []).filter(a => a !== alt)].slice(0, 3),
                              lines: m.transaction.lines.map(l => l.account === from ? { ...l, account: alt, confidence: 1, is_new_account: false } : l),
                              rule: m.transaction.rule && from ? m.transaction.rule.replace(from, alt) : m.transaction.rule,
                            } };
                          }))}
                          onPostWithHeads={heads => postTransaction(msg.transaction!, msg.postArgs?.sessId ?? currentSession, msg.postArgs?.originalMsg ?? "", msg.id, heads)}
                          onCancel={() => setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, status: "cancelled" } : m))}
                          ledgers={ledgers}
                          heads={pickedHeads[msg.id] ?? {}}
                          onPickLine={(i, name, opts) => {
                            if (opts.isNew && opts.head) setPickedHeads(h => ({ ...h, [msg.id]: { ...(h[msg.id] ?? {}), [name]: opts.head! } }));
                            setMessages(prev => prev.map(m => m.id !== msg.id || !m.transaction ? m : { ...m, status: "edited", transaction: {
                              ...m.transaction, lines: m.transaction.lines.map((l, k) => k === i ? { ...l, account: name, confidence: 1, is_new_account: opts.isNew } : l),
                            } }));
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <img src="/frebook-face.jpg" alt="" aria-hidden="true" className="fb-av fb-av-think" width={32} height={32} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0, boxShadow: "0 0 0 2px #FFFFFF, 0 0 0 3px #9FE1CB" }} />
                <div style={{ background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: "6px 18px 18px 18px", padding: "12px 16px", display: "flex", gap: 6, alignItems: "center" }}>
                  {[0, 1, 2].map(i => <span key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: "#C99A4E", display: "inline-block", animation: `bounce 0.9s ease-in-out ${i * 0.15}s infinite` }} />)}
                  <span style={{ fontSize: "0.82rem", color: "#5E6B66", marginLeft: 6 }}>Drafting the entry…</span>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Composer */}
          <div className="fb-composer" style={{ background: "linear-gradient(180deg, rgba(246,241,231,0) 0%, #F6F1E7 28%)", padding: "0.5rem clamp(12px, 3vw, 28px) calc(0.9rem + env(safe-area-inset-bottom))", flexShrink: 0 }}>
            <div style={{ maxWidth: 880, margin: "0 auto", display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="fb-lhead">
              <div className="fb-brand"><span className="fb-f big" aria-hidden="true">F</span><span><b>FreBook</b><small>Chat in · Books out</small></span><span className="fb-ready"><i />AI ready</span></div>
              <div className="fb-ceye fb-newl">New entry</div>
              <h2>What happened <i>today?</i></h2>
              <p>Record a transaction or ask your books in plain words. Nothing posts until you confirm.</p>
            </div>
            {rowQueue.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", background: "#FFFFFF", border: "1px solid #E6DFD0", borderRadius: 12, padding: "0.55rem 0.9rem", fontSize: "0.8rem", color: "#10241F" }}>
                <span style={{ fontWeight: 700 }}>Excel import: {batchTotal - rowQueue.length} of {batchTotal} sent</span>
                {messages[messages.length - 1]?.transaction?.status === "needs_clarification" && <span style={{ color: AMBER }}>Paused — answer the question to continue</span>}
                <button onClick={() => setRowQueue([])} style={{ marginLeft: "auto", background: "none", border: "1px solid #E6DFD0", color: "#5E6B66", borderRadius: 8, padding: "3px 10px", fontSize: "0.75rem", cursor: "pointer", fontFamily: "inherit" }}>Stop</button>
              </div>
            )}
            {/* Suggestions */}
            <div className="fb-chips" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
              {lastBulk && !bulk && (
                <button onClick={() => setBulk(lastBulk)} className="fb-chip" title={`Reopen the review of ${lastBulk.fileName}`}
                  style={{ flexShrink: 0, height: 32, padding: "0 12px", borderRadius: 999, border: "1px solid #C2410C", background: "#FFF1E8", color: "#C2410C", cursor: "pointer", fontFamily: "inherit", fontSize: "0.78rem", fontWeight: 800 }}>
                  ↩ Back to bulk review · {lastBulk.fileName.length > 22 ? lastBulk.fileName.slice(0, 20) + "…" : lastBulk.fileName}
                </button>
              )}
              <button onClick={downloadTemplate} className="fb-chip" style={{ flexShrink: 0, height: 32, padding: "0 12px", borderRadius: 999, border: "1px solid #0F2B25", background: "#0F2B25", color: "#FFFFFF", cursor: "pointer", fontFamily: "inherit", fontSize: "0.78rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg> Journal template
              </button>
              <button onClick={downloadCashBankTemplate} className="fb-chip" style={{ flexShrink: 0, height: 32, padding: "0 12px", borderRadius: 999, border: "1px solid #0F2B25", background: "#0F2B25", color: "#FFFFFF", cursor: "pointer", fontFamily: "inherit", fontSize: "0.78rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg> Receipts &amp; payments template
              </button>
              {["Paid rent ₹25,000 by bank", "Received ₹10,000 cash from customer", "How much am I owed?", "Biggest expenses this year", "Profit this month vs last"].map(ex).map(chip => (
                <button key={chip} onClick={() => { setInput(chip); inputRef.current?.focus(); }} className="fb-chip" style={{ flexShrink: 0, height: 32, padding: "0 12px", borderRadius: 999, border: "1px solid #E0D6C1", background: "#FFFFFF", color: "#2E3B36", cursor: "pointer", fontFamily: "inherit", fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                  {chip}
                </button>
              ))}
            </div>

            {/* Wide screens: a dark entry column on the left (heading, box, quick starts, templates), the conversation on the right */}
            <style>{`
            .fb-lhead,.fb-qs,.fb-tpl2,.fb-chead{display:none}
            .fb-f{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#12352D;color:#E9C27A;font-family:${SERIF_F};font-style:italic;font-weight:700;box-shadow:0 0 0 2px #F6F1E7,0 0 0 3.5px #D9B56F}
            .fb-f.big{width:46px;height:46px;font-size:22px;background:radial-gradient(circle at 35% 30%,#F0D392,#C9A24A);color:#12352D;box-shadow:0 0 0 2px #12352D,0 0 0 3.5px #D9B56F}
            .fb-ai{display:flex;gap:14px;align-items:flex-start}
            .fb-file{display:flex;align-items:center;gap:12px;max-width:min(90%,640px);background:#12352D;color:#FFFFFF;border-radius:20px;padding:12px 18px 12px 12px;box-shadow:0 14px 30px -20px rgba(15,43,37,.8)}
            .fb-file .ic{width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.1);display:grid;place-items:center;color:#E9C27A;flex:none}
            .fb-file b{display:block;font-family:${SERIF_F};font-weight:400;font-size:1.02rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            .fb-file small{font-family:${SERIF_F};font-style:italic;color:#B9C8C2}
            .fb-shelf{flex:1;min-width:0;display:grid;grid-template-columns:140px minmax(0,1fr);border-radius:22px;overflow:hidden;background:#FFFDF8;border:1px solid #EAE1CF;box-shadow:0 18px 40px -30px rgba(15,43,37,.5)}
            .fb-shelf .l{background:#12352D;color:#E9C27A;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:18px 10px}
            .fb-shelf .l b{font-family:${SERIF_F};font-style:italic;font-size:2rem;font-weight:400}.fb-shelf .l small{letter-spacing:.22em;font-size: 0.75rem;color:#C9D3CE}
            .fb-shelf .r{padding:18px 22px;display:flex;flex-direction:column;gap:8px}
            .fb-shelf h3{margin:0;font-family:${SERIF_F};font-weight:400;font-size:1.45rem;color:#10241F}
            .fb-shelf p{margin:0;font-family:${SERIF_F};color:#5E6B66;line-height:1.6}
            .fb-dark{align-self:flex-start;display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 20px;border-radius:999px;background:#12352D;color:#FFFFFF;font-weight:800;text-decoration:none;font-family:${SERIF_F}}
            .fb-sheet{flex:1;min-width:0;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#FFFDF8;border:1px solid #EAE1CF;border-radius:18px;padding:12px 18px}
            .fb-sheet .n{flex:1;min-width:200px;font-family:${SERIF_F};font-size:1.05rem;color:#10241F}.fb-sheet .n small{display:block;color:#5E6B66;font-size:.9rem}
            .fb-sheet .tag{font-family:${SERIF_F};font-size:.88rem;padding:5px 12px;border-radius:999px;background:#F7EBCB;color:#7A5A12}
            .fb-ceye{font-family:${SERIF_F};font-size: 0.75rem;letter-spacing:.32em;text-transform:uppercase;color:#865C1B}
            @media (min-width: 1100px) {
              .fb-conv { display: grid !important; grid-template-columns: minmax(380px, 440px) minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); grid-template-areas: "compose head" "compose banner" "compose thread"; background:#F3EEE5 }
              .fb-conv > .fb-composer { grid-area: compose; background: #0F2B25 !important; overflow-y: auto; padding: 22px !important; display: flex; flex-direction: column; }
              .fb-conv > .fb-composer > div { max-width: none !important; margin: 0 !important; gap: 18px !important; display: flex; flex-direction: column !important; border:1px solid rgba(217,181,111,.22); border-radius:26px; padding:24px 22px 22px }
              .fb-conv .fb-chips { display:none !important }
              .fb-conv > .fb-banner { display:none }
              .fb-conv > .fb-thread { grid-area: thread; background:#F3EEE5 !important; overflow-x:hidden; min-width:0 }
              .fb-conv > .fb-thread > div { max-width: 1040px !important; margin: 0 auto !important; padding-left: clamp(20px,3vw,40px) !important; padding-right: clamp(28px,4vw,56px) !important; box-sizing: border-box; font-family:${SERIF_F} }
              .fb-conv > .fb-chead { margin-right: clamp(28px,4vw,56px) !important; min-width:0 }
              .fb-chead { display:flex; grid-area: head; align-items:flex-end; justify-content:space-between; gap:16px; flex-wrap:wrap; margin: 26px clamp(16px,3vw,40px) 0; padding-bottom:16px; border-bottom:1px solid #E2D6BD }
              .fb-ctitle { margin:4px 0 0; font-family:${SERIF_F}; font-weight:400; font-size:clamp(1.6rem,2.4vw,2.2rem); color:#10241F }
              .fb-ctitle i { color:#12352D }
              .fb-dpill { display:flex; align-items:center; gap:12px; background:#FFFDF8; border:1px solid #EAE1CF; border-radius:999px; padding:6px 6px 6px 18px; font-family:${SERIF_F}; color:#3E4B46; box-shadow:0 12px 26px -20px rgba(15,43,37,.5) }
              .fb-dpill .dot { width:9px; height:9px; border-radius:50%; background:#C9A24A }
              .fb-dpill b { color:#10241F }
              .fb-dpill button { height:40px; padding:0 20px; border-radius:999px; border:none; background:#12352D; color:#FFFFFF; font-family:${SERIF_F}; font-weight:700; cursor:pointer }
              .fb-lhead { display:flex; flex-direction:column; gap:10px; color:#F6F1E7 }
              .fb-brand { display:flex; align-items:center; gap:12px; margin-bottom:10px }
              .fb-brand b { display:block; font-family:${SERIF_F}; font-size:1.5rem; color:#FFFFFF }
              .fb-brand small { display:block; font-family:${SERIF_F}; letter-spacing:.24em; text-transform:uppercase; font-size: 0.75rem; color:#D9B56F }
              .fb-ready { margin-left:auto; display:inline-flex; align-items:center; gap:7px; font-family:${SERIF_F}; font-style:italic; font-size:.85rem; color:#C9D3CE }
              .fb-ready i { width:8px; height:8px; border-radius:50%; background:#5BD39B; box-shadow:0 0 0 3px rgba(91,211,155,.2) }
              .fb-newl { display:flex; align-items:center; gap:12px; color:#D9B56F } .fb-newl::before { content:""; width:34px; height:1px; background:#D9B56F }
              .fb-lhead h2 { margin:0; font-family:${SERIF_F}; font-weight:400; font-size:clamp(2.4rem,3.6vw,3.3rem); line-height:1.02; color:#FFFFFF }
              .fb-lhead h2 i { color:#E9C27A }
              .fb-lhead p { margin:0; font-family:${SERIF_F}; font-size:1.02rem; line-height:1.6; color:#C9D3CE }
              .fb-conv .fb-composer .fb-box { background:#FBF6EC !important; border-color:#E6D9BE !important }
              .fb-conv .fb-composer .fb-input { min-height: 120px !important; max-height: 34vh !important; font-family:${SERIF_F}; font-style:italic; font-size:1.12rem !important }
              .fb-conv .fb-hint { display:none }
              .fb-qs,.fb-tpl2 { display:flex; flex-direction:column; gap:0 }
              .fb-sec { display:flex; align-items:center; gap:12px; font-family:${SERIF_F}; letter-spacing:.3em; text-transform:uppercase; font-size: 0.75rem; color:#D9B56F; margin:4px 0 8px }
              .fb-sec::after { content:""; flex:1; height:1px; background:rgba(217,181,111,.35) }
              .fb-qs .row { display:grid; grid-template-columns:34px minmax(0,1fr) 20px; align-items:center; gap:6px; padding:12px 4px; border:none; border-bottom:1px solid rgba(255,255,255,.08); background:transparent; color:#F6F1E7; font-family:${SERIF_F}; font-size:1.02rem; text-align:left; cursor:pointer }
              .fb-qs .row:hover { background:rgba(255,255,255,.04) }
              .fb-qs .row i { color:#D9B56F; font-size:.9rem } .fb-qs .row em { font-style:normal; color:#D9B56F }
              .fb-tpl2 .g { display:grid; grid-template-columns:1fr 1fr; gap:12px }
              .fb-tpl2 button { display:flex; flex-direction:column; align-items:flex-start; gap:8px; text-align:left; padding:16px; border-radius:18px; border:1px solid rgba(217,181,111,.3); background:transparent; color:#FFFFFF; cursor:pointer; font-family:${SERIF_F} }
              .fb-tpl2 button:hover { background:rgba(255,255,255,.05) }
              .fb-tpl2 .d { width:34px; height:34px; border-radius:50%; border:1px solid #D9B56F; color:#D9B56F; display:grid; place-items:center }
              .fb-tpl2 b { font-weight:400; font-size:1.08rem } .fb-tpl2 small { letter-spacing:.22em; text-transform:uppercase; font-size: 0.75rem; color:#C9D3CE }
              .fb-ububble { font-family:${SERIF_F}; font-size:1.12rem !important; border-radius:22px 22px 8px 22px !important; padding:14px 22px !important }
              .fb-note > div { background:transparent !important; font-family:${SERIF_F}; font-style:italic; color:#5E6B66 !important; position:relative; padding:4px 26px !important }
              .fb-note { align-items:center; gap:14px } .fb-note::before,.fb-note::after { content:"◆"; color:#C9A24A; font-size: 0.75rem }
            }
            `}</style>
            <style>{`.fb-box{transition:border-color .15s,box-shadow .15s}.fb-box:focus-within{border-color:#C9A24A !important;box-shadow:0 0 0 4px rgba(201,162,74,.16),0 26px 60px -34px rgba(15,43,37,.6) !important}.fb-input:focus,.fb-input:focus-visible{outline:none !important;box-shadow:none !important}.fb-input::placeholder{color:#9AA39F}.fb-ico:hover{background:#F4EFE4 !important;color:#12352D !important}`}</style>
            <div className="fb-box" style={{ position: "relative", background: "linear-gradient(180deg,#FFFFFF 0%,#FFFDF8 100%)", border: "1px solid #D9CDB2", borderRadius: 24, boxShadow: "0 22px 50px -32px rgba(15,43,37,0.55)", padding: "14px 10px 10px 20px", overflow: "hidden" }}>
              <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 0, height: 3, background: "linear-gradient(90deg,#12352D,#C9A24A,#12352D)" }} />
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "#9A7A2E", marginBottom: 2 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg>
                {messages[messages.length - 1]?.transaction?.status === "needs_clarification" ? "FreBook is waiting for your answer" : "Record a transaction or ask your books"}
              </div>
              <textarea
                className="fb-input"
                onInput={e => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 260) + "px"; }}
                ref={inputRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                aria-label="Describe a transaction or ask a question"
                placeholder={messages[messages.length - 1]?.transaction?.status === "needs_clarification" ? "Type your answer…" : ex("Tell FreBook what happened — e.g. Paid office rent ₹25,000 from the bank")}
                rows={4}
                style={{ width: "100%", boxSizing: "border-box", minHeight: 112, maxHeight: 260, background: "transparent", border: "none", color: "#10241F", padding: "8px 4px 8px 0", fontSize: "1.06rem", fontFamily: "inherit", outline: "none", resize: "none", lineHeight: 1.6, overflowY: "auto" }}
              />
              <input ref={fileRef} type="file" accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.csv,.txt" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
              <div style={{ display: "flex", alignItems: "center", gap: 4, borderTop: "1px solid #F0E9DA", paddingTop: 8, marginRight: -2 }}>
                {[
                  { t: "Attach bill, invoice, statement, Excel, Word or photo", d: "M21 11.5l-8.6 8.6a5 5 0 01-7.1-7.1l8.6-8.6a3.5 3.5 0 015 5l-8.6 8.6a2 2 0 01-2.8-2.8l7.9-7.9", run: () => fileRef.current?.click() },
                  { t: "Snap a bill with your camera", d: "M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7", run: () => cameraRef.current?.click() },
                  { t: listening ? "Stop voice input" : "Voice input", d: listening ? "M7 7h10v10H7z" : "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3", run: toggleVoice },
                ].map(b => (
                  <button key={b.t} onClick={b.run} title={b.t} aria-label={b.t} className="fb-ico" style={{ width: 40, height: 40, borderRadius: 12, border: "none", background: listening && b.t.startsWith("Stop") ? "#FDECEA" : "transparent", color: listening && b.t.startsWith("Stop") ? "#C2321F" : "#4D5B56", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={b.d} /></svg>
                  </button>
                ))}
                <span className="fb-hint" style={{ flex: 1, textAlign: "right", fontSize: "0.75rem", color: "#7A847F", paddingRight: 10 }}>Enter ↵ to send · nothing posts until you confirm</span>
                <span className="fb-hint-sp" style={{ flex: 1 }} />
                <button onClick={() => sendMessage(input)} disabled={loading || !input.trim()} aria-label="Send" style={{ display: "flex", alignItems: "center", gap: 10, background: "#0F2B25", border: "none", color: "#FFFFFF", padding: "0 6px 0 18px", height: 44, borderRadius: 999, cursor: loading ? "wait" : input.trim() ? "pointer" : "default", fontWeight: 800, fontSize: "0.9rem", fontFamily: "inherit", opacity: loading || !input.trim() ? 0.55 : 1, flexShrink: 0 }}>
                  Send <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: "50%", background: "#D9B56F", color: "#0F2B25", display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg></span>
                </button>
              </div>
            </div>
            {voiceBar && <div>{voiceBar}</div>}
            <div className="fb-qs">
              <div className="fb-sec">Quick starts</div>
              {lastBulk && !bulk && <button className="row" onClick={() => setBulk(lastBulk)}><i>↩</i><span>Back to bulk review · {lastBulk.fileName}</span><em>→</em></button>}
              {["Paid rent ₹25,000 by bank", "Received ₹10,000 cash from customer", "How much am I owed?", "Biggest expenses this year", "Profit this month vs last"].map(ex).map((q, i) => (
                <button key={q} className="row" onClick={() => { setInput(q); inputRef.current?.focus(); }}><i>{["i.", "ii.", "iii.", "iv.", "v."][i]}</i><span>{q}</span><em>→</em></button>
              ))}
            </div>
            <div className="fb-tpl2">
              <div className="fb-sec">Templates</div>
              <div className="g">
                <button onClick={downloadTemplate}><span className="d" aria-hidden="true">↓</span><b>Journal</b><small>Template</small></button>
                <button onClick={downloadCashBankTemplate}><span className="d" aria-hidden="true">↓</span><b>Receipts &amp; payments</b><small>Template</small></button>
              </div>
            </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {confirmPost && (
        <div role="dialog" aria-modal="true" aria-labelledby="cp-title" onClick={() => setConfirmPost(null)} style={{ position: "fixed", inset: 0, zIndex: 9500, background: "rgba(15,43,37,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: "#FFFFFF", borderRadius: 18, maxWidth: 520, width: "100%", padding: 22, display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 24px 60px -20px rgba(0,0,0,0.5)", borderTop: "5px solid #C2321F" }}>
            <div id="cp-title" style={{ fontSize: "1.05rem", fontWeight: 800, color: "#C2321F" }}>Check before posting</div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6, fontSize: "0.9rem", lineHeight: 1.5, color: "#10241F" }}>
              {confirmPost.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
            <div style={{ fontSize: "0.8rem", color: "#5E6B66" }}>Better: go back, use Edit to fix it, then post.</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button autoFocus onClick={() => setConfirmPost(null)} style={{ height: 42, padding: "0 18px", borderRadius: 11, border: "1px solid #D8CDB4", background: "#FFFFFF", color: "#10241F", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Go back and fix</button>
              <button onClick={() => { const r = confirmPost.run; setConfirmPost(null); r(); }} style={{ height: 42, padding: "0 18px", borderRadius: 11, border: "none", background: "#C2321F", color: "#FFFFFF", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Post anyway</button>
            </div>
          </div>
        </div>
      )}
      {/* Unfinished statement / template imports from earlier on this device */}
      {pendingDrafts.length > 0 && !statementFile && !bulk && !simpleBulk && (
        <div style={{ position: "fixed", top: 76, left: "50%", transform: "translateX(-50%)", zIndex: 70, width: "min(760px, calc(100% - 32px))", display: "flex", flexDirection: "column", gap: 8 }}>
          {pendingDrafts.map(d => (
            <ResumeDraftBar key={d.kind} draft={d}
              onResume={() => {
                setPendingDrafts(p => p.filter(x => x.kind !== d.kind));
                if (d.kind === "statement") { const s = d.data as StatementDraft; setStatementResume(s); setStatementFile(new File([], s.fileName, { type: "application/pdf" })); }
                if (d.kind === "bulk-template") { const b = d.data as BulkDraft; setBulk({ fileName: b.fileName, fileKey: b.fileKey, sentences: b.sentences, initialRows: b.rows }); }
                if (d.kind === "simple-template") { const s = d.data as SimpleDraft; setSimpleBulk({ fileName: s.fileName, fileKey: s.fileKey, entries: s.entries, initialDone: s.done }); }
              }}
              onDiscard={() => { setPendingDrafts(p => p.filter(x => x.kind !== d.kind)); if (bizId) void clearDraft(d.kind, bizId); }} />
          ))}
        </div>
      )}
      {simpleBulk && bizId && (
        <SimpleTemplateModal fileName={simpleBulk.fileName} fileKey={simpleBulk.fileKey} entries={simpleBulk.entries} bizId={bizId} initialDone={simpleBulk.initialDone}
          onClose={() => { setSimpleBulk(null); toBooksIfPosted(); }}
          onPosted={(count, total, journals) => { justPostedRef.current = true; rememberJustPosted((journals ?? []).map(j => j.id)); setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `✓ Posted ${count} entr${count > 1 ? "ies" : "y"} (${fmt(total)}) from ${simpleBulk.fileName}. See them in 📚 Books.`, timestamp: Date.now() }]); void autoPushToTally(journals ?? []); }} />
      )}
      {leaveTo && (
        <div role="dialog" aria-modal="true" aria-label="Unposted drafts" onClick={() => setLeaveTo(null)} style={{ position: "fixed", inset: 0, background: "rgba(11,31,26,0.45)", display: "grid", placeItems: "center", padding: 16, zIndex: 300 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "min(440px,100%)", background: "#FFFFFF", borderRadius: 18, padding: 22, display: "grid", gap: 14, boxShadow: "0 30px 60px -30px rgba(0,0,0,0.5)" }}>
            <div style={{ fontFamily: SERIF, fontSize: "1.35rem", color: "#0F2B25" }}>{openDrafts} unposted draft{openDrafts === 1 ? "" : "s"}</div>
            <div style={{ fontSize: "0.92rem", color: "#4D5B56", lineHeight: 1.5 }}>Nothing has been posted yet. Keep them to finish later, or discard them?</div>
            <div style={{ display: "grid", gap: 8 }}>
              <button onClick={() => { const to = leaveTo; setLeaveTo(null); router.push(to); }} style={{ height: 44, borderRadius: 999, border: "none", background: "#0F2B25", color: "#FFFFFF", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Save drafts and leave</button>
              <button onClick={() => { const to = leaveTo; setLeaveTo(null); setMessages(prev => prev.map(m => isOpenDraft(m as unknown as StoredMsg) ? { ...m, status: "cancelled" as MsgStatus } : m)); setTimeout(() => router.push(to), 60); }} style={{ height: 44, borderRadius: 999, border: "1px solid #F0C9C0", background: "#FFF6F4", color: "#8A2A1A", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Discard drafts and leave</button>
              <button onClick={() => setLeaveTo(null)} style={{ height: 40, borderRadius: 999, border: "1px solid #E6DFD0", background: "transparent", color: "#10241F", cursor: "pointer", fontFamily: "inherit" }}>Cancel — stay here</button>
            </div>
          </div>
        </div>
      )}
      {bulk && bizId && userId && (
        <BulkTemplateModal fileName={bulk.fileName} fileKey={bulk.fileKey} sentences={bulk.sentences} bizId={bizId} userId={userId} initialRows={bulk.initialRows}
          onClose={() => { setLastBulk(bulk); setBulk(null); toBooksIfPosted(); }}
          onPosted={(count, total, journals) => { justPostedRef.current = true; rememberJustPosted((journals ?? []).map(j => j.id)); setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `✓ Posted ${count} template entr${count > 1 ? "ies" : "y"} (${fmt(total)}) from ${bulk.fileName}. See them in 📚 Books.`, timestamp: Date.now() }]); void autoPushToTally(journals ?? []); }}
          onSendToChat={list => { setBatchTotal(list.length); setRowQueue(list); setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `📊 ${list.length} rows need more detail — answering them here one by one.`, timestamp: Date.now() }]); }} />
      )}

      {statementFile && bizId && userId && (
        <StatementModal
          file={statementFile} bizId={bizId} userId={userId} resume={statementResume ?? undefined}
          onClose={() => { setStatementFile(null); setStatementResume(null); toBooksIfPosted(); }}
          onPosted={(count, total, journals) => { justPostedRef.current = true; rememberJustPosted((journals ?? []).map(j => j.id)); setMessages(prev => [...prev, { id: `s-${Date.now()}`, role: "system", text: `✓ Posted ${count} bank transaction${count > 1 ? "s" : ""} (${fmt(total)}) from ${statementFile.name}. See them in 📚 Books.`, timestamp: Date.now() }]); void autoPushToTally(journals ?? []); }}
        />
      )}

      <style>{`
        @keyframes bounce { 0%,80%,100%{transform:translateY(0)} 40%{transform:translateY(-6px)} }
        @keyframes spin { to { transform:rotate(360deg) } }
        .fb-tile { transition: border-color .15s, background .15s; }
        .fb-qtile { transition: border-color .15s, box-shadow .15s, transform .15s; }
        .fb-qtile:hover, .fb-qtile:focus-visible { border-color: #C9A24A !important; box-shadow: 0 10px 22px -16px rgba(15,43,37,0.55); transform: translateY(-1px); outline: none; }
        .fb-qchip { transition: border-color .15s, background .15s; }
        .fb-qchip:hover, .fb-qchip:focus-visible { border-color: #C9A24A !important; background: #FFFFFF !important; outline: none; }
        @media (prefers-reduced-motion: reduce) { .fb-qtile, .fb-qchip { transition: none; } .fb-qtile:hover { transform: none; } }
        .fb-tile:hover, .fb-tile:focus-visible { border-color: #C99A4E !important; box-shadow: 0 14px 30px -18px rgba(15,43,37,0.45); outline: none; }
        .fb-tile { transition: border-color .15s, box-shadow .15s, transform .15s; } .fb-tile:hover { transform: translateY(-2px); }
        @media (max-width: 1100px) { .fb-hero { grid-template-columns: minmax(0,1fr) !important; } .fb-tiles6 { grid-template-columns: repeat(3, minmax(0,1fr)) !important; } .fb-ask { grid-template-columns: repeat(2, minmax(0,1fr)) !important; } }
        @media (max-width: 640px) { .fb-tiles6 { grid-template-columns: repeat(2, minmax(0,1fr)) !important; } .fb-ask { grid-template-columns: minmax(0,1fr) !important; } }
        .fb-spin { display: inline-block; width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: fbSpin .7s linear infinite; vertical-align: -2px; margin-right: 6px; } @keyframes fbSpin { to { transform: rotate(360deg); } }
        .fb-mic-dot { animation: fbPulse 1.2s ease-in-out infinite; } @keyframes fbPulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: .35; transform: scale(.8); } }
        .fb-ex, .fb-chip, .fb-ico { transition: background .15s, border-color .15s, color .15s; }
        .fb-ex:hover, .fb-ex:focus-visible { background: #FFFFFF !important; border-color: #C99A4E !important; outline: none; }
        .fb-chip:hover, .fb-chip:focus-visible { border-color: #C99A4E !important; outline: none; }
        .fb-ico:hover, .fb-ico:focus-visible { background: #F3EDE1 !important; color: #0F2B25 !important; outline: none; }
        .fb-box:focus-within { border-color: #C99A4E !important; box-shadow: 0 0 0 3px rgba(217,181,111,0.25), 0 22px 50px -32px rgba(15,43,37,0.55) !important; }
        .fb-msg { animation: fbIn .25s ease-out both; } @keyframes fbIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .fb-chips::-webkit-scrollbar { display: none; } .fb-hint-sp { display: none; }
        @keyframes fbThink { 0%,100% { box-shadow: 0 0 0 2px #FFFFFF, 0 0 0 3px #9FE1CB; } 50% { box-shadow: 0 0 0 2px #FFFFFF, 0 0 0 6px rgba(93,202,165,0.55); } } .fb-av-think { animation: fbThink 1.4s ease-in-out infinite; } @media (prefers-reduced-motion: reduce) { .fb-av-think { animation: none; } } @media (max-width: 640px) { .fb-hero-av { width: 84px !important; height: 84px !important; } } @media (max-width: 640px) { .fb-welcome { grid-template-columns: minmax(0,1fr) !important; } .fb-welcome > div { border-left: none !important; border-top: 1px solid #EFE8D9; } .fb-hint { display: none; } .fb-hint-sp { display: block; } .fb-av { width: 26px !important; height: 26px !important; font-size: 0.8rem; } }
        @media (prefers-reduced-motion: reduce) { .fb-msg { animation: none; } }
        .fb-toplink:hover, .fb-toplink:focus-visible { background: rgba(217,181,111,0.14); color: #FFFFFF !important; outline: none; }
        @media (max-width: 760px) {
          .fb-tag, .fb-more, .fb-toplink { display: none !important; }
          .fb-top { height: 52px !important; }
          .fb-herowrap { padding: 18px 14px 20px !important; }
          .fb-hero { gap: 14px !important; }
          .fb-h1 { font-size: 1.75rem !important; line-height: 1.12 !important; }
          .fb-tiles6 .fb-tile { min-height: 0 !important; padding: 14px !important; gap: 10px !important; }
          .fb-tiles6 .fb-tile > span:first-child { width: 40px !important; height: 40px !important; }
          .fb-ask .fb-tile { padding: 12px 14px !important; }
          .fb-desk h2 { font-size: 1.3rem !important; }
        }
        @media (prefers-reduced-motion: reduce) { .fb-tile, .fb-tile:hover { transition: none; transform: none; } }
        @media (max-width: 900px) { .fb-glance { grid-template-columns: 1fr 1fr !important; } .fb-glance > :first-child { grid-column: 1 / -1; } } .fb-nchip:hover { border-color: #D9B56F !important; } .fb-many summary::-webkit-details-marker { display: none; }
        @media (max-width: 760px) { .fb-bizname { display: none !important; } }
        .fb-dshort { display: none; }
        @media (max-width: 640px) {
          .fb-dlong { display: none; } .fb-dshort { display: inline; }
          .fb-date { letter-spacing: 0.22em !important; font-size: 12px !important; gap: 10px !important; } .fb-dline { width: 22px !important; }
          .fb-tallybox { display: none !important; }
          .fb-bizpill { max-width: 46vw; margin-left: auto !important; font-size: 0.75rem !important; padding: 6px 10px !important; }
          .fb-top { overflow: hidden !important; padding: 0 0.6rem !important; }
          .fb-night { padding-top: 22px !important; }
        }
        @media (max-width: 640px) { .fb-glance { grid-template-columns: 1fr !important; } .fb-desk-groups { grid-template-columns: 1fr !important; } .fb-desk { justify-content: flex-start !important; } }
        ::-webkit-scrollbar{width:4px} ::-webkit-scrollbar-track{background:transparent} ::-webkit-scrollbar-thumb{background:#FFFFFF;border-radius:2px}
      `}</style>
    </div>
  );
}

// ── Group picker for new ledgers ───────────────────────────────────────────────
function HeadPicker({ needs, willCreate, busy, onSubmit }: {
  needs: { account: string; suggested: string }[]; willCreate: { account: string; head: string }[];
  busy: boolean; onSubmit: (heads: Record<string, string>) => void;
}) {
  const [heads, setHeads] = useState<Record<string, string>>(() => Object.fromEntries(needs.map(n => [n.account, guessGroup(n.account) === "indirect_expense" ? n.suggested : guessGroup(n.account)])));
  return (
    <div style={{ padding: "0.8rem 1rem", borderTop: `1px solid rgba(184,120,0,0.25)`, background: "rgba(184,120,0,0.05)" }}>
      <div style={{ fontSize: "0.82rem", color: AMBER, fontWeight: 700, marginBottom: 8 }}>
        {needs.length === 1 ? "New ledger" : "New ledgers"} — the likely group is ticked ✓. Change it if wrong, then post.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {needs.map(n => (
          <div key={n.account} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.82rem", flexWrap: "wrap" }}>
            <span style={{ minWidth: 160, fontWeight: 700 }}>{n.account}</span>
            <GroupChips compact value={heads[n.account]} onChange={k => setHeads(h => ({ ...h, [n.account]: k }))} />
          </div>
        ))}
      </div>
      {willCreate.length > 0 && (
        <div style={{ fontSize: "0.75rem", color: MUTED, marginTop: 8 }}>Also creating: {willCreate.map(w => `${w.account} → ${w.head}`).join(", ")}</div>
      )}
      <button onClick={() => onSubmit(heads)} disabled={busy} style={{ marginTop: 10, background: GREEN, color: "#F5F6FA", border: "none", padding: "7px 18px", borderRadius: 8, fontWeight: 800, cursor: busy ? "wait" : "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>
        {busy ? "Posting…" : "✓ Create ledger & Post"}
      </button>
    </div>
  );
}

// ── Transaction Card ───────────────────────────────────────────────────────────
function TransactionCard({ msg, editing, editLines, editDate, editNarration, onEditLines, onEditDate, onEditNarration, onStartEdit, onApplyEdit, onCancelEdit, onConfirm, onPostWithHeads, onSwapAccount, onCancel, ledgers, heads, onPickLine }: {
  ledgers: Ledger[];
  heads: Record<string, string>;
  onPickLine: (i: number, name: string, opts: { isNew: boolean; head?: string }) => void;
  onPostWithHeads: (heads: Record<string, string>) => void;
  onSwapAccount: (account: string) => void;
  msg: ChatMessage;
  editing: boolean;
  editLines: ParsedTransaction["lines"];
  editDate: string;
  editNarration: string;
  onEditLines: (l: ParsedTransaction["lines"]) => void;
  onEditDate: (d: string) => void;
  onEditNarration: (n: string) => void;
  onStartEdit: () => void;
  onApplyEdit: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const tx = msg.transaction!;
  // The customer / supplier on a new ledger is a debtor / creditor, never an expense
  const partyHead = (l: { account: string; suggested_type?: string | null }) =>
    l.suggested_type === "debtors" || l.suggested_type === "creditors" ? l.suggested_type
    : tx.party_name && l.account.trim().toLowerCase() === tx.party_name.trim().toLowerCase() ? (/sale|receipt|credit_note/i.test(tx.transaction_type) ? "debtors" : /purchase|expense|payment|debit_note/i.test(tx.transaction_type) ? "creditors" : undefined)
    : undefined;
  const BORDER = "#E8DFCC";
  const lines = editing ? editLines : tx.lines;
  const totalDr = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const totalCr = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  const balanced = Math.abs(totalDr - totalCr) < 0.01;
  const icon = TXN_ICONS[tx.transaction_type] ?? "📒";
  const label = TXN_LABELS[tx.transaction_type] ?? tx.transaction_type;
  const isPosted = msg.status === "posted";
  const isCancelled = msg.status === "cancelled";
  const TEXT = "#10241F", MUTED = "#5E6B66", GOLD = "#12352D", GREEN = "#0B7A55", RED = "#C2321F", AMBER = "#8A5A00", PURPLE = "#5B4BC4", BLUE = "#1F5EFF";
  // Add a line (pre-filled with whatever keeps the entry out of balance) or remove one — an entry keeps at least two
  const addLine = () => {
    const gap = Math.round((editLines.reduce((s, l) => s + (l.debit || 0), 0) - editLines.reduce((s, l) => s + (l.credit || 0), 0)) * 100) / 100;
    onEditLines([...editLines, { account: "", debit: gap < 0 ? -gap : 0, credit: gap > 0 ? gap : 0, is_new_account: false } as ParsedTransaction["lines"][number]]);
  };
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail === msg.id && editing) addLine(); };
    document.addEventListener("fb-add-line", h);
    return () => document.removeEventListener("fb-add-line", h);
  });
  const delLine = (i: number) => { if (editLines.length > 2) onEditLines(editLines.filter((_, k) => k !== i)); };
  const inputS: React.CSSProperties = { background: "#FFFFFF", border: `1px solid ${BORDER}`, color: TEXT, padding: "5px 8px", borderRadius: 6, fontSize: "0.78rem", fontFamily: "inherit", outline: "none", width: "100%", boxSizing: "border-box" };

  return (
    <div className="fb-card" style={{ background: "#FFFDF8", border: `1px solid ${isPosted ? "rgba(11,122,85,0.35)" : isCancelled ? "#E8DFCC" : "#E3D3AE"}`, borderRadius: 20, overflow: "visible", opacity: isCancelled ? 0.5 : 1, boxShadow: "0 22px 44px -30px rgba(15,43,37,0.55)" }}>

      {/* Header */}
      <div style={{ padding: "1rem 1.2rem", display: "flex", alignItems: "center", gap: "0.85rem", flexWrap: "wrap", background: isPosted ? "linear-gradient(120deg,#0E4A37,#12352D)" : "linear-gradient(120deg,#12352D,#0B1F1A)", borderRadius: "20px 20px 0 0", color: "#F6F1E7" }}>
        <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: "1.2rem", background: "rgba(217,181,111,0.16)", border: "1px solid rgba(217,181,111,0.45)" }}>{icon}</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontWeight: 700, fontSize: "1.15rem", color: "#FFFFFF", letterSpacing: "0.01em" }}>{label}</div>
          <div style={{ fontSize: "0.76rem", color: "#B9C7C1" }}>{new Date(tx.transaction_date + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}{tx.party_name ? ` · ${tx.party_name}` : ""}{tx.invoice_number ? ` · #${tx.invoice_number}` : ""}</div>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontWeight: 400, fontSize: "1.65rem", color: "#D9B56F", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{fmt(totalDr)}</div>
        {/* Status comes from FreBook's checks — "Ready" only when nothing was assumed */}
        {msg.verdict && !isPosted && !isCancelled && (() => {
          const st = msg.verdict.status;
          const [bg, fg, label] = st === "ready" ? ["#A8F0CF", "#0B4A34", "✓ Ready"] : st === "blocked" ? ["#F6B8AA", "#6E1A0E", "⛔ Can't post"] : ["#F3D99C", "#5A3B00", "Needs review"];
          return <span style={{ fontSize: "0.75rem", fontWeight: 800, padding: "4px 12px", borderRadius: 999, background: bg, color: fg }}>{label}</span>;
        })()}
        {isPosted && <span style={{ fontSize: "0.75rem", fontWeight: 800, padding: "4px 12px", borderRadius: 999, background: "#A8F0CF", color: "#0B4A34" }}>✓ Posted</span>}
        {isCancelled && <span style={{ fontSize: "0.75rem", color: "#B9C7C1" }}>Cancelled</span>}
      </div>

      {msg.verdict && !isPosted && (msg.verdict.blocked.length > 0 || msg.verdict.questions.length > 0 || msg.verdict.assumptions.length > 0) && (
        <div style={{ padding: "0.7rem 1rem", borderBottom: `1px solid ${BORDER}`, display: "flex", flexDirection: "column", gap: 6, fontSize: "0.8rem", background: msg.verdict.status === "blocked" ? "rgba(194,50,31,0.05)" : "rgba(184,120,0,0.05)" }}>
          {msg.verdict.blocked.map((b, i) => <div key={"b" + i} style={{ color: RED, fontWeight: 700 }}>⛔ {b}</div>)}
          {msg.verdict.questions.map((q, i) => (
            <div key={"q" + i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontWeight: 700 }}>❓ {q.text}</span>
              {q.options && q.options.length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {q.options.map(o => {
                    const idx = lines.findIndex(l => l.account === q.field);
                    const add = o.startsWith("+");
                    return (
                      <button key={o} type="button" disabled={isPosted || (!add && idx < 0)} onClick={() => add ? onStartEdit() : onPickLine(idx, o, { isNew: false })}
                        style={{ height: 30, padding: "0 12px", borderRadius: 999, border: `1px solid ${add ? BORDER : "rgba(35,42,99,0.35)"}`, background: add ? "#FFFFFF" : "rgba(35,42,99,0.06)", color: add ? MUTED : GOLD, fontWeight: 700, fontSize: "0.76rem", cursor: "pointer", fontFamily: "inherit" }}>
                        {add ? o : `Use ${o}`}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {msg.verdict.assumptions.map((a, i) => <div key={"a" + i} style={{ color: AMBER }}>• {a}</div>)}
        </div>
      )}

      {/* Meta row */}
      <div style={{ padding: editing ? "0.7rem 1.2rem" : "0.7rem 1.2rem 0.2rem", display: "flex", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.75rem" }}>
        {editing ? (
          <div style={{ display: "flex", gap: "0.75rem", flex: 1, flexWrap: "wrap" }}>
            <div style={{ minWidth: 120 }}>
              <div style={{ color: MUTED, marginBottom: 3, fontSize: "0.75rem", textTransform: "uppercase" }}>Date</div>
              <input type="date" value={editDate} onChange={e => onEditDate(e.target.value)} style={inputS} />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ color: MUTED, marginBottom: 3, fontSize: "0.75rem", textTransform: "uppercase" }}>Narration</div>
              <input value={editNarration} onChange={e => onEditNarration(e.target.value)} style={inputS} />
            </div>
          </div>
        ) : (
          <>
            {[tx.payment_mode && (tx.payment_mode === "credit" ? "On credit" : `Paid by ${tx.payment_mode}`), tx.gst.applicable && `GST ${tx.gst.rate}% · ${tx.gst.transaction_type === "inter" ? "IGST" : "CGST + SGST"}`, tx.tds.applicable && `TDS ${tx.tds.rate}%`].filter(Boolean).map(t => (
              <span key={String(t)} style={{ padding: "4px 12px", borderRadius: 999, background: "#F3E8D2", color: "#8A6420", fontWeight: 800, textTransform: "capitalize", letterSpacing: "0.02em" }}>{t}</span>
            ))}
          </>
        )}
      </div>

      {/* GST block */}
      {tx.gst.applicable && (
        <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${BORDER}`, display: "flex", gap: "1.5rem", fontSize: "0.76rem", background: "rgba(31,94,255,0.04)" }}>
          <span style={{ color: BLUE, fontWeight: 700 }}>GST {tx.gst.rate}%</span>
          <span style={{ color: MUTED }}>Taxable: <strong style={{ color: TEXT }}>{fmt(tx.gst.taxable_value)}</strong></span>
          {tx.gst.cgst > 0 && <span style={{ color: MUTED }}>CGST: <strong style={{ color: TEXT }}>{fmt(tx.gst.cgst)}</strong></span>}
          {tx.gst.sgst > 0 && <span style={{ color: MUTED }}>SGST: <strong style={{ color: TEXT }}>{fmt(tx.gst.sgst)}</strong></span>}
          {tx.gst.igst > 0 && <span style={{ color: MUTED }}>IGST: <strong style={{ color: TEXT }}>{fmt(tx.gst.igst)}</strong></span>}
          <span style={{ fontSize: "0.75rem", color: tx.gst.transaction_type === "inter" ? PURPLE : BLUE, background: "rgba(31,94,255,0.1)", padding: "1px 7px", borderRadius: 10 }}>{tx.gst.transaction_type === "inter" ? "Inter-state" : "Intra-state"}</span>
        </div>
      )}

      {/* TDS block */}
      {tx.tds.applicable && (
        <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${BORDER}`, display: "flex", gap: "1.5rem", fontSize: "0.76rem", background: "rgba(184,120,0,0.04)" }}>
          <span style={{ color: AMBER, fontWeight: 700 }}>TDS {tx.tds.section}</span>
          <span style={{ color: MUTED }}>Rate: <strong style={{ color: TEXT }}>{tx.tds.rate}%</strong></span>
          <span style={{ color: MUTED }}>TDS Amount: <strong style={{ color: TEXT }}>{fmt(tx.tds.amount)}</strong></span>
          <span style={{ color: MUTED }}>Net Payment: <strong style={{ color: GREEN }}>{fmt(tx.tds.net_payment)}</strong></span>
        </div>
      )}

      {/* Journal entry table */}
      <div style={{ padding: "0.4rem 1.2rem 0.6rem" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${BORDER}` }}>
              <th style={{ padding: "0.55rem 0", textAlign: "left", color: "#9A7A2E", fontWeight: 800, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.16em" }}>Account</th>
              <th style={{ padding: "0.55rem 0", textAlign: "right", color: "#9A7A2E", fontWeight: 800, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.16em" }}>{editing ? "Debit" : "Amount"}</th>
              {editing && <th style={{ padding: "0.55rem 0", textAlign: "right", color: "#9A7A2E", fontWeight: 800, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.16em" }}>Credit</th>}
              {editing && <th style={{ width: 40 }} />}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => (
              <tr key={i} style={{ borderBottom: "1px dashed #EADFC8" }}>
                <td style={{ padding: "0.6rem 0", paddingLeft: !editing && line.credit > 0 ? "1.6rem" : 0 }}>
                  {!editing && <span style={{ display: "inline-grid", placeItems: "center", width: 28, height: 20, marginRight: 8, borderRadius: 6, fontSize: "0.75rem", fontWeight: 900, letterSpacing: "0.04em", background: line.debit > 0 ? "#12352D" : "#F3E8D2", color: line.debit > 0 ? "#D9B56F" : "#8A6420", verticalAlign: "middle" }}>{line.debit > 0 ? "DR" : "CR"}</span>}
                  {editing ? (
                    <LedgerPicker value={line.account} ledgers={ledgers} isNew={line.is_new_account} head={heads[line.account] ?? partyHead(line)}
                      onPick={(name, o) => { const l = [...editLines]; l[i] = { ...l[i], account: name, is_new_account: o.isNew }; onEditLines(l); }} />
                  ) : msg.status === "posted" || msg.status === "cancelled" ? (
                    <span>{line.account}</span>
                  ) : (
                    <LedgerPicker value={line.account} ledgers={ledgers} isNew={line.is_new_account} head={heads[line.account] ?? partyHead(line)}
                      recent={[...new Set(lines.map(x => x.account))]} onPick={(name, o) => onPickLine(i, name, o)} />
                  )}
                </td>
                <td style={{ padding: "0.6rem 0", textAlign: "right", fontFamily: editing ? MONO : "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: editing ? undefined : "1rem", color: TEXT, fontVariantNumeric: "tabular-nums" }}>
                  {editing ? (
                    <input type="number" value={line.debit || ""} onChange={e => { const l = [...editLines]; l[i] = { ...l[i], debit: parseFloat(e.target.value) || 0 }; onEditLines(l); }} style={{ ...inputS, textAlign: "right", width: 100 }} />
                  ) : fmt(line.debit || line.credit)}
                </td>
                {editing && <td style={{ padding: "0.45rem 1rem", textAlign: "right", fontFamily: MONO }}>
                  <input type="number" value={line.credit || ""} onChange={e => { const l = [...editLines]; l[i] = { ...l[i], credit: parseFloat(e.target.value) || 0 }; onEditLines(l); }} style={{ ...inputS, textAlign: "right", width: 100 }} />
                </td>}
                {editing && <td style={{ padding: "0.45rem 0 0.45rem 0.5rem", textAlign: "right" }}>
                  {editLines.length > 2 && <button type="button" onClick={() => delLine(i)} title="Remove this line" aria-label={`Remove line ${i + 1}`} style={{ width: 30, height: 30, borderRadius: "50%", border: "1px solid rgba(194,50,31,0.3)", background: "transparent", color: RED, cursor: "pointer", fontSize: 14 }}>×</button>}
                </td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            {editing && (
              <tr><td colSpan={4} style={{ padding: "0.5rem 0" }}>
                <button type="button" onClick={addLine} style={{ height: 30, padding: "0 14px", borderRadius: 999, border: "1px dashed #C9A24A", background: "transparent", color: "#8A6420", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>+ Add line</button>
              </td></tr>
            )}
            {editing ? (
              <tr style={{ borderTop: `2px solid #C9CEDF`, background: "#F7F8FC" }}>
                <td style={{ padding: "0.5rem 1rem", fontWeight: 700, fontSize: "0.8rem", color: MUTED }}>Total</td>
                <td style={{ padding: "0.5rem 1rem", textAlign: "right", fontFamily: MONO, fontWeight: 800, color: RED, fontSize: "0.88rem" }}>{fmt(totalDr)}</td>
                <td style={{ padding: "0.5rem 1rem", textAlign: "right", fontFamily: MONO, fontWeight: 800, color: GREEN, fontSize: "0.88rem" }}>{fmt(totalCr)}</td>
              </tr>
            ) : (
              <tr>
                <td style={{ padding: "0.7rem 0 0.2rem", fontSize: "0.76rem", fontWeight: 800, color: balanced ? GREEN : RED }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: 999, background: balanced ? "rgba(11,122,85,0.09)" : "rgba(194,50,31,0.09)" }}>{balanced ? "✓ Balanced — debits equal credits" : "Not balanced"}</span></td>
                <td style={{ padding: "0.7rem 0 0.2rem", textAlign: "right", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontWeight: 700, fontSize: "1.1rem", fontVariantNumeric: "tabular-nums", borderTop: "2px solid #12352D" }}>{fmt(totalDr)}</td>
              </tr>
            )}
            {!balanced && <tr><td colSpan={editing ? 4 : 2} style={{ padding: "0.4rem 1rem", fontSize: "0.75rem", color: RED, background: "rgba(194,50,31,0.07)" }}>⚠ Entry not balanced — Dr ≠ Cr. Edit the amounts before posting.</td></tr>}
          </tfoot>
        </table>
      </div>

      {/* Narrative */}
      {tx.narrative && !editing && (
        <div style={{ margin: "0 1.2rem 0.6rem", padding: "0.6rem 0.9rem", borderLeft: "3px solid #D9B56F", background: "#F8F3E9", borderRadius: "0 10px 10px 0", fontSize: "0.86rem", color: "#3D4A45", fontStyle: "italic", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif" }}>
          {tx.narrative}
        </div>
      )}

      {/* Why — rule applied, AI reason, evidence from earlier entries, account choice */}
      {!editing && (tx.rule || tx.reason || tx.history_evidence) && (
        <details style={{ padding: "0.55rem 1.2rem", borderTop: `1px solid ${BORDER}`, fontSize: "0.78rem" }}>
          <summary style={{ cursor: "pointer", fontSize: "0.75rem", color: "#9A7A2E", fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase" }}>Why this entry</summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 6 }}>
          {tx.rule && <div><span style={{ color: MUTED }}>Accounting rule: </span><span style={{ color: TEXT }}>{tx.rule}</span></div>}
          {tx.reason && <div><span style={{ color: MUTED }}>Reading: </span><span style={{ color: TEXT }}>{tx.reason}</span></div>}
          {tx.history_evidence && <div><span style={{ color: MUTED }}>Your books: </span><span style={{ color: TEXT }}>{tx.history_evidence}</span></div>}
          {tx.counter_account && !isPosted && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
              <span style={{ color: MUTED }}>Account:</span>
              <strong>{tx.counter_account}</strong>
              {typeof window !== "undefined" && /[?&]debug=1/.test(window.location.search) && typeof tx.account_confidence === "number" && (
                <span style={{ fontSize: "0.75rem", padding: "1px 7px", borderRadius: 10, color: tx.account_confidence >= 0.85 ? GREEN : tx.account_confidence >= 0.7 ? AMBER : RED, background: tx.account_confidence >= 0.85 ? "rgba(11,122,85,0.1)" : tx.account_confidence >= 0.7 ? "rgba(184,120,0,0.1)" : "rgba(194,50,31,0.1)" }}>
                  {tx.account_confidence < 0.7 ? "⚠ Needs review · " : ""}{Math.round(tx.account_confidence * 100)}%
                </span>
              )}
              {(tx.alternatives ?? []).length > 0 && <span style={{ color: MUTED, marginLeft: 6 }}>Or:</span>}
              {(tx.alternatives ?? []).map(alt => (
                <button key={alt} onClick={() => onSwapAccount(alt)} style={{ fontSize: "0.75rem", padding: "2px 9px", borderRadius: 12, border: `1px solid rgba(91,75,196,0.35)`, background: "rgba(91,75,196,0.08)", color: PURPLE, cursor: "pointer", fontFamily: "inherit" }}>{alt}</button>
              ))}
            </div>
          )}
          </div>
        </details>
      )}

      {/* Warnings */}
      {/* Once posted the entry is final: draft-time warnings ("will be created", "check…") no longer apply */}
      {tx.warnings.length > 0 && !isPosted && !isCancelled && (
        <div style={{ padding: "0.4rem 1rem", borderTop: `1px solid ${BORDER}`, display: "flex", flexDirection: "column", gap: 3 }}>
          {tx.warnings.map((w, i) => <div key={i} style={{ fontSize: "0.75rem", color: AMBER }}>⚠ {w}</div>)}
        </div>
      )}

      {/* Duplicate warning */}
      {msg.duplicate && !isPosted && (
        <div style={{ padding: "0.5rem 1rem", borderTop: `1px solid rgba(184,120,0,0.2)`, background: "rgba(184,120,0,0.06)", fontSize: "0.76rem" }}>
          <div style={{ color: AMBER, fontWeight: 700, marginBottom: 4 }}>⚠ Possible duplicate: {msg.duplicate.entry_no} — {msg.duplicate.narration?.slice(0, 60)}</div>
        </div>
      )}

      {/* Posted confirmation */}
      {isPosted && (
        <div style={{ padding: "0.6rem 1rem", borderTop: `1px solid rgba(11,122,85,0.2)`, background: "rgba(11,122,85,0.05)", display: "flex", alignItems: "center", gap: "1rem" }}>
          <span style={{ color: GREEN, fontWeight: 700 }}>✓ Posted — {msg.entryNo}</span>
          {msg.createdLedgers?.length ? <span style={{ fontSize: "0.75rem", color: AMBER }}>New ledger{msg.createdLedgers.length > 1 ? "s" : ""}: {msg.createdLedgers.map(c => `${c.name} (${c.head})`).join(", ")}</span> : null}
          <Link href="/finance/books?filter=chat" style={{ fontSize: "0.75rem", color: GOLD, textDecoration: "none" }}>Books / Push to Tally →</Link>
          {msg.journalId && <Link href={`/finance/entry/${msg.journalId}`} style={{ fontSize: "0.75rem", color: BLUE, textDecoration: "none" }}>Journal →</Link>}
          {msg.ledgerAccountIds?.map((a, i) => (
            <Link key={a.id + i} href={`/finance/ledger?account=${a.id}`} style={{ fontSize: "0.75rem", color: MUTED, textDecoration: "none" }}>{a.name} ledger →</Link>
          ))}
          <Link href="/finance/reports?tab=trial_balance" style={{ fontSize: "0.75rem", color: MUTED, textDecoration: "none" }}>Trial Balance →</Link>
          <Link href="/finance/reports?tab=profit_loss" style={{ fontSize: "0.75rem", color: MUTED, textDecoration: "none" }}>P&amp;L →</Link>
          <Link href="/finance/reports?tab=balance_sheet" style={{ fontSize: "0.75rem", color: MUTED, textDecoration: "none" }}>Balance Sheet →</Link>
        </div>
      )}

      {/* New ledger needs a group */}
      {!isPosted && !isCancelled && msg.needsHeads?.length ? (
        <HeadPicker needs={msg.needsHeads} willCreate={msg.willCreate ?? []} busy={msg.status === "confirmed"} onSubmit={onPostWithHeads} />
      ) : null}

      {/* Action buttons */}
      {!isPosted && !isCancelled && !msg.needsHeads?.length && (
        <div style={{ padding: "0.85rem 1.2rem", borderTop: `1px solid ${BORDER}`, display: "flex", gap: "0.55rem", alignItems: "center", flexWrap: "wrap", background: "#F8F3E9", borderRadius: "0 0 20px 20px" }}>
          {editing ? (
            <>
              <button onClick={onApplyEdit} style={{ background: "#12352D", color: "#FFFFFF", border: "none", padding: "0 20px", height: 42, borderRadius: 999, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>Apply Changes</button>
              <button onClick={onCancelEdit} style={{ background: "#FFFFFF", border: "1px solid #D9CBAA", color: MUTED, padding: "0 16px", height: 42, borderRadius: 999, cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>Cancel</button>
            </>
          ) : (
            <>
              <button onClick={onConfirm} disabled={!balanced || !!msg.fyLocked || msg.status === "confirmed"} aria-busy={msg.status === "confirmed"} className="fb-post" style={{ background: balanced && !msg.fyLocked ? "#12352D" : "rgba(18,53,45,0.15)", color: balanced && !msg.fyLocked ? "#FFFFFF" : "rgba(18,53,45,0.45)", border: "none", padding: "0 6px 0 20px", height: 44, display: "inline-flex", alignItems: "center", gap: 10, borderRadius: 999, fontWeight: 800, cursor: msg.status === "confirmed" ? "wait" : balanced && !msg.fyLocked ? "pointer" : "not-allowed", opacity: msg.status === "confirmed" ? 0.7 : 1, fontFamily: "inherit", fontSize: "0.84rem" }}>
                {msg.fyLocked ? "🔒 Period Locked" : msg.status === "confirmed" ? <><span className="fb-spin" aria-hidden="true" /> Posting…</> : <>Confirm &amp; post <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: "50%", background: "#D9B56F", color: "#12352D", display: "grid", placeItems: "center", fontSize: 15 }}>✓</span></>}
              </button>
              <button onClick={() => { onStartEdit(); setTimeout(() => document.dispatchEvent(new CustomEvent("fb-add-line", { detail: msg.id })), 0); }} title="Add a line to this entry" style={{ background: "transparent", border: "1px dashed #C9A24A", color: "#8A6420", padding: "0 16px", height: 44, borderRadius: 999, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>+ Add line</button>
              <button onClick={onStartEdit} style={{ background: "#FFFFFF", border: "1px solid #D9CBAA", color: TEXT, padding: "0 18px", height: 44, borderRadius: 999, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>✏ Edit</button>
              <button onClick={onCancel} title="Cancel this draft" aria-label="Cancel this draft" style={{ background: "transparent", border: "1px solid rgba(194,50,31,0.3)", color: RED, width: 44, height: 44, borderRadius: "50%", cursor: "pointer", fontFamily: "inherit", fontSize: "0.82rem" }}>✕</button>
              {msg.status === "edited" && <span style={{ fontSize: "0.75rem", color: AMBER, marginLeft: 4 }}>● Edited</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
