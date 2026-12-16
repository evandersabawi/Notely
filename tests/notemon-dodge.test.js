// Dodging monsters' special moves (mega attack, ultimate) in a quick-time event. Engine only; run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
global.window = global.window || {};
require('../js/notemon.js');
const E = window.NotemonEngine;
const names = ['A', 'B', 'C', 'D', 'E'];
function ready(intent, qte = true) {
  const S = E.newBattle(names, () => 0.5); S.qte = qte;
  S.mon.max = S.mon.hp = 300; S.you.hp = 80; S.mon.hidden = false;
  if (intent === 'ultimate') { S.mon.intent = 'ultimate'; S.mon.ultCharging = true; S.mon.ultUsed = true; }
  else { S.mon.intent = 'mega'; S.mon.charged = true; }
  return S;
}

for (const intent of ['mega', 'ultimate']) {
  test(`a ${intent} pauses the turn for a dodge, and a dodge takes the whole hit away`, () => {
    const S = ready(intent);
    const steps = E.playTurn(S, 'strike', true);
    const last = steps[steps.length - 1];
    assert.strictEqual(last.fx, 'qte'); assert.strictEqual(last.qte, intent);
    assert.ok(!steps.some(s => s.fx === 'attack'), 'nothing has hit you yet');
    assert.strictEqual(S.you.hp, 80);
    const rest = E.resolveDodge(S, true);
    const hit = rest.find(s => s.fx === 'attack');
    assert.ok(hit.qteDodged && hit.dodged); assert.strictEqual(hit.dmgYou, 0);
    assert.strictEqual(S.you.hp, 80);
    assert.strictEqual(S.dodges, 1);
    assert.ok(!S.pendingDodge);
    assert.notStrictEqual(S.mon.intent, intent === 'ultimate' ? 'ultimate' : 'mega', 'the turn finished and a new intent was rolled');
    assert.deepStrictEqual(E.resolveDodge(S, true), [], 'nothing left to resolve');
  });

  test(`a failed dodge on a ${intent} hits exactly as hard as with no dodge at all`, () => {
    const a = ready(intent), b = ready(intent, false);
    E.playTurn(a, 'strike', true); const rest = E.resolveDodge(a, false);
    const plain = E.playTurn(b, 'strike', true);
    assert.strictEqual(a.you.hp, b.you.hp);
    assert.strictEqual(rest.find(s => s.fx === 'attack').dmgYou, plain.find(s => s.fx === 'attack').dmgYou);
    assert.ok(a.you.hp < 80);
  });
}

test('no dodge when the special never lands: stunned, Counter, an ordinary attack, or the simulation', () => {
  const t = ready('ultimate'); t.chain = ['strike'];
  assert.ok(!E.playTurn(t, 'blast', true).some(s => s.fx === 'qte'), 'Thunderclap stuns it first');
  const c = ready('mega'); c.chain = ['guard'];
  assert.ok(!E.playTurn(c, 'strike', true).some(s => s.fx === 'qte'), 'Counter already dodges it');
  const j = ready('mega'); j.mon.intent = 'jab'; j.mon.charged = false;
  assert.ok(!E.playTurn(j, 'strike', true).some(s => s.fx === 'qte'), 'ordinary attacks have no dodge');
  const sim = ready('mega', false);
  assert.ok(!E.playTurn(sim, 'strike', true).some(s => s.fx === 'qte'));
});

test('Guard still counts if the dodge fails', () => {
  const S = ready('ultimate'); S.you.hp = 81;
  E.playTurn(S, 'guard', true); E.resolveDodge(S, false);
  assert.strictEqual(S.you.hp, 84 - 21);
});

test('the ultimate dodge is harder than the mega one', () => {
  const { mega, ultimate } = E.DODGE;
  assert.ok(ultimate.prompts > mega.prompts);
  assert.ok(ultimate.keyMs[1] < mega.keyMs[1] && ultimate.tapMs[1] < mega.tapMs[1] && ultimate.tapPx < mega.tapPx);
  for (const d of [mega, ultimate]) assert.ok(d.keyMs[1] < d.keyMs[0] && d.tapMs[1] < d.tapMs[0], 'windows shrink');
});

test('dodge windows leave time to react (Evander, a fast typer, missed the first key at 800 ms)', () => {
  for (const d of Object.values(E.DODGE)) {
    assert.ok(d.keyMs[0] >= 1200 && d.keyMs[1] >= 750, 'key windows are humane');
    assert.ok(d.tapMs[0] > d.keyMs[0] && d.tapMs[1] > d.keyMs[1], 'taps get extra time for the finger to travel');
    assert.ok(d.tapPx >= 72 && d.tapSlop > 1, 'targets are big, and near misses count');
  }
});
