// Binders: named groups for study sets on the Your creations page, plus the ways sets can be sorted there.
// The list of binders lives on the user's profile (u.binders = [{ id, name, createdAt }]), so it syncs with cloud
// accounts like the rest of the profile. Each set records the binder it's in as c.binder (synced with the set).
// A set whose binder no longer exists (deleted, maybe on another device) simply counts as not in a binder.
// Pure functions only, so they can be tested in Node (tests/binders.test.js).
const Binders = (() => {
  const MAX_NAME = 40;
  const SORTS = ['newest', 'oldest', 'recent', 'name', 'progress', 'custom'];
  const DEFAULT_SORT = 'newest';

  const list = u => (u && Array.isArray(u.binders) ? u.binders.filter(b => b && b.id && b.name) : []);
  const find = (u, id) => list(u).find(b => b.id === id) || null;
  // The binder a set is in, or '' when it's loose (or its binder is gone).
  const of = (u, c) => (c && c.binder && find(u, c.binder) ? c.binder : '');

  const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  // '' when the name is fine, otherwise why it isn't (English; the page translates it).
  function nameProblem(u, name, exceptId) {
    const n = cleanName(name);
    if (!n) return 'Give the binder a name.';
    if (list(u).some(b => b.id !== exceptId && b.name.toLowerCase() === n.toLowerCase())) return 'You already have a binder with that name.';
    return '';
  }

  // Binders in the order they show: alphabetical, the way people look for them.
  const ordered = u => list(u).slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));

  const sortMode = m => (SORTS.includes(m) ? m : DEFAULT_SORT);
  // progress(c) → fraction of topics mastered (0..1), or null for a set without a roadmap yet.
  // order: for 'custom', the set ids in the order the person dragged them (u.setOrder). Sets missing from it
  // (made since) come first, newest first.
  function sort(sets, mode, progress, order) {
    if (sortMode(mode) === 'custom') {
      const pos = new Map((order || []).map((id, i) => [id, i]));
      const at = c => (pos.has(c.id) ? pos.get(c.id) : -1);
      return sets.slice().sort((a, b) => at(a) - at(b) || (b.createdAt || 0) - (a.createdAt || 0));
    }
    const by = {
      newest: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
      oldest: (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
      recent: (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
      name: (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }),
      progress: (a, b) => {
        const pa = progress ? progress(a) : null, pb = progress ? progress(b) : null;
        return (pb == null ? -1 : pb) - (pa == null ? -1 : pa);
      },
    }[sortMode(mode)];
    // Ties fall back to newest first, so the order never jumps around between visits.
    return sets.slice().sort((a, b) => by(a, b) || (b.createdAt || 0) - (a.createdAt || 0));
  }

  // [{ binder, sets }] for every binder (empty ones too), then { binder: null, sets } for loose sets.
  // custom = keep the binders in the order they're stored in (the order the person dragged them into).
  function group(u, sets, custom) {
    const groups = (custom ? list(u) : ordered(u)).map(binder => ({ binder, sets: [] }));
    const byId = new Map(groups.map(g => [g.binder.id, g]));
    const loose = { binder: null, sets: [] };
    for (const c of sets) (byId.get(of(u, c)) || loose).sets.push(c);
    return groups.concat([loose]);
  }

  // Counts for the binder bar: { all, loose, [binderId]: n }.
  function counts(u, sets) {
    const n = { all: sets.length, loose: 0 };
    for (const b of list(u)) n[b.id] = 0;
    for (const c of sets) { const id = of(u, c); if (id) n[id]++; else n.loose++; }
    return n;
  }

  // ---------- folders inside a binder ----------
  // Each binder can hold folders (b.folders = [{ id, name, createdAt }]); a set in one records c.folder too.
  // A folder only counts while the set is still in that folder's binder.
  const folders = b => (b && Array.isArray(b.folders) ? b.folders.filter(f => f && f.id && f.name) : []);
  const orderedFolders = b => folders(b).slice().sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base', numeric: true }));
  const findFolder = (b, id) => folders(b).find(f => f.id === id) || null;
  function folderOf(u, c) {
    const b = find(u, of(u, c));
    return b && c.folder && findFolder(b, c.folder) ? c.folder : '';
  }
  function folderNameProblem(b, name, exceptId) {
    const n = cleanName(name);
    if (!n) return 'Give the folder a name.';
    if (folders(b).some(f => f.id !== exceptId && f.name.toLowerCase() === n.toLowerCase())) return 'This binder already has a folder with that name.';
    return '';
  }
  // The sets of one binder: [{ folder, sets }] for each folder (alphabetical), then { folder: null, sets } for the rest.
  function groupFolders(u, b, sets, custom) {
    const groups = (custom ? folders(b) : orderedFolders(b)).map(folder => ({ folder, sets: [] }));
    const byId = new Map(groups.map(g => [g.folder.id, g]));
    const loose = { folder: null, sets: [] };
    for (const c of sets) { if (of(u, c) !== b.id) continue; (byId.get(folderOf(u, c)) || loose).sets.push(c); }
    return groups.concat([loose]);
  }

  // After dragging, the ids shown on screen (a subset of all sets) are in a new order: put them back into the full
  // order in the slots they already held, leaving every other set where it was.
  function mergeOrder(all, shown) {
    const set = new Set(shown), queue = shown.slice();
    return all.map(id => (set.has(id) ? queue.shift() : id));
  }
  // Put items (with .id) into the order of ids; anything not named keeps its place at the end.
  function arrange(items, ids) {
    const pos = new Map(ids.map((id, i) => [id, i]));
    return items.slice().sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
  }

  return { mergeOrder, arrange, folders, orderedFolders, findFolder, folderOf, folderNameProblem, groupFolders, MAX_NAME, SORTS, DEFAULT_SORT, list, find, of, cleanName, nameProblem, ordered, sortMode, sort, group, counts };
})();
if (typeof module !== 'undefined') module.exports = Binders;
