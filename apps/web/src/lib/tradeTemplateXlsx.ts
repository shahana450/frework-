// Bulk entry workbooks in the browser: download the Sales / Purchase templates, and read an uploaded sheet into
// review entries (Sales / Purchase template, Receipts & Payments template, or the simple journal template). No AI.
import { parseTradeGrid, SALES_SUMMARY_HEADERS, SALES_ITEM_HEADERS, PURCHASE_SUMMARY_HEADERS, PURCHASE_ITEM_HEADERS, type TradeContext } from "./tradeTemplate";
import { parseSimpleGrid, parseCashBankGrid, type SimpleEntry } from "./simpleTemplate";

/** The entries in an uploaded workbook, or null when it isn't one of the templates. */
export async function readEntriesFile(file: File, ctx: TradeContext = {}): Promise<SimpleEntry[] | null> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const ws = wb.Sheets["Entries"] ?? wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true }) as unknown[][];
  const entries = parseTradeGrid(grid, ctx) ?? parseCashBankGrid(grid) ?? parseSimpleGrid(grid);
  return entries && entries.length ? entries : null;
}

/** "sales" / "purchase" when the entries are from a Sales or Purchase template, else null. */
export const tradeKindOf = (entries: SimpleEntry[] | null): "sales" | "purchase" | null => {
  const k = (entries?.[0] as { kind?: string } | undefined)?.kind;
  return k === "sales" || k === "purchase" ? k : null;
};

// Sales / Purchase, invoice-wise or item-wise: one workbook each, with sample rows and an instructions sheet
export async function downloadTradeTemplate(kind: "sales" | "purchase", itemWise: boolean) {
  const XLSX = await import("xlsx");
  const sale = kind === "sales";
  const head = sale ? (itemWise ? SALES_ITEM_HEADERS : SALES_SUMMARY_HEADERS) : (itemWise ? PURCHASE_ITEM_HEADERS : PURCHASE_SUMMARY_HEADERS);
  const rows = sale
    ? (itemWise
      ? [["01-04-2026", "INV-101", "Asha Traders", "32AAAAA1111A1Z5", "Basmati rice 25 kg", "1006", 10, "BAG", 1850, 5, "Sales", "", ""],
         ["01-04-2026", "INV-101", "Asha Traders", "", "Sugar 1 kg", "1701", 20, "KG", 45, 5, "Sales", "", ""],
         ["02-04-2026", "INV-102", "Walk-in customer", "", "Basmati rice 25 kg", "1006", 1, "BAG", 1900, 5, "Sales", "Cash", "Counter sale"]]
      : [["01-04-2026", "INV-101", "Asha Traders", "32AAAAA1111A1Z5", 10000, 18, "Sales", "", "Goods sold on credit"],
         ["02-04-2026", "INV-102", "Bengaluru Retail Pvt Ltd", "29BBBBB2222B1Z5", 25000, 18, "Sales", "HDFC Bank", "Paid by NEFT"],
         ["03-04-2026", "INV-103", "Walk-in customer", "", 1500, 5, "Sales", "Cash", ""],
         ["04-04-2026", "INV-104", "Ravi (Bengaluru)", "", 3000, 18, "Sales", "Cash", "Online order shipped to Karnataka", "Karnataka"]])
    : (itemWise
      ? [["01-04-2026", "B-77", "Kerala Supplies", "32CCCCC3333C1Z5", "Basmati rice 25 kg", "1006", 40, "BAG", 1600, 5, "Purchase", "", ""],
         ["01-04-2026", "B-77", "Kerala Supplies", "", "Sugar 1 kg", "1701", 100, "KG", 38, 5, "Purchase", "", ""],
         ["03-04-2026", "B-78", "TN Mills", "33DDDDD4444D1Z5", "Packing bags", "6305", 500, "NOS", 6, 18, "Purchase", "Federal Bank", ""]]
      : [["01-04-2026", "B-77", "Kerala Supplies", "32CCCCC3333C1Z5", 20000, 18, "Purchase", "", "Stock on credit"],
         ["02-04-2026", "B-78", "TN Mills", "33DDDDD4444D1Z5", 12000, 12, "Purchase", "HDFC Bank", ""],
         ["03-04-2026", "B-79", "Office Mart", "", 2500, 18, "Office Expenses", "Cash", "Stationery"]]);
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws["!cols"] = head.map(h => ({ wch: /Narration/.test(h) ? 30 : /Customer|Supplier|Item|Ledger/.test(h) && !/GSTIN/.test(h) ? 24 : /GSTIN/.test(h) ? 18 : 12 }));
  const who = sale ? "Customer" : "Supplier", no = sale ? "Invoice No" : "Bill No", led = sale ? "Sales Ledger" : "Purchase Ledger", set = sale ? "Received In" : "Paid From";
  const help = XLSX.utils.aoa_to_sheet([
    [`FreBook ${sale ? "sales" : "purchase"} template (${itemWise ? "item-wise" : "invoice-wise"}) — how to fill`], [""],
    [itemWise ? `• One row = one item. Rows with the same ${no} and ${who} become ONE invoice with all its items.` : `• One row = one ${sale ? "invoice" : "bill"} (totals only, no items).`],
    ["• Date: DD-MM-YYYY."],
    [`• ${no}: the ${sale ? "invoice" : "supplier's bill"} number — it goes into the entry, GSTR-1 / ITC and the invoice.`],
    [`• ${who}: the name as in your books. A new name becomes a new ledger after you confirm its group.`],
    [`• ${who} GSTIN: optional. Same state as your GSTIN → CGST + SGST; another state → IGST. No GSTIN → CGST + SGST, unless you write the Place of Supply.`],
    ["• Place of Supply: optional, only needed when there is no GSTIN — the state name or code (e.g. Karnataka or 29). Another state → IGST."],
    [itemWise ? "• Qty and Rate: rate per unit BEFORE GST. Taxable value = Qty × Rate. Unit: NOS, KG, BAG, BOX …" : "• Taxable Value: the amount BEFORE GST."],
    ["• GST %: 0, 5, 12, 18 or 28 (VAT % outside India). The tax is worked out for you."],
    [`• ${led}: optional — ${sale ? "Sales" : "Purchase"} if left blank (e.g. ${sale ? "Sales - Services" : "Purchase - Raw material, Office Expenses"}).`],
    [`• ${set}: leave blank for a credit ${sale ? "sale (the customer owes you)" : "purchase (you owe the supplier)"}. Write Cash or your bank ledger name if it was ${sale ? "received" : "paid"} at once.`],
    ["• Narration: optional."],
    [sale ? "• Posts: Dr Customer (or Cash/Bank) · Cr Sales · Cr Output CGST/SGST or IGST." : "• Posts: Dr Purchase · Dr Input CGST/SGST or IGST · Cr Supplier (or Cash/Bank)."],
    ["• Delete the sample rows, then attach the file in FreBook AI with the 📎 button. You review every entry before anything is posted."],
  ]);
  help["!cols"] = [{ wch: 120 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Entries");
  XLSX.utils.book_append_sheet(wb, help, "Instructions");
  XLSX.writeFile(wb, `FreBook-${sale ? "Sales" : "Purchase"}-${itemWise ? "Itemwise" : "Invoicewise"}-Template.xlsx`);
}
