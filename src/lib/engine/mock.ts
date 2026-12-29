/**
 * MOCK MODE (MOCK_MODELS=1): a stand-in for OpenRouter so the interface can
 * be developed and demoed end to end without spending money. Every answer is
 * clearly marked as a placeholder, and the UI shows a mock-mode banner.
 * Never enable this on a public deployment.
 */
import type { ChatCompletion } from "openai/resources/chat/completions";
import type { ChatClient } from "./llm";

const STYLES = [
  (t: string) => `Placeholder answer (mock mode).\n\nHere is a concise take on: "${t}"\n\n- Point one, stated directly\n- Point two, with a short example\n\nThat covers the request in a few lines.`,
  (t: string) => `Placeholder answer (mock mode).\n\nYou asked: "${t}"\n\nA longer response would walk through the context first, then give the answer, and close with a suggested next step. This one is deliberately wordier so the judges' "no length bonus" rule has something to push against.\n\n1. Context\n2. Answer\n3. Next step`,
  (t: string) => `Placeholder answer (mock mode).\n\n${t}\n\nShort version: done. A real model would put the finished output here.`,
  (t: string) => `Placeholder answer (mock mode).\n\nDraft for: "${t}"\n\nParagraph one sets up the response. Paragraph two delivers the substance with one concrete detail.\n\nParagraph three wraps up.`,
];

let n = 0;
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

export function mockClient(): ChatClient {
  return {
    chat: {
      completions: {
        async create(body) {
          await new Promise((r) => setTimeout(r, 150 + (hash(body.model) % 600)));
          let content: string;
          if (body.response_format) {
            const user = String(body.messages[1].content);
            const labels = [...user.matchAll(/<answer label="([A-Z])">\n([\s\S]*?)\n<\/answer>/g)];
            content = JSON.stringify({
              grades: labels.map(([, label, text]) => {
                const q = 4 + (hash(text + body.model) % 6);
                return { label, accuracy: q, completeness: Math.min(10, q + 1), clarity: q, instruction_following: Math.max(1, q - 1), rationale: "Mock judge: placeholder rationale." };
              }),
            });
          } else {
            const task = String(body.messages[body.messages.length - 1].content).slice(0, 140);
            content = STYLES[hash(body.model) % STYLES.length](task);
          }
          return {
            id: `mock-${n++}`, object: "chat.completion", created: 0, model: body.model,
            usage: { prompt_tokens: 400 + (hash(body.model) % 300), completion_tokens: 150 + (hash(body.model + "o") % 500), total_tokens: 0 },
            choices: [{ index: 0, finish_reason: "stop", logprobs: null, message: { role: "assistant", content, refusal: null } }],
          } as ChatCompletion;
        },
      },
    },
  };
}

/** Never on a production deployment, even if the variable is set by mistake. */
export const isMockMode = () => process.env.MOCK_MODELS === "1" && process.env.VERCEL_ENV !== "production";
