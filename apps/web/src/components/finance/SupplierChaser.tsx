"use client";
// Supplier chaser: purchase bills in the books that aren't in GSTR-2B mean the supplier hasn't filed (or filed wrong) —
// the input credit is at risk. One WhatsApp per supplier, already written, listing each missing invoice.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { ItcRow } from "@/lib/itcMatch";
import { chaseText } from "@/lib/supplierChase";

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const tax = (t: { igst?: number; cgst?: number; sgst?: number; cess?: number }) => (t.igst ?? 0) + (t.cgst ?? 0) + (t.sgst ?? 0) + (t.cess ?? 0);
const d = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function SupplierChaser({ bizId, month, rows }: { bizId: string; month: string; rows: ItcRow[] }) {
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [business, setBusiness] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!bizId) return;
    supabase.from("fw_fin_businesses").select("name").eq("id", bizId).maybeSingle().then(({ data }) => setBusiness(data?.name ?? ""));
    supabase.from("fw_fin_contacts").select("name,phone").eq("business_id", bizId).not("phone", "is", null).limit(2000).then(({ data }) => {
      setPhones(Object.fromEntries(((data ?? []) as { name: string; phone: string | null }[]).map(c => [c.name.trim().toLowerCase(), String(c.phone ?? "").replace(/\D/g, "")])));
    });
  }, [bizId]);

  const groups = useMemo(() => {
    const g = new Map<string, { supplier: string; docs: { docNo: string; date: string; taxable: number; tax: number }[] }>();
    for (const r of rows.filter(r => r.status === "onlyBooks" && r.book)) {
      const k = r.book!.supplier.trim().toLowerCase() || "unknown";
      const x = g.get(k) ?? { supplier: r.book!.supplier || "Supplier", docs: [] };
      x.docs.push({ docNo: r.book!.docNo, date: r.book!.date, taxable: r.book!.taxable, tax: tax(r.book!) });
      g.set(k, x);
    }
    return [...g.values()].map(x => ({ ...x, total: x.docs.reduce((s, y) => s + y.tax, 0) })).sort((a, b) => b.total - a.total);
  }, [rows]);
  if (!groups.length) return null;
  const atRisk = groups.reduce((s, x) => s + x.total, 0);

  return (
    <section style={{ background: "#FFF7EC", border: "1px solid #EBC98F", borderRadius: 18, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <b style={{ fontSize: 16 }}>📣 Chase suppliers — {inr(atRisk)} input credit at risk</b>
          <div style={{ fontSize: 13, color: "#6B5A3A" }}>{groups.length} supplier{groups.length === 1 ? " hasn't" : "s haven't"} reported your bills in GSTR-1. Send each one a ready message on WhatsApp.</div>
        </div>
        <button onClick={() => setOpen(o => !o)} style={{ height: 38, padding: "0 16px", borderRadius: 999, border: "1px solid #D9B676", background: "#FFFFFF", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{open ? "Hide" : `Show ${groups.length}`}</button>
      </div>
      {open && groups.map(g => {
        const text = chaseText(business || "Your customer", g.supplier, month, g.docs);
        const p = phones[g.supplier.trim().toLowerCase()] ?? "";
        const num = p.length === 10 ? `91${p}` : p;
        return (
          <div key={g.supplier} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: "#FFFFFF", borderRadius: 12, padding: "10px 12px" }}>
            <span style={{ flex: 1, minWidth: 200 }}><b>{g.supplier}</b> · {g.docs.length} invoice{g.docs.length === 1 ? "" : "s"} · GST {inr(g.total)}</span>
            <a href={`https://wa.me/${num}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" style={{ height: 36, padding: "0 14px", borderRadius: 999, background: "#0B7A55", color: "#FFFFFF", fontWeight: 700, display: "inline-flex", alignItems: "center", textDecoration: "none", fontSize: 13.5 }}>{num ? "WhatsApp" : "WhatsApp (choose contact)"}</a>
            <button onClick={() => navigator.clipboard?.writeText(text)} style={{ height: 36, padding: "0 14px", borderRadius: 999, border: "1px solid #DDD", background: "#FFFFFF", cursor: "pointer", fontFamily: "inherit", fontSize: 13.5 }}>Copy</button>
          </div>
        );
      })}
    </section>
  );
}
