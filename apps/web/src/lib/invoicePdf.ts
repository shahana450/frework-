// An invoice as an A4 PDF, drawn server side (pdf-lib, no browser) — sent on WhatsApp as a document.
// Standard PDF fonts have no rupee sign, so amounts read "Rs.".
// Layout: logo and seller on the left, the title and invoice facts on the right; Bill to and Details boxes; an item
// table with a green header and right-aligned figures; a totals box with the grand total on a green band; amount in
// words, bank details / notes / terms on the left and the signature on the right; a quiet footer on every page.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { invoiceTotals, amountInWords, type InvoiceDoc } from "./invoiceDoc";

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (iso: string) => {
  if (!iso) return "";
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  return isNaN(+d) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};
// Standard fonts are WinAnsi only: replace what they can't draw
const clean = (s: string) => String(s ?? "").replace(/₹/g, "Rs.").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
// A control ledger is not a customer name
const realName = (s: string) => /^(accounts? receivables?|sundry debtors|trade receivables|debtors|customers?)(\s*\(.*\))?$/i.test(s.trim()) ? "" : s;

const W = 595.28, H = 841.89, M = 36;
const C = {
  ink: rgb(0.063, 0.141, 0.122), muted: rgb(0.40, 0.45, 0.43), line: rgb(0.88, 0.85, 0.78), soft: rgb(0.984, 0.969, 0.937),
  band: rgb(0.953, 0.925, 0.867), green: rgb(0.071, 0.208, 0.176), gold: rgb(0.788, 0.635, 0.29), white: rgb(1, 1, 1),
};

export async function invoicePdf(doc: InvoiceDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.title} ${doc.invoiceNo}`); pdf.setProducer("FreBook"); pdf.setCreator("FreBook");
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages: PDFPage[] = [];
  let page: PDFPage = pdf.addPage([W, H]); pages.push(page);

  const text = (s: string, x: number, y: number, o: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; right?: boolean; center?: boolean } = {}) => {
    const f = o.f ?? reg, size = o.size ?? 9, t = clean(s);
    const w = f.widthOfTextAtSize(t, size);
    page.drawText(t, { x: o.right ? x - w : o.center ? x - w / 2 : x, y, size, font: f, color: o.color ?? C.ink });
  };
  const wrap = (s: string, width: number, f: PDFFont, size: number) => {
    const out: string[] = [];
    for (const para of clean(s).split(/\n/)) {
      let cur = "";
      for (const w of para.split(/\s+/).filter(Boolean)) { const t = cur ? cur + " " + w : w; if (f.widthOfTextAtSize(t, size) > width && cur) { out.push(cur); cur = w; } else cur = t; }
      if (cur) out.push(cur);
    }
    return out;
  };
  const box = (x: number, y: number, w: number, h: number, fill = C.soft, border = C.line) => page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: border, borderWidth: 0.6 });
  const image = async (url?: string | null): Promise<PDFImage | null> => {
    const m = url?.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
    if (!m) return null;
    try { const bytes = Buffer.from(m[2], "base64"); return /png/i.test(m[1]) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes); } catch { return null; }
  };
  const fit = (img: { width: number; height: number }, maxW: number, maxH: number) => { const s = Math.min(maxW / img.width, maxH / img.height, 1); return { width: img.width * s, height: img.height * s }; };
  const [logo, sign] = await Promise.all([image(doc.seller.logo), image(doc.seller.signature)]);

  // ── Top band
  page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: C.green });
  page.drawRectangle({ x: 0, y: H - 10, width: W, height: 2, color: C.gold });

  // ── Header: logo + seller (left), title + facts (right)
  let y = H - 34;
  let ly = y;
  if (logo) { const d = fit(logo, 120, 52); page.drawImage(logo, { x: M, y: ly - d.height + 8, ...d }); ly -= d.height + 8; }
  text(doc.seller.name, M, ly, { f: bold, size: 14, color: C.green }); ly -= 14;
  for (const l of wrap(doc.seller.address, 270, reg, 8.5).slice(0, 4)) { text(l, M, ly, { size: 8.5, color: C.muted }); ly -= 11; }
  const sellerBits = [doc.seller.gstin && `GSTIN: ${doc.seller.gstin}`, doc.seller.pan && !doc.seller.gstin && `PAN: ${doc.seller.pan}`, doc.seller.state && `State: ${doc.seller.state}`].filter(Boolean) as string[];
  for (const b of sellerBits) { text(b, M, ly, { size: 8.5, color: C.muted }); ly -= 11; }
  const contact = [doc.seller.phone && `Ph: ${doc.seller.phone}`, doc.seller.email].filter(Boolean).join("   ");
  if (contact) { text(contact, M, ly, { size: 8.5, color: C.muted }); ly -= 11; }

  text(doc.title.toUpperCase(), W - M, y - 6, { f: bold, size: 20, color: C.green, right: true });
  const facts = ([["Invoice No.", doc.invoiceNo], ["Invoice date", dmy(doc.date)], ["Due date", dmy(doc.dueDate)]] as const).filter(([, v]) => v);
  const fx = W - M - 200, fh = facts.length * 16 + 10;
  let fy = y - 24 - fh;
  box(fx, fy, 200, fh);
  facts.forEach(([k, v], i) => { const yy = fy + fh - 17 - i * 16; text(k, fx + 10, yy, { size: 8.5, color: C.muted }); text(v, W - M - 10, yy, { f: bold, size: 9, right: true }); });
  y = Math.min(ly, fy) - 16;

  // ── Bill to · Details
  const bw = (W - 2 * M - 12) / 2;
  const buyerName = realName(doc.buyer.name) || "Cash customer";
  const bLines = [...wrap(doc.buyer.address, bw - 20, reg, 8.5).slice(0, 3), ...([doc.buyer.gstin && `GSTIN: ${doc.buyer.gstin}`, doc.buyer.state && `State: ${doc.buyer.state}`, doc.buyer.phone && `Ph: ${doc.buyer.phone}`].filter(Boolean) as string[])];
  const dLines = ([["Place of supply", doc.placeOfSupply], ["Supply type", doc.items.some(i => i.igst > 0) ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"], ["Reverse charge", "No"]] as const).filter(([, v]) => v);
  const bh = Math.max(34 + bLines.length * 11, 22 + dLines.length * 13) + 8;
  box(M, y - bh, bw, bh, C.white); box(M + bw + 12, y - bh, bw, bh, C.white);
  text("BILL TO", M + 10, y - 14, { f: bold, size: 7.5, color: C.gold });
  text(buyerName, M + 10, y - 28, { f: bold, size: 11 });
  bLines.forEach((l, i) => text(l, M + 10, y - 41 - i * 11, { size: 8.5, color: C.muted }));
  text("DETAILS", M + bw + 22, y - 14, { f: bold, size: 7.5, color: C.gold });
  dLines.forEach(([k, v], i) => { const yy = y - 29 - i * 13; text(k, M + bw + 22, yy, { size: 8.5, color: C.muted }); text(v, W - M - 10, yy, { f: bold, size: 8.5, right: true }); });
  y -= bh + 16;

  // ── Items
  const inter = doc.items.some(i => i.igst > 0);
  type Col = { h: string; x: number; right: boolean };
  const R = W - M - 8;
  const cols: Col[] = inter
    ? [{ h: "#", x: M + 8, right: false }, { h: "Description", x: M + 26, right: false }, { h: "HSN/SAC", x: 270, right: false }, { h: "Qty", x: 345, right: true }, { h: "Rate", x: 405, right: true }, { h: "GST %", x: 440, right: true }, { h: "IGST", x: 495, right: true }, { h: "Amount", x: R, right: true }]
    : [{ h: "#", x: M + 8, right: false }, { h: "Description", x: M + 26, right: false }, { h: "HSN/SAC", x: 245, right: false }, { h: "Qty", x: 318, right: true }, { h: "Rate", x: 374, right: true }, { h: "GST %", x: 406, right: true }, { h: "CGST", x: 452, right: true }, { h: "SGST", x: 498, right: true }, { h: "Amount", x: R, right: true }];
  const descW = (inter ? 270 : 245) - (M + 26) - 8;
  const header = () => {
    page.drawRectangle({ x: M, y: y - 7, width: W - 2 * M, height: 20, color: C.green });
    for (const c of cols) text(c.h, c.x, y, { f: bold, size: 8, color: C.white, right: c.right });
    y -= 20;
  };
  header();
  doc.items.forEach((i, k) => {
    const desc = wrap(i.desc || "Item", descW, reg, 9);
    const rowH = Math.max(1, desc.length) * 11 + 9;
    if (y - rowH < 170) { page = pdf.addPage([W, H]); pages.push(page); y = H - 50; header(); }
    if (k % 2 === 1) page.drawRectangle({ x: M, y: y - rowH + 11, width: W - 2 * M, height: rowH, color: C.soft });
    const vals = inter
      ? [String(k + 1), "", i.hsn || "", `${i.qty} ${i.unit || ""}`.trim(), money(i.rate), `${i.gstRate}%`, money(i.igst), money(i.taxable + i.igst)]
      : [String(k + 1), "", i.hsn || "", `${i.qty} ${i.unit || ""}`.trim(), money(i.rate), `${i.gstRate}%`, money(i.cgst), money(i.sgst), money(i.taxable + i.cgst + i.sgst)];
    cols.forEach((c, n) => { if (n !== 1) text(vals[n], c.x, y, { size: 9, right: c.right, color: n === 0 ? C.muted : C.ink, f: n === vals.length - 1 ? bold : reg }); });
    desc.forEach((d, n) => text(d, M + 26, y - n * 11, { size: 9 }));
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 10 }, end: { x: W - M, y: y + 10 }, thickness: 0.5, color: C.line });
  });

  // ── Totals (right) and amount in words (left)
  const t = invoiceTotals(doc.items);
  const rows: [string, number][] = [["Taxable value", t.taxable]];
  if (t.igst) rows.push(["IGST", t.igst]);
  if (t.cgst) rows.push(["CGST", t.cgst]);
  if (t.sgst) rows.push(["SGST", t.sgst]);
  if (t.roundOff) rows.push(["Round off", t.roundOff]);
  const tw = 220, tx = W - M - tw, th = rows.length * 15 + 12 + 26;
  if (y - th < 150) { page = pdf.addPage([W, H]); pages.push(page); y = H - 50; }
  y -= 8;
  box(tx, y - th, tw, th);
  rows.forEach(([k, v], i) => { const yy = y - 17 - i * 15; text(k, tx + 12, yy, { size: 9, color: C.muted }); text(`Rs. ${money(v)}`, W - M - 12, yy, { size: 9, right: true }); });
  page.drawRectangle({ x: tx, y: y - th, width: tw, height: 26, color: C.green });
  text("TOTAL", tx + 12, y - th + 9, { f: bold, size: 10, color: C.white });
  text(`Rs. ${money(t.total)}`, W - M - 12, y - th + 9, { f: bold, size: 12, color: C.white, right: true });

  const lw = tx - M - 16;
  text("AMOUNT IN WORDS", M, y - 14, { f: bold, size: 7.5, color: C.gold });
  let wy = y - 27;
  for (const l of wrap(amountInWords(t.total), lw, bold, 9)) { text(l, M, wy, { f: bold, size: 9 }); wy -= 12; }
  y = Math.min(y - th, wy) - 18;

  // ── Bank details, notes, terms (left) · signature (right)
  const sigTop = y;
  for (const [k, v] of [["BANK DETAILS", doc.bankDetails], ["NOTES", doc.notes], ["TERMS", doc.terms]] as const) {
    if (!v?.trim() || y < 90) continue;
    text(k, M, y, { f: bold, size: 7.5, color: C.gold }); y -= 12;
    for (const l of wrap(v, lw, reg, 8.5)) { if (y < 80) break; text(l, M, y, { size: 8.5, color: C.muted }); y -= 11; }
    y -= 8;
  }
  const sy = Math.max(Math.min(sigTop, 160), 92);
  text(`For ${doc.seller.name}`, W - M, sy, { f: bold, size: 9, right: true });
  if (sign) { const d = fit(sign, 150, 40); page.drawImage(sign, { x: W - M - d.width, y: sy - 50 + (40 - d.height) / 2, ...d }); }
  page.drawLine({ start: { x: W - M - 150, y: sy - 56 }, end: { x: W - M, y: sy - 56 }, thickness: 0.6, color: C.line });
  text("Authorised signatory", W - M, sy - 67, { size: 8, color: C.muted, right: true });

  // ── Footer on every page
  pages.forEach((p, i) => {
    page = p;
    page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.5, color: C.line });
    text("This is a computer-generated invoice.", M, 27, { size: 7.5, color: C.muted });
    text("Made with FreBook · frework.online", W / 2, 27, { size: 7.5, color: C.muted, center: true });
    text(`Page ${i + 1} of ${pages.length}`, W - M, 27, { size: 7.5, color: C.muted, right: true });
  });
  return pdf.save();
}
