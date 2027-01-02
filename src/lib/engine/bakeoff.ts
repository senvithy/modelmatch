/**
 * Orchestrates a full bake-off:
 *   tasks -> run every model -> blind-label answers -> judge panel -> store.
 * The browser only ever gets `publicView`, which hides which model wrote
 * which answer until the user has voted (or chooses to reveal).
 */
import { randomUUID } from "node:crypto";
import type { ChatClient } from "./llm";
import { assignLabels, redactIdentity } from "./blind";
import { classifyTask } from "./classify";
import { gradeTask } from "./grader";
import { runTask } from "./runner";
import { buildReport } from "./score";
import { LIMITS } from "./guardrails";
import type { BlindSlot, Grade, ModelResponse, Task, TaskType, Vote } from "./types";
import { getModel, type ModelInfo } from "@/lib/models/registry";

export interface Bakeoff {
  id: string;
  createdAt: string;
  ownerKey: string;
  tasks: Task[];
  modelIds: string[];
  graderIds: string[];
  slotsByTask: Record<string, BlindSlot[]>;
  responses: ModelResponse[];
  grades: Grade[];
  votes: Vote[];
  revealed: boolean;
  tasksPerMonth: number;
  cost: { contestantsUSD: number; judgesUSD: number; unconfirmedUSD?: number };
  errors: string[];
}

export interface BakeoffStore {
  save(b: Bakeoff): Promise<void>;
  get(id: string): Promise<Bakeoff | null>;
}

export function memoryBakeoffStore(): BakeoffStore {
  const m = new Map<string, Bakeoff>();
  return {
    async save(b) { m.set(b.id, structuredClone(b)); },
    async get(id) { const b = m.get(id); return b ? structuredClone(b) : null; },
  };
}

export async function createBakeoff(args: {
  client: ChatClient;
  ownerKey: string;
  prompts: { prompt: string; type?: TaskType }[];
  modelIds: string[];
  graderIds: string[];
  tasksPerMonth: number;
  registry?: ModelInfo[];
  id?: string;
  timeoutMs?: number;
}): Promise<Bakeoff> {
  const id = args.id ?? randomUUID();
  const tasks: Task[] = args.prompts.map((p, i) => ({ id: `t${i + 1}`, prompt: p.prompt.trim(), type: p.type ?? classifyTask(p.prompt) }));

  // Tasks run concurrently; within each task, models run concurrently too.
  const perTask = await Promise.all(
    tasks.map(async (task) => {
      const responses = await runTask(args.client, task, args.modelIds, { maxOutputTokens: LIMITS.maxOutputTokens, timeoutMs: args.timeoutMs ?? LIMITS.answerTimeoutMs, registry: args.registry });
      const graded = await gradeTask(args.client, task, responses, args.graderIds, { registry: args.registry, seed: id });
      return { task, responses, graded };
    }),
  );

  const responses = perTask.flatMap((p) => p.responses);
  return {
    id,
    createdAt: new Date().toISOString(),
    ownerKey: args.ownerKey,
    tasks,
    modelIds: args.modelIds,
    graderIds: args.graderIds,
    slotsByTask: Object.fromEntries(tasks.map((t) => [t.id, assignLabels(args.modelIds, `${id}:${t.id}:user`)])),
    responses,
    grades: perTask.flatMap((p) => p.graded.grades),
    votes: [],
    revealed: false,
    tasksPerMonth: args.tasksPerMonth,
    cost: {
      contestantsUSD: responses.reduce((s, r) => s + r.costUSD, 0),
      judgesUSD: perTask.reduce((s, p) => s + p.graded.graderCostUSD, 0),
      unconfirmedUSD: perTask.reduce((s, p) => s + p.graded.unconfirmedUSD + p.responses.reduce((t, r) => t + (r.unconfirmedUSD ?? 0), 0), 0),
    },
    // Kept generic: provider error text can name the model and break the blind test.
    errors: perTask.flatMap((p) => [...p.responses.filter((r) => r.error).map(() => `Task ${p.task.id.slice(1)}: one model didn't answer in time or returned an error.`), ...p.graded.errors]),
  };
}

/** Why answers failed or were cut short. For the server log only: it names models. */
export const answerProblems = (b: Bakeoff): string[] =>
  b.responses.filter((r) => r.error || r.cutOff).map((r) => `${r.taskId} ${r.modelId}: ${r.error ?? "cut off at the length limit"} (${(r.latencyMs / 1000).toFixed(1)}s, ${r.outputTokens} tokens)`);

export const totalCostUSD = (b: Bakeoff) => b.cost.contestantsUSD + b.cost.judgesUSD;

/** What a run counts for against the daily budget: known cost plus calls that may still be billed. */
export const budgetCostUSD = (b: Bakeoff) => totalCostUSD(b) + (b.cost.unconfirmedUSD ?? 0);

export class VoteError extends Error {}

export function recordVote(b: Bakeoff, vote: Vote): Bakeoff {
  if (b.revealed) throw new VoteError("Voting is closed once results are revealed.");
  const slots = b.slotsByTask[vote.taskId];
  if (!slots) throw new VoteError("Unknown task.");
  if (!slots.some((s) => s.label === vote.label)) throw new VoteError("Unknown answer label.");
  return { ...b, votes: [...b.votes.filter((v) => v.taskId !== vote.taskId), vote] };
}

export const reveal = (b: Bakeoff): Bakeoff => ({ ...b, revealed: true });

/** The only shape the browser ever sees. Model identities are absent until reveal. */
export function publicView(b: Bakeoff, registry?: ModelInfo[]) {
  return {
    id: b.id,
    createdAt: b.createdAt,
    revealed: b.revealed,
    votesCast: b.votes.length,
    tasks: b.tasks.map((t) => ({
      id: t.id,
      prompt: t.prompt,
      type: t.type,
      myVote: b.votes.find((v) => v.taskId === t.id)?.label ?? null,
      answers: b.slotsByTask[t.id].map((slot) => {
        const r = b.responses.find((x) => x.taskId === t.id && x.modelId === slot.modelId)!;
        return {
          label: slot.label,
          text: r.error ? "" : redactIdentity(r.text),
          failed: Boolean(r.error),
          ...(b.revealed
            ? {
                model: getModel(slot.modelId, registry).label,
                latencyMs: r.latencyMs,
                costUSD: r.costUSD,
                judgeScores: b.grades.filter((g) => g.taskId === t.id && g.modelId === slot.modelId).map((g) => ({ judge: getModel(g.graderId, registry).label, overall: g.overall, scores: g.scores, rationale: g.rationale })),
              }
            : {}),
        };
      }),
    })),
    report: b.revealed
      ? buildReport({ tasks: b.tasks, modelIds: b.modelIds, responses: b.responses, grades: b.grades, votes: b.votes, slotsByTask: b.slotsByTask, tasksPerMonth: b.tasksPerMonth, registry })
      : null,
    runCostUSD: b.revealed ? totalCostUSD(b) : null,
    warnings: b.errors,
  };
}
