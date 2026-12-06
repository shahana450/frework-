"use client";
// Sales and Purchases & Expenses tabs, like Banking: upload a sheet (Excel / CSV template — read exactly, no AI) and
// review every entry before it is posted; bills as PDF or photos go to Smart Inbox, which reads them with AI.
// Goods bought for resale / stock post as Purchase vouchers; expenses as Journal (or Payment when paid at once).
// After posting, closing the review opens Books on just those entries — to push to Tally, or to see auto-push sent them.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useActiveBusiness } from "@/lib/activeBusiness";
import { takePendingFiles, setPendingFiles } from "@/lib/pendingFile";
import { readEntriesFile, tradeKindOf, downloadTradeTemplate } from "@/lib/tradeTemplateXlsx";
import { rememberJustPosted } from "@/lib/justPosted";
import { loadPushStatus } from "@/lib/tallyPushRun";
import { read2BFile, twoBToTradeEntries, twoBPeriodOf } from "@/lib/twoBEntries";
import type { SimpleEntry } from "@/lib/simpleTemplate";
import type { TradeContext } from "@/lib/tradeTemplate";
import SimpleTemplateModal from "../chat-book/SimpleTemplateModal";

type Kind = "sales" | "purchases";
type Recent = { id: string; entry_no: string; date: string; type: string; narration: string | null; party_name: string | null; total_debit: number | null };
const C = { ink: "#10241F", muted: "#5E6B66", line: "#E6DFD0", paper: "#FFFDF8", cream: "#F4EFE4", forest: "#12352D", gold: "#C9A24A", goldInk: "#9A6B22", pos: "#0B7A55", neg: "#B4321F" };
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";
const inr = (n: number) => "₹" + (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function TradeInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const kind: Kind = (sp.get("tab") ?? sp.get("kind")) === "purchases" ? "purchases" : "sales";
  const sale = kind === "sales";
  const { businessId } = useActiveBusiness();
  const [ctx, setCtx] = useState<TradeContext>({});
  const [review, setReview] = useState<{ fileName: string; fileKey: string; entries: SimpleEntry[] } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [pushedIds, setPushedIds] = useState<Set<string>>(new Set());
  const posted = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // The business's GSTIN and country decide CGST + SGST or IGST (or VAT)
  useEffect(() => {
    if (!businessId) return;
    supabase.from("fw_fin_businesses").select("gstin,country").eq("id", businessId).maybeSingle()
      .then(({ data }) => setCtx({ homeGstin: (data as { gstin?: string | null } | null)?.gstin ?? null, country: (data as { country?: string | null } | null)?.country ?? "IN" }));
  }, [businessId]);

  const loadRecent = useCallback(async () => {
    if (!businessId) return;
    const types = sale ? ["sales", "credit_note"] : ["purchase", "debit_note", "journal", "payment"];
    const { data } = await supabase.from("fw_fin_journals").select("id,entry_no,date,type,narration,party_name,total_debit")
      .eq("business_id", businessId).eq("status", "posted").is("reversed_by", null).is("reversal_of", null).in("type", types)
      .not("party_name", "is", null).order("created_at", { ascending: false }).limit(10);
    const rows = (data ?? []) as Recent[];
    setRecent(rows);
    if (rows.length) {
      const st = await loadPushStatus(businessId).catch(() => ({} as Record<string, unknown>));
      setPushedIds(new Set(rows.filter(r => { const v = st[r.id] as { at?: string } | undefined; return !!v && "at" in v; }).map(r => r.id)));
    }
  }, [businessId, sale]);
  useEffect(() => { void loadRecent(); }, [loadRecent]);

  async function handle(file: File) {
    setMsg("");
    // Bills as PDF or photos: Smart Inbox reads them with AI
    if (/\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name) || /^image\//.test(file.type) || file.type === "application/pdf") {
      setPendingFiles([file]); router.push("/finance/inbox"); return;
    }
    // GSTR-2B from the portal (Excel or JSON): every supplier bill in it becomes a purchase to review
    if (/gstr[-_ ]?2b/i.test(file.name) || /\.json$/i.test(file.name)) {
      setBusy(true);
      try {
        const docs = await read2BFile(file);
        if (!docs.length) { setMsg(`No bills found in ${file.name}. Download GSTR-2B as Excel or JSON from the GST portal and upload it again.`); return; }
        if (sale) router.replace("/finance/trade?tab=purchases");
        setReview({ fileName: file.name, fileKey: `2b:${file.name}-${file.size}`, entries: twoBToTradeEntries(docs, twoBPeriodOf(file.name)) });
      } catch { setMsg(`Couldn't read ${file.name} as a GSTR-2B. Download it again from the portal (Excel or JSON).`); }
      finally { setBusy(false); }
      return;
    }
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) { setMsg("Upload an Excel or CSV sheet here. Bills as PDF or photos go to Smart Inbox."); return; }
    setBusy(true);
    try {
      const entries = await readEntriesFile(file, ctx);
      if (!entries) { setMsg(`${file.name} isn't laid out like a FreBook template. Download a template below, copy your rows into it, and upload again — or send the file in FreBook AI to read it with AI.`); return; }
      const tk = tradeKindOf(entries);
      // A sales sheet uploaded on the Purchases tab (or the other way round) just moves to the right tab
      if (tk && (tk === "sales") !== sale) router.replace(`/finance/trade?tab=${tk === "sales" ? "sales" : "purchases"}`);
      setReview({ fileName: file.name, fileKey: `${file.name}-${file.size}-${file.lastModified}`, entries });
    } catch { setMsg(`Couldn't read ${file.name}. Save it again as .xlsx and retry.`); }
    finally { setBusy(false); }
  }

  // A sheet attached in FreBook AI is handed over here
  useEffect(() => {
    if (!businessId) return;
    const [f] = takePendingFiles();
    if (f) void handle(f);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, ctx.homeGstin]);

  const tab = (k: Kind | "banking", label: string, href: string) => (
    <Link key={k} href={href} aria-current={k === kind ? "page" : undefined} style={{ height: 40, padding: "0 18px", borderRadius: 12, display: "inline-flex", alignItems: "center", fontWeight: 800, fontSize: 14, textDecoration: "none", background: k === kind ? C.forest : "transparent", color: k === kind ? "#FFFFFF" : C.ink }}>{label}</Link>
  );
  const btn = (primary = false): React.CSSProperties => ({ height: 40, padding: "0 16px", borderRadius: 11, border: primary ? "none" : `1px solid ${C.line}`, background: primary ? C.forest : "#FFFFFF", color: primary ? "#FFFFFF" : C.ink, fontWeight: 800, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ minHeight: "100vh", background: C.cream, color: C.ink, fontFamily: "'Manrope',system-ui,sans-serif" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "28px 20px 60px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div role="tablist" aria-label="Entries" style={{ display: "inline-flex", gap: 4, padding: 4, borderRadius: 14, background: "#EFE6D2", border: `1px solid ${C.line}`, alignSelf: "flex-start", flexWrap: "wrap" }}>
          {tab("sales", "Sales", "/finance/trade?tab=sales")}
          {tab("purchases", "Purchases & Expenses", "/finance/trade?tab=purchases")}
          {tab("banking", "Banking", "/finance/banking/import")}
        </div>

        <section style={{ background: C.forest, color: "#FFFFFF", borderRadius: 22, padding: "24px 24px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: "0.18em", textTransform: "uppercase", color: "#D9B56F" }}>{sale ? "Sales" : "Purchases & Expenses"} · bulk entry</div>
          <h1 style={{ margin: 0, fontFamily: SERIF, fontSize: "clamp(1.5rem,3vw,2.1rem)", fontWeight: 700 }}>{sale ? "Upload your sales" : "Upload your purchases and expenses"}</h1>
          <p style={{ margin: 0, color: "#C9D3CE", fontSize: 14.5, lineHeight: 1.55, maxWidth: 720 }}>
            {sale ? "An Excel or CSV sheet of invoices — GST is split for you (CGST + SGST or IGST), every entry is shown before it is posted, and invoice details go to GSTR-1."
              : "An Excel or CSV sheet of bills. Goods you buy to sell or use in production post as Purchase vouchers; expenses (rent, fees, advertising…) post as Journal — or Payment when paid at once. Input GST is kept for ITC."}
          </p>
          <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void handle(f); }}
            onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") inputRef.current?.click(); }}
            style={{ border: `2px dashed ${drag ? C.gold : "rgba(255,255,255,0.35)"}`, background: drag ? "rgba(201,162,74,0.12)" : "rgba(255,255,255,0.05)", borderRadius: 16, padding: "26px 18px", textAlign: "center", cursor: "pointer" }}>
            <div style={{ fontSize: 30 }} aria-hidden="true">{busy ? "⏳" : "📊"}</div>
            <div style={{ fontWeight: 800, fontSize: 16, marginTop: 6 }}>{busy ? "Reading…" : "Drop the sheet here, or click to choose"}</div>
            <div style={{ color: "#C9D3CE", fontSize: 13, marginTop: 4 }}>{sale ? "Excel or CSV" : "Excel or CSV · GSTR-2B (Excel or JSON) from the portal"} · bills as PDF or photos open in Smart Inbox</div>
          </div>
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv,.json,.pdf,image/*" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) void handle(f); e.target.value = ""; }} />
          {msg && <div role="alert" style={{ background: "#FFF4DB", color: "#5C3E00", borderRadius: 10, padding: "9px 12px", fontSize: 13.5 }}>{msg}</div>}
        </section>

        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
          <section style={{ background: C.paper, border: `1px solid ${C.line}`, borderRadius: 18, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 18 }}>Templates</h2>
            <p style={{ margin: 0, color: C.muted, fontSize: 13.5 }}>Download, fill your rows (delete the samples), upload above. Read exactly — no AI, no credits.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button style={btn()} onClick={() => downloadTradeTemplate(sale ? "sales" : "purchase", false)}>⬇ Invoice-wise</button>
              <button style={btn()} onClick={() => downloadTradeTemplate(sale ? "sales" : "purchase", true)}>⬇ Item-wise</button>
            </div>
            {!sale && <div style={{ fontSize: 12.5, color: C.muted, background: "#F5F0E4", borderRadius: 10, padding: "8px 10px" }}>Tip: in “Purchase Ledger”, write <b>Purchase</b> for goods and the expense name (e.g. <b>Office Expenses</b>) for expenses — FreBook picks the voucher type from it.</div>}
            <Link href="/finance/inbox" style={{ fontSize: 13.5, fontWeight: 800, color: C.goldInk, textDecoration: "none" }}>Bills as PDF or photos → Smart Inbox</Link>
          </section>

          <section style={{ background: C.paper, border: `1px solid ${C.line}`, borderRadius: 18, padding: 18, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 18, flex: 1 }}>Recent {sale ? "sales" : "purchases & expenses"}</h2>
              <Link href="/finance/books" style={{ fontSize: 13, fontWeight: 800, color: C.goldInk, textDecoration: "none" }}>Books →</Link>
            </div>
            {!recent ? <p style={{ color: C.muted, fontSize: 13.5, margin: 0 }}>Loading…</p>
              : !recent.length ? <p style={{ color: C.muted, fontSize: 13.5, margin: 0 }}>Nothing yet — upload a sheet above.</p>
                : recent.map(r => (
                  <Link key={r.id} href={`/finance/journals?id=${r.id}`} style={{ display: "grid", gridTemplateColumns: "84px minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "8px 10px", borderRadius: 10, background: "#FFFFFF", border: `1px solid ${C.line}`, textDecoration: "none", color: C.ink, fontSize: 13 }}>
                    <span style={{ color: C.muted, fontVariantNumeric: "tabular-nums" }}>{new Date(r.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{r.party_name}</b> <span style={{ color: C.muted }}>· {r.entry_no} · {r.type}</span></span>
                    <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{inr(Number(r.total_debit))}{pushedIds.has(r.id) && <span title="In Tally" style={{ color: C.pos, marginLeft: 6 }}>✓</span>}</span>
                  </Link>
                ))}
          </section>
        </div>
      </div>

      {review && businessId && (
        <SimpleTemplateModal fileName={review.fileName} fileKey={review.fileKey} entries={review.entries} bizId={businessId}
          onClose={() => { setReview(null); void loadRecent(); if (posted.current) { posted.current = false; router.push("/finance/books?just=1"); } }}
          onPosted={(_count, _total, journals) => { posted.current = true; rememberJustPosted((journals ?? []).map(j => j.id)); }} />
      )}
    </div>
  );
}

export default function TradePage() {
  return <Suspense fallback={null}><TradeInner /></Suspense>;
}
