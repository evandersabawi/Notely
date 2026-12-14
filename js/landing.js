// The landing page: what signed-out visitors see at the site's root (and anyone at #welcome).
// It is drawn into #app like any other screen, with body.landing hiding the app's top bar and sidebar.
// Its text is English in the code and is translated by js/i18n.js like the rest of the app, so keep every
// sentence in one text node (no markup inside a sentence) and on one line.
//
// Sections: hero with a stats row, the tour (a screen recording of the real app, in chapters), the roadmap
// path (features along a winding line that fills in as you scroll), cost, questions, and a closing sign up.
// Landing.render(root, { user }) returns a cleanup function.
const Landing = (() => {
  const I = Icons.icon;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GLOBE = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';

  // Chapters of the tour video (img/landing/tour.mp4), in seconds. tools/tour/record_tour.js prints these.
  const CHAPTERS = [
    { at: 0, title: 'Sign up', text: 'Pick a username and a password. Your account and your sets follow you to every device.' },
    { at: 10, title: 'Add your Claude key', text: 'Paste your own Claude API key into Settings once. Notely uses it to write your sets.' },
    { at: 15.5, title: 'Snap your notes', text: 'Add photos of your notes. Claude reads them and writes the cards, quizzes and topics.' },
    { at: 26.5, title: 'Follow the roadmap', text: 'Study the cards, then take the quiz. Every answer counts toward a topic.' },
    { at: 57.5, title: 'Battle and listen', text: 'Fight Notemon with your answers, then hear your notes as a lecture.' },
  ];

  // Stops along the roadmap path.
  const PATH = [
    { icon: I('cards'), title: 'Study cards', text: 'Flip through every card. The ones you mark Again come back until you know them.', more: 'Not needed takes a card out of your studying, and out of every quiz too.' },
    { icon: I('quiz'), title: 'Quizzes by topic', text: 'Multiple choice and short written answers, scored topic by topic.', more: 'Written answers forgive small typos, and you can mark yourself right when Notely is too strict.' },
    { icon: I('book'), title: 'Lessons on your mistakes', text: 'After a quiz, Claude writes a short lesson about what you actually got wrong.', more: 'Then a quiz on just those topics. The path keeps growing until every topic is at 80% or better.' },
    { icon: Icons.monster(0, 'lp-mon'), title: 'Notemon battles', text: 'Monsters named after your subject. Pick a move, answer a question and land the hit.', more: 'Chain moves into combos, save energy for a Finisher and catch all five, up to the boss.' },
    { icon: I('lecture'), title: 'Spoken lectures', text: 'Claude writes a short lecture from your set and reads it aloud while each word lights up.', more: 'Lectures come in all nine languages of the app.', listen: true },
    { icon: GLOBE, title: 'Nine languages', text: 'Menus and buttons in nine languages, in Light or Dark.', more: 'Claude writes your cards in the language of your notes.' },
    { icon: I('trophy'), title: 'Final check', text: 'Once every topic is mastered, one mixed quiz across the whole set.', more: 'Pass it and the set turns gold.' },
  ];

  const FAQ = [
    ['Do I need a Claude API key?', 'To make sets from your own notes, yes. Notely sends your photos from your browser straight to Claude with your key. Without one you can still try everything on the sample set.'],
    ['How do I get a key?', 'Sign up at console.anthropic.com, add a little credit and create an API key. Then paste it into Settings in Notely. The getting-started checklist walks you through it.'],
    ['What does it cost?', 'Notely is free. You pay Anthropic directly for what Claude uses with your key, which is usually a few cents a set.'],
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
          <h1 class="lp-title"><span>Your notes,</span> <span class="lp-accent">mastered.</span></h1>
          <p class="lp-lede">Take a photo of your notes and Claude builds you a roadmap: flash cards, quizzes, and short lessons on whatever you got wrong. It keeps going until you know every topic.</p>
          <div class="lp-cta">${mainBtn('big')}<a class="btn big secondary" href="#welcome" data-scroll="how">${I('play')} Watch the tour</a></div>
          <p class="lp-fine">Free to use with your own Claude API key.</p>
          <dl class="lp-stats">
            <div><dt>3</dt><dd>ways to study every set</dd></div>
            <div><dt>80%</dt><dd>to master a topic</dd></div>
            <div><dt>9</dt><dd>languages</dd></div>
          </dl>
        </section>

        <section class="lp-sec" id="how" aria-label="How Notely works">
          <div class="lp-wrap">
            <div class="lp-demo" id="lp-demo">
              <div class="lp-demo-text" aria-live="polite">
                <p class="lp-count"><span id="lp-n">01</span> / ${pad(CHAPTERS.length)}</p>
                <h2 id="lp-ch-title">${CHAPTERS[0].title}</h2>
                <p id="lp-ch-text">${CHAPTERS[0].text}</p>
              </div>
              <div class="lp-screen">
                <video id="lp-video" src="img/landing/tour.mp4" poster="img/landing/tour-poster.jpg" muted playsinline loop preload="metadata" width="1280" height="800" aria-label="Screen recording of Notely: signing up, adding a key, making a set from a photo, the roadmap, Notemon and a lecture"></video>
              </div>
              <div class="lp-dots" role="group" aria-label="Tour chapters">
                ${CHAPTERS.map((c, i) => `<button type="button" data-ch="${i}" aria-label="Step ${i + 1}" title="${esc(c.title)}"><i></i></button>`).join('')}
                <button type="button" class="lp-pause" id="lp-pause" aria-label="Pause the tour">${I('pause', 'lp-i-pause')}${I('play', 'lp-i-play')}</button>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="features">
          <div class="lp-wrap">
            <div class="lp-head">
              <h2>One path per set</h2>
              <p class="lp-sub">Every set you make gets its own roadmap. Here is what you meet along the way.</p>
            </div>
            <div class="lp-path" id="lp-path">
              <svg class="lp-line" id="lp-line" aria-hidden="true"><path class="lp-line-base"/><path class="lp-line-fill"/></svg>
              <ol>
                ${PATH.map((s, i) => `<li class="lp-stop ${i % 2 ? 'right' : 'left'}">
                  <span class="lp-node">${I('check')}</span>
                  <div class="lp-stop-card">
                    <span class="lp-stop-ico">${s.icon}</span>
                    <div>
                      <h3>${s.title}</h3>
                      <p>${s.text}</p>
                      <button type="button" class="lp-more" aria-expanded="false">More ${I('arrowRight')}</button>
                      <div class="lp-more-body" hidden><p>${s.more}</p>${s.listen ? `<div class="lp-listen"><button type="button" class="lp-play" id="lp-play" aria-label="Play">${I('play', 'lp-i-play')}${I('pause', 'lp-i-pause')}</button><p class="lp-said" id="lp-said" data-no-i18n translate="no">Every breath you take depends on photosynthesis.</p></div>` : ''}</div>
                    </div>
                  </div>
                </li>`).join('')}
              </ol>
              <div class="lp-goal">
                <span class="lp-node gold">${I('award')}</span>
                <h3>Mastered</h3>
                <ul class="lp-chips"><li>${I('sparkles')} XP for every step</li><li>${I('flame')} Day streak</li><li>${I('award')} Gold set</li></ul>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-sec" id="cost">
          <div class="lp-wrap">
            <div class="lp-head"><h2>Free, with your own key</h2></div>
            <div class="lp-prices">
              <div><h3>Notely</h3><p class="lp-price">Free</p><p>Every mode and every feature. No plans and no ads.</p></div>
              <div class="hl"><h3>Your Claude key</h3><p class="lp-price">A few cents a set</p><p>You pay Anthropic directly for what Claude uses. About $5 of credit covers many sets.</p></div>
              <div><h3>Sample set</h3><p class="lp-price">Free</p><p>Try the roadmap, Notemon and a lecture on a ready-made set before you add a key.</p></div>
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
            <p class="lp-sub">Start with the sample set, or snap your first page of notes.</p>
            <div class="lp-cta">${mainBtn('big', 'Sign up free')}</div>
            ${signedIn ? '' : '<p class="lp-fine">Already have an account? <a href="#login">Log in</a></p>'}
          </div>
        </section>
      </main>

      <footer class="lp-foot">
        <div class="lp-wrap lp-foot-in">
          <a class="lp-brand" href="#welcome" data-scroll="top"><img class="logo-img" src="img/logo.png" alt="" width="24" height="24"><span>Notely</span></a>
          <ul class="lp-foot-langs" translate="no">${langs.map(([c, n]) => `<li><button type="button" lang="${c}" data-lang="${c}">${esc(n)}</button></li>`).join('')}</ul>
          <p class="lp-copy">© 2026 Notely</p>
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

    stops.push(tour(root));
    const line = path(root); stops.push(line.stop);
    stops.push(listen(root));

    // "More" on each stop of the path.
    root.querySelectorAll('.lp-more').forEach(b => b.onclick = () => {
      const body = b.nextElementSibling, open = body.hidden;
      body.hidden = !open; b.setAttribute('aria-expanded', String(open)); b.classList.toggle('open', open);
      line.redraw();
    });

    window.scrollTo(0, 0);
    return () => { stops.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); document.body.classList.remove('landing'); };
  }

  // ---------- the tour: video on one side, the chapter it is in on the other ----------
  function tour(root) {
    const v = root.querySelector('#lp-video'), dots = [...root.querySelectorAll('.lp-dots [data-ch]')];
    const n = root.querySelector('#lp-n'), title = root.querySelector('#lp-ch-title'), text = root.querySelector('#lp-ch-text');
    const pause = root.querySelector('#lp-pause');
    let cur = -1;
    const show = i => {
      if (i === cur) return; cur = i;
      n.textContent = String(i + 1).padStart(2, '0');
      title.textContent = CHAPTERS[i].title; text.textContent = CHAPTERS[i].text;
      dots.forEach((d, j) => { d.classList.toggle('on', j === i); d.classList.toggle('past', j < i); });
    };
    const at = () => { let k = 0; CHAPTERS.forEach((c, i) => { if (v.currentTime + 0.05 >= c.at) k = i; }); return k; };
    const sync = () => { show(at()); pause.classList.toggle('paused', v.paused); pause.setAttribute('aria-label', v.paused ? 'Play the tour' : 'Pause the tour'); };
    dots.forEach(d => d.onclick = () => { v.currentTime = CHAPTERS[+d.dataset.ch].at; v.play().catch(() => {}); show(+d.dataset.ch); });
    const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause(); };
    pause.onclick = toggle; v.onclick = toggle;
    ['timeupdate', 'play', 'pause'].forEach(ev => v.addEventListener(ev, sync)); show(0); sync();
    // Play (muted) the first time the video is mostly on screen.
    let io = null;
    if ('IntersectionObserver' in window && !reduced()) {
      io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { v.play().catch(() => {}); io.disconnect(); } }), { threshold: 0.5 });
      io.observe(v);
    }
    return () => { if (io) io.disconnect(); v.pause(); };
  }

  // ---------- the roadmap path: a line through the stops that fills in as you scroll ----------
  function path(root) {
    const box = root.querySelector('#lp-path'), svg = root.querySelector('#lp-line');
    const base = svg.querySelector('.lp-line-base'), fill = svg.querySelector('.lp-line-fill');
    const nodes = [...box.querySelectorAll('.lp-node')], items = [...box.querySelectorAll('.lp-stop')];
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
        nodes.forEach(nd => nd.classList.add('on')); items.forEach(it => it.classList.add('on'));
        return;
      }
      const r = box.getBoundingClientRect();
      const reading = window.innerHeight * 0.62 - r.top; // how far the reading line has come into the path
      let reached = -1;
      pts.forEach(([, y], i) => { if (reading >= y) reached = i; });
      nodes.forEach((nd, i) => nd.classList.toggle('on', i <= reached));
      items.forEach((it, i) => it.classList.toggle('on', i <= reached + 1));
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

  // ---------- a lecture sample: real Kokoro clips from audio/, with the word being spoken highlighted ----------
  function listen(root) {
    const line = root.querySelector('#lp-said'), btn = root.querySelector('#lp-play');
    if (!line || !btn) return () => {};
    const audio = new Audio(); audio.preload = 'none';
    let list = null, idx = 0, playing = false, raf = 0;
    const COUNT = 4;
    async function load() {
      if (list) return list;
      list = [];
      if (typeof Lecture === 'undefined' || typeof AudioGen === 'undefined') return list;
      try {
        const [L, M] = await Promise.all([fetch('audio/sample_lecture.json').then(r => r.json()), Lecture.loadManifest()]);
        const texts = L.sections.flatMap(s => s.paragraphs.flatMap(p => Lecture.splitSentences(p))).slice(0, COUNT);
        const hashes = await Promise.all(texts.map(s => AudioGen.sha256(s)));
        list = texts.map((text, i) => ({ text, entry: M && M.sentences[hashes[i]] })).filter(s => s.entry);
      } catch (e) { /* offline: the button just does nothing */ }
      return list;
    }
    function show(i) { idx = i; line.innerHTML = list[i].text.split(/\s+/).map(w => `<span>${esc(w)}</span>`).join(' '); }
    function tick() {
      const s = list[idx], t = audio.currentTime;
      const k = s.entry.words ? s.entry.words.findIndex(([a, b]) => t >= a && t < b) : -1;
      line.querySelectorAll('span').forEach((el, j) => el.classList.toggle('now', j === k));
      if (playing) raf = requestAnimationFrame(tick);
    }
    const setUI = on => { playing = on; btn.classList.toggle('on', on); btn.setAttribute('aria-label', on ? 'Pause' : 'Play'); };
    function stop() { setUI(false); audio.pause(); cancelAnimationFrame(raf); }
    function playAt(i) {
      if (i >= list.length) { stop(); show(0); return; }
      show(i); audio.src = list[i].entry.file;
      audio.play().then(() => { setUI(true); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }).catch(stop);
    }
    audio.onended = () => { if (playing) playAt(idx + 1); };
    btn.onclick = async () => {
      await load(); if (!list.length) return;
      if (playing) return stop();
      if (audio.src && !audio.ended && audio.currentTime > 0) audio.play().then(() => { setUI(true); raf = requestAnimationFrame(tick); }).catch(stop);
      else playAt(0);
    };
    return () => { stop(); audio.removeAttribute('src'); };
  }

  return { render, CHAPTERS };
})();
