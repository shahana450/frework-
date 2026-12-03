// The invoice PDF draws (one and many items, intra and inter state) and writes a sample for a visual check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { invoicePdf } from "../../src/lib/invoicePdf";
import type { InvoiceDoc } from "../../src/lib/invoiceDoc";

const base: InvoiceDoc = {
  invoiceNo: "INV-0053", date: "2026-12-02", dueDate: "2026-12-17", placeOfSupply: "Kerala", title: "Tax Invoice",
  seller: { name: "Frework", address: "2nd Floor, Calicut Business Centre, Mavoor Road, Kozhikode 673004", gstin: "32ABCDE1234F1Z5", state: "Kerala", phone: "+91 95390 28318", email: "accounts@frework.online", logo: null, pan: "ABCDE1234F" },
  buyer: { name: "Accounts Receivable (Debtors)", address: "", gstin: "", state: "Kerala", phone: "", email: "" },
  items: [{ desc: "Project reports", hsn: "998311", qty: 1, unit: "NOS", rate: 10000, gstRate: 18, taxable: 10000, igst: 0, cgst: 900, sgst: 900 }],
  notes: "Thank you for your business.", terms: "Payment due within 15 days.", bankDetails: "Federal Bank · A/c 12345678901 · IFSC FDRL0001234",
};

test("draws a one-line intra-state invoice", async () => {
  const bytes = await invoicePdf(base);
  assert.ok(bytes.length > 2000);
  if (process.env.INVOICE_SAMPLE) writeFileSync(process.env.INVOICE_SAMPLE, bytes);
});

test("draws many items across pages, inter-state", async () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ desc: `Item ${i + 1} with a longer description that wraps onto a second line`, hsn: "8471", qty: 2, unit: "NOS", rate: 500, gstRate: 18, taxable: 1000, igst: 180, cgst: 0, sgst: 0 }));
  const bytes = await invoicePdf({ ...base, buyer: { ...base.buyer, name: "Acme Traders Pvt Ltd", gstin: "29AAACA1234A1Z5", state: "Karnataka" }, items });
  assert.ok(bytes.length > 4000);
});
