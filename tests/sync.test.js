// Merging a set's copy on this device with the cloud's (js/sync.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Sync = require('../js/sync.js');

const T = 1_700_000_000_000;
const base = () => ({
  id: 'set1', owner: 'u1', name: 'Cells', createdAt: T,
  topics: [{ id: 't0', name: 'Organelles' }],
  cards: [{ front: 'Powerhouse', back: 'Mitochondria', topic: 't0' }],
  questions: [], written: [],
});
const mastered = at => ({
  v: 1, steps: [{ id: 's1', kind: 'quiz', diagnostic: true, state: 'done', doneAt: at - 1000 }, { id: 's2', kind: 'quiz', final: true, state: 'done', doneAt: at }],
  topics: { t0: { asked: 5, correct: 5, rounds: 2, mastered: true, last: { correct: 5, total: 5, at } } }, seen: {}, startedAt: T, completedAt: at, checkedAt: at,
});

test('an old copy saved later does not undo mastery from another device', () => {
  const cloud = { ...base(), roadmap: mastered(T + 5000), stats: { mastered: true, quizBest: 100 }, updatedAt: T + 5000 };
  // The other device still had the set from before, then saved it (opened it, renamed it, …) later.
  const old = { ...base(), name: 'Cells (renamed)', roadmap: { v: 1, steps: [{ id: 's1', kind: 'quiz', diagnostic: true, state: 'todo', createdAt: T + 9000 }], topics: {}, seen: {}, startedAt: T + 9000 }, updatedAt: T + 9000 };
  const m = Sync.merge(old, cloud);
  assert.strictEqual(m.roadmap.checkedAt, T + 5000);
  assert.strictEqual(m.roadmap.topics.t0.mastered, true);
  assert.strictEqual(m.stats.mastered, true);
  assert.strictEqual(m.name, 'Cells (renamed)'); // the later save's other changes are kept
  // Same result whichever side is "local".
  assert.strictEqual(Sync.merge(cloud, old).roadmap.checkedAt, T + 5000);
});

test('newer progress wins, even from the copy saved earlier', () => {
  const a = { ...base(), roadmap: mastered(T + 8000), updatedAt: T + 8000 };
  const b = { ...base(), roadmap: { v: 1, steps: [{ id: 's1', state: 'done', doneAt: T + 2000 }], topics: { t0: { mastered: false, last: { correct: 1, total: 5, at: T + 2000 } } }, seen: {} }, binder: 'b1', updatedAt: T + 9000 };
  const m = Sync.merge(b, a);
  assert.strictEqual(m.roadmap.checkedAt, T + 8000);
  assert.strictEqual(m.binder, 'b1');
});

test('starting the roadmap over on purpose is kept', () => {
  const cloud = { ...base(), roadmap: mastered(T + 5000), updatedAt: T + 5000 };
  const reset = { ...base(), roadmap: null, roadmapResetAt: T + 7000, updatedAt: T + 7000 };
  assert.strictEqual(Sync.merge(cloud, reset).roadmap, null);
  assert.strictEqual(Sync.merge(reset, cloud).roadmap, null);
});

test('questions added by review steps travel with the progress', () => {
  const cloud = { ...base(), questions: [{ question: 'New Q', choices: ['a', 'b', 'c', 'd'], answer: 0, topic: 't0', origin: 's3' }], roadmap: mastered(T + 5000), updatedAt: T + 5000 };
  const old = { ...base(), updatedAt: T + 6000 };
  assert.strictEqual(Sync.merge(old, cloud).questions.length, 1);
});

test('set stats only grow', () => {
  const a = { ...base(), stats: { quizBest: 90, lectures: 1 }, updatedAt: T + 1 };
  const b = { ...base(), stats: { quizBest: 70, lectures: 3, mastered: true }, updatedAt: T + 2 };
  assert.deepStrictEqual(Sync.merge(a, b).stats, { quizBest: 90, lectures: 3, mastered: true });
});

test('identical copies need no writes (key order, audio and save time ignored)', () => {
  const a = { ...base(), roadmap: mastered(T + 5000), audioClips: { x: 1 }, updatedAt: T + 1 };
  const b = JSON.parse(JSON.stringify({ updatedAt: T + 2, roadmap: a.roadmap, ...base() }));
  const m = Sync.merge(a, b);
  assert.ok(Sync.same(m, a));
  assert.ok(Sync.same(m, b));
  assert.ok(!Sync.same({ ...a, name: 'Other' }, b));
});

test('index.html loads sync.js before cloud.js and app.js', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const s = html.indexOf('js/sync.js?v='), c = html.indexOf('js/cloud.js?v='), a = html.indexOf('js/app.js?v=');
  assert.ok(s > 0 && s < c && c < a);
});

// Binders and folders (the lecture job bug): the background lecture + audio job held the set from when it
// was created and saved it every few clips, putting it back out of the binder it had been moved into.
test('a stale copy saved later does not take a set out of its binder or folder', () => {
  const held = { ...base(), updatedAt: T }; // the copy the lecture job holds
  const stored = Sync.place({ ...base(), updatedAt: T + 2000 }, 'b1', 'f1', T + 2000); // moved meanwhile
  held.lecture = { title: 'Cells', sections: [] };
  Sync.beforeSave(held, stored);
  assert.strictEqual(held.binder, 'b1');
  assert.strictEqual(held.folder, 'f1');
  assert.ok(held.lecture); // the job's own change is kept
});

test('moving a set out of a binder still works', () => {
  const stored = Sync.place({ ...base() }, 'b1', 'f1', T + 1000);
  const next = Sync.place(JSON.parse(JSON.stringify(stored)), '', '', T + 2000);
  Sync.beforeSave(next, stored);
  assert.strictEqual(next.binder, undefined);
  assert.strictEqual(next.folder, undefined);
});

test('a stale copy does not undo roadmap progress or stats made since it was read', () => {
  const held = { ...base(), stats: { quizBest: 40 } };
  const stored = { ...base(), roadmap: mastered(T + 5000), stats: { quizBest: 100, mastered: true } };
  Sync.beforeSave(held, stored);
  assert.strictEqual(held.roadmap.checkedAt, T + 5000);
  assert.deepStrictEqual(held.stats, { quizBest: 100, mastered: true });
});

test('starting a roadmap over still wins over the stored progress', () => {
  const stored = { ...base(), roadmap: mastered(T + 5000) };
  const next = { ...base(), roadmap: null, roadmapResetAt: T + 9000 };
  Sync.beforeSave(next, stored);
  assert.strictEqual(next.roadmap, null);
});

test('across devices, the later move wins even if the other copy was saved later', () => {
  const moved = Sync.place({ ...base(), updatedAt: T + 1000 }, 'b1', '', T + 1000);
  const old = { ...base(), name: 'Cells 2', updatedAt: T + 9000 };
  for (const m of [Sync.merge(moved, old), Sync.merge(old, moved)]) {
    assert.strictEqual(m.binder, 'b1');
    assert.strictEqual(m.name, 'Cells 2');
  }
});
