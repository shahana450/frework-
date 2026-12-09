"use client";
// Last resort: the root layout itself failed. Has its own <html> and <body>.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en"><body style={{ margin: 0, background: "#F6F1E7", fontFamily: "system-ui,sans-serif", color: "#10241F" }}>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
        <div role="alert" style={{ maxWidth: 460, background: "#FFFDF8", border: "1px solid #EAE1CF", borderRadius: 24, padding: 28, textAlign: "center" }}>
          <h1 style={{ margin: "0 0 8px", fontFamily: "Georgia,serif", fontStyle: "italic", fontWeight: 400 }}>Something went wrong</h1>
          <p style={{ color: "#5E6B66", lineHeight: 1.6 }}>FreWork couldn&apos;t load this page. Please try again.</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button onClick={reset} style={{ height: 44, padding: "0 22px", borderRadius: 999, border: "none", background: "#12352D", color: "#F3D9A2", fontWeight: 800, cursor: "pointer" }}>Retry</button>
            <a href="/dashboard" style={{ height: 44, padding: "0 22px", borderRadius: 999, border: "1px solid #D9C79A", background: "#fff", color: "#10241F", fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>Go to Dashboard</a>
          </div>
        </div>
      </div>
    </body></html>
  );
}
