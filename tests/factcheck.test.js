// The student's notes are the source of truth, and nothing is quizzed that was not taught (prompts.js, the
// fact check in api.js, the saved-set check in roadmap.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Prompts = require('../js/prompts.js');

const NOTES = 'Biogeochemical cycles: the carbon cycle, the nitrogen cycle, the water cycle.\nThe phosphorus cycle is NOT a biogeochemical cycle (it has no gas phase).';

test('set prompts make the notes the source of truth and forbid unsupported groupings', () => {
  for (const k of ['SYSTEM', 'TOPIC_NOTES_SYSTEM']) {
    const s = Prompts[k];
    assert.match(s, /The notes are the source of truth/, k);
    assert.match(s, /follow the notes, even if you think they are wrong/, k);
    assert.match(s, /NOT in a group/, k);
    assert.match(s, /Only put things together in one question/, k);
    assert.match(s, /Wrong choices must be wrong according to the notes/, k);
  }
  // The old escape hatch is gone: notes win even when Claude thinks they are wrong.
  assert.doesNotMatch(Prompts.TOPIC_NOTES_SYSTEM, /plainly wrong/);
  assert.match(Prompts.TOPIC_NOTES_SYSTEM, /the notes win and your version is left out/);
  assert.doesNotMatch(Prompts.TOPIC_NOTES_SYSTEM, /notes: an empty string/);
  assert.doesNotMatch(Prompts.TOPIC_NOTES_SYSTEM, /read it as the topic/);
  assert.match(Prompts.TOPIC_SYSTEM, /notes: an empty string/);
});

test('every set prompt says to quiz only on what the cards teach', () => {
  for (const k of ['SYSTEM', 'TOPIC_SYSTEM', 'TOPIC_NOTES_SYSTEM']) assert.match(Prompts[k], /must test a fact that one of your flash cards teaches/, k);
  assert.match(Prompts.REVIEW_SYSTEM, /Never quiz the student on something they were not taught/);
  assert.match(Prompts.REVIEW_SYSTEM, /flash cards listed for its topic teaches, or that your lesson/);
});

test('sets transcribe the notes first', () => {
  const keys = Object.keys(Prompts.SCHEMA.properties);
  assert.strictEqual(keys[0], 'notes');
  assert.strictEqual(Prompts.SCHEMA.required[0], 'notes');
  assert.match(Prompts.SCHEMA.properties.notes.description, /negative statements/);
});

test('reviews, lectures and the answer checker get the notes', () => {
  const c = { name: 'Science Final Chapter 3', subject: 'Science', summary: 's', notes: NOTES, topics: [{ id: 't0', name: 'Cycles' }], cards: [], questions: [], written: [] };
  const review = Prompts.reviewContent(c, [{ name: 'Cycles', accuracy: 50, cards: [{ front: 'Carbon cycle', back: 'biogeochemical' }], missed: [], asked: [] }])[0].text;
  assert.match(review, /<notes>\n[^]*phosphorus cycle is NOT a biogeochemical/);
  assert.match(review, /source of truth/);
  assert.match(Prompts.REVIEW_SYSTEM, /When the student's notes are given, they are the source of truth/);
  assert.match(Prompts.lectureContent(c)[0].text, /phosphorus cycle is NOT/);
  const judged = Prompts.judgeContent({ question: 'q', answer: 'a', notes: NOTES }, 'x');
  assert.match(judged, /The student's notes \(the source of truth\)/);
  assert.match(judged, /phosphorus cycle is NOT/);
  assert.match(Prompts.JUDGE_SYSTEM, /disagrees with the student's notes/);
  // Older sets have no notes: nothing changes for them.
  const old = { ...c, notes: undefined };
  assert.doesNotMatch(Prompts.reviewContent(old, [])[0].text, /<notes>/);
  assert.doesNotMatch(Prompts.judgeContent({ question: 'q', answer: 'a' }, 'x'), /<notes>/);
});

test('the fact check lists every item with an id, choices, explanation and lessons', () => {
  const lines = Prompts.verifyItems({
    cards: [{ front: 'Phosphorus cycle', back: 'Not biogeochemical', wrong: ['a', 'b', 'c'] }],
    questions: [{ question: 'The carbon cycle and the phosphorus cycle are examples of?', choices: ['Matter', 'Biogeochemical cycles', 'x', 'y'], answer: 1, explanation: 'They pass through the atmosphere.' }],
    written: [{ question: 'Type of cycle?', answer: 'Biogeochemical cycle', accepted: ['matter cycle'], explanation: 'e' }],
    lessons: [{ paragraphs: ['P one'], keyPoints: ['K one', 'K two'], tip: 'T' }],
  });
  assert.deepStrictEqual(lines.map(l => l.split(':')[0]), ['C0', 'Q0', 'W0', 'L0P0', 'L0K0', 'L0K1', 'L0T']);
  assert.match(lines[1], /correct: Biogeochemical cycles \| wrong choices: Matter ; x ; y \| explanation: They pass/);
  assert.match(lines[2], /also accepted: matter cycle/);
  const content = Prompts.verifyContent(NOTES, { questions: [] }, ['Carbon cycle -> biogeochemical'])[0].text;
  assert.match(content, /<notes>[^]*phosphorus/);
  assert.match(content, /<studied>\n- Carbon cycle -> biogeochemical/);
  assert.match(Prompts.verifySystem(true), /phosphorus cycle is not a biogeochemical cycle/);
  assert.match(Prompts.verifySystem(true), /student's own notes/);
  assert.match(Prompts.verifySystem(false), /flash cards and lessons/);
  assert.match(Prompts.verifySystem(false), /something the student was not taught/);
});

test('dropFlagged removes the named items; a dropped card takes its questions', () => {
  const set = {
    cards: [{ front: 'A', back: '1' }, { front: 'B', back: '2' }],
    questions: [{ question: 'q0', card: 'B' }, { question: 'q1' }, { question: 'q2' }],
    written: [{ question: 'w0' }, { question: 'w1', card: 'b' }],
    lessons: [{ paragraphs: ['p0', 'p1'], keyPoints: ['k0'], tip: 'tip' }],
  };
  const out = Prompts.dropFlagged(set, [{ id: 'C1' }, { id: 'q2' }, { id: 'L0P1' }, { id: 'L0T' }, { id: 'Z9' }]);
  assert.deepStrictEqual(out.cards.map(k => k.front), ['A']);
  assert.deepStrictEqual(out.questions.map(q => q.question), ['q1']);
  assert.deepStrictEqual(out.written.map(q => q.question), ['w0']);
  assert.deepStrictEqual(out.lessons[0], { paragraphs: ['p0'], keyPoints: ['k0'], tip: '' });
  assert.strictEqual(out.dropped, 6);
  assert.strictEqual(Prompts.dropFlagged(set, []).dropped, 0);
});

// api.js in a sandbox with a fake fetch (non-streamed JSON is enough: readStream parses SSE we build here).
function loadAPI(reply, seen) {
  const sse = obj => {
    const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const s = ev('message_start', { message: { model: 'claude-opus-5-5', usage: {} } })
      + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(obj) } })
      + ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: {} });
    return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(s)); c.close(); } }), { status: 200 });
  };
  const fetch = async (url, opts) => { seen.push(JSON.parse(opts.body)); return sse(reply); };
  const ctx = vm.createContext({ fetch, TextDecoder, console, setTimeout, clearTimeout });
  for (const f of ['prompts.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/^const (\w+) =/m, 'var $1 ='), ctx);
  return ctx.API;
}

test('API.verify sends the notes and items and drops what the check flags', async () => {
  const seen = [];
  const API = loadAPI({ problems: [{ id: 'W0', notesSay: 'The phosphorus cycle is NOT a biogeochemical cycle', issue: 'contradicts the notes' }] }, seen);
  const set = { cards: [{ front: 'Carbon cycle', back: 'Biogeochemical' }, { front: 'Water cycle', back: 'Biogeochemical' }], questions: [],
    written: [{ question: 'The carbon cycle and the phosphorus cycle are examples of what type of cycle?', answer: 'Biogeochemical cycle' }, { question: 'ok?', answer: 'yes' }] };
  const v = await API.verify({ notes: NOTES, set, apiKey: 'k', model: 'claude-opus-5-5' });
  assert.deepStrictEqual(v.written.map(q => q.answer), ['yes']);
  assert.strictEqual(v.dropped, 1);
  assert.strictEqual(seen.length, 1);
  assert.match(seen[0].messages[0].content[0].text, /phosphorus cycle is NOT/);
  assert.match(seen[0].messages[0].content[0].text, /W0: The carbon cycle and the phosphorus cycle/);
  assert.deepStrictEqual(seen[0].output_config.format.schema, JSON.parse(JSON.stringify(Prompts.VERIFY_SCHEMA)));
  assert.match(seen[0].system, /student's own notes/);
});

test('API.verify without notes checks against the cards; with nothing to check it makes no call', async () => {
  const seen = [];
  const API = loadAPI({ problems: [] }, seen);
  await API.verify({ notes: '', set: { questions: [{ question: 'q', choices: ['a', 'b', 'c', 'd'], answer: 0 }] }, studied: ['A -> 1'], apiKey: 'k' });
  assert.match(seen[0].system, /flash cards and lessons/);
  assert.match(seen[0].messages[0].content[0].text, /<studied>/);
  const before = seen.length;
  const v = await API.verify({ notes: NOTES, set: { cards: [], questions: [], written: [] }, apiKey: 'k' });
  assert.strictEqual(seen.length, before);
  assert.strictEqual(v.dropped, 0);
});

// The saved-set check in the Roadmap, with a fake API.
function loadRoadmap(verify) {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, AbortController, Date, Math,
    Prompts, Store: { get: async () => null }, API: { hasKey: k => !!k, verify } };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap;', ctx);
  return ctx.__R;
}

test('Roadmap.audit removes saved questions the check flags, once', async () => {
  const calls = [];
  const R = loadRoadmap(async args => { calls.push(args); return Prompts.dropFlagged(args.set, [{ id: 'Q0' }, { id: 'W1' }]); });
  const c = { id: 's', topics: [{ id: 't0', name: 'Cycles' }], notes: NOTES,
    cards: [{ front: 'Carbon cycle', back: 'Biogeochemical', topic: 't0' }, { front: 'Gone', back: 'x', topic: 't0', excluded: true }],
    questions: [{ question: 'bad mc', choices: ['a', 'b', 'c', 'd'], answer: 0, topic: 't0' }, { question: 'good mc', choices: ['a', 'b', 'c', 'd'], answer: 0, topic: 't0' }],
    written: [{ question: 'good w', answer: 'a', topic: 't0' }, { question: 'Keeling?', answer: 'Keeling Curve', topic: 't0' }] };
  const saved = [];
  const ctx = { settings: () => ({ apiKey: 'k', model: 'm' }), save: async x => { saved.push(x); } };
  await R.audit(c, ctx);
  assert.deepStrictEqual(c.questions.map(q => q.question), ['good mc']);
  assert.deepStrictEqual(c.written.map(q => q.question), ['good w']);
  assert.strictEqual(c.checked, R.AUDIT_V);
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(calls[0].notes, NOTES);
  assert.deepStrictEqual([...calls[0].studied], ['Carbon cycle -> Biogeochemical']); // Not needed cards are not "taught"
  assert.strictEqual(R.audit(c, ctx), null); // done once
});

test('Roadmap.audit keeps everything if the check fails, and tries again later', async () => {
  const R = loadRoadmap(async () => { throw new Error('overloaded'); });
  const c = { id: 's', topics: [{ id: 't0', name: 'T' }], cards: [{ front: 'A', back: '1', topic: 't0' }], questions: [{ question: 'q', choices: ['a', 'b', 'c', 'd'], answer: 0, topic: 't0' }], written: [] };
  const ctx = { settings: () => ({ apiKey: 'k' }), save: async () => {} };
  await R.audit(c, ctx);
  assert.strictEqual(c.questions.length, 1);
  assert.notStrictEqual(c.checked, R.AUDIT_V);
  assert.strictEqual(R.audit(c, { settings: () => ({ apiKey: '' }) }), null); // no key: no check
});
