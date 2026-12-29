/** Hero headline set like an optometrist's acuity chart: each line smaller than the last. */
const LINES: [string, string, string][] = [
  ["WHICH", "clamp(2.5rem, 13vw, 7.5rem)", "20/200"],
  ["AI IS", "clamp(1.85rem, 9.4vw, 5.4rem)", "20/100"],
  ["BEST AT", "clamp(1.35rem, 6.6vw, 3.8rem)", "20/70"],
  ["YOUR", "clamp(1.05rem, 4.8vw, 2.7rem)", "20/50"],
  ["WORK?", "clamp(0.9rem, 3.6vw, 1.9rem)", "20/40"],
];

export function EyeChart() {
  return (
    <h1 className="relative mx-auto flex flex-col items-center gap-[0.32em] py-2" aria-label="Which AI is best at your work?">
      {LINES.map(([text, size, acuity]) => (
        <span key={acuity} className="relative flex w-full justify-center" aria-hidden>
          {/* The negative margin cancels the spacing after the last letter, which would push the line off centre. */}
          <span className="chart-line -mr-[0.12em] whitespace-nowrap" style={{ fontSize: size }}>{text}</span>
          <span className="absolute left-0 top-1/2 md:-left-8 -translate-y-1/2 text-[0.7rem] text-[var(--muted)]" style={{ letterSpacing: 0 }}>{acuity}</span>
        </span>
      ))}
    </h1>
  );
}
