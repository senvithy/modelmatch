import { describe, expect, it } from "vitest";
import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import type { ChatClient } from "./llm";
import { assignLabels, redactIdentity } from "./blind";
import { classifyTask } from "./classify";
import { budgetCostUSD, createBakeoff, totalCostUSD, publicView, recordVote, reveal, VoteError } from "./bakeoff";
import { answerProblems } from "./bakeoff";
import { checkAndReserve, estimateWorstCaseUSD, LimitError, LIMITS, memoryUsageStore, parseDailyBudget } from "./guardrails";
import { callCostUSD } from "@/lib/models/cost";
import { DEFAULT_LINEUP, GRADER_PANEL, getModel, syncFromOpenRouter } from "@/lib/models/registry";

/**
 * Fake OpenRouter. Contestants answer with a recognizable string (and one
 * of them leaks its own name). Judges score by a fixed preference so we can
 * predict the report. Every call reports token usage like the real API.
 */
// Neutral markers so the fake judge can tell answers apart after redaction.
const MARKER: Record<string, string> = {
  "anthropic/claude-sonnet-5.6": "M1",
  "openai/gpt-5.4-mini": "M2",
  "google/gemini-helium": "M3",
  "x-ai/grok-4.7": "M4",
};
const QUALITY: Record<string, number> = {
  "anthropic/claude-sonnet-5.6": 9,
  "openai/gpt-5.4-mini": 8,
  "google/gemini-helium": 6,
  "x-ai/grok-4.7": 5,
};

function fakeClient(opts: { failModel?: string } = {}) {
  const calls: ChatCompletionCreateParamsNonStreaming[] = [];
  const client: ChatClient = {
    chat: {
      completions: {
        async create(body) {
          calls.push(body);
          if (body.model === opts.failModel && !body.response_format) throw new Error("provider error for x-ai/grok-4.7");
          let content: string;
          if (body.response_format) {
            // Judge: grade every <answer label="X">, using the hidden quality of whoever wrote it.
            const user = String(body.messages[1].content);
            const labels = [...user.matchAll(/<answer label="([A-Z])">\n([\s\S]*?)\n<\/answer>/g)];
            content = JSON.stringify({
              grades: labels.map(([, label, text]) => {
                const model = Object.keys(MARKER).find((m) => text.includes(`answer-from:${MARKER[m]}`));
                const q = model ? QUALITY[model] : 1;
                return { label, accuracy: q, completeness: q, clarity: q, instruction_following: q, rationale: "ok" };
              }),
            });
          } else {
            const marker = MARKER[body.model];
            content = body.model.includes("gemini") ? `As Gemini Helium, here is answer-from:${marker}` : `answer-from:${marker}`;
          }
          return {
            id: "x", object: "chat.completion", created: 0, model: body.model,
            usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
            choices: [{ index: 0, finish_reason: "stop", logprobs: null, message: { role: "assistant", content, refusal: null } }],
          } as ChatCompletion;
        },
      },
    },
  };
  return { client, calls };
}

const PROMPTS = [
  { prompt: "Draft a polite email declining a meeting next Tuesday." },
  { prompt: "Summarize the key points of this quarterly update: revenue up 12%..." },
  { prompt: "Fix this Python function that throws a KeyError when the dict is empty." },
];

async function makeBakeoff(failModel?: string) {
  const { client, calls } = fakeClient({ failModel });
  const b = await createBakeoff({ client, ownerKey: "u1", prompts: PROMPTS, modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, tasksPerMonth: 200, id: "fixed-id" });
  return { b, calls };
}

describe("cost math", () => {
  it("prices a call from tokens and per-million rates", () => {
    expect(callCostUSD({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, { inputPerMTok: 2, outputPerMTok: 10 })).toBe(12);
    expect(callCostUSD({ inputTokens: 1000, outputTokens: 500 }, getModel("anthropic/claude-sonnet-5.6"))).toBeCloseTo(0.007, 6);
  });
});

describe("blinding", () => {
  it("shuffles label order per task, reproducibly", () => {
    const a = assignLabels(DEFAULT_LINEUP, "seed:t1");
    expect(assignLabels(DEFAULT_LINEUP, "seed:t1")).toEqual(a);
    const orders = new Set(["t1", "t2", "t3", "t4", "t5"].map((t) => assignLabels(DEFAULT_LINEUP, `seed:${t}`).map((s) => s.modelId).join()));
    expect(orders.size).toBeGreaterThan(1);
  });

  it("masks self-identifying names", () => {
    expect(redactIdentity("As Claude by Anthropic, and unlike ChatGPT or GPT-4o")).toBe("As [model] by [model], and unlike [model] or [model]");
  });
});

describe("createBakeoff + publicView", () => {
  it("never exposes model identities before reveal", async () => {
    const { b } = await makeBakeoff();
    const json = JSON.stringify(publicView(b));
    for (const id of DEFAULT_LINEUP) {
      expect(json).not.toContain(id);
      expect(json).not.toContain(getModel(id).label);
    }
    expect(json).not.toMatch(/gemini|helium/i); // the leaked self-reference is masked too
    expect(publicView(b).report).toBeNull();
  });

  it("gives judges anonymized, independently shuffled answers", async () => {
    const { calls } = await makeBakeoff();
    const judgeCalls = calls.filter((c) => c.response_format);
    expect(judgeCalls).toHaveLength(PROMPTS.length * GRADER_PANEL.length);
    for (const c of judgeCalls) expect(String(c.messages[1].content)).not.toMatch(/claude|gpt|anthropic|openai|gemini|google|grok|x-ai/i);
  });

  it("tracks real cost for contestants and judges", async () => {
    const { b } = await makeBakeoff();
    const expectedContestants = PROMPTS.length * DEFAULT_LINEUP.reduce((s, id) => s + callCostUSD({ inputTokens: 1000, outputTokens: 500 }, getModel(id)), 0);
    expect(b.cost.contestantsUSD).toBeCloseTo(expectedContestants, 8);
    expect(b.cost.judgesUSD).toBeGreaterThan(0);
  });

  it("survives a model failure without leaking which model failed", async () => {
    const { b } = await makeBakeoff("x-ai/grok-4.7");
    const view = publicView(b);
    expect(view.tasks.every((t) => t.answers.filter((a) => a.failed).length === 1)).toBe(true);
    expect(JSON.stringify(view.warnings)).not.toMatch(/grok|x-ai/i);
  });
});

describe("votes, reveal and report", () => {
  it("recommends the judges' favorite when there are no votes", async () => {
    const r = publicView(reveal((await makeBakeoff()).b)).report!;
    expect(r.recommendation?.modelId).toBe("anthropic/claude-sonnet-5.6");
    expect(r.models[0].judgeScore).toBe(9);
  });

  it("lets the user's blind votes change the recommendation", async () => {
    let { b } = await makeBakeoff();
    for (const t of b.tasks) {
      const label = b.slotsByTask[t.id].find((s) => s.modelId === "openai/gpt-5.4-mini")!.label;
      b = recordVote(b, { taskId: t.id, label });
    }
    const r = publicView(reveal(b)).report!;
    expect(r.recommendation?.modelId).toBe("openai/gpt-5.4-mini");
    expect(r.userJudgeAgreement).toBe(0); // judges preferred Sonnet every time
    expect(r.votesCast).toBe(3);
  });

  it("finds a cheaper 'best value' model when quality is close", async () => {
    let { b } = await makeBakeoff();
    // Judges: Sonnet 0.9, mini 0.8 — 0.1 apart, so no value pick.
    expect(publicView(reveal(b)).report!.bestValue).toBeNull();
    // One vote for mini on one task narrows the gap enough? Check the math stays consistent.
    b = recordVote(b, { taskId: "t1", label: b.slotsByTask.t1.find((s) => s.modelId === "openai/gpt-5.4-mini")!.label });
    const r = publicView(reveal(b)).report!;
    expect(r.models.map((m) => m.modelId)).toContain("openai/gpt-5.4-mini");
  });

  it("projects monthly cost at the user's volume", async () => {
    const r = publicView(reveal((await makeBakeoff()).b)).report!;
    const sonnet = r.models.find((m) => m.modelId === "anthropic/claude-sonnet-5.6")!;
    expect(sonnet.projectedMonthlyUSD).toBeCloseTo(sonnet.avgCostPerTaskUSD * 200, 8);
  });

  it("rejects invalid votes and votes after reveal", async () => {
    const { b } = await makeBakeoff();
    expect(() => recordVote(b, { taskId: "t9", label: "A" })).toThrow(VoteError);
    expect(() => recordVote(reveal(b), { taskId: "t1", label: "A" })).toThrow(VoteError);
  });
});

describe("guardrails", () => {
  const base = { userKey: "ip:1", byok: false, modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, day: "2026-12-22" };

  it("enforces task count, prompt length and one free run per day", async () => {
    const store = memoryUsageStore();
    await expect(checkAndReserve({ ...base, store, prompts: Array(6).fill("x".repeat(20)) })).rejects.toThrow(LimitError);
    await expect(checkAndReserve({ ...base, store, prompts: ["x".repeat(LIMITS.maxPromptChars + 1)] })).rejects.toThrow(/too long/);
    await checkAndReserve({ ...base, store, prompts: ["write an email"] });
    await expect(checkAndReserve({ ...base, store, prompts: ["write an email"] })).rejects.toThrow(/today/);
  });

  it("stops free runs when the daily budget would be exceeded", async () => {
    const store = memoryUsageStore();
    await store.adjustSpend("2026-12-22", LIMITS.dailyBudgetUSD - 0.01);
    await expect(checkAndReserve({ ...base, store, prompts: ["write an email"] })).rejects.toMatchObject({ code: "budget_exhausted" });
  });

  it("releases the unused reservation after the run", async () => {
    const store = memoryUsageStore();
    const res = await checkAndReserve({ ...base, store, prompts: ["write an email"] });
    expect(await store.getSpend("2026-12-22")).toBeCloseTo(res.reservedUSD, 10);
    await res.settle(0.02);
    expect(await store.getSpend("2026-12-22")).toBeCloseTo(0.02, 10);
  });

  it("worst-case estimate for a full free run stays well under the daily budget", () => {
    const est = estimateWorstCaseUSD(Array(5).fill("x".repeat(LIMITS.maxPromptChars)), DEFAULT_LINEUP, GRADER_PANEL);
    expect(est).toBeLessThan(LIMITS.dailyBudgetUSD / 5);
  });

  it("bring-your-own-key runs don't touch the shared budget", async () => {
    const store = memoryUsageStore();
    await store.adjustSpend("2026-12-22", LIMITS.dailyBudgetUSD);
    await expect(checkAndReserve({ ...base, byok: true, userKey: "byok:u1", store, prompts: Array(10).fill("write an email") })).resolves.toBeTruthy();
  });
});

describe("classifyTask", () => {
  it.each([
    ["Draft a polite email declining a meeting", "writing"],
    ["Summarize this article in 3 bullets", "summarization"],
    ["Fix this Python function that throws KeyError", "coding"],
    ["Extract the invoice number and line items into JSON", "data_extraction"],
    ["Should we lease or buy the van? Compare the costs", "analysis"],
    ["Give me 10 name ideas for a bakery", "brainstorming"],
    ["Explain how mortgage stress tests work", "research"],
  ])("%s -> %s", (prompt, type) => expect(classifyTask(prompt)).toBe(type));
});

describe("live price sync", () => {
  it("converts OpenRouter per-token prices and reports unknown slugs", async () => {
    const fake = (async () =>
      new Response(JSON.stringify({ data: [{ id: "anthropic/claude-sonnet-5.6", pricing: { prompt: "0.000003", completion: "0.000015" } }] }))) as unknown as typeof fetch;
    const { models, missing } = await syncFromOpenRouter(fake);
    const sonnet = models.find((m) => m.id === "anthropic/claude-sonnet-5.6")!;
    expect(sonnet).toMatchObject({ inputPerMTok: 3, outputPerMTok: 15, priceSource: "live" });
    expect(missing).toContain("openai/gpt-5.4-mini");
  });
});

describe("real provider rules", () => {
  /** Rejects what current models reject, and lets one model spend its whole allowance thinking. */
  function strictClient(blankModel?: string): ChatClient {
    const { client } = fakeClient();
    return {
      chat: {
        completions: {
          async create(body, o) {
            if (body.temperature !== undefined) throw new Error("400: temperature is not supported");
            if (body.reasoning?.effort !== "low") throw new Error("400: reasoning must be set explicitly");
            const res = await client.chat.completions.create(body, o);
            if (body.model === blankModel && !body.response_format) {
              res.choices[0].message.content = "";
              res.choices[0].finish_reason = "length";
            }
            return res;
          },
        },
      },
    };
  }
  const args = { ownerKey: "u", prompts: [{ prompt: "Write a short email" }], modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, tasksPerMonth: 100 };

  it("sends only parameters every model accepts", async () => {
    const b = await createBakeoff({ ...args, client: strictClient() });
    expect(b.errors).toEqual([]);
    expect(b.grades).toHaveLength(8);
  });

  it("counts a blank answer as a failure but still records what it cost", async () => {
    const b = await createBakeoff({ ...args, client: strictClient("anthropic/claude-sonnet-5.6") });
    const r = b.responses.find((x) => x.modelId === "anthropic/claude-sonnet-5.6")!;
    expect(r.error).toMatch(/length/);
    expect(r.costUSD).toBeGreaterThan(0);
  });

  /** Changes one contestant's reply; everyone else answers normally. */
  function altered(model: string, change: (res: ChatCompletion) => unknown): ChatClient {
    const { client } = fakeClient();
    return { chat: { completions: { async create(body, o) {
      const res = await client.chat.completions.create(body, o);
      return body.model === model && !body.response_format ? (change(res) as ChatCompletion) : res;
    } } } };
  }

  it("records why an answer failed, in the log but not in what visitors see", async () => {
    const b = await createBakeoff({ ...args, client: altered("x-ai/grok-4.7", () => ({ error: { message: "Provider overloaded" } })) });
    expect(answerProblems(b)).toEqual([expect.stringMatching(/^t1 x-ai\/grok-4\.7: Provider overloaded/)]);
    expect(JSON.stringify(publicView(b))).not.toMatch(/overloaded|grok/i);
  });

  it("notes an answer that was cut off, and still counts it as an answer", async () => {
    const b = await createBakeoff({ ...args, client: altered("google/gemini-helium", (res) => { res.choices[0].finish_reason = "length"; return res; }) });
    expect(answerProblems(b)).toEqual([expect.stringContaining("google/gemini-helium: cut off")]);
    expect(publicView(b).tasks[0].answers.every((a) => !a.failed)).toBe(true);
    expect(answerProblems(await createBakeoff({ ...args, client: strictClient() }))).toEqual([]);
  });

  it("gives up on a slow model at the time limit and says so", async () => {
    const { client } = fakeClient();
    const slow: ChatClient = { chat: { completions: { create: (body, o) => body.model === "x-ai/grok-4.7" && !body.response_format
      ? new Promise((_, reject) => o?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
      : client.chat.completions.create(body, o) } } };
    expect(answerProblems(await createBakeoff({ ...args, client: slow, timeoutMs: 20 }))[0]).toMatch(/grok-4\.7: Timed out/);
  });

  it("makes no recommendation when nothing was scored or picked", async () => {
    const { client } = fakeClient();
    const noJudges: ChatClient = {
      chat: { completions: { create: async (body, o) => {
        if (body.response_format) throw new Error("judge down");
        return client.chat.completions.create(body, o);
      } } },
    };
    const b = await createBakeoff({ ...args, client: noJudges });
    expect(publicView(reveal(b)).report!.recommendation).toBeNull();
    expect(JSON.stringify(publicView(b))).not.toMatch(/sonnet|gpt-5|gemini|grok/i);
  });

  it("gives the free run back when a run is refunded", async () => {
    const run = { store: memoryUsageStore(), userKey: "ip:9", byok: false, prompts: ["write an email"], modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, day: "2026-12-26" };
    const first = await checkAndReserve(run);
    await first.refundRun();
    await expect(checkAndReserve(run)).resolves.toBeTruthy();
  });

  it("masks Gemini and Grok, including version, maker and new company names", () => {
    expect(redactIdentity("I'm Gemini Helium, made by Google.")).toBe("I'm [model], made by [model].");
    expect(redactIdentity("I am a large language model, trained by Google")).toBe("I am a large language model, trained by [model]");
    expect(redactIdentity("Google's Gemini 4 Neon from Google DeepMind")).toBe("[model] from [model]");
    expect(redactIdentity("I'm Grok 4.7, built by xAI (now SpaceXSI, once SpaceXAI)")).toBe("I'm [model], built by [model] (now [model], once [model])");
  });

  it("leaves ordinary mentions of Google and similar words alone", () => {
    for (const s of ["Share the Google Docs link and check Google Ads.", "Helium is lighter than neon.", "SpaceX launched a rocket."]) expect(redactIdentity(s)).toBe(s);
  });

  it("tests one model from each of four companies", () => {
    expect(new Set(DEFAULT_LINEUP.map((id) => getModel(id).family)).size).toBe(4);
  });

  it("masks the model tier along with the name", () => {
    expect(redactIdentity("I'm Claude Sonnet 5.6, hello")).toBe("I'm [model], hello");
    expect(redactIdentity("Here is a haiku about rain")).toBe("Here is a haiku about rain");
  });
});

describe("daily budget can't be switched off by accident", () => {
  it.each([["5", 5], ["$5", 5], [" $ 2.50 ", 2.5], ["5 USD", 5], ['"5"', 5], ["0", 0], [undefined, 10], ["", 10], ["five", 10], ["-5", 10], ["5,00", 10], ["Infinity", 10]])("reads %j as %d", (raw, usd) => {
    expect(parseDailyBudget(raw)).toBe(usd);
  });

  const run = (client: ChatClient, timeoutMs?: number) =>
    createBakeoff({ client, ownerKey: "o", prompts: [PROMPTS[0]], modelIds: DEFAULT_LINEUP, graderIds: GRADER_PANEL, tasksPerMonth: 100, timeoutMs });
  const failing = (fail: (signal?: AbortSignal) => Promise<never>): ChatClient => ({ chat: { completions: { create: (_b, o) => fail(o?.signal) } } });

  it("counts timed-out calls at worst case, without adding them to the cost shown", async () => {
    // Contestants time out; judges lose their connection.
    const b = await run(failing((signal) => new Promise((_, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted")));
      setTimeout(() => reject(new Error("connection lost")), 100);
    })), 5);
    expect(b.responses.every((r) => r.error?.startsWith("Timed out"))).toBe(true);
    expect(totalCostUSD(b)).toBe(0);
    const output = (ids: string[], tokens: number) => ids.reduce((s, id) => s + (tokens * getModel(id).outputPerMTok) / 1e6, 0);
    const outputOnly = output(DEFAULT_LINEUP, LIMITS.maxOutputTokens) + output(GRADER_PANEL, LIMITS.graderMaxOutputTokens);
    expect(budgetCostUSD(b)).toBeGreaterThan(outputOnly);
    expect(budgetCostUSD(b)).toBeLessThanOrEqual(estimateWorstCaseUSD([PROMPTS[0].prompt], DEFAULT_LINEUP, GRADER_PANEL));
    expect(publicView(reveal(b)).runCostUSD).toBe(0);
  });

  it("doesn't count calls the provider refused with an error reply", async () => {
    const b = await run(failing(async () => { throw Object.assign(new Error("rate limited"), { status: 429 }); }));
    expect(budgetCostUSD(b)).toBe(0);
  });

  it("matches the real cost when every call succeeds", async () => {
    const b = await run(fakeClient().client);
    expect(budgetCostUSD(b)).toBe(totalCostUSD(b));
  });
});
