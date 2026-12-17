import type { Metadata } from "next";
import Link from "next/link";
import { FREBOOK_PRICE_LABEL } from "@/lib/plans";
import { FB_CSS, FbHeader, FbFooter, FbRelated, FB_APP, FB_DEMO } from "@/components/frebook/shell";

// Keyword page: "books of accounts using AI", "maintain books of accounts with AI",
// "books of accounts India", "AI bookkeeping".

const PAGE_URL = "https://frework.online/frebook/books-of-accounts-with-ai";
const TITLE = "Maintain Books of Accounts Using AI in India – FreBook";
const DESCRIPTION =
  "Which books of accounts Indian businesses must keep under income tax, GST and the Companies Act, and how AI bookkeeping with FreBook keeps them complete and current by chat.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  keywords: [
    "books of accounts using AI", "books of accounts by using AI", "maintain books of accounts with AI", "books of accounts India",
    "AI bookkeeping", "AI accountant", "electronic books of accounts", "bookkeeping for small business India", "FreBook",
  ],
  openGraph: { type: "article", url: PAGE_URL, siteName: "FreWork", locale: "en_IN", title: TITLE, description: DESCRIPTION, images: [{ url: "/og-image.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-image.png"] },
  robots: { index: true, follow: true },
};

const BOOKS = [
  { h: "Cash book and bank book", p: "Every receipt and payment, by cash and by bank." },
  { h: "Journal", p: "Adjustments, credit purchases and sales, and other non-cash entries." },
  { h: "Ledger", p: "Account-wise and party-wise balances drawn from the journal." },
  { h: "Sales and purchase records", p: "Invoices issued and bills received, with GST details." },
  { h: "GST records", p: "Outward and inward supplies, input tax credit, tax paid and stock where relevant." },
  { h: "Supporting documents", p: "Bills, invoices, vouchers and bank statements that back each entry." },
];

const FAQS = [
  { q: "Can books of accounts be maintained using AI in India?",
    a: "Yes. The law cares about what is recorded and how it is kept, not who typed it. Books kept electronically are accepted, so an AI tool can draft the entries as long as they are complete, accurate, supported by documents and reviewed. In FreBook every AI-drafted entry is confirmed by a person before it posts." },
  { q: "Who has to maintain books of accounts?",
    a: "Businesses and professionals above the income or turnover limits in income-tax law, every GST-registered person, and every company and LLP. Your CA can confirm what applies to you." },
  { q: "Are electronic books of accounts valid?",
    a: "Yes. Indian law allows books in electronic form. Companies must also keep a daily back-up on servers in India and use accounting software that records an audit trail of edits." },
  { q: "How long must books of accounts be kept?",
    a: "Generally at least 6 years for income tax, 72 months from the annual return due date for GST, and 8 years for companies — longer if a case or assessment is pending. Check with your CA for your situation." },
  { q: "Does AI bookkeeping replace my accountant?",
    a: "No. It removes data entry. Your accountant or CA still reviews, finalises, files and signs." },
];

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Article",
      headline: "Maintain Books of Accounts Using AI in India",
      description: DESCRIPTION,
      mainEntityOfPage: PAGE_URL,
      inLanguage: "en-IN",
      dateModified: "2026-12-17",
      publisher: { "@id": "https://frework.online/#organization" },
      about: { "@type": "SoftwareApplication", name: "FreBook", url: "https://frework.online/frebook" },
    },
    {
      "@type": "HowTo",
      name: "How to maintain books of accounts using AI with FreBook",
      step: [
        { "@type": "HowToStep", name: "Set up the business", text: "Add the business name, GSTIN and opening balances, or import them from Tally." },
        { "@type": "HowToStep", name: "Record transactions as they happen", text: "Describe each sale, purchase, expense or payment by chat or WhatsApp, or import the bank statement." },
        { "@type": "HowToStep", name: "Confirm each draft", text: "Check the journal entry FreBook drafts, with GST and TDS, and confirm it." },
        { "@type": "HowToStep", name: "Review monthly with your accountant", text: "Share the trial balance, ledgers, P&L and Balance Sheet, or push to Tally for finalisation." },
      ],
    },
    { "@type": "FAQPage", mainEntity: FAQS.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "FreWork", item: "https://frework.online" },
        { "@type": "ListItem", position: 2, name: "FreBook", item: "https://frework.online/frebook" },
        { "@type": "ListItem", position: 3, name: "Books of accounts using AI", item: PAGE_URL },
      ],
    },
  ],
};

export default function BooksOfAccountsPage() {
  return (
    <div className="fb">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <style>{FB_CSS}</style>
      <FbHeader />
      <main>
        <div className="fb-wrap fb-crumb"><Link href="/">FreWork</Link> › <Link href="/frebook">FreBook</Link> › Books of accounts using AI</div>

        <section className="fb-hero">
          <div className="fb-wrap">
            <span className="fb-tag">Guide · Indian compliance</span>
            <h1>Maintain Books of Accounts Using AI</h1>
            <p className="fb-lead">
              What books Indian businesses must keep, why most fall behind, and how an AI accountant keeps them complete and current
              — one chat message at a time.
            </p>
            <div className="fb-cta">
              <Link className="fb-btn fb-gold" href={FB_APP}>Start FreBook</Link>
              <a className="fb-btn fb-ghost" href={FB_DEMO} target="_blank" rel="noopener">Ask on WhatsApp</a>
            </div>
          </div>
        </section>

        <section>
          <div className="fb-wrap">
            <h2>Books of accounts every business should keep</h2>
            <p className="fb-sub">The exact list depends on your business type and turnover; these are the core records.</p>
            <div className="fb-grid fb-grid3">
              {BOOKS.map(b => <div className="fb-card" key={b.h}><h3>{b.h}</h3><p>{b.p}</p></div>)}
            </div>
          </div>
        </section>

        <section className="fb-alt">
          <div className="fb-wrap fb-prose">
            <h2 style={{ marginTop: 0 }}>What Indian law requires</h2>
            <p>
              <strong>Income tax.</strong> Businesses and professionals above the prescribed income or turnover limits must keep books
              of accounts that let the tax officer compute their income (section 44AA of the 1961 Act, continued in the Income-tax Act,
              2025), and certain professionals must keep specified books.
            </p>
            <p>
              <strong>GST.</strong> Every registered person must keep accounts of production or manufacture, inward and outward
              supplies, stock, input tax credit, and tax payable and paid at their principal place of business. Records may be kept
              electronically.
            </p>
            <p>
              <strong>Companies Act.</strong> Every company must keep books on an accrual, double-entry basis. Electronic books are
              allowed, with a daily back-up on servers in India, and the accounting software must record an audit trail of every change.
            </p>
            <p className="fb-note">This is a general summary, not legal advice. Your CA can confirm what applies to your business.</p>
          </div>
        </section>

        <section>
          <div className="fb-wrap fb-prose">
            <h2 style={{ marginTop: 0 }}>How AI keeps your books of accounts</h2>
            <p>
              Books fall behind because recording is a chore: someone has to sit with bills, choose ledgers and tax codes, and enter
              them. An AI accountant removes that step. With FreBook you describe what happened — &ldquo;Received ₹35,400 from Kiran
              Stores against invoice 112 by NEFT&rdquo; — or forward it on WhatsApp, or import the bank statement. FreBook drafts the
              entry, updates the cash or bank book, the party ledger and the GST records together, and shows it to you before posting.
            </p>
            <ol>
              <li><strong>Set up</strong> — business name, GSTIN and opening balances, or import from Tally.</li>
              <li><strong>Record as it happens</strong> — chat, WhatsApp, bill snaps or bank statement import.</li>
              <li><strong>Confirm each draft</strong> — check the ledgers, GST and TDS, then post.</li>
              <li><strong>Review monthly</strong> — trial balance, ledgers, P&amp;L and Balance Sheet for you and your CA, or push to Tally.</li>
            </ol>
            <p>FreBook starts at {FREBOOK_PRICE_LABEL} a month plus GST, with a 14-day free trial.</p>
          </div>
        </section>

        <section className="fb-alt" id="faq">
          <div className="fb-wrap">
            <h2>Books of accounts and AI: common questions</h2>
            <p className="fb-sub">What owners and accountants ask most.</p>
            {FAQS.map((f, i) => <details key={f.q} open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}
          </div>
        </section>

        <FbRelated current="books-of-accounts" />

        <section className="fb-final">
          <div className="fb-wrap">
            <h2>Chat in. Books out.</h2>
            <p>Keep your books of accounts current without the data entry.</p>
            <div className="fb-cta" style={{ justifyContent: "center" }}>
              <Link className="fb-btn fb-gold" href={FB_APP}>Start FreBook</Link>
              <Link className="fb-btn fb-ghost" href="/frebook">See all features</Link>
            </div>
          </div>
        </section>
      </main>
      <FbFooter />
    </div>
  );
}
