// The landing page: what signed-out visitors see at the site's root (and anyone at #welcome).
// It is drawn into #app like any other screen, with body.landing hiding the app's top bar and sidebar.
// Its text is English in the code and is translated by js/i18n.js like the rest of the app, so keep every
// sentence in one text node (no markup inside a sentence) and on one line.
//
// Sections:
//  1. Hero: a headline, a short paragraph and three numbers.
//  2. The demo: one Notely set that builds itself step by step on a live card, with the step's text beside it.
//     It plays on its own while it is on screen; the "Try it" steps wait for the visitor to answer.
//  3. The path: what a set gives you, along a line that fills in as you scroll. "More" opens a panel with the
//     details, and the panel pages through all the stops.
//  4. Questions, a closing sign up, and the footer.
// Landing.render(root, { user }) returns a cleanup function.
const Landing = (() => {
  const I = Icons.icon;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // ---------- the demo ----------
  // Each step: the text beside the card, the label on top of the card, and how long it plays (0 = waits for
  // the visitor). The card's body for each step is drawn by STAGES below.
  const STEPS = [
    { id: 'snap', title: 'Snap your notes, or just name a topic', text: 'Add photos of your notes, type a topic, or both. Claude reads them and writes the whole set: topics, cards and questions.', label: 'New set', ms: 7200 },
    { id: 'cards', title: 'Cards for every topic', text: 'Flip a card and be honest. Again sends it back into the pile, Got it moves it along, and Not needed takes it out for good.', label: 'Study the whole set', ms: 7600 },
    { id: 'quiz', try: true, title: 'Your turn', text: 'Tap the right answer. The wrong ones come from the same topic, so they look right at a glance.', label: 'Quiz on everything' },
    { id: 'road', title: 'A roadmap that follows your mistakes', text: 'Every answer counts toward its topic. Anything under 80% gets a short lesson on what you missed, then a quiz on just that.', label: 'Your roadmap', ms: 8200 },
    { id: 'battle', try: true, title: 'Land the hit', text: 'Notemon battles run on your answers. Answer right and your move lands. Answer wrong and the monster hits you instead.', label: 'Notemon' },
    { id: 'lecture', title: 'Hear it as a lecture', text: 'Claude turns the set into a short lecture and reads it aloud while each word lights up. Press play to hear it.', label: 'Lecture', ms: 9000 },
  ];
  const TOPICS = ['Chloroplasts and the equation', 'Light-dependent reactions', 'The Calvin cycle', 'Light and pigments', 'Leaves and limiting factors'];
  const QUIZ = { q: 'Where does the Calvin cycle take place?', choices: ['Thylakoid membrane', 'Stroma', 'Cytoplasm', 'Inner membrane'], answer: 1, why: 'The Calvin cycle runs in the stroma, the fluid around the thylakoids.' };
  const BATTLE = [
    { q: 'Which enzyme fixes CO₂ in the Calvin cycle?', choices: ['ATP synthase', 'RuBisCO', 'Amylase', 'Catalase'], answer: 1 },
    { q: 'The oxygen released by plants comes from…', choices: ['Carbon dioxide', 'Glucose', 'Water', 'Chlorophyll'], answer: 2 },
    { q: 'CO₂ gets into a leaf through the…', choices: ['Cuticle', 'Xylem', 'Phloem', 'Stomata'], answer: 3 },
  ];
  const LECTURE_LINES = 2; // sentences of the sample lecture shown (and played) on the card

  // ---------- the path ----------
  // Each stop: icon, title, one line on the path, and the panel behind "More" (intro, three points, chips).
  const PATH = [
    { icon: I('camera'), title: 'Photos or a topic', text: 'Snap pages of notes, type a topic, or both, and get a full set back.',
      intro: 'Start from whatever you have tonight.',
      points: ['Photos of handwritten or printed notes, several pages at a time.', 'Just a topic, and Claude writes the set from what it knows.', 'Both, and your notes come first while Claude fills the gaps.'],
      chips: ['Photos', 'Topic', 'Special instructions'] },
    { icon: I('layers'), title: 'Several sets at once', text: 'Start one set, then the next. They build in the background.',
      intro: 'No waiting on a spinner while Claude writes.',
      points: ['The form clears right away, so you can start the next set.', 'Each set shows its progress and can be cancelled.', 'If one fails, try it again with one tap.'],
      chips: [] },
    { icon: I('cards'), title: 'Cards that come back', text: 'The cards you miss keep coming back until you know them.',
      intro: 'Studying is the first stop on every roadmap.',
      points: ['Again is on the left and Got it is on the right, so you never tap the wrong one.', 'Not needed takes a card out of your studying, along with its questions.', 'Changed your mind? Restore it from the roadmap.'],
      chips: ['Again', 'Got it', 'Not needed'] },
    { icon: I('quiz'), title: 'Quizzes that make you think', text: 'Look-alike choices and short written answers, scored topic by topic.',
      intro: 'Questions written like a real exam, not a word search.',
      points: ['Wrong choices come from the same topic and look right at a glance.', 'About half of every quiz is short written answers.', 'Typos, plurals and answers that mean the same thing still count.'],
      chips: ['12–20 written questions', 'Scored by topic'] },
    { icon: I('book'), title: 'Lessons on your mistakes', text: 'Under 80% on a topic? Claude writes a short lesson on what you missed.',
      intro: 'The roadmap grows around what you still don\'t know.',
      points: ['Each lesson is about the questions you actually got wrong.', 'Then a quiz on just those topics, with new questions.', 'A topic is mastered at 80% or better in one quiz.'],
      chips: ['80% to master'] },
    { icon: Icons.monster(0, 'lp-mon'), title: 'Notemon battles', text: 'Monsters named after your subject. Answer right to land your move.',
      intro: 'The same questions, with something to fight.',
      points: ['Ten species, and every battle draws five of them in a new order.', 'Chain moves into combos and save energy for a Finisher.', 'Some combos are secret until you find them.'],
      chips: ['10 species', 'Combos', 'Finishers'] },
    { icon: I('lecture'), title: 'Spoken lectures', text: 'A short lecture from your set, read aloud while each word lights up.',
      intro: 'For the walk to school, or a second pass before bed.',
      points: ['Claude writes the lecture from your own set.', 'It is read aloud in your browser, and each word lights up as it is said.', 'Lectures come in all nine languages of the app.'],
      chips: [], listen: true },
    { icon: I('key'), title: 'Your own Claude key', text: 'Notely is free. Claude runs on your own API key, at a few cents a set.',
      intro: 'No plans, no ads, and nobody in the middle.',
      points: ['You pay Anthropic directly for what Claude uses, usually a few cents a set.', 'Your photos go from your browser straight to Claude.', 'Try everything on the sample set before you add a key.'],
      chips: ['Free', 'About $5 covers many sets'] },
  ];

  const FAQ = [
    ['Do I need a Claude API key?', 'To make sets from your own notes, yes. Notely sends your photos from your browser straight to Claude with your key. Without one you can still try everything on the sample set.'],
    ['How do I get a key?', 'Sign up at console.anthropic.com, add a little credit and create an API key. Then paste it into Settings in Notely. The getting-started checklist walks you through it.'],
    ['Where do my photos go?', 'Photos are compressed in your browser and sent only to the Claude API. Your sets are saved with your account, so they are there on every device you log in on.'],
    ['Does it work on my phone?', 'Yes. Notely runs in the browser on phones, tablets and computers, and on a phone the Create page can take the photos with your camera.'],
    ['Which languages does it speak?', 'The app is in English, Spanish, French, German, Portuguese, Italian, Chinese, Japanese and Korean. Claude writes your cards in the language of your notes, and your lectures in the language you use the app in.'],
  ];

  function render(root, { user } = {}) {
    document.body.classList.add('landing');
    const signedIn = !!user;
    const mode = () => (window.NotelyMode ? NotelyMode.get() : 'dark');
    const modeLabel = () => mode() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    const langs = (typeof I18N !== 'undefined' && I18N.LANGS) || [['en', 'English']];
    const curLang = () => (document.documentElement.lang || 'en').split('-')[0];
    const mainBtn = (cls = '', label = 'Sign up free') => signedIn
      ? `<a class="btn primary ${cls}" href="#home">Open Notely</a>`
      : `<a class="btn primary ${cls}" href="#signup">${label}</a>`;
    const pad = n => String(n).padStart(2, '0');
    const cover = typeof Cover !== 'undefined' ? Cover.html({ id: 'sample-landing', name: 'Photosynthesis', emoji: '🌱' }) : '';

    root.innerHTML = `<div class="lp">
      <header class="lp-nav" id="lp-nav">
        <div class="lp-wrap lp-nav-in">
          <a class="lp-brand" href="#welcome" data-scroll="top" aria-label="Notely"><img class="logo-img" src="img/logo.png" alt="" width="30" height="30"><span>Notely</span></a>
          <div class="lp-actions">
            ${typeof I18N !== 'undefined' ? I18N.selectHTML('lp-lang') : ''}
            <button type="button" class="icon-btn lp-mode" id="lp-mode" aria-label="${modeLabel()}" title="${modeLabel()}">${I('sun', 'lp-sun')}${I('moon', 'lp-moon')}</button>
            ${signedIn ? '' : '<a class="btn secondary lp-login" href="#login">Log in</a>'}
            ${mainBtn('lp-nav-cta', 'Sign up')}
          </div>
        </div>
      </header>

      <main>
        <section class="lp-hero lp-wrap" id="lp-top">
          <p class="lp-eyebrow">The study app for your own notes</p>
          <h1 class="lp-title"><span>Turn tonight's notes</span> <span class="lp-accent">into tomorrow's A.</span></h1>
          <p class="lp-lede">Snap a photo of your notes, or just type a topic. Claude turns it into cards and quizzes, then keeps a roadmap of what you still don't know. Get something wrong and you get a short lesson on it, then another shot. It keeps going until every topic is mastered.</p>
          <dl class="lp-stats">
            <div><dt>1</dt><dd>photo is enough to start</dd></div>
            <div><dt>80%</dt><dd>to master a topic</dd></div>
            <div><dt>10</dt><dd>Notemon to battle</dd></div>
          </dl>
        </section>

        <section class="lp-sec lp-demo-sec" id="how" aria-label="How Notely works">
          <div class="lp-wrap">
            <div class="lp-demo" id="lp-demo">
              <div class="lp-demo-text" id="lp-demo-text" aria-live="polite"></div>
              <div class="lp-stagebox">
                <div class="lp-card" id="lp-card">
                  <div class="lp-card-head">
                    <span class="lp-card-cover" translate="no">${cover}</span>
                    <div>
                      <p class="lp-card-label" id="lp-card-label">${STEPS[0].label}</p>
                      <p class="lp-card-title" translate="no">Photosynthesis</p>
                    </div>
                    <span class="lp-tag" id="lp-card-tag" hidden>Try it</span>
                  </div>
                  <div class="lp-card-body" id="lp-card-body"></div>
                </div>
              </div>
              <div class="lp-dots" role="group" aria-label="Demo steps">
                ${STEPS.map((s, i) => `<button type="button" data-step="${i}" aria-label="Show step ${i + 1}: ${esc(s.title)}" title="${esc(s.title)}"><i></i></button>`).join('')}
                <button type="button" class="lp-pause" id="lp-pause" aria-label="Pause the demo">${I('pause', 'lp-i-pause')}${I('play', 'lp-i-play')}</button>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="features">
          <div class="lp-wrap">
            <div class="lp-head">
              <h2>One path per set</h2>
              <p class="lp-sub">Every set you make gets its own roadmap. Here's what you meet along the way.</p>
            </div>
            <div class="lp-path" id="lp-path">
              <svg class="lp-line" id="lp-line" aria-hidden="true"><path class="lp-line-base"/><path class="lp-line-fill"/></svg>
              <ol>
                ${PATH.map((s, i) => `<li class="lp-stop ${i % 2 ? 'right' : 'left'}">
                  <span class="lp-node">${I('check')}</span>
                  <button type="button" class="lp-stop-card" data-more="${i}" aria-haspopup="dialog">
                    <span class="lp-stop-ico">${s.icon}</span>
                    <span class="lp-stop-txt">
                      <span class="lp-stop-title">${s.title}</span>
                      <span class="lp-stop-line">${s.text}</span>
                      <span class="lp-more">More ${I('arrowRight')}</span>
                    </span>
                  </button>
                </li>`).join('')}
              </ol>
              <div class="lp-goal">
                <span class="lp-node gold">${I('award')}</span>
                <h3>Mastered</h3>
                <p class="lp-goal-sub">One last check across the whole set, and it turns gold.</p>
                <ul class="lp-chips"><li>${I('zap')} +100 XP</li><li>${I('flame')} Day streak</li><li>${I('award')} Gold set</li></ul>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="faq">
          <div class="lp-wrap lp-narrow">
            <div class="lp-head"><h2>Questions</h2></div>
            <div class="lp-faq">${FAQ.map(([q, a]) => `<details><summary><span>${q}</span>${I('plus')}</summary><p>${a}</p></details>`).join('')}</div>
          </div>
        </section>

        <section class="lp-sec lp-end">
          <div class="lp-wrap">
            <h2>Your next test is coming either way.</h2>
            <p class="lp-sub">It's free to start, and the sample set is already waiting.</p>
            <div class="lp-cta">${mainBtn('big', 'Start studying')}</div>
            ${signedIn ? '' : '<p class="lp-fine">Already have an account? <a href="#login">Log in</a></p>'}
          </div>
        </section>
      </main>

      <footer class="lp-foot">
        <div class="lp-wrap lp-foot-in">
          <a class="lp-brand" href="#welcome" data-scroll="top"><img class="logo-img" src="img/logo.png" alt="" width="24" height="24"><span>Notely</span></a>
          <ul class="lp-foot-langs" translate="no">${langs.map(([c, n]) => `<li><button type="button" lang="${c}" data-lang="${c}">${esc(n)}</button></li>`).join('')}</ul>
          <p class="lp-copy" translate="no">© 2026 Notely</p>
        </div>
      </footer>
    </div>`;

    const stops = [];
    const $ = s => root.querySelector(s);

    // In-page links: scroll without changing the hash (a hash change would re-route).
    root.addEventListener('click', e => {
      const a = e.target.closest('[data-scroll]');
      if (!a) return;
      e.preventDefault();
      const el = a.dataset.scroll === 'top' ? null : document.getElementById(a.dataset.scroll);
      if (el) el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
      else window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    });

    // The nav gets its rule once the page has scrolled.
    const nav = $('#lp-nav');
    const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    stops.push(() => window.removeEventListener('scroll', onScroll));

    // Light / Dark.
    const modeBtn = $('#lp-mode');
    modeBtn.onclick = () => {
      if (!window.NotelyMode) return;
      NotelyMode.set(mode() === 'dark' ? 'light' : 'dark');
      modeBtn.setAttribute('aria-label', modeLabel()); modeBtn.title = modeLabel();
    };

    // Footer language list: the same switch as the picker.
    const markLang = () => root.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === curLang()));
    root.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { if (typeof I18N !== 'undefined') I18N.use(b.dataset.lang, true); });
    markLang();
    document.addEventListener('languagechange', markLang); stops.push(() => document.removeEventListener('languagechange', markLang));

    stops.push(demo(root));
    const line = path(root); stops.push(line.stop);
    stops.push(panel(root));

    window.scrollTo(0, 0);
    return () => { stops.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); document.body.classList.remove('landing'); };
  }

  // ---------- the demo: one card that builds a set, step by step ----------
  function demo(root) {
    const textBox = root.querySelector('#lp-demo-text'), body = root.querySelector('#lp-card-body');
    const label = root.querySelector('#lp-card-label'), tag = root.querySelector('#lp-card-tag'), card = root.querySelector('#lp-card');
    const dots = [...root.querySelectorAll('.lp-dots [data-step]')], pauseBtn = root.querySelector('#lp-pause');
    let cur = -1, run = 0, timer = 0, playing = !reduced(), inView = false, started = false, waitingFor = null;
    let lecture = null; // the lecture player, when the lecture step is showing
    const total = String(STEPS.length).padStart(2, '0');

    function setPlaying(on) {
      playing = on;
      pauseBtn.classList.toggle('paused', !on);
      pauseBtn.setAttribute('aria-label', on ? 'Pause the demo' : 'Play the demo');
      clearTimeout(timer);
      if (on && inView && cur >= 0) schedule();
    }
    // Moves on after the step's time, unless it is a "Try it" step (those move on once answered).
    function schedule() {
      clearTimeout(timer);
      const s = STEPS[cur];
      if (!playing || !inView || s.try || waitingFor) return;
      timer = setTimeout(() => { if (cur < STEPS.length - 1) show(cur + 1); else setPlaying(false); }, s.ms);
    }
    function next() { if (cur < STEPS.length - 1) show(cur + 1); }

    function show(i) {
      if (lecture) { lecture.stop(); lecture = null; }
      cur = i; const s = STEPS[i], my = ++run;
      waitingFor = null;
      dots.forEach((d, j) => { d.classList.toggle('on', j === i); d.classList.toggle('past', j < i); d.setAttribute('aria-current', j === i ? 'step' : 'false'); });
      textBox.innerHTML = `${s.try ? '<p class="lp-tag">Try it</p>' : `<p class="lp-count">${String(i + 1).padStart(2, '0')} / ${total}</p>`}
        <h2>${s.title}</h2><p class="lp-demo-p">${s.text}</p>
        ${s.try ? `<div class="lp-try-row"><span class="lp-try-hint" id="lp-try-hint">Answer on the card</span><button type="button" class="btn secondary lp-skip" id="lp-skip">Skip</button></div>` : ''}`;
      textBox.classList.remove('in'); void textBox.offsetWidth; textBox.classList.add('in');
      label.textContent = s.label;
      tag.hidden = !s.try;
      card.dataset.step = s.id;
      body.innerHTML = '';
      const pane = document.createElement('div');
      pane.className = 'lp-pane'; pane.dataset.pane = s.id;
      body.appendChild(pane);
      const alive = () => my === run;
      const skip = textBox.querySelector('#lp-skip');
      if (skip) skip.onclick = () => next();
      const done = () => { if (!alive()) return; const h = textBox.querySelector('#lp-try-hint'); if (h) h.textContent = ''; if (skip) { skip.textContent = 'Next'; skip.classList.replace('secondary', 'primary'); } if (playing) timer = setTimeout(() => alive() && next(), 2200); };
      STAGES[s.id](pane, { alive, done, still: reduced() || !playing, setWaiting: w => { waitingFor = w; if (!w) schedule(); } , setLecture: l => { lecture = l; } });
      schedule();
    }

    dots.forEach(d => d.onclick = () => { show(+d.dataset.step); });
    pauseBtn.onclick = () => {
      if (!playing && cur === STEPS.length - 1 && !STEPS[cur].try) { setPlaying(true); show(0); return; }
      setPlaying(!playing);
    };

    // Starts the first time the demo is mostly on screen; pauses its clock while it is off screen.
    let io = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(es => es.forEach(en => {
        inView = en.isIntersecting;
        if (inView && !started) { started = true; show(0); }
        else if (inView) schedule();
        else clearTimeout(timer);
      }), { threshold: 0.35 });
      io.observe(card);
    } else { inView = true; started = true; show(0); }
    if (!playing) setPlaying(false);
    return () => { if (io) io.disconnect(); clearTimeout(timer); run++; if (lecture) lecture.stop(); };
  }

  // What the card's body shows for each step. Each gets (pane, ctx): ctx.alive() is false once the step has
  // changed (stop animating then), ctx.done() marks a "Try it" step as answered, ctx.still is true when
  // animations should jump to their end (reduced motion, or the demo is paused).
  const choiceHTML = (q, cls = '') => `<p class="lp-q">${q.q}</p><div class="lp-choices ${cls}">${q.choices.map((c, k) => `<button type="button" class="lp-choice" data-k="${k}"><span class="lp-letter" translate="no">${'ABCD'[k]}</span><span>${c}</span></button>`).join('')}</div>`;
  const STAGES = {
    async snap(pane, { alive, still }) {
      pane.innerHTML = `<div class="lp-snap">
          <div class="lp-photo"><img src="img/landing/notes.jpg" alt="A photo of handwritten notes on photosynthesis" width="450" height="600"><span class="lp-scan"></span></div>
          <div class="lp-snap-side">
            <p class="lp-field-label">Topic (optional)</p>
            <div class="lp-field"><span id="lp-typed" translate="no"></span><i class="lp-caret"></i></div>
            <p class="lp-status" id="lp-status"><span class="spinner small"></span> <span>Claude is reading your notes…</span></p>
            <ul class="lp-topics" id="lp-topics">${TOPICS.map(t => `<li>${t}</li>`).join('')}</ul>
            <p class="lp-made" id="lp-made">${I('check')} <span>5 topics · 14 cards · 25 questions</span></p>
          </div>
        </div>`;
      const typed = pane.querySelector('#lp-typed'), status = pane.querySelector('#lp-status'), made = pane.querySelector('#lp-made');
      const lis = [...pane.querySelectorAll('#lp-topics li')], word = 'Photosynthesis';
      if (still) { typed.textContent = word; pane.classList.add('scanned'); status.hidden = true; lis.forEach(li => li.classList.add('on')); made.classList.add('on'); return; }
      await wait(500);
      for (let k = 1; k <= word.length; k++) { if (!alive()) return; typed.textContent = word.slice(0, k); await wait(70); }
      await wait(1500); if (!alive()) return;
      pane.classList.add('scanned'); status.hidden = true;
      for (const li of lis) { await wait(260); if (!alive()) return; li.classList.add('on'); }
      await wait(350); if (alive()) made.classList.add('on');
    },

    async cards(pane, { alive, still }) {
      const deck = [['Which enzyme fixes CO₂ in the Calvin cycle?', 'RuBisCO'], ['Why do leaves look green?', 'Green light is reflected, not absorbed']];
      pane.innerHTML = `<div class="lp-fc-meta"><span id="lp-fc-n">Card 1 of 14</span><span>The Calvin cycle</span></div>
        <div class="lp-fc" id="lp-fc"><div class="lp-fc-in"><div class="lp-fc-face front"><p id="lp-fc-front"></p><small>Tap to flip</small></div><div class="lp-fc-face back"><p id="lp-fc-back"></p></div></div></div>
        <div class="lp-fc-actions"><button type="button" class="btn secondary" data-a="again">${I('repeat')} Again</button><button type="button" class="btn ghost small" data-a="skip">Not needed</button><button type="button" class="btn primary" data-a="got">Got it ${I('check')}</button></div>`;
      const fc = pane.querySelector('#lp-fc'), n = pane.querySelector('#lp-fc-n');
      let k = 0;
      const load = i => { k = i; fc.classList.remove('flipped'); pane.querySelector('#lp-fc-front').textContent = deck[i][0]; pane.querySelector('#lp-fc-back').textContent = deck[i][1]; n.textContent = `Card ${i + 1} of 14`; };
      load(0);
      fc.onclick = () => fc.classList.toggle('flipped');
      const press = a => { const b = pane.querySelector(`[data-a="${a}"]`); b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 380); };
      pane.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { press(b.dataset.a); load((k + 1) % deck.length); });
      if (still) { fc.classList.add('flipped'); return; }
      await wait(1600); if (!alive()) return; fc.classList.add('flipped');
      await wait(1900); if (!alive()) return; press('got');
      await wait(450); if (!alive()) return; load(1);
      await wait(1500); if (!alive()) return; fc.classList.add('flipped');
    },

    quiz(pane, { alive, done, setWaiting }) {
      pane.innerHTML = `<div class="lp-qmeta"><span>Question 3 of 15</span><span>The Calvin cycle</span></div>${choiceHTML(QUIZ)}<p class="lp-why" id="lp-why" hidden></p><span class="lp-stamp" id="lp-stamp" hidden>Correct</span>`;
      setWaiting('answer');
      pane.querySelectorAll('.lp-choice').forEach(b => b.onclick = () => {
        if (pane.classList.contains('answered') || !alive()) return;
        pane.classList.add('answered');
        const k = +b.dataset.k, right = k === QUIZ.answer;
        pane.querySelectorAll('.lp-choice').forEach(c => { c.disabled = true; if (+c.dataset.k === QUIZ.answer) c.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        const why = pane.querySelector('#lp-why'); why.textContent = QUIZ.why; why.hidden = false;
        const stamp = pane.querySelector('#lp-stamp'); stamp.textContent = right ? 'Correct' : 'Not quite'; stamp.classList.toggle('bad', !right); stamp.hidden = false;
        done();
      });
    },

    async road(pane, { alive, still }) {
      // First quiz scores, then the scores after the lessons.
      const first = [92, 86, 40, 84, 60], after = [92, 86, 88, 84, 90];
      pane.innerHTML = `<p class="lp-road-sum" id="lp-mastered">0 of 5 topics mastered</p>
        <ul class="lp-bars">${TOPICS.map((t, i) => `<li data-i="${i}"><span class="lp-bar-name">${t}</span><span class="lp-bar"><i></i><b class="lp-bar-mark"></b></span><span class="lp-bar-n">–</span></li>`).join('')}</ul>
        <div class="lp-lesson" id="lp-lesson">${I('book')}<div><b>Lessons on what you missed</b><span>The Calvin cycle · Leaves and limiting factors</span></div></div>`;
      const rows = [...pane.querySelectorAll('.lp-bars li')], m = pane.querySelector('#lp-mastered'), lesson = pane.querySelector('#lp-lesson');
      const set = vals => {
        rows.forEach((r, i) => { r.querySelector('i').style.width = vals[i] + '%'; r.querySelector('.lp-bar-n').textContent = vals[i] + '%'; r.classList.toggle('ok', vals[i] >= 80); r.classList.toggle('low', vals[i] < 80); });
        m.textContent = `${vals.filter(v => v >= 80).length} of 5 topics mastered`;
      };
      if (still) { set(first); lesson.classList.add('on'); return; }
      await wait(500); if (!alive()) return; set(first);
      await wait(1800); if (!alive()) return; lesson.classList.add('on');
      await wait(2600); if (!alive()) return; set(after); pane.classList.add('all');
    },

    battle(pane, { alive, done, setWaiting }) {
      const MAX = 63; let hp = 34, me = 100, qi = 0;
      pane.innerHTML = `<div class="lp-arena">
          <div class="lp-fighter you"><img class="lp-av" src="img/avatars/1.png" alt="" draggable="false"><span class="lp-hp"><i id="lp-hp-me" style="width:100%"></i></span><small><span>You</span> <span id="lp-hp-me-n" translate="no">100/100</span></small><b class="lp-dmg" id="lp-dmg-me"></b></div>
          <span class="lp-vs" translate="no">VS</span>
          <div class="lp-fighter mon"><span class="lp-mon-wrap" id="lp-mon">${Icons.monster(0)}</span><span class="lp-hp"><i id="lp-hp-mon" style="width:${hp / MAX * 100}%"></i></span><small><span translate="no">Chlorophyllis</span> <span id="lp-hp-mon-n" translate="no">${hp}/${MAX}</span></small><b class="lp-dmg" id="lp-dmg-mon"></b></div>
        </div>
        <p class="lp-move">${I('zap')} <span>Your move</span> <b>Blast</b></p>
        <div id="lp-bq"></div>
        <p class="lp-caught" id="lp-caught" hidden>${I('box')} <span>Caught! Chlorophyllis joins your team.</span></p>`;
      setWaiting('answer');
      const $ = s => pane.querySelector(s);
      const pop = (el, txt) => { el.textContent = txt; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); };
      const ask = () => {
        const q = BATTLE[qi % BATTLE.length];
        $('#lp-bq').innerHTML = choiceHTML(q, 'two');
        $('#lp-bq').querySelectorAll('.lp-choice').forEach(b => b.onclick = async () => {
          if (!alive() || pane.classList.contains('busy')) return;
          pane.classList.add('busy');
          const right = +b.dataset.k === q.answer;
          b.classList.add(right ? 'right' : 'wrong');
          if (right) {
            hp = 0; $('#lp-mon').classList.add('hit'); pop($('#lp-dmg-mon'), '−34');
            $('#lp-hp-mon').style.width = '0%'; $('#lp-hp-mon-n').textContent = `0/${MAX}`;
            await wait(700); if (!alive()) return;
            $('#lp-mon').classList.add('caught'); $('#lp-bq').hidden = true; pane.querySelector('.lp-move').hidden = true; $('#lp-caught').hidden = false;
            done();
          } else {
            pane.querySelector(`.lp-choice[data-k="${q.answer}"]`).classList.add('right');
            me = Math.max(10, me - 12); $('#lp-mon').classList.add('lunge'); pop($('#lp-dmg-me'), '−12');
            $('#lp-hp-me').style.width = me + '%'; $('#lp-hp-me-n').textContent = `${me}/100`;
            await wait(1300); if (!alive()) return;
            $('#lp-mon').classList.remove('lunge'); pane.classList.remove('busy'); qi++; ask();
          }
        });
      };
      ask();
    },

    lecture(pane, { alive, still, setLecture }) {
      pane.innerHTML = `<div class="lp-lec">
          <button type="button" class="lp-play" id="lp-play" aria-label="Play">${I('play', 'lp-i-play')}${I('pause', 'lp-i-pause')}</button>
          <div><p class="lp-lec-title" translate="no">Photosynthesis, explained</p><p class="lp-lec-meta"><span>Section 1 of 4</span></p></div>
        </div>
        <p class="lp-said" id="lp-said" translate="no" data-no-i18n></p>
        <p class="lp-lec-note">${I('volume')} <span>Lectures come in all nine languages of the app.</span></p>`;
      const player = listen(pane.querySelector('#lp-said'), pane.querySelector('#lp-play'), { alive, still });
      setLecture(player);
    },
  };

  // ---------- a lecture sample: real Kokoro clips from audio/, with the word being spoken highlighted ----------
  // Before the visitor presses play, the words light up silently at a reading pace.
  const FALLBACK = ['Every breath you take depends on photosynthesis.', 'Plants capture sunlight and turn it into the sugar that feeds almost every food chain on Earth, and the oxygen they release is the oxygen in your lungs right now.'];
  function listen(line, btn, { alive = () => true, still = false } = {}) {
    const audio = new Audio(); audio.preload = 'none';
    let list = null, idx = 0, playing = false, raf = 0, ghost = 0;
    const words = () => [...line.querySelectorAll('span')];
    line.innerHTML = FALLBACK.map((s, i) => `<span class="lp-sent" data-s="${i}">${s.split(/\s+/).map(w => `<span>${esc(w)}</span>`).join(' ')}</span>`).join(' ');
    const allWords = () => [...line.querySelectorAll('.lp-sent > span')];
    async function load() {
      if (list) return list;
      list = [];
      if (typeof Lecture === 'undefined' || typeof AudioGen === 'undefined') return list;
      try {
        const [L, M] = await Promise.all([fetch('audio/sample_lecture.json').then(r => r.json()), Lecture.loadManifest()]);
        const texts = L.sections.flatMap(s => s.paragraphs.flatMap(p => Lecture.splitSentences(p))).slice(0, LECTURE_LINES);
        const hashes = await Promise.all(texts.map(s => AudioGen.sha256(s)));
        list = texts.map((text, i) => ({ text, entry: M && M.sentences[hashes[i]] })).filter(s => s.entry);
      } catch (e) { /* offline: the button just does nothing */ }
      return list;
    }
    const sentWords = i => [...line.querySelectorAll(`.lp-sent[data-s="${i}"] > span`)];
    const light = el => allWords().forEach(w => { w.classList.toggle('now', w === el); });
    // Silent read-through at about 3 words a second.
    function ghostRead() {
      const ws = allWords(); let k = 0;
      const step = () => { if (!alive() || playing) return; light(ws[k]); k = (k + 1) % (ws.length + 4); ghost = setTimeout(step, k === 0 ? 900 : 300); };
      step();
    }
    function tick() {
      const s = list[idx], t = audio.currentTime;
      const ws = sentWords(idx);
      const k = s.entry.words ? s.entry.words.findIndex(([a, b]) => t >= a && t < b) : -1;
      light(ws[k] || null);
      if (playing) raf = requestAnimationFrame(tick);
    }
    const setUI = on => { playing = on; btn.classList.toggle('on', on); btn.setAttribute('aria-label', on ? 'Pause' : 'Play'); };
    function stop() { setUI(false); audio.pause(); cancelAnimationFrame(raf); clearTimeout(ghost); }
    function playAt(i) {
      if (i >= list.length) { stop(); light(null); return; }
      idx = i; audio.src = list[i].entry.file;
      audio.play().then(() => { setUI(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }).catch(stop);
    }
    audio.onended = () => { if (playing) playAt(idx + 1); };
    btn.onclick = async () => {
      clearTimeout(ghost);
      await load(); if (!list.length) return;
      if (playing) return stop();
      if (audio.src && !audio.ended && audio.currentTime > 0) audio.play().then(() => { setUI(true); raf = requestAnimationFrame(tick); }).catch(stop);
      else playAt(0);
    };
    if (!still) ghostRead();
    return { stop: () => { stop(); audio.removeAttribute('src'); } };
  }

  // ---------- the path: a line through the stops that fills in as you scroll ----------
  function path(root) {
    const box = root.querySelector('#lp-path'), svg = root.querySelector('#lp-line');
    const base = svg.querySelector('.lp-line-base'), fill = svg.querySelector('.lp-line-fill');
    const nodes = [...box.querySelectorAll('.lp-node')], items = [...box.querySelectorAll('.lp-stop')];
    const goal = box.querySelector('.lp-goal');
    let len = 0, pts = [];
    function redraw() {
      const r = box.getBoundingClientRect();
      if (!r.width) return;
      svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
      svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
      pts = nodes.map(nd => { const b = nd.getBoundingClientRect(); return [b.left - r.left + b.width / 2, b.top - r.top + b.height / 2]; });
      let d = `M${pts[0][0]} 0 L${pts[0][0]} ${pts[0][1]}`;
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], my = (y0 + y1) / 2;
        d += ` C${x0} ${my} ${x1} ${my} ${x1} ${y1}`;
      }
      base.setAttribute('d', d); fill.setAttribute('d', d);
      len = fill.getTotalLength();
      fill.style.strokeDasharray = `${len} ${len}`;
      update();
    }
    function update() {
      if (!len) return;
      if (reduced()) {
        fill.style.strokeDashoffset = '0';
        nodes.forEach(nd => nd.classList.add('on')); items.forEach(it => it.classList.add('on')); goal.classList.add('on');
        return;
      }
      const r = box.getBoundingClientRect();
      const reading = window.innerHeight * 0.62 - r.top; // how far the reading line has come into the path
      let reached = -1;
      pts.forEach(([, y], i) => { if (reading >= y) reached = i; });
      nodes.forEach((nd, i) => nd.classList.toggle('on', i <= reached));
      items.forEach((it, i) => it.classList.toggle('on', i <= reached + 1));
      goal.classList.toggle('on', reached >= nodes.length - 1);
      // Fill the line down to the reading line (found by bisecting along the path; y only grows along it).
      let lo = 0, hi = len;
      for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (fill.getPointAtLength(mid).y < reading) lo = mid; else hi = mid; }
      fill.style.strokeDashoffset = String(len - lo);
    }
    const ro = 'ResizeObserver' in window ? new ResizeObserver(() => redraw()) : null;
    if (ro) ro.observe(box);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', redraw);
    if (document.fonts) document.fonts.ready.then(redraw);
    requestAnimationFrame(redraw);
    return { redraw, stop: () => { if (ro) ro.disconnect(); window.removeEventListener('scroll', update); window.removeEventListener('resize', redraw); } };
  }

  // ---------- "More": a panel for one stop of the path, with previous / next ----------
  function panel(root) {
    let box = null, at = 0, back = null, player = null;
    function close() {
      if (!box) return;
      if (player) { player.stop(); player = null; }
      box.remove(); box = null;
      document.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('lp-locked');
      if (back) back.focus();
    }
    function onKey(e) {
      if (!box) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight' && at < PATH.length - 1) { e.preventDefault(); draw(at + 1); }
      else if (e.key === 'ArrowLeft' && at > 0) { e.preventDefault(); draw(at - 1); }
      else if (e.key === 'Tab') { // keep focus inside
        const f = [...box.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    }
    function draw(i) {
      if (player) { player.stop(); player = null; }
      at = i; const s = PATH[i], prev = PATH[i - 1], next = PATH[i + 1];
      box.querySelector('.lp-sheet').innerHTML = `
        <button type="button" class="lp-x" data-close aria-label="Close">${I('x')}</button>
        <div class="lp-sheet-head"><span class="lp-stop-ico">${s.icon}</span><div><p class="lp-count"><span>${i + 1} of ${PATH.length}</span></p><h3 id="lp-sheet-title">${s.title}</h3></div></div>
        <p class="lp-sheet-intro">${s.intro}</p>
        <ul class="lp-points">${s.points.map(p => `<li>${I('check')}<span>${p}</span></li>`).join('')}</ul>
        ${s.listen ? `<div class="lp-listen"><button type="button" class="lp-play" id="lp-sheet-play" aria-label="Play">${I('play', 'lp-i-play')}${I('pause', 'lp-i-pause')}</button><p class="lp-said" id="lp-sheet-said" translate="no" data-no-i18n></p></div>` : ''}
        ${s.chips.length ? `<ul class="lp-pills">${s.chips.map(c => `<li>${c}</li>`).join('')}</ul>` : ''}
        <div class="lp-sheet-nav">
          ${prev ? `<button type="button" class="btn secondary" data-go="${i - 1}">${I('arrowLeft')} <span>${prev.title}</span></button>` : '<span></span>'}
          ${next ? `<button type="button" class="btn secondary" data-go="${i + 1}"><span>${next.title}</span> ${I('arrowRight')}</button>` : `<a class="btn primary" href="#signup" data-close>Sign up free</a>`}
        </div>`;
      if (s.listen) player = listen(box.querySelector('#lp-sheet-said'), box.querySelector('#lp-sheet-play'), { still: true });
      box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => draw(+b.dataset.go));
      box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close()));
      const focus = box.querySelector(`[data-go="${i + 1}"]`) || box.querySelector('.lp-x');
      focus.focus({ preventScroll: true });
    }
    function open(i, from) {
      back = from;
      if (!box) {
        box = document.createElement('div');
        box.className = 'modal lp-modal';
        box.innerHTML = '<div class="lp-sheet modal-card" role="dialog" aria-modal="true" aria-labelledby="lp-sheet-title"></div>';
        box.addEventListener('click', e => { if (e.target === box) close(); });
        document.body.appendChild(box);
        document.addEventListener('keydown', onKey, true);
        document.body.classList.add('lp-locked');
      }
      draw(i);
    }
    root.querySelectorAll('[data-more]').forEach(b => b.onclick = () => open(+b.dataset.more, b));
    return close;
  }

  return { render, STEPS, PATH };
})();
