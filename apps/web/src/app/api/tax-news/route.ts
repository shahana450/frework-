import { NextResponse } from "next/server";

// Per request (the country is in the address); each country's feeds are still fetched at most once an hour
export const dynamic = "force-dynamic";

export interface TaxNewsItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: string;
  category: string;   // "GST", "Income Tax", "VAT", "Corporate Tax", "Payroll", "Compliance" …
}

// Google News searches per country: tax news from that country's authority, in English, for that region.
// ?country=AE (the open business's country) picks the set; India is the default.
const gn = (q: string, gl: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-${gl}&gl=${gl}&ceid=${gl}:en`;
const FEEDS_BY_COUNTRY: Record<string, { url: string; category: string }[]> = {
  IN: [
    { url: gn("GST India tax CBIC", "IN"), category: "GST" },
    { url: gn("income tax India CBDT ITR", "IN"), category: "Income Tax" },
    { url: gn("MCA ROC compliance India company", "IN"), category: "Compliance" },
  ],
  AE: [
    { url: gn("UAE VAT Federal Tax Authority", "AE"), category: "VAT" },
    { url: gn("UAE corporate tax FTA", "AE"), category: "Corporate Tax" },
    { url: gn("UAE e-invoicing business compliance", "AE"), category: "Compliance" },
  ],
  SA: [
    { url: gn("ZATCA VAT Saudi Arabia", "SA"), category: "VAT" },
    { url: gn("ZATCA zakat income tax Saudi", "SA"), category: "Zakat & Tax" },
    { url: gn("ZATCA e-invoicing Fatoora", "SA"), category: "E-invoicing" },
  ],
  QA: [
    { url: gn("Qatar General Tax Authority tax", "QA"), category: "Tax" },
    { url: gn("Qatar Dhareeba income tax", "QA"), category: "Income Tax" },
  ],
  OM: [
    { url: gn("Oman Tax Authority VAT", "OM"), category: "VAT" },
    { url: gn("Oman income tax companies", "OM"), category: "Income Tax" },
  ],
  BH: [
    { url: gn("Bahrain NBR VAT", "BH"), category: "VAT" },
    { url: gn("Bahrain tax business", "BH"), category: "Tax" },
  ],
  KW: [
    { url: gn("Kuwait tax companies Ministry of Finance", "KW"), category: "Tax" },
    { url: gn("Kuwait business tax", "KW"), category: "Compliance" },
  ],
  GB: [
    { url: gn("HMRC VAT businesses", "GB"), category: "VAT" },
    { url: gn("HMRC corporation tax", "GB"), category: "Corporation Tax" },
    { url: gn("HMRC PAYE payroll Making Tax Digital", "GB"), category: "Payroll" },
  ],
  US: [
    { url: gn("IRS small business tax", "US"), category: "Federal Tax" },
    { url: gn("IRS payroll tax employers", "US"), category: "Payroll" },
    { url: gn("sales tax small business states", "US"), category: "Sales Tax" },
  ],
  SG: [
    { url: gn("IRAS GST Singapore", "SG"), category: "GST" },
    { url: gn("IRAS corporate income tax Singapore", "SG"), category: "Corporate Tax" },
    { url: gn("CPF employers Singapore", "SG"), category: "Payroll" },
  ],
};
// A country without its own set: general tax news for that country
const feedsFor = (cc: string) => FEEDS_BY_COUNTRY[cc] ?? [{ url: gn(`${cc} tax business news`, "US"), category: "Tax" }];

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

// Feeds send HTML escaped (&lt;a href…) or in CDATA — unescape first, then drop the tags
function stripHtml(html: string): string {
  const unwrapped = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return decode(decode(unwrapped).replace(/<[^>]*>/g, " ")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function parseItems(xml: string, category: string): TaxNewsItem[] {
  const items: TaxNewsItem[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);

  for (const match of itemMatches) {
    const block = match[1];

    const title = stripHtml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const url = block.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ?? block.match(/<link\s+href="([^"]+)"/)?.[1] ?? "";
    const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? "";
    const source = stripHtml(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "Google News");
    // Google News descriptions only repeat the headline and source — show nothing rather than a duplicate
    let summary = stripHtml(rawDesc);
    const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!summary || bare(summary).startsWith(bare(title).slice(0, 40)) || bare(summary) === bare(source)) summary = "";
    summary = summary.slice(0, 200);
    const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ?? "";

    if (!title || title.length < 10) continue;

    const id = Buffer.from(title.slice(0, 40)).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 16);
    items.push({ id, title, summary, url, source, publishedAt: pubDate, category });
  }

  return items.slice(0, 4);
}

export async function GET(req: Request) {
  try {
    const cc = (new URL(req.url).searchParams.get("country") || "IN").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || "IN";
    const results = await Promise.allSettled(
      feedsFor(cc).map(async (feed) => {
        const res = await fetch(feed.url, {
          headers: { "User-Agent": "Mozilla/5.0 FreWork-Bot/1.0" },
          next: { revalidate: 3600 },
        });
        if (!res.ok) throw new Error(`RSS fetch failed: ${res.status}`);
        const xml = await res.text();
        return parseItems(xml, feed.category);
      })
    );

    const allItems: TaxNewsItem[] = [];
    for (const r of results) {
      if (r.status === "fulfilled") allItems.push(...r.value);
    }

    // De-duplicate by title similarity, sort by date desc
    const seen = new Set<string>();
    const deduped = allItems.filter((item) => {
      const key = item.title.toLowerCase().slice(0, 50);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    deduped.sort((a, b) => {
      const da = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
      const db = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
      return db - da;
    });

    return NextResponse.json({ items: deduped.slice(0, 9), country: cc, fetchedAt: new Date().toISOString() }, {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=7200" },
    });
  } catch (err) {
    console.error("[tax-news]", err);
    return NextResponse.json({ items: [], fetchedAt: new Date().toISOString(), error: "fetch_failed" }, { status: 200 });
  }
}
