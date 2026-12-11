// Run the hosted version on your own computer:  GEMINI_API_KEY=... node dev-server.js  -> http://localhost:3000
// Serves public/ and the same /api handlers Vercel runs. No packages needed (Node 18+).
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, "public");
const routes = { "/api/status": "./api/status", "/api/run": "./api/run", "/api/ask": "./api/ask" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
  if (routes[url.pathname]) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    return require(routes[url.pathname])(req, res);
  }
  const file = path.join(PUB, url.pathname === "/" ? "index.html" : path.normalize(url.pathname));
  if (!file.startsWith(PUB) || !fs.existsSync(file)) { res.statusCode = 404; return res.end("Not found"); }
  res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Materiality Copilot on http://localhost:${PORT}`));
