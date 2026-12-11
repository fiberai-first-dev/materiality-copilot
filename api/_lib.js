// Shared server code. Files starting with "_" are not routes on Vercel.
// The Gemini key lives only here, in the GEMINI_API_KEY environment variable. It is never sent to the browser.
const crypto = require("crypto");

const KEY = process.env.GEMINI_API_KEY || "";
const LIMIT = parseInt(process.env.DAILY_RUN_LIMIT || "3", 10);          // full runs per day for the whole site
const MAX_CALLS = parseInt(process.env.MAX_CALLS_PER_RUN || "50", 10);    // model calls one run may make
const MAX_PROMPT = 200000;                                                // characters per call
const TZ = process.env.LIMIT_TIMEZONE || "Asia/Kolkata";                  // when "today" resets
const MODELS = (process.env.GEMINI_MODELS || "gemini-3.5-flash,gemini-2.5-flash").split(",").map((m) => m.trim()).filter(Boolean);
const GEMINI_BASE = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");

// ---- storage: Upstash Redis when connected (reliable), otherwise memory (resets when the server restarts)
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const mem = globalThis.__mcStore || (globalThis.__mcStore = new Map());

async function redis(...cmd) {
  const r = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error("Redis: " + j.error);
  return j.result;
}
function memGet(k) { const e = mem.get(k); return e && e.exp > Date.now() ? e : null; }
const store = {
  async get(k) { if (REDIS_URL) return redis("GET", k); const e = memGet(k); return e ? e.v : null; },
  async set(k, v, ttl) { if (REDIS_URL) return redis("SET", k, String(v), "EX", ttl); mem.set(k, { v: String(v), exp: Date.now() + ttl * 1000 }); },
  async incr(k, ttl) {
    if (REDIS_URL) { const v = await redis("INCR", k); if (v === 1) await redis("EXPIRE", k, ttl); return v; }
    const e = memGet(k); const v = (e ? parseInt(e.v, 10) : 0) + 1;
    mem.set(k, { v: String(v), exp: e ? e.exp : Date.now() + ttl * 1000 }); return v;
  },
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()); // YYYY-MM-DD
const dayKey = () => `mc:runs:${today()}`;

async function status() {
  const used = parseInt((await store.get(dayKey())) || "0", 10);
  return { configured: !!KEY, used, limit: LIMIT, remaining: Math.max(0, LIMIT - used), day: today(),
           timezone: TZ, store: REDIS_URL ? "redis" : "memory" };
}

function fail(res, http, code, message) { res.status(http).json({ code, error: message }); }

function parseJSON(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  const e = new Error("The model's answer was not valid JSON. Try the run again."); e.code = "invalid_json"; throw e;
}

async function gemini(prompt) {
  let lastErr;
  for (const model of MODELS) {
    const r = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.5, maxOutputTokens: 16384 },
      }),
    });
    const body = await r.json().catch(() => ({}));
    const msg = body?.error?.message || `Gemini error ${r.status}`;
    if (r.status === 404) { lastErr = msg; continue; } // model retired or not available: try the next one
    if (!r.ok) {
      const e = new Error(msg);
      e.code = r.status === 429 || r.status === 503 ? "busy" : r.status === 400 && /api key/i.test(msg) || r.status === 401 || r.status === 403 ? "key" : "upstream_error";
      if (e.code === "key") e.message = `Gemini rejected the API key (Google says: ${msg.slice(0, 200)}). Check GEMINI_API_KEY in the Vercel project settings.`;
      if (e.code === "busy") e.message = "Gemini is busy or the free-tier rate limit was hit. Wait a minute and try again.";
      throw e;
    }
    const cand = body.candidates?.[0];
    const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
    if (!text) { const e = new Error(`Gemini returned no text${cand?.finishReason ? ` (${cand.finishReason})` : ""}.`); e.code = "upstream_error"; throw e; }
    return { data: parseJSON(text), model };
  }
  const e = new Error(`None of these Gemini models are available: ${MODELS.join(", ")}. Set GEMINI_MODELS. (${lastErr})`);
  e.code = "upstream_error"; throw e;
}

// ---- run tokens: signed, so any server instance can check them without shared memory
const SECRET = crypto.createHash("sha256").update("mc-run|" + (process.env.RUN_SECRET || KEY)).digest();
const sign = (s) => crypto.createHmac("sha256", SECRET).update(s).digest("base64url");
function newRunToken(ttlSec = 3 * 3600) {
  const body = `${crypto.randomUUID()}.${Date.now() + ttlSec * 1000}`;
  return `${body}.${sign(body)}`;
}
function checkRunToken(t) {
  if (typeof t !== "string") return null;
  const parts = t.split(".");
  if (parts.length !== 3) return null;
  const body = `${parts[0]}.${parts[1]}`, mac = Buffer.from(parts[2]), want = Buffer.from(sign(body));
  if (mac.length !== want.length || !crypto.timingSafeEqual(mac, want)) return null;
  if (Date.now() > Number(parts[1])) return null;
  return parts[0];
}

module.exports = { crypto, KEY, newRunToken, checkRunToken, LIMIT, MAX_CALLS, MAX_PROMPT, store, status, dayKey, fail, gemini };
