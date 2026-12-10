"use client";
import { cur, activeMoney } from "@/lib/money";
import { matchToTally, tallyGuidFor } from "@/lib/tallyMatch";
import { verifyOpenCompany, PUSHED_EVENT } from "@/lib/tallyPushRun";
import { useState, useEffect, useCallback, useMemo, Fragment } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useTally, connectTally } from "@/lib/tallyConnection";
import { tallyFetch, parseTallyVouchers, monthsInRange, VOUCHER_FETCH_XML } from "@/lib/tallyUtils";
import { explainTallyError, eduDateOk, parseImportReply, licenseXml, isEducational, diagnoseTallyLedgers, ledgerDiagnosisMessage } from "@/lib/integrations/tally";
import { readTallyLedgerGroups } from "@/lib/integrations/tallyClient";
import { cancelledSkip, cancelsInTally } from "@/lib/pushRules";
import { readJustPosted, clearJustPosted } from "@/lib/justPosted";
import { tallyAutoPushOn } from "@/lib/tallyConnection";
import { type PushState, pushView, isPushedHere, fromSyncRows } from "@/lib/integrations/pushStatus";
import { readActiveBusiness } from "@/lib/activeBusiness";

type FY = { id: string; label: string; is_current: boolean; start_date: string; end_date: string };
type Line = { dr_amount: number; cr_amount: number; fw_fin_chart_of_accounts: { name: string } | null };
type Journal = {
  id: string; entry_no: string; date: string; narration: string; type: string; status: string;
  total_debit: number | null; total_credit: number | null; reference_no: string | null; ai_generated: boolean | null;
  reversed_by?: string | null; reversal_of?: string | null;   // deleted = cancelled by a reversing entry
  fw_fin_journal_lines: Line[];
};
type Source = "chat" | "tally" | "manual";

const BG = "#F4EFE4", CARD = "#FFFFFF", BORDER = "rgba(16,36,31,0.12)";
const GOLD = "#12352D", GREEN = "#0B7A55", RED = "#B4321F", BLUE = "#12352D", PURPLE = "#5B4BC4", AMBER = "#865C1B";
const TEXT = "#10241F", MUTED = "rgba(16,36,31,0.75)";
const MONO = "'IBM Plex Mono', 'Fira Code', monospace";
const fmt = (n: number) => cur() + (n ?? 0).toLocaleString(activeMoney().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TYPE_LABEL: Record<string, string> = {
  journal: "Journal", payment: "Payment", receipt: "Receipt", sales: "Sales", purchase: "Purchase",
  contra: "Contra", debit_note: "Debit Note", credit_note: "Credit Note", expense: "Expense",
};
const LEDGER_GROUP: Record<string, string> = {
  asset: "Current Assets", bank: "Bank Accounts", cash: "Cash-in-Hand", liability: "Current Liabilities",
  equity: "Capital Account", income: "Sales Accounts", expense: "Indirect Expenses", purchase: "Purchase Accounts",
  cost_of_goods: "Direct Expenses", tax: "Duties & Taxes", loan: "Loans (Liability)", fixed_asset: "Fixed Assets",
};
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const xmlDec = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();

const sourceOf = (j: Journal): Source => j.ai_generated ? "chat" : j.entry_no?.startsWith("TLY-") ? "tally" : "manual";
const amountOf = (j: Journal) => j.total_debit || (j.fw_fin_journal_lines ?? []).reduce((s, l) => s + (l.dr_amount || 0), 0);

export default function BooksPage() {
  const router = useRouter();
  const [bizId, setBizId] = useState<string | null>(null);
  const [bizName, setBizName] = useState("");
  const [fys, setFys] = useState<FY[]>([]);
  const [fy, setFy] = useState<FY | null>(null);
  const [allYears, setAllYears] = useState(false);
  const [ready, setReady] = useState(false);
  const [totalAll, setTotalAll] = useState(0);
  // Entries found in Tally itself: by [FW entry-no] tag, or same date + amount + a shared ledger
  const [inTally, setInTally] = useState<Record<string, { vno: string; how: "guid" | "match" }>>({});
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState("");
  const [journals, setJournals] = useState<Journal[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [filter, setFilter] = useState<"all" | "chat" | "pending" | "pushed">("all");
  // Delete (cancel by reversal, with a reason for the audit trail); deleted pairs are hidden unless asked for
  const [showDeleted, setShowDeleted] = useState(false);
  // Opened after posting (?just=1): only the entries just posted, to push to Tally or see that auto-push sent them
  const [just, setJust] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("just") !== "1") return;
    const ids = readJustPosted();
    if (ids.length) setJust(new Set(ids));
  }, []);
  const [delOpen, setDelOpen] = useState(false);
  const [delReason, setDelReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [delMsg, setDelMsg] = useState("");
  // Change voucher type / replace a ledger on the selected entries (corrected by reversal, with a reason)
  const [chgOpen, setChgOpen] = useState(false);
  const [chgType, setChgType] = useState("");
  const [chgFrom, setChgFrom] = useState("");
  const [chgTo, setChgTo] = useState("");
  const [chgReason, setChgReason] = useState("");
  const [chgBusy, setChgBusy] = useState(false);
  const [chgMsg, setChgMsg] = useState("");
  const [ledgers, setLedgers] = useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("");          // "YYYY-MM", or "" for every month in the year
  const [shown, setShown] = useState(50);          // entries drawn; "Load more" adds 50
  useEffect(() => { setShown(50); }, [filter, search, month]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pushed, setPushed] = useState<Record<string, PushState>>({});

  // Tally connection
  // The app-wide Tally connection (port and company are chosen on the Tally page)
  const tally = useTally();
  const port = tally.port, conn = tally.status, company = tally.company;
  const [pushing, setPushing] = useState(false);
  const eduMode = tally.educational;
  const [pushMsg, setPushMsg] = useState("");

  const pushKey = bizId ? `fw_tally_pushed_${bizId}` : "";

  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("filter");
    if (f === "chat" || f === "pending" || f === "pushed") setFilter(f);
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const saved = (readActiveBusiness(user.id) ?? "").replace(/﻿/g, "").trim();
      if (!saved) { router.push("/finance/setup"); return; }
      setBizId(saved);
      try { setPushed(JSON.parse(localStorage.getItem(`fw_tally_pushed_${saved}`) ?? "{}")); } catch { /* */ }
      // Server copy wins: the same push status on every device
      fetch(`/api/finance/integrations/sync?business_id=${saved}&provider=tally`).then(r => r.json()).then(d => {
        const server = fromSyncRows(d.rows ?? []);
        if (Object.keys(server).length) setPushed(prev => ({ ...prev, ...server }));
      }).catch(() => { /* browser copy still works */ });
      const [{ data: biz }, { data: fyData }] = await Promise.all([
        supabase.from("fw_fin_businesses").select("name").eq("id", saved).single(),
        supabase.from("fw_fin_financial_years").select("id,label,is_current,start_date,end_date").eq("business_id", saved).order("start_date", { ascending: false }),
      ]);
      if (biz) setBizName(biz.name);
      setFys(fyData ?? []);
      // Open the year that contains today; if none does, show every year
      const today = new Date().toISOString().slice(0, 10);
      const containing = (fyData ?? []).find(f => f.start_date <= today && (f.end_date ?? "9999") >= today);
      if (containing) setFy(containing); setAllYears(true); // open on every year; the dropdown narrows it
      setReady(true);
    });
  }, []);

  const load = useCallback(async () => {
    if (!bizId || !ready || (!allYears && !fy)) return;
    setLoading(true); setLoadErr(""); setSelected(new Set()); setInTally({}); setCheckMsg("");
    // Read on the server: one access check instead of row security on every journal, line and ledger
    const qs = new URLSearchParams({ business_id: bizId });
    if (!allYears && fy) { qs.set("from", fy.start_date); if (fy.end_date) qs.set("to", fy.end_date); }
    const first = new URLSearchParams(qs); first.set("limit", "300");
    const quick = await fetch(`/api/finance/books?${first}`).catch(() => null);
    const qd = quick && quick.ok ? await quick.json().catch(() => null) : null;
    if (qd?.journals) { setJournals(qd.journals as Journal[]); setLoading(false); if ((qd.journals as unknown[]).length < 300) { setTotalAll(allYears ? 0 : Math.max(0, (qd.total ?? 0) - (qd.journals as unknown[]).length)); return; } }
    const r = await fetch(`/api/finance/books?${qs}`).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { console.error("books load failed", { bizId, status: r?.status, d }); setLoadErr(d.error ?? "We couldn't load your entries right now."); setJournals([]); setLoading(false); return; }
    const all = (d.journals ?? []) as Journal[];
    setJournals(all); setLoading(false);
    // Entries outside the selected year are easy to miss (e.g. last year's bank statement) — count them so the page can say so
    setTotalAll(allYears ? 0 : Math.max(0, (d.total ?? 0) - all.length));
  }, [bizId, fy, allYears, ready]);

  useEffect(() => { load(); }, [load]);
  // Pushes done elsewhere in this tab (Auto-push) show here straight away
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent).detail as { bizId: string; results: Record<string, PushState> }; if (d?.bizId === bizId) setPushed(prev => ({ ...prev, ...d.results })); };
    window.addEventListener(PUSHED_EVENT, on); return () => window.removeEventListener(PUSHED_EVENT, on);
  }, [bizId]);

  function savePushed(next: Record<string, PushState>) {
    setPushed(next);
    try { localStorage.setItem(pushKey, JSON.stringify(next)); } catch { /* */ }
  }

  // "Pushed" means pushed to the company open in Tally now (see pushStatus.ts)
  const isPushed = (id: string) => !!inTally[id] || isPushedHere(pushed[id], company);

  // Reads Tally's vouchers for the loaded dates and marks FreWork entries already there
  const checkTally = useCallback(async () => {
    const own = journals.filter(j => sourceOf(j) !== "tally" && j.status === "posted");
    if (conn !== "connected" || !own.length) return;
    setChecking(true); setCheckMsg("Checking Tally for entries already there…");
    const dates = own.map(j => j.date.slice(0, 10)).sort();
    const months = monthsInRange(dates[0], dates[dates.length - 1]);
    const seen: { date: string; amount: number; ledgers: string[]; remoteId?: string | null; guid?: string | null; voucherNumber?: string }[] = [];
    let read = 0, failedMonths = 0;
    for (let i = 0; i < months.length; i++) {
      setCheckMsg(`Reading Tally vouchers ${months[i].label} (${i + 1}/${months.length})…`);
      const xml = VOUCHER_FETCH_XML(months[i].from.replace(/-/g, ""), months[i].to.replace(/-/g, ""))
        .replace("<SVEXPORTFORMAT>", company ? `<SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY><SVEXPORTFORMAT>` : "<SVEXPORTFORMAT>");
      try {
        const vouchers = parseTallyVouchers(await (await tallyFetch(`http://localhost:${port}`, xml, 30000)).text());
        for (const v of vouchers) {
          read++;
          const amt = v.lines.filter(l => l.isDeemed).reduce((s, l) => s + l.amount, 0) || v.lines.reduce((s, l) => s + l.amount, 0) / 2;
          seen.push({ date: v.date, amount: amt, ledgers: v.lines.map(l => xmlDec(l.ledgerName)), remoteId: v.remoteId ?? null, guid: v.guid ?? null, voucherNumber: v.voucherNumber || v.voucherType });
        }
      } catch { failedMonths++; }
    }
    const found = matchToTally(own.map(j => ({ id: j.id, date: j.date.slice(0, 10), amount: amountOf(j), ledgers: (j.fw_fin_journal_lines ?? []).map(l => l.fw_fin_chart_of_accounts?.name ?? ""), tallyGuid: (j as { tally_guid?: string | null }).tally_guid ?? null })), seen);
    setInTally(found);
    const n = Object.keys(found).length;
    // A "pushed" mark that Tally doesn't confirm (e.g. pushed to another company) is cleared, so Push all sends it again
    let stale = 0;
    if (!failedMonths) {
      const gone = own.filter(j => !found[j.id] && isPushedHere(pushed[j.id], company)).map(j => j.id);
      stale = gone.length;
      if (stale) {
        // functional update: no dependency on pushed, so the check never re-runs itself
        setPushed(prev => { const next = { ...prev }; for (const id of gone) delete next[id]; try { localStorage.setItem(pushKey, JSON.stringify(next)); } catch { /* */ } return next; });
        fetch("/api/finance/integrations/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, provider: "tally", target: company, results: gone.map(id => ({ journal_id: id, status: "failed", error: `Not found in Tally company ${company || "open"} — push again` })) }) }).catch(() => { /* local copy cleared */ });
      }
    }
    setCheckMsg(`Checked ${read} Tally vouchers in ${company || "the open company"}: ${n} of ${own.length} FreWork entries are already in Tally.${stale ? ` ${stale} marked "pushed" earlier aren't in this company — they're back under "Not in Tally"; use Push all to send them.` : ""}${failedMonths ? ` (${failedMonths} month${failedMonths > 1 ? "s" : ""} couldn't be read)` : ""}`);
    setChecking(false);
  }, [journals, conn, company, port]);

  useEffect(() => { if (conn === "connected" && company && !loading) checkTally(); }, [conn, company, loading, checkTally]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return journals.filter(j => {
      if (just.size) return just.has(j.id);
      if (!showDeleted && (j.reversed_by || j.reversal_of) && !cancelsInTally(j, isPushed)) return false;
      if (month && String(j.date).slice(0, 7) !== month) return false;
      if (filter === "chat" && sourceOf(j) !== "chat") return false;
      if (filter === "pending" && (isPushed(j.id) || sourceOf(j) === "tally" || j.status !== "posted" || cancelledSkip(j, isPushed))) return false;
      if (filter === "pushed" && !isPushed(j.id)) return false;
      if (!q) return true;
      return [j.entry_no, j.narration, j.reference_no, ...(j.fw_fin_journal_lines ?? []).map(l => l.fw_fin_chart_of_accounts?.name)]
        .some(v => (v ?? "").toLowerCase().includes(q));
    });
  }, [journals, filter, search, pushed, inTally, month, showDeleted, just]);

  const counts = useMemo(() => ({
    all: journals.filter(j => showDeleted || !(j.reversed_by || j.reversal_of) || cancelsInTally(j, isPushed)).length,
    chat: journals.filter(j => sourceOf(j) === "chat").length,
    pending: journals.filter(j => !isPushed(j.id) && sourceOf(j) !== "tally" && j.status === "posted" && !cancelledSkip(j, isPushed)).length,
    pushed: journals.filter(j => isPushed(j.id)).length,
  }), [journals, pushed, inTally, showDeleted]);

  // ── Tally ─────────────────────────────────────────────────────────────────
  async function push(requested: string[]) {
    if (!bizId || conn !== "connected" || !requested.length) return;
    // In Educational mode Tally rejects other dates, so don't send them at all
    const blocked = eduMode ? requested.filter(id => !eduDateOk(journals.find(j => j.id === id)?.date ?? "")) : [];
    const ids = requested.filter(id => !blocked.includes(id));
    if (!ids.length) {
      setPushMsg(`Not sent: Tally is in Educational mode and only accepts entries dated the 1st, 2nd or 31st. ${blocked.length} selected entr${blocked.length === 1 ? "y is" : "ies are"} on other dates. Activate your TallyPrime licence (or open a licensed Tally) and push again.`);
      return;
    }
    setPushing(true); setPushMsg("Checking the company open in Tally…");
    const live = await verifyOpenCompany(port, company);
    if (live) { setPushMsg(live); setPushing(false); return; }
    const tallyUrl = `http://localhost:${port}`;
    const next = { ...pushed };
    let ok = 0, failed = 0, newLedgers = 0;
    try {
      for (let b = 0; b < ids.length; b += 50) {
        const batch = ids.slice(b, b + 50);
        setPushMsg(`Preparing ${b + 1}–${b + batch.length} of ${ids.length}…`);
        const res = await fetch("/api/finance/tally-push", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ journal_ids: batch, business_id: bizId, company_name: company }),
        });
        const data = await res.json();
        if (!res.ok || !data.vouchers) throw new Error(data.error ?? "Could not prepare vouchers");

        // Create any ledgers Tally doesn't have yet (Tally ignores ones that exist)
        const ledgers = (data.all_ledger_names ?? []) as { name: string; type: string; group?: string }[];
        if (ledgers.length) {
          const masters = `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ""}</REQUESTDESC><REQUESTDATA>${ledgers.map(l => `<TALLYMESSAGE><LEDGER NAME="${xmlEsc(l.name)}" ACTION="Create"><NAME>${xmlEsc(l.name)}</NAME><PARENT>${xmlEsc(l.group ?? LEDGER_GROUP[l.type] ?? "Indirect Expenses")}</PARENT></LEDGER></TALLYMESSAGE>`).join("")}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
          try {
            const mt = await (await tallyFetch(tallyUrl, masters, 15000)).text();
            newLedgers += parseInt(mt.match(/<CREATED>\s*(\d+)/i)?.[1] ?? "0", 10);
          } catch { /* vouchers will report missing ledgers */ }
        }

        let tallyLeds: Record<string, string> | null = null;   // Tally's ledgers, read once if a voucher is refused
        for (const v of data.vouchers as { id: string; entry_no: string; xml: string; date: string; opening?: boolean }[]) {
          // Opening balances replace the ones already on Tally's ledgers — make sure that's intended
          if (v.opening && !window.confirm(`${v.entry_no} is your opening balances entry. It will SET the opening balance of each ledger in Tally${company ? ` company "${company}"` : ""} (replacing any opening balance already there), not create a voucher.\n\nDo this only if the Tally company's "Books beginning from" date is ${v.date} — e.g. a new company for this year.\n\nContinue?`)) { failed++; next[v.id] = { error: "Skipped — opening balances not sent to Tally." }; continue; }
          setPushMsg(`Pushing ${v.entry_no} (${ok + failed + 1}/${ids.length})…`);
          try {
            const text = await (await tallyFetch(tallyUrl, v.xml, 15000)).text();
            const reply = parseImportReply(text);
            if (!reply.ok) {
              let msg = explainTallyError(reply.error ?? "Tally rejected the voucher", eduMode, port, v.date);
              // Refused without a named reason (usually "exceptions"): find the ledger that doesn't match Tally
              if (/^tally rejected the voucher/i.test(reply.error ?? "") && !(eduMode && !eduDateOk(v.date))) {
                try { tallyLeds = tallyLeds ?? await readTallyLedgerGroups(tallyUrl, company || null); msg = ledgerDiagnosisMessage(diagnoseTallyLedgers(v.xml, tallyLeds)); } catch { /* keep the general message */ }
              }
              next[v.id] = { error: msg, target: company || null }; failed++;
            }
            else { next[v.id] = { at: new Date().toISOString(), target: company || null }; ok++; }
          } catch (e) {
            next[v.id] = { error: explainTallyError(e instanceof Error ? e.message : "Network error", eduMode, port), target: company || null }; failed++;
          }
          await new Promise(r => setTimeout(r, 50));
        }
      }
      const ledgerNote = newLedgers ? ` ${newLedgers} new ledger${newLedgers > 1 ? "s" : ""} created in Tally.` : "";
      const heldNote = blocked.length ? ` ${blocked.length} not sent — Educational mode only accepts the 1st, 2nd and 31st.` : "";
      setPushMsg(failed ? `${ok} pushed to Tally, ${failed} failed — reasons are shown on each row.${ledgerNote}${heldNote}` : `✓ ${ok} entr${ok === 1 ? "y" : "ies"} pushed to Tally.${ledgerNote}${heldNote}`);
    } catch (e) {
      setPushMsg(e instanceof Error ? e.message : "Push failed");
    }
    savePushed(next); setSelected(new Set()); setPushing(false);
    const results = ids.filter(id => next[id]).map(id => "at" in next[id]
      ? { journal_id: id, status: "pushed" as const, external_ref: tallyGuidFor(id) }
      : { journal_id: id, status: "failed" as const, error: (next[id] as { error: string }).error });
    if (results.length) fetch("/api/finance/integrations/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, provider: "tally", target: company, results }) }).catch(() => { /* kept locally */ });
  }

  const selectable = visible.filter(j => j.status === "posted" && !j.reversed_by);
  const allChecked = selectable.length > 0 && selectable.every(j => selected.has(j.id));
  const selectedTallyOrigin = [...selected].filter(id => sourceOf(journals.find(j => j.id === id)!) === "tally").length;
  // A deleted entry never in Tally (and its cancellation) has nothing to send; a cancellation of an entry already in Tally is sent, to cancel it there too
  const pendingIds = journals.filter(j => !isPushed(j.id) && sourceOf(j) !== "tally" && j.status === "posted" && !(j.reversed_by && !isPushed(j.id)) && !(j.reversal_of && !isPushed(j.reversal_of))).map(j => j.id);
  const deletedCount = journals.filter(j => j.reversed_by).length;
  async function openChange() {
    setChgOpen(true); setChgMsg(""); setChgType(""); setChgFrom(""); setChgTo("");
    if (!ledgers.length && bizId) {
      const { data } = await supabase.from("fw_fin_chart_of_accounts").select("id,name").eq("business_id", bizId).eq("is_group", false).order("name").limit(3000);
      setLedgers((data ?? []) as { id: string; name: string }[]);
    }
  }
  async function changeSelected() {
    const fromId = ledgers.find(l => l.name === chgFrom)?.id ?? "", toId = ledgers.find(l => l.name.toLowerCase() === chgTo.trim().toLowerCase())?.id ?? "";
    if (!chgType && !(chgFrom && chgTo)) { setChgMsg("Choose a new voucher type, or a ledger to replace and the ledger to use instead."); return; }
    if (chgFrom && !toId) { setChgMsg(`“${chgTo}” isn't one of your ledgers — pick one from the list (create it first in Chart of accounts if needed).`); return; }
    if (chgReason.trim().length < 4) { setChgMsg("Type why you are changing these entries (for the audit trail)."); return; }
    setChgBusy(true); setChgMsg("");
    const r = await fetch("/api/finance/journals/bulk-edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, journal_ids: [...selected], reason: chgReason.trim(), type: chgType || null, from_account_id: chgFrom ? fromId : null, to_account_id: chgFrom ? toId : null }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setChgBusy(false);
    if (!r?.ok) { setChgMsg(d.error ?? "Couldn't change these entries. Nothing was changed."); return; }
    const fails = ((d.results ?? []) as { entry_no: string; ok: boolean; error?: string }[]).filter(x => !x.ok);
    setChgOpen(false); setChgReason(""); setSelected(new Set());
    setPushMsg(`✓ ${d.changed} entr${d.changed === 1 ? "y" : "ies"} changed (new corrected entries posted; the originals are cancelled and kept in the audit log).${fails.length ? ` Not changed: ${fails.slice(0, 3).map(f => `${f.entry_no} — ${f.error}`).join("; ")}${fails.length > 3 ? ` +${fails.length - 3} more` : ""}.` : ""}`);
    load();
  }
  async function deleteSelected() {
    if (!bizId || delReason.trim().length < 4) { setDelMsg("Type why these entries are being deleted (at least a few words)."); return; }
    setDeleting(true); setDelMsg("");
    const ids = [...selected];
    const r = await fetch("/api/finance/journals/delete-bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, journal_ids: ids, reason: delReason.trim() }) }).catch(() => null);
    const d = await r?.json().catch(() => ({})) ?? {};
    setDeleting(false);
    if (!r?.ok) { setDelMsg(d.error ?? "Couldn't delete. Nothing was changed."); return; }
    const fails = ((d.results ?? []) as { entry_no: string; ok: boolean; error?: string }[]).filter(x => !x.ok);
    setDelOpen(false); setDelReason(""); setSelected(new Set());
    setPushMsg(`✓ ${d.deleted} entr${d.deleted === 1 ? "y" : "ies"} deleted (cancelled, kept in the audit log).${fails.length ? ` Not deleted: ${fails.slice(0, 3).map(f => `${f.entry_no} — ${f.error}`).join("; ")}${fails.length > 3 ? ` +${fails.length - 3} more` : ""}.` : ""}`);
    load();
  }

  const chip = (active: boolean, color = GOLD): React.CSSProperties => ({
    background: active ? `${color}22` : "#FFFFFF", border: `1px solid ${active ? color + "66" : BORDER}`,
    color: active ? color : MUTED, padding: "5px 12px", borderRadius: 7, cursor: "pointer", fontWeight: 600, fontSize: "0.78rem", fontFamily: "inherit", whiteSpace: "nowrap",
  });
  const btn = (bg: string, fg = "#F4EFE4", disabled = false): React.CSSProperties => ({
    background: bg, color: fg, border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, fontSize: "0.8rem",
    cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1, fontFamily: "inherit", whiteSpace: "nowrap",
  });

  const T = { ink: "#10241F", green: "#12352D", tile: "#1C3D35", gold: "#C9A24A", goldInk: "#865C1B", cream: "#F4EFE4", paper: "#FFFDF8", band: "#F3ECDD", line: "#E6DFD0", pos: "#0B7A55", neg: "#B4321F", muted: "#5E6B66", mint: "#7FE0B4" };
  const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
  const SANS = "'Manrope',system-ui,sans-serif";
  const on = conn === "connected";
  const ghost = (dis = false): React.CSSProperties => ({ height: 42, padding: "0 18px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.28)", background: "transparent", color: "#FFFFFF", fontFamily: SANS, fontSize: "0.92rem", fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 8, cursor: dis ? "not-allowed" : "pointer", opacity: dis ? 0.5 : 1 });
  const goldBtn: React.CSSProperties = { ...ghost(), background: T.gold, color: T.ink, border: "none" };
  const fchip = (active: boolean): React.CSSProperties => ({ height: 34, padding: "0 14px", borderRadius: 999, border: `1px solid ${active ? T.green : T.line}`, background: active ? T.green : T.paper, color: active ? "#FFFFFF" : T.ink, fontFamily: SANS, fontSize: "0.86rem", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" });
  // Voucher type → pill colours
  const TYPE_TONE: Record<string, [string, string]> = { sales: ["#E3F3EC", "#0B7A55"], receipt: ["#E6EEFB", "#2753A6"], payment: ["#FBE9DA", "#A3541C"], purchase: ["#EFE9FA", "#5B4BC4"], contra: ["#E2F1F1", "#1D6F6F"], expense: ["#FBE9DA", "#A3541C"], credit_note: ["#FBE3DE", "#B4321F"], debit_note: ["#FBE3DE", "#B4321F"], journal: ["#EEF0EF", "#4A5651"] };
  const months = [...new Set(journals.map(j => String(j.date).slice(0, 7)))].sort().reverse();
  const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  // Day groups of the entries drawn so far (newest first), each with its day total
  const days: { date: string; items: Journal[]; total: number }[] = [];
  for (const j of visible.slice(0, shown)) {
    const d = String(j.date).slice(0, 10);
    const g = days[days.length - 1];
    if (g && g.date === d) { g.items.push(j); g.total += amountOf(j); } else days.push({ date: d, items: [j], total: amountOf(j) });
  }
  const newCount = journals.filter(j => sourceOf(j) !== "tally" && j.status === "posted").length;

  function exportCsv() {
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["Date", "Voucher no.", "Type", "Narration", "Debit", "Credit", "Amount", "Source", "Tally"]];
    for (const j of visible) {
      const ls = j.fw_fin_journal_lines ?? [];
      rows.push([String(j.date).slice(0, 10), j.entry_no, TYPE_LABEL[j.type] ?? j.type, j.narration ?? "",
        ls.filter(l => l.dr_amount > 0).map(l => l.fw_fin_chart_of_accounts?.name ?? "").join("; "),
        ls.filter(l => l.cr_amount > 0).map(l => l.fw_fin_chart_of_accounts?.name ?? "").join("; "),
        String(amountOf(j)), sourceOf(j) === "tally" ? "From Tally" : sourceOf(j) === "chat" ? "From chat" : "Manual", isPushed(j.id) ? "Pushed" : ""]);
    }
    const blob = new Blob(["﻿" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `Day-book-${(bizName || "books").replace(/[^A-Za-z0-9]+/g, "-")}${month ? `-${month}` : ""}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  const tiles: { l: string; v: number; sub: React.ReactNode; c: string; lc?: string; bar?: number }[] = [
    { l: "Total entries", v: counts.all, sub: <><span aria-hidden="true" style={{ color: T.gold }}>●</span> {counts.chat.toLocaleString("en-IN")} captured from chat</>, c: "#FFFFFF" },
    { l: "Pushed to Tally", v: counts.pushed, bar: newCount ? counts.pushed / newCount : 0, sub: <>{counts.pushed} of {newCount} new entries synced</>, c: T.mint, lc: T.mint },
    { l: "Waiting to push", v: counts.pending, bar: newCount ? counts.pending / newCount : 0, sub: <>Not yet in Tally</>, c: "#F2D58A", lc: "#F2D58A" },
  ];
  const tallyPill: [string, string] = conn === "connecting" ? ["Connecting…", "#F2D58A"] : on ? ["Connected", T.mint] : conn === "error" ? ["Not reachable", "#F3A58F"] : company ? ["Not checked", "#F2D58A"] : ["Not set up", "#F3A58F"];
  const GRID = "28px 150px minmax(0,1fr) 170px 150px";

  return (
    <div style={{ minHeight: "100vh", background: T.cream, color: T.ink, fontFamily: SANS }}>
      <style>{`.bk-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,1.6fr);gap:16px}@media(max-width:1100px){.bk-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}.bk-tiles>:last-child{grid-column:1/-1}}@media(max-width:640px){.bk-tiles{grid-template-columns:1fr}.bk-grid{grid-template-columns:28px minmax(0,1fr) auto !important}.bk-src,.bk-vh{display:none !important}}.bk-row:hover{background:#FBF6EC}.bk-sync{border:1px solid rgba(201,162,74,0.35);border-radius:18px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;background:linear-gradient(160deg,rgba(201,162,74,0.10),rgba(0,0,0,0.18))}.bk-sync-go{height:46px;padding:0 20px;border-radius:12px;border:none;background:${T.gold};color:${T.ink};font-family:inherit;font-size:0.98rem;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;text-decoration:none;box-shadow:0 10px 24px -14px rgba(201,162,74,0.9)}.bk-sync-go:hover{filter:brightness(1.06)}.bk-sync-go:focus-visible,.bk-sync-lk:focus-visible{outline:2px solid #FFFFFF;outline-offset:2px}.bk-sync-lk{background:none;border:none;padding:0;color:#E9C27A;font:inherit;cursor:pointer;text-decoration:none}.bk-sync-lk:hover{text-decoration:underline}.bk-push{height:32px;padding:0 12px;border-radius:999px;font-family:inherit;font-size:0.8rem;font-weight:800;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;background:#FFFFFF}.bk-row:focus-visible{outline:2px solid #C9A24A;outline-offset:-2px}`}</style>
      {/* Dark header: summary and Tally status */}
      <header style={{ background: T.green, color: "#FFFFFF" }}>
        <div style={{ maxWidth: 1400, margin: "0 auto", padding: "30px 28px 34px", display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 280 }}>
              <div style={{ fontSize: "0.75rem", letterSpacing: "0.22em", color: T.gold, fontWeight: 800 }}>BOOKS · DAY BOOK{bizName ? ` · ${bizName.toUpperCase()}` : ""}</div>
              <h1 style={{ margin: "6px 0 4px", fontFamily: SERIF, fontSize: "clamp(1.9rem,3.6vw,2.7rem)", fontWeight: 700, lineHeight: 1.1, textWrap: "balance" }}>Every voucher, one ledger of truth</h1>
              <div style={{ fontSize: "0.98rem", color: "#C9D3CE" }}>Entries from chat and Tally, side by side — review, select and push in one place.</div>
            </div>
            <button onClick={exportCsv} disabled={!visible.length} style={ghost(!visible.length)} title="Download the entries shown as a CSV (opens in Excel)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Export
            </button>
            <Link href="/finance/chat-book" style={goldBtn}><span aria-hidden="true" style={{ fontSize: "1.1rem" }}>+</span> New entry</Link>
          </div>
          <div className="bk-tiles">
            {tiles.map(t => (
              <div key={t.l} style={{ background: T.tile, border: "1px solid rgba(255,255,255,0.08)", borderRadius: 16, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: "0.88rem", color: t.lc ?? "#DCE4E0" }}>{t.l}</div>
                <div style={{ fontFamily: SERIF, fontSize: "2.6rem", color: t.c, lineHeight: 1.1, fontVariantNumeric: "tabular-nums" }}>{loading ? "—" : t.v.toLocaleString("en-IN")}</div>
                {t.bar !== undefined && <div style={{ height: 5, borderRadius: 999, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}><div style={{ width: `${Math.min(100, Math.round(t.bar * 100))}%`, minWidth: t.v ? 8 : 0, height: "100%", background: t.c }} /></div>}
                <div style={{ fontSize: "0.84rem", color: "#C9D3CE" }}>{t.sub}</div>
              </div>
            ))}
            <div className="bk-sync">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(201,162,74,0.16)", color: T.gold, display: "grid", placeItems: "center", flexShrink: 0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h11l-3-3M20 17H9l3 3" /></svg>
                </span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span style={{ fontFamily: SERIF, fontSize: "1.25rem", lineHeight: 1.2 }}>Tally</span>
                  <span style={{ fontSize: "0.82rem", color: "#C9D3CE", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{company || "Not set up yet"}</span>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, background: "rgba(255,255,255,0.08)", border: `1px solid ${tallyPill[1]}55`, color: tallyPill[1], fontSize: "0.76rem", fontWeight: 800, whiteSpace: "nowrap" }}><span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: tallyPill[1] }} />{tallyPill[0]}</span>
              </div>
              {on && eduMode && <span style={{ alignSelf: "flex-start", fontSize: "0.75rem", fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: "rgba(242,213,138,0.18)", color: "#F2D58A" }}>Educational mode — only the 1st, 2nd and 31st are accepted</span>}
              {!on ? (<>
                <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                  {["Open Tally with your company loaded", "Keep the FreWork Tally Bridge running", `Press ${company ? "Reconnect" : "Set up Tally"}`].map((s, i) => (
                    <li key={s} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.92rem", color: "#E7ECE9" }}>
                      <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${T.gold}`, color: T.gold, display: "grid", placeItems: "center", fontSize: "0.78rem", fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>{s}
                    </li>
                  ))}
                </ol>
                {company
                  ? <button onClick={() => connectTally({ preferName: bizName })} disabled={conn === "connecting"} className="bk-sync-go" style={{ opacity: conn === "connecting" ? 0.6 : 1 }}>{conn === "connecting" ? "Connecting…" : "Reconnect to Tally"}</button>
                  : <Link href="/finance/tally?redirect=/finance/books" className="bk-sync-go">Set up Tally</Link>}
              </>) : (() => {
                const failedN = pendingIds.filter(id => { const x = pushed[id]; return !!x && "error" in x; }).length;
                const waitN = pendingIds.length - failedN, doneN = counts.pushed, all = Math.max(1, doneN + pendingIds.length);
                const m = pushing ? pushMsg.match(/\((\d+)\/(\d+)\)/) : null;
                const pct = m ? Math.round((Number(m[1]) - 1) / Math.max(1, Number(m[2])) * 100) : 0;
                return (<>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ fontFamily: SERIF, fontSize: "2.3rem", lineHeight: 1, color: pendingIds.length ? T.gold : "#8FD9B6", fontVariantNumeric: "tabular-nums" }}>{pendingIds.length ? pendingIds.length.toLocaleString("en-IN") : "✓"}</span>
                    <span style={{ fontSize: "0.95rem", color: "#E7ECE9" }}>{pendingIds.length ? `entr${pendingIds.length === 1 ? "y" : "ies"} to push` : "Everything is in Tally"}</span>
                  </div>
                  <div aria-hidden="true" style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", background: "rgba(255,255,255,0.12)", gap: 2 }}>
                    {doneN > 0 && <span style={{ width: `${doneN / all * 100}%`, background: "#5DCAA5" }} />}
                    {waitN > 0 && <span style={{ width: `${waitN / all * 100}%`, minWidth: 6, background: T.gold }} />}
                    {failedN > 0 && <span style={{ width: `${failedN / all * 100}%`, minWidth: 6, background: "#F08C7A" }} />}
                  </div>
                  <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: "0.8rem", color: "#C9D3CE" }}>
                    <span><b style={{ color: "#5DCAA5" }}>●</b> {doneN.toLocaleString("en-IN")} in Tally</span>
                    <span><b style={{ color: T.gold }}>●</b> {waitN.toLocaleString("en-IN")} waiting</span>
                    {failedN > 0 && <span><b style={{ color: "#F08C7A" }}>●</b> {failedN} failed</span>}
                  </div>
                  {pushing
                    ? <div className="bk-sync-go" role="status" aria-live="polite" style={{ position: "relative", overflow: "hidden", cursor: "default" }}>
                        <span aria-hidden="true" style={{ position: "absolute", inset: 0, width: `${pct}%`, background: "rgba(255,255,255,0.35)", transition: "width .3s" }} />
                        <span style={{ position: "relative" }}>{m ? `Pushing ${m[1]} of ${m[2]}…` : "Getting ready…"}</span>
                      </div>
                    : <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button onClick={() => push(pendingIds)} disabled={!pendingIds.length} className="bk-sync-go" style={{ flex: "1 1 180px", opacity: pendingIds.length ? 1 : 0.45, cursor: pendingIds.length ? "pointer" : "default" }}>
                          {pendingIds.length ? <>Push {pendingIds.length.toLocaleString("en-IN")} to Tally <span aria-hidden="true">→</span></> : "Nothing to push"}
                        </button>
                        {failedN > 0 && waitN > 0 && <button onClick={() => push(pendingIds.filter(id => { const x = pushed[id]; return !!x && "error" in x; }))} style={{ ...ghost(), height: 46, border: "1px solid #F08C7A", color: "#FFD7CF" }}>Retry {failedN} failed</button>}
                      </div>}
                </>);
              })()}
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: "0.84rem", fontWeight: 700 }}>
                <a href="/finance/tally?redirect=/finance/books" className="bk-sync-lk" title="Bring Tally's vouchers into FreWork. Entries FreWork pushed to Tally are skipped.">Import from Tally</a>
                {company && on && <button onClick={() => connectTally({ preferName: bizName })} className="bk-sync-lk">Recheck</button>}
                {company && <Link href="/finance/tally?redirect=/finance/books" className="bk-sync-lk">Settings</Link>}
              </div>
            </div>
          </div>
        </div>
      </header>

      <div style={{ maxWidth: 1400, margin: "0 auto", padding: "24px 28px 3rem", display: "flex", flexDirection: "column", gap: 14 }}>
        {on && eduMode && (
          <div style={{ fontSize: "0.88rem", color: T.goldInk, background: "#FFF4DB", border: "1px solid #EBD9A8", borderRadius: 12, padding: "0.7rem 1rem", lineHeight: 1.55 }}>
            <strong>Tally is running in Educational mode.</strong> It only accepts vouchers dated the 1st, 2nd or 31st of a month. Activate your TallyPrime licence (or open a licensed Tally) to push these entries — FreWork won&apos;t change your entry dates to get around this.
          </div>
        )}
        {on && (checkMsg || checking) && <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontSize: "0.88rem", color: T.muted, background: T.paper, border: `1px solid ${T.line}`, borderRadius: 12, padding: "0.55rem 1rem" }}><span>{checking ? "⟳ " : "✓ "}{checkMsg}</span><div style={{ flex: 1 }} />{!checking && <button onClick={checkTally} style={fchip(false)}>Check Tally again</button>}</div>}
        {pushMsg && <div style={{ fontSize: "0.9rem", color: pushMsg.startsWith("✓") ? T.pos : T.goldInk, background: T.paper, border: `1px solid ${T.line}`, borderRadius: 12, padding: "0.6rem 1rem" }}>{pushMsg}</div>}

        {/* Filters · search · period */}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div role="tablist" aria-label="Show entries" style={{ display: "inline-flex", gap: 2, padding: 4, borderRadius: 14, background: T.band, border: `1px solid ${T.line}`, flexWrap: "wrap" }}>
            {([["all", "All", counts.all], ["chat", "From chat", counts.chat], ["pending", "Not in Tally", counts.pending], ["pushed", "Pushed", counts.pushed]] as const).map(([k, l, n]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} style={{ height: 36, padding: "0 14px", borderRadius: 10, border: "none", background: filter === k ? T.green : "transparent", color: filter === k ? "#FFFFFF" : T.ink, fontFamily: SANS, fontSize: "0.88rem", fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
                {l}<span style={{ minWidth: 22, height: 20, padding: "0 7px", borderRadius: 999, background: filter === k ? T.gold : "#FFFFFF", color: T.ink, fontSize: "0.75rem", fontWeight: 800, display: "inline-grid", placeItems: "center", fontVariantNumeric: "tabular-nums" }}>{n.toLocaleString("en-IN")}</span>
              </button>
            ))}
          </div>
          {deletedCount > 0 && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: "0.86rem", fontWeight: 700, color: T.ink, cursor: "pointer" }}>
              <input type="checkbox" checked={showDeleted} onChange={e => setShowDeleted(e.target.checked)} style={{ width: 16, height: 16, accentColor: T.green }} />
              Show cancelled ({deletedCount})
            </label>
          )}
          <div style={{ flex: 1 }} />
          <label style={{ position: "relative", flex: "1 1 300px", maxWidth: 440 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)" }}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search entry no., narration, account…" aria-label="Search entries" style={{ width: "100%", height: 44, background: T.paper, border: `1px solid ${T.line}`, color: T.ink, padding: "0 16px 0 40px", borderRadius: 12, fontSize: "0.92rem", fontFamily: SANS, outline: "none", boxSizing: "border-box" }} />
          </label>
          <select aria-label="Month" value={month} onChange={e => setMonth(e.target.value)} style={{ height: 44, borderRadius: 12, border: `1px solid ${T.line}`, background: T.paper, color: T.ink, padding: "0 12px", fontFamily: SANS, fontSize: "0.92rem", fontWeight: 700 }}>
            <option value="">All months</option>
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <select aria-label="Financial year" value={allYears ? "all" : fy?.id ?? ""} onChange={e => { setMonth(""); if (e.target.value === "all") setAllYears(true); else { setAllYears(false); setFy(fys.find(f => f.id === e.target.value) ?? null); } }} style={{ height: 44, borderRadius: 12, border: `1px solid ${T.line}`, background: T.paper, color: T.ink, padding: "0 12px", fontFamily: SANS, fontSize: "0.92rem", fontWeight: 700 }}>
            <option value="all">All years</option>
            {fys.map(f => <option key={f.id} value={f.id}>FY {f.label.replace(/^FY\s*/i, "")}</option>)}
          </select>
        </div>

        {selected.size > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: T.green, color: "#FFFFFF", borderRadius: 12, padding: "10px 16px", flexWrap: "wrap", position: "sticky", top: 12, zIndex: 5 }}>
            <b>{selected.size} selected</b>
            {selectedTallyOrigin > 0 && <span style={{ color: "#F2D58A", fontSize: "0.88rem" }}>{selectedTallyOrigin} came from Tally — pushing them back will duplicate them.</span>}
            <div style={{ flex: 1 }} />
            <button onClick={() => setSelected(new Set())} style={ghost()}>Clear</button>
            <button onClick={openChange} style={ghost()}>Change type / ledger</button>
            <button onClick={() => { setDelOpen(true); setDelMsg(""); }} style={{ ...ghost(), border: "1px solid #F3B4A8", color: "#FFD7CF" }}>Delete {selected.size}</button>
            <button onClick={() => push([...selected])} disabled={!on || pushing} title={on ? "" : "Connect to Tally first"} style={{ ...goldBtn, opacity: !on || pushing ? 0.5 : 1 }}>{pushing ? "Pushing…" : `Push ${selected.size} to Tally`}</button>
          </div>
        )}

        {chgOpen && (() => {
          const chosen = journals.filter(j => selected.has(j.id));
          const inTallyNow = chosen.filter(j => isPushed(j.id)).length;
          const used = [...new Set(chosen.flatMap(j => (j.fw_fin_journal_lines ?? []).map(l => l.fw_fin_chart_of_accounts?.name).filter((n): n is string => !!n)))].sort();
          const sel: React.CSSProperties = { height: 42, borderRadius: 10, border: `1px solid ${T.line}`, padding: "0 10px", fontSize: "0.95rem", fontFamily: SANS, color: T.ink, background: "#FFFFFF", width: "100%" };
          return (
            <div role="dialog" aria-modal="true" aria-label="Change entries" style={{ position: "fixed", inset: 0, zIndex: 9000, background: "rgba(15,43,37,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => !chgBusy && setChgOpen(false)}>
              <div onClick={e => e.stopPropagation()} style={{ background: T.paper, color: T.ink, borderRadius: 18, width: "100%", maxWidth: 560, padding: 22, display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 30px 80px -30px rgba(0,0,0,0.6)", maxHeight: "92vh", overflowY: "auto" }}>
                <div style={{ fontFamily: SERIF, fontSize: "1.35rem", fontWeight: 700 }}>Change {chosen.length} entr{chosen.length === 1 ? "y" : "ies"}</div>
                <div style={{ fontSize: "0.88rem", color: T.muted, lineHeight: 1.55 }}>Posted entries aren&apos;t rewritten: each is replaced by a corrected copy (same date, amounts and narration) and the original is cancelled. Both stay in the audit log with your reason.</div>
                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.82rem", fontWeight: 700 }}>Voucher type
                  <select value={chgType} onChange={e => setChgType(e.target.value)} style={sel}>
                    <option value="">Keep as it is</option>
                    {[["journal", "Journal"], ["payment", "Payment"], ["receipt", "Receipt"], ["sales", "Sales"], ["purchase", "Purchase"], ["contra", "Contra"], ["debit_note", "Debit note"], ["credit_note", "Credit note"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.82rem", fontWeight: 700 }}>Replace ledger
                    <select value={chgFrom} onChange={e => setChgFrom(e.target.value)} style={sel}>
                      <option value="">No ledger change</option>
                      {used.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.82rem", fontWeight: 700 }}>With
                    <input list="books-ledgers" value={chgTo} onChange={e => setChgTo(e.target.value)} disabled={!chgFrom} placeholder={chgFrom ? "Type to search your ledgers" : "Choose a ledger to replace first"} style={sel} />
                    <datalist id="books-ledgers">{ledgers.map(l => <option key={l.id} value={l.name} />)}</datalist>
                  </label>
                </div>
                {inTallyNow > 0 && <div style={{ fontSize: "0.86rem", background: "#FFF4DB", border: "1px solid #F2D29B", color: "#5C3E00", borderRadius: 10, padding: "9px 11px", lineHeight: 1.5 }}>⚠ {inTallyNow} of these {inTallyNow === 1 ? "is" : "are"} already in Tally. After changing, delete the old voucher{inTallyNow === 1 ? "" : "s"} in Tally (or push the cancellations) before pushing the corrected ones, so nothing is counted twice.</div>}
                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.82rem", fontWeight: 700 }}>Why? <span style={{ fontWeight: 500, color: T.muted }}>Saved in the audit log.</span>
                  <input value={chgReason} onChange={e => setChgReason(e.target.value)} placeholder="e.g. Expense bills should be Journal so Tally accepts them" maxLength={300} style={sel} />
                </label>
                {chgMsg && <div role="alert" style={{ fontSize: "0.86rem", fontWeight: 700, color: T.neg }}>{chgMsg}</div>}
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <button onClick={() => setChgOpen(false)} disabled={chgBusy} style={{ height: 42, padding: "0 16px", borderRadius: 10, border: `1px solid ${T.line}`, background: "#FFFFFF", color: T.ink, fontWeight: 700, fontFamily: SANS, cursor: "pointer" }}>Cancel</button>
                  <button onClick={changeSelected} disabled={chgBusy} style={{ height: 42, padding: "0 18px", borderRadius: 10, border: "none", background: T.green, color: "#FFFFFF", fontWeight: 800, fontFamily: SANS, cursor: chgBusy ? "wait" : "pointer", opacity: chgBusy ? 0.6 : 1 }}>{chgBusy ? "Changing…" : `Change ${chosen.length}`}</button>
                </div>
              </div>
            </div>
          );
        })()}

        {delOpen && (() => {
          const chosen = journals.filter(j => selected.has(j.id));
          const inTallyNow = chosen.filter(j => isPushed(j.id)).length;
          const total = chosen.reduce((s0, j) => s0 + Number(j.total_debit ?? 0), 0);
          return (
            <div role="dialog" aria-modal="true" aria-label="Delete entries" style={{ position: "fixed", inset: 0, zIndex: 9000, background: "rgba(15,43,37,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => !deleting && setDelOpen(false)}>
              <div onClick={e => e.stopPropagation()} style={{ background: T.paper, color: T.ink, borderRadius: 18, width: "100%", maxWidth: 520, padding: 22, display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 30px 80px -30px rgba(0,0,0,0.6)" }}>
                <div style={{ fontFamily: SERIF, fontSize: "1.35rem", fontWeight: 700 }}>Delete {chosen.length} entr{chosen.length === 1 ? "y" : "ies"}?</div>
                <div style={{ fontSize: "0.9rem", color: T.muted, lineHeight: 1.55 }}>
                  Total {fmt(total)}: {chosen.slice(0, 4).map(j => j.entry_no).join(", ")}{chosen.length > 4 ? ` +${chosen.length - 4} more` : ""}.<br />
                  Each entry is cancelled by a reversing entry on the same date, so your books, reports and GST no longer count it. Both stay on record, and the audit log keeps who deleted it, when and why.
                </div>
                {inTallyNow > 0 && <div style={{ fontSize: "0.86rem", background: "#FFF4DB", border: "1px solid #F2D29B", color: "#5C3E00", borderRadius: 10, padding: "9px 11px", lineHeight: 1.5 }}>⚠ {inTallyNow} of these {inTallyNow === 1 ? "is" : "are"} already in Tally. After deleting, push the cancellation entries (under “Not in Tally”) to cancel {inTallyNow === 1 ? "it" : "them"} in Tally too — or delete {inTallyNow === 1 ? "it" : "them"} in Tally yourself.</div>}
                <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.82rem", fontWeight: 700 }}>
                  Why are you deleting {chosen.length === 1 ? "it" : "them"}? <span style={{ fontWeight: 500, color: T.muted }}>Saved in the audit log.</span>
                  <input autoFocus value={delReason} onChange={e => setDelReason(e.target.value)} placeholder="e.g. Posted twice — wrong GST from first upload" maxLength={300} style={{ height: 42, borderRadius: 10, border: `1px solid ${T.line}`, padding: "0 12px", fontSize: "0.95rem", fontFamily: SANS, color: T.ink }} />
                </label>
                {delMsg && <div role="alert" style={{ fontSize: "0.86rem", fontWeight: 700, color: T.neg }}>{delMsg}</div>}
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <button onClick={() => setDelOpen(false)} disabled={deleting} style={{ height: 42, padding: "0 16px", borderRadius: 10, border: `1px solid ${T.line}`, background: "#FFFFFF", color: T.ink, fontWeight: 700, fontFamily: SANS, cursor: "pointer" }}>Cancel</button>
                  <button onClick={deleteSelected} disabled={deleting || delReason.trim().length < 4} style={{ height: 42, padding: "0 18px", borderRadius: 10, border: "none", background: T.neg, color: "#FFFFFF", fontWeight: 800, fontFamily: SANS, cursor: deleting ? "wait" : "pointer", opacity: deleting || delReason.trim().length < 4 ? 0.55 : 1 }}>{deleting ? "Deleting…" : `Delete ${chosen.length}`}</button>
                </div>
              </div>
            </div>
          );
        })()}

        {just.size > 0 && (() => {
          const mine = journals.filter(j => just.has(j.id));
          const inT = mine.filter(j => isPushed(j.id)).length;
          const toPush = mine.filter(j => !isPushed(j.id) && j.status === "posted" && !j.reversed_by).map(j => j.id);
          const auto = !!bizId && tallyAutoPushOn(bizId);
          return (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: "#E9F3EE", border: "1px solid #C8E2D5", color: T.ink, borderRadius: 14, padding: "12px 16px" }}>
              <span style={{ flex: 1, minWidth: 240, fontSize: "0.95rem" }}>
                <b>✓ {mine.length || just.size} entr{(mine.length || just.size) === 1 ? "y" : "ies"} just posted.</b>{" "}
                {inT ? `${inT} already in Tally${auto ? " (auto-push)" : ""}. ` : ""}
                {toPush.length ? (auto ? `Auto-push is on — the other ${toPush.length} will be sent shortly, or push them now.` : `${toPush.length} not in Tally yet.`) : inT ? "All of them are in Tally." : ""}
                {!mine.length && " (They're in another financial year — choose it above.)"}
              </span>
              {toPush.length > 0 && <button onClick={() => push(toPush)} disabled={!on || pushing} title={on ? "" : "Connect to Tally first"} style={{ ...goldBtn, opacity: !on || pushing ? 0.5 : 1 }}>{pushing ? "Pushing…" : `Push ${toPush.length} to Tally`}</button>}
              <button onClick={() => { setJust(new Set()); clearJustPosted(); window.history.replaceState(null, "", "/finance/books"); }} style={{ height: 42, padding: "0 16px", borderRadius: 10, border: `1px solid ${T.line}`, background: "#FFFFFF", color: T.ink, fontWeight: 700, cursor: "pointer" }}>Show all entries</button>
            </div>
          );
        })()}

        {/* Day book */}
        <div style={{ background: T.paper, border: `1px solid ${T.line}`, borderRadius: 16, overflow: "hidden", boxShadow: "0 14px 34px -30px rgba(15,43,37,0.6)" }}>
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: T.muted, fontStyle: "italic" }}>Loading entries…</div>
          ) : loadErr ? (
            <div style={{ padding: "3rem", textAlign: "center", color: T.muted, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}><span>{loadErr}</span><button onClick={load} style={fchip(true)}>Try again</button></div>
          ) : visible.length === 0 ? (
            <div style={{ padding: "3rem", textAlign: "center", color: T.muted, lineHeight: 1.8 }}>
              No entries {filter !== "all" || month ? "match this filter" : allYears ? "yet" : `in ${fy?.label ?? "this year"}`}.<br />
              <Link href="/finance/chat-book" style={{ color: T.goldInk, fontWeight: 700 }}>Book a transaction by chat →</Link>
            </div>
          ) : (<>
            <div className="bk-grid" style={{ display: "grid", gridTemplateColumns: GRID, gap: 16, alignItems: "center", padding: "12px 20px", borderBottom: `1px solid ${T.line}`, fontSize: "0.75rem", letterSpacing: "0.12em", fontWeight: 800, color: T.muted }}>
              <input type="checkbox" aria-label="Select all posted" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(selectable.map(j => j.id)))} style={{ width: 17, height: 17, accentColor: T.green }} />
              <span className="bk-vh">VOUCHER</span><span>PARTICULARS</span><span style={{ textAlign: "right" }}>AMOUNT</span><span className="bk-src" style={{ textAlign: "right" }}>SOURCE</span>
            </div>
            {days.map(day => {
              const dt = new Date(`${day.date}T00:00:00`);
              return (
                <Fragment key={day.date}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "12px 20px", background: T.band, borderBottom: `1px solid ${T.line}`, flexWrap: "wrap" }}>
                    <b style={{ fontFamily: SERIF, fontSize: "1.08rem" }}>{dt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</b>
                    <span style={{ fontSize: "0.84rem", color: T.muted }}>{dt.toLocaleDateString("en-IN", { weekday: "long" })} · {day.items.length} entr{day.items.length === 1 ? "y" : "ies"}</span>
                    <span style={{ flex: 1 }} />
                    <span style={{ fontSize: "0.84rem", color: T.muted }}>Day total</span>
                    <b style={{ fontFamily: SERIF, fontSize: "1.02rem", fontVariantNumeric: "tabular-nums" }}>{fmt(day.total)}</b>
                  </div>
                  {day.items.map(j => {
                    const src = sourceOf(j);
                    const p = pushed[j.id];
                    const pv = pushView(p, company);
                    const lines = j.fw_fin_journal_lines ?? [];
                    const drNames = lines.filter(l => l.dr_amount > 0).map(l => l.fw_fin_chart_of_accounts?.name ?? "?");
                    const crNames = lines.filter(l => l.cr_amount > 0).map(l => l.fw_fin_chart_of_accounts?.name ?? "?");
                    const open = expanded === j.id;
                    const failed = p && "error" in p;
                    const done = src === "tally" || !!inTally[j.id] || pv.kind === "pushed";
                    const tone = TYPE_TONE[j.type] ?? TYPE_TONE.journal;
                    const srcPill = src === "tally" ? "From Tally" : inTally[j.id] ? `In Tally${inTally[j.id].vno ? ` · ${inTally[j.id].vno}` : ""}` : pv.kind === "pushed" ? `Pushed ${new Date(pv.at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}` : src === "chat" ? "From chat" : "Manual";
                    const nameChip = (side: "Dr" | "Cr", names: string[]) => (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span style={{ flexShrink: 0, fontSize: "0.75rem", fontWeight: 800, padding: "1px 6px", borderRadius: 5, background: side === "Dr" ? "#EEF0EF" : "#FBEBD2", color: side === "Dr" ? "#4A5651" : "#865C1B" }}>{side}</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{names.join(", ")}</span>
                      </span>
                    );
                    return (
                      <Fragment key={j.id}>
                        <div className="bk-row bk-grid" tabIndex={0} onClick={() => setExpanded(open ? null : j.id)} onKeyDown={e => { if (e.key === "Enter") setExpanded(open ? null : j.id); }}
                          style={{ display: "grid", gridTemplateColumns: GRID, gap: 16, alignItems: "center", padding: "14px 20px", borderBottom: `1px solid ${T.line}`, cursor: "pointer", background: failed ? "#FCF3F0" : open ? "#FBF6EC" : undefined }}>
                          <span onClick={e => e.stopPropagation()} style={{ display: "flex" }}>
                            <input type="checkbox" aria-label={`Select ${j.entry_no}`} disabled={j.status !== "posted"} checked={selected.has(j.id)} onChange={() => setSelected(s => { const n = new Set(s); if (n.has(j.id)) n.delete(j.id); else n.add(j.id); return n; })} style={{ width: 17, height: 17, accentColor: T.green }} />
                          </span>
                          <span className="bk-vh" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 5, minWidth: 0 }}>
                            <span style={{ fontSize: "0.75rem", fontWeight: 800, padding: "2px 8px", borderRadius: 6, background: tone[0], color: tone[1] }}>{TYPE_LABEL[j.type] ?? j.type}</span>
                            <span style={{ fontSize: "0.8rem", color: T.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{j.entry_no}{j.status !== "posted" ? ` · ${j.status}` : ""}</span>
                          </span>
                          <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                            <span style={{ fontFamily: SERIF, fontSize: "1.06rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={j.narration} >{j.reversed_by && <span style={{ fontFamily: SANS, fontSize: "0.75rem", fontWeight: 800, padding: "1px 7px", borderRadius: 5, background: "#FDECEA", color: T.neg, marginRight: 7, verticalAlign: "middle" }}>CANCELLED</span>}{j.reversal_of && <span style={{ fontFamily: SANS, fontSize: "0.75rem", fontWeight: 800, padding: "1px 7px", borderRadius: 5, background: "#EEF0EF", color: "#4A5651", marginRight: 7, verticalAlign: "middle" }}>CANCELS {journals.find(x => x.id === j.reversal_of)?.entry_no ?? "AN ENTRY"}</span>}<span style={j.reversed_by ? { textDecoration: "line-through", opacity: 0.7 } : undefined}>{j.narration || j.entry_no}</span></span>
                            <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.84rem", color: "#4A5651", minWidth: 0 }} title={`Dr ${drNames.join(", ")} / Cr ${crNames.join(", ")}`}>
                              {nameChip("Dr", drNames)}<span aria-hidden="true" style={{ color: T.muted, flexShrink: 0 }}>→</span>{nameChip("Cr", crNames)}
                            </span>
                            {failed && <span style={{ fontSize: "0.78rem", color: T.neg }}>✗ {explainTallyError((p as { error: string }).error, eduMode, undefined, j.date)}</span>}
                            {pv.kind === "elsewhere" && <span style={{ fontSize: "0.78rem", color: T.goldInk }}>Pushed to {pv.company}, not the company open now</span>}
                          </span>
                          <span style={{ fontFamily: SERIF, fontSize: "1.12rem", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", textAlign: "right" }}>{fmt(amountOf(j))}</span>
                          <span className="bk-src" onClick={e => e.stopPropagation()} style={{ display: "flex", justifyContent: "flex-end" }}>
                            {j.status === "posted" && !done
                              ? <button onClick={() => push([j.id])} disabled={!on || pushing} title={on ? (failed ? "Push this entry to Tally again" : `${srcPill} — push this entry to Tally`) : "Connect to Tally first"} className="bk-push" style={{ border: `1px solid ${failed ? T.neg : T.gold}`, color: failed ? T.neg : T.goldInk, cursor: on && !pushing ? "pointer" : "not-allowed", opacity: on ? 1 : 0.6 }}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{failed ? <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5" /> : <path d="M5 12h14M13 6l6 6-6 6" />}</svg>{failed ? "Retry" : "Push"}</button>
                              : <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 28, padding: "0 11px", borderRadius: 999, border: `1px solid ${T.line}`, background: "#FFFFFF", fontSize: "0.76rem", fontWeight: 700, color: src === "tally" ? "#4A5651" : T.pos, whiteSpace: "nowrap" }}><span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 99, background: src === "tally" ? "#4A5651" : T.pos }} />{srcPill}</span>}
                          </span>
                        </div>
                        {open && (
                          <div style={{ padding: "6px 20px 16px 214px", background: "#FBF6EC", borderBottom: `1px solid ${T.line}`, overflowX: "auto" }}>
                            {failed && <div style={{ color: T.neg, fontSize: "0.84rem", marginBottom: 8 }}>Tally said: {explainTallyError((p as { error: string }).error, eduMode, undefined, j.date)}</div>}
                            <table style={{ borderCollapse: "collapse", fontSize: "0.88rem", minWidth: 420 }}>
                              <thead><tr>{["Account", "Debit", "Credit"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "4px 18px 4px 0", color: T.muted, fontWeight: 700, fontSize: "0.75rem", letterSpacing: "0.14em", textTransform: "uppercase" }}>{h}</th>)}</tr></thead>
                              <tbody>
                                {lines.map((l, i) => (
                                  <tr key={i}>
                                    <td style={{ padding: "4px 18px 4px 0" }}>{l.fw_fin_chart_of_accounts?.name ?? "?"}</td>
                                    <td style={{ padding: "4px 18px 4px 0", textAlign: "right", fontVariantNumeric: "tabular-nums", color: l.dr_amount ? T.ink : T.muted }}>{l.dr_amount ? fmt(l.dr_amount) : "—"}</td>
                                    <td style={{ padding: "4px 0", textAlign: "right", fontVariantNumeric: "tabular-nums", color: l.cr_amount ? T.ink : T.muted }}>{l.cr_amount ? fmt(l.cr_amount) : "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <div style={{ display: "flex", gap: "1rem", marginTop: 10, fontSize: "0.84rem" }}>
                              <Link href={`/finance/entry/${j.id}`} style={{ color: T.goldInk, fontWeight: 700 }}>Open in Journals →</Link>
                              {j.reference_no && <span style={{ color: T.muted }}>Ref: {j.reference_no}</span>}
                            </div>
                          </div>
                        )}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 20px" }}>
              <span style={{ fontSize: "0.86rem", color: T.muted }}>Showing {Math.min(shown, visible.length).toLocaleString("en-IN")} of {visible.length.toLocaleString("en-IN")} entries</span>
              <span style={{ flex: 1 }} />
              {shown < visible.length && <button onClick={() => setShown(s => s + 50)} style={{ height: 38, padding: "0 16px", borderRadius: 10, border: `1px solid ${T.line}`, background: "#FFFFFF", color: T.ink, fontFamily: SANS, fontWeight: 800, cursor: "pointer" }}>Load more</button>}
            </div>
          </>)}
        </div>
        <div style={{ fontSize: "0.8rem", fontStyle: "italic", color: "#5E6B66" }}>
          Every entry stays in FreWork whether or not it&apos;s pushed. &quot;From Tally&quot; entries were imported from Tally and are skipped by &quot;Push all&quot; to avoid duplicates; likewise, importing from Tally skips vouchers FreWork pushed there. Push status is saved to your account, so it shows the same on every device.
        </div>
      </div>
    </div>
  );
}
