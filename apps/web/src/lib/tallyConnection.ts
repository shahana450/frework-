"use client";
// The one Tally connection for the whole app. Every page reads it; only the Tally page changes the port or company. 
// Once connected it stays connected — across pages, tabs and reloads — until you press Disconnect or Tally really
// closes (two failed checks in a row, so one slow reply never drops it).
// B5: the link is PER BUSINESS. Company, session and the Disconnect flag are stored under the active business, so a
// business never shows (or pushes to) another business's Tally company. The port is per computer.
import { useEffect, useState } from "react";
import { tallyFetch, findTallyPort, tallyQueueBusy } from "./tallyUtils";
import { companiesXml, companiesFrom, licenseXml, isEducational, tallyProblem } from "./integrations/tally";
import { TALLY_DEFAULT_PORT, TALLY_BRIDGE_PORT } from "./tallyPorts";

export type TallyState = {
  port: string;
  company: string;            // the Tally company FreWork pushes into / imports from
  companies: string[];        // companies open in Tally right now
  status: "idle" | "connecting" | "connected" | "error";
  message: string;
  educational: boolean;       // unlicensed Tally: only accepts dates on the 1st, 2nd and 31st
  checkedAt: number;
};

const SAVED = "fw_tally_session";           // last known connection, shared by every tab
const OFF = "fw_tally_off";                  // set by Disconnect; cleared by Connect
let biz = "";                                 // active FreWork business (set by the finance layout)
const key = (base: string) => (biz ? `${base}:${biz}` : base);
const COMPANY = "fw_tally_company";
const read = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* */ } };

// A Tally company belongs to one business only. The owner is recorded when a company is chosen (or matched by name);
// another business never inherits it just because it happens to be open in Tally.
let bizName = "";
const OWNER = "fw_tally_owner";
const cnorm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ownerKey = (company: string) => `${OWNER}:${cnorm(company)}`;
const nameMatches = (company: string, business: string) => !!company && !!business && cnorm(company) === cnorm(business);
/** The Tally company linked to a business, or "" when it has none (or the saved one belongs to another business). */
export function tallyCompanyLinked(bizId: string, business = ""): string {
  const saved = read(`${COMPANY}:${bizId}`, "");
  if (!saved) return "";
  const owner = read(ownerKey(saved), "");
  return owner ? (owner === bizId ? saved : "") : nameMatches(saved, business) ? saved : "";
}
/** Records this business as the owner of the company and unlinks it from every other business on this computer. */
function claim(company: string) {
  if (!biz || !company) return;
  write(ownerKey(company), biz);
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i) ?? "";
      if (k.startsWith(`${COMPANY}:`) && k !== key(COMPANY) && cnorm(localStorage.getItem(k) ?? "") === cnorm(company)) localStorage.removeItem(k);
    }
  } catch { /* */ }
}

/** What Tally answered when it gave no company name (shown on the Tally page to diagnose). */
export let lastReply = "";
let state: TallyState = { port: TALLY_DEFAULT_PORT, company: "", companies: [], status: "idle", message: "", educational: false, checkedAt: 0 };
let loaded = false;
let misses = 0;
const listeners = new Set<(s: TallyState) => void>();
const set = (patch: Partial<TallyState>, persist = true) => {
  state = { ...state, ...patch };
  if (persist) write(key(SAVED), JSON.stringify({ status: state.status === "connected" ? "connected" : "off", companies: state.companies, educational: state.educational, checkedAt: state.checkedAt }));
  listeners.forEach(l => l(state));
};
export const tallyUrl = () => `http://localhost:${state.port}`;
export const tallyManuallyOff = () => read(key(OFF), "") === "1";
// Auto-push: every entry posted in FreBook is sent to Tally straight away (per business, on this computer)
const AUTO = "fw_tally_autopush";
// Keyed by the business explicitly (the shared `biz` may not be set yet when a page first renders)
const autoRaw = (bizId: string) => read(`${AUTO}:${bizId}`, "") || read(AUTO, "");
export const tallyAutoPushOn = (bizId: string) => !!bizId && autoRaw(bizId) !== "";
export const setTallyAutoPush = (bizId: string, on: boolean) => { write(`${AUTO}:${bizId}`, on ? new Date().toISOString() : null); write(AUTO, null); };
/** When auto-push was switched on — entries posted after this (e.g. from WhatsApp) are caught up. Older flags: last 24 h. */
/** Every business on this computer with Auto-push on and its own Tally company — WhatsApp entries for any of them are
 *  pushed whenever Tally is reachable, not only for the business open in FreBook right now. */
export function tallyAutoPushBusinesses(): { bizId: string; company: string }[] {
  const out: { bizId: string; company: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (!k.startsWith(`${AUTO}:`) || !localStorage.getItem(k)) continue;
      const bizId = k.slice(AUTO.length + 1), company = tallyCompanyLinked(bizId);
      if (bizId && company) out.push({ bizId, company });
    }
  } catch { /* */ }
  return out;
}
export const tallyAutoPushSince = (bizId: string) => { const v = autoRaw(bizId); return !v || v === "1" ? new Date(Date.now() - 86400000).toISOString() : v; };

function restore() {
  try {
    const s = JSON.parse(read(key(SAVED), "{}"));
    // Still connected from before (another page, tab or a reload) — show it straight away, then confirm quietly
    if (s.status === "connected" && !tallyManuallyOff()) return { status: "connecting" as const, companies: s.companies ?? [], educational: !!s.educational, checkedAt: s.checkedAt ?? 0, message: "Checking Tally…" };
  } catch { /* */ }
  return {};
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  state = { ...state, port: read("fw_tally_port", TALLY_DEFAULT_PORT), company: read(key(COMPANY), ""), ...restore() };
  // Another tab connected, disconnected, or changed the port/company
  window.addEventListener("storage", e => {
    if (e.key === "fw_tally_port" && e.newValue) set({ port: e.newValue }, false);
    if (e.key === key(COMPANY)) set({ company: e.newValue ?? "" }, false);
    if (e.key === key(SAVED) || e.key === key(OFF)) { const r = restore(); set(r.status ? r : { status: "idle", message: tallyManuallyOff() ? "Disconnected" : "" }, false); }
  });
}

/** Asks Tally which companies are open. Picks the saved company, else one matching the business name, else the first. */
export async function connectTally(opts: { port?: string; preferName?: string; quiet?: boolean } = {}): Promise<TallyState> {
  load();
  if (!opts.quiet) write(key(OFF), null);                       // an explicit Connect turns it back on
  if (opts.quiet && tallyManuallyOff()) return state;       // stay off until the user connects again
  let port = (opts.port ?? state.port).replace(/\D/g, "") || TALLY_DEFAULT_PORT;
  if (!opts.quiet) set({ status: "connecting", message: "" }, false);
  try {
    let res = await tallyFetch(`http://localhost:${port}`, companiesXml(), 8000);
    // Port 9999 is usually Tally's licence server, not Tally: it answers "License server is Running" and never lists companies
    if (res.ok) {
      const peek = await res.clone().text();
      if (/License server is Running/i.test(peek)) {
        const found = await findTallyPort(companiesXml(), port);
        if (!found || /License server is Running/i.test(await found.res.clone().text()))
          throw new Error(`Port ${port} is Tally's licence server, not Tally. In TallyPrime press F1 (Help) → Settings → Connectivity, note the port (usually 9000), enter it here and press Reconnect.`);
        port = found.port; res = found.res;
      }
    }
    // The bridge answers 502 when Tally isn't on this port — never call that "connected"
    if (!res.ok) throw new Error(res.status === 502 ? tallyProblem(port, "bridge502") : tallyProblem(port, "http", res.status));
    const first = await res.text();
    let names = companiesFrom(first);
    let raw = first;
    // Some Tally versions answer the collection without names: ask the "List of Companies" report instead
    if (!names.length) {
      try {
        const r2 = await tallyFetch(`http://localhost:${port}`, `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Data</TYPE><ID>List of Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></DESC></BODY></ENVELOPE>`, 8000);
        raw = await r2.text();
        names = companiesFrom(raw);
        if (!names.length) names = [...raw.matchAll(/<(?:COMPANYNAME|SVCURRENTCOMPANY|NAME)\b[^>]*>([^<]{2,})</gi)].map(m => m[1].trim()).filter((v, i, a) => v && a.indexOf(v) === i);
      } catch { /* keep none */ }
    }
    if (!names.length && typeof console !== "undefined") console.warn("[FreBook] Tally gave no company name. Reply:", first.slice(0, 1500), raw === first ? "" : raw.slice(0, 1500));
    lastReply = names.length ? "" : (raw || first).replace(/\s+/g, " ").slice(0, 400);
    // No company, and the reply is an error ("Could not find Report…") or empty: Tally isn't really there with a company
    // open — never show a remembered company as connected, and never push to it
    if (!names.length && (/LINEERROR|could not find|<STATUS>\s*0\s*<\/STATUS>/i.test(`${first} ${raw}`) || !`${first}${raw}`.trim()))
      throw new Error(`Something answered on port ${port}, but no Tally company is open there. Open TallyPrime, load your company (Gateway → Select Company), then press Reconnect.`);
    // Keep this business's own company; else one named like the business. Never just take whatever is open first.
    const want = opts.preferName || bizName;
    const own = biz ? tallyCompanyLinked(biz, want) : state.company;
    const pick = (own && names.includes(own) ? own : "") || (names.find(n => nameMatches(n, want)) ?? "") || (names.length ? "" : own);
    write("fw_tally_port", port);
    if (pick) { write(key(COMPANY), pick); claim(pick); if (pick !== state.company || !opts.quiet) linkOnServer(pick); }
    let educational = state.educational;
    try { educational = isEducational(await (await tallyFetch(`http://localhost:${port}`, licenseXml(), 8000)).text()); } catch { /* keep last */ }
    misses = 0;
    set({ port, companies: names, company: pick, status: "connected", educational, checkedAt: Date.now(),
      message: names.length ? `${names.length} compan${names.length === 1 ? "y" : "ies"} open in Tally` : `Connected, but Tally sent no company name — open your company in Tally (Gateway → Select Company) and press Reconnect.${lastReply ? ` Tally replied: ${lastReply}` : ""}` });
  } catch (e) {
    misses++;
    // A background check needs two misses in a row before calling Tally closed
    if (opts.quiet && state.status === "connected" && misses < 2) return state;
    set({ port, status: "error", checkedAt: Date.now(), message: e instanceof Error && /port \d+/i.test(e.message) ? e.message : tallyProblem(port, "unreachable") });
  }
  return state;
}

/** Disconnect: stays disconnected on every page and tab until Connect is pressed again. */
export function disconnectTally() {
  load(); write(key(OFF), "1"); misses = 0;
  set({ status: "idle", companies: [], message: "Disconnected" });
}

/** Choose the Tally company (Tally page only). */
export function chooseTallyCompany(name: string) { load(); write(key(COMPANY), name); set({ company: name }, false); if (name) { claim(name); linkOnServer(name); } }

/** Saves which Tally company this business pushes to, so the server can refuse a push to any other company. */
function linkOnServer(company: string) {
  if (!biz || typeof window === "undefined") return;
  fetch("/api/finance/tally-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: biz, company, port: state.port }) }).catch(() => { /* retried on next connect */ });
}

/** Called by the finance layout whenever the active business changes: every Tally surface follows it. */
export function setTallyBusiness(id: string, name?: string) {
  if (id === biz && name) bizName = name;
  if (!id || id === biz) return;
  bizName = name ?? "";   // never carry the previous business's name over
  biz = id; loaded = true; misses = 0;
  // A company saved here that belongs to another business is dropped: that business's Tally never shows here
  const company = tallyCompanyLinked(id, bizName);
  if (!company) write(key(COMPANY), null);
  state = { ...state, port: read("fw_tally_port", TALLY_DEFAULT_PORT), company, companies: [], status: "idle", message: "", educational: false, checkedAt: 0, ...(company ? restore() : {}) };
  listeners.forEach(l => l(state));
  if (company && !tallyManuallyOff()) connectTally({ quiet: true });
  // Not linked on this browser: use the company saved for this business on the server (chosen on another device or
  // browser, or before this browser's data was cleared), and remember it here
  if (!company) void linkFromServer(id);
}

async function linkFromServer(id: string) {
  try {
    const { supabase } = await import("./supabase");
    const { data } = await supabase.from("fw_fin_businesses").select("tally_company").eq("id", id).maybeSingle();
    const saved = String((data as { tally_company?: string | null } | null)?.tally_company ?? "").trim();
    if (!saved || biz !== id || state.company) return;   // nothing saved, or the business changed meanwhile
    write(key(COMPANY), saved); claim(saved);
    set({ company: saved }, false);
    if (!tallyManuallyOff()) connectTally({ quiet: true });
  } catch { /* the Tally page still lets the user choose */ }
}
export const tallyBusiness = () => biz;
/** The one status word used everywhere: Connected / Connecting… / Not reachable / Not connected / Not set up. */
export function tallyStatusWord(t: Pick<TallyState, "status" | "company">): string {
  return t.status === "connected" ? "Connected" : t.status === "connecting" ? "Connecting…" : t.status === "error" ? "Not reachable" : t.company ? "Not connected" : "Not set up";
}
/** Short Tally status with the company name, e.g. "Tally · ABC Traders". */
export function tallyLabel(t: Pick<TallyState, "status" | "company" | "companies">): string {
  if (t.status === "connected") return t.company ? `Tally · ${t.company}` : t.companies.length ? "Tally · choose company" : "Tally · no company open";
  if (t.status === "connecting") return `Tally · connecting${t.company ? ` to ${t.company}` : "…"}`;
  return t.company ? `Tally ${tallyStatusWord(t).toLowerCase()} · ${t.company}` : "Tally · not set up";
}

/** The Tally company linked to the active business (read this, never the old device-wide key). */
export const tallyCompanyNow = () => { load(); return state.company; };
/** Change the port (Tally page only). */
export function setTallyPort(port: string) { load(); const p = port.replace(/\D/g, "") || TALLY_DEFAULT_PORT; write("fw_tally_port", p); set({ port: p }, false); }

// One quiet check a minute for the whole app (and when you come back to the tab) — never while disconnected
let timer: ReturnType<typeof setInterval> | null = null;
/** A long Tally job (voucher import, push) is running: background checks wait, so a busy Tally is not marked as closed. */
let busyUntil = 0;
export function setTallyBusy(on: boolean) { busyUntil = on ? Date.now() + 30 * 60 * 1000 : 0; }
export const tallyBusy = () => Date.now() < busyUntil;

function startWatch() {
  if (timer || typeof window === "undefined") return;
  const tick = () => { if (!tallyBusy() && !tallyQueueBusy() && listeners.size && state.company && !tallyManuallyOff() && document.visibilityState === "visible") connectTally({ quiet: true }); };
  timer = setInterval(tick, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - state.checkedAt > 30000) tick(); });
}

export function useTally(opts: { autoConnect?: boolean } = {}): TallyState {
  load();
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS); setS(state); startWatch();
    // Reconnect quietly when this device was connected before (unless you disconnected)
    if (opts.autoConnect !== false && state.company && !tallyManuallyOff() && (state.status === "idle" || Date.now() - state.checkedAt > 60000)) connectTally({ quiet: true });
    return () => { listeners.delete(setS); };
  }, [opts.autoConnect]);
  return s;
}
