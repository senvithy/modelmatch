import type { TaskType } from "./types";

/**
 * Fast, free first-pass classifier. Order matters: more specific signals
 * (code, extraction) are checked before broad ones (writing).
 */
const RULES: [TaskType, RegExp][] = [
  ["coding", /```|\b(function|bug|error|stack trace|regex|sql|python|javascript|typescript|api|code|script|refactor|compile)\b/i],
  ["data_extraction", /\b(extract|pull out|parse|into (a )?(table|json|csv)|fields?|invoice number|line items)\b/i],
  ["summarization", /\b(summari[sz]e|summary|tl;?dr|key points|condense|recap)\b/i],
  ["brainstorming", /\b(ideas?|brainstorm|names? for|suggest(ions)?|options for|ways to)\b/i],
  ["analysis", /\b(analy[sz]e|compare|pros and cons|should (i|we)|evaluate|calculate|forecast|why did|trade-?offs?|decide)\b/i],
  ["research", /\b(explain|what is|how does|research|find out|history of|difference between)\b/i],
  ["writing", /\b(write|draft|rewrite|edit|email|post|letter|proofread|tone|cover letter|blog|message|reply)\b/i],
];

export function classifyTask(prompt: string): TaskType {
  for (const [type, re] of RULES) if (re.test(prompt)) return type;
  return "other";
}
