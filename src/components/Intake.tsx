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
import { buildHandoffPrompt, MIN_TASK_CHARS, planAdd, splitTasks } from "@/lib/intake";
import { readJson } from "@/lib/readJson";
import { beat, CopyIcon, MorphText, Odometer, prefersReducedMotion, RingCheck } from "./Motion";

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
  const [otherUse, setOtherUse] = useState("");
  const [tasks, setTasks] = useState<string[]>([]);
  const [batchStart, setBatchStart] = useState(0); // tasks added together arrive one after another
  const [notice, setNotice] = useState<string | null>(null);
  const [askingAI, setAskingAI] = useState(false);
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

  const useLabels = [...USES.filter((u) => uses.includes(u.type)).map((u) => u.label), ...(otherUse.trim() ? [otherUse.trim()] : [])];
  const found = splitTasks(draft);

  const interacted = useRef(false);
  useEffect(() => {
    // Follow the conversation as it grows, but don't jump on first load.
    if (!interacted.current) { interacted.current = true; return; }
    // If the conversation got shorter and its end is now above the screen, bring it to the middle.
    const end = endRef.current;
    const above = end ? end.getBoundingClientRect().top < 160 : false;
    end?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: above ? "center" : "nearest" });
  }, [step, tasks.length, running, error]);
  useEffect(() => {
    if (!running || finished) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running, finished]);

  function addTask(text = draft) {
    const { add, notice } = planAdd(splitTasks(text), tasks, maxTasks);
    setNotice(notice);
    if (!add.length) return; // keep the text so it can be fixed
    setBatchStart(tasks.length);
    setTasks([...tasks, ...add]);
    setDraft("");
    setAskingAI(false);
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
      const data = await readJson(res);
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
        <Bot>What do you mostly use AI for? Pick any that fit, or type your own.</Bot>
        {step === "uses" ? (
          <li className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {USES.map((u) => (
                <button key={u.type} className="chip" aria-pressed={uses.includes(u.type)} onClick={() => setUses((s) => (s.includes(u.type) ? s.filter((x) => x !== u.type) : [...s, u.type]))}>
                  {u.label}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="other-use" className="block text-sm text-[var(--muted)]">Something else</label>
              <input
                id="other-use"
                value={otherUse}
                onChange={(e) => setOtherUse(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) setStep("tasks"); }}
                placeholder="e.g. planning lessons for my grade 4 class"
                maxLength={120}
                className="read mt-1.5 w-full rounded-xl border border-[var(--rule)] px-4 py-2.5 text-base"
              />
            </div>
            <div><button className="btn btn-primary" onClick={() => setStep("tasks")}><MorphText text={useLabels.length ? "Next" : "Skip"} /></button></div>
          </li>
        ) : (
          <You onEdit={() => setStep("uses")}><span className="break-words">{useLabels.length ? useLabels.join(", ") : "A bit of everything"}</span></You>
        )}

        {step !== "uses" && (
          <Bot>
            Now paste real things you've asked an AI to do recently, in your own wording. Or let the AI you already use pick them for you.
            <span className="mt-1 block text-[0.95rem] text-[var(--muted)]">Up to {maxTasks} tasks. Leave out anything private: your tasks are sent to the AI providers to be answered.</span>
          </Bot>
        )}

        {tasks.map((t, i) => (
          <You key={i} order={Math.max(0, i - batchStart)} onRemove={step === "tasks" ? () => { setTasks((ts) => ts.filter((_, k) => k !== i)); setNotice(null); } : undefined}>
            <span className="line-clamp-4 whitespace-pre-wrap">{t}</span>
            <span className="mt-2 block text-xs opacity-70">Looks like: {TASK_TYPE_LABELS[classifyTask(t)].toLowerCase()}</span>
          </You>
        ))}

        {step === "tasks" && (
          <li className="flex flex-col gap-3">
            {tasks.length < maxTasks ? (
              <>
                <div className="flex flex-wrap gap-2">
                  <button className="chip" aria-pressed={!askingAI} onClick={() => setAskingAI(false)}>Paste my own</button>
                  <button className="chip" aria-pressed={askingAI} aria-expanded={askingAI} onClick={() => setAskingAI(true)}>Ask my AI for them</button>
                </div>
                {askingAI && <AskYourAI prompt={buildHandoffPrompt({ uses: useLabels, count: Math.min(5, maxTasks - tasks.length) })} />}
                <label htmlFor="task" className="sr-only">{askingAI ? "Your AI's reply" : `Task ${tasks.length + 1}`}</label>
                <textarea
                  id="task"
                  rows={4}
                  value={draft}
                  onChange={(e) => { setDraft(e.target.value); setNotice(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addTask(); }}
                  placeholder={askingAI ? "Paste your AI's whole reply here…" : tasks.length ? "Another task…" : "e.g. Rewrite this paragraph so it sounds less formal: …"}
                  className="read w-full resize-y rounded-xl border border-[var(--rule)] p-4 text-base"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button className="btn btn-quiet" disabled={draft.trim().length < MIN_TASK_CHARS} onClick={() => addTask()}><MorphText text={found.length > 1 ? `Add ${found.length} tasks` : "Add task"} /></button>
                  {!askingAI && suggestions[0] && (
                    <button className="text-sm text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]" onClick={() => addTask(suggestions[0].example)}>
                      Out of ideas? Add an example {suggestions[0].label.toLowerCase()} task
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--muted)]">That's the maximum of {maxTasks}{useOwnKey ? "" : " for a free test. With your own key you can test up to 30"}.</p>
            )}
            {notice && <p role="status" className="text-sm text-[var(--danger)]">{notice}</p>}
            {tasks.length > 0 && <div><button className="btn btn-primary" onClick={() => { setNotice(null); setStep("volume"); }}>Done adding tasks</button></div>}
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
              Ready. {tasks.length} {tasks.length === 1 ? "task goes" : "tasks go"} to Claude, GPT, Gemini and Grok. You'll see their answers with the names hidden and pick the best one each time. Then we reveal who wrote what.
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
                  <p className="mt-2 text-sm text-[var(--muted)]">Four models from four companies are answering, names are being masked, and two AI judges from different companies are scoring every answer. This usually takes under a minute.</p>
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

/** The prompt a visitor takes to their own AI, with the way back. */
function AskYourAI({ prompt }: { prompt: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const box = useRef<HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setState("copied");
      setTimeout(() => setState((s) => (s === "copied" ? "idle" : s)), 2500);
    } catch {
      // Some in-app browsers block copying: select it so one tap finishes the job.
      box.current?.focus();
      box.current?.select();
      setState("manual");
    }
  }

  return (
    <div className="rise rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-5">
      <ol className="read list-decimal space-y-1 pl-5">
        <li>Copy this prompt.</li>
        <li>Paste it into the AI you use most, such as ChatGPT, Claude or Gemini.</li>
        <li>Copy its whole reply and paste it below. We'll split it into tasks.</li>
      </ol>
      <label htmlFor="handoff" className="sr-only">Prompt to paste into your AI</label>
      <textarea id="handoff" ref={box} readOnly value={prompt} rows={6} className="mt-4 w-full resize-y rounded-lg border border-[var(--rule)] p-3 text-sm leading-relaxed text-[var(--muted)]" />
      <button className="btn btn-primary mt-3" onClick={copy}>
        <CopyIcon done={state === "copied"} /><MorphText text={state === "copied" ? "Prompt copied" : "Copy prompt"} />
      </button>
      {state === "manual" && <p role="status" className="mt-2 text-sm text-[var(--muted)]">Your browser blocked copying. The prompt is selected, so copy it from there.</p>}
      <p className="mt-3 text-sm text-[var(--muted)]">Works best with an AI that remembers your past chats. Check the tasks for anything private before you start the test.</p>
    </div>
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

function You({ children, onEdit, onRemove, order = 0 }: { children: React.ReactNode; order?: number; onEdit?: () => void; onRemove?: () => void }) {
  return (
    <li className="rise flex justify-end" style={{ "--i": order } as React.CSSProperties}>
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
