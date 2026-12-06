// Entries posted in a review window, remembered for this tab so Books can open showing just them (to push to Tally,
// or to see that auto-push sent them). Kept for an hour; per browser tab.
const KEY = "fb-just-posted";

export function rememberJustPosted(ids: string[]) {
  if (!ids.length) return;
  try {
    const prev = readJustPosted();
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ids: [...new Set([...prev, ...ids])].slice(-2000) }));
  } catch { /* storage off: Books just opens normally */ }
}

export function readJustPosted(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { at: number; ids: string[] } | null;
    return v && Date.now() - v.at < 3600_000 && Array.isArray(v.ids) ? v.ids : [];
  } catch { return []; }
}

export function clearJustPosted() { try { sessionStorage.removeItem(KEY); } catch { /* */ } }
