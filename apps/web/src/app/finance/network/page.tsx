"use client";
// FreBook Network: bills your suppliers made in FreBook, waiting to be booked here in one tap. They arrive when a
// supplier who uses FreBook posts a sale to your GSTIN. Nothing is in your books until you accept it.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { readActiveBusiness } from "@/lib/activeBusiness";
import PageHero, { HeroAction, HT, SERIF } from "@/components/finance/PageHero";

type Line = { ledger: string; head: string; dr: number; cr: number };
type Item = { id: string; provider: string; external_id: string; date: string; description: string; party: string | null; amount: number; lines: Line[]; status: "new" | "posted" | "ignored"; journal_id: string | null };

const inr = (n: number) => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const date = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const card: React.CSSProperties = { background: HT.paper, border: `1px solid ${HT.line}`, borderRadius: 18, padding: 20 };
const btn = (primary?: boolean): React.CSSProperties => ({ height: 40, padding: "0 18px", borderRadius: 999, border: primary ? "none" : `1px solid ${HT.line}`, background: primary ? HT.green : "#FFFFFF", color: primary ? "#FFFFFF" : HT.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" });

export default function NetworkBills() {
  const router = useRouter();
  const [bizId, setBizId] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async (b: string) => {
    const j = await fetch(`/api/finance/connectors?business_id=${b}`).then(r => r.json()).catch(() => ({}));
    setItems(((j.items ?? []) as Item[]).filter(i => i.provider === "frebook_network"));
  }, []);
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { router.replace("/login"); return; }
      const b = (readActiveBusiness(user.id) ?? "").replace(/﻿/g, "").trim();
      if (!b) { router.push("/finance/setup"); return; }
      setBizId(b); load(b);
    });
  }, [router, load]);

  const act = async (action: "post" | "ignore", ids: string[]) => {
    setBusy(ids.length > 1 ? `all-${action}` : `${action}-${ids[0]}`); setMsg(null);
    const r = await fetch("/api/finance/connectors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business_id: bizId, action, ids }) });
    const j = await r.json().catch(() => ({}));
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, t: j.error ?? "That didn't work. Try again." }); return; }
    if (action === "post") setMsg(j.failed?.length ? { ok: false, t: `${j.posted} booked; ${j.failed.length} couldn't be: ${j.failed[0].error}` } : { ok: true, t: `✓ ${j.posted} bill${j.posted === 1 ? "" : "s"} booked in your purchases${j.created?.length ? ` (new ledger${j.created.length === 1 ? "" : "s"}: ${j.created.join(", ")})` : ""}.` });
    else setMsg({ ok: true, t: "Marked as not yours — it won't be booked." });
    await load(bizId);
  };

  const waiting = (items ?? []).filter(i => i.status === "new");
  const done = (items ?? []).filter(i => i.status !== "new");
  const seller = (i: Item) => i.description.match(/from (.+?) \(GSTIN/)?.[1] ?? i.party ?? "Supplier";
  const gstin = (i: Item) => i.description.match(/GSTIN ([0-9A-Z]{15})/)?.[1] ?? "";
  const bill = (i: Item) => i.description.match(/^Bill (\S+)/)?.[1] ?? "";
  const tax = (i: Item) => i.lines.filter(l => l.head === "duties").reduce((s, l) => s + l.dr, 0);

  return (
    <div style={{ minHeight: "100vh", background: HT.cream, fontFamily: SERIF, color: HT.ink }}>
      <PageHero eyebrow="FreBook Network" title="Bills from your suppliers" accent="one tap"
        sub="When a supplier who uses FreBook makes a sale to your GSTIN, the bill arrives here — same invoice, amount and GST. Accept it and it's in your purchases. No typing, and both sets of books match."
        actions={waiting.length > 1 ? <HeroAction primary onClick={() => act("post", waiting.map(i => i.id))} disabled={!!busy}>{busy === "all-post" ? "Booking…" : `Accept all ${waiting.length}`}</HeroAction> : undefined}
        tiles={[
          { label: "Waiting", value: waiting.length, sub: waiting.length ? inr(waiting.reduce((s, i) => s + i.amount, 0)) : "Nothing to accept" },
          { label: "Booked", value: done.filter(i => i.status === "posted").length },
          { label: "Suppliers", value: new Set((items ?? []).map(gstin)).size, sub: "on FreBook" },
        ]} />

      <main style={{ maxWidth: 1000, margin: "0 auto", padding: "22px clamp(14px,3vw,28px) 60px", display: "flex", flexDirection: "column", gap: 14 }}>
        {msg && <div role="status" style={{ ...card, padding: "12px 18px", background: msg.ok ? "#E3F3EC" : "#FBE3DE", borderColor: msg.ok ? "#B9DFCC" : "#EDB7AA", color: msg.ok ? "#0B5E42" : "#8A2A1A" }}>{msg.t}</div>}
        {items === null && <div style={{ ...card, color: HT.muted }}>Loading…</div>}

        {items !== null && !waiting.length && (
          <section style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={{ margin: 0, fontWeight: 400, fontSize: 23 }}>No bills waiting</h2>
            <p style={{ margin: 0, fontSize: 14.5, color: HT.muted, lineHeight: 1.6 }}>
              Bills appear here automatically when a supplier on FreBook bills your GSTIN. The more of your suppliers use FreBook, the less you type.
              Tell them: <i>&ldquo;I book your bills in one tap with FreBook — frework.online&rdquo;</i>.
            </p>
            <div><button style={btn()} onClick={() => { const t = "I use FreBook for my accounts — when you bill me from FreBook, it lands straight in my books. Try it free: https://frework.online/frebook"; navigator.clipboard?.writeText(t).then(() => setMsg({ ok: true, t: "Invite copied — paste it in WhatsApp to your suppliers." })).catch(() => null); }}>Copy invite for suppliers</button></div>
          </section>
        )}

        {waiting.map(i => (
          <article key={i.id} style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: 20 }}>{seller(i)}</div>
                <div style={{ fontSize: 13, color: HT.muted }}>GSTIN {gstin(i)} · Bill {bill(i)} · {date(i.date)}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 24, fontVariantNumeric: "tabular-nums" }}>{inr(i.amount)}</div>
                <div style={{ fontSize: 12.5, color: HT.muted }}>incl. GST {inr(tax(i))}</div>
              </div>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
              <thead><tr style={{ color: HT.muted, fontSize: 12, textAlign: "left" }}><th style={{ padding: "4px 0" }}>Will be booked as</th><th style={{ textAlign: "right" }}>Debit</th><th style={{ textAlign: "right" }}>Credit</th></tr></thead>
              <tbody>{i.lines.map((l, k) => (
                <tr key={k} style={{ borderTop: `1px solid ${HT.line}` }}>
                  <td style={{ padding: "6px 0" }}>{l.ledger}</td>
                  <td style={{ textAlign: "right" }}>{l.dr ? inr(l.dr) : ""}</td>
                  <td style={{ textAlign: "right" }}>{l.cr ? inr(l.cr) : ""}</td>
                </tr>
              ))}</tbody>
            </table>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button style={btn(true)} disabled={!!busy} onClick={() => act("post", [i.id])}>{busy === `post-${i.id}` ? "Booking…" : "Accept & book"}</button>
              <button style={btn()} disabled={!!busy} onClick={() => act("ignore", [i.id])}>Not mine</button>
            </div>
          </article>
        ))}

        {done.length > 0 && (
          <section style={card}>
            <button style={{ ...btn(), height: 34 }} onClick={() => setShowDone(v => !v)}>{showDone ? "Hide" : "Show"} earlier bills ({done.length})</button>
            {showDone && <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              {done.map(i => (
                <div key={i.id} style={{ display: "flex", gap: 10, fontSize: 13.5, borderTop: `1px solid ${HT.line}`, paddingTop: 6 }}>
                  <span style={{ flex: 1 }}>{date(i.date)} · {seller(i)} · Bill {bill(i)}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{inr(i.amount)}</span>
                  <span style={{ color: i.status === "posted" ? "#0B7A55" : HT.muted, width: 80, textAlign: "right" }}>{i.status === "posted" ? "Booked" : "Not mine"}</span>
                </div>
              ))}
            </div>}
          </section>
        )}
      </main>
    </div>
  );
}
