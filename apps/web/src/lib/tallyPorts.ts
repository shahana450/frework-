// One place for the Tally ports. Tally's own HTTP server (F1 → Settings → Connectivity) — FreBook suggests 7001; a
// company set to another port (often 9000) still works through the FreWork Tally Bridge, which listens on 7002.
export const TALLY_DEFAULT_PORT = "7001";
export const TALLY_BRIDGE_PORT = "7002";
/** Ports tried when the one entered doesn't answer */
export const TALLY_FALLBACK_PORTS = ["9000", TALLY_DEFAULT_PORT, "9999", "9001"];
