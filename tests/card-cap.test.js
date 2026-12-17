// Card cap: a set with more cards than anyone can study (12 dense pages once made 100) is studied through its
// key cards only. Claude picks them (API.rank); without Claude every topic gets a fair share. No DOM, no network.
// Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(rank) {
  const ctx = { window: {}, document: { addEventListener() {}, querySelector() { return null; } }, console, setTimeout, clearTimeout, Date, Math, AbortController };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games', 'prompts', 'roadmap'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__R = Roadmap; globalThis.__P = Prompts; globalThis.__G = Games;', ctx);
  ctx.API = { hasKey: k => !!k, rank: rank || (async () => { throw new Error('no network'); }) };
  return { Roadmap: ctx.__R, Prompts: ctx.__P, Games: ctx.__G };
}

// `sizes` cards per topic; every card gets one multiple-choice question that names it.
function bigSet(sizes) {
  const topics = sizes.map((_, i) => ({ id: 't' + i, name: 'Topic ' + i }));
  const cards = [], questions = [];
  sizes.forEach((n, t) => { for (let i = 0; i < n; i++) {
    const front = `Fact ${t}-${i}: what is item${t}x${i}?`;
    cards.push({ front, back: `answer${t}x${i}`, topic: 't' + t });
    questions.push({ question: `Pick the meaning of item${t}x${i}`, choices: [`answer${t}x${i}`, 'w1', 'w2', 'w3'], answer: 0, explanation: '', topic: 't' + t, card: front });
  } });
  return { id: 'big', name: 'Dense notes', cards, questions, written: [], topics };
}
const live = (Games, c) => { const ok = Games._kit.liveIn(c); return { cards: c.cards.filter(ok), questions: c.questions.filter(ok) }; };

test('a set at or under the cap is left alone', async () => {
  const { Roadmap } = load();
  const c = bigSet([20, 20]);
  assert.strictEqual(await Roadmap.capCards(c, null), false);
  assert.ok(!c.cardCap);
  assert.ok(c.cards.every(k => !k.excluded));
});

test('without Claude, 100 cards become the cap, with every topic getting a fair share', async () => {
  const { Roadmap, Games } = load();
  const c = bigSet([50, 30, 15, 3, 2]);
  assert.strictEqual(await Roadmap.capCards(c, null), true);
  const l = live(Games, c);
  assert.strictEqual(l.cards.length, Roadmap.CARD_CAP);
  assert.deepStrictEqual(c.cardCap.keep, Roadmap.CARD_CAP);
  assert.strictEqual(c.cardCap.of, 100);
  const per = t => l.cards.filter(k => k.topic === t).length;
  assert.ok(per('t0') > per('t1') && per('t1') > per('t2'), 'bigger topics keep more');
  assert.strictEqual(per('t3'), 2); assert.strictEqual(per('t4'), 2);
  // The left-out cards take their questions along, so the quiz only asks about what is studied.
  assert.strictEqual(l.questions.length, Roadmap.CARD_CAP);
  const kept = new Set(l.cards.map(k => k.front));
  assert.ok(l.questions.every(q => kept.has(q.card)));
  // Left-out cards are not on the Not needed list, and the cap only happens once.
  assert.ok(c.cards.filter(k => k.capped).every(k => k.excluded));
  assert.strictEqual(await Roadmap.capCards(c, null), false);
});

test("Claude's picks are kept, topped up when the list is short, and no topic is left empty", async () => {
  let asked = null;
  const { Roadmap, Games } = load(async a => { asked = a; return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; }); // all from topic 0
  const c = bigSet([60, 30, 10]);
  await Roadmap.capCards(c, { apiKey: 'sk-test', model: 'm' });
  assert.strictEqual(asked.n, Roadmap.CARD_CAP);
  assert.strictEqual(asked.cards.length, 100);
  assert.strictEqual(asked.cards[0].topic, 'Topic 0', 'Claude sees topic names');
  const l = live(Games, c);
  assert.strictEqual(l.cards.length, Roadmap.CARD_CAP);
  for (let i = 0; i < 10; i++) assert.ok(!c.cards[i].excluded, "Claude's pick " + i + ' kept');
  for (const t of ['t0', 't1', 't2']) assert.ok(l.cards.some(k => k.topic === t), t + ' still studied');
});

test('if Claude fails, the cap still happens without it', async () => {
  const { Roadmap, Games } = load();
  const c = bigSet([45, 45]);
  await Roadmap.capCards(c, { apiKey: 'sk-test' });
  assert.strictEqual(live(Games, c).cards.length, Roadmap.CARD_CAP);
});

test('the student can study every card after all, and go back to the key ones', async () => {
  const { Roadmap, Games } = load();
  const c = bigSet([60, 40]);
  await Roadmap.capCards(c, null);
  Roadmap.setCapOff(c, true);
  assert.strictEqual(live(Games, c).cards.length, 100);
  assert.strictEqual(live(Games, c).questions.length, 100);
  Roadmap.setCapOff(c, false);
  assert.strictEqual(live(Games, c).cards.length, Roadmap.CARD_CAP);
});

test('Not needed cards are not counted toward the cap or brought back by it', async () => {
  const { Roadmap, Games } = load();
  const c = bigSet([30, 15]);
  c.cards.slice(0, 10).forEach(k => { k.excluded = true; });
  assert.strictEqual(await Roadmap.capCards(c, null), false, '35 left to study: under the cap');
  const d = bigSet([40, 20]);
  d.cards[0].excluded = true;
  await Roadmap.capCards(d, null);
  Roadmap.setCapOff(d, true);
  assert.ok(d.cards[0].excluded && !d.cards[0].capped, 'still Not needed');
  assert.strictEqual(live(Games, d).cards.length, 59);
});

test('a question that names a studied card is never hidden by word matching with a left-out one', () => {
  const { Games } = load();
  const c = bigSet([2, 2]);
  c.cards[1].back = c.cards[0].back; // two cards with the same answer
  c.cards[1].excluded = true; c.cards[1].capped = true;
  c.questions[0].question = `Pick the meaning of item0x0 and item0x1`;
  assert.ok(!Games._kit.hiddenBy(c).has(c.questions[0]));
  assert.ok(Games._kit.hiddenBy(c).has(c.questions[1]));
});

test('the set prompt asks for at most 40 cards, and the rank prompt lists every card with its topic', () => {
  const { Prompts } = load();
  assert.match(Prompts.SYSTEM, /never more than 40/);
  const text = Prompts.rankContent({ name: 'Dense notes', notes: 'Some notes' }, [{ front: 'A?', back: 'a', topic: 'T' }, { front: 'B?', back: 'b', topic: 'T' }], 1)[0].text;
  assert.match(text, /C0 \[T\]: A\? -> a/);
  assert.match(text, /C1 \[T\]: B\? -> b/);
  assert.match(text, /Pick the 1 cards to keep now/);
  assert.match(text, /<notes>/);
});
