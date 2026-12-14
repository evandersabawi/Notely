// Landing page text (no DOM). Run with `node --test`.
// The landing page's text is English in js/landing.js and is translated by looking each sentence up in
// js/lang/<code>.js. A sentence missing from a language file silently stays English, so check them all.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = { window: {}, console };
ctx.Icons = { icon: () => '', monster: () => '' };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'js/landing.js'), 'utf8') + '\nthis.Landing = Landing;', ctx);
const { STEPS, PATH } = ctx.Landing;

const LANGS = ['es', 'fr', 'de', 'pt', 'it', 'zh', 'ja', 'ko'];
function dict(code) {
  let out = null;
  const c = { I18N: { register: (_, d) => { out = d; } } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(root, `js/lang/${code}.js`), 'utf8'), c);
  return out;
}

test('the demo and the path have their parts', () => {
  assert.ok(STEPS.length >= 5 && STEPS.some(s => s.try), 'demo steps, with at least one "Try it"');
  STEPS.forEach(s => assert.ok(s.title && s.text && s.label && (s.try || s.ms > 0), s.id));
  PATH.forEach(p => assert.ok(p.title && p.text && p.intro && p.points.length === 3, p.title));
});

const NAMES = new Set(['Notemon']); // names, the same in every language
test('every demo and path sentence is translated', () => {
  const strings = new Set();
  STEPS.forEach((s, i) => [s.title, s.text, s.label, `Show step ${i + 1}: ${s.title}`].forEach(x => strings.add(x)));
  PATH.forEach(p => [p.title, p.text, p.intro, ...p.points, ...p.chips].forEach(x => strings.add(x)));
  for (const code of LANGS) {
    const d = dict(code);
    const missing = [...strings].filter(s => !NAMES.has(s) && !(s in d));
    assert.deepStrictEqual(missing, [], `${code} is missing: ${missing.join(' | ')}`);
  }
});
