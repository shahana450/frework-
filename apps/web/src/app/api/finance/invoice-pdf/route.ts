import { NextRequest, NextResponse } from "next/server";
import { requireBusiness, serverError } from "@/lib/apiAuth";
import { invoicePdf } from "@/lib/invoicePdf";
import type { InvoiceDoc } from "@/lib/invoiceDoc";

// "Print / PDF" on an invoice: the designed A4 PDF of exactly what is on screen (edits included, saved or not).
// Nothing is stored; the PDF comes straight back to open, print or save.
export const maxDuration = 30;

const str = (v: unknown, max = 400) => String(v ?? "").slice(0, max);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as { business_id?: string; doc?: InvoiceDoc };
    const gate = await requireBusiness(req, b.business_id);
    if (gate instanceof NextResponse) return gate;
    const d = b.doc;
    if (!d || !Array.isArray(d.items) || !d.items.length || d.items.length > 500) return NextResponse.json({ error: "Nothing to print." }, { status: 400 });
    const logo = typeof d.seller?.logo === "string" && d.seller.logo.length < 3_000_000 ? d.seller.logo : null;
    const signature = typeof d.seller?.signature === "string" && d.seller.signature.length < 2_000_000 ? d.seller.signature : null;
    const party = (p: Partial<InvoiceDoc["buyer"]> | undefined) => ({ name: str(p?.name, 200), address: str(p?.address, 600), gstin: str(p?.gstin, 20), state: str(p?.state, 60), phone: str(p?.phone, 40), email: str(p?.email, 120) });
    const doc: InvoiceDoc = {
      invoiceNo: str(d.invoiceNo, 60), date: str(d.date, 10), dueDate: str(d.dueDate, 10), placeOfSupply: str(d.placeOfSupply, 60), title: str(d.title, 40) || "Invoice",
      seller: { ...party(d.seller), logo, signature, pan: str(d.seller?.pan, 12) },
      buyer: party(d.buyer),
      items: d.items.map(i => ({ desc: str(i.desc, 600), hsn: str(i.hsn, 12), qty: num(i.qty), unit: str(i.unit, 12), rate: num(i.rate), gstRate: num(i.gstRate), taxable: num(i.taxable), igst: num(i.igst), cgst: num(i.cgst), sgst: num(i.sgst) })),
      notes: str(d.notes, 2000), terms: str(d.terms, 2000), bankDetails: str(d.bankDetails, 1000),
    };
    const bytes = await invoicePdf(doc);
    const name = `Invoice-${(doc.invoiceNo || "draft").replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) { return serverError("invoice-pdf", e, "Couldn't make the PDF."); }
}
