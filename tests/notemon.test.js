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

test('a hot streak fires the monster up, and the intent shows the real damage', () => {
  assert.strictEqual(E.fury(2), 1);
  assert.ok(Math.abs(E.fury(3) - 1.12) < 1e-9);
  assert.strictEqual(E.fury(20), E.fury(6), 'capped');
  for (let i = 0; i < 200; i++) {
    const S = E.newBattle(names, Math.random); S.mi = 2; S.mon.intent = 'jab'; S.mon.hidden = false; S.mon.stun = false; S.streak = 6;
    const d = E.incoming(S, 'strike'), hp = S.you.hp;
    E.playTurn(S, 'strike', false); // a miss still takes the hit the intent showed
    const took = hp - S.you.hp;
    assert.ok(took >= d.lo && took <= d.hi, `${took} in ${d.lo}-${d.hi}`);
    assert.ok(d.hi > Math.round(E.monHi(S)), 'harder than a calm monster');
  }
});

test('secret Finisher combos: Thunder Meteor, Supernova and Guardian Star', () => {
  const secret = id => E.COMBOS.find(k => k.id === id);
  assert.strictEqual(E.comboFor(['blast', 'strike'], 'finisher').id, 'meteor');
  assert.strictEqual(E.comboFor(['blast', 'guard'], 'finisher').id, 'nova');
  assert.strictEqual(E.comboFor(['strike', 'guard'], 'finisher').id, 'guardian');
  assert.strictEqual(E.comboFor(['strike', 'strike'], 'finisher'), null, 'plain Finisher otherwise');
  // Every secret's middle pair must not be a combo itself, or the chain would reset before the Finisher.
  E.COMBOS.filter(k => k.secret).forEach(k => assert.strictEqual(E.comboFor([k.seq[0]], k.seq[1]), null, k.id));
  // Landing the moves for real reaches the secret.
  const S = battle(); S.mon.max = S.mon.hp = 999;
  ['blast', 'guard'].forEach(m => { S.mon.intent = 'jab'; E.playTurn(S, m, true); });
  S.you.energy = 3; S.mon.intent = 'jab';
  const steps = E.playTurn(S, 'finisher', true);
  const hit = steps.find(s => s.fx === 'hit');
  assert.strictEqual(hit.combo.id, 'nova');
  assert.ok(hit.dmg >= Math.round(E.MOVES.finisher.lo * 1.5), 'Supernova hits harder');
  assert.deepStrictEqual(S.secrets, ['nova']);
  assert.ok(secret('nova').secret);
});

test('Thunder Meteor stuns; Guardian Star heals and guards', () => {
  let S = battle(); S.mon.max = S.mon.hp = 999; S.chain = ['blast', 'strike']; S.you.energy = 3;
  let hp = S.you.hp;
  let steps = E.playTurn(S, 'finisher', true);
  assert.ok(steps.some(s => s.fx === 'stunned'));
  assert.strictEqual(S.you.hp, hp, 'stunned monster does nothing');

  S = battle(); S.mon.max = S.mon.hp = 999; S.chain = ['strike', 'guard']; S.you.energy = 3; S.you.hp = 50;
  S.known = ['guardian'];
  const d = E.incoming(S, 'finisher');
  assert.strictEqual(d.why, 'guard');
  steps = E.playTurn(S, 'finisher', true);
  const heal = steps.find(s => s.fx === 'comboHeal'), atk = steps.find(s => s.fx === 'attack');
  assert.strictEqual(heal.heal, 25);
  assert.ok(atk.b > 0, 'Guard blocked part of the hit');
  assert.ok(atk.dmgYou >= d.lo && atk.dmgYou <= d.hi);
});

test('the intent preview keeps undiscovered secrets secret', () => {
  const S = battle(); S.chain = ['blast', 'strike']; S.you.energy = 3;
  assert.notStrictEqual(E.incoming(S, 'finisher').why, 'meteor');
  S.known = ['meteor'];
  assert.strictEqual(E.incoming(S, 'finisher').why, 'meteor');
});

test('three-move combos beat the two-move combo at their end', () => {
  assert.strictEqual(E.comboFor(['strike', 'guard'], 'strike').id, 'riposte', 'not Counter');
  assert.strictEqual(E.comboFor(['blast', 'guard'], 'blast').id, 'prism', 'not Ricochet');
  assert.strictEqual(E.comboFor(['strike', 'strike'], 'blast').id, 'breaker', 'not Thunderclap');
  assert.strictEqual(E.comboFor(['strike', 'strike'], 'guard').id, 'fortress');
  assert.strictEqual(E.comboFor(['strike', 'strike'], 'strike').id, 'triple');
  assert.strictEqual(E.comboFor(['guard'], 'strike').id, 'counter');
  // Every three-move combo's first two moves must not be a combo themselves, or the chain resets before move three.
  E.COMBOS.filter(k => k.seq.length === 3).forEach(k => assert.strictEqual(E.comboFor([k.seq[0]], k.seq[1]), null, k.id));
});

test('combo chains: one more move right after a two-move combo grows it', () => {
  const S = battle(); S.mon.max = S.mon.hp = 999;
  E.playTurn(S, 'blast', true); S.mon.intent = 'jab';
  let steps = E.playTurn(S, 'blast', true); S.mon.intent = 'jab';
  assert.ok(steps.some(s => s.combo && s.combo.id === 'overload'));
  assert.strictEqual(S.lastCombo, 'overload');
  assert.strictEqual(E.nextCombo(S, 'blast').id, 'rapid');
  steps = E.playTurn(S, 'blast', true); S.mon.intent = 'jab';
  const hit = steps.find(s => s.fx === 'hit');
  assert.strictEqual(hit.combo.id, 'rapid');
  assert.strictEqual(hit.burst.length, 6, 'six blasts, shown as one burst');
  assert.strictEqual(hit.dmg, hit.burst.reduce((a, b) => a + b, 0));
  assert.strictEqual(S.lastCombo, null, 'chains don’t grow forever');
  assert.strictEqual(E.nextCombo(S, 'blast'), null);
});

test('a miss breaks a combo chain, and Second Wind never repeats from leftovers', () => {
  const S = battle(); S.mon.max = S.mon.hp = 999;
  S.chain = ['strike']; E.playTurn(S, 'blast', true); S.mon.intent = 'jab';
  assert.strictEqual(S.lastCombo, 'thunder');
  E.playTurn(S, 'blast', false); S.mon.intent = 'jab';
  assert.strictEqual(S.lastCombo, null);
  S.chain = ['guard']; E.playTurn(S, 'guard', true); S.mon.intent = 'jab';
  assert.strictEqual(E.nextCombo(S, 'guard'), null, 'a third Guard is just a Guard');
  assert.strictEqual(E.nextCombo(S, 'strike').id, 'gale');
});

test('Fortress and Riposte block the whole hit; Shield Breaker smashes shields', () => {
  for (const [chain, move] of [[['strike', 'strike'], 'guard'], [['strike', 'guard'], 'strike']]) {
    const S = battle(); S.mon.max = S.mon.hp = 999; S.chain = chain;
    assert.strictEqual(E.incoming(S, move).hi, 0);
    const hp = S.you.hp;
    E.playTurn(S, move, true);
    assert.ok(S.you.hp >= hp, chain.join('+') + move);
  }
  const S = battle(); S.mon.max = S.mon.hp = 999; S.mon.shield = 40; S.chain = ['strike', 'strike'];
  const steps = E.playTurn(S, 'blast', true);
  assert.ok(!steps.some(s => s.fx === 'shield'));
  assert.strictEqual(S.mon.shield, 0);
});
