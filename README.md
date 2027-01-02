# ModelMatch

**Which AI is best at *your* work?** Paste a few real tasks. ModelMatch runs them through one model each from Anthropic, OpenAI, Google and xAI (now called SpaceXSI), shows you the answers side by side with the names hidden, has a panel of AI judges score them, and tells you which model fits you best, with real cost and speed.

> Status: ready to deploy. See [DEPLOY.md](DEPLOY.md).

## How it works

```
your tasks ─► classify (writing, coding, analysis…)
           ─► run every model in parallel          (latency, tokens, exact cost)
           ─► mask self-identifying names          ("As Claude…" → "As [model]…")
           ─► blind labels A–D, reshuffled per task
           ─► judge panel from two model families  (own shuffle per judge, rubric, no length bonus)
           ─► you vote blind
           ─► reveal + report                      (best model, best value, by task type, monthly cost)
```

### Which models it tests

| Company | Model | Price per million tokens (in / out) |
| --- | --- | --- |
| Anthropic | Claude Sonnet 5.6 | $2 / $10 |
| OpenAI | GPT-5.4 mini | $0.75 / $4.50 |
| Google | Gemini Helium | $1.50 / $7.50 |
| xAI (now SpaceXSI) | Grok 4.7 | $2 / $6 |

These are list prices checked in December 2026; the app uses live ones. Perplexity isn't included because it is a web-search product, so it wouldn't be a like-for-like comparison.

### Evaluation design choices

| Problem | What ModelMatch does |
| --- | --- |
| Judges favor their own model family | Two judges from different families, scores averaged, disagreement reported |
| Judges favor whichever answer comes first | Each judge sees its own random order |
| Two of the four companies have no judge | Known limit: the judges are a Claude and a GPT model, so own-family preference could help those two but not Gemini or Grok. Your vote is half the score, and every judge score is shown |
| Models name themselves | Identifying names are masked for users and judges |
| Judges reward long answers | Rubric explicitly tells them not to |
| "Best on a benchmark" isn't "best for me" | Your blind vote counts 50% of each task's score |
| Do people agree with AI judges? | Report shows how often your picks matched the judges' |

Every model runs at the same low reasoning setting, so none wins just by being allowed to think longer. A blank answer counts as a failure and is shown as one.

### Keeping a free demo affordable

- Spend is reserved with one atomic Redis step, so simultaneous visitors can't slip past the cap together.
- Worst-case cost is estimated **before** any model is called and reserved against a daily budget (`DAILY_BUDGET_USD`, default $10). The unused part is released afterwards. Calls that time out count at their worst-case cost, because the provider may still bill them.
- Free tier: 5 tasks, one run per day per visitor, 6,000 characters per task, 3,000 output tokens per answer (including hidden thinking).
- Bring your own OpenRouter key for up to 30 tasks. The key is used for that request only, never stored or logged.
- Prices are pulled live from OpenRouter hourly, with list-price fallbacks.

## How ModelMatch compares

Several good tools compare AI models. Each answers a slightly different question. (Checked December 2026; these products change quickly.)

| | Question it answers | Your own tasks | Blind | AI judges | Built for |
| --- | --- | --- | --- | --- | --- |
| **ModelMatch** | Which AI is best at *my* work, and what would it cost me? | Yes, a handful | Yes | Two, from different companies | Anyone who uses AI |
| [Arena](https://arena.ai) (formerly LMArena) | Which model do people prefer overall? | You write the prompt, but votes feed a public ranking | Yes | Ranking is based on human votes | Everyone |
| [Try That LLM](https://fast.io/resources/best-ai-model-comparison-tools-2026/) | How do models handle this prompt, side by side? | Yes | Not advertised | Yes, on a paid plan | People testing prompts |
| [QuickCompare](https://www.producthunt.com/products/quickcompare-by-trismik) | Which model is most accurate, fast and cheap on my dataset? | Yes, a full dataset | Not advertised | Optional | Teams building AI products |
| [Promptfoo](https://promptfoo.dev) | Does my AI app still pass its tests? | Yes, as test cases | Not its focus | Yes, as test checks | Developers |

**What ModelMatch puts together:** blind voting on your own tasks, a judge panel that crosses company lines, a check on how often you and the judges agree, and a plain-language answer with a monthly cost.

**Where the others are better:** Arena draws on a very large number of votes, while a ModelMatch result rests on a few tasks from one person. QuickCompare handles real datasets and 50+ models. Promptfoo is the better fit for automated testing in a codebase. Treat a ModelMatch result as a careful personal test, not a benchmark.

## Run it

```bash
npm install
cp .env.example .env.local   # add OPENROUTER_API_KEY to enable free runs
npm test                     # 51 tests, no API key needed (scripted fake models)
npm run dev
```

No key yet? Run `MOCK_MODELS=1 npm run dev` to click through the whole flow with placeholder answers (clearly labeled, never use in production).

```bash
curl -X POST localhost:3000/api/bakeoffs -H 'content-type: application/json' \
  -d '{"tasks":[{"prompt":"Draft a polite email declining a meeting next Tuesday"}],"tasksPerMonth":200}'
```

| Endpoint | Purpose |
| --- | --- |
| `POST /api/bakeoffs` | Run a bake-off; returns blinded answers |
| `GET /api/bakeoffs/:id` | View (shareable link) |
| `POST /api/bakeoffs/:id/vote` | `{ taskId, label }`, owner only |
| `POST /api/bakeoffs/:id/reveal` | Reveal models and report, owner only |

## Layout

| Path | What it is |
| --- | --- |
| `src/lib/models/` | Model lineup, live pricing, cost math |
| `src/lib/intake.ts` | The prompt visitors take to their own AI, and splitting its reply into tasks |
| `src/lib/engine/runner.ts` | Parallel runs with timeouts, latency and token tracking |
| `src/lib/engine/blind.ts` | Label shuffling and name masking |
| `src/lib/engine/grader.ts` | Judge panel and rubric |
| `src/lib/engine/score.ts` | Recommendation, best value, per-type winners, agreement |
| `src/lib/engine/guardrails.ts` | Limits and daily budget |
| `src/lib/engine/bakeoff.ts` | Orchestration and the blinded public view |
| `src/lib/store/redis.ts` | Production storage: results with expiry, atomic spend and run counters |

## Roadmap

- [x] Intake chat that helps you collect and describe your tasks
- [x] Blind voting UI and shareable results page
- [x] Persistent storage (Upstash Redis) with atomic budget counters
- [ ] Pre-run demo profiles (marketer, analyst, developer)
- [ ] Deploy, demo video, LinkedIn launch
