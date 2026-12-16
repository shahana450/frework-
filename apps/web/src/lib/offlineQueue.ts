"use client";
// Entries made while offline wait here (on this device), then post in order once the internet is back.
// Each carries a client_key, so a retry can never post the same entry twice.
export type QueuedEntry = {
  key: string; at: number; user_id: string | null; business_id: string;
  body: Record<string, unknown>; label: string; error?: string;
};

const STORE = "fb-offline-entries-v1";
const LOCK = "fb-offline-sync-lock";
export const QUEUE_EVENT = "fb-offline-queue";

const read = (): QueuedEntry[] => { try { return JSON.parse(localStorage.getItem(STORE) || "[]"); } catch { return []; } };
const write = (q: QueuedEntry[]) => { try { localStorage.setItem(STORE, JSON.stringify(q)); } catch { /* storage full */ } window.dispatchEvent(new Event(QUEUE_EVENT)); };

export const queuedEntries = (): QueuedEntry[] => (typeof window === "undefined" ? [] : read());

/** A failed request that never reached the server (no internet), as opposed to the server saying no. */
export function isOffline(e?: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return e instanceof TypeError && /fetch|network|load failed/i.test(e.message);
}

export function queueEntry(body: Record<string, unknown>, userId: string | null): QueuedEntry {
  const key = crypto.randomUUID();
  const meta = { ...((body.metadata as Record<string, unknown>) ?? {}), client_key: `offline-${key}`, made_offline_at: new Date().toISOString() };
  const lines = (body.lines as { dr?: number; cr?: number }[]) ?? [];
  const total = lines.reduce((s, l) => s + (Number(l.dr) || 0), 0);
  const item: QueuedEntry = {
    key, at: Date.now(), user_id: userId, business_id: String(body.business_id ?? ""),
    body: { ...body, metadata: meta },
    label: `${String(body.date ?? "")} · ${String(body.narration || body.type || "Entry").slice(0, 60)} · ₹${total.toLocaleString("en-IN")}`,
  };
  write([...read(), item]);
  return item;
}

export function discardQueued(key: string) { write(read().filter(q => q.key !== key)); }
/** Clears a rejected entry's error so the next sync tries it again. */
export function retryQueued(key: string) { write(read().map(q => q.key === key ? { ...q, error: undefined } : q)); }

/** Posts every waiting entry of this user, oldest first. One tab at a time. Returns what happened. */
export async function syncQueued(userId: string | null): Promise<{ posted: number; failed: number }> {
  const mine = read().filter(q => (!q.user_id || q.user_id === userId) && !q.error);
  if (!mine.length || (typeof navigator !== "undefined" && !navigator.onLine)) return { posted: 0, failed: 0 };
  const lock = Number(localStorage.getItem(LOCK) || 0);
  if (Date.now() - lock < 60000) return { posted: 0, failed: 0 };
  localStorage.setItem(LOCK, String(Date.now()));
  let posted = 0, failed = 0;
  try {
    for (const q of mine) {
      let res: Response;
      try {
        res = await fetch("/api/finance/journals/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q.body) });
      } catch { break; }   // still no internet: try again later
      const data = await res.json().catch(() => ({})) as { error?: string; code?: string; needs_heads?: unknown };
      const already = /client_key|already posted/i.test(data.error ?? "");
      if (res.ok || already) { write(read().filter(x => x.key !== q.key)); posted++; continue; }
      if (res.status >= 500 || res.status === 429) break;   // server busy: keep the rest for the next try
      const why = data.needs_heads ? "It uses a new ledger that needs a group — enter it again from New entry." : data.error ?? `Not posted (${res.status}).`;
      write(read().map(x => x.key === q.key ? { ...x, error: why } : x));
      failed++;
    }
  } finally { localStorage.removeItem(LOCK); }
  return { posted, failed };
}
