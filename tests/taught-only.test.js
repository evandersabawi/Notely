// Only quiz what was taught: a question that no studied card or read lesson teaches leaves the quizzes, even when
// the fact check let it through (Roadmap.teachCheck). No DOM, no network. Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(apiStub) {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, Date, Math, AbortController };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'prompts', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap; globalThis.__P = Prompts; globalThis.__G = Games;', ctx);
  ctx.API = apiStub || { hasKey: () => false };
  ctx.Store = { get: async () => null };
  return { Roadmap: ctx.__R, Prompts: ctx.__P, Games: ctx.__G, ctx };
}

// The cellular respiration set from the bug report: no card says where the hydrogen ions go.
function etcSet() {
  const topics = [{ id: 't0', name: 'Cellular respiration' }];
  const cards = [
    { front: 'What does the electron transport chain make?', back: 'Most of the ATP', topic: 't0' },
    { front: 'Where does glycolysis happen?', back: 'In the cytoplasm', topic: 't0' },
    { front: 'What is the final electron acceptor?', back: 'Oxygen', topic: 't0' },
    { front: 'Where does the Krebs cycle happen?', back: 'In the mitochondrial matrix', topic: 't0' },
  ];
  const space = { question: 'Energy from electrons moving down the electron transport chain moves hydrogen ions into which space?', answer: 'Intermembrane space', accepted: [], explanation: '', topic: 't0' };
  const oxy = { question: 'Which molecule accepts electrons at the end of the chain?', answer: 'Oxygen', accepted: [], explanation: '', topic: 't0' };
  const named = { question: 'Where in the cell does glycolysis take place?', choices: ['Cytoplasm', 'Matrix', 'Nucleus', 'Stroma'], answer: 0, explanation: '', topic: 't0', card: 'Where does glycolysis happen?' };
  const c = { id: 'set1', name: 'Science Chapter 5', cards, questions: [named], written: [space, oxy], topics };
  Roadmap0._state(c).steps.push({ id: 's1', kind: 'study', topics: [], state: 'done' });
  return { c, space, oxy, named };
}
const { Roadmap: Roadmap0, Prompts, Games } = load();
const quizQs = (R, c) => R.quizItems(c, { id: 'q', kind: 'quiz', topics: ['t0'], state: 'todo' }).map(i => i.q);

test('questions that already name a studied card are settled; the rest go to Claude', () => {
  const { c, space, oxy, named } = etcSet();
  const qs = Roadmap0.teachCandidates(c).qs;
  assert.ok(qs.includes(space) && qs.includes(oxy));
  assert.ok(!qs.includes(named));
});

test('a question nothing teaches leaves every quiz and Notemon; one a card teaches gets linked to it', () => {
  const { c, space, oxy } = etcSet();
  const lessons = Roadmap0.teachCandidates(c).lessons;
  const n = Roadmap0.applyTaught(c, [{ question: space.question, by: null }, { question: oxy.question, by: { card: 'What is the final electron acceptor?' } }], lessons);
  assert.strictEqual(n, 1);
  assert.strictEqual(space.untaught, true);
  assert.strictEqual(oxy.card, 'What is the final electron acceptor?');
  for (let i = 0; i < 30; i++) assert.ok(!quizQs(Roadmap0, c).includes(space.question));
  assert.ok(!Games._kit.buildWritten(c, 999).some(i => i.q === space.question), 'not in Notemon either');
  assert.ok(!Roadmap0.teachCandidates(c).qs.includes(oxy), 'settled');
});

test('a question taught by a review lesson the student read stays; an unread lesson does not count', () => {
  const { c, space } = etcSet();
  const rm = Roadmap0._state(c);
  const review = { id: 's2', kind: 'review', topics: ['t0'], state: 'todo', lesson: { lessons: [{ topic: 't0', paragraphs: ['The chain pumps hydrogen ions into the intermembrane space.'], keyPoints: [], tip: '' }] } };
  rm.steps.push(review);
  assert.strictEqual(Roadmap0.teachCandidates(c).lessons.length, 0, 'not read yet');
  review.state = 'done';
  const cand = Roadmap0.teachCandidates(c);
  assert.strictEqual(cand.lessons.length, 1);
  assert.match(cand.lessons[0].text, /intermembrane space/);
  Roadmap0.applyTaught(c, [{ question: space.question, by: { lesson: 0 } }], cand.lessons);
  assert.strictEqual(space.taught, 's2');
  assert.ok(!space.untaught);
  assert.ok(!Roadmap0.teachCandidates(c).qs.includes(space));
});

test('an untaught question is asked about again once the cards change (Restore, Study all cards)', () => {
  const { c, space } = etcSet();
  Roadmap0.applyTaught(c, [{ question: space.question, by: null }], []);
  assert.ok(Roadmap0.teachCandidates(c).qs.includes(space), 'still a candidate');
});

test('teachCheck sends the studied cards and read lessons, marks the result, and does not ask twice', async () => {
  const calls = [];
  const stub = {
    hasKey: () => true,
    taught: async args => { calls.push(args); return args.questions.map(q => ({ question: q.question, by: /space/.test(q.question) ? null : { card: 'What is the final electron acceptor?' } })); },
  };
  const { Roadmap } = load(stub);
  const { c, space, oxy } = etcSet();
  const saved = [];
  const ctx = { settings: () => ({ apiKey: 'k', model: 'm' }), save: async x => saved.push(x) };
  // A capped card is not studied, so it must not count as teaching anything.
  c.cards.push({ front: 'What does the chain pump across the inner membrane?', back: 'Protons (H+)', topic: 't0', excluded: true, capped: true });
  await Roadmap.teachCheck(c, ctx);
  assert.strictEqual(calls.length, 1);
  assert.ok(!calls[0].cards.some(k => /pump/.test(k.front)), 'left-out cards are not sent as studied');
  assert.strictEqual(space.untaught, true);
  assert.strictEqual(oxy.card, 'What is the final electron acceptor?');
  assert.ok(c.taughtSig);
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(Roadmap.teachCheck(c, ctx), null, 'nothing changed, not asked again');
  // "Study all cards": the left-out card is studied now, so the untaught question is checked again.
  delete c.cards[4].excluded;
  stub.taught = async args => { calls.push(args); return args.questions.map(q => ({ question: q.question, by: { card: 'What does the chain pump across the inner membrane?' } })); };
  await Roadmap.teachCheck(c, ctx);
  assert.strictEqual(calls.length, 2);
  assert.ok(!space.untaught);
  assert.strictEqual(space.card, 'What does the chain pump across the inner membrane?');
});

test('the prompt lists cards, lessons and questions with numbers Claude can name', () => {
  const text = Prompts.taughtContent([{ front: 'F', back: 'B' }], ['lesson text'], [{ question: 'Q?', answer: 'A' }])[0].text;
  assert.match(text, /C0: F -> B/);
  assert.match(text, /L0: lesson text/);
  assert.match(text, /Q0: Q\? \(answer: A\)/);
  assert.match(Prompts.TAUGHT_SYSTEM, /none/);
});
