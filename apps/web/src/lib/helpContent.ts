// Help & FAQ content for /help. Each answer is short plain text (also used for search and Google's FAQ data),
// with an optional picture: numbered steps, a WhatsApp chat example, the GST split, or where to click.
import { FREBOOK_PLANS_LIST } from "./plans";
import { TRIAL_DAYS } from "./claimTrial";

export type Illustration =
  | { kind: "steps"; steps: string[] }
  | { kind: "chat"; lines: { from: "you" | "frebook"; text: string }[] }
  | { kind: "gst" }
  | { kind: "path"; path: string[] }
  | { kind: "plans" };
export type QA = { q: string; a: string[]; pic?: Illustration; link?: { label: string; href: string } };
export type HelpTopic = { id: string; title: string; icon: string; blurb: string; items: QA[] };

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const planLine = FREBOOK_PLANS_LIST.map(p => `${p.name} — ${rupees(p.price)} a month or ${rupees(p.yearly)} a year, ${p.credits.toLocaleString("en-IN")} AI credits a month, any number of businesses`).join("; ");

/** A click-path in the left menu: Menu › group › page (› button). */
const go = (...p: string[]): Illustration => ({ kind: "path", path: ["Menu", ...p] });

export const HELP: HelpTopic[] = [
  {
    id: "start", title: "Getting started", icon: "🚀", blurb: "Sign up, add your business, first entries",
    items: [
      { q: "What is FreBook?", a: ["FreBook is online accounting for Indian businesses. You record sales, purchases, expenses and bank entries by typing in plain words — on the website or on WhatsApp — and FreBook keeps proper double-entry books.", "From those books you get GST invoices, GSTR-1 and GSTR-3B working, P&L, Balance Sheet (Schedule III), Trial Balance, ledgers, and a push to Tally."] },
      { q: "How do I start?", a: ["Create an account, add your business, and start recording. The free trial gives you every feature."],
        pic: { kind: "steps", steps: ["Sign up with Google or WhatsApp", "Add your business (name, GSTIN, state)", "Record a sale, bill or expense", "See your reports update"] }, link: { label: "Create a free account", href: "/register" } },
      { q: "Do I need to know accounting?", a: ["No. Type what happened — “Paid rent 25,000 from bank” — and FreBook works out the debit and credit, the ledgers and the GST. You check the draft and confirm.", "Accountants can still see and edit every journal, ledger and voucher."] },
      { q: "Can I keep more than one business?", a: ["Yes. One login can hold any number of businesses on every plan; they share the plan's AI credits. Switch between them from the business name at the top of FreBook, or send SWITCH on WhatsApp."] },
      { q: "How do I enter my opening balances?", a: ["If you are moving from another software or starting mid-year, enter the balances as on your start date so your Balance Sheet is right from day one."],
        pic: { kind: "path", path: ["Menu", "Books", "Opening Balances"] } },
      { q: "Can my accountant or staff use my FreBook?", a: ["Yes. Invite them by email from Team & Access and choose what they can do — view only, or record entries. They sign in with their own login; you can remove them any time."],
        pic: { kind: "path", path: ["Menu", "Settings", "Team & Access"] } },
    ],
  },
  {
    id: "plans", title: "Plans & billing", icon: "💳", blurb: "Prices, trial, yearly plans, upgrades",
    items: [
      { q: "How much does FreBook cost?", a: [`${planLine}. Prices are plus 18% GST.`, "Every plan has every feature. Every plan keeps any number of businesses; plans differ only in how many AI credits you get each month."], pic: { kind: "plans" }, link: { label: "See plans", href: "/pricing" } },
      { q: "What is FreBook's fee structure?", a: [`Every plan has every feature; every plan keeps any number of businesses; plans differ only in how many AI credits come each month. ${planLine}. Prices are before 18% GST; a yearly plan gives 2 months free.`], pic: { kind: "plans" }, link: { label: "See plans", href: "/finance/pricing" } },
      { q: "Is there a free trial?", a: [`Yes — ${TRIAL_DAYS} days with every feature and any number of businesses. No card is needed to start.`] },
      { q: "What do I save with a yearly plan?", a: ["Yearly plans cost the same as 10 months — you get 2 months free. Choose Yearly on the Plans page before paying."] },
      { q: "Is there a limit on how many businesses I can add?", a: ["No. Every plan keeps any number of businesses, and they share the plan's monthly AI credits. If you run short of credits, buy a top-up pack or move to a bigger plan."],
        pic: { kind: "steps", steps: ["Add business", "“Your plan keeps 1 business”", "Upgrade to the plan that fits", "Add the business"] } },
      { q: "What are AI credits?", a: ["Each time the AI does work for you it uses credits: a chat or WhatsApp entry, a question, a bill read or a voice note uses 1 credit; an AI-read statement page uses 2. Each plan includes credits every month (Starter 1,000, Basic 1,500, Business 2,500, Pro 5,500, CA Practice 15,000) — bigger plans get more credits per rupee. You'll see a note when 80% are used; at 100% the AI pauses until next month while everything else keeps working.", "Excel and CSV statements, sales & purchase templates, manual entries and reports never use credits — download Excel from your bank's net banking when you can."] },
      { q: "Is GST charged on the subscription?", a: ["Yes, 18% GST is added at checkout, and you get a GST invoice for every payment. Add your GSTIN in Business Details to claim the input credit."] },
      { q: "How does the referral offer work?", a: ["Share your link from the Plans page. Your friend gets half off their first month, and when they pay, you get half a month off your next payment."] },
      { q: "How do I pay, and can I cancel?", a: ["Pay by UPI, card or net banking (Razorpay). Cancel any time — you keep access until the end of the period you paid for. See the Refund Policy for the 7-day rule."], link: { label: "Refund Policy", href: "/refund-policy" } },
    ],
  },
  {
    id: "whatsapp", title: "WhatsApp bookkeeping", icon: "💬", blurb: "Record and ask from WhatsApp",
    items: [
      { q: "How do I post entries from WhatsApp?", a: ["Link your number once, then send what happened as a message — like “paid rent 15000 from HDFC” — or a bill photo, PDF or voice note. FreBook replies with the entry; reply YES to post it or NO to cancel."], pic: go("Settings", "WhatsApp"), link: { label: "Link WhatsApp", href: "/finance/whatsapp" } },
      { q: "What can I type on WhatsApp?", a: ["SUMMARY — today's sales, cash and bank. LIST — customers who owe you, with reminders ready to forward. DONE — close the day after the evening message. SWITCH — change business. LOGIN — a one-tap sign-in link. HELP — everything else.", "You can also ask “profit this month?”, “GST payable?” or “Can I buy 2 lakh of stock now?”."] },
      { q: "What is the evening closing message?", a: ["At the time you choose, FreBook WhatsApps what's booked today, your cash and bank, and asks “anything not booked yet?”. Reply with the missing entries (typed or voice), then DONE to close the day."], pic: go("Transactions", "Reminders", "Evening closing"), link: { label: "Set it up", href: "/finance/reminders" } },
      { q: "Can my staff send their expenses on WhatsApp?", a: ["Yes. Give them a Viewer login (Settings › Team & Access) and link their number. When they send a bill or “paid 450 for courier”, it becomes a claim you approve in the Review Queue — owed to them until you pay them back."], pic: go("Workspace", "Review Queue") },
      { q: "How do I connect WhatsApp?", a: ["Open FreBook → Settings → WhatsApp, enter your mobile number and send the LINK code shown to FreBook's WhatsApp number. Your number is then linked to your business."],
        pic: { kind: "steps", steps: ["Settings → WhatsApp", "Enter your mobile number", "Send the LINK code on WhatsApp", "“✅ Linked” — start typing entries"] } },
      { q: "How do I record an entry on WhatsApp?", a: ["Just type it, in English, Malayalam-English or Hindi-English. FreBook replies with a draft — reply YES to post it or NO to drop it. You can also send a photo or PDF of a bill."],
        pic: { kind: "chat", lines: [
          { from: "you", text: "Paid rent 25000 from bank" },
          { from: "frebook", text: "Draft: Rent A/c Dr 25,000 · HDFC Bank Cr 25,000\nReply YES to post" },
          { from: "you", text: "YES" },
          { from: "frebook", text: "✅ Posted as JV-0142" },
        ] } },
      { q: "What can I type on WhatsApp?", a: ["Entries: “Sold goods to Asha 11800 incl GST on credit”, “200 petrol cash”.", "Questions: “Profit this month”, “Who owes me?”, “Cash and bank balance”, “GST collected last month”.", "Commands: HELP (menu), YES / NO (post or drop a draft), SWITCH (change business), LOGIN (one-tap link to the dashboard), INVOICE (after a sale — opens that invoice), LIST (overdue customers with ready-to-send reminders)."] },
      { q: "Can I get the invoice after recording a sale on WhatsApp?", a: ["Yes. After a sale is posted, reply INVOICE. You get a link that opens the invoice — view, edit, and Print / PDF to download or share it."],
        pic: { kind: "chat", lines: [
          { from: "frebook", text: "✅ Posted as SAL-0088 · Need the invoice? Reply INVOICE" },
          { from: "you", text: "INVOICE" },
          { from: "frebook", text: "🧾 Your invoice — view, edit, then Print / PDF" },
        ] } },
      { q: "Is the WhatsApp login link safe?", a: ["The link signs in as you, works once and expires quickly. Don't forward it — share the PDF of an invoice instead."] },
    ],
  },
  {
    id: "invoices", title: "Invoices & GST", icon: "🧾", blurb: "Sales invoices, GST, e-invoice, e-way bill",
    items: [
      { q: "How do I raise a GST invoice?", a: ["Open New Invoice, choose the customer (GSTIN fills their details), add items and save. FreBook adds the right GST (CGST + SGST, or IGST for another state), numbers it and makes a PDF to share on WhatsApp or email."], pic: go("Transactions", "New Invoice"), link: { label: "New invoice", href: "/finance/sales/new" } },
      { q: "How do I make an e-invoice or e-way bill?", a: ["Open the invoice and use Government files, or the e-Invoice page. FreBook fills the details from the invoice. It needs your e-invoice / e-way bill login connected once."], pic: go("Compliance", "e-Invoice & e-Way Bill") },
      { q: "How do I check my input credit against GSTR-2B?", a: ["Open ITC Match, upload GSTR-2B (or fetch it from the portal). Each bill shows as matched, amount differs, missing in books or missing in 2B. Suppliers who haven't reported your bills get a ready WhatsApp message from the “Chase suppliers” box."], pic: go("Reconciliations", "ITC Match & 3B Table 4"), link: { label: "Open ITC match", href: "/finance/gst/itc" } },
      { q: "What does the late fee figure on due dates mean?", a: ["Each GST, TDS or tax due date shows what being late would cost in rupees — late fee per day plus interest — so you know what's at stake. See it on Home under Coming up and in WhatsApp reminders."], pic: go("Workspace", "Dashboard", "Coming up") },
      { q: "Do the section numbers follow the new Income-tax Act?", a: ["Yes. From 1 April 2026 the Income-tax Act, 2025 applies, so FreBook shows the new section with the old one in brackets — for example s.36(4) (old 40A(3)) for cash payments. Entries before that date keep the old numbers."] },
      { q: "How do I make a sales invoice?", a: ["Go to New Invoice, pick or add the customer, type the items with quantity, price and GST rate, choose whether it's paid, and save. The invoice and the accounting entry are made together."],
        pic: { kind: "steps", steps: ["New Invoice", "Pick customer", "Add items, qty, price, GST", "Save → Print / PDF"] } },
      { q: "When is it CGST + SGST and when is it IGST?", a: ["It depends on where the customer is. Same state as your business → CGST and SGST, half each. Another state → IGST, the full rate. FreBook decides from the customer's GSTIN or state."], pic: { kind: "gst" } },
      { q: "My prices already include GST — what do I do?", a: ["Tick “Prices include GST” on the invoice. FreBook works the taxable value and GST back out of the price."] },
      { q: "How do I add many customers or items at once?", a: ["Use Import from Excel: on New Invoice (“Import customers”, “Import items”) or on Customers & Suppliers. Download the template, fill one row each, upload, check the preview and import. Names that already exist are updated."],
        pic: { kind: "steps", steps: ["⬇ Download template", "Fill one row each", "⬆ Upload", "Check preview → Import"] } },
      { q: "How do I download or share an invoice?", a: ["Open the invoice and press Print / PDF, then choose “Save as PDF”. You can edit details on the invoice before printing."] },
      { q: "Can FreBook make my e-invoice (IRN) and e-way bill?", a: ["FreBook makes the government's JSON file from your invoice. Open the invoice → “e-Invoice file” or “e-Way bill file”, download, and upload it on einvoice1.gst.gov.in (Bulk Upload) or ewaybillgst.gov.in (Bulk Generation). FreBook checks GSTIN, pincode and HSN first and tells you what to fix."],
        pic: { kind: "steps", steps: ["Open invoice", "e-Invoice / e-Way bill file", "Fix anything flagged", "Upload on the GST portal"] } },
      { q: "Does FreBook file my GST returns?", a: ["FreBook prepares GSTR-1 and GSTR-3B from your books and shows any problems. You (or your CA) file them on the GST portal. FreBook never stores your portal password."], pic: { kind: "path", path: ["Menu", "Compliance", "GST Returns"] } },
    ],
  },
  {
    id: "bank", title: "Bank & payments", icon: "🏦", blurb: "Statements, reconciliation, collections",
    items: [
      { q: "How do I upload a bank statement?", a: ["Open Import Statement and drop the PDF, Excel or CSV from your net banking (password-protected PDFs open in your browser). FreBook suggests a ledger for every line — from how you booked it before, then rules, then AI. Check and post."], pic: go("Transactions", "Import Statement"), link: { label: "Import a statement", href: "/finance/banking/import" } },
      { q: "How do I match my books with the bank?", a: ["Open Bank Reconciliation. It lists what is in the bank but not in your books, and the other way round."], pic: go("Reconciliations", "Bank Reconciliation") },
      { q: "Can customer payments be matched by themselves?", a: ["Yes. Add your UPI ID on Collect Payments; every reminder then carries a UPI link with a reference for that customer. When the payment shows in your bank statement or feed, FreBook books it to that customer automatically."], pic: go("Transactions", "Collect Payments") },
      { q: "How do I import my bank statement?", a: ["Go to Banking → Import Statement and upload the statement. FreBook reads each transaction and suggests the ledger (rent, sales, a supplier…). Check the suggestions and post."],
        pic: { kind: "steps", steps: ["Download statement from your bank", "Upload in Import Statement", "Check suggested ledgers", "Post"] } },
      { q: "How do I enter many bills or entries at once (bulk)?", a: ["Two ways. Drop all the files — bills, invoices, statements, photos — into Smart Inbox and review one list. Or download the Excel template in FreBook AI (Bulk entries · Excel template), fill one row per entry, and attach it: every row comes up for review and posts together."],
        pic: { kind: "steps", steps: ["Smart Inbox: drop the files", "Or FreBook AI → Excel template", "Check the list", "Post all"] }, link: { label: "Open Smart Inbox", href: "/finance/inbox" } },
      { q: "What is Smart Inbox?", a: ["Smart Inbox reads many files at once — bank statements, purchase and sales bills, GSTR-2B, Form 26AS, Excel — in the background. You get one list of drafted entries to check and post, and every file is kept on the Shelf."], link: { label: "Open Smart Inbox", href: "/finance/inbox" } },
      { q: "Which statement format is best?", a: ["Excel (.xlsx) or CSV — read exactly, instantly, and free. PDFs and photos also work; the AI reads them and each page uses 2 AI credits."] },
      { q: "My PDF statement is very long. Will it work?", a: ["Yes. Long PDFs are read in small batches of pages with a progress bar — a 1,000-page statement takes several minutes, so keep the tab open. If a few pages can't be read, you keep the rest and FreBook tells you which pages to upload again."] },
      { q: "Can FreBook fetch my bank transactions automatically?", a: ["Not yet. We are working on bank feeds through India's Account Aggregator system. Until then, upload the statement (Excel is quickest)."] },
      { q: "How do I follow up customers who owe me?", a: ["Collect Payments shows who owes you, oldest first, with a ready-made WhatsApp reminder (polite, firm or Malayalam) and a UPI pay link. You press send from your own WhatsApp."], pic: { kind: "path", path: ["Menu", "Transactions", "Collect Payments"] } },
      { q: "Can I get automatic reminders?", a: ["Yes. On Collect Payments, switch on Auto reminders (Daily or Mondays). At 9 AM FreBook WhatsApps you who's overdue; reply LIST to get each customer's reminder ready to send."],
        pic: { kind: "chat", lines: [
          { from: "frebook", text: "💰 3 customers owe you ₹48,000 overdue. Reply LIST" },
          { from: "you", text: "LIST" },
          { from: "frebook", text: "1. ABC Traders — ₹22,000 · 41 days\nTap to send: wa.me/…" },
        ] } },
    ],
  },
  {
    id: "reports", title: "Reports", icon: "📊", blurb: "P&L, Balance Sheet, ledgers, Excel",
    items: [
      { q: "How do I make a loan application pack for the bank?", a: ["Open Reports and press Loan pack. You get an Excel file with a loan summary, CMA-style operating statement and balance sheet analysis, ratios (current ratio, DSCR…), two years of projections and cash flow. Have your CA check it before sending."], pic: go("Reports", "Profit & Loss", "Loan pack") },
      { q: "How do I give my CA what they need for the income-tax return?", a: ["Open Reports and press ITR pack. It has the income computation with add-backs (cash payments, unpaid dues, possible personal expenses), income-tax depreciation, and TDS / advance tax paid — a draft for your CA."], pic: go("Reports", "Profit & Loss", "ITR pack") },
      { q: "Can FreBook tell me if I can afford a purchase?", a: ["Ask in FreBook AI or on WhatsApp: “Can I buy 2 lakh of stock now?”. FreBook looks at your cash and bank, the usual money in and out, and GST, salaries and payments due, and answers yes, wait a few days, or no. Free — no AI credit."], pic: go("Workspace", "FreBook AI") },
      { q: "Where are my P&L and Balance Sheet?", a: ["In Reports — use TB, P&L and Balance Sheet in the top bar. They follow the Schedule III format, with numbered notes. Choose the financial year at the top."], pic: { kind: "path", path: ["Top bar", "TB · P&L · Balance Sheet"] } },
      { q: "How do I see what makes up a figure?", a: ["Click a line or amount in the Trial Balance, P&L or Balance Sheet to open that ledger for the same year. In the ledger, click any row to see the entry. “← Back” returns you to where you were."],
        pic: { kind: "steps", steps: ["Balance Sheet", "Click a figure", "Ledger opens", "Click a row → the entry"] } },
      { q: "Can I see opening balances and the year's movement in the Trial Balance?", a: ["Yes. Switch the Trial Balance to “Opening & transactions” to see Opening, Debit, Credit and Closing for every account."] },
      { q: "How do I download my statements in Excel?", a: ["On Reports, press “Excel — all statements”: one workbook with Balance Sheet, P&L, Notes, Trial Balance and Cash Flow. Each ledger also has its own Excel button."] },
      { q: "Why doesn't my Balance Sheet balance?", a: ["FreBook checks every statement and shows a red warning if something doesn't add up. Usual causes: opening balances not entered, or an entry posted to the wrong year. Ask us on WhatsApp and we'll help find it."] },
    ],
  },
  {
    id: "tally", title: "Tally", icon: "🔗", blurb: "Push to and import from Tally",
    items: [
      { q: "Will FreBook push the same entry into Tally twice?", a: ["No. Before pushing, FreBook checks Tally for a voucher with the same date, amount and party. If it finds one, it asks “Push anyway” or “Skip — it's a duplicate”. Auto-push skips such entries by itself and tells you."], pic: go("Settings", "Tally") },
      { q: "Does FreBook work with Tally?", a: ["Yes. FreBook can push your entries into Tally (manually or automatically) and import from Tally. A small FreBook Tally Bridge runs on the computer where Tally is open."],
        pic: { kind: "steps", steps: ["Install Tally Bridge", "Open Tally with your company", "Turn on Auto-push in FreBook", "Entries appear in Tally"] } },
      { q: "How do I connect Tally?", a: ["Open Tally with your company on your computer, then in FreBook go to Settings → Tally. Download and run the FreBook Tally Bridge once, press Connect and pick your Tally company. Keep Tally and the bridge open while you push entries."],
        pic: { kind: "steps", steps: ["Open Tally with your company", "FreBook → Settings → Tally", "Run the Tally Bridge", "Connect and pick the company"] }, link: { label: "Open Tally settings", href: "/finance/tally" } },
      { q: "What is Auto-push?", a: ["With Auto-push on (the switch in FreBook's top bar), new entries go to Tally by themselves while the bridge is running. Anything missed is caught up the next time it connects."] },
      { q: "Tally says “Educational mode” and some dates fail.", a: ["Tally's Educational version only accepts entries on certain days of the month. Use a licensed Tally for real books — FreBook won't change your entry dates to get around it."] },
    ],
  },
  {
    id: "ai", title: "FreBook AI", icon: "✨", blurb: "Type, speak or photograph — FreBook writes the entry",
    items: [
      { q: "How do I record an entry by typing?", a: ["Open FreBook AI and type what happened in plain words — English, Malayalam, Hindi or Hinglish. FreBook drafts the entry with the right ledgers and GST. Nothing posts until you press confirm."], pic: go("Workspace", "FreBook AI"), link: { label: "Open FreBook AI", href: "/finance/chat-book" } },
      { q: "Can FreBook read a bill photo or PDF?", a: ["Yes. Tap 📎 in FreBook AI and attach the bill. It reads the party, invoice number, items and GST. A PDF with many bills opens a review list so you post them all together."], pic: go("Workspace", "FreBook AI", "📎 Attach") },
      { q: "Can it read my handwritten khata book?", a: ["Yes. Photograph the page and attach it. Each written line becomes an entry — in any language. Lines it can't read clearly are left out and named, never guessed."], pic: go("Workspace", "FreBook AI", "📎 Attach") },
      { q: "Can I ask questions about my business?", a: ["Yes — “profit this month”, “GST payable”, “bank balance”, “who owes me”. These come straight from your books, free."], pic: go("Workspace", "FreBook AI", "Ask") },
      { q: "Does FreBook warn me about mistakes?", a: ["Yes: possible duplicate entries, a locked year, and cash rules — for example a cash payment over ₹10,000 to one party in a day, which is not allowed as an expense in income tax."] },
    ],
  },
  {
    id: "bulk", title: "Many entries at once", icon: "📊", blurb: "Excel templates, Smart Inbox and the Shelf",
    items: [
      { q: "How do I post many entries using Excel?", a: ["In FreBook AI open “Many entries at once — download the Excel template”. Pick Journal, Receipts & payments, Sales or Purchases (invoice-wise or item-wise). Fill it, attach it with 📎, check the review list and post."], pic: { kind: "steps", steps: ["FreBook AI › Many entries at once", "Download the template", "Fill it in Excel", "Attach with 📎 and review", "Post"] }, link: { label: "Open FreBook AI", href: "/finance/chat-book" } },
      { q: "Where do I upload my sales or purchase register?", a: ["Use Sales Entries (Excel) or Purchases & Expenses (Excel). Add a GSTIN column and FreBook decides IGST or CGST + SGST from the party's state; a Place of Supply column works when there's no GSTIN."], pic: go("Transactions", "Sales Entries (Excel)") },
      { q: "I have a pile of bills. What's quickest?", a: ["Drop them all into Smart Inbox. Each one is read and drafted; you review and post."], pic: go("Workspace", "Smart Inbox"), link: { label: "Open Smart Inbox", href: "/finance/inbox" } },
      { q: "Where are my documents kept?", a: ["On the Shelf, filed by type — GST, income tax, TDS, bank, bills, notices, payroll and registrations. Notices keep their reply-by date and show in your due dates."], pic: go("Inventory & Files", "Shelf") },
      { q: "What are Network Bills?", a: ["When a supplier who also uses FreBook bills your GSTIN, the bill arrives here with the same invoice, amount and GST. Accept it and it's in your purchases — no typing."], pic: go("Workspace", "Network Bills"), link: { label: "Open Network Bills", href: "/finance/network" } },
    ],
  },
  {
    id: "checks", title: "Checks", icon: "🛡", blurb: "Cash rules, personal spends, year-end, licences, notices",
    items: [
      { q: "What does the Checks page do?", a: ["It looks through your books for things that can cost you money — cash rule breaks, personal spends booked as business, supplier price rises, year-end entries not done, licences expiring — and gives a one-tap fix for each."], pic: go("Workspace", "Checks"), link: { label: "Open Checks", href: "/finance/checks" } },
      { q: "What are the cash rules?", a: ["Paying more than ₹10,000 in cash to one party in a day — the expense is not allowed in income tax. Taking ₹2 lakh or more in cash from one person, or a cash loan of ₹20,000 or more — a penalty equal to the amount. Pay and collect by bank or UPI instead."], pic: go("Workspace", "Checks", "Cash rules") },
      { q: "How do I fix personal expenses in the books?", a: ["Checks › Personal spends lists items like school fees or groceries. Press Move to Drawings if it was personal, or Business if it wasn't."], pic: go("Workspace", "Checks", "Personal spends") },
      { q: "How do I close the year?", a: ["Checks › Year-end close books depreciation (income-tax rates) and missing monthly expenses in one tap each, then guides you through closing stock, reconciliation and locking the year."], pic: go("Workspace", "Checks", "Year-end close") },
      { q: "Can FreBook remind me before my licences expire?", a: ["Yes. Checks › Licences: add FSSAI, trade licence, Shops Act, fire NOC and others with the certificate and expiry date. You'll be reminded on Home and on WhatsApp."], pic: go("Workspace", "Checks", "Licences") },
      { q: "I got a GST or income-tax notice. Can FreBook help?", a: ["Yes. Checks › Notice reply: upload the notice. FreBook compares each point with your books and drafts a point-wise reply you can edit and download. Uses 3 AI credits. Have your CA check it before sending."], pic: go("Workspace", "Checks", "Notice reply") },
    ],
  },
  {
    id: "find", title: "Where to find things", icon: "🧭", blurb: "Menu paths for every feature",
    items: [
      { q: "Where is the menu?", a: ["On the left of every FreBook page (on a phone, tap ☰). It has groups: Workspace, Transactions, Books, Reports, Compliance, Reconciliations, Inventory & Files and Settings. Press Ctrl + K (Jump to) to search any page by name."] },
      { q: "Workspace", a: ["Dashboard · FreBook AI (chat entries) · Smart Inbox (many bills) · All Businesses · Get Started · Review Queue (drafts and staff claims) · Network Bills · Checks · Upload Documents · Insights · Utilities · History."], pic: go("Workspace") },
      { q: "Transactions", a: ["New Invoice · Invoices · Sales Entries (Excel) · Receivables · Collect Payments · Reminders (incl. evening closing) · Credit Note · New Bill · Payables · Purchases & Expenses (Excel) · Debit Note · Expenses · Payments · Banking · Import Statement · Bank History · Payroll · Customers & Suppliers."], pic: go("Transactions") },
      { q: "Books", a: ["Books & Tally Push · Journal · Ledger · Chart of Accounts · Opening Balances · Audit Log."], pic: go("Books") },
      { q: "Reports", a: ["Profit & Loss · Balance Sheet · Cash Flow · Trial Balance (with Excel, Loan pack and ITR pack buttons) · Monthly Recap · Business Analysis · MIS Report · Analysis & Audit."], pic: go("Reports") },
      { q: "Compliance", a: ["360° Audit · Accounting Detective · GST Returns · GST Desk (all clients) · GSTR-1 · GSTR-3B · GSTR-9 Annual · Composition (CMP-08) · e-Invoice & e-Way Bill · TDS · Form 168 / 130 (26AS / 16)."], pic: go("Compliance") },
      { q: "Reconciliations", a: ["Bank Reconciliation · ITC Match & 3B Table 4 (with supplier chaser) · GSTR-1 / 3B vs Books · GST Reconciliation."], pic: go("Reconciliations") },
      { q: "Inventory & Files", a: ["Inventory (items, stock) · Shelf (all your documents)."], pic: go("Inventory & Files") },
      { q: "Settings", a: ["Business Details (incl. Backup & Restore) · Region & Currency · Tally · Integrations · Portal Connect · WhatsApp · Financial Years · Team & Access · Client Access · CA Dashboard · Plans & AI credits · Help & FAQ."], pic: go("Settings") },
    ],
  },  {
    id: "safety", title: "Data & security", icon: "🔒", blurb: "Privacy, access, backups",
    items: [
      { q: "How do I take a backup of my books?", a: ["Open Business Details and scroll to Your data. Download backup gives a .frebook file to keep on a pendrive or Drive. Restore from backup brings it back as a new business on any FreBook account — it never changes existing books."], pic: go("Settings", "Business Details", "Backup & Restore") },
      { q: "Does FreBook work without internet?", a: ["Pages you opened before stay available offline, and new entries you make offline are kept and posted when you're back online. AI chat, bill reading and Tally need internet."] },
      { q: "Can I install FreBook like an app?", a: ["Yes. In Chrome or Edge, use Install FreBook (the install icon in the address bar, or the prompt FreBook shows). It opens in its own window with a desktop icon."] },
      { q: "Is my data safe?", a: ["Data travels over encrypted connections (HTTPS), and every business is walled off — only you and the people you invite can see it. Each team member's access is limited to what you allow."] },
      { q: "Does FreBook store my GST or bank portal passwords?", a: ["No. FreBook never asks for or stores portal passwords. Files for the GST portal are downloaded by you and uploaded by you."] },
      { q: "Can I take my data out?", a: ["Yes. Download statements, ledgers and the Trial Balance in Excel at any time, and push your books to Tally."] },
    ],
  },
  {
    id: "help", title: "Support", icon: "🙋", blurb: "Talk to us",
    items: [
      { q: "How do I contact support?", a: ["WhatsApp or call +91 95390 28318, or write from the Contact page. We usually reply within a few hours on working days."], link: { label: "Contact us", href: "/contact" } },
      { q: "Can you keep my books for me?", a: ["Yes — FreBook Managed: our accounting team keeps your books in FreBook every month and you see everything live. See the Pricing page."], link: { label: "Pricing", href: "/pricing" } },
    ],
  },
];
