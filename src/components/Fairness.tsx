const FAIRNESS: [string, string][] = [
  ["Names are hidden", "Answers are labeled A to D, reshuffled for every task. If a model mentions its own name, it's masked."],
  ["Two judges, two companies", "An Anthropic model and an OpenAI model each score every answer, so no one company decides alone. Gemini and Grok don't have a judge from their own company, which is one more reason your pick counts for half."],
  ["Order doesn't matter", "Each judge sees the answers in a different random order, because AI judges tend to favor whatever comes first."],
  ["Longer isn't better", "Judges are told not to reward length. A short answer that does the job wins."],
  ["Your taste counts", "Your blind pick is half of each task's score. The question is what's best for you, not what wins a benchmark."],
  ["Real costs", "Every answer is priced from its actual token count at current rates, then scaled to how much you use AI."],
];

export function FairnessList({ compact = false }: { compact?: boolean }) {
  return (
    <dl className={`grid gap-x-12 gap-y-8 sm:grid-cols-2 ${compact ? "" : "lg:grid-cols-3"}`}>
      {FAIRNESS.map(([t, d]) => (
        <div key={t}>
          <dt className="text-lg font-semibold">{t}</dt>
          <dd className="mt-1.5 leading-relaxed text-[var(--muted)]">{d}</dd>
        </div>
      ))}
    </dl>
  );
}
