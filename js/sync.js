// Merging two copies of the same study set: the one on this device and the one in the cloud account.
//
// Saving used to be "the newest copy wins, whole". A device with an old copy of a set (one that hadn't caught
// up with the cloud yet) only had to save it once, for any reason (opening its roadmap, a background fact
// check, renaming it, moving it to a binder), and that old copy replaced the cloud's. Mastery and roadmap
// progress made on the other device were gone, everywhere.
//
// Now the learning progress travels on its own clock. progressAt() is the time of the latest thing the student
// actually did on the roadmap (a finished step, a topic score, the final check, starting over). Whichever copy
// has the later progressAt keeps its progress fields; everything else (name, binder, lecture, …) comes from the
// copy saved last, as before. Opening a roadmap or creating its first empty step is not progress, so an old
// copy that was only looked at can never undo work done elsewhere.
//
// Where a set lives (its binder and folder) has its own clock too: placedAt, stamped whenever the set is moved.
// A copy that was held in memory for a while (the background lecture and audio job holds one for minutes)
// used to put the set back where it was when the job started, out of the binder it had been moved into since.
// beforeSave() runs on every save on this device and keeps whatever the stored copy has that is newer.
const Sync = (() => {
  // Everything mastery depends on travels together: topic ids, the roadmap, and the items that carry a topic
  // id, "Not needed" marks and the questions review steps added.
  const PROGRESS = ['topics', 'roadmap', 'cards', 'questions', 'written', 'checked', 'roadmapResetAt'];
  const PLACE = ['binder', 'folder', 'placedAt'];
  const num = x => (typeof x === 'number' && isFinite(x)) ? x : 0;

  function progressAt(c) {
    if (!c) return 0;
    let t = num(c.roadmapResetAt);
    const rm = c.roadmap;
    if (rm && typeof rm === 'object') {
      t = Math.max(t, num(rm.checkedAt), num(rm.completedAt));
      for (const s of Array.isArray(rm.steps) ? rm.steps : []) if (s && s.state !== 'todo') t = Math.max(t, num(s.doneAt));
      for (const v of Object.values(rm.topics || {})) if (v && v.last) t = Math.max(t, num(v.last.at));
    }
    return t;
  }

  // The set's own play stats only ever grow (best scores, counts, "mastered" once earned).
  function mergeStats(a, b) {
    if (!a || typeof a !== 'object') return b;
    if (!b || typeof b !== 'object') return a;
    const out = Object.assign({}, a, b);
    for (const k of Object.keys(out)) {
      const x = a[k], y = b[k];
      if (typeof x === 'number' && typeof y === 'number') out[k] = Math.max(x, y);
      else if (typeof x === 'boolean' || typeof y === 'boolean') out[k] = !!(x || y);
    }
    return out;
  }

  // local and remote are copies of the same set. Returns the merged copy (one of the two when nothing needs
  // combining). Audio clips are never in the cloud copy; callers keep the device's own.
  function merge(local, remote) {
    if (!local) return remote;
    if (!remote) return local;
    const newer = num(remote.updatedAt) > num(local.updatedAt) ? remote : local;
    const pl = progressAt(local), pr = progressAt(remote);
    const ahead = pr > pl ? remote : pl > pr ? local : newer;
    const stats = mergeStats(local.stats, remote.stats);
    const placed = num(remote.placedAt) > num(local.placedAt) ? remote : num(local.placedAt) > num(remote.placedAt) ? local : newer;
    if (ahead === newer && placed === newer && same(stats, newer.stats)) return newer;
    const out = Object.assign({}, newer);
    if (ahead !== newer) copy(out, ahead, PROGRESS);
    if (placed !== newer) copy(out, placed, PLACE);
    if (stats !== undefined) out.stats = stats;
    return out;
  }
  function copy(out, from, keys) { for (const k of keys) { if (k in from) out[k] = from[k]; else delete out[k]; } }

  // Moving a set: record where it went and when.
  function place(c, binderId, folderId, at = Date.now()) {
    if (binderId) c.binder = binderId; else delete c.binder;
    if (binderId && folderId) c.folder = folderId; else delete c.folder;
    c.placedAt = at;
    return c;
  }

  // next is about to replace stored (the copy already saved on this device). Changes next in place so a stale
  // copy can't move the set back out of its binder or folder, or undo progress and stats made since it was read.
  function beforeSave(next, stored) {
    if (!next || !stored || stored === next) return next;
    if (num(stored.placedAt) > num(next.placedAt)) copy(next, stored, PLACE);
    if (progressAt(stored) > progressAt(next)) copy(next, stored, PROGRESS);
    const stats = mergeStats(next.stats, stored.stats);
    if (stats !== undefined) next.stats = stats;
    return next;
  }

  // Same content? Key order, audio clips and the save time don't count.
  const IGNORE = new Set(['audioClips', 'updatedAt']);
  function stable(v, top) {
    if (Array.isArray(v)) return '[' + v.map(x => stable(x === undefined ? null : x)).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).filter(k => v[k] !== undefined && !(top && IGNORE.has(k))).sort()
        .map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  const same = (a, b) => stable(a, true) === stable(b, true);

  return { merge, progressAt, same, place, beforeSave };
})();
if (typeof module !== 'undefined') module.exports = Sync;
