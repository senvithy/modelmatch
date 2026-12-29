/**
 * Turns raw answers, judge grades and blind votes into a recommendation.
 *
 * Per task, each model gets a quality score in [0, 1]:
 *   - judges only:      mean judge "overall" / 10
 *   - with a user vote: 50% judges + 50% user (1 if the user picked it, else 0)
 * The user's own blind preference counts as much as the judges, because the
 * question is "which AI is best for YOU", not "which wins a benchmark".
 */
import { TASK_TYPES, type Grade, type ModelResponse, type Task, type TaskType, type Vote, type BlindSlot } from "./types";
import { monthlyCostUSD } from "@/lib/models/cost";
import { getModel, type ModelInfo } from "@/lib/models/registry";

export interface ReportInput {
  tasks: Task[];
  modelIds: string[];
  responses: ModelResponse[];
  grades: Grade[];
  votes: Vote[];
  slotsByTask: Record<string, BlindSlot[]>;
  tasksPerMonth: number;
  registry?: ModelInfo[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r = (n: number, dp = 3) => Math.round(n * 10 ** dp) / 10 ** dp;

export function buildReport(input: ReportInput) {
  const { tasks, modelIds, responses, grades, votes, slotsByTask } = input;
  const votedModel = new Map<string, string>(); // taskId -> modelId
  for (const v of votes) {
    const slot = slotsByTask[v.taskId]?.find((s) => s.label === v.label);
    if (slot) votedModel.set(v.taskId, slot.modelId);
  }

  const quality = (taskId: string, modelId: string) => {
    const judge = mean(grades.filter((g) => g.taskId === taskId && g.modelId === modelId).map((g) => g.overall)) / 10;
    const user = votedModel.get(taskId);
    return user === undefined ? judge : 0.5 * judge + 0.5 * (user === modelId ? 1 : 0);
  };

  // ---- Per model, overall ----
  const models = modelIds.map((id) => {
    const info = getModel(id, input.registry);
    const mine = responses.filter((x) => x.modelId === id);
    const ok = mine.filter((x) => !x.error);
    const avgCost = mean(ok.map((x) => x.costUSD));
    return {
      modelId: id,
      label: info.label,
      family: info.family,
      quality: r(mean(tasks.map((t) => quality(t.id, id)))),
      judgeScore: r(mean(grades.filter((g) => g.modelId === id).map((g) => g.overall)), 1),
      userWins: [...votedModel.values()].filter((m) => m === id).length,
      avgLatencyMs: Math.round(mean(ok.map((x) => x.latencyMs))),
      avgCostPerTaskUSD: avgCost,
      projectedMonthlyUSD: monthlyCostUSD(avgCost, input.tasksPerMonth),
      failures: mine.length - ok.length,
    };
  });
  const ranked = [...models].sort((a, b) => b.quality - a.quality);
  const best = ranked[0];

  // Best value: cheapest model within 5 quality points (0.05) of the best.
  const value = [...models].filter((m) => best && m.quality >= best.quality - 0.05).sort((a, b) => a.avgCostPerTaskUSD - b.avgCostPerTaskUSD)[0];

  // ---- Per task type ----
  const byType = TASK_TYPES.map((type: TaskType) => {
    const ts = tasks.filter((t) => t.type === type);
    if (!ts.length) return null;
    const scores = modelIds
      .map((id) => ({ modelId: id, label: getModel(id, input.registry).label, quality: r(mean(ts.map((t) => quality(t.id, id)))) }))
      .sort((a, b) => b.quality - a.quality);
    const margin = scores.length > 1 ? scores[0].quality - scores[1].quality : 1;
    return { type, taskCount: ts.length, winner: scores[0], margin: r(margin), decisive: margin >= 0.05, scores };
  }).filter((x): x is NonNullable<typeof x> => x !== null);

  // ---- Do the user's blind picks agree with the judges? ----
  let agree = 0;
  for (const [taskId, picked] of votedModel) {
    const judgeTop = modelIds
      .map((id) => ({ id, s: mean(grades.filter((g) => g.taskId === taskId && g.modelId === id).map((g) => g.overall)) }))
      .sort((a, b) => b.s - a.s)[0]?.id;
    if (judgeTop === picked) agree++;
  }

  // ---- How much do the judges disagree with each other? ----
  const spreads: number[] = [];
  for (const t of tasks)
    for (const id of modelIds) {
      const gs = grades.filter((g) => g.taskId === t.id && g.modelId === id).map((g) => g.overall);
      if (gs.length > 1) spreads.push(Math.max(...gs) - Math.min(...gs));
    }

  return {
    recommendation: best && best.quality > 0 ? { modelId: best.modelId, label: best.label } : null,
    bestValue: value && best && value.modelId !== best.modelId ? { modelId: value.modelId, label: value.label, savesPerMonthUSD: best.projectedMonthlyUSD - value.projectedMonthlyUSD } : null,
    models: ranked,
    byType,
    votesCast: votedModel.size,
    tasksTotal: tasks.length,
    userJudgeAgreement: votedModel.size ? r(agree / votedModel.size, 2) : null,
    judgeDisagreement: { avgSpread: r(mean(spreads), 2), highDisagreementPairs: spreads.filter((s) => s >= 3).length },
    tasksPerMonth: input.tasksPerMonth,
  };
}

export type Report = ReturnType<typeof buildReport>;
