"use client";

/**
 * Small motion pieces, each tied to something that just happened.
 * Styles live in globals.css. With "reduce motion" on, everything here
 * jumps straight to its final state and nothing makes the user wait.
 */
import { useEffect, useRef, useState } from "react";

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Hold a finished state on screen long enough to be seen. No wait with reduced motion. */
export const beat = (ms: number) => new Promise<void>((done) => setTimeout(done, prefersReducedMotion() ? 0 : ms));

export const scrollToTop = () => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });

/** Odometer: each digit rolls to its new value. Screen readers get the plain text. */
export function Odometer({ value }: { value: string }) {
  const [shown, setShown] = useState(() => value.replace(/\d/g, "0"));
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // Roll when it's on screen, so a number further down the page isn't missed.
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShown(value);
      seen.disconnect();
    });
    if (root.current) seen.observe(root.current);
    return () => seen.disconnect();
  }, [value]);
  const chars = [...shown];
  return (
    <span ref={root} className="relative inline-flex">
      <span className="sr-only">{value}</span>
      <span className="odo" aria-hidden>
        {chars.map((c, i) => {
          const place = chars.length - i; // count from the right so 9 -> 10 keeps its last digit
          return /\d/.test(c) ? (
            <span key={place} className="odo-digit">
              <span className="odo-reel" style={{ transform: `translateY(${Number(c) * -10}%)` }}>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <span key={d}>{d}</span>)}
              </span>
            </span>
          ) : (
            <span key={place}>{c}</span>
          );
        })}
      </span>
    </span>
  );
}

/** Ring that spins while waiting, then closes, fills and draws a check. */
export function RingCheck({ state, size = 28 }: { state: "idle" | "busy" | "done"; size?: number }) {
  return (
    <svg className="ringcheck" data-state={state} width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <circle className="ring-track" cx="14" cy="14" r="12" />
      <circle className="ring-fill" cx="14" cy="14" r="12" />
      <circle className="ring-arc" cx="14" cy="14" r="12" pathLength={100} />
      <path className="ring-tick" d="M8.5 14.5l3.8 3.8 7.4-8" pathLength={100} />
    </svg>
  );
}

/** Text morph: the old words blur out as the new ones blur in. */
export function MorphText({ text }: { text: string }) {
  const [pair, setPair] = useState<{ now: string; before: string | null }>({ now: text, before: null });
  if (pair.now !== text) setPair({ now: text, before: pair.now });
  return (
    <span className="morph">
      {pair.before !== null && <span key={`out-${pair.before}`} className="morph-out" aria-hidden>{pair.before}</span>}
      <span key={`in-${pair.now}`} className={pair.before !== null ? "morph-in" : undefined}>{pair.now}</span>
    </span>
  );
}

/** Icon swap: copy turns into a check. */
export function CopyIcon({ done }: { done: boolean }) {
  return (
    <span className="swap" data-done={done} aria-hidden>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <rect x="6" y="6" width="9" height="9" rx="2" />
        <path d="M12 3.5V3a1 1 0 0 0-1-1H4a2 2 0 0 0-2 2v7a1 1 0 0 0 1 1h.5" strokeLinecap="round" />
      </svg>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 9.5l3.8 3.8 7.2-8" />
      </svg>
    </span>
  );
}

/**
 * Arc path: the picked letter flies to its place in the progress bar.
 * Sideways and upward movement ease differently, which bends the path.
 */
export function flyInArc(letter: string, from: Element | null, to: Element | null) {
  if (!from || !to || prefersReducedMotion()) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const x = b.left + b.width / 2 - (a.left + a.width / 2);
  const y = b.top + b.height / 2 - (a.top + a.height / 2);
  const outer = document.createElement("span");
  const inner = document.createElement("span");
  outer.className = "arc";
  outer.setAttribute("aria-hidden", "true");
  outer.style.left = `${a.left + a.width / 2}px`;
  outer.style.top = `${a.top + a.height / 2}px`;
  inner.className = "arc-letter";
  inner.textContent = letter;
  outer.append(inner);
  document.body.append(outer);
  const timing = { duration: 620, fill: "forwards" } as const;
  outer.animate([{ transform: "translateX(0)" }, { transform: `translateX(${x}px)` }], { ...timing, easing: "cubic-bezier(.6,0,.9,.5)" });
  const flight = inner.animate(
    [{ transform: "translateY(0) scale(1)" }, { transform: `translateY(${y}px) scale(.35)` }],
    { ...timing, easing: "cubic-bezier(.1,.6,.4,1)" },
  );
  flight.onfinish = flight.oncancel = () => outer.remove();
}
