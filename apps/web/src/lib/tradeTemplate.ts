// Bulk Sales and Purchase templates, two shapes each:
//   · Invoice-wise (no items): one row per invoice — taxable value and GST %.
//   · Item-wise: one row per item — rows with the same invoice number (and party) make one invoice.
// Each invoice becomes one balanced entry (Sales: Dr customer / Cr Sales + Output GST; Purchase: Dr Purchase + Input GST /
// Cr supplier) and carries its invoice details (number, party, GSTIN, items) so GSTR-1 / ITC and the invoice PDF see it.
// "Received in" / "Paid from" (Cash or a bank ledger) settles it at once instead of leaving it on the party.
// GST split: the business's GSTIN state vs the party's — same state CGST + SGST, otherwise IGST. Outside India: one VAT ledger.
// Pure: give it the sheet as a grid.
import { cellDate, cellNum } from "./bankExcel";
import type { SimpleEntry } from "./simpleTemplate";

export type TradeKind = "sales" | "purchase";
export type TradeItem = { desc: string; hsn: string; qty: number; uqc: string; rate: number; gst_rate: number; taxable: number; igst: number; cgst: number; sgst: number };
export type TradeEntry = SimpleEntry & {
  kind: TradeKind; invoiceNo: string; party: string; partyGstin: string; settledIn: string; items: TradeItem[]; itemWise: boolean;
};
export type TradeContext = { homeGstin?: string | null; country?: string | null };

export const SALES_SUMMARY_HEADERS = ["Date", "Invoice No", "Customer", "Customer GSTIN", "Taxable Value", "GST %", "Sales Ledger", "Received In", "Narration"];
export const SALES_ITEM_HEADERS = ["Date", "Invoice No", "Customer", "Customer GSTIN", "Item", "HSN/SAC", "Qty", "Unit", "Rate", "GST %", "Sales Ledger", "Received In", "Narration"];
export const PURCHASE_SUMMARY_HEADERS = ["Date", "Bill No", "Supplier", "Supplier GSTIN", "Taxable Value", "GST %", "Purchase Ledger", "Paid From", "Narration"];
export const PURCHASE_ITEM_HEADERS = ["Date", "Bill No", "Supplier", "Supplier GSTIN", "Item", "HSN/SAC", "Qty", "Unit", "Rate", "GST %", "Purchase Ledger", "Paid From", "Narration"];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const txt = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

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
      nar: at("narration", "remarks", "notes", "description2"),
      item: at("item", "itemname", "product", "description", "particulars"),
      hsn: at("hsnsac", "hsn", "sac", "hsncode"),
      qty: at("qty", "quantity"), unit: at("unit", "uqc", "uom"), price: at("rate", "price", "unitprice", "rateperunit"),
    };
    const sales = h.some(x => ["customer", "customername", "salesledger", "receivedin", "customergstin"].includes(x));
    const purchase = h.some(x => ["supplier", "suppliername", "purchaseledger", "paidfrom", "suppliergstin", "vendor"].includes(x));
    if (c.date < 0 || c.party < 0 || c.rate < 0 || (!sales && !purchase)) continue;
    const itemWise = c.item >= 0 && c.qty >= 0 && c.price >= 0;
    if (!itemWise && c.taxable < 0) continue;
    return { row: r, kind: (purchase && !sales ? "purchase" : "sales") as TradeKind, itemWise, ...c };
  }
  return null;
}

/** Null when the sheet isn't one of the four Sales / Purchase templates. */
export function parseTradeGrid(grid: unknown[][], ctx: TradeContext = {}): TradeEntry[] | null {
  const h = header(grid);
  if (!h) return null;
  const india = (ctx.country ?? "IN").toUpperCase() === "IN";
  const home = (ctx.homeGstin ?? "").trim().slice(0, 2);
  const sale = h.kind === "sales";
  const cell = (r: unknown[], i: number) => i >= 0 ? r[i] : "";

  // Rows → invoices (item-wise rows with the same invoice no. and party join; a row with only an item continues the last one)
  type Row = { row: number; date: string; rawDate: string; no: string; party: string; gstin: string; ledger: string; settled: string; nar: string; item: string; hsn: string; qty: number; unit: string; price: number; taxable: number; rate: number; rateRaw: string };
  const rows: Row[] = [];
  for (let i = h.row + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    const num = (k: number) => { const n = cellNum(cell(r, k)); return isNaN(n) ? 0 : n; };
    const row: Row = { row: i + 1, date: cellDate(cell(r, h.date)) || "", rawDate: txt(cell(r, h.date)), no: txt(cell(r, h.no)), party: txt(cell(r, h.party)), gstin: txt(cell(r, h.gstin)).toUpperCase(),
      ledger: txt(cell(r, h.ledger)), settled: txt(cell(r, h.settled)), nar: txt(cell(r, h.nar)), item: txt(cell(r, h.item)), hsn: txt(cell(r, h.hsn)).replace(/\D/g, "").slice(0, 8),
      qty: num(h.qty), unit: txt(cell(r, h.unit)).toUpperCase().slice(0, 8), price: num(h.price), taxable: num(h.taxable), rate: Math.abs(num(h.rate)), rateRaw: txt(cell(r, h.rate)) };
    if (!row.party && !row.no && !row.item && !row.taxable && !row.price) continue;   // blank row
    rows.push(row);
  }
  const groups: Row[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    const same = last && h.itemWise && ((row.no && row.no === last[0].no && (!row.party || row.party === last[0].party)) || (!row.no && !row.party && !row.rawDate));
    if (same) last.push(row); else groups.push([row]);
  }

  const out: TradeEntry[] = [];
  for (const g of groups) {
    const f = g[0];
    const e: TradeEntry = { row: f.row, date: f.date, narration: "", lines: [], debit: 0, credit: 0, error: null, kind: h.kind, invoiceNo: f.no, party: f.party, partyGstin: f.gstin, settledIn: f.settled, items: [], itemWise: h.itemWise };
    const fail = (m: string) => { e.error = e.error ?? m; };
    if (!f.date) fail(f.rawDate ? `Row ${f.row}: "${f.rawDate}" isn't a date (use DD-MM-YYYY).` : `Row ${f.row}: the date is empty.`);
    if (!f.party) fail(`Row ${f.row}: ${sale ? "Customer" : "Supplier"} is empty.`);
    if (f.gstin && india && !GSTIN.test(f.gstin)) fail(`Row ${f.row}: GSTIN "${f.gstin}" doesn't look right (15 characters, e.g. 32ABCDE1234F1Z5).`);
    const inter = india && !!home && !!f.gstin && GSTIN.test(f.gstin) && f.gstin.slice(0, 2) !== home;
    for (const r of g) {
      const taxable = r2(h.itemWise ? r.qty * r.price : r.taxable);
      if (h.itemWise && !r.item) fail(`Row ${r.row}: Item is empty.`);
      if (h.itemWise && (!r.qty || !r.price)) fail(`Row ${r.row}: Qty and Rate are needed.`);
      if (!h.itemWise && !taxable) fail(`Row ${r.row}: Taxable Value is empty.`);
      if (r.rateRaw && !/^\d+(\.\d+)?\s*%?$/.test(r.rateRaw)) fail(`Row ${r.row}: GST % "${r.rateRaw}" isn't a number.`);
      const tax = r2(taxable * r.rate / 100);
      const cg = inter || !india ? 0 : r2(tax / 2), sg = inter || !india ? 0 : r2(tax - cg), ig = inter ? tax : 0;
      e.items.push({ desc: h.itemWise ? r.item : (r.nar || (sale ? "Sales" : "Purchase")), hsn: r.hsn, qty: h.itemWise ? r.qty : 1, uqc: r.unit || "NOS", rate: h.itemWise ? r.price : taxable,
        gst_rate: r.rate, taxable, igst: india ? ig : tax, cgst: cg, sgst: sg });
    }
    const ledger = f.ledger || (sale ? "Sales" : "Purchase");
    const counter = f.settled || f.party;   // paid / received at once → Cash or the bank; otherwise the party owes / is owed
    const sum = (k: keyof TradeItem) => r2(e.items.reduce((s, i) => s + (Number(i[k]) || 0), 0));
    const taxable = sum("taxable"), cgst = sum("cgst"), sgst = sum("sgst"), igst = sum("igst");
    const total = r2(taxable + cgst + sgst + igst);
    const taxLines: [string, number][] = india
      ? [[`${sale ? "Output" : "Input"} CGST`, cgst], [`${sale ? "Output" : "Input"} SGST`, sgst], [`${sale ? "Output" : "Input"} IGST`, igst]]
      : [[`${sale ? "Output" : "Input"} VAT`, igst]];
    if (!e.error && total > 0) {
      e.lines = sale
        ? [{ ledger: counter, debit: total, credit: 0 }, { ledger, debit: 0, credit: taxable }, ...taxLines.filter(([, v]) => v > 0).map(([l, v]) => ({ ledger: l, debit: 0, credit: v }))]
        : [{ ledger, debit: taxable, credit: 0 }, ...taxLines.filter(([, v]) => v > 0).map(([l, v]) => ({ ledger: l, debit: v, credit: 0 })), { ledger: counter, debit: 0, credit: total }];
    }
    e.debit = total; e.credit = total;
    const what = h.itemWise ? e.items.map(i => i.desc).slice(0, 3).join(", ") + (e.items.length > 3 ? ` +${e.items.length - 3} more` : "") : "";
    e.narration = (f.nar && !h.itemWise ? f.nar : g.map(r => r.nar).find(Boolean))
      || `${sale ? "Sale to" : "Purchase from"} ${f.party}${f.no ? ` · ${sale ? "Inv" : "Bill"} ${f.no}` : ""}${what ? ` · ${what}` : ""}${f.settled ? ` · ${sale ? "received in" : "paid from"} ${f.settled}` : ""}`;
    out.push(e);
  }
  return out;
}

/** What the posted entry keeps for GSTR-1 / ITC and the invoice PDF. */
export function tradeInvoiceMeta(e: TradeEntry) {
  return { customer_gstin: e.kind === "sales" ? (e.partyGstin || null) : null, supplier_gstin: e.kind === "purchase" ? (e.partyGstin || null) : null,
    party: e.party, invoice_no: e.invoiceNo || null, items: e.items, source: e.itemWise ? "bulk_items" : "bulk_invoices" };
}
