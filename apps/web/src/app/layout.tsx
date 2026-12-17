import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { ThemeProvider } from "@/components/shared/theme-provider";
import { QueryProvider } from "@/components/shared/query-provider";
import { Toaster } from "sonner";
import ApiAuthInstaller from "@/components/ApiAuthInstaller";
import DatalistEnhancer from "@/components/DatalistEnhancer";
import BootReady from "@/components/BootReady";
import "@/styles/globals.css";

// Page change: the browser cross-fades one page into the next (the sidebar and top icons hold still while the work
// area glides in), and a gold bar runs along the top from the moment a link is pressed until the new page shows.
const PAGE_TURN =
  // Fade only, and nothing left applied afterwards: a transform here would make every fixed pop-up (dialogs, the
  // selection bar) position against the page instead of the screen — the dialog vanished off-screen
  ".fw-main>*{animation:fwin .3s ease-out backwards}" +
  "@keyframes fwin{from{opacity:0}}" +
  "html.fw-leaving::before{content:'';position:fixed;top:0;left:0;height:3px;z-index:2147483646;background:linear-gradient(90deg,#C9A24A,#F0D58A,#C9A24A);box-shadow:0 0 10px rgba(201,162,74,.7);border-radius:0 3px 3px 0;animation:fwbar 2.4s cubic-bezier(.1,.7,.2,1) forwards}" +
  "@keyframes fwbar{from{width:0}to{width:88%}}" +
  "html.fw-leaving .fw-main{opacity:.72;transition:opacity .25s}" +
  "@media (prefers-reduced-motion:reduce){.fw-main>*{animation:none}html.fw-leaving::before{animation:none;width:60%}}";

const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

// Fonts load from Google Fonts by a plain stylesheet link: next/font's build-time download broke on Google's reply
// (builds failed in next/font/google). Same families and weights, same CSS variables.
const FONT_CSS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap";

export const metadata: Metadata = {
  metadataBase: new URL((process.env.NEXT_PUBLIC_APP_URL ?? "https://frework.online").replace(/^﻿/, "")),
  // Short name under the icon when added to an iPhone / Android home screen
  applicationName: "FreWork",
  appleWebApp: { capable: true, title: "FreWork", statusBarStyle: "default" },
  title: {
    default: "FreWork – GST, ITR & AI Bookkeeping (FreBook) | Business Platform India",
    template: "%s | FreWork",
  },
  description:
    "FreWork is India's all-in-one business platform: GST registration, ITR filing, company registration, FreBook AI bookkeeping with Tally, coworking spaces and freelance professionals — all in one place.",
  keywords: [
    "FreWork",
    "frework.online",
    "FreWork India",
    "GST registration India",
    "GST filing online India",
    "income tax filing India",
    "ITR filing online",
    "company registration India",
    "business services online India",
    "accounting services India",
    "virtual accountant India",
    "statutory audit India",
    "tax audit India",
    "ROC compliance India",
    "TDS filing India",
    "MSME registration India",
    "business registration India",
    "GST return filing",
    "online tax consultant India",
    "GST consultant India",
    "income tax consultant India",
    "bookkeeping services India",
    "AI accountant India",
    "AI bookkeeping software",
    "accounting software India",
    "Tally AI",
    "FreBook",
    "payroll services India",
    "coworking space India",
    "freelance professionals India",
  ],
  authors: [{ name: "FreWork" }],
  creator: "FreWork",
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: "https://frework.online",
    title: "FreWork – GST, ITR & AI Bookkeeping (FreBook) | Business Platform India",
    description: "FreWork is India's all-in-one business platform: GST registration, ITR filing, company registration and FreBook — AI bookkeeping with Tally and WhatsApp.",
    siteName: "FreWork",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "FreWork – GST, ITR & AI Bookkeeping (FreBook) | Business Platform India",
    description: "FreWork is India's all-in-one business platform: GST registration, ITR filing, company registration and FreBook — AI bookkeeping with Tally and WhatsApp.",
    creator: "@frework",
    images: ["/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large" },
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    // Meta Business domain verification for frework.online (business portfolio "FreWork")
    other: { "facebook-domain-verification": "06d023lra2u8suan8esp5vm1narqco" },
  },
};

export const viewport: Viewport = {
  themeColor: "#0F2044",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONT_CSS} />
        <style>{`:root{--font-inter:"Inter",system-ui,-apple-system,"Segoe UI",sans-serif;--font-plus-jakarta:"Plus Jakarta Sans","Inter",system-ui,sans-serif}`}</style>
        {/* JSON-LD: LocalBusiness + Services structured data for Google */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": ["AccountingService", "ProfessionalService"],
                "@id": "https://frework.online/#organization",
                "name": "FreWork",
                "alternateName": ["FreWork India", "FreWork Online", "frework"],
                "url": "https://frework.online",
                "logo": "https://frework.online/logo.png",
                "description": "FreWork is India's all-in-one business operating system — GST registration, ITR filing, company registration, coworking spaces, freelance professionals and accounting services online.",
                "areaServed": { "@type": "Country", "name": "India" },
                "priceRange": "₹₹",
                "currenciesAccepted": "INR",
                "paymentAccepted": "Cash, Credit Card, UPI, Net Banking",
                "telephone": "+919539028318",
                "email": "support@frework.online",
                "sameAs": ["https://frework.online", "https://www.youtube.com/@frebookindia"],
                "hasOfferCatalog": {
                  "@type": "OfferCatalog",
                  "name": "FreWork Services",
                  "itemListElement": [
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "GST Registration", "description": "Online GST registration for businesses across India. Get your GSTIN in 3-5 working days." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "GST Return Filing", "description": "Monthly, quarterly and annual GST return filing — GSTR-1, GSTR-3B, GSTR-9 by expert CAs." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Income Tax Return Filing", "description": "ITR-1 to ITR-6 filing for individuals, salaried, business owners and companies." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Company Registration", "description": "Private Limited, LLP, OPC, Sole Proprietorship and Partnership firm registration in India." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Virtual Accountant", "description": "Dedicated virtual accountant for bookkeeping, invoicing, payroll and financial reporting." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "TDS Filing", "description": "TDS deduction calculation, challan payment and quarterly return filing (24Q, 26Q)." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "ROC / MCA Compliance", "description": "Annual ROC filings, DIR-3 KYC, MGT-7, AOC-4 and MCA compliance for companies." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Statutory Audit", "description": "Statutory audit under Companies Act 2013 by qualified Chartered Accountants." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "Tax Audit (44AB)", "description": "Tax audit under Section 44AB of the Income Tax Act for eligible businesses." } },
                    { "@type": "Offer", "itemOffered": { "@type": "Service", "name": "MSME Registration", "description": "Online Udyam / MSME registration to avail government benefits and subsidies." } }
                  ]
                }
              },
              {
                "@type": "WebSite",
                "@id": "https://frework.online/#website",
                "url": "https://frework.online",
                "name": "FreWork",
                "alternateName": ["FreWork India", "FreWork Online", "frework"],
                "description": "FreWork — India's all-in-one business platform for GST registration, ITR filing, company registration, coworking and expert professionals.",
                "publisher": { "@id": "https://frework.online/#organization" },
                "potentialAction": {
                  "@type": "SearchAction",
                  "target": { "@type": "EntryPoint", "urlTemplate": "https://frework.online/services?q={search_term_string}" },
                  "query-input": "required name=search_term_string"
                }
              }
            ]
          }) }}
        />
        {META_PIXEL_ID && (
          <>
            <Script id="meta-pixel" strategy="afterInteractive">{`
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              'https://connect.facebook.net/en_US/fbevents.js');
              fbq('init', '${META_PIXEL_ID}');
              fbq('track', 'PageView');
            `}</Script>
            <noscript>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img height="1" width="1" style={{ display: "none" }}
                src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
                alt=""
              />
            </noscript>
          </>
        )}
      </head>
      <body className="min-h-screen bg-background font-sans antialiased">
        {/* Shown only if the page hasn't started within ~1 s; after 10 s it offers Reload — never a blank window */}
        <div id="fw-boot" role="status" aria-live="polite" data-nosnippet="">
          <style dangerouslySetInnerHTML={{ __html: "#fw-boot{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;background:#F4EFE4;opacity:0;animation:fwboot .2s ease-out 1.2s forwards;font-family:Georgia,serif}html[data-ready] #fw-boot{display:none}@keyframes fwboot{to{opacity:1}}#fw-boot .c{display:flex;flex-direction:column;align-items:center;gap:14px;color:#0F2B25;text-align:center;padding:24px}#fw-boot .s{width:38px;height:38px;border-radius:50%;border:3px solid #E6DFD0;border-top-color:#C9A24A;animation:fwspin .9s linear infinite}@keyframes fwspin{to{transform:rotate(360deg)}}#fw-boot b{font-size:22px}#fw-boot small{font:13px/1.5 system-ui,sans-serif;color:#5E6B66;max-width:320px}#fw-boot button{display:none;height:42px;padding:0 22px;border-radius:999px;border:none;background:#0F2B25;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}#fw-boot.slow button{display:inline-block}#fw-boot.slow .s{display:none}@media (prefers-reduced-motion:reduce){#fw-boot,#fw-boot .s{animation:none;opacity:1}}" + PAGE_TURN }} />
          <div className="c"><span className="s" aria-hidden="true" /><b>Opening FreBook…</b><small>Getting your books ready.</small><button type="button" onClick={undefined} data-reload="1">Reload</button></div>
          <script dangerouslySetInnerHTML={{ __html: "setTimeout(function(){var b=document.getElementById('fw-boot');if(b&&!document.documentElement.dataset.ready){b.className='slow';var m=b.querySelector('small');if(m)m.textContent='Taking longer than usual. Your connection or the app window may be stuck — reload to try again.';}},10000);document.addEventListener('click',function(e){var t=e.target;if(t&&t.getAttribute&&t.getAttribute('data-reload'))location.reload();});" }} />
        </div>
        <BootReady />
        <ApiAuthInstaller />
        <DatalistEnhancer />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <QueryProvider>
            {children}
            <Toaster richColors position="top-right" />
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
