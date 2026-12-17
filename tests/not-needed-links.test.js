// "Not needed": Claude's questions on a dropped card's fact leave the quizzes with it, even when they don't
// name the card (a review step writes its questions before the student drops a card). No DOM, no network.
// Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, Date, Math };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'prompts', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap; globalThis.__P = Prompts;', ctx);
  return { Roadmap: ctx.__R, Prompts: ctx.__P };
}
const { Roadmap, Prompts } = load();

// A photosynthesis set whose CAM card is marked Not needed, and a review question on it that doesn't name the card.
function camSet() {
  const topics = [{ id: 't0', name: 'Plant adaptations' }];
  const cards = [
    { front: 'When do CAM plants open their stomata?', back: 'At night', topic: 't0', excluded: true },
    { front: 'What do C4 plants use to fix CO2 first?', back: 'PEP carboxylase', topic: 't0' },
    { front: 'Where does the Calvin cycle happen?', back: 'In the stroma', topic: 't0' },
  ];
  const cam = { question: 'Why is opening stomata at night an advantage for CAM plants in arid conditions?',
    choices: ['Water loss is minimized at night', 'CO2 can only enter leaves at night', 'Photosynthesis happens only at night', 'Their enzymes work only above 35°C'],
    answer: 0, explanation: '', topic: 't0', origin: 's3' };
  const c4 = { question: 'Which enzyme first fixes CO2 in C4 plants?', choices: ['PEP carboxylase', 'Rubisco', 'ATP synthase', 'Amylase'], answer: 0, explanation: '', topic: 't0' };
  const c = { id: 'set1', name: 'Science Chapter 4', cards, questions: [cam, c4], written: [], topics };
  const rm = Roadmap._state(c);
  rm.steps.push({ id: 's1', kind: 'study', topics: [], state: 'done' });
  return { c, cam, c4 };
}
const quizQs = c => Roadmap.quizItems(c, { id: 'q', kind: 'quiz', topics: ['t0'], state: 'todo' }).map(i => i.q);

test('the word matching alone misses a question that asks about the dropped fact in other words', () => {
  const { c, cam } = camSet();
  const left = Roadmap.linkCandidates(c).qs;
  assert.ok(left.includes(cam), 'still a candidate for Claude to check');
});

test("a question Claude links to a Not needed card leaves the quiz, and comes back with Restore", () => {
  const { c, cam, c4 } = camSet();
  const n = Roadmap.linkQuestions(c, [{ question: cam.question, card: 'When do CAM plants open their stomata?' }]);
  assert.strictEqual(n, 1);
  assert.strictEqual(cam.card, 'When do CAM plants open their stomata?');
  assert.ok(!c4.card, 'other questions untouched');
  for (let i = 0; i < 20; i++) assert.ok(!quizQs(c).includes(cam.question), 'not in the quiz');
  assert.ok(!Roadmap.linkCandidates(c).qs.includes(cam), 'not sent to Claude again');
  delete c.cards[0].excluded; // Restore
  let back = false;
  for (let i = 0; i < 20 && !back; i++) back = quizQs(c).includes(cam.question);
  assert.ok(back, 'back in the quiz after Restore');
});

test('links only name cards that are marked Not needed, and never replace a card a question already names', () => {
  const { c, cam, c4 } = camSet();
  c4.card = 'What do C4 plants use to fix CO2 first?';
  const n = Roadmap.linkQuestions(c, [
    { question: cam.question, card: 'What do C4 plants use to fix CO2 first?' }, // an active card: ignored
    { question: c4.question, card: 'When do CAM plants open their stomata?' }, // already names a card: kept
  ]);
  assert.strictEqual(n, 0);
  assert.ok(!cam.card);
  assert.strictEqual(c4.card, 'What do C4 plants use to fix CO2 first?');
});

test('a review lesson is told which cards on its topics are Not needed', () => {
  const { c } = camSet();
  const focus = [{ name: 'Plant adaptations', accuracy: 50, cards: c.cards.filter(k => !k.excluded), dropped: c.cards.filter(k => k.excluded), missed: [], asked: [] }];
  const text = Prompts.reviewContent(c, focus)[0].text;
  assert.match(text, /marked "Not needed"[^\n]*\n- When do CAM plants open their stomata\? -> At night/);
  const content = Prompts.linksContent([{ front: 'A', back: 'B' }], [{ question: 'Q?', answer: 'x' }])[0].text;
  assert.match(content, /C0: A -> B/);
  assert.match(content, /Q0: Q\? \(answer: x\)/);
});
