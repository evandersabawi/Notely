// Streaming set generation and cut-off recovery (js/api.js), against a fake fetch. Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Load js/prompts.js and js/api.js the way the browser does (globals), with a fetch we control.
function load(fetchImpl) {
  const ctx = vm.createContext({ fetch: fetchImpl, TextDecoder, console, setTimeout, clearTimeout });
  for (const f of ['prompts.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/^const (\w+) =/m, 'var $1 ='), ctx);
  return ctx.API;
}

// A streamed Messages response: the JSON text split into small deltas, like the real API sends it.
function sse(text, stopReason, chunkSize = 37) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let s = ev('message_start', { message: { model: 'claude-opus-5-5', usage: { input_tokens: 900 } } });
  s += ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } });
  s += ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: '' } });
  s += ev('content_block_stop', { index: 0 });
  s += ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
  s += ev('ping', {});
  for (let i = 0; i < text.length; i += 23) s += ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: text.slice(i, i + 23) } });
  s += ev('content_block_stop', { index: 1 });
  s += ev('message_delta', { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 64000 } });
  s += ev('message_stop', {});
  const bytes = new TextEncoder().encode(s);
  const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize)); c.close(); } });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const card = i => ({ topic: 'Characters', front: `Card ${i} "quoted"`, back: 'Napoleon', wrong: ['Snowball', 'Squealer', 'Boxer'] });
const q = i => ({ topic: 'Characters', question: `Q${i}?`, choices: ['a', 'b', 'c', 'd'], answer: 1, explanation: 'x [y] {z}', card: '' });
const fullSet = () => ({ title: 'Animal Farm', subject: 'English', summary: 'Orwell', topics: ['Characters', 'Themes'],
  cards: Array.from({ length: 30 }, (_, i) => card(i)), questions: Array.from({ length: 10 }, (_, i) => q(i)),
  written: [{ topic: 'Themes', question: 'Who wrote it?', answer: 'Orwell', accepted: ['George Orwell'], explanation: '', card: '' }],
  monsters: [{ name: 'Pigasus' }] });

const call = (API, extra = {}) => API.generateTopic({ topic: 'Animal Farm', name: 'English Finals: AF', apiKey: 'k', model: 'claude-opus-5-5', ...extra });

test('topic sets stream with a large output budget', async () => {
  let sent;
  const API = load(async (url, opts) => { sent = JSON.parse(opts.body); return sse(JSON.stringify(fullSet()), 'end_turn'); });
  const r = await call(API);
  assert.strictEqual(sent.stream, true);
  assert.strictEqual(sent.max_tokens, 64000);
  assert.strictEqual(r.cards.length, 30);
  assert.strictEqual(r.cards[0].front, 'Card 0 "quoted"');
  assert.strictEqual(r._model, 'claude-opus-5-5');
  assert.strictEqual(r._usage.output_tokens, 64000);
  assert.ok(!r._cut);
});

test('a set cut off near the end keeps its complete parts', async () => {
  const text = JSON.stringify(fullSet());
  const cutAt = text.indexOf('"monsters"') + 20; // mid monster name
  const API = load(async () => sse(text.slice(0, cutAt), 'max_tokens'));
  const r = await call(API);
  assert.ok(r._cut);
  assert.strictEqual(r.cards.length, 30);
  assert.strictEqual(r.questions.length, 10);
  assert.strictEqual(r.written.length, 1);
});

test('a cut inside an item drops only that item', async () => {
  const s = fullSet();
  // Cards last here, so the cut lands inside card 12 while the questions are already complete.
  const text = JSON.stringify({ title: 'A', subject: 'B', summary: 'C', topics: ['Characters'], questions: s.questions, cards: s.cards });
  const API = load(async () => sse(text.slice(0, text.indexOf('Card 12') + 3), 'max_tokens'));
  const r = await call(API);
  assert.strictEqual(r.cards.length, 12);
  assert.strictEqual(JSON.stringify(r.cards[11].wrong), '["Snowball","Squealer","Boxer"]');
});

test('a set cut off too early is not kept', async () => {
  const text = JSON.stringify(fullSet());
  const API = load(async () => sse(text.slice(0, text.indexOf('Card 5')), 'max_tokens'));
  await assert.rejects(call(API), /too long to finish/);
});

test('cut-off messages only mention photos when there were photos', async () => {
  const API = load(async () => sse('{"title":"Animal', 'max_tokens'));
  await assert.rejects(call(API), e => !/photo/i.test(e.message) && /narrower topic/.test(e.message));
  await assert.rejects(call(API, { images: ['abc'] }), /Try fewer photos at once, or a narrower topic/);
  await assert.rejects(API.generate({ images: ['abc'], apiKey: 'k' }), /Try fewer photos at once\./);
});

test('errors sent inside the stream are reported', async () => {
  const body = 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n';
  const API = load(async () => new Response(body, { status: 200 }));
  await assert.rejects(call(API), /overloaded/);
});

test('HTTP errors still use the friendly messages', async () => {
  const API = load(async () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }), { status: 401 }));
  await assert.rejects(call(API), /API key was rejected/);
});
