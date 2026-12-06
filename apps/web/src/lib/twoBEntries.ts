// GSTR-2B bills (B2B, amendments, supplier credit / debit notes) → purchase rows for the Purchases & Expenses review:
// supplier, GSTIN, bill no., date, taxable value and the tax exactly as the supplier reported it. Pure.
import type { TwoBDoc } from "./itcMatch";
import { rebuildTrade, type TradeEntry } from "./tradeTemplate";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function twoBToTradeEntries(docs: TwoBDoc[], period = ""): TradeEntry[] {
  return docs.map((d, i) => {
    const back = d.value < 0 || d.taxable < 0;          // supplier's credit note: a purchase return (Debit Note)
    const taxable = Math.abs(d.taxable), igst = Math.abs(d.igst), cgst = Math.abs(d.cgst), sgst = Math.abs(d.sgst), cess = Math.abs(d.cess);
    const tax = igst + cgst + sgst;
    const rate = taxable ? Math.round((tax / taxable) * 10000) / 100 : 0;
    const supplier = (d.supplier || d.gstin || "Supplier").trim();
    const e: TradeEntry = {
      row: i + 1, date: d.date, narration: `${back ? "Credit note" : d.note ? "Debit note" : "Purchase"} ${d.docNo} · ${supplier} · from GSTR-2B${period ? ` ${period}` : ""}`.slice(0, 200),
      lines: [], debit: 0, credit: 0, error: d.date ? null : `Bill ${d.docNo}: no date in the 2B file.`,
      kind: "purchase", invoiceNo: d.docNo, party: supplier, partyGstin: d.gstin, settledIn: "", itemWise: false, ledger: "Purchase", india: true,
      invoiceValue: Math.abs(d.value) || null,
      items: [{ desc: "As per GSTR-2B", hsn: "", qty: 1, uqc: "NOS", rate: taxable, gst_rate: rate, taxable, igst, cgst, sgst }],
    };
    rebuildTrade(e);
    if (cess) {                                         // cess isn't part of the GST split: its own input line
      const partyLine = e.lines.find(l => l.ledger === supplier);
      if (partyLine) partyLine.credit = r2(partyLine.credit + cess);
      e.lines.splice(e.lines.length - 1, 0, { ledger: "Input Cess", debit: cess, credit: 0 });
      e.debit = e.credit = r2(e.debit + cess);
      if (e.warning && /Invoice value/.test(e.warning) && Math.abs((e.invoiceValue ?? 0) - e.debit) <= 1) e.warning = null;
    }
    if (back) {                                         // a return: the same lines, the other way round
      e.lines = e.lines.map(l => ({ ledger: l.ledger, debit: l.credit, credit: l.debit }));
      e.voucherType = "debit_note";
    }
    const notes = [d.rcm ? "Reverse charge — the tax is payable by you; check the tax lines." : "", !d.itcAvailable ? "ITC not available on this bill — the tax may belong in the cost." : ""].filter(Boolean).join(" ");
    if (notes) e.warning = [e.warning, notes].filter(Boolean).join(" ");
    return e;
  });
}

/** GSTR-2B from a portal file: JSON, or the Excel download (its B2B sheets). */
export async function read2BFile(file: File): Promise<TwoBDoc[]> {
  const { parse2BJson, parse2BGrid } = await import("./itcMatch");
  if (/\.json$/i.test(file.name) || file.type === "application/json") return parse2BJson(JSON.parse(await file.text()));
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  return wb.SheetNames.filter(n => /b2b/i.test(n)).flatMap(n => parse2BGrid(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: "", raw: true }) as unknown[][]));
}

/** "Feb 2026" from a portal file name like 022026_32AAAAA..._GSTR2B_….xlsx */
export function twoBPeriodOf(fileName: string): string {
  const pm = fileName.match(/(?:^|[^0-9])(0[1-9]|1[0-2])(20\d{2})(?![0-9])/);
  return pm ? new Date(`${pm[2]}-${pm[1]}-01T00:00:00`).toLocaleString("en-IN", { month: "short", year: "numeric" }) : "";
}
