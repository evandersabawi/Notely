// Notemon rules (no DOM). Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
global.window = global.window || {};
require('../js/notemon.js');
const E = window.NotemonEngine;
const names = ['A', 'B', 'C', 'D', 'E'];
// Monster always jabs, so we can see whether it got a turn.
function battle() { const S = E.newBattle(names, () => 0.5); S.mon.intent = 'jab'; S.mon.hidden = false; return S; }

test('only Second Wind pushes energy past 3, and that unlocks the Ultra Energy Blast', () => {
  const S = battle();
  ['strike', 'strike'].forEach(m => { S.mon.intent = 'jab'; E.playTurn(S, m, true); });
  S.chain = []; S.mon.hp = S.mon.max;
  assert.strictEqual(S.you.energy, 2);
  E.playTurn(S, 'strike', true); S.mon.hp = S.mon.max;
  assert.strictEqual(S.you.energy, 3, 'plain moves stop at 3');
  assert.ok(!E.canUse(S, 'ultra'));
  S.you.energy = 2; S.chain = []; S.mon.intent = 'jab';
  E.playTurn(S, 'guard', true); S.mon.intent = 'jab';
  const steps = E.playTurn(S, 'guard', true);
  assert.strictEqual(S.you.energy, 4);
  assert.ok(steps.some(s => s.fx === 'overcharge'));
  assert.ok(E.canUse(S, 'ultra'));
  E.playTurn(S, 'strike', true);
  assert.strictEqual(S.you.energy, 4, 'a plain move never takes overcharge away');
});

test('a landed Ultra Energy Blast hits hard, ignores shields and the monster gets no turn', () => {
  const S = battle();
  S.mi = 4; S.mon.max = S.mon.hp = 500; S.mon.shield = 30; S.mon.vanish = true; S.you.energy = 4;
  const hp = S.you.hp;
  const steps = E.playTurn(S, 'ultra', true, 3);
  const hit = steps.find(s => s.fx === 'ultra');
  assert.ok(hit.dmg >= E.MOVES.ultra.lo && hit.dmg <= E.MOVES.ultra.hi);
  assert.strictEqual(S.mon.hp, 500 - hit.dmg);
  assert.strictEqual(S.mon.shield, 0);
  assert.strictEqual(S.you.hp, hp, 'instant: no monster turn');
  assert.strictEqual(S.you.energy, 0);
  assert.strictEqual(S.answered, 3); assert.strictEqual(S.correct, 3);
});

test('a failed Ultra Energy Blast spends the energy and the monster acts', () => {
  const S = battle();
  S.you.energy = 4; S.chain = ['guard'];
  const hp = S.you.hp;
  const steps = E.playTurn(S, 'ultra', false, 1);
  assert.ok(steps.some(s => s.fx === 'fizzle'));
  assert.strictEqual(S.you.energy, 0);
  assert.deepStrictEqual(S.chain, []);
  assert.ok(S.you.hp < hp);
  assert.strictEqual(S.answered, 2); assert.strictEqual(S.correct, 1);
});

test('Finisher spends 3 and keeps leftover overcharge', () => {
  const S = battle(); S.you.energy = 4;
  E.playTurn(S, 'finisher', true);
  assert.strictEqual(S.you.energy, 1);
});
