import { REASONING, type ChatClient } from "./llm";
import type { ModelResponse, Task } from "./types";
import { callCostUSD, unconfirmedCostUSD, worstCaseCostUSD } from "@/lib/models/cost";
import { getModel, type ModelInfo } from "@/lib/models/registry";

export interface RunOptions {
  maxOutputTokens: number;
  timeoutMs: number;
  registry?: ModelInfo[];
  now?: () => number;
}

// Every contestant gets the identical instruction, so the comparison is fair.
const CONTESTANT_SYSTEM = "Complete the user's task as well as you can. Answer directly; do not mention which AI model you are.";

/** Runs one task through every model in parallel. Failures are recorded, never thrown. */
export async function runTask(client: ChatClient, task: Task, modelIds: string[], opts: RunOptions): Promise<ModelResponse[]> {
  const now = opts.now ?? (() => performance.now());

  return Promise.all(
    modelIds.map(async (modelId): Promise<ModelResponse> => {
      const model = getModel(modelId, opts.registry);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
      const started = now();
      try {
        const res = await client.chat.completions.create(
          {
            model: modelId,
            max_tokens: opts.maxOutputTokens,
            reasoning: REASONING, // no temperature: current Claude models reject it
            messages: [
              { role: "system", content: CONTESTANT_SYSTEM },
              { role: "user", content: task.prompt },
            ],
          },
          { signal: controller.signal },
        );
        // OpenRouter can report a provider failure inside a normal (200) reply.
        const failure = (res as { error?: { message?: string } }).error ?? (res.choices?.[0] as { error?: { message?: string } } | undefined)?.error;
        if (failure) throw new Error(failure.message ?? "Provider error");
        const latencyMs = Math.round(now() - started);
        const usage = { inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 };
        const text = res.choices[0]?.message?.content ?? "";
        return {
          taskId: task.id,
          modelId,
          text,
          latencyMs,
          ...usage,
          costUSD: callCostUSD(usage, model), // blank answers are still billed
          ...(text.trim() ? {} : { error: `Empty answer (finish_reason: ${res.choices[0]?.finish_reason ?? "none"})` }),
          ...(text.trim() && res.choices[0]?.finish_reason === "length" ? { cutOff: true } : {}),
        };
      } catch (err) {
        const aborted = controller.signal.aborted;
        return {
          taskId: task.id, modelId, text: "", latencyMs: Math.round(now() - started),
          inputTokens: 0, outputTokens: 0, costUSD: 0,
          unconfirmedUSD: unconfirmedCostUSD(err, aborted, worstCaseCostUSD(task.prompt.length, opts.maxOutputTokens, model)),
          error: aborted ? `Timed out after ${opts.timeoutMs / 1000}s` : err instanceof Error ? err.message : "Request failed",
        };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}
