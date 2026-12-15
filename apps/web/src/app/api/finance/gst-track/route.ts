import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/apiAuth";
import { BASE, accessToken, rowsFromTrack } from "@/lib/portals/sandbox";
import { decodeGstin } from "@/lib/gstinInfo";
import { overHourly, cached, remember } from "@/lib/hourlyLimit";

// Any GSTIN's return filing history for a financial year, from the public GST record (no OTP, nothing stored).
// Used by Utilities → GSTIN check, e.g. to see whether a supplier files GSTR-1 / GSTR-3B on time.
export const maxDuration = 30;

async function track(gstin: string, fy: string, token: string) {
  const r = await fetch(`${BASE()}/gst/compliance/public/gstrs/track?financial_year=${encodeURIComponent(fy)}`, {
    method: "POST", headers: { authorization: token, "x-api-key": process.env.SANDBOX_API_KEY!, "x-api-version": "1.0.0", "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ gstin }), signal: AbortSignal.timeout(9000),
  });
  return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) as unknown };
}

export async function GET(req: NextRequest) {
  const user = await requireUser(req);
  if (user instanceof NextResponse) return user;
  const b = decodeGstin(req.nextUrl.searchParams.get("gstin") ?? "");
  if (!b.valid) return NextResponse.json({ error: b.error }, { status: 400 });
  const y = Number(req.nextUrl.searchParams.get("fy")) || (new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1);
  const fy = `FY ${y}-${String(y + 1).slice(2)}`;
  const ck = `track:${b.gstin}:${y}`;
  const hit = cached<object>(ck, 30 * 60_000);
  if (hit) return NextResponse.json(hit);
  if (overHourly(`gst:${user.id}`, 40)) return NextResponse.json({ error: "That's a lot of GSTIN checks in an hour. Try again a little later." }, { status: 429 });
  try {
    const token = await accessToken();
    let res = await track(b.gstin, fy, token).catch(() => ({ status: 0, ok: false, body: null as unknown }));
    for (const wait of [1200, 2500]) {
      if (res.ok || !(res.status === 0 || res.status >= 500)) break;
      await new Promise(r => setTimeout(r, wait));
      res = await track(b.gstin, fy, token).catch(() => ({ status: 0, ok: false, body: null as unknown }));
    }
    if (!res.ok) {
      const msg = (res.body as { message?: string } | null)?.message;
      console.error("gst-track", b.gstin.slice(0, 2) + "…", res.status, msg);
      return NextResponse.json({ error: res.status === 422 ? (msg ?? "The GST system didn't accept this GSTIN.") : "The government GST system isn't answering right now. Try again in a minute.", retry: res.status !== 422 }, { status: 502 });
    }
    const rows = rowsFromTrack(res.body);
    const out = { gstin: b.gstin, fy, fyStart: y, returns: rows };
    remember(ck, out);
    return NextResponse.json(out);
  } catch (e) {
    console.error("gst-track", e);
    return NextResponse.json({ error: (e as Error)?.message?.includes("keys") ? "The GST data service isn't set up on the server." : "Couldn't read the filing record right now. Try again in a minute.", retry: true }, { status: 502 });
  }
}
