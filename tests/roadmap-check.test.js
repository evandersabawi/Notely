// The Roadmap's final check: what it takes to pass, and what comes after a miss (no DOM). Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Load the browser scripts the Roadmap is built on into one sandbox, the way index.html does.
function load() {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, Date, Math };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap;', ctx);
  return ctx.__R;
}
const Roadmap = load();

// A set with two topics, each with plenty of cards, already through its learning steps: every topic is
// mastered and the final check is the step to do now.
function readySet(nTopics = 2) {
  const topics = Array.from({ length: nTopics }, (_, i) => ({ id: 't' + i, name: 'Topic ' + i }));
  const cards = [];
  topics.forEach(t => { for (let k = 0; k < 6; k++) cards.push({ front: `${t.name} fact ${k}`, back: `answer ${t.id}-${k}`, topic: t.id }); });
  const c = { id: 'set1', title: 'Test', cards, questions: [], written: [], topics };
  const rm = Roadmap._state(c);
  const at = Date.now();
  rm.steps.push({ id: 's1', kind: 'study', topics: [], state: 'done' });
  rm.steps.push({ id: 's2', kind: 'quiz', topics: [], state: 'done', result: { score: 10, total: 10, missed: [], byTopic: {} } });
  topics.forEach(t => { rm.topics[t.id] = { asked: 5, correct: 5, rounds: 1, mastered: true, everMastered: true, last: { correct: 5, total: 5, at } }; });
  const step = Roadmap.current(c);
  assert.ok(step.final, 'the final check is next');
  return { c, step };
}
// A quiz result with `right` of `total` correct for each topic id.
function result(scores) {
  const answers = [];
  for (const [topic, [right, total]] of Object.entries(scores)) {
    for (let i = 0; i < total; i++) answers.push({ item: { q: `${topic} q${i}`, topic, kind: 'written', answer: 'a' }, correct: i < right, typed: 'x' });
  }
  const score = answers.filter(a => a.correct).length;
  return { answers, score, total: answers.length, pct: Math.round(score / answers.length * 100) };
}
const check = scores => { const { c, step } = readySet(Object.keys(scores).length); Roadmap.recordQuiz(c, step, result(scores)); return { c, step }; };

test('95% overall with at least 2/3 of every topic passes the final check', () => {
  const { c, step } = check({ t0: [20, 20], t1: [19, 20] }); // 97.5% overall, 95% and 100% per topic
  assert.strictEqual(step.result.passed, true);
  assert.strictEqual(Roadmap.summary(c).status, 'mastered');
});

test('exactly 95% overall passes', () => {
  const { step } = check({ t0: [19, 20], t1: [19, 20] });
  assert.strictEqual(step.result.passed, true);
});

test('94% overall fails even with every topic above 2/3', () => {
  const { c, step } = check({ t0: [94, 100], t1: [94, 100] }); // 94%, each topic 94%
  assert.strictEqual(step.result.passed, false);
  assert.notStrictEqual(Roadmap.summary(c).status, 'mastered');
});

test('a topic under 2/3 fails the check even when the overall score is 95% or more', () => {
  const { step } = check({ t0: [3, 5], t1: [20, 20], t2: [20, 20] }); // 43/45 = 96% overall, but t0 is 60%
  assert.strictEqual(step.result.passed, false);
});

test('exactly 2/3 of a topic is enough for that topic', () => {
  const { step } = check({ t0: [2, 3], t1: [20, 20], t2: [20, 20] }); // 42/43 = 98%, t0 exactly 2/3
  assert.strictEqual(step.result.passed, true);
});

test('missing only the overall bar sends the mistakes to a review, not straight to another check', () => {
  const { c } = check({ t0: [21, 25], t1: [21, 25] }); // every topic is still at 80%+, overall 84%
  const next = Roadmap.current(c);
  assert.strictEqual(next.kind, 'review');
  assert.ok(next.polish, 'a polish review of what was missed');
  assert.deepStrictEqual([...next.topics].sort(), ['t0', 't1']);
  assert.notStrictEqual(Roadmap.summary(c).status, 'check');
});

test('a failed check with a topic under 80% reviews that topic', () => {
  const { c } = check({ t0: [3, 5], t1: [20, 20], t2: [20, 20] });
  const next = Roadmap.current(c);
  assert.strictEqual(next.kind, 'review');
  assert.ok(!next.polish);
  assert.deepStrictEqual([...next.topics], ['t0']);
});
