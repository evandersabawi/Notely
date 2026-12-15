// The Roadmap opens with a diagnostic quiz on everything, so only the topics the student is missing get studied
// (no DOM). Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, Date, Math };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap;', ctx);
  return ctx.__R;
}
const Roadmap = load();

function freshSet(nTopics = 3) {
  const topics = Array.from({ length: nTopics }, (_, i) => ({ id: 't' + i, name: 'Topic ' + i }));
  const cards = [];
  topics.forEach(t => { for (let k = 0; k < 8; k++) cards.push({ front: `${t.name} fact ${k}`, back: `answer ${t.id}-${k}`, topic: t.id }); });
  return { id: 'set1', title: 'Test', cards, questions: [], written: [], topics };
}
function result(scores) {
  const answers = [];
  for (const [topic, [right, total]] of Object.entries(scores)) {
    for (let i = 0; i < total; i++) answers.push({ item: { q: `${topic} q${i}`, topic, kind: 'written', answer: 'a' }, correct: i < right, typed: 'x' });
  }
  const score = answers.filter(a => a.correct).length;
  return { answers, score, total: answers.length, pct: Math.round(score / answers.length * 100) };
}

test('a new roadmap starts with a diagnostic quiz on everything, not the flash cards', () => {
  const c = freshSet();
  const step = Roadmap.current(c);
  assert.strictEqual(step.kind, 'quiz');
  assert.strictEqual(step.diagnostic, true);
  assert.deepStrictEqual([...step.topics], []);
  assert.strictEqual(Roadmap._state(c).steps.length, 1);
});

test('the diagnostic asks enough per topic that one lucky guess cannot skip a topic', () => {
  const c = freshSet(3);
  const step = Roadmap.current(c);
  const items = Roadmap.quizItems(c, step);
  const per = {};
  items.forEach(i => { per[i.topic] = (per[i.topic] || 0) + 1; });
  Object.values(per).forEach(n => assert.ok(n >= 4, `${n} questions in a topic`));
  assert.strictEqual(Object.keys(per).length, 3, 'every topic is tested');
});

test('topics the diagnostic shows you know are skipped; only the rest are studied', () => {
  const c = freshSet(3);
  const step = Roadmap.current(c);
  Roadmap.recordQuiz(c, step, result({ t0: [5, 5], t1: [1, 5], t2: [3, 5] }));
  const next = Roadmap.current(c);
  assert.strictEqual(next.kind, 'review');
  assert.deepStrictEqual([...next.topics], ['t1', 't2'], 'weakest first, the known topic left out');
  assert.strictEqual(Roadmap.summary(c).mastered, 1);
  assert.ok(!Roadmap._state(c).steps.some(s => s.kind === 'study'), 'no study-everything step');
});

test('acing the diagnostic goes straight to the final check', () => {
  const c = freshSet(2);
  const step = Roadmap.current(c);
  Roadmap.recordQuiz(c, step, result({ t0: [5, 5], t1: [5, 5] }));
  const next = Roadmap.current(c);
  assert.strictEqual(next.final, true);
  assert.strictEqual(Roadmap.summary(c).status, 'check');
});

test('a topic with nothing to ask is not counted as known without being studied', () => {
  const c = freshSet(2);
  c.cards.filter(k => k.topic === 't1').forEach(k => { k.back = 'a long answer that is far too long to be typed in a quiz'; });
  const step = Roadmap.current(c);
  Roadmap.recordQuiz(c, step, result({ t0: [5, 5] }));
  assert.ok(!(Roadmap._state(c).topics.t1 || {}).mastered);
  const next = Roadmap.current(c);
  assert.strictEqual(next.kind, 'review');
  assert.deepStrictEqual([...next.topics], ['t1']);
});

test('an older roadmap that was never started switches to the diagnostic', () => {
  const c = freshSet();
  Roadmap._state(c).steps.push({ id: 's1', kind: 'study', topics: [], state: 'todo' });
  const step = Roadmap.current(c);
  assert.strictEqual(step.diagnostic, true);
  assert.strictEqual(Roadmap._state(c).steps.length, 1);
});

test('choosing "Study everything first" keeps the study step, then a quiz on everything', () => {
  const c = freshSet();
  Roadmap._state(c).steps.push({ id: 's1', kind: 'study', topics: [], state: 'todo', chosen: true });
  const step = Roadmap.current(c);
  assert.strictEqual(step.kind, 'study');
  step.state = 'done';
  const next = Roadmap.current(c);
  assert.strictEqual(next.kind, 'quiz');
  assert.ok(!next.diagnostic);
});
