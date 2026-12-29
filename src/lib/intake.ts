/**
 * Helps visitors who can't think of real tasks on the spot: a prompt they
 * paste into the AI they already use, and a parser that turns its reply
 * back into separate tasks.
 */

export function buildHandoffPrompt({ uses, count }: { uses: string[]; count: number }): string {
  const many = count > 1;
  return `I'm running a blind test to find out which AI model is best for my work, and I need ${many ? `${count} real tasks` : "1 real task"} to test with.

Look at our past conversations and anything you remember about me, and pick ${many ? `${count} things that best represent` : "the thing that best represents"} what I actually ask AI to do.${uses.length ? ` I mostly use AI for: ${uses.join("; ")}.` : ""}

Rules:
- Write each task as the request I would send, in my own words and style. Do not answer it.
- Make each one complete on its own. If it needs an email, notes, code or data to work on, include that text in the task.
- ${many ? "Vary the tasks. Include at least one that is hard to do well." : "Pick one that is hard to do well."}
- Replace private details (names, companies, contact details, account numbers) with realistic made-up ones.
- Do not name any AI product or model.
- Keep each task under 300 words.
- If you can't see past conversations and know nothing about my work, don't guess. Ask me three short questions first, then write the tasks from my answers.

Reply with one code block in exactly this format and nothing else:

[TASK 1]
(the first task)
${many ? "[TASK 2]\n(the second task)\n" : ""}[END]`;
}

// "[TASK 1]" anywhere at the start of a line, or "Task 1" / "**Task 1:**" alone on its line.
// A sentence such as "Task 1 is to call Sam" is left alone.
const MARKER = /^[ \t]*(?:[*#>_ \t]*\[\s*task\s*#?\d+\s*\][*_:]*|[*#>_ \t]*task\s*#?\d+\s*[:.)]?[*_ \t]*$)/gim;
const END = /^[ \t*_]*\[\s*end\s*\][ \t*_]*$/im;

/**
 * Splits a pasted reply into tasks. Text without markers is one task, unchanged.
 * Chatter before the first marker and after [END] is dropped.
 */
export function splitTasks(text: string): string[] {
  const marks = [...text.matchAll(MARKER)];
  if (!marks.length) return text.trim() ? [text.trim()] : [];
  return marks
    .map((m, i) => {
      let body = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length);
      const end = body.search(END);
      if (end >= 0) body = body.slice(0, end);
      body = body.trim();
      // An unpaired fence at the end belongs to the code block around the whole reply.
      if ((body.match(/^```/gm)?.length ?? 0) % 2 === 1) body = body.replace(/\n?```\s*$/, "").trim();
      return body;
    })
    .filter(Boolean);
}

export const MIN_TASK_CHARS = 10;
export const MAX_TASK_CHARS = 6_000; // matches LIMITS.maxPromptChars on the server

/** Decides which pasted tasks fit, and says plainly what was left out. */
export function planAdd(found: string[], existing: string[], maxTasks: number): { add: string[]; notice: string | null } {
  const fresh = [...new Set(found)].filter((t) => t.length >= MIN_TASK_CHARS && !existing.includes(t));
  const fits = fresh.filter((t) => t.length <= MAX_TASK_CHARS);
  const add = fits.slice(0, Math.max(0, maxTasks - existing.length));
  const tooLong = fresh.length - fits.length;
  const noRoom = fits.length - add.length;
  const notes = [
    !fresh.length && "That's already in your list, or too short to test.",
    tooLong > 0 && `${tooLong === 1 ? "One task is" : `${tooLong} tasks are`} over ${MAX_TASK_CHARS.toLocaleString("en-US")} characters, so ${tooLong === 1 ? "it wasn't" : "they weren't"} added. Shorten and try again.`,
    noRoom > 0 && `You can test ${maxTasks} at once, so the last ${noRoom === 1 ? "one was" : `${noRoom} were`} left out. Remove a task to swap it.`,
  ].filter(Boolean);
  return { add, notice: notes.length ? notes.join(" ") : null };
}
