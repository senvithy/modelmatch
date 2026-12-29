import OpenAI from "openai";
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";

/**
 * OpenRouter's request body is OpenAI's plus a unified `reasoning` option.
 * Every call sets it: left unset, some Claude models think at "high" effort,
 * and thinking tokens count against max_tokens, so a small limit can be used
 * up before a single word of the answer is written.
 */
export type ChatRequest = ChatCompletionCreateParamsNonStreaming & { reasoning?: { effort: "low" | "medium" | "high" } };

/** Same light setting for everyone. "low" is the lowest every model in the lineup accepts. */
export const REASONING = { effort: "low" } as const;

/** The single method the engine needs. Tests inject a fake; production uses OpenRouter. */
export interface ChatClient {
  chat: { completions: { create(body: ChatRequest, opts?: { signal?: AbortSignal }): Promise<ChatCompletion> } };
}

export function openRouterClient(apiKey: string): ChatClient {
  return new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: { "X-Title": "ModelMatch" },
    maxRetries: 1,
  });
}
