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
import { CloseIcon } from "./Chrome";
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
const STEPS: { id: Step; label: string }[] = [
  { id: "uses", label: "Your work" },
  { id: "tasks", label: "Your tasks" },
  { id: "volume", label: "How often" },
  { id: "run", label: "Run the test" },
];

export function Intake({ mock, onStart }: { mock: boolean; onStart: () => void }) {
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
  const lastStep = useRef<Step>("uses");
  useEffect(() => {
    // The button that was pressed is gone, so move keyboard and screen reader focus to the new question.
    if (lastStep.current === step) return;
    lastStep.current = step;
    document.getElementById(`q-${step}`)?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    if (!running || finished) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running, finished]);

  function toTasks() {
    onStart();
    setStep("tasks");
  }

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
    <section className={`mx-auto max-w-2xl ${step === "uses" ? "mt-12 sm:mt-16" : "mt-4 sm:mt-8"}`} aria-label="Set up your test">
      <StepBar step={step} />
      <ol className="mt-8 flex flex-col gap-7">
        <Bot id="uses" current={step === "uses"}>What do you mostly use AI for?<span className="question-note">Pick any that fit, or type your own.</span></Bot>
        {step === "uses" ? (
          <li className="flex flex-col gap-5">
            <div className="flex flex-wrap gap-2.5">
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
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) toTasks(); }}
                placeholder="e.g. planning lessons for my grade 4 class"
                maxLength={120}
                className="field read mt-1.5"
              />
            </div>
            <div><button className={`btn ${useLabels.length ? "btn-primary" : "btn-quiet"}`} onClick={toTasks}><MorphText text={useLabels.length ? "Continue" : "Skip this question"} /></button></div>
          </li>
        ) : (
          <You onEdit={() => setStep("uses")}><span className="break-words">{useLabels.length ? useLabels.join(", ") : "A bit of everything"}</span></You>
        )}

        {step !== "uses" && (
          <Bot id="tasks" current={step === "tasks"}>
            Which tasks should we test?
            <span className="question-note">Paste up to {maxTasks} things you've asked an AI to do recently, in your own wording. Leave out anything private: your tasks are sent to the AI providers, and anyone with your results link can read them for 90 days.</span>
          </Bot>
        )}

        {tasks.map((t, i) => (
          <li key={i} className="rise card flex items-start gap-3 py-3.5 pl-5 pr-2.5 [&+&]:-mt-4" style={{ "--i": Math.max(0, i - batchStart) } as React.CSSProperties}>
            <div className="min-w-0 flex-1 py-1">
              <p className="read line-clamp-3 whitespace-pre-wrap break-words">{t}</p>
              <p className="mt-1.5 text-sm text-[var(--muted)]">{TASK_TYPE_LABELS[classifyTask(t)]}</p>
            </div>
            {step === "tasks" && (
              <button className="icon-btn" aria-label={`Remove task ${i + 1}`} onClick={() => { setTasks((ts) => ts.filter((_, k) => k !== i)); setNotice(null); }}><CloseIcon size={16} /></button>
            )}
          </li>
        ))}

        {step === "tasks" && (
          <li className="flex flex-col gap-3">
            {tasks.length < maxTasks ? (
              <>
                <div className="segments">
                  <button aria-pressed={!askingAI} onClick={() => setAskingAI(false)}>Paste my own</button>
                  <button aria-pressed={askingAI} aria-expanded={askingAI} onClick={() => setAskingAI(true)}>Ask my AI for them</button>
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
                  className="field read resize-y"
                />
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <button className="btn btn-quiet" disabled={draft.trim().length < MIN_TASK_CHARS} onClick={() => addTask()}><MorphText text={found.length > 1 ? `Add ${found.length} tasks` : "Add task"} /></button>
                  {!askingAI && suggestions[0] && (
                    <button className="link min-h-11 text-left" onClick={() => addTask(suggestions[0].example)}>
                      Out of ideas? Use an example
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-[var(--muted)]">That's the maximum of {maxTasks}{useOwnKey ? "" : " for a free test. With your own key you can test up to 30"}.</p>
            )}
            {notice && <p role="status" className="text-sm text-[var(--danger)]">{notice}</p>}
            {tasks.length > 0 && <div className="mt-3 border-t border-[var(--rule)] pt-5"><button className="btn btn-primary" onClick={() => { setNotice(null); setStep("volume"); }}><MorphText text={`Continue with ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`} /></button></div>}
          </li>
        )}

        {(step === "volume" || step === "run") && <Bot id="volume" current={step === "volume"}>How many tasks like these do you give AI in a month?<span className="question-note">A rough guess is fine. We use it to estimate what each model would cost you.</span></Bot>}
        {step === "volume" && (
          <li className="flex flex-wrap gap-2.5">
            {VOLUMES.map((v) => (
              <button key={v.n} className="chip" aria-pressed={volume === v.n} onClick={() => { setVolume(v.n); setStep("run"); }}>{v.label}</button>
            ))}
          </li>
        )}
        {step === "run" && <You onEdit={running ? undefined : () => setStep("volume")}>{VOLUMES.find((v) => v.n === volume)?.label} a month</You>}

        {step === "run" && (
          <>
            <Bot id="run" current>
              Ready to test {tasks.length === 1 ? "your task" : `your ${tasks.length} tasks`}
              <span className="question-note">Claude, GPT, Gemini and Grok will each answer. You'll pick the best answer with the names hidden, then see who wrote what.</span>
            </Bot>
            <li className="flex flex-col gap-4">
              {!mock && (
                <details className="text-sm" open={useOwnKey} onToggle={(e) => setUseOwnKey((e.target as HTMLDetailsElement).open)}>
                  <summary className="link cursor-pointer">Use my own OpenRouter key (up to 30 tasks)</summary>
                  <label htmlFor="key" className="mt-3 block text-[var(--muted)]">Your key is used for this test only and is never stored.</label>
                  <input id="key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-or-…" className="field mt-2 font-mono" />
                </details>
              )}
              {error && <p role="alert" className="rounded-lg border border-[var(--danger)] px-4 py-3 text-sm text-[var(--danger)]">{error}</p>}
              {running ? (
                <div className={`card p-6 ${finished ? "" : "edge-glow"}`}>
                  <div className="flex items-center gap-3 font-semibold">
                    <RingCheck state={finished ? "done" : "busy"} />
                    <span role="status"><MorphText text={finished ? "Your answers are ready" : "Running your test"} /></span>
                    {!finished && <span className="font-normal text-[var(--muted)]"><Odometer value={`${elapsed}s`} /></span>}
                  </div>
                  <p className="mt-3 leading-relaxed text-[var(--muted)]">Four models from four companies are answering, names are being masked, and two AI judges from different companies are scoring every answer. This can take up to three minutes, so keep this page open.</p>
                </div>
              ) : (
                <div>
                  <button className="btn btn-primary btn-lg" disabled={(useOwnKey && !apiKey.trim()) || (!useOwnKey && tasks.length > FREE_MAX)} onClick={run}>
                    Start the blind test
                  </button>
                </div>
              )}
            </li>
          </>
        )}
      </ol>
      <div ref={endRef} className="scroll-mb-8" />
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
    <div className="rise card p-5 sm:p-6">
      <ol className="read list-decimal space-y-1 pl-5">
        <li>Copy this prompt.</li>
        <li>Paste it into the AI you use most, such as ChatGPT, Claude or Gemini.</li>
        <li>Copy its whole reply and paste it below. We'll split it into tasks.</li>
      </ol>
      <label htmlFor="handoff" className="sr-only">Prompt to paste into your AI</label>
      <textarea id="handoff" ref={box} readOnly value={prompt} rows={6} className="field mt-4 resize-y leading-relaxed text-[var(--muted)]" />
      <button className="btn btn-primary mt-3" onClick={copy}>
        <CopyIcon done={state === "copied"} /><MorphText text={state === "copied" ? "Prompt copied" : "Copy prompt"} />
      </button>
      {state === "manual" && <p role="status" className="mt-2 text-sm text-[var(--muted)]">Your browser blocked copying. The prompt is selected, so copy it from there.</p>}
      <p className="mt-3 text-sm text-[var(--muted)]">Works best with an AI that remembers your past chats. Check the tasks for anything private before you start the test.</p>
    </div>
  );
}

/** Where you are in the setup. The current step's pill stretches, as in the voting screen. */
function StepBar({ step }: { step: Step }) {
  const now = STEPS.findIndex((s) => s.id === step);
  return (
    <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
      <span className="flex gap-1.5" aria-hidden>
        {STEPS.map((s, i) => <span key={s.id} className="pill" data-current={i === now} style={{ background: i <= now ? "var(--lens)" : "var(--rule)" }} />)}
      </span>
      <span>Step {now + 1} of {STEPS.length}: {STEPS[now].label}</span>
    </div>
  );
}

/** A question. The one being answered is large; answered ones step back. */
function Bot({ id, current, children }: { id: Step; current: boolean; children: React.ReactNode }) {
  return (
    <li className="rise">
      <div id={`q-${id}`} tabIndex={-1} className={`question ${current ? "" : "question-done"}`}>{children}</div>
    </li>
  );
}

function You({ children, onEdit }: { children: React.ReactNode; onEdit?: () => void }) {
  return (
    <li className="rise -mt-4 flex items-center justify-between gap-4 rounded-2xl bg-[var(--wash)] py-2 pl-5 pr-4">
      <span className="min-w-0 py-1.5 font-semibold">{children}</span>
      {onEdit && <button className="link min-h-11 shrink-0" onClick={onEdit}>Change</button>}
    </li>
  );
}
