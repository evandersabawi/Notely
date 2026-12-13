// Cut-scene class names (no DOM). Run with `node --test`.
// The stage gets the class `cine-<kind>` (kind = combo id, 'finisher', 'ultra' or 'ult'),
// so no effect element may use a class with the same name: its CSS would style the whole
// full-screen stage. 'storm' (Thunderclap) once hid a scene; the dragon's fireball, then
// called 'cine-nova', clipped the secret Supernova scene into an oval.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../js/cinematic.js'), 'utf8');

test('no cut-scene element class clashes with a stage class', () => {
  const build = src.match(/const BUILD = \{([\s\S]*?)\};/)[1];
  const kinds = [...build.matchAll(/(\w+):\s*(?:build|c\s*=>)/g)].map(m => m[1]);
  assert.ok(kinds.includes('nova') && kinds.includes('finisher') && kinds.length > 15, 'found the scene list');
  const used = new Set();
  for (const m of src.matchAll(/put\([\w.]+,\s*'([^']+)'/g)) m[1].split(/\s+/).forEach(c => used.add(c));
  for (const m of src.matchAll(/className\s*=\s*'([^']+)'/g)) m[1].split(/\s+/).forEach(c => used.add(c));
  const clashes = kinds.filter(k => used.has('cine-' + k));
  assert.deepStrictEqual(clashes, [], 'element classes that match a stage class: ' + clashes.join(', '));
});
