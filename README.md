# Materiality Copilot: hosted version (Vercel + Gemini)

The same tool as the Claude artifact, as a public website. The page is static. Model calls go through a small server function that keeps the Gemini API key secret and limits the whole site to a few runs a day.

```
browser (public/index.html)  ->  /api/ask (one Vercel function, holds the API key)  ->  model provider
                                        |
                                  daily run counter (Upstash Redis, or memory)
```

## Deploy (about 10 minutes)

1. **Put the code on GitHub.** Create an empty repository at https://github.com/new (e.g. `materiality-copilot`), then from the unzipped project folder:
   ```bash
   git init
   git add .
   git commit -m "Materiality Copilot"
   git branch -M main
   git remote add origin https://github.com/<your-username>/materiality-copilot.git
   git push -u origin main
   ```
2. **Import it on Vercel.** Sign in at https://vercel.com with GitHub → **Add New → Project** → pick the repository.
   - **Root Directory:** leave it as is.
   - **Environment Variables:** add `GEMINI_API_KEY` with your key.
   - Click **Deploy**. You get a link like `https://materiality-copilot.vercel.app`.
3. **Make the daily limit reliable (recommended).** In the Vercel project: **Storage → Create Database → Upstash for Redis** (free plan) → connect it to this project → **Deployments → Redeploy**. Without it the counter lives in server memory and can reset when Vercel restarts the function, so the limit is only approximate.

Every `git push` to `main` redeploys automatically.

## Settings (Vercel → Project → Settings → Environment Variables)

| Variable | Default | What it does |
|---|---|---|
| `LLM_API_KEY` | — | Key for any OpenAI-compatible provider or aggregator. When this and the next two are set, they are used instead of Gemini. |
| `LLM_BASE_URL` | — | The provider's API address, ending in `/v1` (e.g. `https://openrouter.ai/api/v1`). |
| `LLM_MODEL` | — | Model ID from the provider's list; a comma-separated list is tried in order. Pick a cheap, fast, non-reasoning model. |
| `MAX_OUTPUT_TOKENS` | `2500` | Cap on each answer's length (and cost). |
| `GEMINI_API_KEY` | — | Used only when the three `LLM_` variables are not set. |
| `DAILY_RUN_LIMIT` | `3` | Full runs allowed per day for the whole site. Raise it while you test, then set it back. |
| `LIMIT_TIMEZONE` | `Asia/Kolkata` | When "today" resets (midnight in this time zone). |
| `MAX_CALLS_PER_RUN` | `50` | Model calls one run may make (a normal run makes about 16). |
| `GEMINI_MODELS` | `gemini-3.5-flash,gemini-2.5-flash` | Tried in order; a retired model is skipped. |

Change a variable, then redeploy for it to take effect.

## How the limit works

- A run is counted at its first successful model call, so a run that fails straight away (wrong key, Gemini down) is not charged.
- When the day's runs are used up, the Start button is disabled and the page says so. Saved runs, Replay and **Download as HTML** still work, since they make no model calls.
- Each run gets an ID that allows at most `MAX_CALLS_PER_RUN` calls, so the API can't be used as a free Gemini proxy.
- Anyone with the link can use the day's runs. Share the link only with people who should run it.

## Run it on your computer

```bash
cd hosted
GEMINI_API_KEY=your-key node dev-server.js     # Windows PowerShell: $env:GEMINI_API_KEY="your-key"; node dev-server.js
```
Open http://localhost:3000. Needs Node 18+, no packages.

## Troubleshooting

- **"Gemini rejected the API key"**: create a key at https://aistudio.google.com/apikey and update `GEMINI_API_KEY`.
- **"Gemini is busy or the free-tier rate limit was hit"**: the page retries a few times on its own; the free tier allows only a few requests a minute. Use 1–2 debate rounds.
- **A call times out**: Vercel's free plan stops a function after 60 seconds. Use a shorter report or fewer debate rounds.

## Token budget (demo mode)

A run is about 15 model calls and, on a typical BRSR, roughly 25–35k tokens in total: the researcher reads about 22k characters of the report, issues are capped at 8–10, panel statements at 25 words, only the 4 most contested issues go to round 2, and the financial scores and KPIs come from one call. The progress bar shows the token count as the run goes.
