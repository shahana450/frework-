// Penalty clock: what filing or paying late actually costs, in rupees — "₹50 a day + 18% interest on ₹42,000",
// "already ₹850 (9 days late)". Indian rules as they stand (late fees under GST s.47 and Income-tax s.234E/234F,
// interest under GST s.50, IT s.201(1A)/234C, EPF/ESI). Caps and slabs are simplified; the figure is a guide.
export type PenaltyInput = { kind: string; title: string; amount: number | null; daysLeft: number; filed?: unknown };
export type Penalty = { perDay: number; fixed: number; sofar: number; weekLate: number; text: string; short: string };

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

type Rule = { perDayFee: number; cap?: number; annualInterest?: number; monthlyInterest?: number; fixed?: number; note?: string };
function ruleFor(p: PenaltyInput): Rule | null {
  const t = p.title.toLowerCase();
  if (p.kind === "gst" && /3b/.test(t)) return { perDayFee: 50, cap: 5000, annualInterest: 0.18 };
  if (p.kind === "gst" && /gstr-1|gstr1/.test(t)) return { perDayFee: 50, cap: 5000 };
  if (p.kind === "gst" && /gstr-9|annual/.test(t)) return { perDayFee: 200 };
  if (p.kind === "gst") return { perDayFee: 50, cap: 5000 };
  if (p.kind === "tds" && /return/.test(t)) return { perDayFee: 200, cap: p.amount ?? undefined };
  if (p.kind === "tds") return { perDayFee: 0, monthlyInterest: 0.015 };
  if (p.kind === "pf") return { perDayFee: 0, annualInterest: 0.12, note: "plus PF damages" };
  if (p.kind === "advance_tax") return { perDayFee: 0, monthlyInterest: 0.01 };
  if (p.kind === "itr" && /audit report/.test(t)) return { perDayFee: 0, fixed: 150000, note: "penalty up to" };
  if (p.kind === "itr") return { perDayFee: 0, fixed: 5000, monthlyInterest: 0.01 };
  return null;
}

/** The cost of being late for one due item, or null when there's no clear figure (or it's filed). */
export function penaltyFor(p: PenaltyInput): Penalty | null {
  if (p.filed) return null;
  const r = ruleFor(p);
  if (!r) return null;
  const amt = Math.max(0, p.amount ?? 0);
  const interestPerDay = r.annualInterest ? amt * r.annualInterest / 365 : 0;
  const perDay = r.perDayFee + interestPerDay;
  // Monthly interest is charged per month or part of a month: one day late already costs a full month
  const monthly = r.monthlyInterest ? amt * r.monthlyInterest : 0;
  const costFor = (days: number) => {
    if (days <= 0) return 0;
    const fee = Math.min(r.perDayFee * days, r.cap ?? Infinity);
    return fee + interestPerDay * days + monthly * Math.ceil(days / 30) + (r.fixed && !r.note ? r.fixed : 0);
  };
  const late = Math.max(0, -p.daysLeft);
  const sofar = costFor(late), weekLate = costFor(7);
  if (!perDay && !monthly && !r.fixed) return null;

  const parts: string[] = [];
  if (r.perDayFee) parts.push(`${inr(r.perDayFee)} a day${r.cap ? ` (up to ${inr(r.cap)})` : ""}`);
  if (r.annualInterest && amt) parts.push(`${Math.round(r.annualInterest * 100)}% interest on ${inr(amt)}`);
  if (r.monthlyInterest && amt) parts.push(`${r.monthlyInterest * 100}% a month on ${inr(amt)}`);
  if (r.fixed) parts.push(r.note ? `${r.note} ${inr(r.fixed)}` : `a ${inr(r.fixed)} late fee`);
  if (r.note && !r.fixed) parts.push(r.note);
  const rate = parts.join(" + ");
  const text = late > 0
    ? `Already about ${inr(sofar)} (${late} day${late === 1 ? "" : "s"} late)${perDay ? `, growing ${inr(perDay)} a day` : ""}. Late cost: ${rate}.`
    : `Filing late costs ${rate}${weekLate ? ` — about ${inr(weekLate)} if a week late` : ""}.`;
  const short = late > 0 ? `≈${inr(sofar)} so far${perDay ? `, +${inr(perDay)}/day` : ""}` : weekLate ? `late: ≈${inr(weekLate)}/week` : `late: ${rate}`;
  return { perDay, fixed: r.fixed ?? 0, sofar, weekLate, text, short };
}
