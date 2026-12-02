// FreBook brand: a chat bubble holding an open ledger (T-account with ruled lines), three connected dots on top.
// "Chat in. Books out." Wordmark: "Fre" in italic gold, "Book" in bold serif.
// Two tones: "green" bubble with gold dots (on light grounds) and "gold" bubble with green dots (on dark grounds).

export const FB = { green: "#12352D", greenDeep: "#0F2B25", gold: "#D9B262", goldDeep: "#A8792E", cream: "#FBF6EA", creamShade: "#E6DCC6", rule: "#9DB3A8", red: "#B4432A" };
const SERIF = "'Book Antiqua','Palatino Linotype',Palatino,Georgia,serif";

/** The mark on its own. Pure SVG, so it also renders inside server-made PNG icons. */
export function FreBookGlyph({ size = 32, tone = "green" }: { size?: number; tone?: "green" | "gold" }) {
  const bubble = tone === "green" ? FB.green : FB.gold, dots = tone === "green" ? FB.gold : FB.green, ink = FB.greenDeep;
  const tiny = size < 22;   // at favicon sizes the fine rules turn to mush: keep the page, spine and top bar only
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <path d="M15 6h34a11 11 0 0 1 11 11v20a11 11 0 0 1-11 11H27c-5 5-11 9-19 11 3-3 5-7 6-11h1A11 11 0 0 1 4 37V17A11 11 0 0 1 15 6z" fill={bubble} />
      <path d="M24 13h16" stroke={dots} strokeWidth={1.6} />
      <circle cx="24" cy="13" r="2.7" fill={dots} /><circle cx="32" cy="13" r="2.7" fill={dots} /><circle cx="40" cy="13" r="2.7" fill={dots} />
      <rect x="12.5" y="20.5" width="41" height="23" rx="3" fill={FB.creamShade} />
      <rect x="11" y="19" width="41" height="23" rx="3" fill={FB.cream} />
      <rect x="13.5" y="21.5" width="36" height="2.4" rx="1" fill={ink} />
      <rect x="30.3" y="21.5" width="2.4" height="17.5" rx="1" fill={ink} />
      {!tiny && <g stroke={FB.rule} strokeWidth={1.2}>
        <path d="M14 27.5h14.5M14 31.5h14.5M14 35.5h14.5M34.5 27.5h15M34.5 31.5h15M34.5 35.5h15" />
      </g>}
      {!tiny && <g stroke={FB.red} strokeWidth={1.1}><path d="M21.5 24.5v14M42.5 24.5v14" /></g>}
      {!tiny && <g stroke={ink} strokeWidth={1.4}><path d="M23 39.5h5M44 39.5h5" /></g>}
    </svg>
  );
}

/** App-icon tile: gold tile with the green bubble ("gold") or green tile with the gold bubble ("green"). */
export function FreBookMark({ size = 32, tile = "gold" }: { size?: number; tile?: "gold" | "green" }) {
  return (
    <span style={{ width: size, height: size, borderRadius: size * 0.26, background: tile === "gold" ? `linear-gradient(150deg, #EFD08E, ${FB.gold} 55%, #C79A4B)` : `linear-gradient(160deg, #17423A, ${FB.greenDeep})`, border: tile === "gold" ? "1px solid rgba(255,255,255,0.35)" : "1px solid rgba(217,178,98,0.35)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 6px 16px -8px rgba(0,0,0,0.45)" }}>
      <FreBookGlyph size={size * 0.74} tone={tile === "gold" ? "green" : "gold"} />
    </span>
  );
}

/** "FreBook" — italic gold "Fre", bold "Book". `dark` = on a dark ground (Book in white). */
export function FreBookWordmark({ size = 24, dark = false }: { size?: number; dark?: boolean }) {
  return (
    <span style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>
      <span style={{ fontStyle: "italic", color: dark ? FB.gold : FB.goldDeep }}>Fre</span><span style={{ fontWeight: 700, color: dark ? "#FFFFFF" : FB.green }}>Book</span>
    </span>
  );
}

/** Glyph + wordmark (+ tagline): the primary lock-up. */
export function FreBookLogo({ size = 32, tagline = true, dark = false }: { size?: number; tagline?: boolean; dark?: boolean }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: size * 0.32 }}>
      <FreBookGlyph size={size * 1.15} tone={dark ? "gold" : "green"} />
      <span style={{ display: "flex", flexDirection: "column", lineHeight: 1 }}>
        <FreBookWordmark size={size * 0.72} dark={dark} />
        {tagline && <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: Math.max(10, size * 0.28), color: dark ? "#C9D3CE" : "#5E6B66", marginTop: size * 0.1 }}>Chat in. Books out.</span>}
      </span>
    </span>
  );
}

// Kept for older imports
export const FREBOOK_NAVY = FB.green;
export const FREBOOK_TILE = FB.greenDeep;
export function FreBookBookGlyph({ size = 24 }: { size?: number; color?: string }) { return <FreBookGlyph size={size} tone="gold" />; }
