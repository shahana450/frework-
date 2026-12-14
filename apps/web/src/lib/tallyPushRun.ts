"use client";
// Pushes FreWork journals to the open Tally company — shared by the Books and Journals pages.
import { tallyFetch } from "@/lib/tallyUtils";
import { tallyGuidFor } from "@/lib/tallyMatch";
import { explainTallyError, eduDateOk, parseImportReply, xmlDec, diagnoseTallyLedgers, ledgerDiagnosisMessage } from "@/lib/integrations/tally";
import { readTallyLedgerGroups } from "@/lib/integrations/tallyClient";
import { deleteAttempts, deletedInReply } from "@/lib/tallyDuplicates";

export type PushState = { at: string; guid?: string; target?: string | null } | { error: string; target?: string | null };

const LEDGER_GROUP: Record<string, string> = {
  asset: "Current Assets", bank: "Bank Accounts", cash: "Cash-in-Hand", liability: "Current Liabilities",
  equity: "Capital Account", income: "Sales Accounts", expense: "Indirect Expenses", purchase: "Purchase Accounts",
  cost_of_goods: "Direct Expenses", tax: "Duties & Taxes", loan: "Loans (Liability)", fixed_asset: "Fixed Assets",
};
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Push status saved for a business, browser copy merged with the server copy (server wins). */
export async function loadPushStatus(bizId: string): Promise<Record<string, PushState>> {
  let out: Record<string, PushState> = {};
  try { out = JSON.parse(localStorage.getItem(`fw_tally_pushed_${bizId}`) ?? "{}"); } catch { /* */ }
  try {
    const d = await (await fetch(`/api/finance/integrations/sync?business_id=${bizId}&provider=tally`)).json();
    for (const r of (d.rows ?? []) as { journal_id: string; status: string; error: string | null; synced_at: string }[])
      out[r.journal_id] = r.status === "failed" ? { error: r.error ?? "Failed" } : { at: r.synced_at };
  } catch { /* browser copy still works */ }
  return out;
}

/**
 * Live check before any push: is THIS business's Tally company the one open in Tally right now?
 * Returns null when it is, or the reason not to push. Never trusts a stored "connected" flag.
 */
export async function verifyOpenCompany(port: string, company: string): Promise<string | null> {
  const listXml = `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>List of Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></DESC></BODY></ENVELOPE>`;
  try {
    const text = await (await tallyFetch(`http://localhost:${port}`, listXml, 8000)).text();
    const open = [...text.matchAll(/<COMPANY[^>]*NAME="([^"]+)"/gi), ...text.matchAll(/<NAME[^>]*>([^<]+)<\/NAME>/gi)].map(m => xmlDec(m[1]));   // Tally escapes names: SAI&apos;S → SAI'S
    const same = (a: string) => a.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();
    if (company && open.length && !open.some(n => same(n) === same(xmlDec(company))))
      return `Not sent: this business is linked to Tally company "${company}", but Tally has ${open.length === 1 ? `"${open[0]}"` : "other companies"} open. Open "${company}" in Tally (or change the link on the Tally page) and push again.`;
    return null;
  } catch {
    return "Not sent: Tally isn't answering right now. Open Tally with your company and check the Tally Bridge is running.";
  }
}

/** Entries being pushed right now (in any part of this tab) — never sent twice at once. */
const inFlight = new Set<string>();
export const PUSHED_EVENT = "fw:tally-pushed";   // detail: { bizId, results }

type Prepared = { id: string; entry_no: string; date: string; xml?: string; opening?: boolean; skip?: string;
  cancel?: { id: string; entry_no: string; date: string; voucherType: string } };

/** Tally refused for a reason that a Journal voucher can get round (voucher-type rules), not date / licence / company / connection */
const journalCanHelp = (xml: string, err: string) => !/VCHTYPE="Journal"/.test(xml) && !/date|educational|licen|company|reach|bridge|answer|port/i.test(err);
const asJournal = (xml: string) => xml.replace(/VCHTYPE="[^"]+"/, 'VCHTYPE="Journal"').replace(/<VOUCHERTYPENAME>[^<]*<\/VOUCHERTYPENAME>/, "<VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>")
  .replace(/<PARTYLEDGERNAME>[^<]*<\/PARTYLEDGERNAME>/, "").replace(/<BILLALLOCATIONS\.LIST>[\s\S]*?<\/BILLALLOCATIONS\.LIST>/g, "");

export async function pushToTally(opts: {
  bizId: string; ids: string[]; dates: Record<string, string>; company: string; port: string; educational: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{ results: Record<string, PushState>; ok: number; failed: number; blocked: number; message: string }> {
  const { bizId, company, port, educational, onProgress } = opts;
  opts = { ...opts, ids: opts.ids.filter(id => !inFlight.has(id)) };
  const blockedIds = educational ? opts.ids.filter(id => !eduDateOk(opts.dates[id] ?? "")) : [];
  const ids = opts.ids.filter(id => !blockedIds.includes(id));
  const results: Record<string, PushState> = {};
  if (!ids.length) return { results, ok: 0, failed: 0, blocked: blockedIds.length,
    message: blockedIds.length ? `Not sent: Tally is in Educational mode and only accepts entries dated the 1st, 2nd or 31st. Activate your TallyPrime licence (or open a licensed Tally) and push again.` : "Nothing to push." };

  const tallyUrl = `http://localhost:${port}`;
  onProgress?.("Checking the company open in Tally…");
  const live = await verifyOpenCompany(port, company);
  if (live) return { results, ok: 0, failed: 0, blocked: 0, message: live };
  let ok = 0, failed = 0, newLedgers = 0, deleted = 0, skipped = 0, asJ = 0, n = 0;
  const done = (id: string, guid?: string) => { results[id] = { at: new Date().toISOString(), guid, target: company || null }; };
  const fail = (id: string, error: string) => { results[id] = { error, target: company || null }; failed++; };
  let tallyLeds: Record<string, string> | null = null;
  ids.forEach(id => inFlight.add(id));
  try {
    for (let b = 0; b < ids.length; b += 50) {
      const batch = ids.slice(b, b + 50);
      onProgress?.(`Preparing ${b + 1}–${b + batch.length} of ${ids.length}…`);
      const res = await fetch("/api/finance/tally-push", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ journal_ids: batch, business_id: bizId, company_name: company }) });
      const data = await res.json();
      if (!res.ok || !data.vouchers) throw new Error(data.error ?? "Could not prepare vouchers");

      // Create any ledgers Tally doesn't have yet (Tally ignores ones that exist)
      const ledgers = (data.all_ledger_names ?? []) as { name: string; type: string; group?: string }[];
      if (ledgers.length) {
        const masters = `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xmlEsc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ""}</REQUESTDESC><REQUESTDATA>${ledgers.map(l => `<TALLYMESSAGE><LEDGER NAME="${xmlEsc(l.name)}" ACTION="Create"><NAME>${xmlEsc(l.name)}</NAME><PARENT>${xmlEsc(l.group ?? LEDGER_GROUP[l.type] ?? "Indirect Expenses")}</PARENT></LEDGER></TALLYMESSAGE>`).join("")}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
        try { newLedgers += parseInt((await (await tallyFetch(tallyUrl, masters, 15000)).text()).match(/<CREATED>\s*(\d+)/i)?.[1] ?? "0", 10); } catch { /* vouchers report missing ledgers */ }
      }

      for (const v of data.vouchers as Prepared[]) {
        n++;
        // Deleted in FreBook before it reached Tally: nothing to send
        if (v.skip) { done(v.id, "skipped"); skipped++; continue; }
        // Deleted after it was in Tally: delete the original voucher there (no reversal voucher)
        if (v.cancel) {
          onProgress?.(`Deleting ${v.cancel.entry_no} in Tally (${n}/${ids.length})…`);
          const tries = deleteAttempts({ remoteId: `frework-${v.cancel.id}`, guid: tallyGuidFor(v.cancel.id), voucherType: v.cancel.voucherType, date: v.cancel.date, voucherNumber: "" }, false, company || null);
          let gone = false, missing = 0;
          for (const x of tries) {
            try { const t = await (await tallyFetch(tallyUrl, x, 15000)).text(); if (deletedInReply(t)) { gone = true; break; } if (/does not exist|could not find|not found/i.test(t)) missing++; } catch { /* next way */ }
          }
          if (gone || missing === tries.length) { done(v.id, "deleted"); deleted++; }
          else fail(v.id, `Couldn't delete ${v.cancel.entry_no} in Tally. Delete that voucher in Tally yourself (it's marked [FW ${v.cancel.entry_no}] in the narration), then press Retry.`);
          continue;
        }
        if (!v.xml) { fail(v.id, "Nothing to send for this entry."); continue; }
        if (v.opening && !window.confirm(`${v.entry_no} is your opening balances entry. It will SET the opening balance of each ledger in Tally${company ? ` company "${company}"` : ""}, not create a voucher.\n\nDo this only if the Tally company's "Books beginning from" date is ${v.date}.\n\nContinue?`)) {
          fail(v.id, "Skipped — opening balances not sent to Tally."); continue;
        }
        onProgress?.(`Pushing ${v.entry_no} (${n}/${ids.length})…`);
        try {
          let reply = parseImportReply(await (await tallyFetch(tallyUrl, v.xml, 15000)).text());
          if (!reply.ok && /already exists|duplicate/i.test(reply.error ?? "")) reply = { ok: true, created: 0, error: null };   // it's in Tally already
          // Refused as Payment / Receipt / Sales…: Tally's voucher-type rules — send the same lines as a Journal once
          if (!reply.ok && journalCanHelp(v.xml, reply.error ?? "")) {
            const again = parseImportReply(await (await tallyFetch(tallyUrl, asJournal(v.xml), 15000)).text());
            if (again.ok) { reply = again; asJ++; }
          }
          if (reply.ok) { done(v.id, tallyGuidFor(v.id)); ok++; }
          else {
            let msg = explainTallyError(reply.error ?? "Tally rejected the voucher", educational, port, v.date);
            if (/^tally rejected the voucher/i.test(reply.error ?? "") && !(educational && !eduDateOk(v.date))) {
              try { tallyLeds = tallyLeds ?? await readTallyLedgerGroups(tallyUrl, company || null); msg = ledgerDiagnosisMessage(diagnoseTallyLedgers(v.xml, tallyLeds)); } catch { /* keep the general message */ }
            }
            fail(v.id, msg);
          }
        } catch (e) { fail(v.id, explainTallyError(e instanceof Error ? e.message : "Network error", educational, port)); }
        await new Promise(r => setTimeout(r, 40));
      }
    }
  } catch (e) {
    return { results, ok, failed, blocked: blockedIds.length, message: e instanceof Error ? e.message : "Push failed" };
  } finally {
    ids.forEach(id => inFlight.delete(id));
    try { window.dispatchEvent(new CustomEvent(PUSHED_EVENT, { detail: { bizId, results } })); } catch { /* */ }
    // Save: browser copy + server copy (same status on every device)
    try {
      const key = `fw_tally_pushed_${bizId}`;
      const all = { ...JSON.parse(localStorage.getItem(key) ?? "{}"), ...results };
      localStorage.setItem(key, JSON.stringify(all));
    } catch { /* */ }
    const rows = Object.entries(results).map(([journal_id, s]) => "at" in s ? { journal_id, status: "pushed" as const, external_ref: s.guid ?? null } : { journal_id, status: "failed" as const, error: s.error });
    if (rows.length) fetch("/api/finance/integrations/sync", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ business_id: bizId, provider: "tally", target: company, results: rows }) }).catch(() => { /* kept locally */ });
  }
  const parts = [
    ok ? `${ok} pushed` : "",
    deleted ? `${deleted} deleted in Tally (cancelled in FreBook)` : "",
    skipped ? `${skipped} skipped (deleted before reaching Tally)` : "",
  ].filter(Boolean).join(", ");
  const notes = (asJ ? ` ${asJ} sent as Journal — Tally refused the original voucher type.` : "")
    + (newLedgers ? ` ${newLedgers} new ledger${newLedgers > 1 ? "s" : ""} created in Tally.` : "")
    + (blockedIds.length ? ` ${blockedIds.length} not sent — Educational mode only accepts the 1st, 2nd and 31st.` : "");
  return { results, ok: ok + deleted + skipped, failed, blocked: blockedIds.length,
    message: failed ? `${parts ? parts + ", " : ""}${failed} failed — the reason is shown on each row.${notes}` : `✓ ${parts || "Done"}.${notes}` };
}
