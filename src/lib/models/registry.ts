/**
 * Which models compete, and what they cost.
 *
 * All models are reached through OpenRouter, which speaks the OpenAI API
 * format for every provider, so one client and one key cover the lineup.
 *
 * Prices here are FALLBACKS (USD per million tokens, list prices checked
 * 2026-12-22; Gemini and Grok 2026-12-28). At startup, `syncFromOpenRouter` replaces them with live
 * prices and reports any model slug OpenRouter doesn't recognize, so the
 * app never silently quotes stale numbers or calls a dead model.
 */

export type Family = "anthropic" | "openai" | "google" | "xai" | "other";

export interface ModelInfo {
  id: string; // OpenRouter slug, e.g. "anthropic/claude-sonnet-5.6"
  label: string; // what users see after the reveal
  family: Family;
  tier: "frontier" | "balanced" | "fast";
  inputPerMTok: number;
  outputPerMTok: number;
  priceSource: "fallback" | "live";
}

export const MODELS: ModelInfo[] = [
  { id: "anthropic/claude-opus-5.6", label: "Claude Opus 5.6", family: "anthropic", tier: "frontier", inputPerMTok: 4, outputPerMTok: 20, priceSource: "fallback" },
  { id: "anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6", family: "anthropic", tier: "balanced", inputPerMTok: 2, outputPerMTok: 10, priceSource: "fallback" },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", family: "anthropic", tier: "fast", inputPerMTok: 0.1, outputPerMTok: 0.5, priceSource: "fallback" },
  { id: "openai/gpt-6.3-astra", label: "GPT-6.3 Astra", family: "openai", tier: "frontier", inputPerMTok: 8, outputPerMTok: 40, priceSource: "fallback" },
  { id: "openai/gpt-5.4-mini", label: "GPT-5.4 mini", family: "openai", tier: "balanced", inputPerMTok: 0.75, outputPerMTok: 4.5, priceSource: "fallback" },
  { id: "openai/gpt-5.4-nano", label: "GPT-5.4 nano", family: "openai", tier: "fast", inputPerMTok: 0.2, outputPerMTok: 1.25, priceSource: "fallback" },
  { id: "google/gemini-helium", label: "Gemini Helium", family: "google", tier: "balanced", inputPerMTok: 1.5, outputPerMTok: 7.5, priceSource: "fallback" },
  // The company renamed itself SpaceXSI in 2026; OpenRouter still uses "x-ai".
  { id: "x-ai/grok-4.7", label: "Grok 4.7", family: "xai", tier: "balanced", inputPerMTok: 2, outputPerMTok: 6, priceSource: "fallback" },
];

/** Free-tier lineup: one mid-priced model from each of four companies. */
export const DEFAULT_LINEUP = ["anthropic/claude-sonnet-5.6", "openai/gpt-5.4-mini", "google/gemini-helium", "x-ai/grok-4.7"];

/**
 * Grader panel: one model from each of two families. Research on
 * LLM-as-judge shows models tend to prefer their own family's answers,
 * so we average across families and report when the judges disagree.
 * Google and xAI have models in the lineup but no judge here, so any
 * own-family preference can only help the Claude and GPT answers.
 */
export const GRADER_PANEL = ["anthropic/claude-sonnet-5.6", "openai/gpt-5.4-mini"];

export function getModel(id: string, registry: ModelInfo[] = MODELS): ModelInfo {
  const m = registry.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown model "${id}"`);
  return m;
}

/**
 * Pulls live prices from OpenRouter's public model list.
 * OpenRouter quotes USD per token as strings; we convert to per million.
 */
export async function syncFromOpenRouter(fetchFn: typeof fetch = fetch, registry: ModelInfo[] = MODELS) {
  const res = await fetchFn("https://openrouter.ai/api/v1/models");
  if (!res.ok) throw new Error(`OpenRouter model list failed: ${res.status}`);
  const body = (await res.json()) as { data: { id: string; pricing?: { prompt?: string; completion?: string } }[] };
  const live = new Map(body.data.map((m) => [m.id, m]));
  const missing: string[] = [];
  const updated = registry.map((m) => {
    const l = live.get(m.id);
    if (!l) {
      missing.push(m.id);
      return m;
    }
    const inp = Number(l.pricing?.prompt);
    const out = Number(l.pricing?.completion);
    if (!Number.isFinite(inp) || !Number.isFinite(out)) return m;
    return { ...m, inputPerMTok: round(inp * 1e6, 4), outputPerMTok: round(out * 1e6, 4), priceSource: "live" as const };
  });
  return { models: updated, missing };
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;
