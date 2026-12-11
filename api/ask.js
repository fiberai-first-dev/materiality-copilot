// The site's one server function. Keeping everything in one function lets it share memory when no Redis store is connected.
//   GET  /api/ask?a=status          -> runs left today
//   POST /api/ask?a=run             -> start a run (if today's limit allows); returns a signed run token
//   POST /api/ask  {runId, prompt}  -> one model call inside a run
// A run counts toward the daily limit at its first successful call, so a run that fails at once is not charged.
const { CONFIGURED, MAX_CALLS, MAX_PROMPT, store, status, dayKey, fail, complete, newRunToken, checkRunToken } = require("./_lib");
const NO_KEY = "The server has no model API key. Add LLM_API_KEY, LLM_BASE_URL and LLM_MODEL (or GEMINI_API_KEY) in the Vercel project settings, then redeploy.";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const action = (req.query && req.query.a) || new URL(req.url, "http://x").searchParams.get("a") || "ask";
  try {
    if (action === "status") return res.status(200).json(await status());

    if (req.method !== "POST") return fail(res, 405, "bad_request", "Use POST.");
    if (!CONFIGURED) return fail(res, 503, "not_configured", NO_KEY);

    if (action === "run") {
      const s = await status();
      if (s.remaining <= 0) return fail(res, 429, "limit", `Today's ${s.limit} runs are used up. Try again tomorrow, or open a saved run and use Replay.`);
      return res.status(200).json({ runId: newRunToken(), ...s });
    }

    const { runId, prompt } = req.body || {};
    const id = checkRunToken(runId);
    if (!id) return fail(res, 400, "bad_run", "This run has expired. Start a new one.");
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT)
      return fail(res, 400, "bad_request", "Prompt missing or too long.");

    const calls = await store.incr(`mc:run:${id}:calls`, 3 * 3600);
    if (calls > MAX_CALLS) return fail(res, 429, "run_cap", `This run reached its limit of ${MAX_CALLS} model calls.`);

    const counted = await store.get(`mc:run:${id}:counted`);
    if (!counted && (await status()).remaining <= 0)
      return fail(res, 429, "limit", "Today's runs are used up. Try again tomorrow.");

    const { data, model, tokens } = await complete(prompt);
    if (!counted) { await store.set(`mc:run:${id}:counted`, "1", 3 * 3600); await store.incr(dayKey(), 2 * 86400); }
    res.status(200).json({ data, model, tokens });
  } catch (e) {
    const http = e.code === "busy" ? 429 : e.code === "key" || e.code === "credits" ? 502 : 500;
    fail(res, http, e.code || "upstream_error", e.message);
  }
};
