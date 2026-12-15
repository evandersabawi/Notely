// Notely's small web server. It serves the app like any static host, and adds one thing: a shared Claude API
// key, read from the ANTHROPIC_API_KEY environment variable (or a .env file next to this one), that people
// without a key of their own use. The key never reaches the browser: the app posts to /api/claude, and this
// server forwards the request to Anthropic with the key added.
//
// Run:   node server.js          (Node 18 or newer, no npm install needed)
// Then open http://localhost:8765 (or PORT).
//
// Settings (environment variables or .env, which is never committed):
//   ANTHROPIC_API_KEY   the shared key. Without it the app works as before: everyone needs their own key.
//   PORT                port to listen on (default 8765; Render sets it for you)
//   HOSTED_DAILY_LIMIT  most shared-key requests per day for the whole site (default 300)
//   HOSTED_HOURLY_LIMIT most shared-key requests per hour from one IP address (default 60)
// Anyone who can open the site can use the shared key, so set a monthly spend limit in the Anthropic Console too.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;

// ---------- .env (KEY=value lines; real environment variables win) ----------
function loadEnv(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

// ---------- the shared-key proxy ----------
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1']);
const MAX_TOKENS = 64000;                 // the most any Notely request asks for (study sets)
const MAX_BODY = 30 * 1024 * 1024;        // photos are sent as base64 JPEGs of about 200-400 KB each
const BETA = 'server-side-fallback-2026-07-01';

function makeLimits(daily, hourly, now = () => Date.now()) {
  let day = '', dayCount = 0;
  const perIp = new Map();
  return {
    // Returns '' if the request may go ahead (and counts it), or a reason it may not.
    take(ip) {
      const t = now(), today = new Date(t).toISOString().slice(0, 10);
      if (today !== day) { day = today; dayCount = 0; perIp.clear(); }
      const hits = (perIp.get(ip) || []).filter(x => t - x < 3600e3);
      if (dayCount >= daily) return 'day';
      if (hits.length >= hourly) return 'hour';
      dayCount++; hits.push(t); perIp.set(ip, hits);
      return '';
    },
  };
}

const json = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
const apiError = (res, status, type, message) => json(res, status, { type: 'error', error: { type, message } });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

// Only what Notely itself sends gets through: one Messages request, a known model, a sane budget.
function checkRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'The request was not valid JSON.';
  if (!MODELS.has(body.model)) return 'That model is not available with the shared key.';
  if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > MAX_TOKENS) return 'max_tokens is out of range.';
  if (!Array.isArray(body.messages) || !body.messages.length) return 'The request has no messages.';
  if (body.tools || body.mcp_servers || body.container) return 'Tools are not available with the shared key.';
  return '';
}

async function proxy(req, res, { key, limits, fetchImpl = fetch }) {
  if (!key) return apiError(res, 503, 'not_configured', 'This site has no shared key. Add your own in Settings.');
  let body;
  try { body = JSON.parse((await readBody(req, MAX_BODY)).toString('utf8')); }
  catch (e) { return e.status === 413 ? apiError(res, 413, 'request_too_large', 'Too many or too large photos in one set.') : apiError(res, 400, 'invalid_request_error', 'The request was not valid JSON.'); }
  const bad = checkRequest(body);
  if (bad) return apiError(res, 400, 'invalid_request_error', bad);
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
  const over = limits.take(ip);
  if (over) return apiError(res, 429, 'shared_limit', over === 'day' ? 'The shared key has reached its limit for today.' : 'Too many requests from you this hour.');

  const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  if (req.headers['anthropic-beta'] === BETA) headers['anthropic-beta'] = BETA;
  const ctl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctl.abort(); });   // the student pressed Cancel or left
  let up;
  try { up = await fetchImpl(ANTHROPIC, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal }); }
  catch (e) { if (!ctl.signal.aborted) apiError(res, 502, 'api_error', 'Could not reach the Claude API.'); return; }
  res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/json', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  if (!up.body) return res.end();
  try { for await (const chunk of up.body) res.write(chunk); } catch (e) { /* client went away */ }
  res.end();
}

// ---------- static files ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
  '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};
// Nothing but the app itself is served: no dotfiles (.env, .git), no server code, no tools or tests.
const HIDDEN = /(^|\/)\.|^\/(server\.js|render\.yaml|package\.json|tools|tests|node_modules)(\/|$)/;

function serveStatic(req, res, { hosted }) {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT + path.sep) || HIDDEN.test(p)) { res.writeHead(404); return res.end('Not found'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    if (p === '/index.html') {
      // Tell the app a shared key is here, before any of its scripts run.
      let html = fs.readFileSync(file, 'utf8');
      if (hosted) html = html.replace('</head>', '<script>window.NOTELY_HOSTED = true;</script>\n</head>');
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : html);
    }
    res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

function createServer(opts = {}) {
  const key = opts.key !== undefined ? opts.key : (process.env.ANTHROPIC_API_KEY || '').trim();
  const limits = opts.limits || makeLimits(+process.env.HOSTED_DAILY_LIMIT || 300, +process.env.HOSTED_HOURLY_LIMIT || 60);
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/api/claude') {
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); return res.end(); }
      return proxy(req, res, { key, limits, fetchImpl: opts.fetchImpl }).catch(() => { if (!res.headersSent) apiError(res, 500, 'api_error', 'Server error.'); else res.end(); });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    serveStatic(req, res, { hosted: !!key });
  });
}

if (require.main === module) {
  loadEnv(path.join(ROOT, '.env'));
  const port = +process.env.PORT || 8765;
  createServer().listen(port, () => {
    const has = !!(process.env.ANTHROPIC_API_KEY || '').trim();
    console.log(`Notely on http://localhost:${port} · shared Claude key: ${has ? 'on' : 'off (no ANTHROPIC_API_KEY)'}`);
  });
}

module.exports = { createServer, makeLimits, checkRequest, loadEnv };
