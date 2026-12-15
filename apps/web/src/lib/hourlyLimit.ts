// A simple per-key hourly limit and a short-lived cache, kept in the server instance's memory. Good enough to stop
// one login from running up paid API calls (GST record lookups); not a hard guarantee across instances.
const hits = new Map<string, number[]>();

/** true when `key` has already used `max` calls in the last hour (and records this call otherwise). */
export function overHourly(key: string, max: number): boolean {
  const now = Date.now();
  const a = (hits.get(key) ?? []).filter(t => now - t < 3600_000);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < 3600_000)) hits.delete(k);
  return false;
}

const cache = new Map<string, { at: number; value: unknown }>();
export function cached<T>(key: string, ttlMs: number): T | undefined {
  const c = cache.get(key);
  return c && Date.now() - c.at < ttlMs ? (c.value as T) : undefined;
}
export function remember(key: string, value: unknown) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
}
