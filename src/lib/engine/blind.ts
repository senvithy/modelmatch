import type { BlindSlot } from "./types";

/** Seeded shuffle so a bake-off's label assignment is reproducible from its id. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Each task gets its own random label order, so "A" isn't always the same
 * model and users can't learn to recognize one after a few tasks.
 */
export function assignLabels(modelIds: string[], seed: string): BlindSlot[] {
  return seededShuffle(modelIds, seed).map((modelId, i) => ({ label: String.fromCharCode(65 + i), modelId }));
}

/**
 * Models sometimes name themselves ("As Claude...", "I'm ChatGPT").
 * That would break the blind test for both the user and the AI judges,
 * so identifying names are masked before anyone sees an answer.
 */
const IDENTIFIERS = /\b(claude(?:[- ](?:sonnet|haiku|opus|fable))?(?:[- ]\d+(?:\.\d+)?)?|anthropic|chat\s?gpt|gpt-?[\d.o]+(?:[- ][a-z]+)?|openai|gemini|google deepmind|bard|llama|meta ai|mistral|grok|xai|deepseek|qwen)\b/gi;

export function redactIdentity(text: string): string {
  return text.replace(IDENTIFIERS, "[model]");
}
