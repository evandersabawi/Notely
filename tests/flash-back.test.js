// Flash cards: the Back button returns to the card before and takes back what was pressed on it. Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const toast = { hidden: true, innerHTML: '', querySelector: () => ({}) };
  const ctx = { window: {}, console, setTimeout, clearTimeout, Date, Math,
    document: { addEventListener() {}, querySelector() { return null; }, getElementById: id => (id === 'undo-toast' ? toast : null),
      createElement: () => toast, body: { appendChild() {} } } };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const src = ['icons', 'marking', 'games'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;globalThis.__G = Games;', ctx);
  return { Games: ctx.__G, toast };
}
const { Games, toast } = load();

// A stand-in for the page: keeps the last HTML and hands out one button object per id.
function fakeRoot() {
  const root = { isConnected: true, html: '', els: {} };
  Object.defineProperty(root, 'innerHTML', { set(v) { root.html = v; root.els = {}; }, get() { return root.html; } });
  root.querySelector = sel => {
    const id = sel.slice(1);
    if (!new RegExp(`id="${id}"`).test(root.html)) return null;
    return root.els[id] || (root.els[id] = { id, classList: { toggle() {} } });
  };
  root.front = () => (root.html.match(/fc-front"><small>PROMPT<\/small><p>(.*?)<\/p>/) || [])[1];
  root.counts = () => root.html.match(/(\d+)\/(\d+) learned<\/span><span>(\d+) repeat/).slice(1).map(Number);
  root.backDisabled = () => /id="fc-back"[^>]* disabled/.test(root.html);
  root.press = id => root.querySelector('#' + id).onclick();
  return root;
}
const deck = n => Array.from({ length: n }, (_, i) => ({ front: 'Q' + i, back: 'A' + i }));

test('Back is off on the first card and undoes Got it', () => {
  const root = fakeRoot();
  Games.flashDeck(root, deck(3), {});
  assert.ok(root.backDisabled());
  const first = root.front();
  root.press('got');
  assert.deepStrictEqual(root.counts(), [1, 3, 0]);
  assert.ok(!root.backDisabled());
  root.press('fc-back');
  assert.strictEqual(root.front(), first);
  assert.deepStrictEqual(root.counts(), [0, 3, 0]);
  assert.ok(root.backDisabled());
});

test('Back undoes Again, so the card is not asked twice', () => {
  const root = fakeRoot();
  let result = null;
  Games.flashDeck(root, deck(2), { onFinish: r => { result = r; } });
  const first = root.front();
  root.press('again');
  assert.deepStrictEqual(root.counts(), [0, 2, 1]);
  root.press('fc-back');
  assert.strictEqual(root.front(), first);
  assert.deepStrictEqual(root.counts(), [0, 2, 0]);
  const seen = [];
  seen.push(root.front()); root.press('got');
  seen.push(root.front()); root.press('got');
  assert.deepStrictEqual(seen.sort(), ['Q0', 'Q1']);
  assert.deepStrictEqual([result.cards, result.repeats], [2, 0]);
});

test('Back can step through several cards, all the way to the start', () => {
  const root = fakeRoot();
  Games.flashDeck(root, deck(4), {});
  const order = [];
  order.push(root.front()); root.press('got');
  order.push(root.front()); root.press('again');
  order.push(root.front()); root.press('got');
  root.press('fc-back'); assert.strictEqual(root.front(), order[2]);
  root.press('fc-back'); assert.strictEqual(root.front(), order[1]);
  root.press('fc-back'); assert.strictEqual(root.front(), order[0]);
  assert.deepStrictEqual(root.counts(), [0, 4, 0]);
  assert.ok(root.backDisabled());
});

test('Back after Not needed puts the card back in the deck and in the set', () => {
  const root = fakeRoot();
  const removed = new Set();
  const drop = { remove: c => removed.add(c.front), restore: c => removed.delete(c.front) };
  Games.flashDeck(root, deck(3), { drop });
  const first = root.front();
  root.press('drop');
  assert.ok(removed.has(first));
  assert.deepStrictEqual(root.counts(), [0, 2, 0]);
  assert.strictEqual(toast.hidden, false);
  root.press('fc-back');
  assert.strictEqual(root.front(), first);
  assert.ok(!removed.has(first));
  assert.deepStrictEqual(root.counts(), [0, 3, 0]);
  assert.strictEqual(toast.hidden, true); // its Undo would now do it twice
});
