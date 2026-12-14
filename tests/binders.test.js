// Binders and set sorting on Your creations (js/binders.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Binders = require('../js/binders.js');

const u = { binders: [{ id: 'b2', name: 'history', createdAt: 2 }, { id: 'b1', name: 'Biology', createdAt: 1 }, { id: 'bad' }] };
const sets = [
  { id: 'a', name: 'Cells', createdAt: 10, updatedAt: 50, binder: 'b1' },
  { id: 'b', name: 'animal farm', createdAt: 30, updatedAt: 31 },
  { id: 'c', name: 'WW2', createdAt: 20, updatedAt: 90, binder: 'b2' },
  { id: 'd', name: 'Set 10', createdAt: 5, binder: 'gone' },
  { id: 'e', name: 'Set 9', createdAt: 6 },
];

test('ignores broken binders and sets whose binder is gone', () => {
  assert.deepStrictEqual(Binders.list(u).map(b => b.id), ['b2', 'b1']);
  assert.strictEqual(Binders.of(u, sets[0]), 'b1');
  assert.strictEqual(Binders.of(u, sets[3]), '');
  assert.deepStrictEqual(Binders.list({}), []);
});

test('groups sets by binder, alphabetically, with loose sets last', () => {
  const g = Binders.group(u, sets);
  assert.deepStrictEqual(g.map(x => x.binder && x.binder.name), ['Biology', 'history', null]);
  assert.deepStrictEqual(g.map(x => x.sets.map(c => c.id)), [['a'], ['c'], ['b', 'd', 'e']]);
  assert.deepStrictEqual(Binders.group({ binders: [{ id: 'x', name: 'Empty' }] }, []).map(x => x.sets.length), [0, 0]);
});

test('counts', () => {
  assert.deepStrictEqual(Binders.counts(u, sets), { all: 5, loose: 3, b1: 1, b2: 1 });
});

test('sorts sets every way', () => {
  const ids = m => Binders.sort(sets, m, c => ({ a: 0.5, c: 1 }[c.id] ?? null)).map(c => c.id);
  assert.deepStrictEqual(ids('newest'), ['b', 'c', 'a', 'e', 'd']);
  assert.deepStrictEqual(ids('oldest'), ['d', 'e', 'a', 'c', 'b']);
  assert.deepStrictEqual(ids('recent'), ['c', 'a', 'b', 'e', 'd']);
  assert.deepStrictEqual(ids('name'), ['b', 'a', 'e', 'd', 'c']); // case-insensitive, "Set 9" before "Set 10"
  assert.deepStrictEqual(ids('progress'), ['c', 'a', 'b', 'e', 'd']); // unstarted sets keep newest-first order
  assert.deepStrictEqual(ids('nonsense'), ids('newest'));
  assert.strictEqual(sets[0].id, 'a', 'does not reorder the list it was given');
});

test('binder names are tidied and checked', () => {
  assert.strictEqual(Binders.cleanName('  Year 10   maths '), 'Year 10 maths');
  assert.strictEqual(Binders.cleanName('x'.repeat(60)).length, Binders.MAX_NAME);
  assert.match(Binders.nameProblem(u, '   '), /name/);
  assert.match(Binders.nameProblem(u, 'BIOLOGY'), /already/);
  assert.strictEqual(Binders.nameProblem(u, 'Biology', 'b1'), '', 'renaming a binder to itself is fine');
  assert.strictEqual(Binders.nameProblem(u, 'Chemistry'), '');
});

test('folders inside a binder', () => {
  const b = { id: 'b1', name: 'Biology', folders: [{ id: 'f2', name: 'Plants' }, { id: 'f1', name: 'animals' }, { id: 'x' }] };
  const v = { binders: [b, { id: 'b2', name: 'History' }] };
  const s = [
    { id: 'a', binder: 'b1', folder: 'f2' }, { id: 'b', binder: 'b1' }, { id: 'c', binder: 'b1', folder: 'gone' },
    { id: 'd', binder: 'b2', folder: 'f2' }, { id: 'e', binder: 'b1', folder: 'f1' },
  ];
  assert.deepStrictEqual(Binders.orderedFolders(b).map(f => f.id), ['f1', 'f2']);
  assert.strictEqual(Binders.folderOf(v, s[0]), 'f2');
  assert.strictEqual(Binders.folderOf(v, s[2]), '', 'a missing folder counts as loose in the binder');
  assert.strictEqual(Binders.folderOf(v, s[3]), '', "another binder's folder id doesn't count");
  const g = Binders.groupFolders(v, b, s);
  assert.deepStrictEqual(g.map(x => x.folder && x.folder.name), ['animals', 'Plants', null]);
  assert.deepStrictEqual(g.map(x => x.sets.map(c => c.id)), [['e'], ['a'], ['b', 'c']]);
  assert.match(Binders.folderNameProblem(b, 'plants'), /already/);
  assert.strictEqual(Binders.folderNameProblem(b, 'Plants', 'f2'), '');
  assert.match(Binders.folderNameProblem(b, ' '), /name/);
  assert.deepStrictEqual(Binders.folders({}), []);
});

test('custom order', () => {
  const s = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }, { id: 'c', createdAt: 3 }, { id: 'new', createdAt: 9 }];
  assert.deepStrictEqual(Binders.sort(s, 'custom', null, ['b', 'a', 'c']).map(c => c.id), ['new', 'b', 'a', 'c']);
  assert.deepStrictEqual(Binders.mergeOrder(['a', 'b', 'c', 'd', 'e'], ['d', 'b']), ['a', 'd', 'c', 'b', 'e']);
  assert.deepStrictEqual(Binders.arrange([{ id: 'x' }, { id: 'y' }, { id: 'z' }], ['z', 'x']).map(i => i.id), ['z', 'x', 'y']);
  const u = { binders: [{ id: 'b2', name: 'Zoo' }, { id: 'b1', name: 'Art', folders: [{ id: 'f2', name: 'Z' }, { id: 'f1', name: 'A' }] }] };
  assert.deepStrictEqual(Binders.group(u, [], true).map(g => g.binder && g.binder.id), ['b2', 'b1', null]);
  assert.deepStrictEqual(Binders.groupFolders(u, u.binders[1], [], true).map(g => g.folder && g.folder.id), ['f2', 'f1', null]);
});
