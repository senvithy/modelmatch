"use client";

import { useState } from "react";
import Link from "next/link";
import { TASK_TYPE_LABELS } from "@/lib/engine/types";
import { formatUSD } from "@/lib/models/cost";
import { AnswerText } from "./AnswerText";
import type { View } from "./BakeoffView";
import { SiteHeader } from "./Chrome";
import { CopyIcon, MorphText, Odometer } from "./Motion";

const pct = (n: number) => Math.round(n * 100);
/** Monthly costs read as money, so two decimals unless that would round to nothing. */
const monthly = (n: number) => (n >= 0.01 ? `$${n.toFixed(2)}` : formatUSD(n));
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function Report({ view }: { view: View }) {
  const r = view.report!;
  const top = r.models[0];
  const [copied, setCopied] = useState(false);

  async function share() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (!r.recommendation) {
    return (
      <><SiteHeader /><main className="mx-auto max-w-xl px-4 pb-24 pt-16 text-center">
        <p className="read">There's no result for this test: the AI judges couldn't score it and no picks were made.</p>
        <Link href="/" className="btn btn-primary mt-6">Run another test</Link>
      </main></>
    );
  }

  return (
    <>
      <div className="band">
        <SiteHeader onBand />
        <section className="mx-auto max-w-5xl px-4 pb-14 pt-8 text-center sm:px-6 sm:pb-16 sm:pt-12">
          <p className="read text-[1.125rem] text-[var(--band-soft)]">The best fit for your work is</p>
          <h1 className="display focus-in mt-3 text-[clamp(2.6rem,9vw,5.5rem)]">{r.recommendation.label}</h1>
          <dl className="mx-auto mt-9 grid max-w-2xl grid-cols-3 gap-3 sm:gap-8">
            <Stat label={r.votesCast ? "blind picks won" : "blind picks made"} value={r.votesCast ? `${top.userWins}/${r.votesCast}` : "0"} />
            <Stat label="average judge score" value={`${top.judgeScore}/10`} />
            <Stat label={`a month for ${r.tasksPerMonth.toLocaleString()} tasks`} value={monthly(top.projectedMonthlyUSD)} />
          </dl>
          {r.bestValue && (
            <p className="read mx-auto mt-8 max-w-[34rem] text-[var(--band-soft)]">
              Want to spend less? {r.bestValue.label} scored within 5 points and would save about {monthly(r.bestValue.savesPerMonthUSD)} a month.
            </p>
          )}
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <button className="btn btn-onband" onClick={share}><CopyIcon done={copied} /><MorphText text={copied ? "Link copied" : "Copy results link"} /></button>
            <Link href="/" className="btn btn-ghost">Run another test</Link>
          </div>
          <p className="mx-auto mt-5 max-w-[34rem] text-sm text-[var(--band-soft)]">Anyone with this link can read the tasks and answers below for 90 days.</p>
        </section>
      </div>
      <main className="mx-auto max-w-4xl px-4 pb-24 sm:px-6">
      {r.userJudgeAgreement !== null && (
        <section className="mt-12 rounded-2xl bg-[var(--wash)] p-6 sm:flex sm:items-center sm:gap-8 sm:px-8">
          <p className="display shrink-0 text-5xl"><Odometer value={`${pct(r.userJudgeAgreement)}%`} /></p>
          <p className="read mt-3 sm:mt-0">
            Your blind picks matched the AI judges on {Math.round(r.userJudgeAgreement * r.votesCast)} of {r.votesCast} tasks.{" "}
            {r.userJudgeAgreement >= 0.7 ? "You and the judges see quality the same way." : r.userJudgeAgreement <= 0.3 ? "Your taste differs from the judges', which is exactly why your picks count for half the score." : "You agree on some things and not others."}
          </p>
        </section>
      )}

      <section className="mt-16">
        <h2 className="display text-2xl sm:text-3xl">How each model did</h2>
        <div className="mt-5">
          <table className="results w-full border-collapse text-left">
            <thead className="text-[var(--muted)]">
              <tr className="border-b border-[var(--rule)]">
                <th className="py-2 pr-3 font-medium">Model</th>
                <th className="py-2 pr-3 font-medium">Overall fit</th>
                <th className="py-2 pr-3 font-medium">Your picks</th>
                <th className="py-2 pr-3 font-medium">Judges</th>
                <th className="py-2 pr-3 font-medium">Speed</th>
                <th className="py-2 font-medium">Per month</th>
              </tr>
            </thead>
            <tbody>
              {r.models.map((m, i) => (
                <tr key={m.modelId} className="rise border-b border-[var(--rule)]" style={{ "--i": i + 2 } as React.CSSProperties}>
                  <td className="py-3 pr-3 font-semibold">{m.label}</td>
                  <td data-l="Overall fit" className="py-3 pr-3">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-24 rounded-full bg-[var(--rule)]" aria-hidden>
                        <span className="block h-2 rounded-full" style={{ width: `${pct(m.quality)}%`, background: i === 0 ? "var(--lens)" : "var(--muted)" }} />
                      </span>
                      {pct(m.quality)}
                    </span>
                  </td>
                  <td data-l="Your picks" className="py-3 pr-3">{m.userWins}</td>
                  <td data-l="Judges" className="py-3 pr-3">{m.judgeScore}/10</td>
                  <td data-l="Speed" className="py-3 pr-3">{m.avgLatencyMs ? secs(m.avgLatencyMs) : "—"}</td>
                  <td data-l="Per month" className="py-3">{monthly(m.projectedMonthlyUSD)}{m.failures ? <span className="block text-xs text-[var(--danger)]">{m.failures} failed</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">
          Overall fit blends your blind picks (half) with the judges&apos; scores (half). Monthly cost uses each model&apos;s average cost per task in this test.
        </p>
      </section>

      {r.byType.length > 1 && (
        <section className="mt-14">
          <h2 className="display text-2xl sm:text-3xl">Best by type of work</h2>
          <ul className="mt-4 divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
            {r.byType.map((t) => (
              <li key={t.type} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                <span>{TASK_TYPE_LABELS[t.type]} <span className="text-sm text-[var(--muted)]">({t.taskCount} {t.taskCount === 1 ? "task" : "tasks"})</span></span>
                <span className="font-semibold">{t.decisive ? t.winner.label : `Too close to call (${t.scores[0].label} by a hair)`}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.judgeDisagreement.highDisagreementPairs > 0 && (
        <p className="read mt-8 text-[var(--muted)]">
          The two judges disagreed by 3 or more points on {r.judgeDisagreement.highDisagreementPairs} {r.judgeDisagreement.highDisagreementPairs === 1 ? "answer" : "answers"}. Those are worth reading yourself below.
        </p>
      )}

      <section className="mt-16">
        <h2 className="display text-2xl sm:text-3xl">Who wrote what</h2>
        <div className="mt-4 flex flex-col gap-3">
          {view.tasks.map((t, i) => <RevealedTask key={t.id} n={i + 1} task={t} />)}
        </div>
      </section>

      <p className="mt-12 text-center text-sm text-[var(--muted)]">
        This test cost {formatUSD(view.runCostUSD ?? 0)} to run, including the judges.
      </p>
      </main>
    </>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-1.5 text-sm leading-snug text-[var(--band-soft)]">{label}</dt>
      <dd className="display text-2xl sm:text-4xl"><Odometer value={value} /></dd>
    </div>
  );
}

function RevealedTask({ n, task }: { n: number; task: View["tasks"][number] }) {
  return (
    <details className="group card">
      <summary className="cursor-pointer list-none p-5">
        <svg className="float-right ml-4 mt-1 transition-transform group-open:rotate-180" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 7.5l5 5 5-5" /></svg>
        <span className="text-sm text-[var(--muted)]">Task {n}, {TASK_TYPE_LABELS[task.type].toLowerCase()}{task.myVote ? `, you picked ${task.myVote}` : ""}</span>
        <span className="read mt-1 line-clamp-2 block">{task.prompt}</span>
      </summary>
      <div className="grid gap-4 border-t border-[var(--rule)] p-5 md:grid-cols-2">
        {task.answers.map((a) => (
          <div key={a.label} className="rounded-xl p-4" style={{ background: task.myVote === a.label ? "var(--pick-wash)" : "var(--paper)" }}>
            <p className="font-semibold">{a.label} was {a.model}</p>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {a.failed ? "No answer" : `${secs(a.latencyMs ?? 0)}, ${formatUSD(a.costUSD ?? 0)}`}
              {a.judgeScores?.length ? `, judges ${a.judgeScores.map((j) => j.overall).join(" and ")}` : ""}
            </p>
            {a.judgeScores?.map((j) => <p key={j.judge} className="mt-2 text-sm italic text-[var(--muted)]">{j.judge}: {j.rationale}</p>)}
            <div className="mt-3 max-h-64 overflow-auto text-[0.95rem]">{a.failed ? null : <AnswerText text={a.text} />}</div>
          </div>
        ))}
      </div>
    </details>
  );
}
