/**
 * Keeps a free public demo from turning into a surprise bill.
 * Strategy: estimate worst-case cost BEFORE calling any model, reserve it
 * against today's budget, then settle with the real cost afterwards.
 */
import { worstCaseCostUSD } from "@/lib/models/cost";
import { getModel, type ModelInfo } from "@/lib/models/registry";

const DEFAULT_DAILY_BUDGET_USD = 10;

/**
 * Reads DAILY_BUDGET_USD the way a person might type it: "5", "$5", "5 USD".
 * Anything unreadable falls back to the default. It must never become NaN:
 * every "is this over the cap?" check against NaN is false, so there'd be no cap.
 */
export function parseDailyBudget(raw: string | undefined): number {
  const text = raw?.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  if (!text) return DEFAULT_DAILY_BUDGET_USD;
  const amount = text.match(/^(?:USD?)?\s*\$?\s*(\d+(?:\.\d+)?|\.\d+)\s*\$?\s*(?:USD)?$/i)?.[1];
  if (amount === undefined) {
    console.error(`[setup] DAILY_BUDGET_USD isn't a number, so the daily limit is $${DEFAULT_DAILY_BUDGET_USD}. Set it to digits only, such as 5.`);
    return DEFAULT_DAILY_BUDGET_USD;
  }
  return Number(amount);
}

export const LIMITS = {
  free: { maxTasks: 5, runsPerDay: 1 },
  byok: { maxTasks: 30, runsPerDay: 20 }, // user's own key: their bill, looser limits
  maxPromptChars: 6_000, // about 1,500 tokens per task
  // Both include the model's hidden thinking tokens, not just the visible answer.
  maxOutputTokens: 6_000,
  answerTimeoutMs: 120_000, // plus 45s for the judges; keep the total under maxDuration in api/bakeoffs/route.ts
  graderMaxOutputTokens: 3_000,
  dailyBudgetUSD: parseDailyBudget(process.env.DAILY_BUDGET_USD),
};

export class LimitError extends Error {
  constructor(message: string, readonly code: "too_many_tasks" | "prompt_too_long" | "daily_runs" | "budget_exhausted") {
    super(message);
  }
}

export function estimateWorstCaseUSD(prompts: string[], modelIds: string[], graderIds: string[], registry?: ModelInfo[]): number {
  let total = 0;
  for (const p of prompts) {
    for (const id of modelIds) total += worstCaseCostUSD(p.length, LIMITS.maxOutputTokens, getModel(id, registry));
    // A judge reads the task plus every answer.
    const judgeInputChars = p.length + modelIds.length * LIMITS.maxOutputTokens * 4;
    for (const g of graderIds) total += worstCaseCostUSD(judgeInputChars, LIMITS.graderMaxOutputTokens, getModel(g, registry));
  }
  return total;
}

/**
 * Shared counters. Each method is a single atomic step in the backing store,
 * so two visitors clicking at the same instant can't both squeeze under the cap.
 * Implementations: memory (local dev) and Redis (production, see store/redis.ts).
 */
export interface UsageStore {
  /** Atomically add `usd` to the day's spend; if that would exceed `capUSD`, undo it and return false. */
  reserveSpend(day: string, usd: number, capUSD: number): Promise<boolean>;
  /** Add a (possibly negative) correction to the day's spend. */
  adjustSpend(day: string, deltaUSD: number): Promise<void>;
  /** Increment and return this user's run count for the day. */
  incrRuns(userKey: string, day: string): Promise<number>;
  /** Give a run back when it failed through no fault of the user. */
  refundRun(userKey: string, day: string): Promise<void>;
  getSpend(day: string): Promise<number>;
}

export function memoryUsageStore(): UsageStore {
  const spend = new Map<string, number>();
  const runs = new Map<string, number>();
  return {
    async reserveSpend(day, usd, cap) {
      const next = (spend.get(day) ?? 0) + usd;
      if (next > cap) return false;
      spend.set(day, next);
      return true;
    },
    async adjustSpend(day, delta) { spend.set(day, (spend.get(day) ?? 0) + delta); },
    async incrRuns(user, day) {
      const k = `${user}|${day}`;
      const n = (runs.get(k) ?? 0) + 1;
      runs.set(k, n);
      return n;
    },
    async refundRun(user, day) {
      const k = `${user}|${day}`;
      runs.set(k, Math.max(0, (runs.get(k) ?? 0) - 1));
    },
    async getSpend(day) { return spend.get(day) ?? 0; },
  };
}

export const today = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * Validates a run and reserves its worst-case cost. Returns a `settle`
 * function to call with the actual cost once the run finishes.
 * BYO-key runs skip the shared budget (the user pays) but keep the size limits.
 */
export async function checkAndReserve(args: { store: UsageStore; userKey: string; byok: boolean; prompts: string[]; modelIds: string[]; graderIds: string[]; registry?: ModelInfo[]; day?: string }) {
  const tier = args.byok ? LIMITS.byok : LIMITS.free;
  const day = args.day ?? today();

  if (args.prompts.length > tier.maxTasks) throw new LimitError(`This plan allows up to ${tier.maxTasks} tasks per run.`, "too_many_tasks");
  const tooLong = args.prompts.findIndex((p) => p.length > LIMITS.maxPromptChars);
  if (tooLong >= 0) throw new LimitError(`Task ${tooLong + 1} is too long (max ${LIMITS.maxPromptChars.toLocaleString()} characters).`, "prompt_too_long");
  // Reserve money first, then count the run; undo the reservation if the run is refused.
  const reserved = args.byok ? 0 : estimateWorstCaseUSD(args.prompts, args.modelIds, args.graderIds, args.registry);
  if (!args.byok && !(await args.store.reserveSpend(day, reserved, LIMITS.dailyBudgetUSD))) {
    throw new LimitError("Today's free runs are used up. They reset at midnight UTC, or you can add your own API key now.", "budget_exhausted");
  }
  if ((await args.store.incrRuns(args.userKey, day)) > tier.runsPerDay) {
    if (!args.byok) await args.store.adjustSpend(day, -reserved);
    throw new LimitError(`You've used today's ${tier.runsPerDay === 1 ? "free run" : "runs"}. Come back tomorrow${args.byok ? "" : ", or add your own API key for more"}.`, "daily_runs");
  }

  return {
    reservedUSD: reserved,
    refundRun: () => args.store.refundRun(args.userKey, day),
    settle: async (actualUSD: number) => {
      if (!args.byok) await args.store.adjustSpend(day, actualUSD - reserved); // release the unused reservation
    },
  };
}
