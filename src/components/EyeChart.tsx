/** Hero headline set like an optometrist's acuity chart: each line smaller than the last. */
const LINES: [string, string, string][] = [
  ["WHICH", "clamp(3.4rem, 15vw, 7.5rem)", "20/200"],
  ["AI IS", "clamp(2.5rem, 10.5vw, 5.4rem)", "20/100"],
  ["BEST AT", "clamp(1.8rem, 7.5vw, 3.8rem)", "20/70"],
  ["YOUR", "clamp(1.35rem, 5.5vw, 2.7rem)", "20/50"],
  ["WORK?", "clamp(1.05rem, 4vw, 1.9rem)", "20/40"],
];

export function EyeChart() {
  return (
    <h1 className="relative mx-auto flex max-w-[34rem] flex-col items-center gap-[0.32em] py-2" aria-label="Which AI is best at your work?">
      {LINES.map(([text, size, acuity]) => (
        <span key={acuity} className="relative block w-full text-center" aria-hidden>
          <span className="chart-line" style={{ fontSize: size }}>{text}</span>
          <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[0.7rem] text-[var(--muted)]" style={{ letterSpacing: 0 }}>{acuity}</span>
        </span>
      ))}
    </h1>
  );
}
