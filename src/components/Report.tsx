"use client";

import { useState } from "react";
import Link from "next/link";
import { TASK_TYPE_LABELS } from "@/lib/engine/types";
import { formatUSD } from "@/lib/models/cost";
import { AnswerText } from "./AnswerText";
import type { View } from "./BakeoffView";
import { CopyIcon, MorphText, Odometer } from "./Motion";

const pct = (n: number) => Math.round(n * 100);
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
      <div className="mx-auto mt-16 max-w-xl text-center">
        <p className="read">There's no result for this test: the AI judges couldn't score it and no picks were made.</p>
        <Link href="/" className="btn btn-primary mt-6">Run another test</Link>
      </div>
    );
  }

  const why = [
    r.votesCast ? `won ${top.userWins} of your ${r.votesCast} blind ${r.votesCast === 1 ? "pick" : "picks"}` : null,
    `averaged ${top.judgeScore} out of 10 from the judges`,
  ].filter(Boolean).join(" and ");

  return (
    <div className="mx-auto mt-6 max-w-4xl">
      {/* The result, set like the line you can finally read on the chart */}
      <section className="text-center">
        <p className="read text-[var(--muted)]">For your work, the clearest choice is</p>
        <h1 className="chart-line focus-in mt-4 text-[clamp(2.2rem,9vw,4.75rem)]">{r.recommendation?.label}</h1>
        <p className="read mx-auto mt-5 max-w-[36rem]">
          It {why}. At about {r.tasksPerMonth.toLocaleString()} tasks a month it would cost you roughly {formatUSD(top.projectedMonthlyUSD)}.
        </p>
        {r.bestValue && (
          <p className="read mx-auto mt-3 max-w-[36rem] text-[var(--muted)]">
            Want to spend less? {r.bestValue.label} scored within 5 points and would save about {formatUSD(r.bestValue.savesPerMonthUSD)} a month.
          </p>
        )}
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button className="btn btn-primary" onClick={share}><CopyIcon done={copied} /><MorphText text={copied ? "Link copied" : "Copy results link"} /></button>
          <Link href="/" className="btn btn-quiet">Run another test</Link>
        </div>
      </section>

      {r.userJudgeAgreement !== null && (
        <section className="mt-16 rounded-2xl border border-[var(--rule)] bg-[var(--surface)] p-6 sm:flex sm:items-center sm:gap-8">
          <p className="chart-line shrink-0 text-5xl"><Odometer value={`${pct(r.userJudgeAgreement)}%`} /></p>
          <p className="read mt-3 sm:mt-0">
            Your blind picks matched the AI judges on {Math.round(r.userJudgeAgreement * r.votesCast)} of {r.votesCast} tasks.{" "}
            {r.userJudgeAgreement >= 0.7 ? "You and the judges see quality the same way." : r.userJudgeAgreement <= 0.3 ? "Your taste differs from the judges', which is exactly why your picks count for half the score." : "You agree on some things and not others."}
          </p>
        </section>
      )}

      <section className="mt-16">
        <h2 className="text-xl font-bold" style={{ fontVariationSettings: '"wdth" 112' }}>How each model did</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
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
                  <td className="py-3 pr-3">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-24 rounded-full bg-[var(--rule)]" aria-hidden>
                        <span className="block h-2 rounded-full" style={{ width: `${pct(m.quality)}%`, background: i === 0 ? "var(--lens)" : "var(--muted)" }} />
                      </span>
                      {pct(m.quality)}
                    </span>
                  </td>
                  <td className="py-3 pr-3">{m.userWins}</td>
                  <td className="py-3 pr-3">{m.judgeScore}/10</td>
                  <td className="py-3 pr-3">{m.avgLatencyMs ? secs(m.avgLatencyMs) : "—"}</td>
                  <td className="py-3">{formatUSD(m.projectedMonthlyUSD)}{m.failures ? <span className="block text-xs text-[var(--danger)]">{m.failures} failed</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-[var(--muted)]">
          Overall fit blends your blind picks (half) with the judges&apos; scores (half). Monthly cost uses each model&apos;s average cost per task in this test.
        </p>
      </section>

      {r.byType.length > 1 && (
        <section className="mt-14">
          <h2 className="text-xl font-bold" style={{ fontVariationSettings: '"wdth" 112' }}>Best by type of work</h2>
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
        <h2 className="text-xl font-bold" style={{ fontVariationSettings: '"wdth" 112' }}>Who wrote what</h2>
        <div className="mt-4 flex flex-col gap-3">
          {view.tasks.map((t, i) => <RevealedTask key={t.id} n={i + 1} task={t} />)}
        </div>
      </section>

      <p className="mt-12 text-center text-xs text-[var(--muted)]">
        This test cost {formatUSD(view.runCostUSD ?? 0)} to run, including the judges.
      </p>
    </div>
  );
}

function RevealedTask({ n, task }: { n: number; task: View["tasks"][number] }) {
  return (
    <details className="group rounded-2xl border border-[var(--rule)] bg-[var(--surface)]">
      <summary className="cursor-pointer list-none p-5">
        <span className="text-sm text-[var(--muted)]">Task {n}, {TASK_TYPE_LABELS[task.type].toLowerCase()}{task.myVote ? `, you picked ${task.myVote}` : ""}</span>
        <span className="read mt-1 line-clamp-2 block">{task.prompt}</span>
      </summary>
      <div className="grid gap-4 border-t border-[var(--rule)] p-5 md:grid-cols-2">
        {task.answers.map((a) => (
          <div key={a.label} className="rounded-xl border p-4" style={{ borderColor: task.myVote === a.label ? "var(--pick)" : "var(--rule)" }}>
            <p className="font-semibold">{a.label} was {a.model}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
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
