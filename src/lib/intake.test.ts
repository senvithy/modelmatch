import { describe, expect, it } from "vitest";
import { buildHandoffPrompt, planAdd, splitTasks } from "./intake";
import { LIMITS } from "./engine/guardrails";
import { MAX_TASK_CHARS } from "./intake";

describe("splitTasks", () => {
  it("splits the format the prompt asks for, dropping chatter and the outer code block", () => {
    const reply = "Sure! Here you go:\n\n```\n[TASK 1]\nWrite an email to Dana.\n\nKeep it short.\n[TASK 2]\nSummarize these notes: a, b, c\n[END]\n```\nLet me know if you want more!";
    expect(splitTasks(reply)).toEqual(["Write an email to Dana.\n\nKeep it short.", "Summarize these notes: a, b, c"]);
  });

  it("handles the ways AIs drift from the format", () => {
    expect(splitTasks("**Task 1:**\nWrite a poem\n\n### Task 2\nFix this bug")).toEqual(["Write a poem", "Fix this bug"]);
    expect(splitTasks("[Task 1] Write a poem\r\n[Task 2] Fix this bug")).toEqual(["Write a poem", "Fix this bug"]);
    expect(splitTasks("```text\n[TASK 1]\nWrite a poem\n```")).toEqual(["Write a poem"]);
  });

  it("keeps code blocks that belong to a task", () => {
    const code = "Fix this:\n```python\nprint(1\n```";
    expect(splitTasks(`[TASK 1]\n${code}\n[TASK 2]\nWrite a poem\n[END]`)).toEqual([code, "Write a poem"]);
    expect(splitTasks(`[TASK 1]\n${code}`)).toEqual([code]);
  });

  it("leaves an ordinary task alone, even if it mentions tasks", () => {
    const t = "Turn this into a plan:\nTask 1 is to call Sam\nTask 2 is to book a room";
    expect(splitTasks(t)).toEqual([t]);
    expect(splitTasks("  ")).toEqual([]);
  });

  it("reads back the prompt's own example format", () => {
    expect(splitTasks(buildHandoffPrompt({ uses: [], count: 5 }))).toEqual(["(the first task)", "(the second task)"]);
  });
});

describe("planAdd", () => {
  it("adds what fits and says what was left out", () => {
    const found = ["a", "b", "c"].map((x) => `Write an email ${x}`);
    expect(planAdd(found, [], 5)).toEqual({ add: found, notice: null });
    const r = planAdd(found, ["one existing task"], 3);
    expect(r.add).toHaveLength(2);
    expect(r.notice).toMatch(/last one was left out/);
  });

  it("refuses tasks that are too long, repeated or too short", () => {
    expect(planAdd(["x".repeat(MAX_TASK_CHARS + 1)], [], 5)).toMatchObject({ add: [], notice: expect.stringMatching(/over 6,000/) });
    expect(planAdd(["Write an email"], ["Write an email"], 5).add).toEqual([]);
    expect(MAX_TASK_CHARS).toBe(LIMITS.maxPromptChars);
  });
});

describe("buildHandoffPrompt", () => {
  it("includes what the visitor said they use AI for", () => {
    const p = buildHandoffPrompt({ uses: ["Coding", "Planning lessons"], count: 5 });
    expect(p).toContain("5 real tasks");
    expect(p).toContain("Coding; Planning lessons");
    expect(buildHandoffPrompt({ uses: [], count: 1 })).not.toContain("[TASK 2]");
  });
});
