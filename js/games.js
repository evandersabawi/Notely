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
  const active = it => it && !it.excluded;

  // Build a pool of multiple-choice questions from Claude's questions + the flash cards. `all` keeps the items
  // marked Not needed (Notemon uses it so a battle never runs out of questions).
  function buildMC(c, { all = false } = {}) {
    const use = it => all || active(it);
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
  function askChoices(panel, item) {
    return new Promise(resolve => {
      const btns = [...panel.querySelectorAll('.choice')];
      btns.forEach(b => b.onclick = () => {
        const i = +b.dataset.i;
        btns.forEach(x => x.disabled = true);
        btns[item.answer].classList.add('correct');
        if (i !== item.answer) b.classList.add('wrong');
        resolve({ correct: i === item.answer, picked: i });
      });
    });
  }

  // ---------- short written answers ----------
  // Lenient marking: ignores case, accents, punctuation, extra spaces and a leading "the/a/an", and
  // allows a small typo (more for longer answers). Numbers must match exactly.
  const ARTICLES = /^(the|a|an|el|la|los|las|le|les|l|der|die|das|il|lo|gli|o|os|as|un|une|una|uno|ein|eine)\s+/;
  function norm(s) {
    let t = String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    t = t.replace(ARTICLES, '');
    return t;
  }
  function editDistance(a, b) {
    if (a === b) return 0;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  // Variants of an answer worth accepting: the whole thing, the part before a bracket, and the part inside it
  // ("RuBP (ribulose bisphosphate)" accepts either), and each side of " / ".
  function variants(ans) {
    const out = [ans];
    const m = String(ans).match(/^(.*?)\s*\((.+)\)\s*$/);
    if (m) out.push(m[1], m[2]);
    if (/\s\/\s/.test(ans)) out.push(...ans.split(/\s\/\s/));
    return out;
  }
  function markWritten(typed, item) {
    const t = norm(typed);
    if (!t) return false;
    const digits = x => (x.match(/\d+/g) || []).join(' ');
    return [item.answer, ...(item.accepted || [])].flatMap(variants).map(norm).filter(Boolean).some(a => {
      if (a === t) return true;
      if (digits(a) !== digits(t)) return false;
      const len = [...a].length;
      const tol = len <= 4 ? 0 : len <= 12 ? 1 : 2;
      return editDistance([...a], [...t]) <= tol;
    });
  }
  function writtenHTML() {
    return `<form class="written" autocomplete="off">
      <input class="input" id="typed" type="text" placeholder="Type your answer" aria-label="Your answer" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      <div class="row"><button class="btn primary go" type="submit">${I('check')} Check</button><button class="btn ghost" type="button" id="idk">I don't know</button></div>
    </form>`;
  }
  // Wire the answer box; resolves with {correct, typed}.
  function askWritten(panel, item) {
    return new Promise(resolve => {
      const form = panel.querySelector('.written'), input = form.querySelector('#typed');
      const finish = typed => {
        form.querySelectorAll('input, button').forEach(x => x.disabled = true);
        form.querySelector('.row').hidden = true;
        const correct = markWritten(typed, item);
        input.classList.add(correct ? 'correct' : 'wrong');
        resolve({ correct, typed });
      };
      form.onsubmit = e => { e.preventDefault(); if (!input.value.trim()) return input.focus(); finish(input.value.trim()); };
      form.querySelector('#idk').onclick = () => finish('');
      setTimeout(() => input.focus(), 0);
    });
  }
  // Up to about a quarter of the quiz as written questions: Claude's own first, then flash cards whose
  // answer is short enough to type (older sets have no written questions).
  function buildWritten(c, want) {
    const authored = (c.written || []).filter(q => active(q) && q.question && q.answer)
      .map(q => ({ kind: 'written', q: q.question, answer: q.answer, accepted: q.accepted || [], explanation: q.explanation || '', topic: q.topic, src: q }));
    if (authored.length) return shuffle(authored).slice(0, want);
    const short = (c.cards || []).filter(k => active(k) && k.back.split(/\s+/).length <= 3 && k.back.length <= 30 && !/,|\band\b/.test(k.back))
      .map(k => ({ kind: 'written', q: k.front, answer: k.back, accepted: [], explanation: '', topic: k.topic, fromCard: true, src: k }));
    return shuffle(short).slice(0, want);
  }

  // ---------- Not needed ----------
  // The button, shown on a flash card or question when the caller passes `drop` = { remove(item), restore(item) }.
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
  function flashDeck(root, cards, { onFinish, top = '', drop = null } = {}) {
    let queue = shuffle(cards), total = queue.length, done = 0, again = 0, flipped = false, finished = false;
    function render() {
      if (!queue.length) { finished = true; return onFinish && onFinish({ cards: total, repeats: again }); }
      const card = queue[0];
      root.innerHTML = `${top}
        <div class="game-top"><span>${done}/${total} learned</span><span>${again} repeat${again === 1 ? '' : 's'}</span></div>
        <div class="progress"><i style="width:${pct(done, total)}%"></i></div>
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
      root.querySelector('#again').onclick = () => { queue.push(queue.shift()); again++; flipped = false; render(); };
      root.querySelector('#got').onclick = () => { queue.shift(); done++; flipped = false; render(); };
      const d = root.querySelector('#drop');
      if (d) d.onclick = () => {
        queue.shift(); total--; flipped = false;
        drop.remove(card);
        undoToast('Removed from your studying.', () => {
          drop.restore(card);
          if (finished || !root.isConnected) return; // the deck is over: it is back for next time
          queue.unshift(card); total++; render();
        });
        render();
      };
    }
    render();
  }

  // Notemon (the battle game) lives in js/notemon.js and adds itself as Games.notemon.

  // ---------------- Quiz ----------------
  // Ask `items` in order: multiple choice ({q, choices, answer, explanation}) or written ({kind: 'written',
  // q, answer, accepted, explanation}). Items may carry a `topic`. Calls onFinish with
  // { score, total, pct, answers: [{ item, correct, picked?, typed? }] } (one entry per question, in order).
  // With `drop` ({ remove(item), restore(item) }) each question gets a "Not needed" button: the question leaves
  // this quiz (its answer, if given, no longer counts) and, through `remove`, the set's future studying.
  function quizRun(root, items, { onFinish, top = '', drop = null } = {}) {
    items = items.slice();
    let idx = 0, score = 0, finished = false, answered = false;
    const answers = [];
    function render() {
      const total = items.length;
      answered = false;
      if (idx >= total) { finished = true; return onFinish && onFinish({ score, total, pct: pct(score, total), answers }); }
      const item = items[idx], isWritten = item.kind === 'written';
      root.innerHTML = `${top}
        <div class="game-top"><span>Question ${idx + 1}/${total}</span><span>${I('check')} ${score}</span></div>
        <div class="progress"><i style="width:${pct(idx, total)}%"></i></div>
        <div class="qpanel">${isWritten ? '<p class="qkind">Type the answer</p>' : ''}<p class="qtext">${esc(item.q)}</p>${isWritten ? writtenHTML() : choicesHTML(item)}
          <div class="feedback" id="fb" hidden></div>
          <div class="row right">${drop ? dropBtnHTML() : ''}<button class="btn ghost" id="override" hidden>${I('check')} I was right</button><button class="btn primary go" id="next" hidden>${idx + 1 === total ? 'See results' : 'Next'} ${I('arrowRight')}</button></div>
        </div>`;
      const d = root.querySelector('#drop');
      if (d) d.onclick = () => {
        const entry = answered ? answers.pop() : null;
        if (entry && entry.correct) score--;
        items.splice(idx, 1);
        drop.remove(item);
        undoToast('Removed from your studying.', () => {
          drop.restore(item);
          if (finished || !root.isConnected) return;
          // Ask it again: now if the question on screen isn't answered yet, otherwise right after it.
          if (answered) { items.splice(idx + 1, 0, item); const tp = root.querySelector('.game-top span'); if (tp) tp.textContent = `Question ${idx + 1}/${items.length}`; }
          else { items.splice(idx, 0, item); render(); }
        });
        render();
      };
      const asked = isWritten ? askWritten(root, item) : askChoices(root, item);
      asked.then(({ correct, picked, typed }) => {
        answered = true;
        const entry = isWritten ? { item, correct, typed } : { item, correct, picked };
        answers.push(entry);
        if (correct) score++;
        const fb = root.querySelector('#fb');
        const answerText = isWritten ? item.answer : item.choices[item.answer];
        fb.hidden = false;
        fb.className = 'feedback ' + (correct ? 'good' : 'bad');
        fb.innerHTML = (correct
          ? '<b>Correct.</b> ' + (isWritten && norm(typed) !== norm(item.answer) ? `The answer is <b class="ans">${esc(answerText)}</b>. ` : '')
          : `<b>Not quite.</b> The answer is <b class="ans">${esc(answerText)}</b>. `) + esc(item.explanation || '');
        const n = root.querySelector('#next');
        n.hidden = false; n.focus();
        n.innerHTML = `${idx + 1 === items.length ? 'See results' : 'Next'} ${I('arrowRight')}`;
        n.onclick = () => { idx++; render(); };
        // Marking is automatic, so let the student overrule it when they typed a right answer in other words.
        const o = root.querySelector('#override');
        if (isWritten && !correct && typed) {
          o.hidden = false;
          o.onclick = () => {
            score++; entry.correct = true; entry.overruled = true;
            fb.className = 'feedback good';
            fb.innerHTML = `<b>Counted as correct.</b> The answer is <b class="ans">${esc(answerText)}</b>. ` + esc(item.explanation || '');
            root.querySelector('#typed').classList.replace('wrong', 'correct');
            root.querySelector('.game-top span:last-child').innerHTML = `${I('check')} ${score}`;
            o.hidden = true; n.focus();
          };
        }
      });
    }
    render();
  }

  // The "Review" list of missed questions shown after a quiz.
  function missedHTML(answers) {
    const missed = answers.filter(a => !a.correct);
    if (!missed.length) return '';
    const yours = m => m.item.kind === 'written' ? (m.typed ? `You: ${esc(m.typed)}` : 'No answer') : `You: ${esc(m.item.choices[m.picked])}`;
    const right = m => esc(m.item.kind === 'written' ? m.item.answer : m.item.choices[m.item.answer]);
    return `<div class="review"><h3>Review (${missed.length})</h3>${missed.map(m =>
      `<div class="review-item"><p>${esc(m.item.q)}</p><div><span class="pill bad">${yours(m)}</span> <span class="pill good">Answer: ${right(m)}</span></div>${m.item.explanation ? `<small>${esc(m.item.explanation)}</small>` : ''}</div>`).join('')}</div>`;
  }

  // Shared pieces for game modes kept in their own files (js/notemon.js).
  const _kit = { hideUndo, buildMC, pickDistractors, buildWritten, choicesHTML, askChoices, endScreen, shuffle, esc, wait, pct, norm, markWritten };
  return { flashDeck, quizRun, missedHTML, _kit };
})();
