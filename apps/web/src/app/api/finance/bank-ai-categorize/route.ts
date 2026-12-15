// AI ledger suggestions for bank-statement rows. The AI sees: the business's ledgers (with their groups), how this business
// posted similar rows before, and what Indian bank narration codes mean. It picks an existing ledger whenever one fits,
// otherwise proposes a specific, properly named new ledger with its group. 1 AI credit per 25 rows.
import { NextRequest, NextResponse } from "next/server";
import { requireBusiness } from "@/lib/apiAuth";
import { getAI, asJson } from "@/lib/ai";
import { createClient } from "@supabase/supabase-js";
import { partyFromNarration, isControlLedger } from "@/lib/bankParty";
import { tagUsage } from "@/lib/usage";
import { groupKeyOf } from "@/lib/statementGroups";
import { checkCredits, addCredits } from "@/lib/credits";
import { headByKey, LEDGER_HEADS } from "@/lib/ledgerHeads";

export const maxDuration = 300;
const anthropic = getAI();
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

type BankRow = { id: string; description: string; debit: number; credit: number; date: string };
type Suggestion = { id: string; account: string; account_type: string; group: string; existing: boolean; confidence: number; narration: string; reason: string };

const GROUPS = LEDGER_HEADS.map(h => h.key);
const VAGUE = /^(add|misc|miscellaneous|suspense|expenses?|income|others?|payment|receipt|transfer|bank|neft|imps|upi|rtgs|cms|bil|onl|inft|ach|mmt|unknown|na|n\/a)$/i;

const GLOSSARY = `Indian bank narration codes:
- UPI/<ref>/<name or VPA>/... : UPI transfer. The person/merchant name is after the reference. P2M = paid to a merchant, P2A = to a person.
- NEFT/RTGS/IMPS/MMT/IMPS-<ref>-<NAME>-<IFSC> : bank transfer to/from the named party. "MMT/IMPS" = mobile IMPS.
- INFT/<ref>/<NAME> or "INF/INFT" : ICICI internal fund transfer to/from the named party.
- CMS/<ref>/<COMPANY> or "CMS/ NEFT <COMPANY>" : corporate Cash-Management collection — money received from that company (usually a customer). "AVENUES" / "AVENUES INDIA" = CCAvenue payment gateway settlement → online sales collections.
- BIL/ONL/<ref>/<biller> or BIL/INFT : bill payment through net banking (credit card bill, utility, insurance, tax). A word after it like "add" is the user's own remark, NOT a party.
- ACH/<company>/<ref> or NACH/ECS : auto-debit mandate — loan EMI, SIP/mutual fund, insurance premium; ACH CREDIT = dividend / refund.
- ATM/CWDR/NFS = cash withdrawal → Cash in Hand. CDM/BY CASH = cash deposit.
- CHQ/CLG = cheque. POS/PCD/ECOM = debit-card purchase at the named merchant.
- RAZORPAY/PAYU/CASHFREE/PHONEPE PG/CCAVENUE/AVENUES/STRIPE settlement → sales collected online.
- CHRG/SMS/AMC/MIN BAL/GST ON CHG → Bank Charges. INT/INT.PD/SB INT → Interest Received; INT COLL on a loan → Interest Paid.
- CBDT/OLTAS/ITNS = income tax/TDS. GSTN/GST PMT/CPIN = GST payment. EPFO/ESIC = PF/ESI.`;

export async function POST(req: NextRequest) {
  try {
    const { rows, business_id } = await req.json() as { rows: BankRow[]; business_id: string };
    const gate = await requireBusiness(req, business_id);
    if (gate instanceof NextResponse) return gate;
    tagUsage(business_id, gate.user.id, "bank ledger suggestions");
    if (!rows?.length) return NextResponse.json({ error: "rows and business_id required" }, { status: 400 });
    const list = rows.slice(0, 60);

    const cost = Math.max(1, Math.ceil(list.length / 25));
    const credit = await checkCredits(supabase, business_id, gate.user.email, cost, "AI ledger suggestions");
    if (!credit.ok) return NextResponse.json({ suggestions: [], error: credit.error }, { status: 402 });

    const [{ data: accounts }, { data: past }] = await Promise.all([
      supabase.from("fw_fin_chart_of_accounts").select("id,name,type,sub_type").eq("business_id", business_id).eq("is_group", false).limit(600),
      supabase.from("fw_fin_journals").select("narration,fw_fin_journal_lines(account_id,dr_amount,cr_amount)")
        .eq("business_id", business_id).eq("status", "posted").in("source", ["bank_import", "statement"]).order("date", { ascending: false }).limit(800),
    ]);
    const accs = (accounts ?? []) as { id: string; name: string; type: string; sub_type: string | null }[];
    const byId = new Map(accs.map(a => [a.id, a]));
    const isBank = (a?: { sub_type: string | null }) => a?.sub_type === "bank" || a?.sub_type === "cash";

    // How this business posted similar rows before: one example per payee/purpose and direction
    const examples: string[] = []; const seen = new Set<string>();
    for (const j of (past ?? []) as unknown as { narration: string | null; fw_fin_journal_lines: { account_id: string; dr_amount: number; cr_amount: number }[] }[]) {
      const ls = j.fw_fin_journal_lines ?? [];
      const bank = ls.find(l => isBank(byId.get(l.account_id)));
      const other = ls.find(l => l !== bank && !isBank(byId.get(l.account_id)));
      const acc = other ? byId.get(other.account_id) : null;
      if (!bank || !acc || !j.narration) continue;
      const dir = Number(bank.cr_amount) > 0 ? "out" : "in";
      const k = `${groupKeyOf(j.narration).key}|${dir}`;
      if (seen.has(k)) continue; seen.add(k);
      examples.push(`"${j.narration.slice(0, 90)}" (${dir === "out" ? "paid" : "received"}) → ${acc.name}`);
      if (examples.length >= 60) break;
    }

    const heads = new Map<string, string>();
    for (const h of LEDGER_HEADS) if (!heads.has(`${h.type}|${h.sub_type}`)) heads.set(`${h.type}|${h.sub_type}`, h.key);
    const ledgerList = accs.filter(a => !isBank(a)).map(a => `${a.name} [${heads.get(`${a.type}|${a.sub_type}`) ?? a.type}]`).join("; ");

    const prompt = `You are a senior Indian chartered accountant posting a client's bank statement. For each row choose the ledger the OTHER side should go to.

${GLOSSARY}

The client's ledgers (name [group]): ${ledgerList || "(none yet)"}

How this client posted similar rows before (follow these when the payee/purpose matches):
${examples.join("\n") || "(no history yet)"}

Rows (debit = money paid out, credit = money received):
${JSON.stringify(list.map(r => ({ id: r.id, description: r.description, debit: r.debit || 0, credit: r.credit || 0 })))}

Rules:
1. Prefer an EXISTING ledger from the list when it is the same party or purpose (match short / misspelt names, e.g. "SUJITH S" → "Sujith S", "AVENUES" → "CCAvenue"). Copy its name exactly.
2. Otherwise propose a NEW ledger with a proper name:
   - a person or firm → their clean name in Title Case without codes/IFSC/VPA (e.g. "SHABNAMJAL/FDRL0001056" → "Shabnam Jal", "yapar.17225410@icici" → "Yapar"), group "debtors" when money is received from them, "creditors" when paid to them — unless the description shows a purpose (salary → "Salary & Wages"; rent → "Rent").
   - a purpose → a standard ledger: Bank Charges, Interest Received, Electricity Charges, Telephone & Internet, Rent, Salary & Wages, Fuel Expenses, Travelling Expenses, Software Subscriptions, Insurance, Printing & Stationery, Staff Welfare, Professional Fees, GST Payable, TDS Payable, Loan Account, Cash in Hand, Credit Card Payable, Online Sales Collections, Drawings.
3. NEVER use codes or remarks as a ledger: not "Add", "Cms", "Bil", "Onl", "Inft", "Ach", "Mmt", "Neft", "Upi", "Transfer", "Misc", "Suspense", "Expenses", "Payment".
4. BIL/ONL with no biller named → "Credit Card Payable" only if the remark suggests a card; otherwise leave account "" (the user will choose). If truly unclear, return account "" with confidence 0.
5. group must be one of: ${GROUPS.join(", ")}.

Return ONLY a JSON array: [{"id":"row id","account":"ledger name or empty","existing":true|false,"group":"group key","confidence":0.0-1.0,"reason":"max 8 words why","narration":"short narration"}]`;

    const response = await anthropic.messages.create(asJson({ model: "claude-haiku-4-5-20251001", max_tokens: 8192, temperature: 0, messages: [{ role: "user" as const, content: prompt }] }));
    await addCredits(supabase, credit.ownerId, cost);
    const raw = response.content[0].type === "text" ? response.content[0].text.trim() : "[]";
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return NextResponse.json({ suggestions: [] });
    const got = JSON.parse(match[0]) as Partial<Suggestion>[];

    const have = new Map(accs.map(a => [a.name.trim().toLowerCase(), a]));
    const rowById = new Map(list.map(r => [r.id, r]));
    const suggestions: Suggestion[] = [];
    for (const g of got) {
      const row = g.id ? rowById.get(g.id) : undefined; if (!row) continue;
      let account = String(g.account ?? "").trim();
      let group = GROUPS.includes(String(g.group)) ? String(g.group) : "";
      let confidence = Number(g.confidence ?? 0.5);
      if (!account || VAGUE.test(account) || isControlLedger(account)) {
        // A transfer that names a party: that party's own ledger
        const party = partyFromNarration(row.description);
        if (party && !VAGUE.test(party)) { account = party; group = row.credit > 0 ? "debtors" : "creditors"; confidence = Math.min(confidence || 0.6, 0.6); }
        else continue;
      }
      const ex = have.get(account.toLowerCase());
      if (ex) { account = ex.name; group = heads.get(`${ex.type}|${ex.sub_type}`) ?? group; }
      if (!group) group = row.credit > 0 ? "debtors" : "creditors";
      const h = headByKey(group);
      suggestions.push({ id: row.id, account, existing: !!ex, group, account_type: group === "debtors" || group === "creditors" ? group : h?.type ?? "expense",
        confidence, reason: String(g.reason ?? "").slice(0, 80), narration: String(g.narration ?? "").slice(0, 200) });
    }
    return NextResponse.json({ suggestions });
  } catch (e) {
    console.error("bank-ai-categorize error", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
  }
}
