// The landing page: what signed-out visitors see at the site's root (and anyone at #welcome).
// It is drawn into #app like any other screen, with body.landing hiding the app's top bar and sidebar.
// Its text is English in the code and is translated by js/i18n.js like the rest of the app, so keep every
// sentence in one text node (no markup inside a sentence) and on one line.
//
// The page is built from the app's own parts, so it looks like Notely rather than a generic product page:
//  1. Hero: the headline on the left; on the right a photo of notes and the set tile it turns into (the same
//     tile as on Home).
//  2. "It loops until you know it": how the roadmap works (quiz, find the gaps, a lesson on exactly that,
//     quiz again, then the final check), beside one set going round the loop a step per press.
//  3. "Try it on a real set": a small copy of the app holding the sample set, with a tab for each mode.
//     Nothing plays on its own; the visitor picks a tab and answers.
//  4. "What's in every set": a roadmap, drawn like the one in the app, where each stop opens in place.
//  5. Your own Claude key in three steps, questions, a closing sign up, and the footer.
// Landing.render(root, { user }) returns a cleanup function.
const Landing = (() => {
  const I = Icons.icon;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // ---------- "Try it on a real set" ----------
  // One tab per mode of the app. The text is the caption under the window; STAGES below draws each tab.
  const TABS = [
    { id: 'cards', icon: 'cards', label: 'Study', text: 'Flip a card and be honest. Again sends it back into the pile, Got it moves it along, and Not needed takes it out for good.' },
    { id: 'quiz', icon: 'quiz', label: 'Quiz', text: 'Tap the right answer. The wrong ones come from the same topic, so they look right at a glance.' },
    { id: 'road', icon: 'route', label: 'Roadmap', text: 'Every answer counts toward its topic. Anything under 80% gets a short lesson on what you missed, then a quiz on just that.' },
    { id: 'battle', icon: 'swords', label: 'Notemon', text: 'Notemon battles run on your answers. Answer right and your move lands. Answer wrong and the monster hits you instead.' },
    { id: 'lecture', icon: 'lecture', label: 'Lecture', text: 'Claude turns the set into a short lecture and reads it aloud while each word lights up. Press play to hear it.' },
  ];
  const TOPICS = ['Chloroplasts and the equation', 'Light-dependent reactions', 'The Calvin cycle', 'Light and pigments', 'Leaves and limiting factors'];
  const QUIZ = { q: 'Where does the Calvin cycle take place?', choices: ['Thylakoid membrane', 'Stroma', 'Cytoplasm', 'Inner membrane'], answer: 1, why: 'The Calvin cycle runs in the stroma, the fluid around the thylakoids.' };
  const BATTLE = [
    { q: 'Which enzyme fixes CO₂ in the Calvin cycle?', choices: ['ATP synthase', 'RuBisCO', 'Amylase', 'Catalase'], answer: 1 },
    { q: 'The oxygen released by plants comes from…', choices: ['Carbon dioxide', 'Glucose', 'Water', 'Chlorophyll'], answer: 2 },
    { q: 'CO₂ gets into a leaf through the…', choices: ['Cuticle', 'Xylem', 'Phloem', 'Stomata'], answer: 3 },
  ];
  const LECTURE_LINES = 2; // sentences of the sample lecture shown (and played)

  // ---------- the roadmap loop ----------
  // How a roadmap works, in four steps that repeat, then the final check.
  const LOOP = [
    { icon: 'quiz', title: 'Take a quiz', text: 'Questions on every topic. Each answer counts toward its topic, so Notely knows exactly where you stand.' },
    { icon: 'target', title: 'Find the gaps', text: 'Any topic under 80% goes on your roadmap, weakest first, up to three at a time.' },
    { icon: 'book', title: 'Learn exactly that', text: 'Claude writes a short lesson on the questions you got wrong, then you go over those cards again.' },
    { icon: 'repeat', title: 'Quiz again', text: 'New questions on just those topics. Still under 80%? Back to the gaps, and round it goes.' },
  ];
  // One set going round the loop, a step at a time. scores = each topic's % after the step (null = not quizzed yet).
  const SIM = [
    { icon: 'book', title: 'Study the whole set', line: '14 cards', note: 'Every roadmap starts with the cards, all of them, once.' },
    { icon: 'quiz', title: 'Quiz on everything', res: '72%', scores: [92, 86, 40, 84, 60], note: 'Two topics came in under 80%, so they go on the roadmap.' },
    { icon: 'target', title: 'Review your weakest topics', line: 'The Calvin cycle · Leaves and limiting factors', note: 'Claude writes a short lesson on the exact questions you missed, then you go over those cards.' },
    { icon: 'quiz', title: 'Quiz on these topics', res: '79%', scores: [92, 86, 88, 84, 70], note: 'New questions this time. One topic is mastered, the other is still under 80%, so it loops again.' },
    { icon: 'target', title: 'Review your weakest topics', line: 'Leaves and limiting factors', note: 'Another lesson, now on just that topic.' },
    { icon: 'quiz', title: 'Quiz on these topics', res: '90%', scores: [92, 86, 88, 84, 90], note: 'Every topic is at 80% or more. But you missed one question, and the final check waits for a quiz with no mistakes.' },
    { icon: 'target', title: 'Review what you missed', line: 'Leaves and limiting factors', note: 'A quick look at the one question you got wrong.' },
    { icon: 'quiz', title: 'Quiz on these topics', res: '100%', scores: [92, 86, 88, 84, 100], note: 'No mistakes. The final check is next.' },
    { icon: 'shield', title: 'Final check', res: '91%', scores: [100, 100, 100, 100, 100], final: true, note: 'A mixed quiz on everything. You scored over 85%, with at least 2/3 of every topic right, so the set turns gold.' },
  ];

  // ---------- "What's in every set" ----------
  // Each stop of the roadmap: icon, title, one line, and three points shown when it is opened.
  const FEATURES = [
    { icon: 'camera', title: 'Photos or a topic', text: 'Snap pages of notes, type a topic, or both, and get a full set back.',
      points: ['Photos of handwritten or printed notes, several pages at a time.', 'Just a topic, and Claude writes the set from what it knows.', 'Both, and your notes come first while Claude fills the gaps.'] },
    { icon: 'layers', title: 'Several sets at once', text: 'Start one set, then the next. They build in the background.',
      points: ['The form clears right away, so you can start the next set.', 'Each set shows its progress and can be cancelled.', 'If one fails, try it again with one tap.'] },
    { icon: 'cards', title: 'Cards that come back', text: 'The cards you miss keep coming back until you know them.',
      points: ['Again is on the left and Got it is on the right, so you never tap the wrong one.', 'Not needed takes a card out of your studying, along with its questions.', 'Changed your mind? Restore it from the roadmap.'] },
    { icon: 'quiz', title: 'Quizzes that make you think', text: 'Look-alike choices and short written answers, scored topic by topic.',
      points: ['Wrong choices come from the same topic and look right at a glance.', 'About half of every quiz is short written answers.', 'Typos, plurals and answers that mean the same thing still count.'] },
    { icon: 'book', title: 'Lessons on your mistakes', text: 'Under 80% on a topic? Claude writes a short lesson on what you missed.',
      points: ['Each lesson is about the questions you actually got wrong.', 'Then a quiz on just those topics, with new questions.', 'A topic is mastered at 80% or better in one quiz.'] },
    { icon: 'swords', title: 'Notemon battles', text: 'Monsters named after your subject. Answer right to land your move.',
      points: ['Ten species, and every battle draws five of them in a new order.', 'Chain moves into combos and save energy for a Finisher.', 'Some combos are secret until you find them.'] },
    { icon: 'lecture', title: 'Spoken lectures', text: 'A short lecture from your set, read aloud while each word lights up.',
      points: ['Claude writes the lecture from your own set.', 'It is read aloud in your browser, and each word lights up as it is said.', 'Lectures come in all nine languages of the app.'] },
    { icon: 'trophy', title: 'Mastered', gold: true, text: 'One last check across the whole set, and it turns gold.',
      points: ['The final check comes once every topic is mastered.', 'Pass it and the set turns gold, with 100 XP.', 'Miss a topic and it goes back on the roadmap.'] },
  ];

  // ---------- your own key ----------
  const KEY_STEPS = [
    ['Make a key', 'Sign up at console.anthropic.com, add a little credit and create an API key.'],
    ['Paste it once', 'Put it in Settings. It stays on your device and goes only to Claude.'],
    ['Snap your notes', 'Take a photo of a page and your first set is ready in about a minute.'],
  ];

  const FAQ = [
    ['Do I need a Claude API key?', 'To make sets from your own notes, yes. Notely sends your photos from your browser straight to Claude with your key. Without one you can still try everything on the sample set.'],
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
    const cover = typeof Cover !== 'undefined' ? Cover.html({ id: 'sample-landing', name: 'Photosynthesis', emoji: '🌱' }) : '';

    root.innerHTML = `<div class="lp">
      <header class="lp-nav" id="lp-nav">
        <div class="lp-wrap lp-nav-in">
          <a class="lp-brand" href="#welcome" data-scroll="top" aria-label="Notely"><img class="logo-img" src="img/logo.png" alt="" width="30" height="30"><span>Notely</span></a>
          <div class="lp-actions">
            ${typeof I18N !== 'undefined' ? I18N.selectHTML('lp-lang') : ''}
            <button type="button" class="icon-btn lp-mode" id="lp-mode" aria-label="${modeLabel()}" title="${modeLabel()}">${I('sun', 'lp-sun')}${I('moon', 'lp-moon')}</button>
            ${typeof Install !== 'undefined' ? Install.button('ghost lp-install') : ''}
            ${signedIn ? '' : '<a class="btn secondary lp-login" href="#login">Log in</a>'}
            ${mainBtn('lp-nav-cta', 'Sign up')}
          </div>
        </div>
      </header>

      <main>
        <section class="lp-hero lp-wrap" id="lp-top">
          <div class="lp-hero-copy">
            <p class="lp-eyebrow">The study app for your own notes</p>
            <h1 class="lp-title"><span>Turn tonight's notes</span> <mark>into tomorrow's A.</mark></h1>
            <p class="lp-lede">Snap a photo of your notes, or just type a topic. Claude turns it into cards and quizzes, then keeps a roadmap of what you still don't know. Get something wrong and you get a short lesson on it, then another shot. It keeps going until every topic is mastered.</p>
            <div class="lp-cta">
              ${mainBtn('big')}
              <a class="btn big secondary" href="#welcome" data-scroll="try">${I('play')} Try the demo</a>
            </div>
            <p class="lp-fine">Free to use with your own Claude API key.</p>
          </div>
          <div class="lp-hero-art" aria-hidden="true">
            <figure class="lp-sheet-photo"><img src="img/landing/notes.jpg" alt="" width="450" height="600"></figure>
            <span class="lp-arrow">${I('sparkles')}</span>
            <div class="tile lp-tile">
              <div class="tile-cover" translate="no">${cover}</div>
              <div class="tile-body">
                <span class="tile-kicker">${I('route')} <span>2 of 5 topics mastered</span></span>
                <h2 translate="no">Photosynthesis</h2>
                <p class="tile-meta">14 cards · 25 questions</p>
                <span class="rm-meter lp-meter"><i class="mastered"></i><i class="mastered"></i><i class="close"></i><i class="weak"></i><i></i></span>
                <div class="row tile-actions">
                  <span class="btn primary go">${I('route')} Roadmap</span>
                  <span class="btn secondary">${I('swords')} Notemon</span>
                  <span class="btn secondary">${I('lecture')} Lecture</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="loop">
          <div class="lp-wrap">
            <div class="lp-head">
              <p class="lp-eyebrow">How the roadmap works</p>
              <h2>It loops until you know it</h2>
              <p class="lp-sub">Most study apps quiz you once and move on. Notely finds what you got wrong, teaches you exactly that, and quizzes you again, round after round, until there's nothing left to miss.</p>
            </div>
            <div class="lp-loop">
              <div class="lp-loop-how">
                <ol class="lp-cycle">
                  ${LOOP.map((l, i) => `<li><span class="lp-cycle-n" translate="no">${i + 1}</span><span class="lp-cycle-ico">${I(l.icon)}</span><div><b>${l.title}</b><p>${l.text}</p></div></li>`).join('')}
                </ol>
                <p class="lp-cycle-back">${I('repeat')} <span>Steps 2 to 4 repeat until every topic is at 80% or more and you get a whole quiz right.</span></p>
                <div class="lp-final">
                  <span class="lp-final-ico">${I('shield')}</span>
                  <div>
                    <b>Then the final check</b>
                    <p>One mixed quiz on everything. Score 85% overall, with at least 2/3 of every topic right, and the set turns gold. Miss, and the shaky topics go back on the roadmap.</p>
                  </div>
                </div>
              </div>
              <div class="lp-sim" id="lp-sim">
                <div class="lp-sim-top">
                  <div>
                    <p class="lp-sim-kicker">Watch a set get mastered</p>
                    <p class="lp-sim-sum" id="lp-sim-sum">0 of 5 topics mastered</p>
                  </div>
                  <span class="lp-sim-cover" translate="no">${cover}</span>
                </div>
                <span class="rm-meter lp-sim-meter" id="lp-sim-meter">${TOPICS.map(() => '<i></i>').join('')}</span>
                <div class="lp-sim-step">
                  <p class="lp-sim-note" id="lp-sim-note" aria-live="polite"></p>
                  <button type="button" class="btn primary go" id="lp-sim-next"><span>Next step</span> ${I('arrowRight')}</button>
                </div>
                <ol class="rm-path lp-sim-path" id="lp-sim-path"></ol>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="try">
          <div class="lp-wrap">
            <div class="lp-head">
              <h2>Try it on a real set</h2>
              <p class="lp-sub">This is the sample set every new account gets. Pick a tab and have a go.</p>
            </div>
            <div class="lp-app" id="lp-app">
              <div class="lp-app-bar">
                <span class="lp-app-set"><span class="lp-app-cover" translate="no">${cover}</span><b translate="no">Photosynthesis (sample)</b></span>
                <div class="lp-tabs" role="tablist" aria-label="Modes">
                  ${TABS.map((t, i) => `<button type="button" role="tab" id="lp-tab-${t.id}" data-tab="${i}" aria-label="${t.label}" aria-controls="lp-app-body" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${I(t.icon)}<span>${t.label}</span></button>`).join('')}
                </div>
              </div>
              <div class="lp-app-body" id="lp-app-body" role="tabpanel" aria-labelledby="lp-tab-${TABS[0].id}"></div>
            </div>
            <p class="lp-app-note" id="lp-app-note" aria-live="polite"></p>
          </div>
        </section>

        <section class="lp-sec" id="features">
          <div class="lp-wrap lp-split">
            <div class="lp-split-head">
              <h2>What's in every set</h2>
              <p class="lp-sub">Every set you make gets its own roadmap. Here's what you meet along the way.</p>
            </div>
            <ol class="rm-path lp-road">
              ${FEATURES.map(f => `<li class="rm-node ${f.gold ? 'goal reached' : 'skipped'}">
                <span class="rm-dot">${I(f.icon)}</span>
                <details class="rm-body lp-stop">
                  <summary><span class="lp-stop-txt"><b>${f.title}</b><span>${f.text}</span></span>${I('chevronDown')}</summary>
                  <ul class="lp-points">${f.points.map(p => `<li>${I('check')}<span>${p}</span></li>`).join('')}</ul>
                </details>
              </li>`).join('')}
            </ol>
          </div>
        </section>

        <section class="lp-sec" id="key">
          <div class="lp-wrap">
            <div class="lp-key">
              <div class="lp-key-head">
                <span class="lp-key-ico">${I('key')}</span>
                <div>
                  <h2>Your own Claude key</h2>
                  <p class="lp-sub">Notely is free. Claude runs on your own API key, at a few cents a set.</p>
                </div>
              </div>
              <ol class="lp-key-steps">
                ${KEY_STEPS.map(([t, x], i) => `<li><span class="lp-key-n" translate="no">${i + 1}</span><div><b>${t}</b><p>${x}</p></div></li>`).join('')}
              </ol>
              <p class="lp-fine">Try everything on the sample set before you add a key.</p>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="faq">
          <div class="lp-wrap lp-split">
            <div class="lp-split-head"><h2>Questions</h2></div>
            <div class="lp-faq">${FAQ.map(([q, a]) => `<details><summary><span>${q}</span>${I('plus')}</summary><p>${a}</p></details>`).join('')}</div>
          </div>
        </section>

        <section class="lp-sec lp-end">
          <div class="lp-wrap">
            <div class="lp-end-in">
              <div>
                <h2>Your next test is coming either way.</h2>
                <p class="lp-sub">It's free to start, and the sample set is already waiting.</p>
              </div>
              <div class="lp-end-cta">
                ${mainBtn('big', 'Start studying')}
                ${signedIn ? '' : '<p class="lp-fine">Already have an account? <a href="#login">Log in</a></p>'}
              </div>
            </div>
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

    stops.push(tabs(root));
    loop(root);

    window.scrollTo(0, 0);
    return () => { stops.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); document.body.classList.remove('landing'); };
  }

  // ---------- the loop: one set going round, a step per press ----------
  function loop(root) {
    const path = root.querySelector('#lp-sim-path'), note = root.querySelector('#lp-sim-note'), sum = root.querySelector('#lp-sim-sum');
    const meter = [...root.querySelectorAll('#lp-sim-meter i')], next = root.querySelector('#lp-sim-next');
    let cur = 0;
    const node = (s, cls) => `<li class="rm-node ${cls}"><span class="rm-dot">${I(s.icon)}</span><div class="rm-body"><b>${s.title}</b>${s.line ? `<p class="rm-topics-line">${s.line}</p>` : ''}${s.res && cls !== 'ahead' ? `<p class="rm-topics-line lp-sim-res" translate="no">${s.res}</p>` : ''}</div></li>`;
    function draw() {
      const s = SIM[cur], done = cur === SIM.length - 1;
      const scores = [...SIM.slice(0, cur + 1)].reverse().find(x => x.scores);
      meter.forEach((m, i) => { const v = scores ? scores.scores[i] : null; m.className = v == null ? '' : done ? 'mastered' : v >= 80 ? 'mastered' : v >= 60 ? 'close' : 'weak'; });
      const n = scores ? scores.scores.filter(v => v >= 80).length : 0;
      sum.textContent = done ? 'All 5 topics mastered' : `${n} of 5 topics mastered`;
      path.innerHTML = SIM.slice(0, cur + 1).map((x, i) => node(x, i < cur ? 'done' : 'now' + (x.final ? ' final' : ''))).join('')
        + (done ? `<li class="rm-node goal reached fresh"><span class="rm-dot">${I('trophy')}</span><div class="rm-body"><b>Mastered</b><p class="rm-topics-line" translate="no">+100 XP</p></div></li>` : node(SIM[cur + 1], 'ahead'));
      const last = path.querySelector('.rm-node.now'); if (last && cur) last.classList.add('fresh');
      note.textContent = s.note;
      next.querySelector('span').textContent = done ? 'Start over' : 'Next step';
      next.classList.toggle('secondary', done); next.classList.toggle('primary', !done); next.classList.toggle('go', !done);
      path.scrollTop = path.scrollHeight;
    }
    next.onclick = () => { cur = cur === SIM.length - 1 ? 0 : cur + 1; draw(); };
    draw();
  }

  // ---------- the mini app: one tab per mode ----------
  function tabs(root) {
    const body = root.querySelector('#lp-app-body'), note = root.querySelector('#lp-app-note');
    const btns = [...root.querySelectorAll('.lp-tabs [role="tab"]')];
    let cur = -1, run = 0, lecture = null, firstShown = false;

    function show(i, focus = false) {
      if (i === cur) return;
      if (lecture) { lecture.stop(); lecture = null; }
      cur = i; const t = TABS[i], my = ++run;
      btns.forEach((b, j) => { const on = j === i; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
      if (focus) btns[i].focus();
      body.setAttribute('aria-labelledby', btns[i].id);
      body.innerHTML = '';
      const pane = document.createElement('div');
      pane.className = 'lp-pane'; pane.dataset.pane = t.id;
      body.appendChild(pane);
      note.textContent = t.text;
      STAGES[t.id](pane, { alive: () => my === run, setLecture: l => { lecture = l; } });
    }

    btns.forEach((b, i) => {
      b.onclick = () => show(i);
      b.onkeydown = e => {
        const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (k) { e.preventDefault(); show((cur + k + TABS.length) % TABS.length, true); }
        else if (e.key === 'Home') { e.preventDefault(); show(0, true); }
        else if (e.key === 'End') { e.preventDefault(); show(TABS.length - 1, true); }
      };
    });
    show(0);

    // The first card turns over once, the first time the window comes into view, to show that it can.
    let io = null;
    if ('IntersectionObserver' in window && !reduced()) {
      io = new IntersectionObserver(es => es.forEach(en => {
        if (!en.isIntersecting || firstShown) return;
        firstShown = true; io.disconnect();
        const my = run;
        setTimeout(() => { const fc = body.querySelector('#lp-fc'); if (my === run && fc && !fc.dataset.touched) fc.classList.add('flipped'); }, 900);
      }), { threshold: 0.6 });
      io.observe(body);
    }
    return () => { if (io) io.disconnect(); run++; if (lecture) lecture.stop(); };
  }

  // What each tab shows. Each gets (pane, ctx): ctx.alive() is false once another tab is picked.
  const choiceHTML = (q, cls = '') => `<p class="lp-q">${q.q}</p><div class="lp-choices ${cls}">${q.choices.map((c, k) => `<button type="button" class="lp-choice" data-k="${k}"><span class="lp-letter" translate="no">${'ABCD'[k]}</span><span>${c}</span></button>`).join('')}</div>`;
  const STAGES = {
    cards(pane) {
      const deck = [['Which enzyme fixes CO₂ in the Calvin cycle?', 'RuBisCO'], ['Why do leaves look green?', 'Green light is reflected, not absorbed'], ['What gas do leaves take in for photosynthesis?', 'Carbon dioxide']];
      pane.innerHTML = `<div class="lp-fc-meta"><span id="lp-fc-n">Card 1 of 14</span><span id="lp-fc-topic">The Calvin cycle</span></div>
        <div class="lp-fc" id="lp-fc" role="button" tabindex="0" aria-label="Flip the card"><div class="lp-fc-in"><div class="lp-fc-face front"><p id="lp-fc-front"></p><small>Tap to flip</small></div><div class="lp-fc-face back"><p id="lp-fc-back"></p></div></div></div>
        <div class="lp-fc-actions"><button type="button" class="btn secondary" data-a="again">${I('repeat')} Again</button><button type="button" class="btn ghost small" data-a="skip">Not needed</button><button type="button" class="btn primary" data-a="got">Got it ${I('check')}</button></div>`;
      const fc = pane.querySelector('#lp-fc'), n = pane.querySelector('#lp-fc-n');
      const topics = ['The Calvin cycle', 'Light and pigments', 'Leaves and limiting factors'];
      let k = 0;
      const load = i => { k = i; fc.classList.remove('flipped'); pane.querySelector('#lp-fc-front').textContent = deck[i][0]; pane.querySelector('#lp-fc-back').textContent = deck[i][1]; n.textContent = `Card ${i + 1} of 14`; pane.querySelector('#lp-fc-topic').textContent = topics[i]; };
      load(0);
      const flip = () => { fc.dataset.touched = '1'; fc.classList.toggle('flipped'); };
      fc.onclick = flip;
      fc.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
      pane.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 300);
        fc.dataset.touched = '1'; load((k + 1) % deck.length);
      });
    },

    quiz(pane, { alive }) {
      pane.innerHTML = `<div class="lp-qmeta"><span>Question 3 of 15</span><span>The Calvin cycle</span></div>${choiceHTML(QUIZ)}<div id="lp-fb"></div>`;
      pane.querySelectorAll('.lp-choice').forEach(b => b.onclick = () => {
        if (pane.classList.contains('answered') || !alive()) return;
        pane.classList.add('answered');
        const right = +b.dataset.k === QUIZ.answer;
        pane.querySelectorAll('.lp-choice').forEach(c => { c.disabled = true; if (+c.dataset.k === QUIZ.answer) c.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        pane.querySelector('#lp-fb').innerHTML = `<p class="lp-feedback ${right ? 'ok' : 'bad'}">${I(right ? 'check' : 'x')}<span><b>${right ? 'Correct' : 'Not quite'}</b> <span>${QUIZ.why}</span></span></p>`;
      });
    },

    async road(pane, { alive }) {
      // First quiz scores, then the scores after the lessons.
      const first = [92, 86, 40, 84, 60], after = [92, 86, 88, 84, 90];
      pane.innerHTML = `<p class="lp-road-sum" id="lp-mastered">0 of 5 topics mastered</p>
        <ul class="lp-bars">${TOPICS.map((t, i) => `<li data-i="${i}"><span class="lp-bar-name">${t}</span><span class="lp-bar"><i></i><b class="lp-bar-mark"></b></span><span class="lp-bar-n">–</span></li>`).join('')}</ul>
        <div class="lp-lesson" id="lp-lesson">${I('book')}<div><b>Lessons on what you missed</b><span>The Calvin cycle · Leaves and limiting factors</span></div><button type="button" class="btn primary go small" id="lp-redo">Quiz again</button></div>`;
      const rows = [...pane.querySelectorAll('.lp-bars li')], m = pane.querySelector('#lp-mastered'), lesson = pane.querySelector('#lp-lesson');
      const set = vals => {
        rows.forEach((r, i) => { r.querySelector('i').style.width = vals[i] + '%'; r.querySelector('.lp-bar-n').textContent = vals[i] + '%'; r.classList.toggle('ok', vals[i] >= 80); r.classList.toggle('low', vals[i] < 80); });
        m.textContent = `${vals.filter(v => v >= 80).length} of 5 topics mastered`;
      };
      pane.querySelector('#lp-redo').onclick = () => { set(after); pane.classList.add('all'); };
      if (reduced()) { set(first); lesson.classList.add('on'); return; }
      await wait(250); if (!alive()) return; set(first);
      await wait(1000); if (alive()) lesson.classList.add('on');
    },

    battle(pane, { alive }) {
      const MAX = 63; let hp = 34, me = 100, qi = 0;
      pane.innerHTML = `<div class="lp-arena">
          <div class="lp-fighter you"><img class="lp-av" src="img/avatars/1.png" alt="" draggable="false"><span class="lp-hp"><i id="lp-hp-me" style="width:100%"></i></span><small><span>You</span> <span id="lp-hp-me-n" translate="no">100/100</span></small><b class="lp-dmg" id="lp-dmg-me"></b></div>
          <span class="lp-vs" translate="no">VS</span>
          <div class="lp-fighter mon"><span class="lp-mon-wrap" id="lp-mon">${Icons.monster(0)}</span><span class="lp-hp"><i id="lp-hp-mon" style="width:${hp / MAX * 100}%"></i></span><small><span translate="no">Chlorophyllis</span> <span id="lp-hp-mon-n" translate="no">${hp}/${MAX}</span></small><b class="lp-dmg" id="lp-dmg-mon"></b></div>
        </div>
        <p class="lp-move">${I('zap')} <span>Your move</span> <b>Blast</b></p>
        <div id="lp-bq"></div>
        <p class="lp-caught" id="lp-caught" hidden>${I('box')} <span>Caught! Chlorophyllis joins your team.</span></p>`;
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

    lecture(pane, { alive, setLecture }) {
      pane.innerHTML = `<div class="lp-lec">
          <button type="button" class="lp-play" id="lp-play" aria-label="Play">${I('play', 'lp-i-play')}${I('pause', 'lp-i-pause')}</button>
          <div><p class="lp-lec-title" translate="no">Photosynthesis, explained</p><p class="lp-lec-meta"><span>Section 1 of 4</span></p></div>
        </div>
        <p class="lp-said" id="lp-said" translate="no" data-no-i18n></p>
        <p class="lp-lec-note">${I('volume')} <span>Lectures come in all nine languages of the app.</span></p>`;
      setLecture(listen(pane.querySelector('#lp-said'), pane.querySelector('#lp-play'), { alive, still: reduced() }));
    },
  };

  // ---------- a lecture sample: real Kokoro clips from audio/, with the word being spoken highlighted ----------
  // Before the visitor presses play, the words light up silently at a reading pace.
  const FALLBACK = ['Every breath you take depends on photosynthesis.', 'Plants capture sunlight and turn it into the sugar that feeds almost every food chain on Earth, and the oxygen they release is the oxygen in your lungs right now.'];
  function listen(line, btn, { alive = () => true, still = false } = {}) {
    const audio = new Audio(); audio.preload = 'none';
    let list = null, idx = 0, playing = false, raf = 0, ghost = 0;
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

  return { render, TABS, FEATURES, KEY_STEPS, LOOP, SIM };
})();
