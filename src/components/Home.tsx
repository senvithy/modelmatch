"use client";

import { useEffect, useState } from "react";
import { MockBanner, SiteHeader } from "./Chrome";
import { FairnessList } from "./Fairness";
import { Intake } from "./Intake";
import { RingCheck } from "./Motion";

/**
 * The landing page, until the first question is answered. After that only the
 * test setup is on screen, so nothing competes with the questions. The
 * fairness notes stay one tap away under "How it works".
 */
export function Home({ mock }: { mock: boolean }) {
  const [started, setStarted] = useState(false);
  useEffect(() => { if (started) window.scrollTo(0, 0); }, [started]);

  return (
    <>
      {mock && <MockBanner />}
      {started ? <SiteHeader /> : (
        <div className="band">
          <SiteHeader onBand />
          <Hero />
        </div>
      )}
      <main key="main" className="px-4 pb-24 sm:px-6">
        <Intake mock={mock} onStart={() => setStarted(true)} />
        {!started && (
          <section id="how" className="mx-auto mt-24 max-w-5xl scroll-mt-8">
            <h2 className="display text-3xl sm:text-4xl">How the test stays fair</h2>
            <div className="mt-8"><FairnessList /></div>
          </section>
        )}
      </main>
    </>
  );
}

function Hero() {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 text-center sm:px-6 sm:pt-14">
      <h1 className="display mx-auto max-w-[13ch] text-[clamp(2.6rem,8.6vw,5.5rem)]">Which AI is best at your work?</h1>
      <p className="read mx-auto mt-6 max-w-[33rem] text-[1.125rem] text-[var(--band-soft)]">
        Give Claude, GPT, Gemini and Grok your real tasks. Pick the best answers with the names hidden, then see who wrote what and what each would cost you.
      </p>
      <SampleCards />
    </div>
  );
}

/** A picture of the blind test: four unnamed answers, one picked. Decorative. */
function SampleCards() {
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPicked(true), 1100);
    return () => clearTimeout(t);
  }, []);
  const lines = [[92, 78, 88, 54, 80], [84, 94, 66, 90, 72], [76, 90, 58, 82, 94], [94, 70, 86, 62, 78]];
  return (
    <div aria-hidden className="mx-auto mt-12 grid max-w-3xl grid-cols-4 gap-2 sm:gap-4">
      {lines.map((widths, i) => (
        <div key={i} className="sample rise" data-picked={picked && i === 1} style={{ "--i": i + 1 } as React.CSSProperties}>
          <div className="flex items-center justify-between">
            <span className="display text-xl sm:text-3xl">{"ABCD"[i]}</span>
            <span className="ring-pick hidden min-[420px]:block"><RingCheck size={22} state={picked && i === 1 ? "done" : "idle"} /></span>
          </div>
          <div className="mt-3 flex flex-col gap-1.5 sm:mt-4 sm:gap-2.5">
            {widths.map((w, k) => <span key={k} className="h-1.5 rounded-full bg-[var(--rule)] sm:h-2" style={{ width: `${w}%` }} />)}
          </div>
        </div>
      ))}
    </div>
  );
}
