// server.js: the static server and the shared-key proxy, plus js/api.js using it. Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createServer, makeLimits, loadEnv } = require('../server.js');

async function start(opts) {
  const srv = createServer(opts);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, close: () => new Promise(r => { srv.closeAllConnections(); srv.close(r); }) };
}
const ok = () => new Response('event: message_stop\ndata: {"type":"message_stop"}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
const body = (extra = {}) => JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 64000, stream: true, messages: [{ role: 'user', content: 'hi' }], ...extra });
const post = (base, b, headers = {}) => fetch(base + '/api/claude', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: b });

test('index.html tells the app about the shared key only when there is one', async () => {
  for (const key of ['sk-test', '']) {
    const s = await start({ key });
    const html = await (await fetch(s.base + '/')).text();
    assert.strictEqual(html.includes('window.NOTELY_HOSTED = true'), !!key);
    assert.ok(!html.includes('sk-test'), 'the key never reaches the page');
    await s.close();
  }
});

test('serves app files but never .env, .git, server code or traversal', async () => {
  const s = await start({ key: 'k' });
  const js = await fetch(s.base + '/js/api.js?v=1');
  assert.strictEqual(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  await js.text();
  for (const p of ['/.env', '/.env.example', '/.git/config', '/server.js', '/package.json', '/tests/server.test.js', '/js/../server.js', '/%2e%2e/etc/passwd', '/nope.js']) {
    const r = await fetch(s.base + p); await r.text();
    assert.strictEqual(r.status, 404, p);
  }
  await s.close();
});

test('proxy adds the key and forwards streams; the browser never sends one', async () => {
  let sent;
  const s = await start({ key: 'sk-secret', limits: makeLimits(100, 100), fetchImpl: async (url, o) => { sent = { url, ...o }; return ok(); } });
  const r = await post(s.base, body(), { 'anthropic-beta': 'server-side-fallback-2026-07-01' });
  assert.strictEqual(r.status, 200);
  assert.match(await r.text(), /message_stop/);
  assert.strictEqual(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(sent.headers['x-api-key'], 'sk-secret');
  assert.strictEqual(sent.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  await s.close();
});

test('proxy only lets through what Notely sends', async () => {
  let calls = 0;
  const s = await start({ key: 'k', limits: makeLimits(100, 100), fetchImpl: async () => { calls++; return ok(); } });
  for (const b of [body({ model: 'claude-3-opus' }), body({ max_tokens: 200000 }), body({ tools: [{}] }), body({ messages: [] }), 'not json']) {
    const r = await post(s.base, b); await r.text();
    assert.strictEqual(r.status, 400, b);
  }
  assert.strictEqual(calls, 0);
  const g = await fetch(s.base + '/api/claude'); await g.text();
  assert.strictEqual(g.status, 405);
  await s.close();
});

test('no key: proxy says so', async () => {
  const s = await start({ key: '' });
  const r = await post(s.base, body());
  assert.strictEqual(r.status, 503);
  assert.strictEqual((await r.json()).error.type, 'not_configured');
  await s.close();
});

test('limits: per IP per hour, and per day for the whole site', () => {
  let t = Date.parse('2026-12-15T10:00:00Z');
  const l = makeLimits(5, 2, () => t);
  assert.strictEqual(l.take('a'), ''); assert.strictEqual(l.take('a'), ''); assert.strictEqual(l.take('a'), 'hour');
  assert.strictEqual(l.take('b'), ''); assert.strictEqual(l.take('b'), ''); assert.strictEqual(l.take('c'), '');
  assert.strictEqual(l.take('d'), 'day');
  t += 3600e3 + 1;  assert.strictEqual(l.take('a'), 'day');
  t += 24 * 3600e3; assert.strictEqual(l.take('a'), '');
});

test('.env is read, but real environment variables win', () => {
  const f = path.join(require('node:os').tmpdir(), 'notely-env-test');
  fs.writeFileSync(f, '# comment\nNOTELY_T1=from-file\nexport NOTELY_T2="quoted"\nNOTELY_T3=file\n');
  process.env.NOTELY_T3 = 'real';
  loadEnv(f);
  assert.strictEqual(process.env.NOTELY_T1, 'from-file');
  assert.strictEqual(process.env.NOTELY_T2, 'quoted');
  assert.strictEqual(process.env.NOTELY_T3, 'real');
  fs.unlinkSync(f);
});

// js/api.js in a vm, as the browser loads it.
function loadAPI(fetchImpl, hosted) {
  const ctx = vm.createContext({ fetch: fetchImpl, TextDecoder, console, setTimeout, clearTimeout, NOTELY_HOSTED: hosted });
  ctx.window = ctx;
  for (const f of ['prompts.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/^const (\w+) =/m, 'var $1 ='), ctx);
  return ctx.API;
}
const judgeReply = () => new Response(['message_start', 'delta', 'stop'].map((t, i) => `data: ${JSON.stringify(i === 0 ? { type: 'message_start', message: { model: 'claude-haiku-5-5' } } : i === 1 ? { type: 'content_block_delta', delta: { type: 'text_delta', text: '{"same":true}' } } : { type: 'message_delta', delta: { stop_reason: 'end_turn' } })}\n\n`).join(''), { status: 200 });
const judgeArgs = apiKey => ({ item: { question: 'q', answer: 'a', accepted: [] }, typed: 'a', apiKey, model: 'claude-opus-5-5' });

test('app: without its own key on a hosted site, calls go to api/claude with no key', async () => {
  let url, headers;
  const API = loadAPI(async (u, o) => { url = u; headers = o.headers; return judgeReply(); }, true);
  assert.strictEqual(API.hasKey(''), true);
  assert.strictEqual(await API.judge(judgeArgs('')), true);
  assert.strictEqual(url, 'api/claude');
  assert.ok(!('x-api-key' in headers));
});

test('app: its own key still goes straight to Anthropic, hosted or not', async () => {
  for (const hosted of [true, false]) {
    let url, headers;
    const API = loadAPI(async (u, o) => { url = u; headers = o.headers; return judgeReply(); }, hosted);
    await API.judge(judgeArgs('sk-mine'));
    assert.strictEqual(url, 'https://api.anthropic.com/v1/messages');
    assert.strictEqual(headers['x-api-key'], 'sk-mine');
  }
});

test('app: no key and no shared key still asks for one', async () => {
  const API = loadAPI(async () => judgeReply(), false);
  assert.strictEqual(API.hasKey(''), false);
  await assert.rejects(API.judge(judgeArgs('')), /No API key set/);
});

test('app: shared-key limits and failures get plain messages', async () => {
  const err = (status, type, message) => async () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status });
  await assert.rejects(loadAPI(err(429, 'shared_limit', 'The shared key has reached its limit for today.'), true).judge(judgeArgs('')), /limit for today/);
  await assert.rejects(loadAPI(err(429, 'shared_limit', 'Too many requests from you this hour.'), true).judge(judgeArgs('')), /this hour/);
  await assert.rejects(loadAPI(err(400, 'invalid_request_error', 'Your credit balance is too low'), true).judge(judgeArgs('')), /shared Claude key is not working/);
});
