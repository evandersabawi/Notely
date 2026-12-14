// Roadmap quizzes: typed (written) answers are at most half of every quiz. Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Date, Icons: { icon: () => '' }, document: {}, window: {}, localStorage: { getItem() {}, setItem() {} } });
  for (const f of ['marking.js', 'games.js', 'roadmap.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/^const (\w+) =/m, 'var $1 ='), ctx);
  return ctx.Roadmap;
}
const Roadmap = load();

// A set like the ones Claude writes: most cards have a short answer (so they can also be typed), a few
// multiple-choice and several written questions per topic.
function makeSet(nTopics = 5) {
  const topics = Array.from({ length: nTopics }, (_, i) => ({ id: 't' + i, name: 'Topic ' + i }));
  const c = { topics, cards: [], questions: [], written: [] };
  let k = 0;
  for (const t of topics) {
    for (let i = 0; i < 7; i++, k++) c.cards.push({ front: `Prompt ${k} alpha${k}?`, back: i < 6 ? `term${k}` : `a longer answer about thing ${k}`, wrong: [`w${k}a`, `w${k}b`, `w${k}c`], topic: t.id });
    for (let i = 0; i < 3; i++) c.questions.push({ question: `MC ${t.id} ${i}?`, choices: ['a' + i, 'b', 'c', 'd'], answer: 0, topic: t.id });
    for (let i = 0; i < 4; i++) c.written.push({ question: `W ${t.id} ${i}?`, answer: `ans${t.id}${i}`, topic: t.id });
  }
  return c;
}

test('no quiz is more than half typed answers, even after many rounds of mistakes on typed answers', () => {
  for (let run = 0; run < 60; run++) {
    const c = makeSet(run % 2 ? 5 : 8);
    for (let s = 0; s < 14; s++) {
      const step = Roadmap.current(c);
      if (!step) break;
      if (step.kind !== 'quiz') { step.state = 'done'; continue; }
      const items = Roadmap.quizItems(c, step);
      const w = items.filter(i => i.kind === 'written').length;
      assert.ok(items.length > 0);
      assert.ok(w * 2 <= items.length, `${w} of ${items.length} typed (${JSON.stringify(step)})`);
      assert.ok(w > 0, 'typed answers still appear');
      // Typed answers are missed far more often, which pushes them to the front of the next quiz.
      const answers = items.map(item => ({ item, correct: Math.random() < (item.kind === 'written' ? 0.4 : 0.85), typed: 'x', picked: 0 }));
      const score = answers.filter(a => a.correct).length;
      step.result = { score, total: items.length, missed: answers.filter(a => !a.correct).map(a => ({ q: a.item.q, topic: a.item.topic })) };
      Roadmap.recordQuiz(c, step, { score, total: items.length, pct: score / items.length * 100, answers });
      step.state = 'done';
    }
  }
});

test('a full quiz is close to half typed answers and keeps its length', () => {
  const c = makeSet(5);
  c.roadmap = { v: 1, steps: [{ id: 's1', kind: 'quiz', topics: [], state: 'todo' }], topics: {}, seen: {} };
  const items = Roadmap.quizItems(c, c.roadmap.steps[0]);
  assert.strictEqual(items.length, 15);
  assert.strictEqual(items.filter(i => i.kind === 'written').length, 7);
});

test('a topic with no multiple choice is trimmed so the quiz stays at half', () => {
  const c = makeSet(3);
  // Topic t0 has only written questions: no multiple choice and no cards.
  c.questions = c.questions.filter(q => q.topic !== 't0');
  c.cards = c.cards.filter(k => k.topic !== 't0');
  c.roadmap = { v: 1, steps: [{ id: 's1', kind: 'quiz', topics: [], state: 'todo' }], topics: {}, seen: {} };
  const items = Roadmap.quizItems(c, c.roadmap.steps[0]);
  const w = items.filter(i => i.kind === 'written').length;
  assert.ok(w * 2 <= items.length, `${w} of ${items.length}`);
  assert.ok(items.some(i => i.topic === 't0'), 't0 still gets a question');
  assert.ok(items.filter(i => i.topic === 't0').length < 3, 't0 was trimmed');
});
