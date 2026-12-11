// POST /api/run -> start a run if today's limit allows; returns a run id the page sends with each model call
const { crypto, KEY, store, status, fail } = require("./_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") return fail(res, 405, "bad_request", "Use POST.");
  try {
    if (!KEY) return fail(res, 503, "not_configured", "The server has no Gemini API key. Add GEMINI_API_KEY in the Vercel project settings.");
    const s = await status();
    if (s.remaining <= 0) return fail(res, 429, "limit", `Today's ${s.limit} runs are used up. Try again tomorrow, or open a saved run and use Replay.`);
    const runId = crypto.randomUUID();
    await store.set(`mc:run:${runId}`, "open", 3 * 3600);
    res.status(200).json({ runId, ...s });
  } catch (e) { fail(res, 500, "upstream_error", e.message); }
};
