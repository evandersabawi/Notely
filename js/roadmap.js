// Roadmap: one adaptive study path per set, replacing the separate Flash Cards and Quiz modes.
//
// The path starts with a diagnostic quiz on everything, before any studying, so the student only studies what
// they are missing: topics already at 80% or more in it are mastered and skipped, the rest go on the roadmap
// as reviews. (Older roadmaps, and students who pick "Study everything first", begin with a study step of
// every flash card and then a quiz on everything instead.) Each quiz records how many
// questions of each topic the student got right. A topic is mastered when at least 80% of its questions are
// right in one quiz. While any topic is not mastered, the roadmap adds a review step for the weakest ones
// (up to 3): a short lesson Claude writes about the mistakes the student actually made, then the flash
// cards for those topics. A quiz on just those topics follows, using the new questions Claude wrote with the
// lesson. That repeats until every topic is mastered, so the path grows with the student's progress.
//
// Once every topic is mastered, the final check still waits for one quiz with every question right: if the
// last quiz had any mistakes, a short review of the topics they were in (a "polish" step) and a quiz on those
// topics come first, until a quiz is answered without a mistake. Then the last step is a final check: a mixed quiz across all topics. Passing it
// (95% overall, and at least 2/3 of every topic right) marks the whole set Mastered. Failing it puts the
// topics under 80% back on the roadmap as a review, the same way any quiz does; if every topic is still at 80%
// or more (only the overall score fell short), the topics with mistakes get a polish review instead. Once the
// student answers a quiz without a mistake again, the final check comes back. The set's Roadmap button shows this: blue "Roadmap" while topics are
// being learned, a shiny blue "Check" when the final check is next, and a shiny gold "Mastered" after it.
//
// Without an API key (or if Claude fails) a review step falls back to the questions that were missed and
// the topic's own flash cards, and its quiz uses the set's existing questions, least-asked first.
//
// Saved on the set (so it syncs with cloud accounts):
//   c.topics  = [{ id: 't0', name, auto? }]           auto = a "Part N" fallback name (translated in the UI)
//   c.cards[i].topic, c.questions[i].topic, c.written[i].topic = topic id
//   c.roadmap = { v: 1, steps: [step], topics: { [id]: topicStats }, seen: { [question]: n }, completedAt?, checkedAt? }
//               completedAt = first time the set was mastered (its reward is given once); checkedAt = the final check
//               was passed and no topic has slipped since
//   c.cards[i].excluded, c.questions[i].excluded, c.written[i].excluded = true when the student marked it "Not needed":
//               it is left out of every study step, quiz and the final check (a card takes the quiz and written
//               questions made from it along, and Claude's questions on the same fact: c.questions[i].card names
//               the card's front on newer sets, older ones are matched by answer, see Games._kit.hiddenBy).
//               A topic with nothing left in it drops off the roadmap and out of the mastery count; the side list lets the student bring items back.
//   c.cardCap = { keep, of, at, off? }: the set had more than CARD_CAP flash cards to study, so only the `keep` most
//               important are studied (Claude picks them, see capCards). The rest get `capped: true` and `excluded: true`, so
//               they leave the studying and quizzes exactly like Not needed cards, but are not on the Restore list.
//               off = the student chose to study every card anyway (the capped cards lose `excluded`, keep `capped`).
//   step      = { id, kind: 'study' | 'quiz' | 'review', topics: [ids] (empty = all), state: 'todo' | 'done' | 'skipped',
//                 diagnostic? (the opening quiz), chosen? (a study step the student asked for), final?, recheck? (older sets), missed?: [missedItem], lesson?: { lessons: [{ topic, paragraphs, keyPoints, tip }] }, result? }
const Roadmap = (() => {
  const I = Icons.icon;
  const { buildMC, buildWritten, hiddenBy, liveIn, endScreen, shuffle, esc, pct, hideUndo } = Games._kit;
  const MASTERY = 80;   // % of a topic's questions right in one quiz
  const FOCUS_MAX = 3;  // weak topics per review step
  const FOCUS_QUIZ_MAX = 12;
  const CHECK_PASS = 95;  // % overall in the final check
  // Every topic needs at least 2/3 of its questions right in it, so one weak topic can't hide behind the others.
  const topicFloorMet = b => b.correct * 3 >= b.total * 2;

  // ---------------- topics ----------------
  const KINDS = ['cards', 'questions', 'written'];
  const itemText = (kind, it) => kind === 'cards' ? `${it.front} ${it.back}`
    : kind === 'questions' ? `${it.question} ${(it.choices || [])[it.answer] || ''}` : `${it.question} ${it.answer}`;
  const words = s => (String(s || '').toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []);
  // Short stable key for a question (how often it was asked is kept per key; Firestore map keys stay small).
  const qkey = q => { let h = 5381; const t = String(q); for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) >>> 0; return 'q' + h.toString(36); };
  const normName = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function hasTopics(c) {
    if (!Array.isArray(c.topics) || !c.topics.length) return false;
    const ids = new Set(c.topics.map(t => t.id));
    return (c.cards || []).every(k => ids.has(k.topic));
  }

  // names: topic names in order. assign: { cards: [index into names or -1], questions: [...], written: [...] }.
  // Items without a topic go to the topic whose text they share most words with.
  function setTopics(c, names, assign, auto = false) {
    const topics = names.map((n, i) => ({ id: 't' + i, name: String(n || '').trim().slice(0, 60) || `Part ${i + 1}`, ...(auto ? { auto: true } : {}) }));
    if (!topics.length) return fallbackTopics(c);
    const profile = topics.map(t => { const m = new Map(); words(t.name).forEach(w => m.set(w, (m.get(w) || 0) + 3)); return m; });
    const count = topics.map(() => 0);
    const add = (ti, text) => { words(text).forEach(w => profile[ti].set(w, (profile[ti].get(w) || 0) + 1)); count[ti]++; };
    const valid = ti => Number.isInteger(ti) && ti >= 0 && ti < topics.length;
    KINDS.forEach(k => (c[k] || []).forEach((it, i) => { const ti = (assign[k] || [])[i]; if (valid(ti)) add(ti, itemText(k, it)); }));
    KINDS.forEach(k => (c[k] || []).forEach((it, i) => {
      let ti = (assign[k] || [])[i];
      if (!valid(ti)) {
        const ws = words(itemText(k, it));
        let best = -1, bestScore = 0;
        profile.forEach((p, j) => { const sc = ws.reduce((a, w) => a + (p.get(w) || 0), 0); if (sc > bestScore || (sc === bestScore && best >= 0 && count[j] < count[best])) { best = j; bestScore = sc; } });
        ti = bestScore > 0 ? best : count.indexOf(Math.min(...count));
        add(ti, itemText(k, it));
      }
      it.topic = topics[ti].id;
    }));
    const used = new Set(KINDS.flatMap(k => (c[k] || []).map(it => it.topic)));
    c.topics = topics.filter(t => used.has(t.id));
    return c.topics;
  }

  // Claude's generation gives each item a topic *name*; turn those into ids.
  function fromNames(c, names) {
    names = (names || []).map(n => String(n || '').trim()).filter(Boolean);
    const keys = names.map(normName);
    const find = n => {
      const k = normName(n); if (!k) return -1;
      let i = keys.indexOf(k); if (i >= 0) return i;
      i = keys.findIndex(x => x && (x.includes(k) || k.includes(x)));
      return i;
    };
    const assign = {};
    KINDS.forEach(k => { assign[k] = (c[k] || []).map(it => find(it.topic)); });
    if (!names.length || assign.cards.every(i => i < 0)) return fallbackTopics(c);
    return setTopics(c, names, assign);
  }

  // No Claude: split the cards, in the order the notes taught them, into parts of about five.
  function fallbackTopics(c) {
    const n = (c.cards || []).length;
    const parts = Math.max(1, Math.min(6, Math.round(n / 5)));
    const size = Math.ceil(n / parts);
    const names = Array.from({ length: parts }, (_, i) => `Part ${i + 1}`);
    const assign = { cards: (c.cards || []).map((_, i) => Math.floor(i / size)), questions: [], written: [] };
    return setTopics(c, names, assign, true);
  }

  function fromGroups(c, groups) {
    const assign = { cards: [], questions: [], written: [] };
    (groups || []).forEach((g, ti) => KINDS.forEach(k => (g[k] || []).forEach(i => { if (Number.isInteger(i) && i >= 0 && i < (c[k] || []).length && assign[k][i] == null) assign[k][i] = ti; })));
    KINDS.forEach(k => { assign[k] = (c[k] || []).map((_, i) => assign[k][i] ?? -1); });
    return setTopics(c, (groups || []).map(g => g.name), assign);
  }

  const topicById = (c, id) => (c.topics || []).find(t => t.id === id);
  // A topic name inside markup: Claude's names are the user's content (never translated); "Part 2" is ours.
  const nameHTML = t => t ? (t.auto ? `<span>${esc(t.name)}</span>` : `<span data-no-i18n>${esc(t.name)}</span>`) : '';
  const namesHTML = (c, ids) => ids.map(id => nameHTML(topicById(c, id))).filter(Boolean).join('<span class="sep">, </span>');

  // ---------------- state ----------------
  function state(c) {
    if (!c.roadmap || !Array.isArray(c.roadmap.steps)) c.roadmap = { v: 1, steps: [], topics: {}, seen: {}, startedAt: Date.now() };
    const rm = c.roadmap; rm.topics = rm.topics || {}; rm.seen = rm.seen || {};
    return rm;
  }
  // ---------------- Not needed ----------------
  const isActive = it => it && !it.excluded;
  const activeCards = c => (c.cards || []).filter(isActive);
  // Topics that still have something to study: one whose every card and question is marked Not needed leaves
  // the roadmap, so it can't hold back mastery or the final check.
  const allIds = c => {
    const ok = liveIn(c), live = new Set(KINDS.flatMap(k => (c[k] || []).filter(ok).map(it => it.topic)));
    return (c.topics || []).map(t => t.id).filter(id => live.has(id));
  };
  const keepActive = (c, ids) => { const live = new Set(allIds(c)); return (ids || []).filter(id => live.has(id)); };
  const stepTopics = (c, step) => step.topics && step.topics.length ? keepActive(c, step.topics) : allIds(c);
  // Question texts the student marked Not needed (a card's front is the question made from it).
  // A card also takes the questions that test the same fact (Games._kit.hiddenBy).
  const droppedTexts = c => new Set([...(c.cards || []).filter(k => k.excluded).map(k => k.front),
    ...[...(c.questions || []), ...(c.written || [])].filter(q => q.excluded).map(q => q.question),
    ...[...hiddenBy(c)].map(q => q.question)]);
  function dropped(c) {
    return KINDS.flatMap(k => (c[k] || []).map((it, i) => it && it.excluded && !it.capped ? { kind: k, i, text: k === 'cards' ? it.front : it.question } : null)).filter(Boolean);
  }
  // Mark a card or question Not needed (or bring it back) and save the set.
  function dropper(c, ctx) {
    const set = on => item => {
      const src = item.src || item;
      if (on) src.excluded = true; else delete src.excluded;
      delete src.capped; // the student's own choice now, whatever the card cap said
      ctx.save(c);
      // A dropped card: have Claude find the questions on its fact that don't name it (see linkDropped).
      if (on && src.front != null) linkDropped(c, ctx);
    };
    return { remove: set(true), restore: set(false) };
  }
  // ---------------- the card cap ----------------
  // Dense notes can make a huge set (12 pages once made 100 cards), far more than anyone can study. A set with
  // more than CARD_CAP cards to study is studied through its CARD_CAP most important ones: Claude picks them
  // (API.rank), or without Claude a share of every topic, favouring the cards Claude's own questions test.
  // It happens once per set (c.cardCap), when it is made or when its roadmap opens. The left-out cards then work
  // like Not needed ones (their questions go too, see linkDropped), and the side list can bring them all back.
  const CARD_CAP = 40;
  const RANK_WAIT = 90000;
  const needsCap = c => !c.cardCap && hasTopics(c) && activeCards(c).length > CARD_CAP;
  // Without Claude: every topic gets a share of the cap in proportion to its cards (at least 2), and inside a topic
  // the cards that Claude's questions name come first (they are what the set quizzes on), then the notes' order.
  function fallbackKeep(c, cards, n) {
    const byTopic = new Map();
    cards.forEach((k, i) => { const t = k.topic || ''; if (!byTopic.has(t)) byTopic.set(t, []); byTopic.get(t).push(i); });
    const named = new Map();
    for (const q of [...(c.questions || []), ...(c.written || [])]) if (q && q.card) { const f = normName(q.card); named.set(f, (named.get(f) || 0) + 1); }
    for (const list of byTopic.values()) list.sort((a, b) => (named.get(normName(cards[b].front)) || 0) - (named.get(normName(cards[a].front)) || 0) || a - b);
    const groups = [...byTopic.values()];
    const share = groups.map(g => Math.min(g.length, 2));
    let left = n - share.reduce((a, b) => a + b, 0);
    // The rest of the cap goes out by largest remainder of each topic's fair share.
    while (left > 0) {
      let best = -1, bestGap = -Infinity;
      groups.forEach((g, i) => { if (share[i] >= g.length) return; const gap = g.length * n / cards.length - share[i]; if (gap > bestGap) { bestGap = gap; best = i; } });
      if (best < 0) break;
      share[best]++; left--;
    }
    return groups.flatMap((g, i) => g.slice(0, share[i]));
  }
  // Keep only these cards (indexes into `cards`, the cards being studied) and leave the rest out.
  function applyCap(c, cards, keep) {
    const kept = new Set(keep.map(i => cards[i]));
    for (const k of cards) if (!kept.has(k)) { k.excluded = true; k.capped = true; }
    c.cardCap = { keep: kept.size, of: cards.length, at: Date.now() };
  }
  // Cap the set if it has too many cards. Resolves true when it changed the set (the caller saves it).
  async function capCards(c, settings, signal) {
    if (!needsCap(c)) return false;
    const cards = activeCards(c), n = CARD_CAP;
    let keep = [];
    if (settings && API.hasKey(settings.apiKey)) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), RANK_WAIT);
      const stop = () => ctl.abort();
      if (signal) signal.addEventListener('abort', stop);
      try {
        keep = await API.rank({ creation: c, cards: cards.map(k => ({ front: k.front, back: k.back, topic: (topicById(c, k.topic) || {}).name || '' })), n, apiKey: settings.apiKey, model: settings.model, signal: ctl.signal });
      } catch (e) { keep = []; } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop); }
    }
    if (signal && signal.aborted) return false;
    if (!needsCap(c)) return false; // capped meanwhile (another tab, the same set opened twice)
    // Claude's list, topped up from the fallback if it came back short; and never a topic left with nothing.
    const fb = fallbackKeep(c, cards, n), have = new Set(keep);
    for (const i of fb) { if (have.size >= n) break; if (!have.has(i)) { have.add(i); keep.push(i); } }
    const topicsKept = new Set(keep.map(i => cards[i].topic));
    for (const t of new Set(cards.map(k => k.topic))) {
      if (topicsKept.has(t)) continue;
      const add = fb.filter(i => cards[i].topic === t).slice(0, 2);
      keep.push(...add);
    }
    applyCap(c, cards, keep);
    return true;
  }
  // The student can study every card after all, and go back to the key ones.
  function setCapOff(c, off) {
    if (!c.cardCap) return;
    for (const k of c.cards || []) if (k && k.capped) { if (off) delete k.excluded; else k.excluded = true; }
    if (off) c.cardCap.off = true; else delete c.cardCap.off;
  }

  function topicLevel(c, id) {
    const t = state(c).topics[id];
    if (!t || !t.last) return 'new';
    if (t.mastered) return 'mastered';
    return pct(t.last.correct, t.last.total) >= 50 ? 'close' : 'weak';
  }
  const lastPct = (c, id) => { const t = state(c).topics[id]; return t && t.last ? pct(t.last.correct, t.last.total) : null; };
  function weakTopics(c) {
    return allIds(c).filter(id => topicLevel(c, id) !== 'mastered')
      .sort((a, b) => (lastPct(c, a) ?? 101) - (lastPct(c, b) ?? 101));
  }
  // Is the final check the next thing to do? Every topic mastered, and the latest quiz had no mistakes (or the
  // check itself is already on the path).
  function checkReady(c) {
    const steps = (c.roadmap && c.roadmap.steps) || [], last = steps[steps.length - 1];
    if (!last) return false;
    if (last.state === 'todo') return !!last.final && !staleCheck(c, steps);
    return last.kind === 'quiz' && !!last.result && !slipTopics(c, last).length;
  }
  // An untouched final check right after a quiz with mistakes (sets from before the no-mistakes rule).
  function staleCheck(c, steps) {
    const tail = steps[steps.length - 1], prev = steps[steps.length - 2];
    return !!(tail && tail.state === 'todo' && tail.final && !tail.retake && prev && prev.kind === 'quiz' && !prev.final && slipTopics(c, prev).length);
  }
  // The topics a finished quiz had mistakes in (still on the roadmap, weakest first).
  const slipTopics = (c, step) => keepActive(c, [...new Set(((step.result || {}).missed || []).map(m => m.topic))])
    .sort((a, b) => (lastPct(c, a) ?? 101) - (lastPct(c, b) ?? 101));
  // status: 'new' (not started), 'learning', 'check' (every topic mastered, final check next) or 'mastered'.
  function summary(c) {
    if (!hasTopics(c)) return null;
    const rm = c.roadmap;
    const total = allIds(c).length, mastered = allIds(c).filter(id => topicLevel(c, id) === 'mastered').length;
    const started = !!(rm && rm.steps && rm.steps.some(s => s.state !== 'todo'));
    const allMastered = total > 0 && mastered === total, complete = allMastered && !!(rm && rm.checkedAt);
    const status = complete ? 'mastered' : allMastered && checkReady(c) ? 'check' : started ? 'learning' : 'new';
    return { total, mastered, started, allMastered, complete, status };
  }
  const nextId = rm => 's' + (rm.steps.reduce((m, s) => Math.max(m, +String(s.id).slice(1) || 0), 0) + 1);

  // The step to do now, adding the next one to the path when the last is finished. Null = the set is mastered
  // (every topic mastered and the final check passed).
  let freshStep = null; // id of a step just added, so the overview can animate it in
  function current(c) {
    const rm = state(c), steps = rm.steps;
    // Sets from before the no-mistakes rule may have a final check waiting right after a quiz with mistakes:
    // take that untouched check off the path, so the review of those mistakes comes first.
    if (staleCheck(c, steps)) steps.pop();
    const last = steps[steps.length - 1];
    const push = s => { const step = Object.assign({ id: nextId(rm), topics: [], state: 'todo', createdAt: Date.now() }, s); steps.push(step); freshStep = step.id; return step; };
    if (!last) return push({ kind: 'quiz', diagnostic: true });
    // A roadmap from before the diagnostic quiz that was never started: begin it with the diagnostic instead.
    if (steps.length === 1 && last.kind === 'study' && last.state === 'todo' && !last.chosen) {
      steps.pop(); return push({ kind: 'quiz', diagnostic: true });
    }
    // A review or topic quiz whose topics were all marked Not needed has nothing left to do: skip it.
    const gone = s => !!(s.topics && s.topics.length) && !keepActive(c, s.topics).length;
    if (last.state === 'todo' && gone(last)) { last.state = 'skipped'; last.doneAt = Date.now(); }
    if (last.state === 'todo') return last;
    if (last.kind !== 'quiz' && !gone(last)) return push({ kind: 'quiz', topics: keepActive(c, last.topics), ...(last.polish ? { polish: true } : {}) });
    const weak = weakTopics(c);
    if (!weak.length) {
      if (rm.checkedAt) return null;
      // Every topic is at 80%, but the final check waits for a quiz with no mistakes. That includes a failed
      // final check where only the overall score fell short: review its mistakes before trying again.
      const failedCheck = last.final && !!last.result && last.result.passed === false;
      const slips = last.kind === 'quiz' && (!last.final || failedCheck) ? slipTopics(c, last).slice(0, FOCUS_MAX) : [];
      if (slips.length) return push({ kind: 'review', topics: slips, missed: missedFor(c, slips), polish: true });
      return push({ kind: 'quiz', final: true });
    }
    const focus = weak.slice(0, FOCUS_MAX);
    return push({ kind: 'review', topics: focus, missed: missedFor(c, focus) });
  }
  // Questions the student got wrong on these topics, most recent quiz first, a few per topic.
  function missedFor(c, ids) {
    const out = [], seen = new Set(droppedTexts(c)), per = {};
    for (const s of state(c).steps.slice().reverse()) {
      if (s.kind !== 'quiz' || !s.result) continue;
      for (const m of s.result.missed || []) {
        if (!ids.includes(m.topic) || seen.has(m.q) || (per[m.topic] || 0) >= 5) continue;
        seen.add(m.q); per[m.topic] = (per[m.topic] || 0) + 1; out.push(m);
      }
    }
    return out;
  }

  // ---------------- building a quiz ----------------
  // Questions per topic. The final check asks a little more, so one slip doesn't decide a topic, and so does
  // the diagnostic, since a topic it passes is skipped without any studying.
  function perTopic(step, n) {
    if (step.topics && step.topics.length) return Math.max(3, Math.min(5, Math.floor(FOCUS_QUIZ_MAX / n)));
    if (step.final || step.diagnostic) return n <= 3 ? 5 : n <= 6 ? 4 : 3;
    return n <= 6 ? 3 : 2;
  }
  function quizItems(c, step) {
    const rm = state(c);
    const ids = stepTopics(c, step), focus = !!(step.topics && step.topics.length);
    const mc = buildMC(c).filter(i => i.choices.length >= 3);
    const written = buildWritten(c, 999);
    // The questions Claude wrote for the review step just before this quiz.
    const prev = rm.steps[rm.steps.indexOf(step) - 1];
    const freshFrom = prev && prev.kind === 'review' ? prev.id : null;
    const missedQ = new Set(focus ? missedFor(c, ids).map(m => m.q) : []);
    const origin = new Map([...(c.questions || []), ...(c.written || [])].map(q => [q.question, q.origin]));
    // The final check asks a little more per topic, so one slip doesn't decide a topic.
    const per = perTopic(step, ids.length);
    // Typed answers are at most half of the quiz. The written share is
    // spread over the topics: each gets half its questions rounded down, and a few topics, picked at random,
    // get one more, so the whole quiz reaches (but never passes) half. The rest are multiple choice.
    // (Before, typed answers were a floor and multiple choice only a ceiling, so a topic with many short
    // flash cards and missed typed answers could be all typed answers, and whole quizzes nearly so.)
    const capW = Math.floor(per * ids.length / 2);
    const wantW = new Map(ids.map(id => [id, Math.floor(per / 2)]));
    for (const id of shuffle(ids).slice(0, Math.max(0, capW - Math.floor(per / 2) * ids.length))) wantW.set(id, wantW.get(id) + 1);
    const byTopic = [];
    for (const id of ids) {
      const pool = [...mc, ...written].filter(i => i.topic === id);
      const score = i => (rm.seen[qkey(i.q)] || 0) * 3 + (i.fromCard ? 1.5 : 0) - (missedQ.has(i.q) ? 2 : 0)
        - (freshFrom && origin.get(i.q) === freshFrom ? 5 : 0) + Math.random();
      const ranked = pool.map(i => [score(i), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      const picked = [], usedQ = new Set();
      const take = (ok, max) => { let n = 0; for (const i of ranked) { if (picked.length >= per || n >= max) break; if (!usedQ.has(i.q) && ok(i)) { picked.push(i); usedQ.add(i.q); n++; } } };
      take(i => i.kind === 'written', wantW.get(id));
      take(i => i.kind !== 'written', per);
      // A topic short of multiple choice tops up with typed answers; the trim below keeps the quiz at half.
      take(() => true, per);
      byTopic.push(picked);
    }
    // Different topics may share a card: drop repeats across topics too.
    const seenQ = new Set();
    for (const p of byTopic) for (let j = p.length - 1; j >= 0; j--) if (seenQ.has(p[j].q)) p.splice(j, 1); else seenQ.add(p[j].q);
    trimWritten(byTopic);
    return shuffle(byTopic.flat());
  }
  // Drop typed answers until they are at most half of the quiz, from the topics with the most typed answers
  // first. Each topic keeps at least one question.
  function trimWritten(byTopic) {
    const nW = p => p.filter(i => i.kind === 'written').length;
    for (;;) {
      const total = byTopic.reduce((a, p) => a + p.length, 0), w = byTopic.reduce((a, p) => a + nW(p), 0);
      if (w * 2 <= total) return;
      const p = byTopic.filter(p => p.length > 1 && nW(p)).sort((a, b) => nW(b) - nW(a) || b.length - a.length)[0];
      if (!p) return;
      let j = p.length - 1; while (p[j].kind !== 'written') j--;
      p.splice(j, 1);
    }
  }

  // Did a final check pass? 95% overall, and at least 2/3 of every topic it asked about.
  const checkPassed = (res, by) => res.total === 0 || (res.score * 100 >= res.total * CHECK_PASS && Object.values(by).every(topicFloorMet));

  // Record a finished quiz on the roadmap. Returns the topics mastered for the first time in it.
  function recordQuiz(c, step, res) {
    const rm = state(c), by = {};
    for (const a of res.answers) {
      const id = a.item.topic; if (!id) continue;
      const b = by[id] || (by[id] = { correct: 0, total: 0 });
      b.total++; if (a.correct) b.correct++;
      rm.seen[qkey(a.item.q)] = (rm.seen[qkey(a.item.q)] || 0) + 1;
    }
    // A passed final check keeps every topic mastered (a single slip there doesn't undo it); a failed one
    // judges each topic like any quiz, so the ones under 80% go back on the roadmap.
    const passed = step.final ? checkPassed(res, by) : null;
    if (step.final) { if (passed) rm.checkedAt = Date.now(); else delete rm.checkedAt; }
    else if (Object.values(by).some(b => pct(b.correct, b.total) < MASTERY)) delete rm.checkedAt; // a slipped topic needs a new check
    const newly = [];
    for (const [id, b] of Object.entries(by)) {
      const t = rm.topics[id] || (rm.topics[id] = { asked: 0, correct: 0, rounds: 0 });
      t.asked += b.total; t.correct += b.correct; t.rounds++;
      t.last = { correct: b.correct, total: b.total, at: Date.now() };
      const was = !!t.mastered;
      t.mastered = passed || pct(b.correct, b.total) >= MASTERY;
      if (t.mastered && !was) { t.masteredAt = Date.now(); if (!t.everMastered) { t.everMastered = true; newly.push(id); } }
    }
    // A topic with nothing to ask can't be quizzed; count it as mastered once it has been studied.
    const askable = new Set([...buildMC(c).filter(i => i.choices.length >= 3), ...buildWritten(c, 999)].map(i => i.topic));
    if (!step.diagnostic) for (const id of stepTopics(c, step)) if (!by[id] && !rm.topics[id] && !askable.has(id)) rm.topics[id] = { asked: 0, correct: 0, rounds: 1, mastered: true, untestable: true, last: { correct: 0, total: 0, at: Date.now() } };
    const answerText = a => a.item.kind === 'written' ? (a.typed || '') : (a.item.choices[a.picked] ?? '');
    step.state = 'done'; step.doneAt = Date.now();
    step.result = {
      score: res.score, total: res.total, pct: res.pct, byTopic: by, newlyMastered: newly, ...(step.final ? { passed } : {}),
      missed: res.answers.filter(a => !a.correct).map(a => ({
        q: a.item.q, topic: a.item.topic, explanation: a.item.explanation || '', yours: answerText(a),
        answer: a.item.kind === 'written' ? a.item.answer : a.item.choices[a.item.answer],
      })),
    };
    return newly;
  }

  // ---------------- Claude: topics for older sets, lessons for review steps ----------------
  let live = null; // the set on screen, so background work updates the same object the page uses
  let onJob = null; // redraw hook for the page waiting on a lesson
  const jobs = new Map(), jobErrors = new Map();
  const jobKey = (c, step) => c.id + '/' + step.id;

  function reviewFocus(c, step) {
    const gone = droppedTexts(c); // Not needed cards and their questions stay out of the lesson and the new questions
    return step.topics.map(id => ({
      name: (topicById(c, id) || {}).name || id,
      accuracy: lastPct(c, id) ?? 0,
      cards: (c.cards || []).filter(k => k.topic === id && isActive(k)),
      dropped: (c.cards || []).filter(k => k && k.topic === id && k.excluded && k.front),
      missed: (step.missed || []).filter(m => m.topic === id && !gone.has(m.q)).map(m => ({ question: m.q, answer: m.answer, studentAnswer: m.yours })),
      asked: [...(c.questions || []), ...(c.written || [])].filter(q => q.topic === id).map(q => q.question),
    }));
  }
  // For the quiz: asks Claude whether a typed answer that the local marking turned down means the same as the
  // expected one, with the flash cards on the same topic and the set's notes (when it has them) as context.
  // null without a key, so the quiz marks locally only.
  function judgeFor(c, ctx) {
    const s = ctx.settings();
    if (!API.hasKey(s.apiKey)) return null;
    return (item, typed) => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
      const context = activeCards(c).filter(k => k.front && k.back && (!item.topic || k.topic === item.topic)).slice(0, 40)
        .map(k => `${k.front} → ${k.back}`);
      return API.judge({ item: { question: item.q, answer: item.answer, accepted: item.accepted || [], explanation: item.explanation || '', setName: c.name || '', fromTopic: c.source === 'topic', context, notes: Prompts.notesText(c) },
        typed, apiKey: s.apiKey, model: s.model, signal: ctl.signal }).finally(() => clearTimeout(timer));
    };
  }
  function startLesson(c, step, ctx) {
    const key = jobKey(c, step), s = ctx.settings();
    if (step.lesson || jobs.has(key) || !API.hasKey(s.apiKey)) return;
    jobErrors.delete(key);
    const focus = reviewFocus(c, step);
    const p = API.review({ creation: c, focus, apiKey: s.apiKey, model: s.model })
      .then(r => checkLesson(c, focus, r, s))
      .then(r => applyLesson(c.id, step.id, r, ctx))
      .catch(e => { jobErrors.set(key, e.message || String(e)); })
      .finally(() => { jobs.delete(key); if (onJob) onJob(); });
    jobs.set(key, p);
  }
  // A review step's lesson and new questions go through the fact check before the student sees them: anything
  // that disagrees with the notes, or a question on something neither the cards nor the lesson teach, is dropped.
  // If the check itself fails, they are kept and the set is checked again later (`unchecked`, see audit()).
  async function checkLesson(c, focus, r, s) {
    const studied = focus.flatMap(f => f.cards.map(k => `${k.front} -> ${k.back}`));
    try {
      const v = await API.verify({ notes: Prompts.notesText(c), set: { questions: r.questions || [], written: r.written || [], lessons: r.lessons || [] }, studied, apiKey: s.apiKey, model: s.model });
      return { ...r, questions: v.questions, written: v.written, lessons: v.lessons };
    } catch (e) {
      return { ...r, unchecked: true };
    }
  }
  async function applyLesson(id, stepId, r, ctx) {
    const c = live && live.id === id ? live : await Store.get(id);
    if (!c) return;
    const step = state(c).steps.find(s => s.id === stepId);
    if (!step || step.lesson) return;
    const byName = new Map(step.topics.map(tid => [normName((topicById(c, tid) || {}).name), tid]));
    const tidFor = n => { const k = normName(n); if (byName.has(k)) return byName.get(k); for (const [name, tid] of byName) if (name && (name.includes(k) || k.includes(name))) return tid; return step.topics.length === 1 ? step.topics[0] : null; };
    const str = x => String(x || '').trim();
    step.lesson = {
      lessons: (r.lessons || []).map(l => ({ topic: tidFor(l.topic), paragraphs: (l.paragraphs || []).map(str).filter(Boolean), keyPoints: (l.keyPoints || []).map(str).filter(Boolean), tip: str(l.tip) }))
        .filter(l => l.topic && l.paragraphs.length),
      model: r._model, createdAt: Date.now(),
    };
    const known = new Set([...(c.questions || []), ...(c.written || [])].map(q => normName(q.question)));
    // The card a new question tests, as Claude named it (its front), kept only when it is one of the set's cards.
    const fronts = new Set((c.cards || []).map(k => normName(k.front)));
    const cardOf = q => q.card && fronts.has(normName(q.card)) ? { card: str(q.card) } : {};
    for (const q of r.questions || []) {
      const topic = tidFor(q.topic);
      if (!topic || !q.question || !Array.isArray(q.choices) || q.choices.length !== 4 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3 || known.has(normName(q.question))) continue;
      known.add(normName(q.question));
      c.questions.push({ question: str(q.question), choices: q.choices.map(str), answer: q.answer, explanation: str(q.explanation), topic, origin: stepId, ...cardOf(q) });
    }
    c.written = c.written || [];
    for (const q of r.written || []) {
      const topic = tidFor(q.topic);
      if (!topic || !q.question || !q.answer || known.has(normName(q.question))) continue;
      known.add(normName(q.question));
      c.written.push({ question: str(q.question), answer: str(q.answer), accepted: (Array.isArray(q.accepted) ? q.accepted : []).map(str).filter(Boolean), explanation: str(q.explanation), topic, origin: stepId, ...cardOf(q) });
    }
    if (r.unchecked) delete c.checked;
    await ctx.save(c);
  }

  // ---------------- fact check for sets already saved ----------------
  // Sets made before the fact check (and any whose check failed) get one pass over their quiz questions when the
  // roadmap opens: every question that disagrees with the notes (or, without notes, the cards and lessons) or
  // asks about something the student was never taught is removed. c.checked = AUDIT_V marks a set as done.
  // Bump AUDIT_V when the check's rules change, so every set is checked again.
  const AUDIT_V = 1;
  const AUDIT_WAIT = 120000;
  const audits = new Map(); // set id -> running check
  // Everything the student is taught: the active flash cards and the lessons of review steps.
  function taughtLines(c) {
    const lines = activeCards(c).filter(k => k.front && k.back).map(k => `${k.front} -> ${k.back}`);
    for (const st of state(c).steps) for (const l of (st.lesson && st.lesson.lessons) || []) lines.push(...l.keyPoints, ...l.paragraphs);
    return lines;
  }
  function audit(c, ctx) {
    if (c.checked === AUDIT_V) return null;
    if (audits.has(c.id)) return audits.get(c.id);
    const s = ctx.settings();
    if (!API.hasKey(s.apiKey)) return null;
    const qs = (c.questions || []).filter(q => q && q.question && !q.excluded), ws = (c.written || []).filter(q => q && q.question && !q.excluded);
    if (!qs.length && !ws.length) { c.checked = AUDIT_V; return null; }
    // A quiz waits for this, so it never takes longer than AUDIT_WAIT.
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), AUDIT_WAIT);
    const p = API.verify({ notes: Prompts.notesText(c), set: { questions: qs, written: ws }, studied: taughtLines(c), apiKey: s.apiKey, model: s.model, signal: ctl.signal })
      .then(async v => {
        const keep = new Set([...v.questions, ...v.written].map(q => q.question));
        const bad = new Set([...qs, ...ws].map(q => q.question).filter(t => !keep.has(t)));
        const t = live && live.id === c.id ? live : (await Store.get(c.id)) || c;
        t.questions = (t.questions || []).filter(q => !bad.has(q.question));
        t.written = (t.written || []).filter(q => !bad.has(q.question));
        t.checked = AUDIT_V;
        if (t !== c) { c.questions = t.questions; c.written = t.written; c.checked = AUDIT_V; }
        await ctx.save(t);
      })
      .catch(() => { /* kept as is; tried again next time the roadmap opens */ })
      .finally(() => { clearTimeout(timer); audits.delete(c.id); if (onJob) onJob(); });
    audits.set(c.id, p);
    return p;
  }

  // ---------------- Not needed: Claude's questions on a dropped card's fact ----------------
  // A question leaves with a Not needed card when it names the card in `card` (Games._kit.hiddenBy). Many don't:
  // a review step writes its questions in the background before the student reaches its flash cards, so a card
  // dropped there was never named, and older sets only have the word matching, which misses questions that ask
  // about the fact in other words ("Why is opening stomata at night an advantage for CAM plants?" beside the
  // card "When do CAM plants open their stomata?"). So whenever a card is marked Not needed, and when the
  // roadmap or a quiz opens, the questions still in play go to Claude with the dropped cards, and each one that
  // tests a dropped card's fact gets that card's front in `card`: it leaves with the card and comes back with
  // Restore. c.dropLinked is a fingerprint of what was last checked, so the same questions aren't sent again.
  // A quiz waits for this (up to LINK_WAIT), so the questions it just took out can't turn up in it.
  const LINK_WAIT = 30000;
  const linking = new Map(); // set id -> running match
  const linkFailed = new Map(); // set id -> fingerprint that failed this visit (not retried until something changes)
  function linkCandidates(c) {
    const gone = (c.cards || []).filter(k => k && k.excluded && k.front);
    if (!gone.length) return { gone, qs: [] };
    const fronts = new Set((c.cards || []).filter(k => k && k.front).map(k => normName(k.front)));
    const hidden = hiddenBy(c);
    // Questions that already name one of the set's cards are settled: they go and come back with that card.
    const qs = [...(c.questions || []), ...(c.written || [])]
      .filter(q => q && q.question && !q.excluded && !hidden.has(q) && !(q.card && fronts.has(normName(q.card))));
    return { gone, qs };
  }
  const linkSig = ({ gone, qs }) => qkey(gone.map(k => k.front).sort().join('\n') + '\n--\n' + qs.map(q => q.question).sort().join('\n'));
  // links: [{ question: text, card: front }] -> name the card on those questions. Returns how many changed.
  function linkQuestions(c, links) {
    const fronts = new Map((c.cards || []).filter(k => k && k.excluded && k.front).map(k => [normName(k.front), k.front]));
    const want = new Map();
    for (const l of links || []) { const f = fronts.get(normName(l && l.card)); if (f && l.question) want.set(normName(l.question), f); }
    const allFronts = new Set((c.cards || []).filter(k => k && k.front).map(k => normName(k.front)));
    let n = 0;
    for (const q of [...(c.questions || []), ...(c.written || [])]) {
      if (!q || !q.question || (q.card && allFronts.has(normName(q.card)))) continue;
      const f = want.get(normName(q.question));
      if (f) { q.card = f; n++; }
    }
    return n;
  }
  function linkDropped(c, ctx) {
    if (linking.has(c.id)) return linking.get(c.id);
    const s = ctx.settings();
    if (!API.hasKey(s.apiKey)) return null;
    const cand = linkCandidates(c);
    const sig = linkSig(cand);
    if (!cand.gone.length || !cand.qs.length || c.dropLinked === sig || linkFailed.get(c.id) === sig) return null;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), LINK_WAIT);
    const answerOf = q => Array.isArray(q.choices) ? q.choices[q.answer] ?? '' : q.answer;
    const p = API.links({
      cards: cand.gone.map(k => ({ front: k.front, back: k.back })),
      questions: cand.qs.slice(0, 300).map(q => ({ question: q.question, answer: answerOf(q) })),
      apiKey: s.apiKey, model: s.model, signal: ctl.signal,
    })
      .then(async links => {
        const t = live && live.id === c.id ? live : (await Store.get(c.id)) || c;
        linkQuestions(t, links);
        t.dropLinked = linkSig(linkCandidates(t));
        if (t !== c) { linkQuestions(c, links); c.dropLinked = t.dropLinked; }
        await ctx.save(t);
      })
      .catch(() => { linkFailed.set(c.id, sig); /* the word matching still applies; tried again once something changes */ })
      .finally(() => { clearTimeout(timer); linking.delete(c.id); if (onJob) onJob(); });
    linking.set(c.id, p);
    return p;
  }

  // ---------------- only what was taught ----------------
  // The prompts and the fact check ask Claude never to quiz on something the student wasn't taught, but those only
  // remove what they catch: a question that slips through ("...moves hydrogen ions into which space?" when no card
  // or lesson ever names the intermembrane space) stayed in the quizzes. So now a question has to show what taught
  // it before it is asked: a card being studied (`card` = that card's front), or a review lesson the student has
  // read (`taught` = that review step's id). Questions with neither go to Claude with the cards being studied and
  // the lessons read; each gets the card or lesson that teaches it, or `untaught: true`, which keeps it out of
  // every quiz and Notemon (Games._kit.liveIn). When the cards being studied change (Restore, "Study all cards",
  // a new lesson read), untaught questions are asked about again, since something may teach them now.
  // c.taughtSig is a fingerprint of what was last checked. A quiz waits for this (up to LINK_WAIT).
  const teaching = new Map(); // set id -> running check
  const teachFailed = new Map(); // set id -> fingerprint that failed this visit
  // Lessons the student has read: review steps they finished (a skipped review's lesson was never read).
  function readLessons(c) {
    const out = [];
    for (const st of state(c).steps) {
      if (st.kind !== 'review' || st.state !== 'done' || !st.lesson) continue;
      for (const l of st.lesson.lessons || []) {
        const text = [...(l.paragraphs || []), ...(l.keyPoints || []), ...(l.tip ? [l.tip] : [])].join(' ');
        if (text.trim()) out.push({ step: st.id, text: `[${(topicById(c, l.topic) || {}).name || ''}] ${text}` });
      }
    }
    return out;
  }
  function teachCandidates(c) {
    const cards = activeCards(c).filter(k => k.front && k.back);
    const fronts = new Set(cards.map(k => normName(k.front)));
    const read = new Set(state(c).steps.filter(st => st.kind === 'review' && st.state === 'done').map(st => st.id));
    const hidden = hiddenBy(c);
    const qs = [...(c.questions || []), ...(c.written || [])].filter(q => q && q.question && !q.excluded && !hidden.has(q)
      && !(q.card && fronts.has(normName(q.card))) && !(q.taught && read.has(q.taught)));
    return { cards, lessons: readLessons(c), qs };
  }
  const teachSig = ({ cards, lessons, qs }) => qkey(cards.map(k => k.front).sort().join('\n') + '\n--\n' + lessons.map(l => l.step).sort().join('\n')
    + '\n--\n' + qs.map(q => q.question).sort().join('\n'));
  // results: [{ question: text, by: { card: front } | { lesson: index into lessons } | null }]. Returns how many it marked untaught.
  function applyTaught(c, results, lessons) {
    const fronts = new Map(activeCards(c).filter(k => k.front).map(k => [normName(k.front), k.front]));
    const all = new Set((c.cards || []).filter(k => k && k.front).map(k => normName(k.front)));
    const by = new Map((results || []).filter(r => r && r.question).map(r => [normName(r.question), r.by]));
    let n = 0;
    for (const q of [...(c.questions || []), ...(c.written || [])]) {
      if (!q || !q.question || !by.has(normName(q.question))) continue;
      const b = by.get(normName(q.question));
      const front = b && b.card != null ? fronts.get(normName(b.card)) : null;
      const step = b && b.lesson != null && lessons[b.lesson] ? lessons[b.lesson].step : null;
      if (front) {
        // Never move a question off a card it already names (a Not needed card keeps its questions).
        if (!(q.card && all.has(normName(q.card)))) q.card = front;
        delete q.untaught;
      } else if (step) { q.taught = step; delete q.untaught; }
      else if (!b) { if (!q.untaught) n++; q.untaught = true; }
    }
    return n;
  }
  function teachCheck(c, ctx) {
    if (teaching.has(c.id)) return teaching.get(c.id);
    const s = ctx.settings();
    if (!API.hasKey(s.apiKey)) return null;
    const cand = teachCandidates(c), sig = teachSig(cand);
    if (!cand.qs.length || !cand.cards.length || c.taughtSig === sig || teachFailed.get(c.id) === sig) return null;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), LINK_WAIT);
    const answerOf = q => Array.isArray(q.choices) ? q.choices[q.answer] ?? '' : q.answer;
    const qs = cand.qs.slice(0, 300);
    const p = API.taught({
      cards: cand.cards.map(k => ({ front: k.front, back: k.back })),
      lessons: cand.lessons.map(l => l.text),
      questions: qs.map(q => ({ question: q.question, answer: answerOf(q) })),
      apiKey: s.apiKey, model: s.model, signal: ctl.signal,
    })
      .then(async results => {
        const t = live && live.id === c.id ? live : (await Store.get(c.id)) || c;
        applyTaught(t, results, cand.lessons);
        // Only settled when every question got an answer; otherwise the rest are asked about next time.
        t.taughtSig = results.length >= qs.length && qs.length === cand.qs.length ? teachSig(teachCandidates(t)) : null;
        if (t !== c) { applyTaught(c, results, cand.lessons); c.taughtSig = t.taughtSig; }
        await ctx.save(t);
      })
      .catch(() => { teachFailed.set(c.id, sig); /* the questions stay as they are; tried again once something changes */ })
      .finally(() => { clearTimeout(timer); teaching.delete(c.id); if (onJob) onJob(); });
    teaching.set(c.id, p);
    return p;
  }

  // ---------------- views ----------------
  const STEP_TEXT = {
    study: { icon: 'book', title: 'Study the whole set', short: 'Study' },
    quiz: { icon: 'quiz', title: 'Quiz on everything', short: 'Quiz' },
    diagnostic: { icon: 'quiz', title: 'Diagnostic quiz', short: 'Quiz' },
    focusQuiz: { icon: 'quiz', title: 'Quiz on these topics', short: 'Quiz' },
    recheck: { icon: 'quiz', title: 'Check everything again', short: 'Quiz' },
    final: { icon: 'shield', title: 'Final check', short: 'Check' },
    review: { icon: 'target', title: 'Review your weakest topics', short: 'Review' },
    polish: { icon: 'target', title: 'Review what you missed', short: 'Review' },
  };
  const textFor = s => s.kind === 'review' ? (s.polish ? STEP_TEXT.polish : STEP_TEXT.review) : s.kind === 'study' ? STEP_TEXT.study
    : s.final ? STEP_TEXT.final : s.diagnostic ? STEP_TEXT.diagnostic : s.recheck ? STEP_TEXT.recheck : s.topics && s.topics.length ? STEP_TEXT.focusQuiz : STEP_TEXT.quiz;
  const levelText = { mastered: 'Mastered', close: 'Almost there', weak: 'Needs work', new: 'Not tested yet' };

  function render(root, c, ctx, sub) {
    live = c;
    let disposed = false;
    const cleanup = () => { disposed = true; onJob = null; if (live === c) live = null; if (abort) abort.abort(); hideUndo(); };
    const drop = dropper(c, ctx);
    let abort = null;
    start();
    return cleanup;

    // Topics first, then the card cap, then the background checks and the page.
    function start() {
      if (disposed) return;
      if (!hasTopics(c)) return prepareTopics();
      if (needsCap(c)) return prepareCap();
      audit(c, ctx);
      linkDropped(c, ctx);
      teachCheck(c, ctx);
      draw();
    }

    function draw() {
      if (disposed) return;
      onJob = null;
      if (!allIds(c).length) return emptyView(); // everything is marked Not needed
      // The set's Check button links here: open the final check (or the roadmap, if it isn't next any more).
      if (sub === 'check') {
        const rm = state(c), before = rm.steps.length, next = current(c);
        if (rm.steps.length !== before) ctx.save(c);
        location.replace(`#roadmap/${c.id}${next && next.final ? '/' + next.id : ''}`);
        return;
      }
      const step = sub && state(c).steps.find(s => s.id === sub);
      if (sub && !step) { location.hash = `#roadmap/${c.id}`; return; }
      // A review or topic quiz whose topics were all marked Not needed: the roadmap skips it.
      if (step && step.state === 'todo' && step.topics && step.topics.length && !stepTopics(c, step).length) return location.replace(`#roadmap/${c.id}`);
      if (!step) return overview();
      if (step.state !== 'todo') return step.kind === 'review' ? reviewView(step, true) : overview();
      if (step.kind === 'study') return studyView(step);
      if (step.kind === 'review') return reviewView(step, false);
      return quizView(step);
    }

    // Older sets have no topics yet: let Claude sort them (a few seconds), or split them into parts.
    function prepareTopics() {
      const s = ctx.settings();
      const fallback = () => { abort = null; fallbackTopics(c); ctx.save(c); start(); };
      if (!API.hasKey(s.apiKey) || !(c.cards || []).length) return fallback();
      root.innerHTML = `<div class="rm-prep"><span class="spinner"></span><h2>Building your roadmap</h2>
        <p class="hint">Claude is sorting this set into topics, so the roadmap can track how well you know each one.</p>
        <button class="btn ghost" id="rm-skip">Skip and split it into parts</button></div>`;
      abort = new AbortController();
      const signal = abort.signal;
      root.querySelector('#rm-skip').onclick = () => { abort.abort(); fallback(); };
      API.topics({ creation: c, apiKey: s.apiKey, model: s.model, signal })
        .then(r => { if (disposed || signal.aborted) return; abort = null; fromGroups(c, r.topics); ctx.save(c); start(); })
        .catch(e => { if (disposed || signal.aborted) return; ctx.toast('Could not sort into topics: ' + (e.message || e), 5000); fallback(); });
    }

    // Too many cards to study: Claude picks the most important ones (a few seconds).
    function prepareCap() {
      const s = ctx.settings(), n = activeCards(c).length;
      const finish = () => { if (disposed) return; abort = null; ctx.save(c); start(); };
      if (!API.hasKey(s.apiKey)) { capCards(c, null).then(finish); return; }
      root.innerHTML = `<div class="rm-prep"><span class="spinner"></span><h2>Picking the key cards</h2>
        <p class="hint">This set has ${n} flash cards, too many to study well. Claude is picking the ${CARD_CAP} most important ones for your roadmap.</p>
        <button class="btn ghost" id="rm-skip">Skip and pick them without Claude</button></div>`;
      abort = new AbortController();
      const signal = abort.signal;
      root.querySelector('#rm-skip').onclick = () => { abort.abort(); abort = null; capCards(c, null).then(finish); };
      capCards(c, s, signal).then(() => { if (!signal.aborted) finish(); });
    }

    // ----- the map -----
    function overview() {
      const rm = state(c), before = rm.steps.length, now = current(c);
      if (rm.steps.length !== before) ctx.save(c);
      if (now === null && !rm.completedAt) completeReward();
      const ids = allIds(c), sum = summary(c);
      const steps = rm.steps;
      const node = (s, i) => {
        const tx = textFor(s), isNow = s === now, num = i + 1;
        const topicsLine = s.topics && s.topics.length ? `<p class="rm-topics-line">${namesHTML(c, s.topics)}</p>` : '';
        const cls = `rm-node ${s.state} ${isNow ? 'now' : ''} ${s.final ? 'final' : ''} ${s.id === freshStep ? 'fresh' : ''}`;
        if (isNow) {
          const n = s.kind === 'study' ? activeCards(c).length : s.kind === 'review' ? stepTopics(c, s).length : quizItemsCount(s);
          const desc = s.final ? (s.retake ? 'A fresh mixed quiz on every topic, to make sure it has stuck. Score at least 95% overall, with at least 2/3 of each topic right, to stay Mastered.'
              : 'Every topic is mastered. One last mixed quiz on all of them: score at least 95% overall, with at least 2/3 of each topic right, to master this set.')
            : s.kind === 'study' ? `Go through all ${n} flash cards. Cards you mark "Again" come back until you know them.`
            : s.kind === 'review' && s.polish ? 'Every topic is at 80% or more. Get every question right in one quiz to unlock the final check. First, a short lesson on what you missed, then the cards.'
            : s.kind === 'review' ? 'A short lesson on what you got wrong, then the flash cards for these topics.'
            : s.polish ? 'New questions on what you just reviewed. Get every question right to unlock the final check.'
            : s.topics && s.topics.length ? 'New questions on the topics you just reviewed. Get 80% of a topic right to master it.'
            : s.recheck ? 'A fresh mixed quiz. Any topic that slips goes back on your roadmap.'
            : s.diagnostic ? `About ${n} questions on every topic, before any studying. Topics you already know are skipped, so you only study what you're missing.`
            : `About ${n} questions across every topic. Your answers show which topics need more work.`;
          return `<li class="${cls}" id="rm-now"><span class="rm-dot">${I(tx.icon)}</span>
            <div class="rm-card"><span class="rm-kicker">Step ${num}</span><h3>${tx.title}</h3>${topicsLine}<p class="hint">${desc}</p>
              <div class="row">${s.final ? `<a class="btn primary shine" href="#roadmap/${c.id}/${s.id}">${I('shield')} Start the check</a>`
                : `<a class="btn primary go" href="#roadmap/${c.id}/${s.id}">${I(s.kind === 'quiz' ? 'quiz' : 'play')} ${s.kind === 'quiz' ? 'Start quiz' : 'Start'}</a>`}
              ${s.kind === 'study' ? `<button class="btn ghost" id="rm-skip-study">Skip to the quiz</button>` : ''}
              ${s.diagnostic && !steps.some(x => x.state !== 'todo') ? `<button class="btn ghost" id="rm-study-first">Study everything first</button>` : ''}</div></div></li>`;
        }
        const res = s.state === 'skipped' ? '<span class="rm-res">Skipped</span>'
          : s.kind === 'quiz' && s.result ? `<span class="rm-res">${s.result.score}/${s.result.total} · ${s.result.pct}%</span>${s.final ? (s.result.passed ? `<span class="pill gold">Passed</span>` : `<span class="pill">Not yet</span>`) : ''}`
          : s.kind === 'study' && s.result ? `<span class="rm-res">${s.result.cards} cards</span>` : '';
        const reread = s.kind === 'review' && s.lesson && s.lesson.lessons && s.lesson.lessons.length ? `<a class="rm-link" href="#roadmap/${c.id}/${s.id}">Read again</a>` : '';
        return `<li class="${cls}${s.final && s.result && s.result.passed ? ' passed' : ''}"><span class="rm-dot">${s.state === 'done' ? I('check') : I(tx.icon)}</span>
          <div class="rm-body"><span class="rm-kicker">Step ${num}</span><b>${tx.title}</b>${topicsLine}<div class="rm-meta">${res}${reread}</div></div></li>`;
      };
      // What comes after the current step, drawn faintly so the path visibly continues.
      const ahead = now && !now.final ? (now.kind === 'quiz'
          ? `<li class="rm-node ahead"><span class="rm-dot">${I('target')}</span><div class="rm-body"><b>Then</b><p class="hint">${now.diagnostic ? 'A short lesson and the flash cards for each topic you get less than 80% on. Topics you already know are skipped.' : sum.allMastered ? 'If you miss anything, a short review and a quiz on it. Get every question right to unlock the final check.' : 'A review of any topic you get less than 80% on, and a quiz on it.'}</p></div></li>`
          : `<li class="rm-node ahead"><span class="rm-dot">${I('quiz')}</span><div class="rm-body"><b>Then</b><p class="hint">${now.topics && now.topics.length ? 'A quiz on these topics.' : 'A quiz on everything.'}</p></div></li>`)
        : '';
      const goal = `<li class="rm-node goal ${now === null ? 'reached' : ''}"><span class="rm-dot">${I('trophy')}</span><div class="rm-body">
        ${now === null ? `<span class="mastered-seal shine">${I('trophy')} Mastered</span>
          <p class="hint">You passed the final check on every topic. Come back now and then to make sure it has stuck.</p>
          <div class="row"><button class="btn secondary" id="rm-recheck">${I('shield')} Take the check again</button></div>`
        : `<b>${now.final ? 'Pass the check to master this set' : 'Master every topic'}</b>`}</div></li>`;

      root.innerHTML = `<div class="rm">
        <div class="rm-head">
          <h2>Your roadmap</h2>
          <p class="rm-count"><b>${sum.mastered} of ${sum.total} topics mastered</b>${sum.complete ? ` <span class="pill gold">${I('trophy')} Set mastered</span>` : sum.status === 'check' ? ` <span class="pill accent">Final check next</span>` : ''}</p>
          <div class="rm-meter" role="img" aria-label="${sum.mastered} of ${sum.total} topics mastered">${ids.map(id => `<i class="${topicLevel(c, id)}"></i>`).join('')}</div>
        </div>
        <div class="rm-cols">
          <ol class="rm-path">${steps.map(node).join('')}${ahead}${goal}</ol>
          <aside class="rm-side">
            <h3 class="section-label">Topics</h3>
            <ul class="rm-topic-list">${ids.map(id => {
              const lv = topicLevel(c, id), p = lastPct(c, id);
              return `<li class="${lv}"><div class="rm-topic-top">${nameHTML(topicById(c, id))}${lv === 'mastered' ? I('award', 'gold') : ''}</div>
                <div class="rm-bar"><i style="width:${p ?? 0}%"></i></div>
                <small>${levelText[lv]}</small>${p == null || lv === 'mastered' && state(c).topics[id].untestable ? '' : `<small class="rm-pct">${p}%</small>`}</li>`;
            }).join('')}</ul>
            <p class="hint rm-rule">A topic is mastered when you get at least 80% of its questions right in one quiz.</p>
            <p class="hint rm-rule">The final check unlocks once every topic is mastered and you get every question right in one quiz.</p>
            ${capHTML()}
            ${droppedHTML()}
            <button class="btn ghost small" id="rm-reset">${I('repeat')} Start the roadmap over</button>
          </aside>
        </div>
      </div>`;
      freshStep = null;
      const skip = root.querySelector('#rm-skip-study');
      if (skip) skip.onclick = () => { now.state = 'skipped'; now.doneAt = Date.now(); current(c); ctx.save(c); overview(); };
      // New to the material? Swap the diagnostic for the old start: every flash card, then a quiz on everything.
      const first = root.querySelector('#rm-study-first');
      if (first) first.onclick = () => { Object.assign(now, { kind: 'study', chosen: true }); delete now.diagnostic; freshStep = now.id; ctx.save(c); overview(); };
      const re = root.querySelector('#rm-recheck');
      if (re) re.onclick = () => { const rm2 = state(c); const s = { id: nextId(rm2), kind: 'quiz', topics: [], final: true, retake: true, state: 'todo', createdAt: Date.now() }; rm2.steps.push(s); ctx.save(c); location.hash = `#roadmap/${c.id}/${s.id}`; };
      root.querySelector('#rm-reset').onclick = async () => {
        if (!(await ctx.confirm('Start the roadmap over?', 'Your steps and topic scores for this set are cleared. Your cards, questions and XP stay.', 'Start over'))) return;
        c.roadmap = null; c.roadmapResetAt = Date.now(); ctx.save(c); draw();
      };
      wireDropped();
      const nowEl = root.querySelector('#rm-now, .rm-node.goal.reached');
      if (nowEl && steps.length > 3) requestAnimationFrame(() => { const r = nowEl.getBoundingClientRect(); if (r.bottom > innerHeight) nowEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
      // Prepare the lesson for an upcoming review in the background.
      if (now && now.kind === 'review') startLesson(c, now, ctx);
    }
    // The card cap: which cards this roadmap studies, and a switch to study all of them (or go back to the key ones).
    function capHTML() {
      const cap = c.cardCap;
      if (!cap) return '';
      const left = (c.cards || []).filter(k => k && k.capped).length;
      if (!left) return '';
      const all = left + (c.cards || []).filter(k => k && !k.capped && !k.excluded).length;
      return cap.off
        ? `<div class="rm-cap"><p class="hint">${I('cards')} <span>You're studying all ${all} flash cards.</span></p>
            <button class="btn ghost small" data-cap="on">Only study the key cards</button></div>`
        : `<div class="rm-cap"><p class="hint">${I('cards')} <span>This set is big, so you're studying its ${all - left} key cards. The other ${left} are left out of your studying and quizzes.</span></p>
            <button class="btn ghost small" data-cap="off">Study all ${all} cards</button></div>`;
    }
    // The items marked Not needed, in a fold under the topics, each with a way back.
    function droppedHTML() {
      const list = dropped(c);
      if (!list.length) return '';
      return `<details class="rm-dropped"${list.length && !allIds(c).length ? ' open' : ''}><summary>${I('eyeOff')} <span>Not needed (${list.length})</span></summary>
        <p class="hint">Left out of your studying, quizzes and the final check.</p>
        <ul>${list.map(d => `<li><span class="rm-dropped-text" data-no-i18n>${esc(d.text)}</span><button class="btn ghost small" data-restore="${d.kind}:${d.i}">Restore</button></li>`).join('')}</ul>
        ${list.length > 1 ? `<button class="btn ghost small" data-restore="all">Restore all</button>` : ''}</details>`;
    }
    function wireDropped() {
      root.querySelectorAll('[data-cap]').forEach(b => b.onclick = () => {
        setCapOff(c, b.dataset.cap === 'off');
        ctx.save(c);
        if (b.dataset.cap === 'on') linkDropped(c, ctx);
        draw();
      });
      root.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => {
        const v = b.dataset.restore;
        if (v === 'all') KINDS.forEach(k => (c[k] || []).forEach(it => { if (it && !it.capped) delete it.excluded; }));
        else { const [k, i] = v.split(':'); const it = (c[k] || [])[+i]; if (it) delete it.excluded; }
        ctx.save(c);
        const open = !!root.querySelector('.rm-dropped[open]');
        draw();
        const d = root.querySelector('.rm-dropped'); if (d && open) d.open = true;
      });
    }
    // Every card and question in the set is marked Not needed: nothing to study until some come back.
    function emptyView() {
      root.innerHTML = `<div class="rm"><div class="rm-head"><h2>Your roadmap</h2></div>
        <div class="rm-empty"><p><b>Everything in this set is marked Not needed.</b></p>
        <p class="hint">Bring back the cards and questions you want to study, and your roadmap picks up where it left off.</p>
        ${droppedHTML()}</div></div>`;
      wireDropped();
    }
    function quizItemsCount(s) { const ids = stepTopics(c, s); return ids.length * perTopic(s, ids.length); }

    function completeReward() {
      const rm = state(c);
      rm.completedAt = Date.now();
      ctx.done({ type: 'mastery', topics: 0, complete: true });
    }

    // ----- study: every flash card -----
    function studyView(step) {
      const top = `<div class="rm-steptop"><span>${I('book')} Study the whole set</span><button class="btn ghost small" data-skip>Skip to the quiz</button></div>`;
      root.onclick = e => { if (e.target.closest('[data-skip]')) { root.onclick = null; step.state = 'skipped'; step.doneAt = Date.now(); const next = current(c); ctx.save(c); location.hash = `#roadmap/${c.id}/${next.id}`; } };
      Games.flashDeck(root, activeCards(c), {
        top, drop,
        onFinish: r => { root.onclick = null; finishStudy(step, r, 'Study step done'); },
      });
    }
    function finishStudy(step, r, title) {
      step.state = 'done'; step.doneAt = Date.now(); step.result = { cards: r.cards, repeats: r.repeats };
      const next = current(c);
      ctx.save(c);
      teachCheck(c, ctx); // a lesson just read can teach some questions: check before the quiz opens
      ctx.done({ type: 'flash', cards: r.cards, repeats: r.repeats });
      endScreen(root, {
        title, icon: 'award', stats: [['cards', r.cards], ['repeats', r.repeats]],
        extra: next ? `<p class="rm-next"><span>Next:</span> <b>${textFor(next).title}</b></p>` : '',
        actions: next ? `<a class="btn primary go" href="#roadmap/${c.id}/${next.id}">${I('quiz')} Start the quiz</a><a class="btn ghost" href="#roadmap/${c.id}">See your roadmap</a>`
          : `<a class="btn primary go" href="#roadmap/${c.id}">See your roadmap</a>`,
      });
    }

    // ----- review: lesson on weak topics, then their flash cards -----
    function reviewView(step, rereading) {
      const key = jobKey(c, step), s = ctx.settings();
      if (!rereading) startLesson(c, step, ctx);
      const waiting = !step.lesson && jobs.has(key);
      const err = jobErrors.get(key);
      const lessons = step.lesson ? step.lesson.lessons : [];
      const ids = stepTopics(c, step);
      const cards = activeCards(c).filter(k => ids.includes(k.topic));
      const section = id => {
        const t = topicById(c, id), l = lessons.find(x => x.topic === id), p = lastPct(c, id);
        const gone = droppedTexts(c), missed = (step.missed || []).filter(m => m.topic === id && !gone.has(m.q));
        return `<section class="rm-lesson">
          <div class="rm-lesson-head"><h3>${nameHTML(t)}</h3>${p != null ? `<small>Last quiz: ${p}%</small>` : ''}</div>
          ${l ? `<div class="rm-lesson-text" data-no-i18n>${l.paragraphs.map(x => `<p>${esc(x)}</p>`).join('')}</div>
            ${l.keyPoints.length ? `<h4>Key points</h4><ul class="rm-points" data-no-i18n>${l.keyPoints.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
            ${l.tip ? `<p class="rm-tip"><b>Memory tip</b> <span data-no-i18n>${esc(l.tip)}</span></p>` : ''}` : ''}
          ${missed.length ? `<h4>What you missed</h4><div class="rm-missed">${missed.map(m => `<div class="review-item"><p>${esc(m.q)}</p><div>${m.yours ? `<span class="pill bad">You: ${esc(m.yours)}</span> ` : ''}<span class="pill good">Answer: ${esc(m.answer)}</span></div>${m.explanation ? `<small>${esc(m.explanation)}</small>` : ''}</div>`).join('')}</div>` : ''}
        </section>`;
      };
      const status = waiting ? `<div class="rm-wait"><span class="spinner"></span><div><b>Claude is writing a short lesson on these topics</b><small>It also writes new questions for your next quiz. This takes about half a minute.</small></div></div>`
        : !step.lesson && !API.hasKey(s.apiKey) ? `<div class="banner">${I('key')}<div><p>Without a Claude API key there is no lesson or new questions for this step. Go over what you missed and the cards instead.</p><a href="#settings">Add a key in Settings</a></div></div>`
        : !step.lesson && err ? `<div class="error"><div>The lesson could not be written: ${esc(err)} <button class="btn ghost small" id="rm-retry">${I('repeat')} Try again</button></div></div>` : '';
      root.innerHTML = `<div class="rm-review">
        <div class="rm-steptop"><span>${I('target')} ${rereading ? 'Review' : 'Review your weakest topics'}</span></div>
        <p class="rm-topics-line big">${namesHTML(c, ids)}</p>
        ${status}
        ${ids.map(section).join('')}
        <div class="row">${rereading ? `<a class="btn primary go" href="#roadmap/${c.id}">${I('arrowLeft')} Back to your roadmap</a>`
          : `<button class="btn primary go big" id="rm-cards">${I('cards')} Practice these cards (${cards.length})</button>`}</div>
      </div>`;
      const retry = root.querySelector('#rm-retry'); if (retry) retry.onclick = () => { startLesson(c, step, ctx); reviewView(step, rereading); };
      if (waiting) onJob = () => { if (!disposed) reviewView(step, rereading); };
      const go = root.querySelector('#rm-cards');
      if (go) go.onclick = () => {
        onJob = null; window.scrollTo(0, 0);
        if (!cards.length) return finishStudy(step, { cards: 0, repeats: 0 }, 'Review done');
        Games.flashDeck(root, cards, {
          top: `<div class="rm-steptop"><span>${I('cards')} Cards for these topics</span></div>`, drop,
          onFinish: r => finishStudy(step, r, 'Review done'),
        });
      };
    }

    // ----- quiz -----
    function quizView(step) {
      linkDropped(c, ctx); // anything newly dropped since the roadmap opened
      teachCheck(c, ctx); // and only what the student was taught, with any lesson just read
      if (audits.has(c.id) || linking.has(c.id) || teaching.has(c.id)) {
        root.innerHTML = `<div class="rm-prep"><span class="spinner"></span><h2>Double-checking the questions</h2>
          <p class="hint">Claude is making sure every question agrees with your notes and only asks about what you studied.</p></div>`;
        onJob = () => { if (!disposed) { onJob = null; quizView(step); } };
        return;
      }
      const items = quizItems(c, step);
      if (!items.length) { recordQuiz(c, step, { score: 0, total: 0, pct: 0, answers: [] }); current(c); ctx.save(c); return overview(); }
      const tx = textFor(step);
      Games.quizRun(root, items, {
        top: `<div class="rm-steptop"><span>${I('quiz')} ${tx.title}</span></div>`,
        judge: judgeFor(c, ctx),
        idk: !!step.diagnostic, // nothing studied yet: "I don't know" on every question, so a guess can't skip a topic
        onFinish: res => quizDone(step, res),
      });
    }
    // A finished quiz's topics, as on the side list: a bar, how many were right, and where each topic stands now.
    function topicRows(by, newly) {
      return Object.keys(by).sort((a, b) => allIds(c).indexOf(a) - allIds(c).indexOf(b)).map(id => {
        const b = by[id], p = pct(b.correct, b.total), m = !!(state(c).topics[id] || {}).mastered;
        return `<li class="${m ? 'mastered' : p >= 50 ? 'close' : 'weak'}"><div class="rm-topic-top">${nameHTML(topicById(c, id))}${m ? I('award', 'gold') : ''}</div>
          <div class="rm-bar"><i style="width:${p}%"></i></div><small>${b.correct}/${b.total} right</small><small class="rm-pct">${m ? (newly.includes(id) ? 'Mastered!' : 'Mastered') : 'Needs review'}</small></li>`;
      }).join('');
    }
    // After the diagnostic: how many topics it showed the student already knows (and so skips).
    function diagnosticLine(checkNext) {
      const sum = summary(c);
      return `<p class="rm-diag">${sum.mastered === sum.total ? (checkNext ? 'You already know every topic. Nothing to study: the final check is next.'
          : 'Every topic is already at 80% or more. A quick review of what you missed, then the final check.')
        : sum.mastered ? `You already know ${sum.mastered} of ${sum.total} topics, so those are skipped. Your roadmap covers only the rest.`
        : 'No topic is at 80% yet, so your roadmap covers all of them, weakest first.'}</p>`;
    }
    function mapLinkHTML() { return `<a class="btn ghost" href="#roadmap/${c.id}">See your roadmap</a>`; } // a function: render() returns before consts down here are set

    function quizDone(step, res) {
      // Every question was marked Not needed along the way: nothing was tested, so the step stays to do.
      if (!res.total) return location.replace(`#roadmap/${c.id}`);
      if (step.final) return checkDone(step, res);
      const newly = recordQuiz(c, step, res);
      const next = current(c);
      ctx.save(c);
      ctx.done({ type: 'quiz', score: res.score, total: res.total, pct: res.pct });
      if (newly.length) ctx.done({ type: 'mastery', topics: newly.length });
      if (next && next.kind === 'review') startLesson(c, next, ctx); // have the lesson ready by the time they open it
      const complete = next === null, checkNext = !!(next && next.final);
      if (complete && !state(c).completedAt) completeReward();
      const p = res.pct;
      endScreen(root, {
        title: complete || checkNext ? 'Every topic mastered' : step.diagnostic ? 'Diagnostic done' : p >= 90 ? 'Outstanding' : p >= 70 ? 'Nice work' : 'Keep going',
        icon: complete || checkNext ? 'trophy' : p >= 70 ? 'award' : 'target',
        stats: [['score', `${res.score}/${res.total}`], ['percent', p + '%'], ['topics mastered', `${summary(c).mastered}/${summary(c).total}`]],
        extra: `<div class="rm-result">${step.diagnostic ? diagnosticLine(checkNext) : ''}<h3 class="section-label">By topic</h3><ul class="rm-topic-list">${topicRows(step.result.byTopic, newly)}</ul>
          ${checkNext ? `<p class="rm-next"><span>Next:</span> <b>Final check</b></p><p class="hint">One last mixed quiz on every topic. Pass it to master this set.</p>`
          : next ? `<p class="rm-next"><span>Next:</span> <b>${textFor(next).title}</b></p><p class="rm-topics-line">${namesHTML(c, next.topics)}</p>${next.polish ? '<p class="hint">Get every question right in one quiz to unlock the final check.</p>' : ''}` : ''}</div>`,
        actions: checkNext ? `<a class="btn primary shine" href="#roadmap/${c.id}/${next.id}">${I('shield')} Take the final check</a>${mapLinkHTML()}`
          : next ? `<a class="btn primary go" href="#roadmap/${c.id}/${next.id}">${I('target')} Start the review</a>${mapLinkHTML()}`
          : `<a class="btn primary go" href="#roadmap/${c.id}">${I('trophy')} See your roadmap</a>`,
        after: Games.missedHTML(res.answers),
      });
    }

    // The final check: pass and the set is Mastered (gold); fail and the shaky topics go back on the roadmap.
    function checkDone(step, res) {
      const newly = recordQuiz(c, step, res), passed = !!step.result.passed;
      const next = current(c);
      ctx.save(c);
      ctx.done({ type: 'quiz', score: res.score, total: res.total, pct: res.pct });
      if (newly.length) ctx.done({ type: 'mastery', topics: newly.length });
      if (next && next.kind === 'review') startLesson(c, next, ctx);
      if (passed && !state(c).completedAt) completeReward();
      const rows = `<h3 class="section-label">By topic</h3><ul class="rm-topic-list">${topicRows(step.result.byTopic, newly)}</ul>`;
      const stats = [['score', `${res.score}/${res.total}`], ['percent', res.pct + '%'], ['topics mastered', `${summary(c).mastered}/${summary(c).total}`]];
      if (passed) {
        endScreen(root, {
          title: 'Set mastered', icon: 'trophy', stats,
          extra: `<div class="rm-check-pass"><span class="mastered-seal big shine">${I('trophy')} Mastered</span>
            <p class="hint">You passed the final check. Every topic in this set is mastered.</p>
            <p class="rm-nm-unlocked">${I('swords')} Notemon battles are unlocked for this set.</p></div><div class="rm-result">${rows}</div>`,
          actions: `<a class="btn battle" href="#notemon/${c.id}">${I('swords')} Notemon battle</a><a class="btn primary go" href="#roadmap/${c.id}">${I('route')} See your roadmap</a><a class="btn ghost" href="#creations">Back to creations</a>`,
          after: Games.missedHTML(res.answers),
        });
        const end = root.querySelector('.end'); if (end) end.classList.add('end-mastered');
        return;
      }
      endScreen(root, {
        title: 'Not quite yet', icon: 'target', stats,
        extra: `<div class="rm-result"><p class="rm-check-rule">To pass, you need at least 95% overall and at least 2/3 of each topic right. What you missed goes back on your roadmap for a short review, then the final check comes back.</p>
          ${rows}${next ? `<p class="rm-next"><span>Next:</span> <b>${textFor(next).title}</b></p><p class="rm-topics-line">${namesHTML(c, next.topics)}</p>` : ''}</div>`,
        actions: next ? `<a class="btn primary go" href="#roadmap/${c.id}/${next.id}">${I('target')} Start the review</a>${mapLinkHTML()}` : `<a class="btn primary go" href="#roadmap/${c.id}">See your roadmap</a>`,
        after: Games.missedHTML(res.answers),
      });
    }
  }

  return { AUDIT_V, CARD_CAP, capCards, setCapOff, fallbackKeep, audit, render, summary, hasTopics, setTopics, fromNames, fallbackTopics, weakTopics, quizItems, recordQuiz, current, linkQuestions, linkCandidates, teachCandidates, applyTaught, teachCheck, _state: state };
})();
