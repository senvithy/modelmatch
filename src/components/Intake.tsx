"use client";

/**
 * Intake as a guided conversation. It's scripted on purpose: asking a model
 * to run the intake would cost money on every visit and add nothing a few
 * well-chosen questions can't do. AI spend is saved for the actual test.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { classifyTask } from "@/lib/engine/classify";
import { TASK_TYPE_LABELS, type TaskType } from "@/lib/engine/types";
import { beat, MorphText, Odometer, prefersReducedMotion, RingCheck } from "./Motion";

const USES: { type: TaskType; label: string; example: string }[] = [
  { type: "writing", label: "Writing emails and docs", example: "Rewrite this email to a client so it's firm but friendly: \"We still haven't received payment for the October invoice and need it by Friday.\"" },
  { type: "analysis", label: "Thinking through decisions", example: "I'm choosing between leasing a $45k car for $620/month over 4 years or financing it at 6.9% over 5 years. Compare the true cost of each and tell me which makes more sense if I drive 25,000 km a year." },
  { type: "coding", label: "Coding", example: "This Python function crashes with KeyError when the list is empty. Fix it and explain the bug:\n\ndef top_customer(orders):\n    totals = {}\n    for o in orders:\n        totals[o['customer']] = totals.get(o['customer'], 0) + o['amount']\n    return max(totals, key=totals.get)" },
  { type: "research", label: "Learning and research", example: "Explain how the mortgage stress test works in Canada to a first-time buyer, with one worked example." },
  { type: "summarization", label: "Summarizing", example: "Summarize this in 3 bullets for my manager: Q3 revenue grew 12% to $4.1M, driven by two enterprise deals. Churn rose from 3% to 4.5%, mostly small customers on the monthly plan. Hiring is paused until January. Marketing spend is up 20% with flat lead volume." },
  { type: "data_extraction", label: "Pulling data from documents", example: "Extract the vendor, invoice number, date, total and each line item into JSON:\n\nACME Supplies — Invoice #INV-20931 — Nov 14, 2026\n3 x Toner cartridge @ $89.00\n10 x Paper ream @ $7.50\nShipping $15.00\nTotal: $357.00" },
  { type: "brainstorming", label: "Brainstorming", example: "Give me 10 name ideas for a weekend coffee pop-up in a bike shop. Short, memorable, not puns on 'brew'." },
];

const VOLUMES = [
  { n: 20, label: "About 20" },
  { n: 100, label: "About 100" },
  { n: 300, label: "About 300" },
  { n: 1000, label: "1,000 or more" },
];

const FREE_MAX = 5;
const BYOK_MAX = 30;
type Step = "uses" | "tasks" | "volume" | "run";

export function Intake({ mock }: { mock: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("uses");
  const [uses, setUses] = useState<TaskType[]>([]);
  const [tasks, setTasks] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [volume, setVolume] = useState<number | null>(null);
  const [useOwnKey, setUseOwnKey] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const maxTasks = useOwnKey ? BYOK_MAX : FREE_MAX;
  const suggestions = (uses.length ? USES.filter((u) => uses.includes(u.type)) : USES).filter((u) => !tasks.includes(u.example));

  const interacted = useRef(false);
  useEffect(() => {
    // Follow the conversation as it grows, but don't jump on first load.
    if (!interacted.current) { interacted.current = true; return; }
    endRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
  }, [step, tasks.length, running, error]);
  useEffect(() => {
    if (!running || finished) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running, finished]);

  function addTask(text = draft) {
    const clean = text.trim();
    if (clean.length < 10 || tasks.length >= maxTasks) return;
    setTasks((t) => [...t, clean]);
    setDraft("");
  }

  async function run() {
    setError(null);
    setRunning(true);
    setFinished(false);
    setElapsed(0);
    try {
      const res = await fetch("/api/bakeoffs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tasks: tasks.map((prompt) => ({ prompt })), tasksPerMonth: volume ?? 100, ...(useOwnKey && apiKey ? { apiKey: apiKey.trim() } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The test couldn't start.");
      setFinished(true);
      await beat(800); // let the ring close into a check
      router.push(`/b/${data.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The test couldn't start.");
      setRunning(false);
    }
  }

  return (
    <section className="mx-auto mt-14 max-w-2xl" aria-label="Set up your test">
      <ol className="flex flex-col gap-6">
        <Bot>What do you mostly use AI for? Pick any that fit.</Bot>
        {step === "uses" ? (
          <li className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {USES.map((u) => (
                <button key={u.type} className="chip" aria-pressed={uses.includes(u.type)} onClick={() => setUses((s) => (s.includes(u.type) ? s.filter((x) => x !== u.type) : [...s, u.type]))}>
                  {u.label}
                </button>
              ))}
            </div>
            <div><button className="btn btn-primary" onClick={() => setStep("tasks")}>{uses.length ? "Next" : "Skip"}</button></div>
          </li>
        ) : (
          <You onEdit={() => setStep("uses")}>{uses.length ? USES.filter((u) => uses.includes(u.type)).map((u) => u.label).join(", ") : "A bit of everything"}</You>
        )}

        {step !== "uses" && (
          <Bot>
            Now paste real things you've asked an AI to do recently. Real tasks give a real answer, so use your own wording.
            <span className="mt-1 block text-[0.95rem] text-[var(--muted)]">Up to {maxTasks} tasks. Leave out anything private: your tasks are sent to the AI providers to be answered.</span>
          </Bot>
        )}

        {tasks.map((t, i) => (
          <You key={i} onRemove={step === "tasks" ? () => setTasks((ts) => ts.filter((_, k) => k !== i)) : undefined}>
            <span className="line-clamp-4 whitespace-pre-wrap">{t}</span>
            <span className="mt-2 block text-xs text-[var(--muted)]">Looks like: {TASK_TYPE_LABELS[classifyTask(t)].toLowerCase()}</span>
          </You>
        ))}

        {step === "tasks" && (
          <li className="flex flex-col gap-3">
            {tasks.length < maxTasks ? (
              <>
                <label htmlFor="task" className="sr-only">Task {tasks.length + 1}</label>
                <textarea
                  id="task"
                  rows={4}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addTask(); }}
                  placeholder={tasks.length ? "Another task…" : "e.g. Rewrite this paragraph so it sounds less formal: …"}
                  className="read w-full resize-y rounded-xl border border-[var(--rule)] p-4 text-base"
                  maxLength={6000}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn btn-quiet" disabled={draft.trim().length < 10} onClick={() => addTask()}>Add task</button>
                  {suggestions[0] && (
                    <button className="text-sm text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]" onClick={() => addTask(suggestions[0].example)}>
                      Out of ideas? Add an example {suggestions[0].label.toLowerCase()} task
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--muted)]">That's the maximum of {maxTasks}{useOwnKey ? "" : " for a free test. With your own key you can test up to 30"}.</p>
            )}
            {tasks.length > 0 && <div><button className="btn btn-primary" onClick={() => setStep("volume")}>Done adding tasks</button></div>}
          </li>
        )}

        {(step === "volume" || step === "run") && <Bot>Roughly how many tasks like these do you give AI in a month? We'll use it to estimate what each model would cost you.</Bot>}
        {step === "volume" && (
          <li className="flex flex-wrap gap-2">
            {VOLUMES.map((v) => (
              <button key={v.n} className="chip" aria-pressed={volume === v.n} onClick={() => { setVolume(v.n); setStep("run"); }}>{v.label}</button>
            ))}
          </li>
        )}
        {step === "run" && <You onEdit={running ? undefined : () => setStep("volume")}>{VOLUMES.find((v) => v.n === volume)?.label} a month</You>}

        {step === "run" && (
          <>
            <Bot>
              Ready. {tasks.length} {tasks.length === 1 ? "task goes" : "tasks go"} to 4 AI models. You'll see their answers with the names hidden and pick the better one each time. Then we reveal who wrote what.
            </Bot>
            <li className="flex flex-col gap-4">
              {!mock && (
                <details className="text-sm" open={useOwnKey} onToggle={(e) => setUseOwnKey((e.target as HTMLDetailsElement).open)}>
                  <summary className="cursor-pointer text-[var(--muted)] underline underline-offset-4">Use my own OpenRouter key (up to 30 tasks)</summary>
                  <label htmlFor="key" className="mt-3 block text-[var(--muted)]">Your key is used for this test only and is never stored.</label>
                  <input id="key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-or-…" className="mt-2 w-full rounded-lg border border-[var(--rule)] px-3 py-2 font-mono text-sm" />
                </details>
              )}
              {error && <p role="alert" className="rounded-lg border border-[var(--danger)] px-4 py-3 text-sm text-[var(--danger)]">{error}</p>}
              {running ? (
                <div className={`rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-5 ${finished ? "" : "edge-glow"}`}>
                  <div className="flex items-center gap-3 font-semibold">
                    <RingCheck state={finished ? "done" : "busy"} />
                    <span role="status"><MorphText text={finished ? "Your answers are ready" : "Running your test"} /></span>
                    {!finished && <span className="font-normal text-[var(--muted)]"><Odometer value={`${elapsed}s`} /></span>}
                  </div>
                  <p className="mt-2 text-sm text-[var(--muted)]">Four models are answering, names are being masked, and two AI judges from different companies are scoring every answer. This usually takes under a minute.</p>
                </div>
              ) : (
                <div>
                  <button className="btn btn-primary text-base" disabled={(useOwnKey && !apiKey.trim()) || (!useOwnKey && tasks.length > FREE_MAX)} onClick={run}>
                    Start the blind test
                  </button>
                </div>
              )}
            </li>
          </>
        )}
      </ol>
      <div ref={endRef} />
    </section>
  );
}

function Bot({ children }: { children: React.ReactNode }) {
  return (
    <li className="rise flex gap-3">
      <span aria-hidden className="mt-1.5 inline-block h-3 w-3 shrink-0 rounded-full border-2 border-[var(--lens)]" />
      <p className="read max-w-prose">{children}</p>
    </li>
  );
}

function You({ children, onEdit, onRemove }: { children: React.ReactNode; onEdit?: () => void; onRemove?: () => void }) {
  return (
    <li className="rise flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--ink)] px-4 py-3 text-[0.95rem] text-[var(--paper)]">
        {children}
        {(onEdit || onRemove) && (
          <button className="mt-2 block text-xs underline underline-offset-4 opacity-70 hover:opacity-100" onClick={onEdit ?? onRemove}>
            {onEdit ? "Change" : "Remove"}
          </button>
        )}
      </div>
    </li>
  );
}
