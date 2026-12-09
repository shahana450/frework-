"use client";
// One friendly card for "something went wrong" and "page not found" — FreBook style, with a way back.
import Link from "next/link";

export default function SystemCard({ title, message, retry, home = "/finance", homeLabel = "Go to Dashboard", code }: { title: string; message: string; retry?: () => void; home?: string; homeLabel?: string; code?: string }) {
  return (
    <div style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: "40px 16px", background: "#F6F1E7", fontFamily: "'Manrope',system-ui,sans-serif", color: "#10241F" }}>
      <div role="alert" style={{ width: "min(480px, 100%)", background: "#FFFDF8", border: "1px solid #EAE1CF", borderRadius: 24, padding: "32px 28px", textAlign: "center", boxShadow: "0 30px 60px -36px rgba(16,36,31,.6)" }}>
        <img src="/frebook-logo.png" alt="FreBook" width={56} height={56} style={{ width: 56, height: 56, objectFit: "contain", margin: "0 auto 14px", display: "block" }} />
        {code && <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".22em", color: "#9A6B22" }}>{code}</div>}
        <h1 style={{ margin: "6px 0 8px", fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 28, fontWeight: 400, fontStyle: "italic" }}>{title}</h1>
        <p style={{ margin: "0 auto 22px", maxWidth: 360, color: "#5E6B66", lineHeight: 1.6, fontSize: 15 }}>{message}</p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          {retry && <button type="button" onClick={retry} style={{ height: 44, padding: "0 22px", borderRadius: 999, border: "none", background: "#12352D", color: "#F3D9A2", fontWeight: 800, fontSize: 15, cursor: "pointer" }}>Retry</button>}
          <Link href={home} style={{ height: 44, padding: "0 22px", borderRadius: 999, border: "1px solid #D9C79A", background: "#fff", color: "#10241F", fontWeight: 700, fontSize: 15, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>{homeLabel}</Link>
        </div>
      </div>
    </div>
  );
}
