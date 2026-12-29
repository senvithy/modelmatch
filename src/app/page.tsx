import { EyeChart } from "@/components/EyeChart";
import { Intake } from "@/components/Intake";
import { MockBanner, SiteHeader } from "@/components/Chrome";
import { isMockMode } from "@/lib/engine/mock";

export const dynamic = "force-dynamic";

export default function Home() {
  const mock = isMockMode();
  return (
    <>
      {mock && <MockBanner />}
      <SiteHeader />
      <main className="px-4 pb-24 sm:px-6">
        <div className="mx-auto mt-8 max-w-2xl">
          <EyeChart />
          <p className="read mx-auto mt-8 max-w-[34rem] text-center text-[var(--muted)]">
            Give Claude, GPT, Gemini and Grok the same tasks you actually do. Read their answers with the names hidden and pick the best one each time. Then see who wrote what, and what each would cost you.
          </p>
        </div>
        <Intake mock={mock} />
        <HowItWorks />
      </main>
    </>
  );
}

const FAIRNESS: [string, string][] = [
  ["Names are hidden", "Answers are labeled A to D, reshuffled for every task. If a model mentions its own name, it's masked."],
  ["Two judges, two companies", "An Anthropic model and an OpenAI model each score every answer, so no one company decides alone. Gemini and Grok don't have a judge from their own company, which is one more reason your pick counts for half."],
  ["Order doesn't matter", "Each judge sees the answers in a different random order, because AI judges tend to favor whatever comes first."],
  ["Longer isn't better", "Judges are told not to reward length. A short answer that does the job wins."],
  ["Your taste counts", "Your blind pick is half of each task's score. The question is what's best for you, not what wins a benchmark."],
  ["Real costs", "Every answer is priced from its actual token count at current rates, then scaled to how much you use AI."],
];

function HowItWorks() {
  return (
    <section id="how" className="mx-auto mt-28 max-w-2xl scroll-mt-8">
      <h2 className="text-2xl font-bold" style={{ fontVariationSettings: '"wdth" 112' }}>How the test stays fair</h2>
      <dl className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {FAIRNESS.map(([t, d]) => (
          <div key={t} className="border-t border-[var(--rule)] pt-3">
            <dt className="font-semibold">{t}</dt>
            <dd className="mt-1 text-[0.95rem] leading-relaxed text-[var(--muted)]">{d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
