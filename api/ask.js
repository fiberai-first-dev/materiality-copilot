// POST /api/ask {runId, prompt} -> {data}: one model call inside a run.
// A run counts toward the daily limit at its first successful call, so a run that fails at once is not charged.
const { KEY, MAX_CALLS, MAX_PROMPT, store, status, dayKey, fail, gemini } = require("./_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") return fail(res, 405, "bad_request", "Use POST.");
  try {
    if (!KEY) return fail(res, 503, "not_configured", "The server has no Gemini API key. Add GEMINI_API_KEY in the Vercel project settings.");
    const { runId, prompt } = req.body || {};
    if (typeof runId !== "string" || !/^[0-9a-f-]{36}$/.test(runId) || !(await store.get(`mc:run:${runId}`)))
      return fail(res, 400, "bad_run", "This run has expired. Start a new one.");
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT)
      return fail(res, 400, "bad_request", "Prompt missing or too long.");

    const calls = await store.incr(`mc:run:${runId}:calls`, 3 * 3600);
    if (calls > MAX_CALLS) return fail(res, 429, "run_cap", `This run reached its limit of ${MAX_CALLS} model calls.`);

    const counted = await store.get(`mc:run:${runId}:counted`);
    if (!counted && (await status()).remaining <= 0)
      return fail(res, 429, "limit", "Today's runs are used up. Try again tomorrow.");

    const { data, model } = await gemini(prompt);
    if (!counted) { await store.set(`mc:run:${runId}:counted`, "1", 3 * 3600); await store.incr(dayKey(), 2 * 86400); }
    res.status(200).json({ data, model });
  } catch (e) {
    const http = e.code === "busy" ? 429 : e.code === "key" ? 502 : 500;
    fail(res, http, e.code || "upstream_error", e.message);
  }
};
