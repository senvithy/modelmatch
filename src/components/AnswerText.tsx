/**
 * Renders model output safely: plain text (React escapes it), with fenced
 * code blocks shown as code. No HTML from a model is ever injected.
 */
export function AnswerText({ text }: { text: string }) {
  const parts = text.split(/```(?:[\w+-]*)\n?/);
  return (
    <div className="read whitespace-pre-wrap break-words">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <pre key={i} className="my-3 overflow-x-auto rounded-md border border-[var(--rule)] bg-[var(--paper)] p-3 font-mono text-[0.85rem] leading-relaxed whitespace-pre">
            {part.replace(/\n$/, "")}
          </pre>
        ) : (
          <span key={i}>{part.trim() ? part.replace(/^\n+|\n+$/g, "") : ""}</span>
        ),
      )}
    </div>
  );
}
