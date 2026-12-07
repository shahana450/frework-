// FreBook demo videos on YouTube (FreWork channel). Shown on FreBook Home and in Help, each under the topic it teaches.
// To add one: upload it, set it to Public or Unlisted, and add its 11-character id here.
export type DemoVideo = { id: string; title: string; blurb: string; topic: "start" | "bank" | "invoices" | "tally"; order: number };

export const DEMO_VIDEOS: DemoVideo[] = [
  { id: "5WaLU77T1A0", title: "Getting started", blurb: "Set up your business and find your way around FreBook", topic: "start", order: 1 },
  { id: "lBrX21Ykp-E", title: "Opening balances", blurb: "Bring in last year's closing figures in a few minutes", topic: "start", order: 2 },
  { id: "xICR5TEwoDY", title: "Book an entry by chat", blurb: "Type it the way you'd say it — FreBook drafts the voucher", topic: "start", order: 3 },
  { id: "zikikwTBVVs", title: "Bank statement upload", blurb: "Turn a bank statement into entries, row by row", topic: "bank", order: 4 },
  { id: "F_KrEnZW37M", title: "Sales upload", blurb: "Post a month of sales from one Excel sheet", topic: "invoices", order: 5 },
  { id: "2Yf0OJjhgnI", title: "Purchase upload", blurb: "Purchases and expenses from a sheet, with GST split", topic: "invoices", order: 6 },
  { id: "IuNHfvvVmTM", title: "GSTR-2B import", blurb: "Book purchases straight from your GSTR-2B", topic: "invoices", order: 7 },
  { id: "BgRqgQp4vbs", title: "Push to Tally", blurb: "Send posted entries to Tally Prime in one click", topic: "tally", order: 8 },
  { id: "JPcLjAAqTqE", title: "Auto-push to Tally", blurb: "Let every new entry reach Tally on its own", topic: "tally", order: 9 },
];

export const TOPIC_LABEL: Record<DemoVideo["topic"], string> = { start: "Getting started", bank: "Banking", invoices: "Sales & purchases", tally: "Tally" };
export const youtubeUrl = (id: string) => `https://youtu.be/${id}`;
export const embedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`;
export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
