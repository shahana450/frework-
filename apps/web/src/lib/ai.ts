import type Anthropic from "@anthropic-ai/sdk";
import { logUsage } from "./usage";

type Block =
  | { type: "text"; text: string }
  | { type: "image" | "document"; source: { type: "base64"; media_type: string; data: string } };
type Msg = { role: "user" | "assistant"; content: string | Block[] };
// json: true asks Gemini for a JSON-only reply (no "reply in JSON please" second call). Claude never sees the flag.
type CreateParams = { model?: string; max_tokens?: number; temperature?: number; system?: string | { text: string }[]; messages: Msg[]; json?: boolean };

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
const GEMINI_FALLBACK = "gemini-flash-latest";
// Remembers which thinking option the model accepted so later requests skip the rejected tries
let thinkingPref: Record<string, unknown> | null | undefined = { thinkingLevel: "minimal" };

function toParts(content: Msg["content"]) {
  if (typeof content === "string") return [{ text: content }];
  return content.map(b => b.type === "text" ? { text: b.text } : { inlineData: { mimeType: b.source.media_type, data: b.source.data } });
}

async function geminiCreate(params: CreateParams) {
  const system = typeof params.system === "string" ? params.system : params.system?.map(s => s.text).join("\n");
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: Math.max(params.max_tokens ?? 2048, 2048),
    ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
    ...(params.json ? { responseMimeType: "application/json" } : {}),
    // Thinking adds several seconds; journal-entry parsing doesn't need it
    ...(thinkingPref ? { thinkingConfig: thinkingPref } : {}),
  };
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: params.messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: toParts(m.content) })),
    generationConfig,
  };
  // Free tier returns 503/429 under load: retry once, then fall back to Flash
  const attempts = [GEMINI_MODEL, GEMINI_MODEL, GEMINI_FALLBACK];
  let res: Response | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = {};
  for (let i = 0; i < attempts.length; i++) {
    // The free tier sometimes hangs rather than failing: give each try 30 s (75 s with a document — reading
    // 8 statement pages into JSON regularly takes longer than 40 s), then treat it as busy
    const hasFile = params.messages.some(m => typeof m.content !== "string" && m.content.some(b => b.type !== "text"));
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${attempts[i]}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(hasFile ? 75000 : 30000),
      });
      data = await res.json();
    } catch (e) {
      if (!(e instanceof Error && /timeout|abort/i.test(e.name + e.message))) throw e;
      // Google keeps working on (and bills) a request we gave up on: count it, so the costs panel matches the bill
      logUsage({ kind: "ai", provider: "gemini", model: `${attempts[i]} (timed out)`, input_tokens: Math.round(JSON.stringify(body).length / 4), output_tokens: 0 });
      res = new Response(null, { status: 503 }); data = { error: { message: "high demand (timed out)" } };
      continue;
    }
    // Large output budgets can exceed the model's limit — shrink before touching thinking settings
    if (res.status === 400 && (generationConfig.maxOutputTokens as number) > 8192) {
      generationConfig.maxOutputTokens = (generationConfig.maxOutputTokens as number) > 16384 ? 16384 : 8192;
      i--; continue;
    }
    // Older models take thinkingBudget, newer ones thinkingLevel; step down until accepted
    if (res.status === 400 && generationConfig.thinkingConfig) {
      const tc = generationConfig.thinkingConfig as Record<string, unknown>;
      if (tc.thinkingLevel === "minimal") generationConfig.thinkingConfig = { thinkingBudget: 0 };
      else if ("thinkingBudget" in tc) generationConfig.thinkingConfig = { thinkingLevel: "low" };
      else delete generationConfig.thinkingConfig;
      thinkingPref = generationConfig.thinkingConfig as Record<string, unknown> | undefined;
      i--; continue;
    }
    if (res.ok || ![429, 500, 503].includes(res.status)) break;
    // A rate limit needs a real pause; 400 ms just hits it again
    await new Promise(r => setTimeout(r, res!.status === 429 ? 3000 : 800));
  }
  if (!res!.ok) throw new Error(`Gemini ${res!.status}: ${data?.error?.message ?? JSON.stringify(data).slice(0, 300)}`);
  const text: string = (data.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  logUsage({ kind: "ai", provider: "gemini", model: data.modelVersion ?? GEMINI_MODEL, input_tokens: billedInputTokens("gemini", data.usageMetadata?.promptTokenCount ?? 0, data.usageMetadata?.cachedContentTokenCount ?? 0), output_tokens: (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0) });
  return {
    id: data.responseId ?? "gemini",
    type: "message",
    role: "assistant",
    model: GEMINI_MODEL,
    content: [{ type: "text", text }],
    stop_reason: data.candidates?.[0]?.finishReason === "MAX_TOKENS" ? "max_tokens" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: data.usageMetadata?.promptTokenCount ?? 0, output_tokens: data.usageMetadata?.candidatesTokenCount ?? 0 },
  };
}

// Uses Gemini when GEMINI_API_KEY is set, otherwise the Anthropic API.
export function getAI(): Anthropic {
  if (process.env.GEMINI_API_KEY) {
    // Gemini first; when it is overloaded or rate-limited (503/429/500) and a Claude key is set, Claude answers instead
    const create = async (params: CreateParams) => {
      try { return await geminiCreate(params); }
      catch (e) {
        // Busy, rate-limited, or out of credit / billing problem (402, 403 billing): Claude answers instead
        const busy = /Gemini (402|429|500|503)|high demand|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|credits? (are )?depleted|billing|prepay/i.test(e instanceof Error ? e.message : String(e));
        if (!busy || !process.env.ANTHROPIC_API_KEY) throw e;
        // The reason (rate limit, free quota used up, billing) — so the logs say what to fix
        console.warn(`Gemini unavailable — answering with Claude. Gemini said: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`);
        return anthropicCreate(params as unknown as Record<string, unknown>);
      }
    };
    return { messages: { create } } as unknown as Anthropic;
  }
  return { messages: { create: anthropicCreate } } as unknown as Anthropic;
}

// Cost: when Gemini can't answer, Claude Haiku answers — about a third of Sonnet's price. It reads text, photos and
// PDFs well enough for bills and statement pages (Gemini, the main reader, is tried twice and on Flash first).
const HAIKU = "claude-haiku-4-5-20251001";
export function claudeModelFor(params: { model?: unknown; messages?: unknown }): string {
  const asked = String(params.model ?? "claude-sonnet-4-6");
  const msgs = Array.isArray(params.messages) ? params.messages as { content?: unknown }[] : [];
  const hasFile = msgs.some(m => Array.isArray(m.content) && (m.content as { type?: string }[]).some(b => b.type === "image" || b.type === "document"));
  void hasFile;   // files too: Haiku reads PDFs and photos
  return /sonnet/i.test(asked) ? HAIKU : asked;
}
// Cost: the long fixed instructions are the same on every call — mark them for prompt caching, so repeats are
// billed at about a tenth. (Below Claude's minimum cacheable length the mark is simply ignored.)
export function withPromptCache(system: unknown): unknown {
  const CACHE = { type: "ephemeral" };
  if (typeof system === "string") return system.length > 3000 ? [{ type: "text", text: system, cache_control: CACHE }] : system;
  if (Array.isArray(system) && system.length) {
    const out = system.map(b => ({ type: "text", ...(b as object) })) as Record<string, unknown>[];
    const last = out.length - 1;
    if (String(out[last].text ?? "").length > 3000 || out.reduce((s, b) => s + String(b.text ?? "").length, 0) > 3000) out[last] = { ...out[last], cache_control: CACHE };
    return out;
  }
  return system;
}

/** Input tokens as billed, for the costs panel: tokens read from a prompt cache cost a quarter (Gemini) or a tenth
 *  (Claude) of the normal price; writing Claude's cache costs 1.25×. `total` includes `cached` for Gemini. */
export function billedInputTokens(provider: "gemini" | "anthropic", total: number, cached: number, cacheWrite = 0): number {
  if (provider === "gemini") return Math.round(Math.max(0, total - cached) + cached * 0.25);
  return Math.round(total + cached * 0.1 + cacheWrite * 1.25);
}

// Plain request to the Messages API (the SDK reads files at load time, which the edge runtime can't)
async function anthropicCreate(params: Record<string, unknown>) {
  {
    const { json: _json, ...rest } = params; void _json; params = rest;
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ ...params, ...(params.system !== undefined ? { system: withPromptCache(params.system) } : {}), model: process.env.ANTHROPIC_MODEL || claudeModelFor(params) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${data?.error?.message ?? "request failed"}`);
    logUsage({ kind: "ai", provider: "anthropic", model: String(data.model ?? params.model ?? ""), input_tokens: billedInputTokens("anthropic", data.usage?.input_tokens ?? 0, data.usage?.cache_read_input_tokens ?? 0, data.usage?.cache_creation_input_tokens ?? 0), output_tokens: data.usage?.output_tokens ?? 0 });
    return data;
  }
}

/** Marks a request as wanting a JSON-only reply (Gemini enforces it; Claude ignores it). */
export const asJson = <T extends object>(params: T): T => ({ ...params, json: true }) as T;

export const aiConfigured = () => Boolean(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);
