// Shared study pieces: the flash card deck and the quiz runner that the Roadmap (js/roadmap.js) is built from,
// plus question helpers used by Notemon (js/notemon.js). Game modes are functions (root, creation, ctx) that
// render into `root` and return a cleanup function; ctx = { done(result), player(), restart() }.
const Games = (() => {
  const I = Icons.icon;
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

  // "Not needed": the student can drop a card or question from their studying. It is saved on the item itself
  // (excluded: true). A dropped card also drops the quiz and written questions made from it. Every item built
  // here keeps `src`, the card or question it came from, so the study pieces know what to mark.
  // A question that nothing the student studies teaches (`untaught`, set by js/roadmap.js teachCheck) is left out too.
  const active = it => it && !it.excluded && !it.untaught;

  // Claude also writes its own quiz and written questions, and many of them test the same fact as a card
  // ("Where did the term 'propaganda' originate?" beside the card on it). Those go when the card goes, and come
  // back when it is restored: nothing is saved on them, they are worked out from the cards each time.
  // Newer sets say which card a question tests (`card` = that card's front). For older sets, and as a backup,
  // a question counts as the card's when its answer matches the card's answer (or front) and its wording shares
  // a word with the rest of the card.
  const STOP = new Set(('the and for are but not you all any can had her was one our out has him his how its may new now old see two way who '
    + 'did does what when where which why with from that this there their they them then than into onto over under about after before '
    + 'between during each other some such only also more most very just been being have were will would could should these those '
    + 'term word called name named known mean means meaning define definition example true false following').split(' '));
  const toks = s => new Set(norm(s).split(' ').filter(w => w && (/\d/.test(w) || (w.length >= 3 && !STOP.has(w)))).map(w => w.slice(0, 6)));
  const overlap = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
  function sameFact(q, k, common = new Set()) {
    const answers = q.choices ? [q.choices[q.answer] ?? ''] : [q.answer, ...(q.accepted || [])];
    return answers.some(ans => sameAnswer(q, ans, k)) || sameSubject(q, k, common);
  }
  // A question built out of the card's own words is about the same fact even when it asks for a different
  // answer ("The Sacred Congregation for Propagating the Faith spread the beliefs of which church?" beside the
  // card whose answer is that congregation): at least 3 words shared with the card's answer, half of the shorter one. Words found on
  // many of the set's cards (the set's subject, like "propaganda" in a set about propaganda) don't count.
  function sameSubject(q, k, common) {
    const Q = new Set([...toks(q.question)].filter(w => !common.has(w)));
    // Only the card's answer side: sharing the front's words means the same subject, not the same fact.
    const S = new Set([...toks(k.back)].filter(w => !common.has(w)));
    const n = overlap(Q, S);
    return n >= 3 && n / Math.min(Q.size, S.size) >= 0.5;
  }
  function sameAnswer(q, ans, k) {
    const A = toks(ans), Q = toks(q.question);
    // The answer is this side of the card, and the question shares a word (not one of the answer's) with the other side.
    const matches = (side, other) => {
      // Same answer: the same text, or most of the shorter one's words (at least 2, so one word that happens
      // to appear in a long definition is not enough; a one-word answer must match a short side).
      const S = toks(side), n = overlap(A, S), min = Math.min(A.size, S.size);
      const same = (norm(ans) && norm(ans) === norm(side))
        || (min >= 2 && n >= 2 && n / min >= 0.6) || (A.size === 1 && n === 1 && S.size <= 2);
      if (!same) return false;
      const O = toks(other);
      for (const w of Q) if (O.has(w) && !A.has(w)) return true;
      return false;
    };
    return matches(k.back, k.front) || matches(k.front, k.back);
  }
  // The quiz and written questions that a card marked Not needed takes with it.
  function hiddenBy(c) {
    const out = new Set();
    const gone = (c.cards || []).filter(k => k && k.excluded && k.front);
    if (!gone.length) return out;
    const goneFronts = new Set(gone.map(k => norm(k.front)));
    // A question that names a card still being studied tests that card's fact: word matching can't take it away.
    const liveFronts = new Set((c.cards || []).filter(k => active(k) && k.front).map(k => norm(k.front)));
    // Words on more than a quarter of the cards are the set's subject, not one card's fact.
    const cards = (c.cards || []).filter(k => k && k.front), df = new Map();
    for (const k of cards) for (const w of new Set([...toks(k.front), ...toks(k.back)])) df.set(w, (df.get(w) || 0) + 1);
    const common = new Set(cards.length >= 8 ? [...df].filter(([, n]) => n > cards.length / 4).map(([w]) => w) : []);
    for (const q of [...(c.questions || []), ...(c.written || [])]) {
      if (!q || q.excluded || !q.question) continue;
      if (q.card && goneFronts.has(norm(q.card))) { out.add(q); continue; }
      if (q.card && liveFronts.has(norm(q.card))) continue;
      if (gone.some(k => sameFact(q, k, common))) out.add(q);
    }
    return out;
  }
  // Is this card or question still part of the set's studying?
  function liveIn(c) { const hidden = hiddenBy(c); return it => active(it) && !hidden.has(it); }

  // Build a pool of multiple-choice questions from Claude's questions + the flash cards. `all` keeps the items
  // marked Not needed (Notemon uses it so a battle never runs out of questions).
  function buildMC(c, { all = false } = {}) {
    const live = liveIn(c), use = it => all || live(it);
    const fromQ = (c.questions || [])
      .filter(q => use(q) && Array.isArray(q.choices) && q.choices.length >= 2 && q.answer >= 0 && q.answer < q.choices.length)
      .map(q => ({ q: q.question, choices: q.choices, answer: q.answer, explanation: q.explanation || '', topic: q.topic, src: q }));
    // Every card's answer can still be a wrong choice, even a card marked Not needed.
    const fromCards = (c.cards || []).filter(use).map(k => {
      const distractors = pickDistractors(k, c.cards || []);
      if (distractors.length < 2) return null;
      const choices = shuffle([k.back, ...distractors]);
      return { q: k.front, choices, answer: choices.indexOf(k.back), explanation: '', topic: k.topic, fromCard: true, src: k };
    }).filter(Boolean);
    return shuffle([...fromQ, ...fromCards]);
  }

  // Wrong choices for a question made from a flash card. Newer sets carry Claude's own plausible wrong answers
  // on each card (`wrong`), so those come first. The rest are other cards' answers, picked so they look like the
  // right one: same topic first, then the same kind of answer (numbers with numbers, "x = y" pairs with pairs,
  // lists with lists, similar length). A choice from another topic, or of an obviously different shape, gives
  // the answer away.
  function shapeOf(s) {
    const t = String(s ?? '').trim();
    return { len: t.length, words: t.split(/\s+/).length, digits: /\d/.test(t), pair: /=|:|→|->/.test(t),
      list: (t.match(/[;,/]/g) || []).length, paren: /\(/.test(t) };
  }
  function shapeGap(a, b) {
    return Math.abs(Math.log((a.len + 4) / (b.len + 4))) * 2
      + Math.abs(a.words - b.words) / Math.max(a.words, b.words)
      + (a.digits !== b.digits ? 1 : 0) + (a.pair !== b.pair ? 1.5 : 0)
      + Math.min(2, Math.abs(a.list - b.list)) * 0.5 + (a.paren !== b.paren ? 0.3 : 0);
  }
  function pickDistractors(card, cards, n = 3) {
    const right = norm(card.back), out = [], taken = new Set([right]);
    const add = x => { const t = String(x ?? '').trim(), k = norm(t); if (t && k && !taken.has(k)) { taken.add(k); out.push(t); } };
    (Array.isArray(card.wrong) ? card.wrong : []).slice(0, n).forEach(add);
    if (out.length >= n) return out;
    const shape = shapeOf(card.back);
    const pool = [];
    for (const k of cards) {
      if (k === card || !k.back) continue;
      const gap = (card.topic != null && k.topic === card.topic ? 0 : 5) + shapeGap(shape, shapeOf(k.back));
      pool.push([gap + Math.random() * 0.6, k.back]);
    }
    pool.sort((a, b) => a[0] - b[0]);
    for (const [, back] of pool) { if (out.length >= n) break; add(back); }
    return out;
  }

  function choicesHTML(item) {
    return `<div class="choices">${item.choices.map((ch, i) =>
      `<button class="choice" data-i="${i}"><span class="letter">${'ABCD'[i] || i + 1}</span><span>${esc(ch)}</span></button>`).join('')}</div>`;
  }
  // Wire choice buttons; resolves with {correct, picked}. Shows feedback.
  function askChoices(panel, item, idk = false) {
    return new Promise(resolve => {
      const btns = [...panel.querySelectorAll('.choice')];
      const skip = idk && panel.querySelector('#idk-mc');
      if (skip) skip.onclick = () => {
        btns.forEach(x => x.disabled = true); skip.parentElement.remove();
        btns[item.answer].classList.add('correct');
        resolve({ correct: false, picked: -1 });
      };
      btns.forEach(b => b.onclick = () => {
        const i = +b.dataset.i;
        btns.forEach(x => x.disabled = true);
        if (skip && skip.parentElement) skip.parentElement.remove();
        btns[item.answer].classList.add('correct');
        if (i !== item.answer) b.classList.add('wrong');
        resolve({ correct: i === item.answer, picked: i });
      });
    });
  }

  // ---------- short written answers ----------
  // Marking lives in js/marking.js (it runs in Node for the tests).
  const { norm, markWritten } = Marking;
  // Answers with symbols most keyboards lack (P → Q, x ≤ 5) get a row of symbol keys (js/symbols.js).
  function writtenHTML(item) {
    const keys = typeof Symbols !== 'undefined' && item ? Symbols.keysFor(item) : [];
    const pad = keys.length ? `<div class="symkeys" role="group" aria-label="Symbols">${keys.map(k => `<button type="button" class="symkey" data-sym="${esc(k)}" translate="no">${esc(k)}</button>`).join('')}</div>${keys.includes('→') ? '<p class="symhint">Tap a symbol to add it. Typing -> also makes →.</p>' : ''}` : '';
    return `<form class="written" autocomplete="off">
      <input class="input" id="typed" type="text" placeholder="Type your answer" aria-label="Your answer" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      ${pad}
      <div class="row"><button class="btn primary go" type="submit">${I('check')} Check</button><button class="btn ghost" type="button" id="idk">I don't know</button></div>
      <p class="checking" role="status" hidden><span class="spinner"></span> Checking your answer…</p>
    </form>`;
  }
  // Verdicts Claude already gave ("does this typed answer mean the same?"), so the same answer to the same
  // question is never asked about twice. Kept on this device, newest last, at most JUDGED_MAX.
  // The name carries the checker's version: when its rules change, old verdicts are dropped and asked again.
  const JUDGED = 'notely.judged.v3', JUDGED_MAX = 500;
  try { localStorage.removeItem('notely.judged'); } catch (e) { /* storage blocked */ }
  const judgedKey = (item, typed) => [item.q, item.answer, norm(typed)].join('\u241f');
  function judgedGet(k) { try { return (JSON.parse(localStorage.getItem(JUDGED)) || {})[k]; } catch (e) { return undefined; } }
  function judgedSet(k, v) {
    try {
      const all = JSON.parse(localStorage.getItem(JUDGED)) || {};
      delete all[k]; all[k] = v ? 1 : 0;
      const keys = Object.keys(all);
      for (const old of keys.slice(0, Math.max(0, keys.length - JUDGED_MAX))) delete all[old];
      localStorage.setItem(JUDGED, JSON.stringify(all));
    } catch (e) { /* storage full or blocked: just don't remember */ }
  }
  // Is it worth asking Claude? Only for a real attempt the local check turned down.
  // Numbers and symbols count too ("10%" has no letters but is a real answer).
  const judgeable = typed => /[\p{L}\p{N}]/u.test(typed) && typed.length <= 80;
  // Is one typed wording right? The local check first; when it says no and the caller gave a
  // `judge(item, typed)` (which asks Claude), Claude's verdict: does it mean the same thing? Any failure
  // (no key, offline, slow) keeps the local "no". Resolves with 'spelling' (local match), 'meaning' (Claude) or false.
  async function markOne(item, typed, judge, onChecking) {
    if (markWritten(typed, item)) return 'spelling';
    if (!judge || !judgeable(typed)) return false;
    const k = judgedKey(item, typed), known = judgedGet(k);
    if (known !== undefined) return known ? 'meaning' : false;
    onChecking && onChecking();
    try {
      const same = await judge(item, typed);
      if (typeof same !== 'boolean') return false;
      judgedSet(k, same);
      return same ? 'meaning' : false;
    } catch (e) { return false; }
  }
  // The whole answer (the rules for answers that offer alternatives are in Marking.markAnswer).
  const markAnswer = (item, typed, judge, onChecking) => Marking.markAnswer(item, typed, p => markOne(item, p, judge, onChecking));
  // Symbol keys insert at the caret without taking focus (so a phone keyboard stays up), and in a box
  // that has them, "->" and friends turn into their symbols as you type.
  function wireSymbols(form, input) {
    const pad = form.querySelector('.symkeys');
    if (!pad) return;
    pad.addEventListener('pointerdown', e => { if (e.target.closest('.symkey')) e.preventDefault(); });
    pad.addEventListener('click', e => {
      const key = e.target.closest('.symkey');
      if (!key || input.disabled) return;
      input.focus();
      const s = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? s;
      input.setRangeText(key.dataset.sym, s, end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.addEventListener('input', e => {
      if (e.isComposing) return;
      const { value, caret } = Symbols.typed(input.value, input.selectionStart ?? input.value.length);
      if (value !== input.value) { input.value = value; input.setSelectionRange(caret, caret); }
    });
  }
  // Wire the answer box; resolves with {correct, typed, byMeaning}.
  function askWritten(panel, item, judge) {
    return new Promise(resolve => {
      const form = panel.querySelector('.written'), input = form.querySelector('#typed');
      const finish = async typed => {
        form.querySelectorAll('input, button').forEach(x => x.disabled = true);
        form.querySelector('.row').hidden = true;
        form.querySelectorAll('.symkeys, .symhint').forEach(x => x.hidden = true);
        const checking = form.querySelector('.checking');
        const { correct, byMeaning } = typed ? await markAnswer(item, typed, judge, () => { checking.hidden = false; }) : { correct: false, byMeaning: false };
        checking.hidden = true;
        input.classList.add(correct ? 'correct' : 'wrong');
        resolve({ correct, typed, byMeaning });
      };
      form.onsubmit = e => { e.preventDefault(); if (!input.value.trim()) return input.focus(); finish(input.value.trim()); };
      form.querySelector('#idk').onclick = () => finish('');
      wireSymbols(form, input);
      setTimeout(() => input.focus(), 0);
    });
  }
  // Written questions: Claude's own first, then flash cards whose answer is short enough to type. Cards add
  // to Claude's questions (not only stand in for them in older sets), so every topic has some to ask.
  function buildWritten(c, want) {
    const live = liveIn(c);
    const authored = (c.written || []).filter(q => live(q) && q.question && q.answer)
      .map(q => ({ kind: 'written', q: q.question, answer: q.answer, accepted: q.accepted || [], explanation: q.explanation || '', topic: q.topic, src: q }));
    // Skip a card when Claude already asks for the same answer in the same topic.
    const taken = new Set(authored.map(i => (i.topic || '') + '|' + norm(i.answer)));
    const short = (c.cards || []).filter(k => live(k) && k.front && k.back && k.back.split(/\s+/).length <= 3 && k.back.length <= 30 && !/,|\band\b/.test(k.back)
        && !taken.has((k.topic || '') + '|' + norm(k.back)))
      .map(k => ({ kind: 'written', q: k.front, answer: k.back, accepted: [], explanation: '', topic: k.topic, fromCard: true, src: k }));
    // Every term in the set, so a near miss that is really another term ("meiosis" for "mitosis") is marked wrong.
    const others = [...(c.cards || []).flatMap(k => [k.back, ...(k.wrong || [])]),
      ...(c.written || []).flatMap(q => [q.answer, ...(q.accepted || [])]),
      ...(c.questions || []).flatMap(q => q.choices || [])].filter(x => typeof x === 'string' && x.length <= 60);
    return [...shuffle(authored), ...shuffle(short)].slice(0, want).map(i => ({ ...i, others }));
  }

  // ---------- Not needed ----------
  // The button, shown on a flash card when the caller passes `drop` = { remove(item), restore(item) }.
  const dropBtnHTML = () => `<button class="btn ghost small drop-btn" id="drop" type="button" title="Remove this from your quizzes and studying for this set">${I('eyeOff')} Not needed</button>`;
  // A note at the bottom of the screen with an Undo button, for a few seconds.
  let undoTimer = null;
  function undoToast(msg, onUndo) {
    let el = document.getElementById('undo-toast');
    if (!el) { el = document.createElement('div'); el.id = 'undo-toast'; el.className = 'toast undo-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = `<span>${esc(msg)}</span><button class="btn small" type="button">${I('repeat')} Undo</button>`;
    el.hidden = false;
    const hide = () => { clearTimeout(undoTimer); el.hidden = true; };
    el.querySelector('button').onclick = () => { hide(); onUndo(); };
    clearTimeout(undoTimer); undoTimer = setTimeout(hide, 6000);
  }
  const hideUndo = () => { const el = document.getElementById('undo-toast'); if (el) el.hidden = true; clearTimeout(undoTimer); };

  function endScreen(root, { title, icon, stats, again, extra = '', actions = '', after = '' }) {
    root.innerHTML = `<div class="end">
      <div class="end-ico">${I(icon)}</div>
      <h2>${esc(title)}</h2>
      <div class="stat-row">${stats.map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>
      ${extra}
      ${actions ? `<div class="row center">${actions}</div>` : `<div class="row center"><button class="btn primary" id="again">${I('repeat')} Play again</button><a class="btn ghost" href="#creations">Back to creations</a></div>`}
      ${after}
    </div>`;
    const a = root.querySelector('#again'); if (a && again) a.onclick = again;
  }

  // ---------------- Flash cards ----------------
  // Flip through `cards` ({front, back}); "Again" sends a card to the back of the pile. Calls onFinish
  // with { cards, repeats } once every card is marked "Got it". The roadmap uses it for its study steps.
  // With `drop` ({ remove(card), restore(card) }) each card gets a "Not needed" button that takes it out of
  // the deck (and, through `remove`, out of the set's future studying), with an Undo.
  // "Back" returns to the card before and takes back what was pressed on it (Again, Got it or Not needed),
  // so it can be marked again. It can go all the way back to the first card.
  function flashDeck(root, cards, { onFinish, top = '', drop = null } = {}) {
    let queue = shuffle(cards), total = queue.length, done = 0, again = 0, flipped = false, finished = false;
    const history = []; // { card, did: 'got' | 'again' | 'drop' }, newest last
    function render() {
      if (!queue.length) { finished = true; return onFinish && onFinish({ cards: total, repeats: again }); }
      const card = queue[0];
      root.innerHTML = `${top}
        <div class="game-top"><span>${done}/${total} learned</span><span>${again} repeat${again === 1 ? '' : 's'}</span></div>
        <div class="progress"><i style="width:${pct(done, total)}%"></i></div>
        <div class="row fc-nav"><button class="btn ghost small" id="fc-back" type="button" title="Go back to the card before"${history.length ? '' : ' disabled'}>${I('arrowLeft')} Back</button></div>
        <div class="flashcard ${flipped ? 'flipped' : ''}" id="fc" role="button" tabindex="0">
          <div class="fc-inner">
            <div class="fc-face fc-front"><small>PROMPT</small><p>${esc(card.front)}</p><em>tap to flip</em></div>
            <div class="fc-face fc-back"><small>ANSWER</small><p>${esc(card.back)}</p></div>
          </div>
        </div>
        <div class="row fc-actions"><button class="btn bad" id="again">${I('repeat')} Again</button>${drop ? dropBtnHTML() : ''}<button class="btn ok" id="got">${I('check')} Got it</button></div>`;
      const fc = root.querySelector('#fc');
      const flip = () => { flipped = !flipped; fc.classList.toggle('flipped', flipped); };
      fc.onclick = flip;
      fc.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } };
      root.querySelector('#again').onclick = () => { history.push({ card, did: 'again' }); queue.push(queue.shift()); again++; flipped = false; render(); };
      root.querySelector('#got').onclick = () => { history.push({ card, did: 'got' }); queue.shift(); done++; flipped = false; render(); };
      root.querySelector('#fc-back').onclick = back;
      const d = root.querySelector('#drop');
      if (d) d.onclick = () => {
        const entry = { card, did: 'drop' };
        history.push(entry);
        queue.shift(); total--; flipped = false;
        drop.remove(card);
        undoToast('Removed from your studying.', () => {
          drop.restore(card);
          const i = history.indexOf(entry); if (i >= 0) history.splice(i, 1);
          if (finished || !root.isConnected) return; // the deck is over: it is back for next time
          queue.unshift(card); total++; render();
        });
        render();
      };
    }
    // Undo the last press and show that card again, front up.
    function back() {
      const last = history.pop();
      if (!last) return;
      const { card, did } = last;
      if (did === 'got') done--;
      else if (did === 'again') { const i = queue.lastIndexOf(card); if (i >= 0) queue.splice(i, 1); again--; }
      else if (did === 'drop') { hideUndo(); drop.restore(card); total++; }
      queue.unshift(card); flipped = false; render();
    }
    render();
  }

  // Notemon (the battle game) lives in js/notemon.js and adds itself as Games.notemon.

  // ---------------- Quiz ----------------
  // Ask `items` in order: multiple choice ({q, choices, answer, explanation}) or written ({kind: 'written',
  // q, answer, accepted, explanation}). Items may carry a `topic`. Calls onFinish with
  // { score, total, pct, answers: [{ item, correct, picked?, typed? }] } (one entry per question, in order).
  // ("Not needed" is only offered on flash cards, not on quiz questions.)
  // `judge(item, typed)`, optional: asks Claude whether a typed answer the local check turned down means the
  // same thing (see markAnswer); resolves true or false.
  // idk: an "I don't know" button under multiple choice too (typed answers always have one), counted as a miss.
  function quizRun(root, items, { onFinish, top = '', judge = null, idk = false } = {}) {
    items = items.slice();
    let idx = 0, score = 0;
    const answers = [];
    function render() {
      const total = items.length;
      if (idx >= total) return onFinish && onFinish({ score, total, pct: pct(score, total), answers });
      const item = items[idx], isWritten = item.kind === 'written';
      root.innerHTML = `${top}
        <div class="game-top"><span>Question ${idx + 1}/${total}</span><span>${I('check')} ${score}</span></div>
        <div class="progress"><i style="width:${pct(idx, total)}%"></i></div>
        <div class="qpanel">${isWritten ? '<p class="qkind">Type the answer</p>' : ''}<p class="qtext">${esc(item.q)}</p>${isWritten && Marking.unitHint(item) ? `<p class="qunit">Answer in ${esc(Marking.unitHint(item))}</p>` : ''}${isWritten ? writtenHTML(item) : choicesHTML(item) + (idk ? `<div class="row"><button class="btn ghost" type="button" id="idk-mc">I don't know</button></div>` : '')}
          <div class="feedback" id="fb" hidden></div>
          <div class="row right"><button class="btn primary go" id="next" hidden>${idx + 1 === total ? 'See results' : 'Next'} ${I('arrowRight')}</button></div>
        </div>`;
      const panel = root.querySelector('.qpanel');
      const asked = isWritten ? askWritten(root, item, judge) : askChoices(root, item, idk);
      asked.then(({ correct, picked, typed, byMeaning }) => {
        if (!panel.isConnected) return; // left the quiz while Claude was checking
        const entry = isWritten ? { item, correct, typed } : { item, correct, picked };
        answers.push(entry);
        if (correct) score++;
        const fb = root.querySelector('#fb');
        const answerText = isWritten ? item.answer : item.choices[item.answer];
        fb.hidden = false;
        fb.className = 'feedback ' + (correct ? 'good' : 'bad');
        fb.innerHTML = (correct
          ? '<b>Correct.</b> ' + (byMeaning ? `Your answer means the same as <b class="ans">${esc(answerText)}</b>. `
            : isWritten && norm(typed) !== norm(item.answer) ? `The answer is <b class="ans">${esc(answerText)}</b>. ` : '')
          : (isWritten ? !typed : picked < 0) ? `The answer is <b class="ans">${esc(answerText)}</b>. ` // "I don't know": no "Not quite"
          : `<b>Not quite.</b> The answer is <b class="ans">${esc(answerText)}</b>. `) + esc(item.explanation || '');
        const n = root.querySelector('#next');
        n.hidden = false; n.focus();
        n.innerHTML = `${idx + 1 === items.length ? 'See results' : 'Next'} ${I('arrowRight')}`;
        n.onclick = () => { idx++; render(); };
      });
    }
    render();
  }

  // The "Review" list of missed questions shown after a quiz.
  function missedHTML(answers) {
    const missed = answers.filter(a => !a.correct);
    if (!missed.length) return '';
    const yours = m => m.item.kind === 'written' ? (m.typed ? `You: ${esc(m.typed)}` : 'No answer') : (m.picked >= 0 ? `You: ${esc(m.item.choices[m.picked])}` : 'No answer');
    const right = m => esc(m.item.kind === 'written' ? m.item.answer : m.item.choices[m.item.answer]);
    return `<div class="review"><h3>Review (${missed.length})</h3>${missed.map(m =>
      `<div class="review-item"><p>${esc(m.item.q)}</p><div><span class="pill bad">${yours(m)}</span> <span class="pill good">Answer: ${right(m)}</span></div>${m.item.explanation ? `<small>${esc(m.item.explanation)}</small>` : ''}</div>`).join('')}</div>`;
  }

  // Shared pieces for game modes kept in their own files (js/notemon.js).
  const _kit = { hideUndo, hiddenBy, liveIn, buildMC, pickDistractors, buildWritten, choicesHTML, askChoices, endScreen, shuffle, esc, wait, pct, norm, markWritten };
  return { flashDeck, quizRun, missedHTML, _kit };
})();
