import type { NextConfig } from "next";
import { TALLY_DEFAULT_PORT, TALLY_BRIDGE_PORT } from "./src/lib/tallyPorts";

// Stamped into every build so open apps can tell when a newer version is live
const BUILD_ID = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? String(Date.now());

// Content-Security-Policy, ENFORCED (Task 9) after the staging report-only run showed nothing the app needs being
// blocked. Tally runs on the user's PC (localhost). Add any new third-party origin here before using it.
// Only this project's Supabase (not every *.supabase.co); PhonePe's test gateway only outside production.
const SUPABASE_HOST = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host; } catch { return ""; } })();
const SUPABASE_SRC = SUPABASE_HOST ? `https://${SUPABASE_HOST} wss://${SUPABASE_HOST}` : "https://*.supabase.co wss://*.supabase.co";
const IS_PROD = process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");
const PHONEPE_API = IS_PROD ? "https://api.phonepe.com" : "https://api.phonepe.com https://api-preprod.phonepe.com";
const TALLY_SRC = [TALLY_DEFAULT_PORT, TALLY_BRIDGE_PORT].flatMap(p => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]).join(" ");
// TODO(csp-nonce): drop 'unsafe-inline' from script-src. Plan: middleware makes a per-request nonce, sets it in this
// header and passes it to <Script nonce> / Next's inline bootstrap; keep Razorpay (checkout.razorpay.com) and PhonePe
// (mercury.phonepe.com) as explicit hosts and test both checkouts on a preview before enabling it in production.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://mercury.phonepe.com https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' ${SUPABASE_SRC} ${PHONEPE_API} ${TALLY_SRC}`,
  "frame-src 'self' https://mercury.phonepe.com https://api.razorpay.com https://www.youtube-nocookie.com https://www.youtube.com",
  "frame-ancestors 'self'",   // only FreWork itself may frame its pages (FreBook windows); other sites never
  "base-uri 'self'",
  "form-action 'self' https://mercury.phonepe.com",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  poweredByHeader: false,
  // pdf.js reads bill text on the server: loaded from node_modules (not bundled), worker file shipped with the functions
  serverExternalPackages: ["pdfjs-dist"],
  outputFileTracingIncludes: { "/api/**": ["../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"] },
  // Keep pages already opened or preloaded in the browser for a few minutes, so a click opens them at once instead of
  // fetching them again (Next 15 drops them immediately by default — the "first click is slow" feeling)
  experimental: { staleTimes: { dynamic: 180, static: 600 } }, // build-bust: 2026-11-17
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.amazonaws.com" },
      { protocol: "https", hostname: "**.cloudfront.net" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "media.licdn.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    return [
      ...["/finance/:path*", "/finance", "/dashboard/:path*", "/dashboard", "/admin/:path*", "/admin", "/login", "/auth/:path*"].map(source => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] })),
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: CSP },
          // Never a wildcard: pages and API answer only to frework.online
          { key: "Access-Control-Allow-Origin", value: "https://frework.online" },
          { key: "Vary", value: "Origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(self)",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/refund", destination: "/refund-policy", permanent: true },
      { source: "/frepilot", destination: "/pricing", permanent: true },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.frework.online" }],
        destination: "https://frework.online/:path*",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    const apiUrl = process.env.API_URL ?? "http://localhost:4000"; // frework.online API
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;

