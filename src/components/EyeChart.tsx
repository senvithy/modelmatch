/** Hero headline: each line is smaller than the one above it. */
const LINES: [string, string][] = [
  ["WHICH", "clamp(2.75rem, 15vw, 7.5rem)"],
  ["AI IS", "clamp(2rem, 10.8vw, 5.4rem)"],
  ["BEST AT", "clamp(1.45rem, 7.6vw, 3.8rem)"],
  ["YOUR", "clamp(1.15rem, 5.5vw, 2.7rem)"],
  ["WORK?", "clamp(1rem, 4.1vw, 1.9rem)"],
];

export function EyeChart() {
  return (
    <h1 className="flex flex-col items-center gap-[0.32em] py-2" aria-label="Which AI is best at your work?">
      {LINES.map(([text, size]) => (
        // The negative margin cancels the spacing after the last letter, which would push the line off center.
        <span key={text} className="chart-line -mr-[0.12em] whitespace-nowrap" style={{ fontSize: size }} aria-hidden>{text}</span>
      ))}
    </h1>
  );
}
