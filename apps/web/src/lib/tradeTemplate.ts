// Bulk Sales and Purchase templates, two shapes each:
//   · Invoice-wise (no items): one row per invoice — taxable value and GST %.
//   · Item-wise: one row per item — rows with the same invoice number (and party) make one invoice.
// Each invoice becomes one balanced entry (Sales: Dr customer / Cr Sales + Output GST; Purchase: Dr Purchase + Input GST /
// Cr supplier) and carries its invoice details (number, party, GSTIN, items) so GSTR-1 / ITC and the invoice PDF see it.
// "Received in" / "Paid from" (Cash or a bank ledger) settles it at once instead of leaving it on the party.
// GST split: the business's GSTIN state vs the party's — same state CGST + SGST, otherwise IGST. Outside India: one VAT ledger.
// Pure: give it the sheet as a grid.
import { cellDate, cellNum } from "./bankExcel";
import { STATE_CODES } from "./gstinInfo";
import type { SimpleEntry } from "./simpleTemplate";

export type TradeKind = "sales" | "purchase";
export type TradeItem = { desc: string; hsn: string; qty: number; uqc: string; rate: number; gst_rate: number; taxable: number; igst: number; cgst: number; sgst: number };
export type TradeEntry = SimpleEntry & {
  kind: TradeKind; invoiceNo: string; party: string; partyGstin: string; settledIn: string; items: TradeItem[]; itemWise: boolean;
  /** Sales / Purchase ledger, whether GST (India) or VAT, the invoice value written in the sheet, and a note when it doesn't match */
  ledger?: string; india?: boolean; home?: string; invoiceValue?: number | null; warning?: string | null;
};
export type TradeContext = { homeGstin?: string | null; country?: string | null; homeState?: string | null };

export const SALES_SUMMARY_HEADERS = ["Date", "Invoice No", "Customer", "Customer GSTIN", "Taxable Value", "GST %", "Sales Ledger", "Received In", "Narration", "Place of Supply"];
export const SALES_ITEM_HEADERS = ["Date", "Invoice No", "Customer", "Customer GSTIN", "Item", "HSN/SAC", "Qty", "Unit", "Rate", "GST %", "Sales Ledger", "Received In", "Narration", "Place of Supply"];
export const PURCHASE_SUMMARY_HEADERS = ["Date", "Bill No", "Supplier", "Supplier GSTIN", "Taxable Value", "GST %", "Purchase Ledger", "Paid From", "Narration", "Place of Supply"];
export const PURCHASE_ITEM_HEADERS = ["Date", "Bill No", "Supplier", "Supplier GSTIN", "Item", "HSN/SAC", "Qty", "Unit", "Rate", "GST %", "Purchase Ledger", "Paid From", "Narration", "Place of Supply"];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const txt = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
// GST rates as whole percentages. Excel keeps a cell shown as "18%" as 0.18, so a fraction that is a real rate × 100 is read
// as that rate (0.18 → 18, 0.05 → 5, 0.015 → 1.5). 0.1% and 0.25% are real rates themselves and stay as they are.
const RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 14, 18, 28, 40];
export function normRate(n: number): number {
  const v = Math.abs(n);
  if (v > 0 && v < 1 && !RATES.includes(v) && RATES.includes(Math.round(v * 10000) / 100)) return Math.round(v * 10000) / 100;
  return v;
}

function header(grid: unknown[][]) {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const h = (grid[r] ?? []).map(norm);
    const at = (...n: string[]) => h.findIndex(x => n.includes(x));
    const c = {
      date: at("date", "invoicedate", "billdate"),
      no: at("invoiceno", "invoicenumber", "billno", "billnumber", "voucherno", "refno", "reference"),
      party: at("customer", "customername", "supplier", "suppliername", "party", "partyname", "vendor"),
      gstin: at("customergstin", "suppliergstin", "gstin", "partygstin", "vatno", "trn"),
      taxable: at("taxablevalue", "taxable", "amount", "value", "basicamount"),
      rate: at("gst", "gstrate", "gstpercent", "taxrate", "vat", "vatrate"),
      ledger: at("salesledger", "purchaseledger", "ledger", "account"),
      settled: at("receivedin", "paidfrom", "paymentmode", "cashbank", "mode"),
      pos: at("placeofsupply", "pos", "state", "customerstate", "supplierstate", "partystate"),
      nar: at("narration", "remarks", "notes", "description2"),
      item: at("item", "itemname", "product", "description", "particulars"),
      hsn: at("hsnsac", "hsn", "sac", "hsncode"),
      qty: at("qty", "quantity"), unit: at("unit", "uqc", "uom"), price: at("rate", "price", "unitprice", "rateperunit"),
      cgst: at("cgst", "cgstamount", "centraltax", "centraltaxamount"), sgst: at("sgst", "sgstamount", "utgst", "sgstutgst", "statetax", "statetaxamount"),
      igst: at("igst", "igstamount", "integratedtax", "integratedtaxamount"), total: at("invoicevalue", "invoiceamount", "invoicetotal", "billvalue", "billamount", "totalvalue", "total", "grandtotal"),
    };
    // Any other way of heading the GSTIN / party columns ("GSTIN/UIN of Recipient", "Receiver Name", "Party GST No" …)
    if (c.gstin < 0) c.gstin = h.findIndex(x => /gstin|gstn|gstno|gstnumber|gstregno/.test(x));
    if (c.party < 0) c.party = h.findIndex(x => /(customer|supplier|party|receiver|recipient|buyer|vendor|billed?to|trade|legal)name|^name$|^(receiver|recipient|buyer|billto)$/.test(x));
    const sales = h.some(x => ["customer", "customername", "salesledger", "receivedin", "customergstin"].includes(x) || /receiver|recipient|buyer|billto/.test(x));
    const purchase = h.some(x => ["supplier", "suppliername", "purchaseledger", "paidfrom", "suppliergstin", "vendor"].includes(x));
    if (c.date < 0 || c.party < 0 || (c.rate < 0 && c.cgst < 0 && c.igst < 0) || (!sales && !purchase)) continue;
    const itemWise = c.item >= 0 && c.qty >= 0 && c.price >= 0;
    if (!itemWise && c.taxable < 0) continue;
    return { row: r, kind: (purchase && !sales ? "purchase" : "sales") as TradeKind, itemWise, ...c };
  }
  return null;
}

/** Place of Supply as a 2-digit state code: "32", "32-Kerala", "Kerala" (or "" when not recognised). */
export function posCode(v: string): string {
  const s = v.trim();
  const d = s.match(/^(\d{1,2})\b/);
  if (d) { const k = d[1].padStart(2, "0"); return STATE_CODES[k] ? k : ""; }
  const n = s.toLowerCase().replace(/[^a-z]/g, "");
  if (!n) return "";
  for (const [k, name] of Object.entries(STATE_CODES)) if (name.toLowerCase().replace(/[^a-z]/g, "") === n) return k;
  return "";
}

/** Null when the sheet isn't one of the four Sales / Purchase templates. */
export function parseTradeGrid(grid: unknown[][], ctx: TradeContext = {}): TradeEntry[] | null {
  const h = header(grid);
  if (!h) return null;
  const india = (ctx.country ?? "IN").toUpperCase() === "IN";
  // Our state: from our GSTIN, else the business's state (name or code)
  const home = (ctx.homeGstin ?? "").trim().slice(0, 2).replace(/\D/g, "").length === 2 ? (ctx.homeGstin ?? "").trim().slice(0, 2) : posCode(String(ctx.homeState ?? ""));
  const sale = h.kind === "sales";
  const cell = (r: unknown[], i: number) => i >= 0 ? r[i] : "";

  // Rows → invoices (item-wise rows with the same invoice no. and party join; a row with only an item continues the last one)
  type Row = { row: number; date: string; rawDate: string; no: string; party: string; gstin: string; pos: string; ledger: string; settled: string; nar: string; item: string; hsn: string; qty: number; unit: string; price: number; taxable: number; rate: number; rateRaw: string; cgst: number; sgst: number; igst: number; total: number };
  const rows: Row[] = [];
  for (let i = h.row + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    const num = (k: number) => { const n = cellNum(cell(r, k)); return isNaN(n) ? 0 : n; };
    // No GSTIN column (or it's empty): a GSTIN written in any other cell of the row
    const anyGstin = () => { for (const v of r) { const s = txt(v).toUpperCase(); if (GSTIN.test(s)) return s; } return ""; };
    const row: Row = { row: i + 1, date: cellDate(cell(r, h.date)) || "", rawDate: txt(cell(r, h.date)), no: txt(cell(r, h.no)), party: txt(cell(r, h.party)), gstin: txt(cell(r, h.gstin)).toUpperCase() || anyGstin(), pos: posCode(txt(cell(r, h.pos))),
      ledger: txt(cell(r, h.ledger)), settled: txt(cell(r, h.settled)), nar: txt(cell(r, h.nar)), item: txt(cell(r, h.item)), hsn: txt(cell(r, h.hsn)).replace(/\D/g, "").slice(0, 8),
      qty: num(h.qty), unit: txt(cell(r, h.unit)).toUpperCase().slice(0, 8), price: num(h.price), taxable: num(h.taxable), rate: normRate(num(h.rate)), rateRaw: txt(cell(r, h.rate)),
      cgst: Math.abs(num(h.cgst)), sgst: Math.abs(num(h.sgst)), igst: Math.abs(num(h.igst)), total: Math.abs(num(h.total)) };
    if (!row.party && !row.no && !row.item && !row.taxable && !row.price) continue;   // blank row
    rows.push(row);
  }
  const groups: Row[][] = [];
  const byInvoice = new Map<string, Row[]>();
  for (const row of rows) {
    const last = groups[groups.length - 1];
    const same = last && h.itemWise && ((row.no && row.no === last[0].no && (!row.party || row.party === last[0].party)) || (!row.no && !row.party && !row.rawDate));
    const key = !h.itemWise && row.no ? `${row.no.toLowerCase()}|${row.party.toLowerCase()}` : "";
    const split = key ? byInvoice.get(key) : undefined;
    if (same) last.push(row);
    else if (split) split.push(row);
    else { groups.push([row]); if (key) byInvoice.set(key, groups[groups.length - 1]); }
  }

  const out: TradeEntry[] = [];
  for (const g of groups) {
    const f = g[0];
    const e: TradeEntry = { row: f.row, date: f.date, narration: "", lines: [], debit: 0, credit: 0, error: null, kind: h.kind, invoiceNo: f.no, party: f.party, partyGstin: f.gstin, settledIn: f.settled, items: [], itemWise: h.itemWise };
    const fail = (m: string) => { e.error = e.error ?? m; };
    if (!f.date) fail(f.rawDate ? `Row ${f.row}: "${f.rawDate}" isn't a date (use DD-MM-YYYY).` : `Row ${f.row}: the date is empty.`);
    if (!f.party) fail(`Row ${f.row}: ${sale ? "Customer" : "Supplier"} is empty.`);
    if (f.gstin && india && !GSTIN.test(f.gstin)) fail(`Row ${f.row}: GSTIN "${f.gstin}" doesn't look right (15 characters, e.g. 32ABCDE1234F1Z5).`);
    // GST split: a valid GSTIN decides (its state vs ours); with no GSTIN, the Place of Supply if written; otherwise same state
    const partyState = f.gstin && GSTIN.test(f.gstin) ? f.gstin.slice(0, 2) : g.map(r => r.pos).find(Boolean) ?? "";
    const inter = india && !!home && !!partyState && partyState !== home;
    for (const r of g) {
      const taxable = r2(h.itemWise ? r.qty * r.price : r.taxable);
      if (h.itemWise && !r.item) fail(`Row ${r.row}: Item is empty.`);
      if (h.itemWise && (!r.qty || !r.price)) fail(`Row ${r.row}: Qty and Rate are needed.`);
      if (!h.itemWise && !taxable) fail(`Row ${r.row}: Taxable Value is empty.`);
      if (r.rateRaw && !/^\d+(\.\d+)?\s*%?$/.test(r.rateRaw)) fail(`Row ${r.row}: GST % "${r.rateRaw}" isn't a number.`);
      // Tax amounts written in the sheet win; otherwise they are worked out from the rate
      const given = r.cgst + r.sgst + r.igst > 0;
      const rate = r.rate || (given && taxable ? normRate(Math.round(((r.cgst + r.sgst + r.igst) / taxable) * 10000) / 100) : 0);
      const tax = given ? r2(r.cgst + r.sgst + r.igst) : r2(taxable * rate / 100);
      const cg = given ? r2(r.cgst) : inter || !india ? 0 : r2(tax / 2), sg = given ? r2(r.sgst) : inter || !india ? 0 : r2(tax - cg), ig = given ? r2(r.igst) : inter ? tax : 0;
      e.items.push({ desc: h.itemWise ? r.item : (r.nar || (sale ? "Sales" : "Purchase")), hsn: r.hsn, qty: h.itemWise ? r.qty : 1, uqc: r.unit || "NOS", rate: h.itemWise ? r.price : taxable,
        gst_rate: rate, taxable, igst: india ? ig : (given ? r2(r.cgst + r.sgst + r.igst) : tax), cgst: india ? cg : 0, sgst: india ? sg : 0 });
    }
    // Invoice value from the sheet: rows of one split invoice usually repeat it, otherwise they add up
    const vals = g.map(r => r.total).filter(v => v > 0);
    const invoiceValue = vals.length ? (vals.every(v => Math.abs(v - vals[0]) < 0.01) ? vals[0] : r2(vals.reduce((a, b) => a + b, 0))) : null;
    e.ledger = f.ledger || (sale ? "Sales" : "Purchase");
    e.india = india; e.home = home;
    e.invoiceValue = invoiceValue;
    if (!e.error) rebuildTrade(e); else { const t = tradeTotals(e.items); e.debit = t.total; e.credit = t.total; }
    if (!e.error && india && !home && f.gstin) e.warning = `${e.warning ? e.warning + " " : ""}Your business GSTIN isn't saved, so FreBook can't tell if ${f.party} (GSTIN ${f.gstin}) is another state — CGST + SGST used. Add your GSTIN in Business settings and attach the sheet again.`;
    const what = h.itemWise ? e.items.map(i => i.desc).slice(0, 3).join(", ") + (e.items.length > 3 ? ` +${e.items.length - 3} more` : "") : "";
    e.narration = (f.nar && !h.itemWise ? f.nar : g.map(r => r.nar).find(Boolean))
      || `${sale ? "Sale to" : "Purchase from"} ${f.party}${f.no ? ` · ${sale ? "Inv" : "Bill"} ${f.no}` : ""}${f.gstin && GSTIN.test(f.gstin) ? ` · GSTIN ${f.gstin}${home && f.gstin.slice(0, 2) !== home ? " (IGST)" : ""}` : ""}${what ? ` · ${what}` : ""}${f.settled ? ` · ${sale ? "received in" : "paid from"} ${f.settled}` : ""}`;
    out.push(e);
  }
  return out;
}

/** The party's GSTIN changed on the review screen: redo IGST vs CGST + SGST (another state IGST, else CGST + SGST). */
export function resplitTrade(e: TradeEntry): TradeEntry {
  if (e.india === false || !e.home) return e;
  const g = (e.partyGstin ?? "").trim().toUpperCase();
  const inter = GSTIN.test(g) && g.slice(0, 2) !== e.home;
  e.items = e.items.map(i => { const tax = r2(i.igst + i.cgst + i.sgst); const cg = inter ? 0 : r2(tax / 2); return { ...i, igst: inter ? tax : 0, cgst: cg, sgst: inter ? 0 : r2(tax - cg) }; });
  return e;
}

/** Totals of an invoice's items. */
export function tradeTotals(items: TradeItem[]) {
  const sum = (k: keyof TradeItem) => r2(items.reduce((s, i) => s + (Number(i[k]) || 0), 0));
  const taxable = sum("taxable"), cgst = sum("cgst"), sgst = sum("sgst"), igst = sum("igst");
  return { taxable, cgst, sgst, igst, total: r2(taxable + cgst + sgst + igst) };
}

/** (Re)builds the balanced entry from the invoice's items — after reading the sheet and after an edit on the review screen.
 *  The invoice value in the sheet is what the party pays: a difference up to ₹1 goes to Round Off; more is flagged. */
export function rebuildTrade(e: TradeEntry): TradeEntry {
  const sale = e.kind === "sales", india = e.india !== false;
  const ledger = e.ledger || (sale ? "Sales" : "Purchase");
  const counter = e.settledIn || e.party;   // paid / received at once → Cash or the bank; otherwise the party owes / is owed
  const t = tradeTotals(e.items);
  const diff = e.invoiceValue ? r2(e.invoiceValue - t.total) : 0;
  const round = Math.abs(diff) > 0 && Math.abs(diff) <= 1 ? diff : 0;
  const total = r2(t.total + round);
  e.warning = e.invoiceValue && Math.abs(diff) > 1
    ? `Invoice value in the sheet is ${e.invoiceValue.toFixed(2)}, but taxable + tax is ${t.total.toFixed(2)} (difference ${diff.toFixed(2)}). Check the row, or edit it here.`
    : null;
  const taxLines: [string, number][] = india
    ? [[`${sale ? "Output" : "Input"} CGST`, t.cgst], [`${sale ? "Output" : "Input"} SGST`, t.sgst], [`${sale ? "Output" : "Input"} IGST`, t.igst]]
    : [[`${sale ? "Output" : "Input"} VAT`, t.igst]];
  const roundLine = round ? [{ ledger: "Round Off", debit: sale ? (round < 0 ? -round : 0) : (round > 0 ? round : 0), credit: sale ? (round > 0 ? round : 0) : (round < 0 ? -round : 0) }] : [];
  e.lines = total > 0 ? (sale
    ? [{ ledger: counter, debit: total, credit: 0 }, { ledger, debit: 0, credit: t.taxable }, ...taxLines.filter(([, v]) => v > 0).map(([l, v]) => ({ ledger: l, debit: 0, credit: v })), ...roundLine]
    : [{ ledger, debit: t.taxable, credit: 0 }, ...taxLines.filter(([, v]) => v > 0).map(([l, v]) => ({ ledger: l, debit: v, credit: 0 })), ...roundLine, { ledger: counter, debit: 0, credit: total }]) : [];
  e.debit = total; e.credit = total;
  return e;
}

/** What the posted entry keeps for GSTR-1 / ITC and the invoice PDF. */
export function tradeInvoiceMeta(e: TradeEntry) {
  return { customer_gstin: e.kind === "sales" ? (e.partyGstin || null) : null, supplier_gstin: e.kind === "purchase" ? (e.partyGstin || null) : null,
    party: e.party, invoice_no: e.invoiceNo || null, items: e.items, source: e.itemWise ? "bulk_items" : "bulk_invoices" };
}
