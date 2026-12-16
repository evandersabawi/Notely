// Notemon names fit the species they're on (Evander: a clockwork owl called "Pathosaurus Rex").
const test = require('node:test');
const assert = require('node:assert');
global.window = {};
require('../js/notemon.js');
const E = window.NotemonEngine;

test('a set with a name per species uses the one for the species drawn', () => {
  const set = { id: 'x', subject: 'Rhetoric', monsters: E.SPECIES_KEYS.map(k => ({ species: k, name: k.toUpperCase() + ' name' })) };
  E.SPECIES_KEYS.forEach((k, i) => assert.strictEqual(E.monsterName(set, i), k.toUpperCase() + ' name'));
});

test('old sets (names without a species) get a name built in that species’ style, not the old names', () => {
  const set = { id: 'old', subject: 'Rhetoric', name: 'Pathos, Ethos and Logos', monsters: [{ name: 'Pathosaurus Rex' }] };
  const owl = E.monsterName(set, 8);
  assert.notStrictEqual(owl, 'Pathosaurus Rex');
  assert.match(owl, /owl|Hoot|Tick-Tock/);
  assert.match(owl, /Rhet|Pathos|Ethos|Logos|Pat|Et|Log/);
  assert.strictEqual(E.monsterName(set, 8), owl, 'the same set and species always get the same name');
});

test('every species has its own style, and sets with no usable words still get a fitting name', () => {
  const hints = [/Slime|oozle|Gloopy|goo/, /Count|bat|Nightwing|Fangs/, /Eye|clops/, /Phantom|ghoul|Boo|Ghost/, /Wyrm|drake|Dragon|Flamejaw/,
    /Puffcap|shroom|Spore|Toadstool/, /Pincer|crab|Snapper|Clawdius/, /Golem|lith|Boulder|Stone/, /Hoot|owl|Tick-Tock/, /Kraken|topus|Tentacle|Inky/];
  for (let n = 0; n < 40; n++) {
    const set = { id: 'set' + n, subject: 'Photosynthesis', name: 'Cell Biology' };
    hints.forEach((re, sp) => assert.match(E.monsterName(set, sp), re, `species ${sp}`));
  }
  assert.strictEqual(E.monsterName({ id: 'z', name: '化学' }, 8), 'Clockwork Owl');
});
