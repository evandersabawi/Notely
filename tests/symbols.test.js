// Symbol keys under typed answers and "->" → "→" as you type (js/symbols.js), and that every way of
// writing "if P then Q" is marked right (js/marking.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Symbols = require('../js/symbols.js');
const { markWritten } = require('../js/marking.js');

test('the "if P, then Q using symbols" question gets logic keys', () => {
  const keys = Symbols.keysFor({ q: 'Write the conditional statement "if P, then Q" using symbols.', answer: 'P → Q' });
  for (const k of ['→', '↔', '¬', '∧', '∨']) assert.ok(keys.includes(k), k);
  assert.ok(!keys.includes('π'));
  // Asked in symbols even if the answer happens to be written out.
  assert.ok(Symbols.keysFor({ q: 'Write "not P and Q" in symbolic notation.', answer: 'not P and Q' }).includes('¬'));
});

test('other symbol answers get their own keys; ordinary answers get none', () => {
  assert.ok(Symbols.keysFor({ q: 'Union of A and B?', answer: 'A ∪ B' }).includes('∪'));
  assert.ok(Symbols.keysFor({ q: 'x is at most 5', answer: 'x ≤ 5' }).includes('≤'));
  assert.ok(Symbols.keysFor({ q: 'Symbol for change', answer: 'Δ' }).includes('Δ'));
  assert.ok(Symbols.keysFor({ q: 'Products?', answer: 'glucose → pyruvate' }).includes('⇌'));
  assert.deepStrictEqual(Symbols.keysFor({ q: 'Who wrote Animal Farm?', answer: 'George Orwell' }), []);
  assert.deepStrictEqual(Symbols.keysFor({ q: 'What is the chemical symbol for sodium?', answer: 'Na' }), []);
});

test('typing ASCII stand-ins turns them into symbols, keeping the caret', () => {
  const t = s => Symbols.typed(s).value;
  assert.strictEqual(t('P->Q'), 'P→Q');
  assert.strictEqual(t('P -> Q'), 'P → Q');
  assert.strictEqual(t('P <-> Q'), 'P ↔ Q');
  assert.strictEqual(t('P <→'), 'P ↔');   // "<-" then ">" after the first swap
  assert.strictEqual(t('P => Q'), 'P ⇒ Q');
  assert.strictEqual(t('P <=> Q'), 'P ⇔ Q');
  assert.strictEqual(t('P ≤>'), 'P ⇔');   // "<=" became ≤ before ">" came
  assert.strictEqual(t('x >= 5, y != 2'), 'x ≥ 5, y ≠ 2');
  assert.deepStrictEqual(Symbols.typed('P -> Q', 4), { value: 'P → Q', caret: 3 });
  assert.strictEqual(t('just words'), 'just words');
});

test('every way to write "if P then Q" is right, the converse is not', () => {
  for (const answer of ['P → Q', 'P ⇒ Q', 'p -> q']) {
    for (const typed of ['P → Q', 'P -> Q', 'p->q', 'P => Q', 'P ⇒ Q', 'P-->Q', 'if P then Q', 'if p, then q', 'p implies q', 'p only if q', 'q if p']) {
      assert.ok(markWritten(typed, { answer }), `"${typed}" for "${answer}"`);
    }
    for (const typed of ['Q → P', 'q -> p', 'if q then p', 'P ↔ Q', 'P ∧ Q']) assert.ok(!markWritten(typed, { answer }), `"${typed}" not for "${answer}"`);
  }
});
