import { NextResponse } from "next/server";
import { z } from "zod";
import { answerProblems, budgetCostUSD, createBakeoff, publicView, totalCostUSD } from "@/lib/engine/bakeoff";
import { checkAndReserve, LimitError } from "@/lib/engine/guardrails";
import { openRouterClient } from "@/lib/engine/llm";
import { isMockMode, mockClient } from "@/lib/engine/mock";
import { TASK_TYPES } from "@/lib/engine/types";
import { DEFAULT_LINEUP, GRADER_PANEL } from "@/lib/models/registry";
import { api, clientIp, getRegistry, state, visitorId } from "@/lib/server";

export const runtime = "nodejs";
export const maxDuration = 300;

const body = z.object({
  tasks: z.array(z.object({ prompt: z.string().trim().min(10, "Each task needs at least 10 characters"), type: z.enum(TASK_TYPES).optional() })).min(1).max(30),
  tasksPerMonth: z.number().int().min(1).max(100_000).default(100),
  models: z.array(z.string()).min(2).max(4).optional(), // only honored with your own key
  apiKey: z.string().regex(/^sk-or-[\w-]{20,}$/, "That doesn't look like an OpenRouter key").optional(),
});

export const POST = api(async (req: Request) => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const { tasks, tasksPerMonth, apiKey } = parsed.data;

  const mock = isMockMode();
  const byok = Boolean(apiKey) && !mock;
  const serverKey = process.env.OPENROUTER_API_KEY;
  if (!mock && !byok && !serverKey) return NextResponse.json({ error: "Free runs aren't enabled on this server. Add your own OpenRouter key to run a bake-off." }, { status: 503 });

  const registry = await getRegistry();
  const usable = registry.filter((m) => !state.missing.includes(m.id)).map((m) => m.id);
  const modelIds = byok && parsed.data.models ? parsed.data.models : DEFAULT_LINEUP;
  const unknown = modelIds.filter((id) => !usable.includes(id));
  if (unknown.length) return NextResponse.json({ error: `Unavailable model(s): ${unknown.join(", ")}` }, { status: 400 });

  const owner = await visitorId();
  const ip = await clientIp();

  let reservation;
  try {
    reservation = await checkAndReserve({ store: state.usage, userKey: mock ? `mock:${owner}:${Date.now()}` : byok ? `byok:${owner}` : `ip:${ip}`, byok, prompts: tasks.map((t) => t.prompt), modelIds, graderIds: GRADER_PANEL, registry });
  } catch (err) {
    if (err instanceof LimitError) return NextResponse.json({ error: err.message, code: err.code }, { status: 429 });
    throw err;
  }

  // If the run crashes before we know its cost, keep the whole reservation.
  let spent = reservation.reservedUSD;
  try {
    // The user's key is used for this request only. It is never stored or logged.
    const bakeoff = await createBakeoff({ client: mock ? mockClient() : openRouterClient(apiKey ?? serverKey!), ownerKey: owner, prompts: tasks, modelIds, graderIds: GRADER_PANEL, tasksPerMonth, registry });
    spent = budgetCostUSD(bakeoff);
    const problems = answerProblems(bakeoff);
    if (problems.length) console.warn("[answers]", bakeoff.id, problems.join("; "));
    if (bakeoff.responses.every((r) => r.error)) {
      console.error("[bakeoff] every model failed:", [...new Set(bakeoff.responses.map((r) => `${r.modelId}: ${r.error}`))].join("; "));
      await reservation.refundRun();
      return NextResponse.json({ error: "None of the AI models answered. This didn't use up your free run, so please try again in a few minutes." }, { status: 502 });
    }
    await state.bakeoffs.save(bakeoff);
    console.info("[bakeoff]", JSON.stringify({ id: bakeoff.id, byok, tasks: tasks.length, costUSD: Number(totalCostUSD(bakeoff).toFixed(4)), budgetUSD: Number(spent.toFixed(4)), errors: bakeoff.errors.length }));
    return NextResponse.json(publicView(bakeoff, registry), { status: 201 });
  } catch (err) {
    console.error("[bakeoff] failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The bake-off failed to run. Please try again." }, { status: 502 });
  } finally {
    await reservation.settle(spent);
  }
});
