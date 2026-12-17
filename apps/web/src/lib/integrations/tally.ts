// Tally provider: everything Tally-specific (XML formats, reply parsing, group mapping) lives here.
// Pure functions — usable on the server (building vouchers) and in the browser (talking to the local bridge).
import { tallyGroupFor, type LedgerHead, headByKey } from "../ledgerHeads";

export const xmlEsc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const xmlDec = (s: string) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
const tallyDate = (iso: string) => (iso || new Date().toISOString()).slice(0, 10).replace(/-/g, "");
const companyVar = (company?: string | null) => company ? `<SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY>` : "";

// ── Requests ────────────────────────────────────────────────────────────────
export const companiesXml = () =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FP_AllCo</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FP_AllCo" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>Name</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

export const licenseXml = () =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FP_Lic</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FP_Lic" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>Name</FETCH><COMPUTE>FPEdu:$$LicenseInfo:IsEducationalMode</COMPUTE></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

export const ledgersXml = (company?: string | null) =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FP_Led</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>${companyVar(company)}</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FP_Led" ISMODIFY="No"><TYPE>Ledger</TYPE><FETCH>Name,Parent</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

export const vouchersXml = (fromIso: string, toIso: string, company?: string | null) =>
  `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FP_Vouchers</ID></HEADER><BODY><DESC><STATICVARIABLES>${companyVar(company)}<SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${tallyDate(fromIso)}</SVFROMDATE><SVTODATE>${tallyDate(toIso)}</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FP_Vouchers" ISMODIFY="No"><TYPE>Voucher</TYPE><FETCH>Date,VoucherTypeName,VoucherNumber,Narration,PartyGSTIN,PartyLedgerName,AllLedgerEntries,AllInventoryEntries</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

export function ledgerMastersXml(ledgers: { name: string; group: string }[], company?: string | null): string {
  const msgs = ledgers.map(l => `<TALLYMESSAGE><LEDGER NAME="${xmlEsc(l.name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEsc(l.name)}</NAME></NAME.LIST><PARENT>${xmlEsc(l.group)}</PARENT></LEDGER></TALLYMESSAGE>`).join("");
  return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>${company ? `<STATICVARIABLES>${companyVar(company)}</STATICVARIABLES>` : ""}</REQUESTDESC><REQUESTDATA>${msgs}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

// ── Pushing FreWork entries ─────────────────────────────────────────────────
export type PushLine = { dr: number; cr: number; account: { name: string; type: string; sub_type: string | null } | null };
/** billRef: the invoice / bill number — sent as the party's bill reference (bill-wise ledgers in Tally need one) and the voucher reference */
export type PushEntry = { id?: string; entry_no: string; date: string; narration: string; type: string; lines: PushLine[]; billRef?: string | null };

/** The invoice number of an entry: from its saved invoice details, else from the narration ("… · Inv MSC/26-27/15"). */
export function billRefOf(narration: string | null | undefined, meta?: { gst_invoice?: { invoice_no?: string | null } | null; invoice_no?: string | null } | null): string | null {
  const fromMeta = meta?.gst_invoice?.invoice_no ?? meta?.invoice_no;
  if (fromMeta && String(fromMeta).trim()) return String(fromMeta).trim().slice(0, 50);
  const m = String(narration ?? "").match(/\b(?:Inv(?:oice)?|Bill)\s*(?:No\.?|#)?\s*([A-Za-z0-9][A-Za-z0-9/\-_.]{0,40})/i);
  return m ? m[1].replace(/[.,]$/, "") : null;
}

// Sales / Purchase / Credit Note / Debit Note go in as accounting-mode vouchers (no stock items), with the party marked
const VOUCHER_TYPE: Record<string, string> = {
  journal: "Journal", payment: "Payment", receipt: "Receipt", contra: "Contra",
  sales: "Sales", purchase: "Purchase", expense: "Payment", debit_note: "Debit Note", credit_note: "Credit Note",
};
const isCashBank = (a: PushLine["account"]) => !!a && (["bank", "cash"].includes(a.type) || ["bank", "cash"].includes(a.sub_type ?? "") || ["Bank Accounts", "Cash-in-Hand"].includes(tallyGroupFor(a.name, a.type, a.sub_type)));
const isParty = (a: PushLine["account"]) => !!a && (isCashBank(a) || ["debtor", "creditor"].includes(a.type) || ["trade_receivables", "trade_payables"].includes(a.sub_type ?? "")
  || ["Sundry Debtors", "Sundry Creditors"].includes(tallyGroupFor(a.name, a.type, a.sub_type)));
/** The party side: who is billed (sales, debit note) or who bills us (purchase, credit note). */
const partySide: Record<string, "dr" | "cr"> = { Sales: "dr", "Debit Note": "dr", Purchase: "cr", "Credit Note": "cr" };

/** A FreWork entry as a Tally voucher. The narration carries [FW entry-no] so it can be found again. */
export function voucherXml(e: PushEntry, company?: string | null): string {
  let vtype = VOUCHER_TYPE[e.type] ?? "Journal";
  if ((vtype === "Payment" || vtype === "Receipt") && !e.lines.some(l => isCashBank(l.account))) vtype = "Journal";
  // A Sales / Purchase / note voucher needs exactly one party (customer, supplier, cash or bank) on its side; otherwise Journal
  const side = partySide[vtype];
  const parties = side ? e.lines.filter(l => (side === "dr" ? l.dr : l.cr) > 0 && isParty(l.account)) : [];
  if (side && parties.length !== 1) vtype = "Journal";
  const party = partySide[vtype] ? parties[0] : null;
  // The customer / supplier line carries the invoice as a bill reference: Tally refuses a sale or purchase on a ledger kept
  // "bill-by-bill" without one, and ignores it on other ledgers. Cash and bank never get one.
  const ref = (e.billRef ?? "").trim() || e.entry_no;
  const billFor = (l: PushLine, amount: string) => l === party && (vtype === "Sales" || vtype === "Purchase") && !isCashBank(l.account)
    ? `<BILLALLOCATIONS.LIST><NAME>${xmlEsc(ref)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${amount}</AMOUNT></BILLALLOCATIONS.LIST>` : "";
  const entries = e.lines.flatMap(l => {
    const name = xmlEsc(l.account?.name ?? "Suspense A/c");
    const isP = l === party ? "Yes" : "No";
    const out: string[] = [];
    if (l.dr > 0) { const a = `-${Number(l.dr).toFixed(2)}`; out.push(`<ALLLEDGERENTRIES.LIST><LEDGERNAME>${name}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${isP}</ISPARTYLEDGER><AMOUNT>${a}</AMOUNT>${billFor(l, a)}</ALLLEDGERENTRIES.LIST>`); }
    if (l.cr > 0) { const a = Number(l.cr).toFixed(2); out.push(`<ALLLEDGERENTRIES.LIST><LEDGERNAME>${name}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${isP}</ISPARTYLEDGER><AMOUNT>${a}</AMOUNT>${billFor(l, a)}</ALLLEDGERENTRIES.LIST>`); }
    return out;
  }).join("");
  const partyXml = party?.account?.name ? `<PARTYLEDGERNAME>${xmlEsc(party.account.name)}</PARTYLEDGERNAME>` : "";
  const narration = xmlEsc(`${(e.narration ?? "").replace(/[₹—]/g, "").slice(0, 80)} [FW ${e.entry_no}]`);
  return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>${company ? `<STATICVARIABLES>${companyVar(company)}</STATICVARIABLES>` : ""}</REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER${e.id ? ` REMOTEID="frework-${e.id}"` : ""} VCHTYPE="${vtype}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${tallyDate(e.date)}</DATE><EFFECTIVEDATE>${tallyDate(e.date)}</EFFECTIVEDATE><ISINVOICE>No</ISINVOICE><VOUCHERTYPENAME>${vtype}</VOUCHERTYPENAME>${e.billRef && party ? `<REFERENCE>${xmlEsc(e.billRef.slice(0, 50))}</REFERENCE>` : ""}${partyXml}<NARRATION>${narration}</NARRATION>${entries}</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

/**
 * FreWork's opening-balance entry as Tally expects it: an Opening Balance on each ledger master (Dr negative, Cr positive),
 * not a voucher. Tally applies it from the company's "Books beginning from" date. Ledgers are created first by the caller.
 */
export function openingBalancesXml(lines: PushLine[], company?: string | null): string {
  const net = new Map<string, number>();
  for (const l of lines) if (l.account?.name) net.set(l.account.name, Math.round(((net.get(l.account.name) ?? 0) + (Number(l.dr) || 0) - (Number(l.cr) || 0)) * 100) / 100);
  const msgs = [...net].map(([name, bal]) => `<TALLYMESSAGE><LEDGER NAME="${xmlEsc(name)}" ACTION="Alter"><NAME>${xmlEsc(name)}</NAME><OPENINGBALANCE>${(-bal).toFixed(2)}</OPENINGBALANCE></LEDGER></TALLYMESSAGE>`).join("");
  return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>${company ? `<STATICVARIABLES>${companyVar(company)}</STATICVARIABLES>` : ""}</REQUESTDESC><REQUESTDATA>${msgs}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

// ── Reading Tally's replies ─────────────────────────────────────────────────
export function parseImportReply(text: string): { ok: boolean; created: number; error: string | null } {
  const created = parseInt(text.match(/<CREATED>\s*(\d+)/i)?.[1] ?? "0", 10) + parseInt(text.match(/<ALTERED>\s*(\d+)/i)?.[1] ?? "0", 10);
  // Tally names the problem in LINEERROR; some versions use other tags, or only count ERRORS / EXCEPTIONS
  const lineErr = text.match(/<LINEERROR[^>]*>([^<]+)<\/LINEERROR>/i)?.[1]
    ?? text.match(/<(?:ERRORMSG|ERRORMESSAGE|EXCEPTIONMSG|STATUSMSG)[^>]*>([^<]+)</i)?.[1];
  const exceptions = /<EXCEPTIONS>\s*[1-9]/i.test(text);
  const failed = !!lineErr || (!created && (/<ERRORS>\s*[1-9]/i.test(text) || exceptions));
  const said = failed && !lineErr ? tallySaid(text) : "";
  return { ok: !failed, created, error: failed ? xmlDec(lineErr ?? `${exceptions ? "Tally rejected the voucher (exception)" : "Tally rejected the voucher"}${said ? ` | Tally replied: ${said}` : ""}`) : null };
}

/**
 * After Tally refuses a voucher: compares its ledgers with the ledgers Tally has (name → group) and says, in plain words,
 * which one doesn't match — missing, spelled differently, or the customer / supplier under another group. Null when
 * every ledger is there as expected (then the message points to the party ledger's own settings).
 */
export function diagnoseTallyLedgers(voucherXmlText: string, tallyLedgers: Record<string, string>): { problem: string | null; party: string | null; ledgers?: string[] } {
  const key = (s: string) => s.toLowerCase().replace(/\b(private|pvt)\b\.?/g, "pvt").replace(/\b(limited|ltd)\b\.?/g, "ltd").replace(/[^a-z0-9]/g, "");
  const names = [...new Set([...voucherXmlText.matchAll(/<LEDGERNAME>([^<]+)<\/LEDGERNAME>/g)].map(m => xmlDec(m[1])))];
  const partyM = voucherXmlText.match(/<LEDGERNAME>([^<]+)<\/LEDGERNAME><ISDEEMEDPOSITIVE>\w+<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes/);
  // Only a Sales / Purchase / note voucher has a party ledger whose group matters; Journal, Payment and Receipt don't
  const party = partyM && /VCHTYPE="(Sales|Purchase|Credit Note|Debit Note)"/.test(voucherXmlText) ? xmlDec(partyM[1]) : null;
  const exact = new Map(Object.keys(tallyLedgers).map(n => [n.toLowerCase().trim(), n]));
  const loose = new Map(Object.keys(tallyLedgers).map(n => [key(n), n]));
  const issues: string[] = [];
  for (const n of names) {
    const hit = exact.get(n.toLowerCase().trim());
    if (hit) {
      if (n === party) {
        const g = tallyLedgers[hit] ?? "";
        if (g && !/sundry debtors?|sundry creditors?|bank|cash/i.test(g)) issues.push(`in Tally “${hit}” is under “${g}”, but a customer / supplier must be under Sundry Debtors or Sundry Creditors`);
      }
      continue;
    }
    const near = loose.get(key(n)) ?? Object.keys(tallyLedgers).find(t => { const a = key(t), b = key(n); return a.length > 6 && b.length > 6 && (a.startsWith(b.slice(0, 14)) || b.startsWith(a.slice(0, 14))); });
    issues.push(near ? `Tally has this ledger as “${near}”, but FreBook sent “${n}”` : `the ledger “${n}” isn't in this Tally company and Tally wouldn't create it`);
  }
  return { problem: issues.length ? issues.join("; ") : null, party, ledgers: names };
}

/** The message for a refused voucher once Tally's ledgers have been checked. */
export function ledgerDiagnosisMessage(d: { problem: string | null; party: string | null; ledgers?: string[] }): string {
  if (d.problem) return `Tally refused it: ${d.problem}. Rename it in FreBook (Chart of accounts) or in Tally to match, then Retry push.`;
  const list = (d.ledgers ?? []).join(", ");
  return `Tally refused it without a reason. One of its ledgers is set up differently in Tally${list ? `: ${list}` : ""}${d.party ? ` (${d.party} should be under Sundry Debtors / Creditors)` : ""}. Tally writes the exact reason in the file tally.imp (in the TallyPrime folder, e.g. C:\\Program Files\\TallyPrime) — open it in Notepad and look at the last lines.`;
}

/** Tally's reply in short: its counters that aren't 0 and any words it sent. */
export function tallySaid(text: string): string {
  const nums = [...text.matchAll(/<([A-Z]+)>\s*(\d+)\s*<\/\1>/g)].filter(m => m[2] !== "0").map(m => `${m[1].toLowerCase()} ${m[2]}`);
  const words = [...text.matchAll(/>([^<>]*[A-Za-z]{3,}[^<>]*)</g)].map(m => m[1].trim()).filter(Boolean);
  return [...nums, ...words].join(", ").slice(0, 300);
}

export const isEducational = (licenseReply: string) => /<FPEDU[^>]*>\s*Yes/i.test(licenseReply);
// Tally replies in different shapes by version: <COMPANY NAME="X">, <COMPANY><NAME>X</NAME></COMPANY>, or the current company
export const companiesFrom = (reply: string) => {
  const names = new Set<string>();
  for (const m of reply.matchAll(/<COMPANY\b[^>]*\bNAME="([^"]+)"/gi)) names.add(xmlDec(m[1]).trim());
  for (const blk of reply.matchAll(/<COMPANY\b[^>]*>([\s\S]*?)<\/COMPANY>/gi))
    for (const m of blk[1].matchAll(/<(NAME|COMPANYNAME|BASICCOMPANYNAME)\b[^>]*>([^<]+)<\/\1>/gi)) names.add(xmlDec(m[2]).trim());
  for (const m of reply.matchAll(/<SVCURRENTCOMPANY\b[^>]*>([^<]+)</gi)) names.add(xmlDec(m[1]).trim());
  return [...names].filter(Boolean);
};
export const ledgersFrom = (reply: string) => [...reply.matchAll(/<LEDGER NAME="([^"]+)"[\s\S]*?<PARENT[^>]*>([^<]*)</gi)].map(m => ({ name: xmlDec(m[1]), parent: xmlDec(m[2]) }));

/** Educational (unlicensed) TallyPrime accepts only these days of the month. */
export const eduDateOk = (date: string) => ["01", "02", "31"].includes(String(date).slice(8, 10));

/**
 * Every Tally connection problem names the port in the box and says what to check.
 * unreachable: neither Tally nor the bridge answered; bridge502: the bridge (port 7002) answered but Tally isn't on `port`;
 * http: Tally answered with an HTTP error.
 */
export function tallyProblem(port: string | number | null | undefined, kind: "unreachable" | "bridge502" | "http", status?: number): string {
  const p = String(port ?? "").replace(/\D/g, "") || "7001";
  const settings = `In Tally: F1 → Settings → Connectivity → "TallyPrime acts as" Both, port ${p} (or type Tally's port in the Port box)`;
  if (kind === "bridge502") return `The FreWork Tally Bridge is running, but Tally isn't answering on port ${p}. ${settings}, and open a company.`;
  if (kind === "http") return `Tally on port ${p} answered HTTP ${status ?? "error"}. Check that a company is open in Tally and try again.`;
  return `Can't reach Tally on port ${p}. Check: Tally is open with a company loaded; ${settings}; the FreWork Tally Bridge window is open (it uses port 7002).`;
}

export function explainTallyError(raw: string, educational: boolean, port?: string | number | null, date?: string | null): string {
  // Tally refused without saying why: name the usual causes in plain words, most likely first
  if (/^tally rejected the voucher/i.test(raw.trim())) {
    const replied = raw.split(" | Tally replied: ")[1];
    const tail = replied ? ` Tally's reply: ${replied}` : "";
    if (educational && date && !eduDateOk(date)) return `Tally is in Educational mode, which only accepts entries dated the 1st, 2nd or 31st — this one is dated ${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}. Activate your TallyPrime licence and push again.${tail}`;
    return `Tally refused it without a reason${date ? ` (dated ${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)})` : ""}. Check Tally is licensed and the date is in an open period, then Retry push.${tail}`;
  }
  if (/voucher date is missing/i.test(raw)) return educational
    ? "Tally is in Educational mode — it only accepts dates on the 1st, 2nd or 31st. Activate your TallyPrime licence and push again."
    : `Tally said "voucher date is missing"${date ? ` for ${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}` : ""}. If that date is inside the company's period, Tally is almost always running in Educational mode on this PC (licence not active — the Gateway shows "Educational" / F1 → About shows no licence), which accepts only the 1st, 2nd and 31st. Activate or reconnect the licence (F1 → Licensing), then Retry push. Otherwise check "Books beginning from" in Alt+F3.`;
  if (/ledger .* does not exist|could not find ledger/i.test(raw)) return `${raw} — the ledger couldn't be created in Tally; check its name for special characters.`;
  if (/network|failed to fetch|timeout|abort|can't reach tally/i.test(raw)) return tallyProblem(port, "unreachable");
  return raw;
}

// ── Importing Tally vouchers ────────────────────────────────────────────────
/** Maps a Tally group (primary or common sub-group) to a FreWork ledger head. */
export function headForTallyGroup(parent: string): LedgerHead | null {
  const p = parent.toLowerCase();
  // Singular or plural, as companies often rename or re-create Tally's groups ("Current Asset", "Sundry Debtor")
  const key =
    /bank (accounts?|od)|bank occ/.test(p) ? "bank" : /cash-in-hand|cash in hand/.test(p) ? "cash" :
    /sundry debtors?/.test(p) ? "debtors" : /sundry creditors?/.test(p) ? "creditors" :
    /duties & tax(es)?|duties and tax(es)?/.test(p) ? "duties" : /fixed assets?/.test(p) ? "fixed_asset" :
    /capital accounts?|reserves?/.test(p) ? "capital" : /loans? \(liability\)|secured loans?|unsecured loans?/.test(p) ? "loan" :
    /loans? & advances?|deposits?/.test(p) ? "advances" : /stock-in-hand|stock in hand/.test(p) ? "stock" : /current assets?|investments?/.test(p) ? "current_asset" :
    /current liabilit(y|ies)|provisions?/.test(p) ? "current_liability" : /sales accounts?/.test(p) ? "sales" :
    /purchase accounts?/.test(p) ? "purchase" : /indirect expenses?/.test(p) ? "indirect_expense" : /^direct expenses?/.test(p) ? "direct_expense" :
    /direct incomes?|indirect incomes?/.test(p) ? "indirect_income" : null;   // "indirect" is checked first: "direct expenses" sits inside it
  return key ? headByKey(key) ?? null : null;
}

/** Stable FreWork entry number for a Tally voucher, so re-imports are skipped. */
export const importEntryNo = (v: { voucherType: string; voucherNumber: string; date: string }, fallbackSeq: number) =>
  `TLY-${v.voucherNumber?.trim() ? `${v.voucherType} ${v.voucherNumber.trim()}` : `${v.voucherType}-${v.date.replace(/-/g, "")}-${fallbackSeq}`}`;
