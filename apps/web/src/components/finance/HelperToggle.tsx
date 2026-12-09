"use client";
// Help & FAQ: bring back (or tuck away) the floating FreBook helper on this device.
import { useEffect, useState } from "react";
import { HELPER_EVENT, readHelperHidden, setHelperHidden } from "@/components/finance/FloatingHelper";

export default function HelperToggle() {
  const [hidden, setHidden] = useState<boolean | null>(null);
  useEffect(() => {
    setHidden(readHelperHidden());
    const on = (e: Event) => setHidden(!!(e as CustomEvent<{ hidden: boolean }>).detail?.hidden);
    window.addEventListener(HELPER_EVENT, on);
    return () => window.removeEventListener(HELPER_EVENT, on);
  }, []);
  if (hidden === null) return null;
  return (
    <section aria-labelledby="hlp-helper" style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", padding: "16px 20px", borderRadius: 18, background: "#FFFDF8", border: "1px solid #E6DFD0", color: "#10241F" }}>
      <img src="/frebook-face.jpg" alt="" width={44} height={44} style={{ borderRadius: "50%", flex: "none" }} />
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        <h2 id="hlp-helper" style={{ margin: 0, fontFamily: "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif", fontSize: 19, fontWeight: 700 }}>Floating helper</h2>
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "#5E6B66", lineHeight: 1.5 }}>
          The round FreBook button in the bottom-right corner opens the Guide, FreBook AI and Drop a bill. {hidden ? "It is hidden on this device." : "It is showing on this device."}
        </p>
      </div>
      <button type="button" onClick={() => setHelperHidden(!hidden)}
        style={{ minHeight: 44, padding: "0 20px", borderRadius: 999, border: hidden ? "none" : "1px solid #12352D", background: hidden ? "#12352D" : "transparent", color: hidden ? "#FFFFFF" : "#12352D", font: "inherit", fontSize: 14.5, fontWeight: 800, cursor: "pointer" }}>
        {hidden ? "Show the helper" : "Hide the helper"}
      </button>
    </section>
  );
}
