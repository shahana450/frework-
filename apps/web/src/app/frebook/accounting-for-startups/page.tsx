import type { Metadata } from "next";
import Link from "next/link";
import { FREBOOK_PRICE_LABEL } from "@/lib/plans";
import { FB_CSS, FbHeader, FbFooter, FbRelated, FB_APP, FB_DEMO } from "@/components/frebook/shell";

// Keyword page: "accounting for startups India", "AI accounting for startups", "startup bookkeeping India",
// "accounting startups", "AI accounting startup India".

const PAGE_URL = "https://frework.online/frebook/accounting-for-startups";
const TITLE = "AI Accounting & Bookkeeping for Startups in India – FreBook";
const DESCRIPTION =
  "Startup accounting in India without a full-time accountant: keep GST, TDS and investor-ready books current by chat with FreBook, an AI accountant built by an Indian startup.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  keywords: [
    "accounting for startups India", "startup accounting India", "AI accounting for startups", "bookkeeping for startups India",
    "accounting startups India", "AI accounting startup India", "AI bookkeeping", "AI accountant", "FreBook",
  ],
  openGraph: { type: "article", url: PAGE_URL, siteName: "FreWork", locale: "en_IN", title: TITLE, description: DESCRIPTION, images: [{ url: "/og-image.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-image.png"] },
  robots: { index: true, follow: true },
};

const NEEDS = [
  { h: "Clean books before the first cheque", p: "Investors and banks ask for a trial balance, P&L and Balance Sheet. Reconstructing a year of transactions during due diligence is slow and costly." },
  { h: "GST and TDS from month one", p: "Once registered, GST returns and TDS on rent, professional fees and contractors come due every month or quarter." },
  { h: "Founder time is the scarcest resource", p: "Founders should record a transaction in seconds, not learn voucher types." },
  { h: "Grant and scheme reporting", p: "Startup grants and government schemes often ask for utilisation statements backed by proper books." },
];

const FAQS = [
  { q: "Do early-stage startups in India need proper books of accounts?",
    a: "Yes. A company must keep double-entry books from incorporation, and GST-registered startups must keep GST records. Clean books also make funding, grants and bank loans much easier." },
  { q: "Can a startup use AI instead of hiring an accountant?",
    a: "For day-to-day bookkeeping, largely yes. An AI accountant like FreBook drafts entries from plain-language descriptions and keeps GST and TDS current. You still need a CA for audit, ROC filings, tax returns and advice." },
  { q: "Does FreBook work with our CA's Tally?",
    a: "Yes. FreBook pushes entries to Tally and imports from it, so your CA can finalise in the software they already use." },
  { q: "How much does it cost?",
    a: `FreBook starts at ${FREBOOK_PRICE_LABEL} a month plus GST, with a 14-day free trial. Yearly billing gets 2 months free.` },
  { q: "Who makes FreBook?",
    a: "FreBook is built in Kozhikode, Kerala by FRENODE (OPC) Private Limited, a DPIIT-recognised startup registered with Kerala Startup Mission." },
];

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Article",
      headline: "AI Accounting & Bookkeeping for Startups in India",
      description: DESCRIPTION,
      mainEntityOfPage: PAGE_URL,
      inLanguage: "en-IN",
      dateModified: "2026-12-17",
      publisher: { "@id": "https://frework.online/#organization" },
      about: { "@type": "SoftwareApplication", name: "FreBook", url: "https://frework.online/frebook" },
    },
    { "@type": "FAQPage", mainEntity: FAQS.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "FreWork", item: "https://frework.online" },
        { "@type": "ListItem", position: 2, name: "FreBook", item: "https://frework.online/frebook" },
        { "@type": "ListItem", position: 3, name: "Accounting for startups", item: PAGE_URL },
      ],
    },
  ],
};

export default function StartupsPage() {
  return (
    <div className="fb">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <style>{FB_CSS}</style>
      <FbHeader />
      <main>
        <div className="fb-wrap fb-crumb"><Link href="/">FreWork</Link> › <Link href="/frebook">FreBook</Link> › Accounting for startups</div>

        <section className="fb-hero">
          <div className="fb-wrap">
            <span className="fb-tag">For founders · India</span>
            <h1>AI Accounting &amp; Bookkeeping for Startups in India</h1>
            <p className="fb-lead">
              Investor-ready books from day one, without hiring a full-time accountant. Tell FreBook what happened; it keeps your
              ledgers, GST and TDS current and hands your CA clean numbers.
            </p>
            <div className="fb-cta">
              <Link className="fb-btn fb-gold" href={FB_APP}>Start free for 14 days</Link>
              <a className="fb-btn fb-ghost" href={FB_DEMO} target="_blank" rel="noopener">Talk to us on WhatsApp</a>
            </div>
          </div>
        </section>

        <section>
          <div className="fb-wrap">
            <h2>What startup accounting needs to get right</h2>
            <p className="fb-sub">The problems we hear most from Indian founders.</p>
            <div className="fb-grid">
              {NEEDS.map(n => <div className="fb-card" key={n.h}><h3>{n.h}</h3><p>{n.p}</p></div>)}
            </div>
          </div>
        </section>

        <section className="fb-alt">
          <div className="fb-wrap fb-prose">
            <h2 style={{ marginTop: 0 }}>How startups use FreBook</h2>
            <ul className="fb-ticks">
              <li>Founders record expenses, vendor bills and customer receipts by chat or WhatsApp in seconds</li>
              <li>Bank statements import in bulk and are matched against the books</li>
              <li>GST invoices, GSTR-1 / GSTR-3B data and section-wise TDS stay current</li>
              <li>Live P&amp;L, Balance Sheet and trial balance for investor updates, bank loans and grant reports</li>
              <li>Your CA reviews in FreBook or finalises in Tally with one push</li>
            </ul>
            <h2>Built by a startup, for startups</h2>
            <p>
              FreBook is made in Kozhikode, Kerala by FRENODE (OPC) Private Limited — a DPIIT-recognised startup registered with Kerala
              Startup Mission. We built it because we kept seeing early-stage companies lose weeks rebuilding their books just before a
              funding round or a grant claim.
            </p>
            <p>Plans start at {FREBOOK_PRICE_LABEL} a month plus GST.</p>
          </div>
        </section>

        <section id="faq">
          <div className="fb-wrap">
            <h2>Startup accounting: common questions</h2>
            <p className="fb-sub">Quick answers for founders.</p>
            {FAQS.map((f, i) => <details key={f.q} open={i === 0}><summary>{f.q}</summary><p>{f.a}</p></details>)}
          </div>
        </section>

        <FbRelated current="startups" />

        <section className="fb-final">
          <div className="fb-wrap">
            <h2>Chat in. Books out.</h2>
            <p>Spend your time building. Let FreBook keep the books.</p>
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
