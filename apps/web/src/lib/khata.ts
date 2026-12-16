// Handwritten account books (khata / bahi / cash book / notebook pages) photographed by traditional shops: how the AI
// reads them. Used by the chat (each line becomes a voucher in the review list) and by WhatsApp.
export const KHATA_RULES = `HANDWRITTEN ACCOUNT BOOK PAGES (khata, bahi, cash book, a notebook page), in any language or script — Malayalam, Hindi, Tamil, Kannada, Telugu, Gujarati, Marathi, Urdu or mixed with English:
- Every written line is its own transaction. Read them all, top to bottom, on every page.
- A date written once applies to the lines under it until the next date. No year written: use the current financial year.
- Translate items to English; keep person and shop names as written (in English letters).
- Money IN to the business: jama, varavu (വരവ്), aaya, aamad, received, cr, "+". Money OUT: naam, chelavu (ചെലവ്), kharch, gaya, paid, dr, "-".
- A person's name with udhar / baaki / kadam (കടം) / credit: goods sold to them on credit (they owe us) — or bought on credit if the column or heading says so.
- Not transactions, leave out: b/f, c/f, opening, balance, total, sub-total, page carried forward, crossed-out lines.
- Cash unless the line names a bank, UPI, GPay, PhonePe or cheque.
- Never guess a figure: leave out a line whose amount can't be read, and say which one.`;
