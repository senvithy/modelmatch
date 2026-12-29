"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { publicView } from "@/lib/engine/bakeoff";
import { TASK_TYPE_LABELS } from "@/lib/engine/types";
import { AnswerText } from "./AnswerText";
import { beat, flyInArc, MorphText, RingCheck, scrollToTop } from "./Motion";
import { Report } from "./Report";

export type View = ReturnType<typeof publicView>;

export function BakeoffView({ initial, isOwner }: { initial: View; isOwner: boolean }) {
  const [view, setView] = useState(initial);
  const firstOpen = Math.max(0, view.tasks.findIndex((t) => !t.myVote));
  const [index, setIndex] = useState(view.tasks.every((t) => t.myVote) ? view.tasks.length - 1 : firstOpen);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<string | null>(null); // shown as picked while the vote saves
  const pills = useRef<(HTMLButtonElement | null)[]>([]);
  const [error, setError] = useState<string | null>(null);

  const allVoted = view.tasks.every((t) => t.myVote);
  const task = view.tasks[index];

  async function post(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/bakeoffs/${view.id}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      return data as View;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function vote(label: string, from: Element | null) {
    setPicking(label);
    flyInArc(label, from, pills.current[index]);
    // Let the check finish drawing before the next task replaces it.
    const [updated] = await Promise.all([post("vote", { taskId: task.id, label }), beat(750)]);
    setPicking(null);
    if (!updated) return;
    setView(updated);
    const next = updated.tasks.findIndex((t, i) => i > index && !t.myVote);
    const anyOpen = updated.tasks.findIndex((t) => !t.myVote);
    if (next >= 0) setIndex(next);
    else if (anyOpen >= 0) setIndex(anyOpen);
    scrollToTop();
  }

  async function revealNow() {
    const updated = await post("reveal");
    if (updated) {
      setView(updated);
      window.scrollTo(0, 0); // jump, so the winner coming into focus isn't missed
    }
  }

  if (view.revealed && view.report) return <Report view={view} />;

  if (!isOwner) {
    return (
      <div className="mx-auto mt-16 max-w-xl text-center">
        <p className="read">This blind test hasn't been revealed yet. Only the person who ran it can vote and reveal the results.</p>
        <Link href="/" className="btn btn-primary mt-6">Run your own test</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-4 max-w-5xl">
      <nav aria-label="Tasks" className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-[var(--muted)]">Task {index + 1} of {view.tasks.length}</span>
        <span className="flex gap-1.5">
          {view.tasks.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => { pills.current[i] = el; }}
              disabled={picking !== null}
              onClick={() => setIndex(i)}
              aria-label={`Task ${i + 1}${t.myVote ? `, you picked ${t.myVote}` : ""}`}
              aria-current={i === index ? "step" : undefined}
              className="pill"
              style={{ background: t.myVote ? "var(--pick)" : i === index ? "var(--ink)" : "var(--rule)" }}
            />
          ))}
        </span>
      </nav>

      <div className="mt-6 max-w-3xl">
        <p className="text-sm text-[var(--muted)]">{TASK_TYPE_LABELS[task.type]}</p>
        <blockquote className="read mt-2 line-clamp-[8] whitespace-pre-wrap border-l-4 border-[var(--lens)] pl-4">{task.prompt}</blockquote>
      </div>

      <h2 className="mt-10 text-2xl font-bold sm:text-3xl" style={{ fontVariationSettings: '"wdth" 118' }}>Which answer is better?</h2>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {task.answers.map((a, i) => (
          <AnswerCard key={`${task.id}-${a.label}`} order={i} label={a.label} text={a.text} failed={a.failed} picked={(picking ?? task.myVote) === a.label} disabled={busy || picking !== null} onPick={(from) => vote(a.label, from)} />
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-[var(--rule)] pt-6">
        {allVoted ? (
          <>
            <p className="read w-full">You've picked a winner for every task.</p>
            <button className="btn btn-primary text-base" disabled={busy} onClick={revealNow}>Reveal who wrote what</button>
          </>
        ) : (
          <>
            <span className="text-sm text-[var(--muted)]">{view.votesCast} of {view.tasks.length} picked</span>
            <button className="text-sm underline underline-offset-4 text-[var(--muted)] hover:text-[var(--ink)]" disabled={busy} onClick={revealNow}>
              Skip the rest and reveal
            </button>
          </>
        )}
      </div>
      {view.warnings.length > 0 && <p className="mt-6 text-sm text-[var(--muted)]">{view.warnings.join(" ")}</p>}
    </div>
  );
}

function AnswerCard({ order, label, text, failed, picked, disabled, onPick }: { order: number; label: string; text: string; failed: boolean; picked: boolean; disabled: boolean; onPick: (from: Element | null) => void }) {
  const [open, setOpen] = useState(false);
  const letter = useRef<HTMLSpanElement>(null);
  const long = useMemo(() => text.length > 900, [text]);
  return (
    <article
      className="rise flex flex-col rounded-2xl border-2 bg-[var(--surface)] p-5 transition-colors"
      style={{ "--i": order, borderColor: picked ? "var(--pick)" : "var(--rule)", background: picked ? "var(--pick-wash)" : undefined } as React.CSSProperties}
      aria-label={`Answer ${label}`}
    >
      <div className="flex items-center justify-between">
        <span ref={letter} className="text-4xl font-bold leading-none" style={{ fontVariationSettings: '"wdth" 125' }} aria-hidden>{label}</span>
        {!failed && <span className="ring-pick"><RingCheck state={picked ? "done" : "idle"} /></span>}
      </div>
      <div className={`mt-4 flex-1 ${long && !open ? "max-h-80 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]" : ""}`}>
        {failed ? <p className="read text-[var(--muted)]">This model didn't answer.</p> : <AnswerText text={text} />}
      </div>
      {long && (
        <button className="mt-2 self-start text-sm underline underline-offset-4" onClick={() => setOpen((o) => !o)}>
          {open ? "Show less" : "Read the full answer"}
        </button>
      )}
      {!failed && (
        <button className={`btn mt-5 ${picked ? "btn-quiet" : "btn-primary"}`} disabled={disabled || picked} onClick={() => onPick(letter.current)}>
          <MorphText text={picked ? `You picked ${label}` : `${label} is better`} />
        </button>
      )}
    </article>
  );
}
