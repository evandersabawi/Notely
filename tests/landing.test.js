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
const { TABS, FEATURES, KEY_STEPS, LOOP, SIM } = ctx.Landing;

const LANGS = ['es', 'fr', 'de', 'pt', 'it', 'zh', 'ja', 'ko'];
function dict(code) {
  let out = null;
  const c = { I18N: { register: (_, d) => { out = d; } } };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(root, `js/lang/${code}.js`), 'utf8'), c);
  return out;
}

test('the try-it tabs, the roadmap stops and the key steps have their parts', () => {
  assert.ok(TABS.length >= 4, 'at least four modes to try');
  TABS.forEach(t => assert.ok(t.id && t.icon && t.label && t.text, t.id));
  assert.strictEqual(new Set(TABS.map(t => t.id)).size, TABS.length, 'tab ids are unique');
  FEATURES.forEach(f => assert.ok(f.icon && f.title && f.text && f.points.length === 3, f.title));
  assert.ok(FEATURES[FEATURES.length - 1].gold, 'the roadmap ends on the gold Mastered stop');
  assert.strictEqual(KEY_STEPS.length, 3);
});

test('the roadmap loop has its steps, and the sample set ends mastered', () => {
  assert.strictEqual(LOOP.length, 4);
  LOOP.forEach(l => assert.ok(l.icon && l.title && l.text, l.title));
  SIM.forEach(s => assert.ok(s.icon && s.title && s.note, s.title));
  SIM.filter(s => s.scores).forEach(s => assert.strictEqual(s.scores.length, 5, s.title));
  const last = SIM[SIM.length - 1];
  assert.ok(last.final && last.scores.every(v => v >= 80), 'the last step is a passed final check');
  assert.ok(SIM.some(s => s.title === 'Review what you missed'), 'shows the no-mistakes rule before the final check');
});

const NAMES = new Set(['Notemon']); // names, the same in every language
test('every tab, roadmap, loop and key sentence is translated', () => {
  const strings = new Set();
  TABS.forEach(t => [t.label, t.text].forEach(x => strings.add(x)));
  FEATURES.forEach(f => [f.title, f.text, ...f.points].forEach(x => strings.add(x)));
  KEY_STEPS.forEach(k => k.forEach(x => strings.add(x)));
  LOOP.forEach(l => [l.title, l.text].forEach(x => strings.add(x)));
  SIM.forEach(s => [s.title, s.note, ...(s.line && !/\d/.test(s.line) ? s.line.split(' · ') : [])].forEach(x => strings.add(x)));
  for (const code of LANGS) {
    const d = dict(code);
    const missing = [...strings].filter(s => !NAMES.has(s) && !(s in d));
    assert.deepStrictEqual(missing, [], `${code} is missing: ${missing.join(' | ')}`);
  }
});
