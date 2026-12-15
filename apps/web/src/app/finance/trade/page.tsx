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
import UploadProgress from "@/components/finance/UploadProgress";

type Kind = "sales" | "purchases";
type Recent = { id: string; entry_no: string; date: string; type: string; narration: string | null; party_name: string | null; total_debit: number | null; reference_no?: string | null };
const C = { ink: "#10241F", muted: "#5E6B66", line: "#E6DFD0", paper: "#FFFDF8", cream: "#F4EFE4", forest: "#12352D", gold: "#C9A24A", goldInk: "#865C1B", pos: "#0B7A55", neg: "#B4321F" };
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
    supabase.from("fw_fin_businesses").select("gstin,country,state").eq("id", businessId).maybeSingle()
      .then(({ data }) => setCtx({ homeGstin: (data as { gstin?: string | null } | null)?.gstin ?? null, homeState: (data as { state?: string | null } | null)?.state ?? null, country: (data as { country?: string | null } | null)?.country ?? "IN" }));
  }, [businessId]);

  const loadRecent = useCallback(async () => {
    if (!businessId) return;
    const types = sale ? ["sales", "credit_note"] : ["purchase", "debit_note", "journal", "payment"];
    const { data } = await supabase.from("fw_fin_journals").select("id,entry_no,date,type,narration,party_name,total_debit,reference_no")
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

  const ICON = {
    sales: "M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4M10 16h2",
    purchases: "M6 8h12l-1 12H7zM9 8V6a3 3 0 016 0v2",
    banking: "M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18",
    inbox: "M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5",
    upload: "M7 3h7l5 5v13H7zM14 3v5h5M12 18v-6M9 14l3-3 3 3",
    down: "M12 4v11M7 10l5 5 5-5M5 20h14",
    arrow: "M5 12h14M13 6l6 6-6 6",
    check: "M5 12l4 4 10-10",
    bag: "M6 8h12l-1 12H7zM9 8V6a3 3 0 016 0v2",
  };
  const Svg = ({ d, size = 18, sw = 1.8 }: { d: string; size?: number; sw?: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  );
  const tab = (k: Kind | "banking", label: string, href: string) => (
    <Link key={k} href={href} aria-current={k === kind ? "page" : undefined} className={"td-tab" + (k === kind ? " on" : "")}><Svg d={ICON[k]} />{label}</Link>
  );
  const steps: [string, string][] = sale
    ? [["Download a template", "invoice-wise or item-wise"], ["Fill in your rows", "delete the sample rows first"], ["Drop it here", "check each entry, then post"]]
    : [["Download a template", "invoice-wise or item-wise"], ["Fill in your rows", "write Purchase or the expense name in Purchase Ledger"], ["Drop it here", "check each entry, then post"]];
  const chips = sale ? ["Excel", "CSV", "CGST + SGST or IGST"] : ["Excel", "CSV", "GSTR-2B", "Input GST kept for ITC"];
  const vtLabel: Record<string, string> = { sales: "Sales", purchase: "Purchase", journal: "Journal", payment: "Payment", receipt: "Receipt", debit_note: "Debit note", credit_note: "Credit note" };

  return (
    <div className="td" style={{ minHeight: "100vh", background: "#F3EEE5", color: C.ink }}>
      <style>{`
        .td{font-family:${SERIF}}
        .td-wrap{max-width:1180px;margin:0 auto;padding:28px 22px 64px;display:flex;flex-direction:column;gap:22px}
        .td-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
        .td-tabs{display:inline-flex;gap:4px;padding:5px;border-radius:16px;background:#E9DFCB}
        .td-tab{height:46px;padding:0 20px;border-radius:12px;display:inline-flex;align-items:center;gap:9px;font-weight:700;font-size:16px;color:${C.ink};text-decoration:none}
        .td-tab.on{background:#12352D;color:#FFFFFF;box-shadow:0 8px 18px -10px rgba(18,53,45,.8)}
        .td-tab:not(.on):hover{background:rgba(255,255,255,.5)}
        .td-ghost{height:46px;padding:0 20px;border-radius:12px;display:inline-flex;align-items:center;gap:9px;border:1px solid #E1D6C0;background:#FFFDF8;color:${C.goldInk};font-weight:700;font-size:16px;text-decoration:none}
        .td-hero{display:grid;grid-template-columns:1.05fr 1fr;gap:28px;padding:40px 40px 40px 42px;border-radius:30px;background:linear-gradient(160deg,#16362E,#0F2C25);color:#FFFFFF}
        .td-eye{font-family:system-ui,sans-serif;font-size:12.5px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:#D9B56F}
        .td-hero h1{margin:14px 0 14px;font-size:clamp(2.1rem,4.4vw,3.6rem);line-height:1.05;font-weight:700;letter-spacing:-.01em;text-wrap:balance}
        .td-lead{margin:0 0 22px;color:#D3DDD8;font-size:18px;line-height:1.6;max-width:560px}
        .td-steps{display:flex;flex-direction:column;gap:16px}
        .td-step{display:flex;gap:14px;align-items:flex-start;font-size:17px;line-height:1.5;color:#D3DDD8}
        .td-step b{color:#FFFFFF}
        .td-num{flex:none;width:34px;height:34px;border-radius:50%;border:1.5px solid #C9A24A;color:#E8C77E;display:grid;place-items:center;font-size:15px}
        .td-drop{position:relative;border:1.5px dashed rgba(233,199,126,.45);border-radius:22px;padding:36px 22px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;background:repeating-linear-gradient(180deg,rgba(255,255,255,.035) 0 1px,transparent 1px 46px),rgba(255,255,255,.04);transition:background .15s,border-color .15s;min-height:340px}
        .td-drop.drag{border-color:#E8C77E;background:rgba(201,162,74,.12)}
        .td-dico{width:74px;height:74px;border-radius:20px;background:#F6EFE2;color:#12352D;display:grid;place-items:center}
        .td-drop h2{margin:6px 0 0;font-size:clamp(1.35rem,2.4vw,2rem);font-weight:700}
        .td-or{color:#C9D3CE;font-size:15px}
        .td-choose{height:50px;padding:0 30px;border-radius:12px;border:none;background:linear-gradient(160deg,#EDCB7E,#D9AE58);color:#12352D;font-family:inherit;font-weight:700;font-size:19px;cursor:pointer;box-shadow:0 10px 22px -12px rgba(201,162,74,.9)}
        .td-choose:focus-visible,.td-tab:focus-visible,.td-ghost:focus-visible,.td-dl:focus-visible{outline:3px solid #E8C77E;outline-offset:2px}
        .td-chips{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
        .td-chip{font-family:system-ui,sans-serif;font-size:12.5px;font-weight:700;padding:6px 13px;border-radius:999px;border:1px solid rgba(255,255,255,.28);color:#E9EEEC}
        .td-inbox{font-size:15.5px;color:#D3DDD8}.td-inbox a{color:#E8C77E;font-weight:700}
        .td-grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}
        .td-card{background:#FFFDF8;border:1px solid #EAE1CF;border-radius:26px;padding:30px 32px;display:flex;flex-direction:column;gap:14px}
        .td-card h3{margin:0;font-size:clamp(1.4rem,2.2vw,1.9rem);font-weight:700;flex:1}
        .td-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
        .td-badge{font-family:system-ui,sans-serif;font-size:12.5px;font-weight:600;padding:6px 12px;border-radius:999px;background:#E9F1EC;color:#12352D}
        .td-badge.gold{background:#F7EBCB;color:#7A5A12}
        .td-sub{margin:0;color:#5E6B66;font-size:17px;line-height:1.6}
        .td-tpls{display:grid;grid-template-columns:1fr 1fr;gap:14px}
        .td-tpl{border:1px solid #EAE1CF;border-radius:18px;padding:22px;background:#F8F3EA;display:flex;flex-direction:column;gap:10px}
        .td-tpl b{font-size:20px}
        .td-tpl p{margin:0;color:#5E6B66;font-size:15.5px;line-height:1.55}
        .td-dl{width:40px;height:40px;border-radius:10px;border:none;background:#12352D;color:#F6EFE2;display:grid;place-items:center;cursor:pointer;flex:none}
        .td-link{background:none;border:none;padding:0;color:${C.goldInk};font-family:inherit;font-weight:700;font-size:15.5px;cursor:pointer;text-align:left}
        .td-table{border:1px solid #EAE1CF;border-radius:18px;overflow:hidden}
        .td-row{display:grid;grid-template-columns:minmax(0,1fr) 30px minmax(0,1.3fr);align-items:center;gap:10px;padding:16px 20px;border-top:1px solid #EFE7D6}
        .td-row:first-child{border-top:none}
        .td-tag{justify-self:start;font-family:system-ui,sans-serif;font-size:13.5px;font-weight:600;padding:6px 12px;border-radius:8px;background:#F3ECDD;color:#10241F}
        .td-row .to b{display:block;font-size:18px}.td-row .to span{color:#5E6B66;font-size:15px}
        .td-arrow{color:#C9A24A}
        .td-dc{display:grid;grid-template-columns:54px minmax(0,1fr) auto;align-items:center;padding:15px 22px;border-top:1px solid #EFE7D6;font-size:18px}
        .td-dc:first-child{border-top:none;background:#F8F3EA}
        .td-dc .s{font-family:system-ui,sans-serif;font-size:13px;font-weight:800;color:#12352D}.td-dc .s.cr{color:#865C1B}
        .td-dc .n.cr{padding-left:20px}.td-dc .a{font-variant-numeric:tabular-nums}
        .td-note{display:flex;gap:10px;align-items:center;color:#5E6B66;font-size:16px}
        .td-rt{width:100%;border-collapse:collapse;font-size:16.5px}
        .td-rt th{font-family:system-ui,sans-serif;text-align:left;font-size:12.5px;letter-spacing:.14em;text-transform:uppercase;color:#5E6B66;font-weight:700;padding:14px 22px;background:#F8F3EA}
        .td-rt td{padding:16px 22px;border-top:1px solid #EFE7D6}
        .td-rt tr:hover td{background:#FBF7EE}
        .td-rt .amt{text-align:right;font-variant-numeric:tabular-nums;font-weight:700}
        .td-pill{font-family:system-ui,sans-serif;font-size:12.5px;font-weight:600;padding:4px 11px;border-radius:999px;background:#E9F1EC;color:#12352D}
        .td-empty{border:1.5px dashed #E3D7BF;border-radius:20px;padding:44px 20px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px}
        .td-eico{width:62px;height:62px;border-radius:16px;background:#F3ECDD;color:#865C1B;display:grid;place-items:center;margin-bottom:6px}
        @media (max-width:960px){.td-hero,.td-grid{grid-template-columns:minmax(0,1fr)}.td-hero{padding:28px 22px}.td-card{padding:22px}}
        @media (max-width:560px){.td-tpls{grid-template-columns:minmax(0,1fr)}.td-tab{padding:0 12px;font-size:14.5px}.td-row{grid-template-columns:minmax(0,1fr);gap:4px}.td-arrow{display:none}.td-rt th:nth-child(3),.td-rt td:nth-child(3){display:none}}
        @media (prefers-reduced-motion:reduce){.td-drop{transition:none}}
      `}</style>
      <div className="td-wrap">
        <div className="td-top">
          <div role="tablist" aria-label="Entries" className="td-tabs">
            {tab("sales", "Sales", "/finance/trade?tab=sales")}
            {tab("purchases", "Purchases & Expenses", "/finance/trade?tab=purchases")}
            {tab("banking", "Banking", "/finance/banking/import")}
          </div>
          <Link href="/finance/inbox" className="td-ghost"><Svg d={ICON.inbox} />Smart Inbox</Link>
        </div>

        <section className="td-hero">
          <div>
            <div className="td-eye">{sale ? "Sales" : "Purchases & Expenses"} · bulk entry</div>
            <h1>{sale ? "Upload your sales" : "Upload your purchases and expenses"}</h1>
            <p className="td-lead">{sale
              ? "An Excel or CSV sheet of invoices. GST is split for you, every entry is shown before it is posted, and invoice details go to GSTR-1."
              : "An Excel or CSV sheet of bills — or your GSTR-2B. FreBook picks the right voucher for each row, and input GST is kept for ITC."}</p>
            <div className="td-steps">
              {steps.map(([b, t], i) => <div key={b} className="td-step"><span className="td-num">{i + 1}</span><span><b>{b}</b> — {t}</span></div>)}
            </div>
          </div>
          <div className={"td-drop" + (drag ? " drag" : "")} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void handle(f); }}>
            <span className="td-dico"><Svg d={ICON.upload} size={32} sw={1.6} /></span>
            <h2>{busy ? "Reading…" : sale ? "Drop your sales sheet here" : "Drop your bills sheet here"}</h2>
            <span className="td-or">or</span>
            <button className="td-choose" onClick={() => inputRef.current?.click()} disabled={busy}>Choose a file</button>
            <div className="td-chips">{chips.map(c => <span key={c} className="td-chip">{c}</span>)}</div>
            {busy && <div style={{ width: "100%", maxWidth: 440 }} onClick={e => e.stopPropagation()}><UploadProgress dark title="Reading your sheet" steps={["Read file", "Check rows", "Review"]} step={1} /></div>}
            <div className="td-inbox">Bills as PDF or photos? <Link href="/finance/inbox">Open Smart Inbox</Link></div>
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv,.json,.pdf,image/*" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) void handle(f); e.target.value = ""; }} />
          </div>
        </section>
        {msg && <div role="alert" style={{ background: "#FFF4DB", border: "1px solid #F2D29B", color: "#5C3E00", borderRadius: 14, padding: "12px 16px", fontSize: 15.5 }}>{msg}</div>}

        <div className="td-grid">
          <section className="td-card">
            <div className="td-head"><h3>Start from a template</h3><span className="td-badge">Read exactly · no AI, no credits</span></div>
            <p className="td-sub">Fill in your rows, delete the samples, and upload the sheet above.</p>
            <div className="td-tpls">
              {([[false, "Invoice-wise", sale ? "One row per invoice." : "One row per bill."], [true, "Item-wise", sale ? "One row per item, for invoices with several lines." : "One row per item, for bills with several lines."]] as const).map(([item, title, text]) => (
                <div key={title} className="td-tpl">
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}><b style={{ flex: 1 }}>{title}</b><button className="td-dl" aria-label={`Download ${title} template`} onClick={() => downloadTradeTemplate(sale ? "sales" : "purchase", item)}><Svg d={ICON.down} /></button></div>
                  <p>{text}</p>
                  <button className="td-link" onClick={() => downloadTradeTemplate(sale ? "sales" : "purchase", item)}>Download template</button>
                </div>
              ))}
            </div>
          </section>

          {sale ? (
            <section className="td-card">
              <div className="td-head"><h3>How an invoice posts</h3><span className="td-badge gold">Example · 18% within the state</span></div>
              <p className="td-sub">Each row becomes a sales voucher. You see it like this before anything is posted.</p>
              <div className="td-table">
                {([["DR", "ABC pvt Ltd", "₹1,18,000.00"], ["CR", "Sales", "₹1,00,000.00"], ["CR", "Output CGST @ 9%", "₹9,000.00"], ["CR", "Output SGST @ 9%", "₹9,000.00"]] as const).map(([s, n, a]) => (
                  <div key={n} className="td-dc"><span className={"s" + (s === "CR" ? " cr" : "")}>{s}</span><span className={"n" + (s === "CR" ? " cr" : "")}>{n}</span><span className="a">{a}</span></div>
                ))}
              </div>
              <div className="td-note">Selling to another state? One IGST line at 18% replaces CGST + SGST.</div>
            </section>
          ) : (
            <section className="td-card">
              <div className="td-head"><h3>How FreBook picks the voucher</h3></div>
              <p className="td-sub">It reads the Purchase Ledger column of each row.</p>
              <div className="td-table">
                {([["Purchase", "Purchase voucher", "Goods you buy to sell or use in production"], ["Office Expenses", "Journal", "Expenses such as rent, fees and advertising"], ["Expense, paid at once", "Payment", "The bill and the payment post together"]] as const).map(([tag, to, why]) => (
                  <div key={tag} className="td-row"><span className="td-tag">{tag}</span><span className="td-arrow"><Svg d={ICON.arrow} /></span><span className="to"><b>{to}</b><span>{why}</span></span></div>
                ))}
              </div>
              <div className="td-note"><Svg d={ICON.check} /> Input GST (CGST + SGST or IGST) is kept for ITC.</div>
            </section>
          )}
        </div>

        <section className="td-card">
          <div className="td-head"><h3>Recent {sale ? "sales" : "purchases & expenses"}</h3><Link href="/finance/books" className="td-link" style={{ display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}>Open books <Svg d={ICON.arrow} size={16} /></Link></div>
          {!recent ? <p className="td-sub">Loading…</p> : !recent.length ? (
            <div className="td-empty">
              <span className="td-eico"><Svg d={ICON.bag} size={26} /></span>
              <b style={{ fontSize: 20 }}>Nothing posted yet</b>
              <span className="td-sub" style={{ fontSize: 16 }}>Upload a sheet above. Your {sale ? "invoices" : "bills"} will be listed here once they are posted.</span>
            </div>
          ) : (
            <div className="td-table" style={{ overflowX: "auto" }}>
              <table className="td-rt">
                <thead><tr><th>Date</th><th>Party</th><th>{sale ? "Invoice no." : "Bill no."}</th><th>Voucher</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
                <tbody>
                  {recent.map(r => (
                    <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => router.push(`/finance/journals?id=${r.id}`)}>
                      <td style={{ whiteSpace: "nowrap" }}>{new Date(r.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td>
                      <td><b>{r.party_name}</b></td>
                      <td style={{ color: "#5E6B66" }}>{r.reference_no || r.entry_no}</td>
                      <td><span className="td-pill">{vtLabel[r.type] ?? r.type}</span>{pushedIds.has(r.id) && <span title="In Tally" style={{ color: C.pos, marginLeft: 8, fontFamily: "system-ui" }}>✓ Tally</span>}</td>
                      <td className="amt">{inr(Number(r.total_debit))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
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
