import type { ModelInfo } from "./registry";

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Exact cost of one call in USD, from token counts and per-million prices. */
export function callCostUSD(usage: Usage, model: Pick<ModelInfo, "inputPerMTok" | "outputPerMTok">): number {
  return (usage.inputTokens * model.inputPerMTok + usage.outputTokens * model.outputPerMTok) / 1_000_000;
}

/**
 * Rough token count before we've called anything, for budget checks.
 * ~4 characters per token is the standard rule of thumb for English.
 * We round UP so the budget guard errs on the side of caution.
 */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4) + 8;

/** Worst-case cost of one call if the model uses its full output allowance. */
export function worstCaseCostUSD(promptChars: number, maxOutputTokens: number, model: Pick<ModelInfo, "inputPerMTok" | "outputPerMTok">): number {
  return callCostUSD({ inputTokens: Math.ceil(promptChars / 4) + 200, outputTokens: maxOutputTokens }, model);
}

/**
 * What to hold against the daily budget when a call fails. An HTTP error reply
 * isn't billed. A timeout or dropped connection might be: the model may have
 * finished its answer after we stopped waiting, so assume the worst case.
 */
export function unconfirmedCostUSD(err: unknown, timedOut: boolean, worstCaseUSD: number): number {
  const gotErrorReply = typeof (err as { status?: unknown } | null)?.status === "number";
  return timedOut || !gotErrorReply ? worstCaseUSD : 0;
}

/** What a user would spend per month at their own volume. */
export function monthlyCostUSD(avgCostPerTask: number, tasksPerMonth: number): number {
  return avgCostPerTask * tasksPerMonth;
}

export function formatUSD(n: number): string {
  if (n === 0) return "$0";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}
