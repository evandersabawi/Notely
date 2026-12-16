// Notemon rules (no DOM). Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
global.window = global.window || {};
require('../js/notemon.js');
const E = window.NotemonEngine;
const names = ['A', 'B', 'C', 'D', 'E'];
// Monster always jabs, so we can see whether it got a turn.
function battle() { const S = E.newBattle(names, () => 0.5); S.mon.intent = 'jab'; S.mon.hidden = false; return S; }

test('Second Wind pushes energy past 3, and that unlocks the Ultra Energy Blast', () => {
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
  assert.ok(!E.canUse(S, 'volt'), 'only one of the two at a time');
  E.playTurn(S, 'strike', true);
  assert.strictEqual(S.you.energy, 4, 'a plain move never takes overcharge away');
});

// Any move, then Thunderclap (Strike, Blast), then Chain Lightning (Blast): the lightning's extra energy spills past full.
function chainLightning(first) {
  const S = battle(); S.mon.max = S.mon.hp = 999;
  const all = [];
  for (const m of [first, 'strike', 'blast', 'blast']) { S.mon.intent = 'jab'; S.mon.hidden = false; S.mon.stun = false; all.push(...E.playTurn(S, m, true)); }
  return { S, all };
}

test('Chain Lightning overcharges you and unlocks the Ultra Lightning Blast', () => {
  const { S, all } = chainLightning('blast');
  assert.ok(all.some(s => s.combo && s.combo.id === 'thunder'));
  assert.ok(all.some(s => s.combo && s.combo.id === 'arc'));
  assert.strictEqual(S.you.energy, 4);
  assert.strictEqual(S.you.over, 'volt');
  assert.ok(all.some(s => s.fx === 'overcharge' && s.volt));
  assert.ok(E.canUse(S, 'volt'));
  assert.ok(!E.canUse(S, 'ultra'), 'only one of the two at a time');
});

test('Chain Lightning below full just adds one energy', () => {
  const S = battle(); S.mon.max = S.mon.hp = 999;
  S.lastCombo = 'thunder'; S.you.energy = 0;
  E.playTurn(S, 'blast', true);
  assert.strictEqual(S.you.energy, 2);
  assert.ok(!E.canUse(S, 'volt'));
});

test('the last overcharge decides which hidden move you get', () => {
  const S = battle(); S.mon.max = S.mon.hp = 999; S.you.energy = 4; S.you.over = 'volt';
  S.mon.intent = 'jab'; E.playTurn(S, 'guard', true); S.mon.intent = 'jab';
  const steps = E.playTurn(S, 'guard', true); // Second Wind
  assert.ok(steps.some(s => s.fx === 'overcharge' && !s.volt), 'says the charge changed');
  assert.ok(E.canUse(S, 'ultra')); assert.ok(!E.canUse(S, 'volt'));
});

test('a landed Ultra Lightning Blast strikes 5 bolts, ignores shields, and stuns', () => {
  const S = battle();
  S.mi = 4; S.mon.max = S.mon.hp = 500; S.mon.shield = 30; S.mon.vanish = true; S.you.energy = 4; S.you.over = 'volt';
  const hp = S.you.hp;
  const steps = E.playTurn(S, 'volt', true, 3);
  const hit = steps.find(s => s.fx === 'ultra');
  assert.ok(hit.volt);
  assert.strictEqual(hit.bolts.length, E.VOLT_BOLTS);
  assert.strictEqual(hit.dmg, hit.bolts.reduce((a, b) => a + b, 0));
  assert.ok(hit.bolts[4] > hit.bolts[0], 'the last bolt is the biggest');
  assert.strictEqual(S.mon.hp, 500 - hit.dmg);
  assert.strictEqual(S.mon.shield, 0);
  assert.strictEqual(S.you.hp, hp, 'instant: no monster turn');
  assert.ok(S.mon.stun && hit.stunned, 'and it skips its next turn too');
  assert.strictEqual(S.you.energy, 0); assert.strictEqual(S.you.over, null);
  S.mon.intent = 'jab';
  const next = E.playTurn(S, 'strike', true);
  assert.ok(next.some(s => s.fx === 'stunned'));
  assert.strictEqual(S.you.hp, hp);
});

test('a failed Ultra Lightning Blast fizzles like the other one', () => {
  const S = battle(); S.you.energy = 4; S.you.over = 'volt';
  const steps = E.playTurn(S, 'volt', false, 2);
  assert.ok(steps.some(s => s.fx === 'fizzle' && s.volt));
  assert.strictEqual(S.you.energy, 0);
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

// ---- monster ultimates ----
function ultReady(hp = 80) {
  const S = battle(); S.mon.max = 100; S.mon.hp = 100; S.you.hp = hp;
  S.mon.intent = 'ultimate'; S.mon.ultCharging = true; S.mon.ultUsed = true; S.mon.hidden = false;
  return S;
}

test('a monster charges its ultimate for a turn (doing nothing else), never hidden, once per monster', () => {
  const S = battle(); S.mon.max = 100; S.mon.hp = 20; // below ULT_SURE, so it must charge next
  S.mon.intent = 'jab'; E.playTurn(S, 'guard', true);
  assert.strictEqual(S.mon.intent, 'ultCharge'); assert.strictEqual(S.mon.hidden, false);
  const hp = S.you.hp, steps = E.playTurn(S, 'guard', true);
  assert.ok(steps.some(s => s.fx === 'ultCharge'));
  assert.strictEqual(S.you.hp, Math.min(100, hp + 3), 'charging turn deals no damage');
  assert.strictEqual(S.mon.intent, 'ultimate');
  E.playTurn(S, 'blast', false);
  assert.ok(S.mon.ultUsed); assert.notStrictEqual(S.mon.intent, 'ultCharge');
});

test('the ultimate takes half your current HP, ignoring fury, and can never knock you out alone', () => {
  const S = ultReady(80); S.streak = 6;
  assert.deepStrictEqual([E.incoming(S).lo, E.incoming(S).hi], [40, 40]);
  const steps = E.playTurn(S, 'strike', false);
  const hit = steps.find(s => s.ultimate);
  assert.strictEqual(hit.dmgYou, 40); assert.strictEqual(S.you.hp, 40);
  const S1 = ultReady(1); E.playTurn(S1, 'strike', false);
  assert.strictEqual(S1.you.hp, 1);
});

test('Guard halves the ultimate, Counter dodges it, a stun breaks it', () => {
  const g = ultReady(81); // Guard heals 3 first: 84 -> half is 42 -> Guard halves it to 21
  assert.strictEqual(E.incoming(g, 'guard').hi, 21);
  E.playTurn(g, 'guard', true);
  assert.strictEqual(g.you.hp, 84 - 21);
  const c = ultReady(80); c.chain = ['guard'];
  assert.strictEqual(E.incoming(c, 'strike').hi, 0);
  E.playTurn(c, 'strike', true); assert.strictEqual(c.you.hp, 80);
  const t = ultReady(80); t.chain = ['strike'];
  const steps = E.playTurn(t, 'blast', true);
  assert.ok(steps.some(s => s.fx === 'ultBreak'));
  assert.strictEqual(t.you.hp, 80); assert.strictEqual(t.mon.ultCharging, false); assert.notStrictEqual(t.mon.intent, 'ultimate');
});

test('a Lucky star crit is marked as a sure crit', () => {
  const S = battle(); S.mon.max = S.mon.hp = 500; S.you.lucky = true;
  const hit = E.playTurn(S, 'strike', true).find(s => s.fx === 'hit');
  assert.ok(hit.crit && hit.sure);
});

test('secret Finisher combos: Thunder Meteor, Supernova and Guardian Star', () => {
  const secret = id => E.COMBOS.find(k => k.id === id);
  assert.strictEqual(E.comboFor(['blast', 'strike'], 'finisher').id, 'meteor');
  assert.strictEqual(E.comboFor(['blast', 'guard'], 'finisher').id, 'nova');
  assert.strictEqual(E.comboFor(['strike', 'guard'], 'finisher').id, 'guardian');
  assert.strictEqual(E.comboFor(['strike', 'strike'], 'finisher').id, 'phantom');
  assert.strictEqual(E.comboFor(['guard', 'blast'], 'finisher'), null, 'plain Finisher otherwise');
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

// ---- the ten species and the random line-up ----
test('each battle draws 5 different species out of 10, in a random order', () => {
  const seen = new Set(), orders = new Set();
  for (let i = 0; i < 200; i++) {
    const S = E.newBattle(names);
    assert.strictEqual(S.lineup.length, 5);
    assert.strictEqual(new Set(S.lineup).size, 5, 'no species twice in one run');
    S.lineup.forEach(k => { assert.ok(k >= 0 && k < E.SPECIES_COUNT); seen.add(k); });
    orders.add(S.lineup.join());
    assert.strictEqual(S.sp, S.lineup[0]);
  }
  assert.strictEqual(E.SPECIES_COUNT, 10);
  assert.strictEqual(seen.size, 10, 'every species turns up');
  assert.ok(orders.size > 100, 'line-ups are shuffled');
  assert.strictEqual(E.ULTS.length, 10);
});

test('HP depends on the slot, not the species; the last slot is the boss', () => {
  const a = E.newBattle(names, Math.random, [9, 0, 1, 2, 3]), b = E.newBattle(names, Math.random, [0, 9, 1, 2, 3]);
  assert.strictEqual(a.mon.max, b.mon.max);
  assert.strictEqual(a.sp, 9); assert.strictEqual(b.sp, 0);
  // Knock out monster 1: the next one is the next species in the line-up.
  a.you.energy = 3; a.mon.hp = 1; a.mon.intent = 'jab'; E.playTurn(a, 'finisher', true);
  assert.strictEqual(a.mi, 1); assert.strictEqual(a.sp, 0); assert.strictEqual(a.caught[0].index, 9, 'caught list remembers the species');
  // A boss of any species gets angry at half HP.
  const S = E.newBattle(names, () => 0.5, [0, 1, 2, 3, 6]);
  S.mi = 4; S.sp = 6; S.mon.max = S.mon.hp = 100; S.mon.intent = 'jab'; S.mon.hidden = false;
  S.mon.hp = 52; E.playTurn(S, 'strike', true);
  assert.ok(S.mon.phase2 && S.mon.enraged);
});

function as(sp, intent) { const S = E.newBattle(names, () => 0.5, [sp, 0, 1, 2, 3]); S.mon.intent = intent; S.mon.hidden = false; S.mon.max = S.mon.hp = 300; return S; }

test('puffcap spores poison you for 3 turns, unless you Guard', () => {
  const S = as(5, 'spores');
  E.playTurn(S, 'strike', true);
  assert.strictEqual(S.you.poison, E.POISON_TURNS - 1, 'ticked once already');
  const T = as(5, 'spores'); E.playTurn(T, 'guard', true);
  assert.strictEqual(T.you.poison, 0);
});

test('the crab’s spiky shell pricks back plain hits, but not combos or the Finisher', () => {
  const S = as(6, 'shell'), hp = S.you.hp;
  const steps = E.playTurn(S, 'strike', true);
  const th = steps.find(s => s.fx === 'thorns'), hit = steps.find(s => s.fx === 'hit');
  assert.ok(th && th.dmgYou === Math.round(hit.dmg * E.SPIKE_SHARE));
  assert.ok(S.you.hp < hp - th.dmgYou + 1);
  const F = as(6, 'shell'); F.you.energy = 3;
  assert.ok(!E.playTurn(F, 'finisher', true).some(s => s.fx === 'thorns'));
  const C = as(6, 'shell'); C.chain = ['guard'];
  assert.ok(!E.playTurn(C, 'strike', true).some(s => s.fx === 'thorns'), 'Counter is a combo');
  const G = as(6, 'shell');
  assert.ok(!E.playTurn(G, 'guard', true).some(s => s.fx === 'thorns'));
});

test('the golem’s quake breaks your chain unless you Guard', () => {
  const T = as(7, 'quake'); T.chain = ['guard', 'blast'].slice(1); // blast, then strike: no combo
  const steps = E.playTurn(T, 'strike', true);
  assert.deepStrictEqual(T.chain, []);
  assert.ok(steps.some(s => s.broke));
  const G = as(7, 'quake'); G.chain = ['strike']; G.lastCombo = null;
  E.playTurn(G, 'guard', true); // strike, guard: no combo, chain kept
  assert.deepStrictEqual(G.chain, ['strike', 'guard']);
});

test('the owl rewinds half the damage you dealt that turn', () => {
  const S = as(8, 'rewind');
  const steps = E.playTurn(S, 'strike', true);
  const hit = steps.find(s => s.fx === 'hit'), rw = steps.find(s => s.fx === 'rewind');
  assert.strictEqual(rw.n, Math.round(hit.dmg * E.REWIND_SHARE));
  assert.strictEqual(S.mon.hp, 300 - hit.dmg + rw.n);
});

test('the kraken’s ink hides its next 2 moves, and the rising tide makes it hit harder', () => {
  const S = as(9, 'ink');
  E.playTurn(S, 'guard', true);
  assert.ok(S.mon.hidden && S.mon.inkedNow);
  E.playTurn(S, 'guard', true);
  assert.ok(S.mon.hidden && S.mon.inkedNow);
  const T = as(9, 'jab'), before = E.incoming(T);
  T.mon.tide = 2;
  const after = E.incoming(T);
  assert.ok(after.hi > before.hi);
  const U = as(9, 'tide'); E.playTurn(U, 'guard', true);
  assert.strictEqual(U.mon.tide, 1);
});

test('balance with random line-ups stays near the targets', () => {
  const r8 = E.simulate(0.8, 1500).winRate, r9 = E.simulate(0.9, 1500).winRate, c = E.simulate(1, 800, 'careful').winRate;
  assert.ok(r8 > 0.45 && r8 < 0.62, '80%: ' + r8);
  assert.ok(r9 > 0.68 && r9 < 0.86, '90%: ' + r9);
  assert.ok(c > 0.92, 'careful: ' + c);
});

test('you can turn down a combo and just do the normal hit', () => {
  const S = battle();
  S.chain = ['strike']; S.mon.hp = S.mon.max = 500;
  assert.strictEqual(E.nextCombo(S, 'blast').id, 'thunder');
  assert.strictEqual(E.nextCombo(S, 'blast', true), null);
  assert.strictEqual(E.incoming(S, 'blast').why, 'thunder');
  assert.notStrictEqual(E.incoming(S, 'blast', true).why, 'thunder', 'the preview drops the stun when you decline');
  const combos = S.combos, steps = E.playTurn(S, 'blast', true, 1, true);
  assert.ok(!steps.some(s => s.combo), 'no combo fired');
  assert.strictEqual(S.combos, combos);
  assert.ok(!S.mon.stun, 'no Thunderclap stun');
  assert.deepStrictEqual(S.chain, ['strike', 'blast'], 'the move still joins the chain');
  assert.strictEqual(S.lastCombo, null);
});

test('turning down a combo chain lets the waiting combo go', () => {
  const S = battle();
  S.chain = []; S.lastCombo = 'overload'; S.mon.hp = S.mon.max = 500;
  assert.strictEqual(E.nextCombo(S, 'blast').id, 'rapid');
  const steps = E.playTurn(S, 'blast', true, 1, true);
  assert.ok(!steps.some(s => s.combo));
  assert.strictEqual(S.lastCombo, null);
  assert.deepStrictEqual(S.chain, ['blast']);
});

test('a declined three-move combo stays ready for the next move', () => {
  const S = battle();
  S.chain = ['strike', 'strike']; S.mon.hp = S.mon.max = 500;
  E.playTurn(S, 'strike', true, 1, true);
  assert.deepStrictEqual(S.chain, ['strike', 'strike']);
  assert.strictEqual(E.nextCombo(S, 'strike').id, 'triple');
});

test('bonus steps say which hits were doubled or crits, so the animations can power up', () => {
  const S = battle(); S.you.double = true; S.you.lucky = true; S.mon.hp = S.mon.max = 999;
  const hit = E.playTurn(S, 'strike', true).find(s => s.fx === 'hit');
  assert.ok(hit.doubled && hit.crit && hit.sure);
  const U = battle(); U.you.energy = E.OVERCHARGE; U.you.double = true; U.mon.hp = U.mon.max = 999;
  const ub = E.playTurn(U, 'ultra', true, 3).find(s => s.fx === 'ultra');
  assert.ok(ub.doubled, 'Ultra Energy Blast step is marked doubled');
  assert.ok(ub.dmg >= E.MOVES.ultra.lo * 2);
});

// ---- charged Finishers (Finisher while overcharged): 5 timed questions, 7 seconds each ----
test('overcharged, the Finisher becomes the Overdrive Finisher; supercharged, the Storm Finisher', () => {
  const S = battle();
  S.you.energy = 3;
  assert.strictEqual(E.chargedFinisher(S), null, 'a full 3 is just the Finisher');
  S.you.energy = 4; S.you.over = 'ultra';
  assert.strictEqual(E.chargedFinisher(S), 'overdrive');
  assert.ok(E.canUse(S, 'overdrive')); assert.ok(!E.canUse(S, 'stormfin'));
  S.you.over = 'volt';
  assert.strictEqual(E.chargedFinisher(S), 'stormfin');
  assert.ok(E.canUse(S, 'stormfin')); assert.ok(!E.canUse(S, 'overdrive'));
  assert.strictEqual(E.questionsFor('stormfin'), 5); assert.strictEqual(E.secondsFor('overdrive'), 7);
  assert.strictEqual(E.questionsFor('ultra'), 3); assert.strictEqual(E.secondsFor('volt'), 10);
});

test('a landed Overdrive Finisher is colossal, instant, ignores shields and heals you', () => {
  const S = battle();
  S.mi = 4; S.mon.max = S.mon.hp = 900; S.mon.shield = 30; S.mon.vanish = true; S.you.energy = 4; S.you.over = 'ultra'; S.you.hp = 50;
  const steps = E.playTurn(S, 'overdrive', true, 5);
  const hit = steps.find(s => s.fx === 'ultra');
  assert.strictEqual(hit.kind, 'overdrive');
  assert.ok(hit.dmg >= E.MOVES.overdrive.lo && hit.dmg <= E.MOVES.overdrive.hi);
  assert.ok(hit.dmg > E.MOVES.ultra.hi, 'stronger than the Ultra Energy Blast');
  assert.strictEqual(S.mon.hp, 900 - hit.dmg);
  assert.strictEqual(S.mon.shield, 0);
  assert.strictEqual(S.you.hp, 75, 'healed 25 and the monster got no turn');
  assert.strictEqual(hit.heal, 25);
  assert.strictEqual(S.you.energy, 0); assert.strictEqual(S.you.over, null);
  assert.strictEqual(S.answered, 5); assert.strictEqual(S.correct, 5);
});

test('a landed Storm Finisher stuns, so the monster misses its next turn too', () => {
  const S = battle();
  S.mon.max = S.mon.hp = 900; S.you.energy = 4; S.you.over = 'volt';
  const hit = E.playTurn(S, 'stormfin', true, 5).find(s => s.fx === 'ultra');
  assert.strictEqual(hit.kind, 'stormfin'); assert.ok(hit.stunned);
  assert.ok(hit.dmg >= E.MOVES.stormfin.lo && hit.dmg <= E.MOVES.stormfin.hi);
  const hp = S.you.hp;
  const next = E.playTurn(S, 'strike', true);
  assert.ok(next.some(s => s.fx === 'stunned' || s.fx === 'ultBreak'));
  assert.strictEqual(S.you.hp, hp);
});

test('a failed charged Finisher fizzles, spends everything and the monster acts', () => {
  const S = battle(); S.you.energy = 4; S.you.over = 'ultra';
  const hp = S.you.hp;
  const steps = E.playTurn(S, 'overdrive', false, 3);
  assert.ok(steps.some(s => s.fx === 'fizzle' && s.kind === 'overdrive'));
  assert.strictEqual(S.you.energy, 0);
  assert.strictEqual(S.answered, 4); assert.strictEqual(S.correct, 3);
  assert.ok(S.you.hp < hp);
});

test('double damage doubles a charged Finisher', () => {
  const S = battle(); S.mon.max = S.mon.hp = 999; S.you.energy = 4; S.you.over = 'volt'; S.you.double = true;
  const hit = E.playTurn(S, 'stormfin', true, 5).find(s => s.fx === 'ultra');
  assert.ok(hit.doubled && hit.dmg >= E.MOVES.stormfin.lo * 2);
});

// ---- more combo chains and secrets (Thunder Fist, Cyclone, Rebound Kick, Point Blank, Reactor;
// secret Phantom Rush, Judgement Bolt, Big Bang, Checkmate) ----
const chainOf = id => E.CHAINS.find(k => k.id === id);
function grown(from, energy = 0) { const S = battle(); S.mon.max = S.mon.hp = 999; S.chain = []; S.lastCombo = from; S.you.energy = energy; return S; }

test('every chain grows from a two-move combo, and no two combos share a trigger or an id', () => {
  const ids = E.ALL_COMBOS.map(k => k.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'unique ids');
  const two = E.COMBOS.filter(k => k.seq.length === 2).map(k => k.id);
  E.CHAINS.forEach(k => assert.ok(two.includes(k.from), k.id + ' grows from a two-move combo'));
  const keys = E.CHAINS.map(k => k.from + '>' + k.then);
  assert.strictEqual(new Set(keys).size, keys.length, 'one chain per combo + move');
  two.forEach(id => assert.ok(E.CHAINS.some(k => k.from === id && !k.secret), id + ' has a chain you can see'));
});

test('the new chains fire after their combo', () => {
  [['thunder', 'strike', 'fist'], ['wind', 'blast', 'cyclone'], ['ricochet', 'strike', 'rebound'], ['counter', 'blast', 'pointblank'], ['overload', 'guard', 'reactor'],
    ['thunder', 'finisher', 'judgement'], ['overload', 'finisher', 'bigbang'], ['counter', 'finisher', 'checkmate']]
    .forEach(([from, mv, id]) => assert.strictEqual(E.comboFor([], mv, from).id, id, id));
  assert.strictEqual(E.comboFor([], 'finisher', 'wind'), null, 'Second Wind has no Finisher chain');
});

test('Cyclone and Phantom Rush land as one burst', () => {
  let S = grown('wind');
  let hit = E.playTurn(S, 'blast', true).find(s => s.fx === 'hit');
  assert.strictEqual(hit.combo.id, 'cyclone'); assert.strictEqual(hit.burst.length, 3);
  assert.strictEqual(hit.dmg, hit.burst.reduce((a, b) => a + b, 0));
  S = battle(); S.mon.max = S.mon.hp = 999; S.chain = ['strike', 'strike']; S.you.energy = 3; S.mon.shield = 30;
  hit = E.playTurn(S, 'finisher', true).find(s => s.fx === 'hit');
  assert.strictEqual(hit.combo.id, 'phantom'); assert.strictEqual(hit.burst.length, 5);
  assert.ok(hit.burst.every(d => d >= 10), 'a Finisher burst goes straight through shields');
  assert.deepStrictEqual(S.secrets, ['phantom']);
});

test('Reactor heals 25 with a Guard; Big Bang hurts you; Checkmate keeps you safe', () => {
  let S = grown('overload'); S.you.hp = 40;
  let steps = E.playTurn(S, 'guard', true);
  const heal = steps.find(s => s.combo && s.combo.id === 'reactor');
  assert.strictEqual(heal.fx, 'heal'); assert.strictEqual(heal.heal, 25);
  S = grown('overload', 3); S.you.hp = 80;
  steps = E.playTurn(S, 'finisher', true);
  assert.strictEqual(steps.find(s => s.fx === 'hit').combo.id, 'bigbang');
  assert.strictEqual(steps.find(s => s.fx === 'hurt' && s.self).dmgYou, 12);
  S = grown('counter', 3);
  const hp = S.you.hp;
  steps = E.playTurn(S, 'finisher', true);
  assert.strictEqual(steps.find(s => s.fx === 'hit').combo.id, 'checkmate');
  assert.strictEqual(S.you.hp, hp, 'no damage this turn');
});

test('secret chains stay secret until found', () => {
  const S = grown('thunder', 3); S.known = [];
  assert.notStrictEqual(E.incoming(S, 'finisher').why, 'combo');
  const C = grown('counter', 3); C.known = [];
  assert.notStrictEqual(E.incoming(C, 'finisher').why, 'combo', 'Checkmate’s safety isn’t previewed before it’s found');
  C.known = ['checkmate'];
  assert.strictEqual(E.incoming(C, 'finisher').why, 'combo');
});

// The monster's own Lucky / Double damage events.
const monHit = (S, move = 'strike', right = false) => E.playTurn(S, move, right).find(s => s.fx === 'attack');
test('a lucky monster crits its next attack for 1.5x, and the preview says so', () => {
  const plain = battle(), lucky = battle(); lucky.mon.lucky = true;
  const p = E.incoming(plain), l = E.incoming(lucky);
  assert.strictEqual(l.hi, Math.round(p.hi * E.MON_CRIT));
  const a = monHit(plain), b = monHit(lucky);
  assert.strictEqual(b.dmgYou, Math.round(a.dmgYou * E.MON_CRIT));
  assert.strictEqual(b.monBoost, 'lucky');
  assert.ok(b.log.startsWith('Lucky crit! · '));
  assert.ok(!lucky.mon.lucky, 'the bonus is spent');
});

test('a monster with double damage hits twice as hard, and Guard still softens it', () => {
  const S = battle(); S.mon.double = true;
  const seen = E.incoming(S, 'guard');
  const plain = battle(), a = monHit(plain);
  const st = monHit(S, 'guard', true);
  assert.strictEqual(st.monBoost, 'double');
  assert.ok(st.guarded);
  assert.ok(st.dmgYou >= seen.lo && st.dmgYou <= seen.hi, 'the guarded preview matches what you take');
  assert.ok(st.dmgYou < a.dmgYou * 2);
  assert.ok(!S.mon.double);
});

test('the monster saves its bonus for an ordinary attack: not a heal, a mega attack or its ultimate', () => {
  const S = battle(); S.mon.lucky = true;
  for (const it of ['heal', 'mega', 'charge', 'ultimate']) {
    S.mon.intent = it; S.mon.hp = S.mon.max - 20; S.you.hp = 100;
    if (it === 'ultimate') S.mon.ultCharging = true;
    const st = E.playTurn(S, 'strike', false).find(s => s.who === 'mon');
    assert.ok(!st.monBoost, it);
    assert.ok(S.mon.lucky, 'still waiting after ' + it);
  }
  S.mon.intent = 'jab'; S.mon.charged = false;
  assert.strictEqual(monHit(S).monBoost, 'lucky');
});

test('a stunned monster keeps its bonus, and a new monster starts without one', () => {
  const S = battle(); S.mon.double = true; S.mon.stun = true;
  E.playTurn(S, 'strike', false);
  assert.ok(S.mon.double);
  S.mon.hp = 1; S.mon.intent = 'jab';
  E.playTurn(S, 'strike', true);
  assert.strictEqual(S.mi, 1);
  assert.ok(!S.mon.double && !S.mon.lucky);
});

test('monster events set its bonus, one at a time', () => {
  let seen = 0;
  for (let i = 0; i < 3000; i++) {
    const S = E.newBattle(names); S.turn = 5;
    const ev = E.rollEvent(S); if (!ev || !ev.mon) continue;
    seen++;
    assert.strictEqual(ev.id === 'monLucky', S.mon.lucky);
    assert.strictEqual(ev.id === 'monDouble', S.mon.double);
    for (let j = 0; j < 40; j++) { const e2 = E.rollEvent(S); assert.ok(!e2 || !e2.mon, 'never two bonuses at once'); }
  }
  assert.ok(seen > 50);
});

// ---- charged moves: Strike, Blast and Guard while overcharged ----
const avg = mv => { const M = E.MOVES[mv]; return (M.lo + M.hi) / 2 * (M.bolts || 1); };

test('overcharged you get Energy Slash, Energy Cannon and Barrier Burst; supercharged the lightning ones', () => {
  const S = battle();
  S.you.energy = 3;
  assert.deepStrictEqual(E.variantsFor(S), [], 'nothing until you are overcharged');
  S.you.energy = 4; S.you.over = 'ultra';
  assert.deepStrictEqual(E.variantsFor(S), ['eslash', 'ecannon', 'barrier']);
  S.you.over = 'volt';
  assert.deepStrictEqual(E.variantsFor(S), ['tstrike', 'lblast', 'sguard']);
  assert.ok(!E.canUse(S, 'eslash'));
  for (const mv of E.VARIANTS) { assert.strictEqual(E.questionsFor(mv), 3); assert.strictEqual(E.secondsFor(mv), 20); assert.ok(E.isTimed(mv) && !E.isUltra(mv)); }
});

test('charged moves hit harder than a combo but not as hard as the Finisher', () => {
  const fin = (E.MOVES.finisher.lo + E.MOVES.finisher.hi) / 2;
  const triple = (E.MOVES.strike.lo + E.MOVES.strike.hi); // Triple Strike: double a Strike
  for (const mv of E.VARIANTS) {
    const M = E.MOVES[mv], max = M.hi * (M.bolts || 1);
    assert.ok(max <= E.MOVES.finisher.hi, mv + ' never beats the Finisher’s best');
    if (!M.block && !M.stun) assert.ok(avg(mv) > triple, mv + ' beats Triple Strike on average');
    assert.ok(avg(mv) < fin, mv + ' is below the Finisher on average');
  }
});

test('a landed charged move spends only the extra energy, and the monster still acts', () => {
  const S = battle(); S.mon.max = S.mon.hp = 900; S.mon.shield = 20; S.mon.vanish = true; S.you.energy = 4; S.you.over = 'ultra';
  const hp = S.you.hp;
  const steps = E.playTurn(S, 'eslash', true, 3);
  const hit = steps.find(s => s.variant === 'eslash');
  assert.ok(hit && hit.fx === 'hit');
  assert.ok(hit.dmg >= E.MOVES.eslash.lo && hit.dmg <= E.MOVES.eslash.hi);
  assert.strictEqual(S.mon.shield, 0, 'Energy Slash cuts through the shield');
  assert.strictEqual(S.mon.hp, 900 - hit.dmg, 'no dodge, nothing absorbed');
  assert.strictEqual(S.you.energy, 3); assert.strictEqual(S.you.over, null);
  assert.ok(E.canUse(S, 'finisher'), 'the Finisher is still ready');
  assert.ok(S.you.hp < hp, 'not instant: the monster gets its turn');
  assert.strictEqual(S.answered, 3); assert.strictEqual(S.correct, 3);
});

test('a missed charged move fizzles and spends the extra energy', () => {
  const S = battle(); S.you.energy = 4; S.you.over = 'volt'; S.streak = 4; S.chain = ['strike'];
  const steps = E.playTurn(S, 'lblast', false, 2);
  assert.ok(steps.some(s => s.fx === 'fizzle' && s.kind === 'lblast'));
  assert.strictEqual(S.you.energy, 3); assert.strictEqual(S.streak, 0); assert.deepStrictEqual(S.chain, []);
  assert.strictEqual(S.answered, 3); assert.strictEqual(S.correct, 2);
});

test('Barrier Burst and Static Guard block the whole hit; Barrier Burst heals', () => {
  for (const mv of ['barrier', 'sguard']) {
    const S = battle(); S.mon.max = S.mon.hp = 900; S.you.energy = 4; S.you.over = mv === 'sguard' ? 'volt' : 'ultra'; S.you.hp = 50;
    assert.strictEqual(E.incoming(S, mv).hi, 0);
    const steps = E.playTurn(S, mv, true, 3);
    const hit = steps.find(s => s.variant === mv);
    assert.ok(hit.dmg >= E.MOVES[mv].lo);
    assert.strictEqual(S.you.hp, 50 + (mv === 'barrier' ? 18 : 0));
    assert.ok(steps.some(s => s.fx === 'attack' && s.dmgYou === 0));
  }
});

test('Thunder Strike stuns; Lightning Blast is three bolts; Lucky and Double damage still count', () => {
  const S = battle(); S.mon.max = S.mon.hp = 900; S.you.energy = 4; S.you.over = 'volt';
  const hp = S.you.hp;
  const hit = E.playTurn(S, 'tstrike', true, 3).find(s => s.variant === 'tstrike');
  assert.ok(hit.stunned); assert.strictEqual(S.you.hp, hp, 'stunned, so it skipped its turn');
  S.you.energy = 4; S.you.over = 'volt'; S.you.double = true;
  const b = E.playTurn(S, 'lblast', true, 3).find(s => s.variant === 'lblast');
  assert.strictEqual(b.bolts.length, 3);
  assert.strictEqual(b.dmg, b.bolts.reduce((a, x) => a + x, 0));
  assert.ok(b.doubled && b.dmg >= E.MOVES.lblast.lo * 3 * 2);
  S.you.energy = 4; S.you.over = 'ultra'; S.you.lucky = true;
  const c = E.playTurn(S, 'ecannon', true, 3).find(s => s.variant === 'ecannon');
  assert.ok(c.crit && c.sure && c.dmg >= Math.round(E.MOVES.ecannon.lo * 1.5));
});

// Timed moves (Ultras, charged Finishers) skip questions that need working out: nobody solves an equation in 7 s.
test('needsWorking spots equations and calculations, but not quick recall', () => {
  const work = ['Solve 2x + 3 = 11', 'If 2x + 3 = 11, what is x?', 'Simplify (3x^2)(2x)', 'What is 347 × 29?',
    'What is 3(4 - 1)^2?', 'x² - 5x + 6 = 0. What are the roots?', 'Resuelve 3x - 4 = 5', 'What is 12 + 7 - 3?',
    'What is 2.5 × 4?', 'What is the integral of 2x dx?', '次の方程式を解け: 2x+1=5', 'What is 15% of 80?',
    'Find x when 4x = 20', 'What is 1/2 + 1/3?', 'Calculate the area of a 3 m by 4 m room', 'Löse die Gleichung 5y = 15'];
  const quick = ['What is 7 × 8?', 'What does c stand for in E = mc²?', 'What is the formula for the area of a circle?',
    'In what year did WW2 end?', 'What is the derivative of sin x?', 'Who wrote Animal Farm?',
    'What is the pH of pure water at 25 °C?', 'What is a self-esteem boost?', 'WWI lasted 1914–1918. Who won?',
    'Which pages, 120-135?', 'What is a quadratic equation?'];
  for (const q of work) assert.ok(E.needsWorking({ q, choices: ['a', 'b'], answer: 0 }), q);
  for (const q of quick) assert.ok(!E.needsWorking({ q, choices: ['a', 'b'], answer: 0 }), q);
  assert.ok(E.needsWorking({ q: 'What is y if 3y - 1 = 8?', choices: ['y = 3', 'y = 2'], answer: 0 }));
  assert.ok(E.WORKING_SECONDS > E.CHARGED_SECONDS && E.WORKING_SECONDS > E.ULTRA_SECONDS);
});

test('every timed move draws its questions through the quick-recall picker', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/notemon.js'), 'utf8');
  const ultra = src.slice(src.indexOf('async function askUltra'), src.indexOf('let scene = null'));
  assert.ok(/nextQuick\(\)/.test(ultra) && !/nextQ\(\)/.test(ultra));
  assert.ok(/needsWorking\(item\)/.test(ultra), 'a worked-out fallback question gets the longer clock');
});

test('basic moves draw a different look each time, never the same twice in a row', () => {
  for (const move of ['strike', 'blast', 'guard']) {
    const all = E.LOOKS[move];
    assert.ok(all.length >= 3, move + ' has at least 3 looks');
    const seen = new Set(); let last = null;
    for (let i = 0; i < 400; i++) { const l = E.pickLook(move, last); assert.ok(all.includes(l)); assert.notStrictEqual(l, last); seen.add(l); last = l; }
    assert.strictEqual(seen.size, all.length, 'every look of ' + move + ' shows up');
    assert.ok(all.includes(E.pickLook(move, null, () => 0.9999)));
  }
  assert.strictEqual(E.pickLook('finisher'), null, 'the Finisher keeps its cut-scene');
});
