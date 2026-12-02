import { ImageResponse } from "next/og";
import { FreBookGlyph } from "@/components/FreBookLogo";

/** The FreBook app icon as a PNG: gold tile with the green chat-bubble ledger. Opaque, so iPhone shows it cleanly.
 *  Maskable icons keep the mark inside the safe circle (Android crops the edges). */
export function frebookIcon(size: number, maskable = false) {
  const glyph = Math.round(size * (maskable ? 0.56 : 0.72));
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(150deg,#EFD08E,#D9B262 55%,#C79A4B)" }}>
        <FreBookGlyph size={glyph} tone="green" />
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
