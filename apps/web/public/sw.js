// FreBook offline: while online, pages and the data they read are saved on this device; offline, the last saved
// copy is shown (marked with when it was saved). Nothing is ever served from here while the network answers.
const STATIC = "fb-static-v1", PAGES = "fb-pages-v2", DATA = "fb-data-v1";
const MAX_ENTRIES = { [PAGES]: 120, [DATA]: 600 };
let simOfflineUntil = 0;
const net = req => (Date.now() < simOfflineUntil ? Promise.reject(new TypeError("Failed to fetch (simulated offline)")) : fetch(req));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  const keep = new Set([STATIC, PAGES, DATA]);
  // Older versions, and the caches of the earlier offline worker (workbox: hundreds of MB), are removed
  for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("message", e => {
  // Signed out: forget everything saved for offline on this device
  if (e.data && e.data.type === "fb-clear") e.waitUntil(Promise.all([PAGES, DATA].map(k => caches.delete(k))));
  // While online: save every FreBook page (and the code it needs), so any tab opens offline
  if (e.data && e.data.type === "fb-warm" && Array.isArray(e.data.urls)) e.waitUntil(warm(e.data.urls));
  // Support / testing: behave as if the internet were down for a while (no effect on anything else)
  if (e.data && e.data.type === "fb-sim-offline") simOfflineUntil = Date.now() + Math.min(Number(e.data.ms) || 60000, 600000);
});

async function warm(urls) {
  const pages = await caches.open(PAGES), stat = await caches.open(STATIC);
  const assets = new Set();
  let i = 0;
  const one = async () => {
    while (i < urls.length) {
      const url = new URL(urls[i++], self.location.origin).href;
      try {
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) continue;
        const html = await res.text();
        const h = new Headers(res.headers); h.set("x-fb-saved-at", String(Date.now()));
        await pages.put(url, new Response(html, { status: 200, headers: h }));
        for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) assets.add(m[0]);
      } catch { /* offline or blocked: skip */ }
    }
  };
  await Promise.all([one(), one(), one()]);
  for (const a of assets) { try { if (!(await stat.match(a))) { const r = await fetch(a); if (r.ok) await stat.put(a, r); } } catch { /* skip */ } }
}

const isSupabaseRead = u => /\.supabase\.co$/.test(u.hostname) && (u.pathname.startsWith("/rest/v1/") || u.pathname === "/auth/v1/user");
const NO_SAVE = /^\/api\/(admin|auth|phonepe|razorpay)|^\/api\/finance\/(backup|data-export|chat-book|whatsapp|tally-proxy)/;

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (u.pathname.startsWith("/_next/static/") || /\.(woff2?|png|jpg|svg|ico|mjs)$/.test(u.pathname)) return e.respondWith(cacheFirst(req));
    // Background page data for in-app tab switches is never saved: offline, those clicks open the full saved page
    if (req.headers.get("RSC") === "1" || u.searchParams.has("_rsc")) return;
    if (req.mode === "navigate") {
      // Every page (the installed app opens at "/"): offline, a page never saved falls back to saved FreBook
      if (!u.pathname.startsWith("/api/")) return e.respondWith(networkFirst(req, PAGES, e));
      return;
    }
    if (u.pathname.startsWith("/api/finance/") && !NO_SAVE.test(u.pathname)) return e.respondWith(networkFirst(req, DATA, e));
    return;
  }
  if (isSupabaseRead(u)) return e.respondWith(networkFirst(req, DATA, e));
});

async function cacheFirst(req) {
  const c = await caches.open(STATIC);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

// Requests with the same URL but another signed-in user must not share a copy: the token's user is part of the key
function keyFor(req) {
  const auth = req.headers.get("authorization") || "";
  let who = "";
  try { who = JSON.parse(atob(auth.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || ""; } catch { /* no token */ }
  const u = new URL(req.url);
  if (who) u.searchParams.set("__fbu", who);
  if (req.headers.get("RSC") === "1") u.searchParams.set("__rsc", "1");
  return u.href;
}

async function networkFirst(req, cacheName, e) {
  const key = keyFor(req);
  try {
    const res = await net(req);
    const html = (res.headers.get("content-type") || "").includes("text/html");
    if (res.ok && res.status === 200 && (cacheName !== PAGES || html)) {
      const copy = res.clone();
      e.waitUntil((async () => {
        const body = await copy.blob();
        const h = new Headers(copy.headers); h.set("x-fb-saved-at", String(Date.now()));
        const c = await caches.open(cacheName);
        await c.put(key, new Response(body, { status: 200, statusText: "OK", headers: h }));
        await trim(c, MAX_ENTRIES[cacheName] || 300);
      })());
    }
    return res;
  } catch (err) {
    const c = await caches.open(cacheName);
    // A page saved with other query text (?tab=…) is still that page
    const isHtml = r => !!r && (r.headers.get("content-type") || "").includes("text/html");
    let hit = await c.match(key);
    if (req.mode === "navigate" && !isHtml(hit)) hit = (await c.matchAll(key, { ignoreSearch: true })).find(isHtml);
    if (!hit && req.mode === "navigate") {
      const home = new URL(req.url).pathname === "/finance" ? null : await c.match(new URL("/finance", self.location.origin).href);
      return home ? Response.redirect("/finance", 302) : offlinePage();
    }
    if (!hit) throw err;
    const at = Number(hit.headers.get("x-fb-saved-at") || 0);
    const clients = await self.clients.matchAll({ type: "window" });
    clients.forEach(cl => cl.postMessage({ type: "fb-offline-served", at, url: req.url }));
    return hit;
  }
}

// A page never opened on this device while online: say so, and point to the ones that usually are saved
function offlinePage() {
  const links = [["/finance", "Home"], ["/finance/journals", "Entries"], ["/finance/journals/new", "New entry (works offline)"], ["/finance/reports", "Reports"], ["/finance/books", "Books"]]
    .map(([h, l]) => `<a href="${h}">${l}</a>`).join("");
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FreBook · Offline</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F4EFE4;color:#10241F;font:16px/1.55 Georgia,serif}main{max-width:460px;padding:28px;background:#fff;border-radius:18px;border:1px solid #E5DCC8}h1{font-size:1.3rem;margin:0 0 8px}p{color:#4A5A54;margin:0 0 16px}nav{display:flex;flex-wrap:wrap;gap:8px}a{padding:9px 14px;border-radius:10px;background:#12352D;color:#fff;text-decoration:none;font-weight:700;font-size:.9rem}</style>
<main><h1>You're offline</h1><p>This page wasn't opened on this device before the internet dropped, so there's no saved copy. Pages you opened earlier still work, and new entries are kept and posted when you're back online.</p><nav>${links}</nav></main>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function trim(c, max) {
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}
