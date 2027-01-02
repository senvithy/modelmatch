# Deploying ModelMatch

About 15 minutes. You need free accounts on GitHub, Vercel and OpenRouter.

## 1. Put the code on GitHub

Unzip the project, then in that folder:

```bash
git init && git add . && git commit -m "ModelMatch"
```

Create an empty repository on github.com (no README), then run the two `git remote add` / `git push` lines GitHub shows you.

## 2. Get an OpenRouter key and cap it

1. Sign up at openrouter.ai and add a few dollars of credit ($10 is plenty to start).
2. Create an API key. **Set a credit limit on the key** (for example $20). This is your hard backstop: even if everything else failed, the key can't spend more than that.

## 3. Import into Vercel

1. On vercel.com, choose **Add New → Project** and import your GitHub repository. Leave the build settings as they are.
2. Before deploying, open **Environment Variables** and add:
   - `OPENROUTER_API_KEY` = your key
   - `DAILY_BUDGET_USD` = `5` (digits only; if you leave it out, the limit is $10 a day)
3. Deploy. The home page will load, but running a test or opening results will fail until you add the database in the next step. That's expected: it refuses to save results without real storage.

## 4. Add the database

1. In your Vercel project, open **Storage** (or **Marketplace**) and add **Upstash Redis**. The free tier is enough.
2. Connect it to the project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
3. Redeploy (Deployments → ⋯ → Redeploy). The site can't see the database until you do.

If a test says the database isn't connected, check that both variables are turned on for **Production**, then redeploy.

## 5. Check it works

1. Open your site, add one or two real tasks and run a test.
2. Vote, reveal, and copy the results link. Open it in a private window: it should show "not revealed yet" before reveal, and the full results after.
3. In OpenRouter's Activity page, confirm the spend matches the cost shown at the bottom of the results.

## Updating the site later

On your repository's main page on GitHub, choose **Add file → Upload files**, drag in the changed files or folders, and commit. Files with the same path are replaced, and Vercel redeploys on its own.

## Things to know

- **Never set `MOCK_MODELS` on Vercel.** It's ignored on production deployments anyway.
- If an answer fails or is cut short, the reason is in the Vercel logs on a line starting with `[answers]`.
- Results links last 90 days, then expire.
- If every model fails, the visitor's free run is given back. The reason is in the Vercel logs.
- A test can take up to about three minutes: two for the answers, then the judges. If your Vercel plan cuts functions off sooner, the run fails with an error; lower the free task limit in `src/lib/engine/guardrails.ts`.
- Model names are checked against OpenRouter's live list on startup. If one is renamed, the logs say which, and you update `src/lib/models/registry.ts`.
