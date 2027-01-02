/**
 * LLM-as-judge, with the known biases handled explicitly:
 *  - Self-preference: a panel of judges from different model families; scores averaged.
 *  - Position bias: each judge sees the answers in its own random order.
 *  - Name bias: answers are anonymized and self-identifying text is masked.
 *  - Length bias: the rubric tells judges not to reward length.
 * Judge disagreement is measured and surfaced instead of hidden.
 */
import { z } from "zod";
import { REASONING, type ChatClient } from "./llm";
import { LIMITS } from "./guardrails";
import { assignLabels, redactIdentity } from "./blind";
import { CRITERIA, type Grade, type ModelResponse, type Task } from "./types";
import { callCostUSD, unconfirmedCostUSD, worstCaseCostUSD } from "@/lib/models/cost";
import { getModel, type ModelInfo } from "@/lib/models/registry";

const RUBRIC = `Score each answer from 1 to 10 on:
- accuracy: factually and logically correct; no invented facts
- completeness: covers everything the task asked for
- clarity: easy to read and use as-is
- instruction_following: respects the requested format, length, tone and constraints
Rules: judge each answer on its own merits. Do NOT reward length; a short answer that fully does the job beats a long one. An empty or failed answer scores 1 on everything. Give a one-sentence rationale per answer.`;

const gradeSchema = z.object({
  grades: z.array(
    z.object({
      label: z.string(),
      accuracy: z.number().min(1).max(10),
      completeness: z.number().min(1).max(10),
      clarity: z.number().min(1).max(10),
      instruction_following: z.number().min(1).max(10),
      rationale: z.string(),
    }),
  ),
});

const RESPONSE_FORMAT = {
  type: "json_schema" as const,
  json_schema: {
    name: "grades",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["grades"],
      properties: {
        grades: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["label", ...CRITERIA, "rationale"],
            properties: {
              label: { type: "string" },
              ...Object.fromEntries(CRITERIA.map((c) => [c, { type: "number" }])),
              rationale: { type: "string" },
            },
          },
        },
      },
    },
  },
};

export interface GradeTaskResult {
  grades: Grade[];
  graderCostUSD: number;
  unconfirmedUSD: number; // the most that failed judge calls may still be billed
  errors: string[];
}

export async function gradeTask(client: ChatClient, task: Task, responses: ModelResponse[], graderIds: string[], opts: { registry?: ModelInfo[]; seed: string; timeoutMs?: number }): Promise<GradeTaskResult> {
  const out: GradeTaskResult = { grades: [], graderCostUSD: 0, unconfirmedUSD: 0, errors: [] };

  await Promise.all(
    graderIds.map(async (graderId) => {
      const slots = assignLabels(responses.map((r) => r.modelId), `${opts.seed}:${task.id}:${graderId}`);
      const byModel = new Map(responses.map((r) => [r.modelId, r]));
      const answers = slots
        .map((s) => {
          const r = byModel.get(s.modelId)!;
          return `<answer label="${s.label}">\n${r.error ? "[NO ANSWER — the model failed]" : redactIdentity(r.text)}\n</answer>`;
        })
        .join("\n\n");

      const question = `<task>\n${task.prompt}\n</task>\n\n${answers}\n\nGrade every answer label: ${slots.map((s) => s.label).join(", ")}.`;
      let costKnown = false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 45_000);
      try {
        const res = await client.chat.completions.create({
          model: graderId,
          reasoning: REASONING,
          max_tokens: LIMITS.graderMaxOutputTokens,
          response_format: RESPONSE_FORMAT,
          messages: [
            { role: "system", content: `You are an impartial expert evaluator.\n${RUBRIC}\nReturn JSON only.` },
            { role: "user", content: question },
          ],
        }, { signal: controller.signal });
        out.graderCostUSD += callCostUSD({ inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 }, getModel(graderId, opts.registry));
        costKnown = true;

        const parsed = gradeSchema.safeParse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
        if (!parsed.success) throw new Error("Judge returned an invalid format");
        for (const g of parsed.data.grades) {
          const slot = slots.find((s) => s.label === g.label.trim().toUpperCase());
          if (!slot) continue; // judge invented a label: ignore it
          const scores = { accuracy: clamp(g.accuracy), completeness: clamp(g.completeness), clarity: clamp(g.clarity), instruction_following: clamp(g.instruction_following) };
          out.grades.push({
            taskId: task.id, modelId: slot.modelId, graderId, scores,
            overall: round1(CRITERIA.reduce((s, c) => s + scores[c], 0) / CRITERIA.length),
            rationale: redactIdentity(g.rationale),
          });
        }
      } catch (err) {
        // An unreadable reply was already priced above; only a lost one is a guess.
        if (!costKnown) out.unconfirmedUSD += unconfirmedCostUSD(err, controller.signal.aborted, worstCaseCostUSD(question.length, LIMITS.graderMaxOutputTokens, getModel(graderId, opts.registry)));
        console.warn("[judge]", graderId, err instanceof Error ? err.message : err);
        out.errors.push(`Task ${task.id.slice(1)}: one judge couldn't score the answers.`);
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return out;
}

const clamp = (n: number) => Math.min(10, Math.max(1, Math.round(n)));
const round1 = (n: number) => Math.round(n * 10) / 10;
