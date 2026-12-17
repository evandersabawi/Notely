// App shell: accounts, routing, Home, Your Creations, Create, Settings.
(() => {
  const app = document.getElementById('app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = Icons.icon;

  const MODELS = API.MODELS; // models for people who bring their own key (js/api.js)

  const settings = () => Object.assign({ model: API.DEFAULT_MODEL }, Store.settings.get());
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const localDay = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const rnd = n => Math.floor(Math.random() * n);

  // ---------- users / accounts (stored on this device only) ----------
  const users = () => Store.users.list();
  function currentUser() {
    if (Cloud.enabled()) return Cloud.profile();
    const id = Store.users.currentId(); return users().find(u => u.id === id) || null;
  }
  function saveUser(u) {
    if (u && u.cloud) { Cloud.saveProfile(u); return; }
    const list = users(); const i = list.findIndex(x => x.id === u.id); if (i >= 0) list[i] = u; else list.push(u); Store.users.save(list);
  }
  // Creations: local store first, then the cloud copy (without audio blobs) when signed in to a cloud account.
  // Deleted sets leave a marker behind, so a late save or a sync from another device cannot bring them back.
  const DELKEY = 'notely.deleted';
  const deletedIds = () => { try { return new Set(JSON.parse(localStorage.getItem(DELKEY) || '[]')); } catch (e) { return new Set(); } };
  const markDeleted = (id, on) => { const s = deletedIds(); if (on) s.add(id); else s.delete(id); try { localStorage.setItem(DELKEY, JSON.stringify([...s].slice(-1000))); } catch (e) { /* ignore */ } };
  // A copy held in memory for a while (the background lecture job, an open roadmap) may be older than the saved
  // one: Sync.beforeSave keeps the saved copy's newer binder/folder and progress.
  async function putC(c) { if (deletedIds().has(c.id)) return; try { Sync.beforeSave(c, await Store.get(c.id)); } catch (e) { /* save anyway */ } c.updatedAt = Date.now(); await Store.put(c); const me = Cloud.enabled() && Cloud.profile(); if (me && c.owner === me.id) Cloud.pushCreation(c); }
  async function delC(id) { markDeleted(id, true); await Store.del(id); if (Cloud.enabled() && Cloud.profile()) Cloud.deleteCreation(id); }
  // After a cloud login: merge the account's sets from the cloud into this device, and push any local ones it lacks.
  async function syncDown(p) {
    try {
      const remote = await Cloud.pullCreations();
      const ids = new Set(remote.map(r => r.id));
      const gone = deletedIds();
      let changed = false;
      for (const r of remote) {
        if (r.deleted) { markDeleted(r.id, true); if (await Store.get(r.id)) { await Store.del(r.id); changed = true; } continue; }
        if (gone.has(r.id)) { Cloud.deleteCreation(r.id); if (await Store.get(r.id)) { await Store.del(r.id); changed = true; } continue; }
        const local = await Store.get(r.id);
        if (!local) { await Store.put(Object.assign({}, r, { audioClips: {} })); changed = true; continue; }
        // Both copies exist: merge them (js/sync.js), so progress made on either device survives.
        const m = Sync.merge(local, r);
        if (!Sync.same(m, local)) {
          await Store.put(Object.assign({}, m, { audioClips: local.audioClips || {}, updatedAt: Math.max(local.updatedAt || 0, r.updatedAt || 0) }));
          changed = true;
        }
        if (!Sync.same(m, r) && local.owner === p.id) Cloud.pushCreation(await Store.get(r.id));
      }
      for (const c of await Store.all()) if (c.owner === p.id && !ids.has(c.id) && !gone.has(c.id)) Cloud.pushCreation(c);
      return changed;
    } catch (e) { toast('Could not sync your sets: ' + (e.message || e), 5000); }
  }
  // A save found newer progress in the cloud and merged it in: keep this device's copy in step.
  Cloud.onMerged(async m => {
    const local = await Store.get(m.id); if (!local || deletedIds().has(m.id)) return;
    await Store.put(Object.assign({}, m, { audioClips: local.audioClips || {}, updatedAt: Date.now() }));
  });
  function newUser(name, avatar) {
    return { id: uid(), name, avatar, createdAt: Date.now(), activeDays: [], getStarted: { done: {}, seen: [] },
      stats: { quizzes: 0, quizPctTotal: 0, quizBest: 0, cardsStudied: 0, flashRuns: 0, monstersCaught: 0, notemonWins: 0, topicsMastered: 0, xp: 0 } };
  }
  const level = xp => Math.floor(Math.sqrt(xp / 50)) + 1;
  const xpForLevel = l => (l - 1) * (l - 1) * 50;
  const avatarHTML = (u, cls = '') => Icons.avatar(u.avatar || {}, cls);
  const mine = (list, u) => list.filter(c => !c.owner || c.owner === u.id).sort((a, b) => b.createdAt - a.createdAt);

  // Record a finished game/quiz on both the creation and the user.
  async function onDone(c, r) {
    const u = currentUser(); if (!u) return;
    const s = u.stats; c.stats = c.stats || {};
    const day = localDay(); u.activeDays = u.activeDays || []; if (!u.activeDays.includes(day)) u.activeDays.push(day);
    switch (r.type) {
      case 'flash': c.stats.flashRuns = (c.stats.flashRuns || 0) + 1; s.flashRuns++; s.cardsStudied += r.cards; s.xp += r.cards * 2; break;
      case 'notemon': c.stats.notemonBest = Math.max(c.stats.notemonBest || 0, r.caught); s.monstersCaught += r.caught; if (r.won) s.notemonWins++; s.xp += r.caught * 15 + (r.won ? 50 : 0);
        // The Notemon page's collection: which species you've caught, and how often. Best hit across all battles.
        if (r.species) { s.dex = s.dex || {}; r.species.forEach(k => { s.dex[k] = (s.dex[k] || 0) + 1; }); }
        if (r.bestHit) s.notemonBestHit = Math.max(s.notemonBestHit || 0, r.bestHit);
        break;
      case 'quiz': c.stats.quizBest = Math.max(c.stats.quizBest || 0, r.pct); s.quizzes++; s.quizPctTotal += r.pct; s.quizBest = Math.max(s.quizBest, r.pct); s.xp += r.score * 10; break;
      case 'mastery': s.topicsMastered = (s.topicsMastered || 0) + r.topics; s.xp += r.topics * 30 + (r.complete ? 100 : 0); if (r.complete) c.stats.mastered = true; break;
      case 'lecture': c.stats.lectures = (c.stats.lectures || 0) + 1; s.lectures = (s.lectures || 0) + 1; s.xp += 20; break;
    }
    if (r.type === 'flash' || r.type === 'quiz') markStep(u, 'roadmap');
    if (r.type === 'notemon') markStep(u, 'notemon');
    if (r.type === 'lecture') markStep(u, 'lecture');
    await putC(c); saveUser(u); renderChrome();
  }

  // ---------- helpers ----------
  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms);
  }
  function setNav(name) { document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name)); }

  // Simple modal: resolves with the chosen value, input text, true (OK) or null (cancel).
  function modal({ title, body, options, current, okText = 'OK', onOpen, userTitle = false }) {
    return new Promise(resolve => {
      const m = document.getElementById('modal');
      m.hidden = false;
      m.innerHTML = `<div class="modal-card">
        <h3${userTitle ? ' data-no-i18n' : ''}>${esc(title)}</h3>
        ${body || ''}
        ${options ? `<div class="opt-list">${options.map(o => `<button class="opt ${o.value === current ? 'active' : ''}" data-v="${esc(o.value)}">${o.icon ? `<span class="opt-icon">${o.icon}</span>` : ''}<span><b>${esc(o.label)}</b>${o.desc ? `<small>${esc(o.desc)}</small>` : ''}</span></button>`).join('')}</div>` : ''}
        <div class="row right"><button class="btn ghost" id="m-cancel">Cancel</button>${options ? '' : `<button class="btn primary" id="m-ok">${esc(okText)}</button>`}</div>
      </div>`;
      const close = v => { m.hidden = true; m.innerHTML = ''; resolve(v); };
      m.onclick = e => { if (e.target === m) close(null); };
      m.querySelector('#m-cancel').onclick = () => close(null);
      m.querySelectorAll('.opt').forEach(b => b.onclick = () => close(b.dataset.v));
      const ok = m.querySelector('#m-ok');
      if (ok) ok.onclick = () => { const inp = m.querySelector('input.input'); close(inp ? inp.value : true); };
      const inp = m.querySelector('input.input'); if (inp) { inp.focus(); inp.select(); inp.onkeydown = e => { if (e.key === 'Enter') ok.click(); }; }
      if (onOpen) onOpen(m, close);
    });
  }

  // Avatar picker (one of the three profile pictures). Resolves with {kind} or null.
  function pickAvatar(current) {
    let kind = (current?.kind ?? 0) % Icons.KINDS.length;
    return modal({
      title: 'Choose your avatar', okText: 'Save',
      body: `<div class="avatar-preview" id="av-prev">${Icons.avatar({ kind }, 'xl')}</div>
        <div class="kind-grid">${Icons.KINDS.map((k, i) => `<button type="button" class="kind-pick ${i === kind ? 'active' : ''}" data-k="${i}" title="${esc(k.name)}">${Icons.avatar({ kind: i }, 'lg')}<small>${esc(k.name)}</small></button>`).join('')}</div>`,
      onOpen(m) {
        const refresh = () => {
          m.querySelector('#av-prev').innerHTML = Icons.avatar({ kind }, 'xl');
          m.querySelectorAll('.kind-pick').forEach(b => b.classList.toggle('active', +b.dataset.k === kind));
        };
        m.querySelectorAll('.kind-pick').forEach(b => b.onclick = () => { kind = +b.dataset.k; refresh(); });
      },
    }).then(v => v ? { kind } : null);
  }

  // ---------- chrome: top bar + sidebar ----------
  const sidebar = document.getElementById('sidebar'), backdrop = document.getElementById('backdrop');
  function openDrawer(open) { sidebar.classList.toggle('open', open); backdrop.hidden = !open; }
  document.getElementById('menuBtn').onclick = () => openDrawer(!sidebar.classList.contains('open'));
  backdrop.onclick = () => openDrawer(false);
  sidebar.addEventListener('click', e => { if (e.target.closest('a')) openDrawer(false); });

  function renderChrome() {
    const u = currentUser();
    const top = document.getElementById('topRight');
    document.body.classList.toggle('logged-out', !u);
    document.querySelector('.topbar .brand').setAttribute('href', u ? '#home' : '#welcome');
    if (!u) {
      top.innerHTML = `${Install.button('ghost top-install')}<a class="btn ghost" href="#login" id="top-login">Log in</a><a class="btn primary" href="#signup">Sign up</a>`;
      top.querySelector('#top-login').onclick = () => { loginTarget = null; };
      document.getElementById('sideUser').innerHTML = '';
      document.getElementById('sideStart').innerHTML = '';
      return;
    }
    top.innerHTML = `${Install.button('ghost top-install')}<details class="menu user-menu"><summary class="user-chip">${avatarHTML(u, 'sm')}<span>${esc(u.name)}</span>${I('chevronDown', 'chev')}</summary>
      <div class="menu-list">
        <a href="#home">${I('user')} My profile</a>
        <a href="#settings">${I('settings')} Account settings</a>
        <button id="switch-acc">${I('switch')} Switch account</button>
        <button id="logout" class="danger">${I('logout')} Log out</button>
      </div></details>`;
    const menu = top.querySelector('details');
    menu.querySelectorAll('a').forEach(a => a.onclick = () => { menu.open = false; });
    top.querySelector('#logout').onclick = () => { menu.open = false; logout(false); };
    top.querySelector('#switch-acc').onclick = () => { menu.open = false; logout(true); };
    syncSteps(u);
    sideStartHTML(u);
    // A small spinner and count on Create while sets are being made in the background.
    const nav = document.querySelector('[data-nav="create"]');
    if (nav) {
      const n = myJobs().filter(j => j.state === 'running').length;
      let b = nav.querySelector('.nav-jobs');
      if (n && !b) { b = document.createElement('span'); b.className = 'nav-jobs'; nav.appendChild(b); }
      if (b) { if (n) { b.innerHTML = `<span class="spinner"></span>${n}`; b.title = 'Sets being made'; } else b.remove(); }
    }
    const xp = u.stats.xp, lv = level(xp);
    document.getElementById('sideUser').innerHTML = `<a href="#home" class="side-user-link">${avatarHTML(u, 'md')}<div><b>${esc(u.name)}</b><small>Level ${lv} · ${xp} XP</small></div></a>`;
  }
  document.addEventListener('click', e => { document.querySelectorAll('details.user-menu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });

  async function logout(switching) {
    const u = currentUser(); if (!u) return;
    if (!switching) {
      const v = await modal({ title: `Log out of ${u.name}?`, okText: 'Log out', body: '<p>Your progress is saved on this device. You will need your password to log back in.</p>' });
      if (!v) return;
    }
    if (Cloud.enabled()) await Cloud.signOut();
    Store.users.setCurrent(null);
    loginTarget = null;
    toast(switching ? 'Choose an account to continue' : `Logged out. See you soon, ${u.name}.`);
    location.hash = '#login'; route();
  }

  // ---------- router ----------
  let cleanup = null;
  let battleFrom = 'creations'; // where a Notemon battle's Back button leads: the Notemon page, Home or Your creations
  function route() {
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    const [path, id, sub] = location.hash.replace(/^#\/?/, '').split('/');
    if (path !== 'create') clearDoneJobs();
    window.scrollTo(0, 0);
    openDrawer(false);
    delete document.body.dataset.auth;
    renderChrome();
    const u = currentUser();
    // The landing page: the site's root for signed-out visitors, and #welcome for anyone.
    if (path === 'welcome' || (!u && !path)) {
      setNav('');
      cleanup = Landing.render(app, { user: u });
      return;
    }
    if (!u) {
      setNav('');
      return renderAuth(path === 'signup' ? 'signup' : 'login');
    }
    switch (path) {
      case 'login': return renderAuth('login');
      case 'signup': return renderAuth('signup');
      case 'creations': setNav('creations'); battleFrom = 'creations'; return renderCreations(id, sub);
      case 'create': setNav('create'); return renderCreate();
      case 'settings': setNav('settings'); renderSettings(); if (id === 'key') focusKey(); return;
      case 'roadmap': setNav(''); return renderPlay(id, 'roadmap', sub);
      case 'notemon': setNav('notemon'); if (!id) { battleFrom = 'notemon'; return renderNotemonHub(); } return renderPlay(id, 'notemon');
      case 'lecture': setNav(''); return renderPlay(id, 'lecture');
      // Links from before the roadmap: Study opened the set's game mode, Quiz the quiz. Both lead to the roadmap now.
      case 'study': return studyLink(id);
      case 'quiz': location.replace(`#roadmap/${id}`); return;
      default: setNav('home'); battleFrom = 'home'; return renderHome(id === 'start');
    }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('appinstalled', () => toast('Notely is installed. Open it from your desktop, Start menu or home screen.', 4500));
  async function studyLink(id) { const c = await Store.get(id); location.replace(`#${c && c.mode === 'notemon' ? 'notemon' : 'roadmap'}/${id}`); }

  // ---------- auth helpers (local accounts, passwords stored as salted PBKDF2 hashes) ----------
  const enc = s => new TextEncoder().encode(s);
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const Auth = {
    salt() { const a = new Uint8Array(16); crypto.getRandomValues(a); return hex(a); },
    async hash(secret, salt) {
      if (crypto.subtle) {
        const key = await crypto.subtle.importKey('raw', enc(secret), 'PBKDF2', false, ['deriveBits']);
        return 'pbkdf2:' + hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc(salt), iterations: 100000 }, key, 256));
      }
      // Fallback for insecure contexts (file://) where Web Crypto is unavailable.
      let h = 0x811c9dc5; const s = salt + ':' + secret;
      for (let r = 0; r < 20000; r++) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      return 'fnv:' + h.toString(16);
    },
    async setPassword(u, pw) { u.salt = this.salt(); u.passHash = await this.hash(pw, u.salt); u.passwordChangedAt = Date.now(); },
    async verify(u, pw) { return !!u.passHash && (await this.hash(pw, u.salt)) === u.passHash; },
    async setRecovery(u, q, a) { u.recoveryQ = q; u.recoverySalt = this.salt(); u.recoveryHash = await this.hash(a.trim().toLowerCase(), u.recoverySalt); },
    async checkRecovery(u, a) { return !!u.recoveryHash && (await this.hash(a.trim().toLowerCase(), u.recoverySalt)) === u.recoveryHash; },
    strength(pw) {
      if (!pw) return 0; if (pw.length < 8) return 1;
      let s = 1; if (pw.length >= 12) s++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^\w\s]/.test(pw)) s++;
      return Math.min(4, s);
    },
  };
  const STRENGTH = ['', 'Too short', 'Weak', 'Good', 'Strong'];
  const QUESTIONS = ['What was the name of your first pet?', 'What street did you grow up on?', 'What was your first school called?', 'What is your favourite food?', 'What city were you born in?', 'What is your favourite teacher\'s last name?'];
  const MAX_ATTEMPTS = 5, LOCK_MS = 30000;
  const attempts = {}; // in-memory lockout per account: id -> { n, until }
  let loginTarget = null; // account chosen on the login screen

  function relTime(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60); if (h < 24) return h + ' hour' + (h === 1 ? '' : 's') + ' ago';
    const d = Math.round(h / 24); if (d < 30) return d + ' day' + (d === 1 ? '' : 's') + ' ago';
    return new Date(ts).toLocaleDateString();
  }
  const pwField = (id, label, extra = '') => `<label class="field"><span>${label}</span><div class="pw-wrap"><input class="input" id="${id}" type="password" autocomplete="${id === 'pw' || id === 'cur' ? 'current-password' : 'new-password'}" ${extra}><button type="button" class="pw-eye" data-eye="${id}" aria-label="Show password">${I('eye')}${I('eyeOff')}</button></div></label>`;
  const strengthHTML = id => `<div class="strength" id="${id}" data-level="0"><i></i><span></span></div>`;
  const questionHTML = (id, current) => `<label class="field"><span>Security question <small>(used to reset a forgotten password)</small></span><select class="input" id="${id}">${QUESTIONS.map(q => `<option ${q === current ? 'selected' : ''}>${esc(q)}</option>`).join('')}</select></label>`;
  function wireEyes(root) { root.querySelectorAll('[data-eye]').forEach(b => b.onclick = () => { const i = root.querySelector('#' + b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; b.classList.toggle('on', i.type === 'text'); i.focus(); }); }
  function wireStrength(input, meter) { const upd = () => { const s = Auth.strength(input.value); meter.dataset.level = s; meter.querySelector('span').textContent = STRENGTH[s]; }; input.addEventListener('input', upd); upd(); }
  function showErr(root, text) {
    const err = root.querySelector('.error'); err.hidden = false; err.textContent = text;
    const card = root.querySelector('.auth-card, .modal-card'); if (card) { card.classList.add('shake'); setTimeout(() => card.classList.remove('shake'), 400); }
  }
  function checkPasswords(root, newId, confId) {
    const n = root.querySelector('#' + newId).value;
    if (n.length < 8) return 'Password needs at least 8 characters.';
    if (n !== root.querySelector('#' + confId).value) return 'Passwords do not match.';
    return null;
  }
  function locked(u) { const a = attempts[u.id]; return a && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0; }
  function failAttempt(u) {
    const a = attempts[u.id] || (attempts[u.id] = { n: 0, until: 0 });
    a.n++;
    if (a.n >= MAX_ATTEMPTS) { a.until = Date.now() + LOCK_MS; a.n = 0; return `Too many wrong attempts. Locked for ${LOCK_MS / 1000} seconds.`; }
    const left = MAX_ATTEMPTS - a.n;
    return `Wrong password. ${left} attempt${left === 1 ? '' : 's'} left.`;
  }
  function finishLogin(u, stay, msg) {
    u.lastLogin = Date.now(); saveUser(u); delete attempts[u.id];
    Store.users.setCurrent(u.id, stay); loginTarget = null;
    toast(msg || `Welcome back, ${u.name}.`); location.hash = '#home'; route();
  }
  // ---------- removing a device-only account without its password ----------
  // For a forgotten password: the account and its sets live only in this browser, so whoever uses the browser can
  // already reach (or clear) them, and the password protects nothing extra here. Cloud accounts never get this option.
  const accountRow = (u, button) => u.cloud ? button
    : `<div class="account-row">${button}<button type="button" class="icon-btn account-rm" data-rm="${u.id}" title="Remove from this device" aria-label="Remove from this device">${I('trash')}</button></div>`;
  function wireRemove(root, redraw) {
    root.querySelectorAll('[data-rm]').forEach(b => b.onclick = async e => {
      e.preventDefault(); e.stopPropagation();
      if (await removeDeviceAccount(users().find(u => u.id === b.dataset.rm))) redraw();
    });
  }
  async function removeDeviceAccount(u) {
    if (!u || u.cloud) return false;
    const sets = (await Store.all()).filter(c => c.owner === u.id);
    const n = sets.length;
    const what = n === 0 ? 'This deletes the account and its stats from this browser. It has no study sets here.'
      : n === 1 ? 'This deletes the account, its stats and its 1 study set from this browser:'
      : `This deletes the account, its stats and its ${n} study sets from this browser:`;
    const shown = sets.slice(0, 6);
    const ok = await modal({ title: `Remove ${u.name} from this device?`, okText: 'Remove',
      body: `<p>${what}</p>${n ? `<ul class="rm-sets">${shown.map(c => `<li data-no-i18n>${esc(c.name)}</li>`).join('')}${n > shown.length ? `<li>and ${n - shown.length} more</li>` : ''}</ul>` : ''}
        <p class="hint">No password needed. This cannot be undone, so only do it if nobody needs this account.</p>`,
      onOpen(m) { const b = m.querySelector('#m-ok'); b.className = 'btn bad'; b.innerHTML = `${I('trash')} Remove`; } });
    if (!ok) return false;
    for (const c of sets) { markDeleted(c.id, true); await Store.del(c.id); }
    Store.users.save(users().filter(x => x.id !== u.id));
    if (Store.users.currentId() === u.id) Store.users.setCurrent(null);
    if (loginTarget === u.id) loginTarget = null;
    delete attempts[u.id];
    toast(`${u.name} was removed from this device.`);
    return true;
  }
  const authShell = inner => `<section class="auth"><div class="auth-card">${inner}</div></section>`;

  // ---------- auth screens ----------
  function renderAuth(kind) {
    setNav('');
    document.body.dataset.auth = kind === 'signup' ? 'signup' : 'login'; // phones hide the top-bar button for this page
    if (Cloud.enabled()) return kind === 'signup' ? renderCloudSignup() : kind === 'reset' ? renderCloudReset() : renderCloudLogin();
    const list = users();
    if (kind === 'signup') return renderSignup(list);
    if (!list.length) return renderLocalEmpty();
    const target = list.find(u => u.id === loginTarget);
    if (kind === 'reset' && target) return renderReset(target);
    if (target) return target.passHash ? renderPassword(target) : renderFinishSetup(target);
    app.innerHTML = authShell(`
      <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
      <h1>Welcome back</h1>
      <p class="hint">Choose your account to log in.</p>
      <div class="account-list">${list.map(u => accountRow(u, `<button class="account" data-id="${u.id}">${avatarHTML(u, 'md')}<span><b>${esc(u.name)}</b><small>Level ${level(u.stats.xp)} · ${u.stats.xp} XP${u.lastLogin ? ' · last login ' + relTime(u.lastLogin) : ''}</small></span>${I('chevronRight', 'chev')}</button>`)).join('')}</div>
      <p class="hint">New here? <a href="#signup">Create an account</a></p>`);
    app.querySelectorAll('.account').forEach(b => b.onclick = () => { loginTarget = b.dataset.id; renderAuth('login'); });
    wireRemove(app, () => renderAuth('login'));
  }

  function renderPassword(u) {
    app.innerHTML = authShell(`
      ${avatarHTML(u, 'xl')}
      <h1>Hi, ${esc(u.name)}</h1>
      <p class="hint">Enter your password to continue.</p>
      <form class="auth-form" id="f">
        ${pwField('pw', 'Password')}
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">${I('lock')} Log in</button>
      </form>
      <p class="hint"><a href="#" id="forgot">Forgot password?</a> · <a href="#" id="switch">Not you? Choose another account</a></p>`);
    wireEyes(app);
    const pw = app.querySelector('#pw'); pw.focus();
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const secs = locked(u); if (secs) return showErr(app, `Too many attempts. Try again in ${secs}s.`);
      if (!pw.value) return showErr(app, 'Enter your password.');
      if (!(await Auth.verify(u, pw.value))) { pw.value = ''; return showErr(app, failAttempt(u)); }
      finishLogin(u, app.querySelector('#stay').checked);
    };
    app.querySelector('#forgot').onclick = e => { e.preventDefault(); renderAuth('reset'); };
    app.querySelector('#switch').onclick = e => { e.preventDefault(); loginTarget = null; renderAuth('login'); };
  }

  function renderReset(u) {
    if (!u.recoveryQ) {
      app.innerHTML = authShell(`${avatarHTML(u, 'xl')}<h1>Can't reset password</h1>
        <p class="hint">This account has no security question, so the password can't be reset. If you have a backup export, delete this account and import it again.</p>
        <p class="hint"><a href="#" id="back">Back to log in</a></p>`);
      app.querySelector('#back').onclick = e => { e.preventDefault(); renderAuth('login'); };
      return;
    }
    app.innerHTML = authShell(`
      ${avatarHTML(u, 'xl')}
      <h1>Reset password</h1>
      <p class="hint">Answer your security question to choose a new password.</p>
      <form class="auth-form" id="f">
        <label class="field"><span>${esc(u.recoveryQ)}</span><input class="input" id="ans" autocomplete="off"></label>
        ${pwField('new', 'New password')}${strengthHTML('str')}
        ${pwField('conf', 'Confirm new password')}
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">Reset password</button>
      </form>
      <p class="hint"><a href="#" id="back">Back to log in</a></p>`);
    wireEyes(app); wireStrength(app.querySelector('#new'), app.querySelector('#str'));
    app.querySelector('#ans').focus();
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const secs = locked(u); if (secs) return showErr(app, `Too many attempts. Try again in ${secs}s.`);
      if (!(await Auth.checkRecovery(u, app.querySelector('#ans').value))) return showErr(app, failAttempt(u).replace('Wrong password', 'Wrong answer'));
      const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
      await Auth.setPassword(u, app.querySelector('#new').value); saveUser(u); delete attempts[u.id];
      toast('Password reset. Log in with your new password.');
      renderAuth('login');
    };
    app.querySelector('#back').onclick = e => { e.preventDefault(); renderAuth('login'); };
  }

  // Accounts created before passwords existed: set one up on first login.
  function renderFinishSetup(u) {
    app.innerHTML = authShell(`
      ${avatarHTML(u, 'xl')}
      <h1>Finish setting up, ${esc(u.name)}</h1>
      <p class="hint">Your account was created without a password. Add one to keep your progress safe.</p>
      <form class="auth-form" id="f">
        ${pwField('new', 'Password')}${strengthHTML('str')}
        ${pwField('conf', 'Confirm password')}
        ${questionHTML('q')}
        <label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">Save and log in</button>
      </form>
      <p class="hint"><a href="#" id="switch">Not you? Choose another account</a></p>`);
    wireEyes(app); wireStrength(app.querySelector('#new'), app.querySelector('#str'));
    app.querySelector('#new').focus();
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
      const ans = app.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(app, 'Answer your security question (at least 2 characters).');
      await Auth.setPassword(u, app.querySelector('#new').value);
      await Auth.setRecovery(u, app.querySelector('#q').value, ans);
      finishLogin(u, app.querySelector('#stay').checked, `All set. Welcome back, ${u.name}.`);
    };
    app.querySelector('#switch').onclick = e => { e.preventDefault(); loginTarget = null; renderAuth('login'); };
  }

  function renderSignup(list) {
    let avatar = { kind: rnd(Icons.KINDS.length) }, picked = false;
    app.innerHTML = authShell(`
      <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
      <h1>Create your account</h1>
      <p class="hint">Your account lives on this device. Nothing is sent to a server.</p>
      <button type="button" class="avatar-btn" id="pick"><span id="av">${Icons.avatar(avatar, 'xl')}</span><small>Tap to change avatar</small></button>
      <form class="auth-form" id="f">
        <label class="field"><span>Username</span><input class="input" id="uname" placeholder="2–24 letters, numbers, . _ -" maxlength="24" autocomplete="username"></label>
        ${pwField('new', 'Password')}${strengthHTML('str')}
        ${pwField('conf', 'Confirm password')}
        ${questionHTML('q')}
        <label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">Create account</button>
      </form>
      ${list.length ? '<p class="hint">Already have an account? <a href="#login" id="to-login">Log in</a></p>' : ''}`);
    wireEyes(app); wireStrength(app.querySelector('#new'), app.querySelector('#str'));
    const nameEl = app.querySelector('#uname'); nameEl.focus();
    app.querySelector('#pick').onclick = async () => { const a = await pickAvatar(avatar); if (a) { avatar = a; picked = true; app.querySelector('#av').innerHTML = Icons.avatar(avatar, 'xl'); } };
    const toLogin = app.querySelector('#to-login'); if (toLogin) toLogin.onclick = () => { loginTarget = null; };
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const name = nameEl.value.trim();
      if (!/^[\w.-]{2,24}$/.test(name)) return showErr(app, 'Username must be 2–24 characters: letters, numbers, dots, dashes or underscores.');
      if (list.some(u => u.name.toLowerCase() === name.toLowerCase())) return showErr(app, 'That username is already taken on this device.');
      const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
      const ans = app.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(app, 'Answer your security question (at least 2 characters).');
      const u = newUser(name, avatar);
      if (picked) markStep(u, 'avatar');
      await Auth.setPassword(u, app.querySelector('#new').value);
      await Auth.setRecovery(u, app.querySelector('#q').value, ans);
      finishLogin(u, app.querySelector('#stay').checked, `Welcome to Notely, ${u.name}.`);
    };
  }

  // ---------- cloud accounts (Firebase, username based) ----------
  function renderCloudLogin() {
    app.innerHTML = authShell(`
      <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
      <h1>Welcome back</h1>
      <p class="hint">Log in with your username (or email) and password. Your account works on every device.</p>
      <form class="auth-form" id="f">
        <label class="field"><span>Username or email</span><input class="input" id="login" autocomplete="username" maxlength="80"></label>
        ${pwField('pw', 'Password')}
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">${I('lock')} Log in</button>
      </form>
      <p class="hint"><a href="#" id="forgot">Forgot password?</a> · New here? <a href="#signup">Create an account</a></p>
      ${localPending().length ? `<div class="migrate-box"><b>Accounts on this device from before cloud accounts existed</b><p class="hint">They only exist in this browser. Move one to the cloud to keep its name, stats and sets and use it anywhere.</p>
        <div class="account-list">${localPending().map(u => accountRow(u, `<button class="account" data-mig="${u.id}">${avatarHTML(u, 'md')}<span><b>${esc(u.name)}</b><small>Level ${level(u.stats.xp)} · ${u.stats.xp} XP · device only</small></span>${I('chevronRight', 'chev')}</button>`)).join('')}</div></div>` : ''}`);
    wireEyes(app); app.querySelector('#login').focus();
    app.querySelectorAll('[data-mig]').forEach(b => b.onclick = () => renderMigrateLocal(users().find(u => u.id === b.dataset.mig)));
    wireRemove(app, () => { const typed = app.querySelector('#login').value; renderCloudLogin(); app.querySelector('#login').value = typed; });
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const login = app.querySelector('#login').value.trim(), pw = app.querySelector('#pw').value;
      if (!login) return showErr(app, 'Enter your username.');
      if (!pw) return showErr(app, 'Enter your password.');
      const btn = app.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Logging in…';
      try {
        const p = await Cloud.signIn({ login, password: pw, stay: app.querySelector('#stay').checked });
        toast('Syncing your sets…', 3000); await syncDown(p);
        toast(p.recoveryQ ? `Welcome back, ${p.name}.` : `Welcome back, ${p.name}. Set a security question in Settings so you can reset your password.`, p.recoveryQ ? 2600 : 7000);
        location.hash = '#home'; route();
      } catch (err) { btn.disabled = false; btn.innerHTML = `${I('lock')} Log in`; showErr(app, err.message); }
    };
    app.querySelector('#forgot').onclick = e => { e.preventDefault(); renderCloudReset(app.querySelector('#login').value.trim()); };
  }

  function renderCloudSignup() {
    let avatar = { kind: rnd(Icons.KINDS.length) }, picked = false;
    app.innerHTML = authShell(`
      <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
      <h1>Create your account</h1>
      <p class="hint">One account for all your devices. Your security question resets a forgotten password.</p>
      <button type="button" class="avatar-btn" id="pick"><span id="av">${Icons.avatar(avatar, 'xl')}</span><small>Tap to change avatar</small></button>
      <form class="auth-form" id="f">
        <label class="field"><span>Username</span><input class="input" id="uname" placeholder="2–24 letters, numbers, . _ -" maxlength="24" autocomplete="username"></label>
        ${pwField('new', 'Password')}${strengthHTML('str')}
        ${pwField('conf', 'Confirm password')}
        ${questionHTML('q')}
        <label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">Create account</button>
      </form>
      <p class="hint">Already have an account? <a href="#login">Log in</a></p>`);
    wireEyes(app); wireStrength(app.querySelector('#new'), app.querySelector('#str'));
    app.querySelector('#uname').focus();
    app.querySelector('#pick').onclick = async () => { const a = await pickAvatar(avatar); if (a) { avatar = a; picked = true; app.querySelector('#av').innerHTML = Icons.avatar(avatar, 'xl'); } };
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const name = app.querySelector('#uname').value.trim();
      if (!/^[\w.-]{2,24}$/.test(name)) return showErr(app, 'Username must be 2–24 characters: letters, numbers, dots, dashes or underscores.');
      const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
      const ans = app.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(app, 'Answer your security question (at least 2 characters).');
      const btn = app.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Creating…';
      try {
        const fresh = (n, a) => { const x = newUser(n, a); if (picked) markStep(x, 'avatar'); return x; };
        const p = await Cloud.signUp({ username: name, email: '', password: app.querySelector('#new').value, avatar, securityQ: app.querySelector('#q').value, securityA: ans, stay: app.querySelector('#stay').checked, newUser: fresh });
        toast(`Welcome to Notely, ${p.name}.`); location.hash = '#home'; route();
      } catch (err) { btn.disabled = false; btn.innerHTML = 'Create account'; showErr(app, err.message); }
    };
  }

  function renderCloudReset(prefill = '') {
    let info = null, username = prefill;
    const draw = () => {
      app.innerHTML = authShell(`
        <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
        <h1>Reset password</h1>
        <p class="hint">${info ? (info.question ? 'Answer your security question to choose a new password.' : 'This account has no security question.') : 'Enter your username to continue.'}</p>
        <form class="auth-form" id="f">
          <label class="field"><span>Username</span><input class="input" id="uname" value="${esc(username)}" autocomplete="username" ${info ? 'readonly' : ''}></label>
          ${info && info.question ? `<label class="field"><span>${esc(info.question)}</span><input class="input" id="ans" autocomplete="off"></label>${pwField('new', 'New password')}${strengthHTML('str')}${pwField('conf', 'Confirm new password')}` : ''}
          <div class="error" hidden></div>
          ${info && info.question ? `<button class="btn primary big wide" type="submit">Reset password</button>` : info ? '' : `<button class="btn primary big wide" type="submit">Continue</button>`}
        </form>
        ${info && info.realEmail ? `<p class="hint">Or <a href="#" id="mail">email a reset link to ${esc(info.email)}</a></p>` : ''}
        <p class="hint"><a href="#" id="back">Back to log in</a></p>`);
      wireEyes(app); if (info && info.question) wireStrength(app.querySelector('#new'), app.querySelector('#str'));
      (info && info.question ? app.querySelector('#ans') : app.querySelector('#uname')).focus();
      app.querySelector('#back').onclick = e => { e.preventDefault(); renderCloudLogin(); };
      const mail = app.querySelector('#mail'); if (mail) mail.onclick = async e => { e.preventDefault(); try { await Cloud.resetByEmail(username); toast('Reset email sent. Check your inbox (and spam).', 6000); renderCloudLogin(); } catch (err) { showErr(app, err.message); } };
      app.querySelector('#f').onsubmit = async e => {
        e.preventDefault();
        username = app.querySelector('#uname').value.trim();
        if (!username) return showErr(app, 'Enter your username.');
        try {
          if (!info) { info = await Cloud.recoveryInfo(username); return draw(); }
          const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
          const btn = app.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Resetting…';
          const p = await Cloud.resetByAnswer({ username, answer: app.querySelector('#ans').value, newPassword: app.querySelector('#new').value, stay: true });
          if (p) { await syncDown(p); toast('Password reset. You are logged in.'); location.hash = '#home'; route(); }
          else { toast('Password reset. Log in with your new password.'); renderCloudLogin(); }
        } catch (err) { const btn = app.querySelector('button[type=submit]'); if (btn) { btn.disabled = false; btn.innerHTML = info ? 'Reset password' : 'Continue'; } showErr(app, err.message); }
      };
    };
    draw();
  }

  // Device-only accounts that have not been moved to the cloud yet.
  function localPending() { return users().filter(u => !u.cloud && !u.migratedTo); }

  // Move a device-only account into the cloud: same username, avatar, stats and sets.
  function renderMigrateLocal(lu) {
    if (!lu) return renderCloudLogin();
    app.innerHTML = authShell(`
      ${avatarHTML(lu, 'xl')}
      <h1>Move ${esc(lu.name)} to the cloud</h1>
      <p class="hint">Confirm this account's password, then choose the details for the cloud account. Your level, stats and study sets come along.</p>
      <form class="auth-form" id="f">
        ${pwField('pw', `Current password for ${esc(lu.name)}`)}
        <label class="field"><span>Username</span><input class="input" id="uname" value="${esc(lu.name)}" maxlength="24" autocomplete="username"></label>
        ${pwField('new', 'Cloud password')}${strengthHTML('str')}
        ${pwField('conf', 'Confirm cloud password')}
        ${questionHTML('q', lu.recoveryQ)}
        <label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>
        <label class="check"><input type="checkbox" id="stay" checked> Stay signed in on this device</label>
        <div class="error" hidden></div>
        <button class="btn primary big wide" type="submit">Move to cloud</button>
      </form>
      <p class="hint"><a href="#" id="back">Back to log in</a></p>`);
    wireEyes(app); wireStrength(app.querySelector('#new'), app.querySelector('#str'));
    app.querySelector('#pw').focus();
    app.querySelector('#back').onclick = e => { e.preventDefault(); renderCloudLogin(); };
    app.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      if (lu.passHash && !(await Auth.verify(lu, app.querySelector('#pw').value))) return showErr(app, `Wrong password for ${lu.name}.`);
      const name = app.querySelector('#uname').value.trim();
      if (!/^[\w.-]{2,24}$/.test(name)) return showErr(app, 'Username must be 2–24 characters: letters, numbers, dots, dashes or underscores.');
      const bad = checkPasswords(app, 'new', 'conf'); if (bad) return showErr(app, bad);
      const ans = app.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(app, 'Answer your security question (at least 2 characters).');
      const btn = app.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Moving…';
      try {
        const p = await Cloud.signUp({ username: name, email: '', password: app.querySelector('#new').value, avatar: lu.avatar, securityQ: app.querySelector('#q').value, securityA: ans, stay: app.querySelector('#stay').checked, newUser });
        delete p.getStarted; // an existing account moving to the cloud, not a new one: no getting-started checklist
        p.stats = Object.assign({}, p.stats, lu.stats || {}); p.activeDays = (lu.activeDays || []).slice(); p.createdAt = lu.createdAt || p.createdAt;
        await Cloud.saveProfile(p, true);
        for (const c of await Store.all()) if (c.owner === lu.id) { c.owner = p.id; c.updatedAt = Date.now(); await Store.put(c); try { await Cloud.pushNow(c); } catch (err) { toast('Could not upload ' + c.name + ': ' + err.message); } }
        lu.migratedTo = p.id; saveUser(lu);
        toast(`${p.name} is now a cloud account. Log in anywhere with it.`, 5000); location.hash = '#home'; route();
      } catch (err) { btn.disabled = false; btn.innerHTML = 'Move to cloud'; showErr(app, err.message); }
    };
  }

  // ---------- cloud account settings ----------
  function cloudChangePasswordFlow(u) {
    return modal({
      title: 'Change password', okText: 'Save',
      body: `${pwField('cur', 'Current password')}${pwField('new', 'New password')}${strengthHTML('str')}${pwField('conf', 'Confirm new password')}${u.recoveryQ ? `<label class="field"><span>${esc(u.recoveryQ)} <small>(keeps password recovery working)</small></span><input class="input" id="ans" autocomplete="off"></label>` : ''}<div class="error" hidden></div>`,
      onOpen(m, close) {
        wireEyes(m); wireStrength(m.querySelector('#new'), m.querySelector('#str'));
        const ok = m.querySelector('#m-ok');
        ok.onclick = async () => {
          const bad = checkPasswords(m, 'new', 'conf'); if (bad) return showErr(m, bad);
          const ans = m.querySelector('#ans'); if (ans && ans.value.trim().length < 2) return showErr(m, 'Answer your security question.');
          ok.disabled = true;
          try { await Cloud.changePassword(m.querySelector('#cur').value, m.querySelector('#new').value, ans ? ans.value : ''); close(true); } catch (err) { ok.disabled = false; showErr(m, err.message); }
        };
      },
    });
  }
  function cloudQuestionFlow(u) {
    return modal({
      title: 'Security question', okText: 'Save',
      body: `${questionHTML('q', u.recoveryQ)}<label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>${pwField('cur', 'Confirm with your password')}<div class="error" hidden></div>`,
      onOpen(m, close) {
        wireEyes(m);
        const ok = m.querySelector('#m-ok');
        ok.onclick = async () => {
          const ans = m.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(m, 'Enter an answer (at least 2 characters).');
          ok.disabled = true;
          try { await Cloud.setSecurityQuestion(m.querySelector('#cur').value, m.querySelector('#q').value, ans); close(true); } catch (err) { ok.disabled = false; showErr(m, err.message); }
        };
      },
    });
  }
  // Local mode on a device that has no accounts: explain, offer import, or create.
  function renderLocalEmpty() {
    app.innerHTML = authShell(`
      <div class="auth-logo"><img class="logo-img" src="img/logo.png" alt="" width="56" height="56"></div>
      <h1>No accounts on this device yet</h1>
      <p class="hint">Accounts are stored on the device where they were made. Bring yours over from the other device, or create a new one here.</p>
      <label class="btn secondary big wide">${I('upload')} Import my account file <input type="file" id="imp" accept="application/json" hidden></label>
      <p class="hint">On your other device: Settings → Your data → <b>Export account</b>. The file holds your profile, password (hashed) and study sets.</p>
      <a class="btn primary big wide" href="#signup">Create a new account</a>`);
    app.querySelector('#imp').onchange = async e => {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        const cur = users(); let nu = 0, nc = 0;
        for (const iu of (data.users || [])) if (iu && iu.id && !cur.some(x => x.id === iu.id)) { cur.push(iu); nu++; }
        Store.users.save(cur);
        for (const c of (data.creations || [])) if (c && c.id && Array.isArray(c.cards)) { markDeleted(c.id, false); await Store.put(c); nc++; }
        toast(`Imported ${nu} account${nu === 1 ? '' : 's'} and ${nc} set${nc === 1 ? '' : 's'}. Log in with your password.`, 5000);
        loginTarget = null; renderAuth('login');
      } catch (err) { toast('Import failed: ' + err.message); }
    };
  }
  function exportAccount(u) {
    Store.all().then(all => {
      const blob = new Blob([JSON.stringify({ notely: 2, users: [u], creations: mine(all, u).map(c => { const { audioClips, ...rest } = c; return rest; }) })], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `notely-account-${u.name}.json`; a.click();
      toast('Account file downloaded. Import it on the other device from the log-in screen.', 5000);
    });
  }

  // ---------- account management (used from Settings) ----------
  function changePasswordFlow(u) {
    return modal({
      title: 'Change password', okText: 'Save',
      body: `${pwField('cur', 'Current password')}${pwField('new', 'New password')}${strengthHTML('str')}${pwField('conf', 'Confirm new password')}<div class="error" hidden></div>`,
      onOpen(m, close) {
        wireEyes(m); wireStrength(m.querySelector('#new'), m.querySelector('#str'));
        const ok = m.querySelector('#m-ok');
        ok.onclick = async () => {
          if (!(await Auth.verify(u, m.querySelector('#cur').value))) return showErr(m, 'Current password is wrong.');
          const bad = checkPasswords(m, 'new', 'conf'); if (bad) return showErr(m, bad);
          await Auth.setPassword(u, m.querySelector('#new').value); saveUser(u); close(true);
        };
        m.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') ok.click(); });
      },
    });
  }
  function securityQuestionFlow(u) {
    return modal({
      title: 'Security question', okText: 'Save',
      body: `${questionHTML('q', u.recoveryQ)}<label class="field"><span>Answer</span><input class="input" id="ans" autocomplete="off" maxlength="60"></label>${pwField('cur', 'Confirm with your password')}<div class="error" hidden></div>`,
      onOpen(m, close) {
        wireEyes(m);
        const ok = m.querySelector('#m-ok');
        ok.onclick = async () => {
          const ans = m.querySelector('#ans').value.trim(); if (ans.length < 2) return showErr(m, 'Enter an answer (at least 2 characters).');
          if (!(await Auth.verify(u, m.querySelector('#cur').value))) return showErr(m, 'Password is wrong.');
          await Auth.setRecovery(u, m.querySelector('#q').value, ans); saveUser(u); close(true);
        };
        m.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') ok.click(); });
      },
    });
  }
  function confirmWithPassword(u, title, text, okText) {
    return modal({
      title, okText, body: `<p>${text}</p>${pwField('cur', 'Enter your password to confirm')}<div class="error" hidden></div>`,
      onOpen(m, close) {
        wireEyes(m);
        const ok = m.querySelector('#m-ok');
        ok.onclick = async () => { if (!(await Auth.verify(u, m.querySelector('#cur').value))) return showErr(m, 'Password is wrong.'); close(true); };
        m.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') ok.click(); });
      },
    });
  }

  // ---------- send sets to another account (Settings → Your data) ----------
  // One dialog, four steps: confirm it's you, find the other account, unlock it with its password or security
  // answer, then pick sets and Duplicate (the other account gets copies) or Transfer (they move over).
  // Cloud accounts write into the other account through a separate, in-memory sign-in (Cloud.openOther), so
  // this session stays logged in to its own account. Device-only accounts just change the set's owner.
  async function sendSetsFlow(u) {
    const sets = mine(await Store.all(), u);
    if (!sets.length) return toast('You have no sets to send yet.');
    const cloud = !!u.cloud;
    const m = document.getElementById('modal');
    let target = null, other = null, busy = false;
    const finish = () => { m.hidden = true; m.innerHTML = ''; m.onclick = null; if (other) { other.close(); other = null; } };
    m.onclick = e => { if (e.target === m && !busy) finish(); };
    m.hidden = false;

    // Shared pieces: the dialog frame, and a Password / Security answer switch with its input.
    const frame = (n, title, body, okText, back) => {
      m.innerHTML = `<div class="modal-card send-card">
        <p class="send-step">Step ${n} of 4</p>
        <h3>${esc(title)}</h3>
        ${body}
        <div class="error" hidden></div>
        <div class="row right">${back ? `<button class="btn ghost" id="m-back">${I('arrowLeft')} Back</button>` : ''}<button class="btn ghost" id="m-cancel">Cancel</button>${okText ? `<button class="btn primary" id="m-ok">${okText}</button>` : ''}</div>
      </div>`;
      m.querySelector('#m-cancel').onclick = finish;
      if (back) m.querySelector('#m-back').onclick = back;
      const ok = m.querySelector('#m-ok');
      if (ok) m.querySelectorAll('input.input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } }));
      return ok;
    };
    const proofHTML = question => `${question ? `<div class="mode-switch proof-switch" role="group" aria-label="How to confirm">
        <button type="button" data-proof="pw" aria-pressed="true">${I('lock')} Password</button><button type="button" data-proof="ans" aria-pressed="false">${I('shield')} Security answer</button></div>` : ''}
      <div data-proof-pane="pw">${pwField('proof-pw', 'Password')}</div>
      ${question ? `<div data-proof-pane="ans" hidden><label class="field"><span>${esc(question)}</span><input class="input" id="proof-ans" autocomplete="off" maxlength="60"></label></div>` : ''}`;
    // Wires the switch; returns a getter for { password } or { answer } (null when the box is empty).
    const wireProof = () => {
      wireEyes(m);
      let mode = 'pw';
      const show = v => { mode = v; m.querySelectorAll('[data-proof]').forEach(b => b.setAttribute('aria-pressed', b.dataset.proof === v)); m.querySelectorAll('[data-proof-pane]').forEach(p => p.hidden = p.dataset.proofPane !== v); m.querySelector(v === 'pw' ? '#proof-pw' : '#proof-ans').focus(); };
      m.querySelectorAll('[data-proof]').forEach(b => b.onclick = () => show(b.dataset.proof));
      m.querySelector('#proof-pw').focus();
      return () => {
        if (mode === 'pw') { const v = m.querySelector('#proof-pw').value; return v ? { password: v } : null; }
        const v = m.querySelector('#proof-ans').value.trim(); return v ? { answer: v } : null;
      };
    };
    const working = (ok, label) => { busy = true; ok.disabled = true; ok.dataset.label = ok.innerHTML; ok.innerHTML = `<span class="spinner"></span> ${label}`; };
    const idle = ok => { busy = false; if (!ok.isConnected) return; ok.disabled = false; ok.innerHTML = ok.dataset.label; };
    // Device-only accounts: check a password or answer against the stored hashes, with the usual lockout.
    const localCheck = async (acc, proof) => {
      const secs = locked(acc); if (secs) return `Too many attempts. Try again in ${secs}s.`;
      const good = proof.password != null ? await Auth.verify(acc, proof.password) : await Auth.checkRecovery(acc, proof.answer);
      if (good) { delete attempts[acc.id]; return null; }
      const msg = failAttempt(acc); return proof.password != null ? msg : msg.replace('Wrong password', 'Wrong answer');
    };

    // Step 1: confirm it's you.
    function stepMe() {
      if (!cloud && !u.passHash) return stepFind(); // very old device-only account without a password
      const ok = frame(1, 'Confirm it\'s you', `<p class="hint">Enter your password or answer your security question.</p>${proofHTML(u.recoveryQ)}`, 'Continue');
      const get = wireProof();
      ok.onclick = async () => {
        const proof = get(); if (!proof) return showErr(m, 'Fill in the box to continue.');
        working(ok, 'Checking…');
        try {
          if (cloud) await Cloud.verifySelf(proof);
          else { const bad = await localCheck(u, proof); if (bad) { idle(ok); return showErr(m, bad); } }
          busy = false; stepFind();
        } catch (err) { idle(ok); showErr(m, proof.password != null && /invalid-credential|wrong-password/.test(err.code || '') ? 'Wrong password.' : err.message); }
      };
    }

    // Step 2: find the other account by username.
    function stepFind() {
      if (other) { other.close(); other = null; }
      target = null;
      const locals = cloud ? [] : users().filter(x => x.id !== u.id && !x.cloud && !x.migratedTo);
      frame(2, 'Choose the account', `<p class="hint">Search for the account that should get your sets.</p>
        <label class="field"><span class="sr-only">Username</span><input class="input" id="find" placeholder="Search by username" autocomplete="off" spellcheck="false" maxlength="40"></label>
        <div class="account-list send-results" id="results" aria-live="polite"></div>`, '');
      const input = m.querySelector('#find'), box = m.querySelector('#results');
      const draw = (list, note) => {
        box.innerHTML = list.length ? list.map((a, i) => `<button type="button" class="account" data-i="${i}">${a.avatar ? avatarHTML(a, 'md') : `<span class="send-avatar">${I('user')}</span>`}<span><b>${esc(a.name)}</b>${a.stats ? `<small>Level ${level(a.stats.xp)} · ${a.stats.xp} XP</small>` : ''}</span>${I('chevronRight', 'chev')}</button>`).join('')
          : `<p class="hint send-note">${note}</p>`;
        box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { target = list[+b.dataset.i]; stepUnlock(); });
      };
      let timer = null, seq = 0;
      const search = async () => {
        const q = input.value.trim().toLowerCase();
        if (!cloud) { const list = locals.filter(x => x.name.toLowerCase().includes(q)); return draw(list, locals.length ? 'No accounts found.' : 'There are no other accounts on this device.'); }
        if (q.length < 2) return draw([], 'Type at least 2 letters.');
        const mySeq = ++seq; box.innerHTML = '<p class="hint send-note"><span class="spinner"></span> Searching…</p>';
        try { const list = await Cloud.searchUsers(q); if (mySeq === seq) draw(list, 'No accounts found.'); }
        catch (err) { if (mySeq === seq) draw([], esc(err.message)); }
      };
      input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, cloud ? 300 : 0); };
      input.focus(); search();
    }

    // Step 3: unlock the other account with its password or security answer.
    async function stepUnlock() {
      const question = cloud ? await Cloud.questionFor(target.name) : target.recoveryQ;
      if (!cloud && !target.passHash) {
        frame(3, 'Unlock the other account', `${chipHTML()}<p class="hint">That account has no password yet. Log in to it once to set one, then try again.</p>`, '', stepFind);
        return;
      }
      const ok = frame(3, 'Unlock the other account', `${chipHTML()}<p class="hint">Enter that account's password or answer its security question.</p>${proofHTML(question)}`, 'Continue', stepFind);
      const get = wireProof();
      ok.onclick = async () => {
        const proof = get(); if (!proof) return showErr(m, 'Fill in the box to continue.');
        working(ok, 'Checking…');
        try {
          if (cloud) other = await Cloud.openOther(Object.assign({ username: target.name }, proof));
          else { const bad = await localCheck(target, proof); if (bad) { idle(ok); return showErr(m, bad); } }
          busy = false; stepChoose();
        } catch (err) { idle(ok); showErr(m, err.message); }
      };
    }
    const chipHTML = () => `<div class="account send-chip">${target.avatar ? avatarHTML(target, 'md') : `<span class="send-avatar">${I('user')}</span>`}<span><small>Sending to</small><b>${esc(target.name)}</b></span></div>`;

    // Step 4: pick sets, then Duplicate or Transfer.
    function stepChoose() {
      let how = 'copy';
      const ok = frame(4, 'Duplicate or transfer?', `${chipHTML()}
        <div class="opt-list send-how">
          <button type="button" class="opt active" data-how="copy"><span class="opt-icon">${I('layers')}</span><span><b>Duplicate</b><small>The other account gets a copy. You keep yours.</small></span></button>
          <button type="button" class="opt" data-how="move"><span class="opt-icon">${I('arrowRight')}</span><span><b>Transfer</b><small>The sets move to the other account and leave yours.</small></span></button>
        </div>
        <div class="send-sets-head"><b>Sets to send</b><button type="button" class="link-btn" id="all">Select none</button></div>
        <div class="send-sets">${sets.map(c => `<label class="check"><input type="checkbox" value="${esc(c.id)}" checked><span data-no-i18n>${esc(c.name)}</span></label>`).join('')}</div>`, '', stepFind);
      const row = m.querySelector('.row.right');
      row.insertAdjacentHTML('beforeend', '<button class="btn primary" id="m-ok"></button>');
      const go = m.querySelector('#m-ok');
      const boxes = [...m.querySelectorAll('.send-sets input')];
      const picked = () => boxes.filter(b => b.checked).map(b => sets.find(c => c.id === b.value));
      const label = () => {
        const n = picked().length;
        go.disabled = !n;
        go.textContent = how === 'copy' ? (n === 1 ? 'Duplicate 1 set' : `Duplicate ${n} sets`) : (n === 1 ? 'Transfer 1 set' : `Transfer ${n} sets`);
        m.querySelector('#all').textContent = n === boxes.length ? 'Select none' : 'Select all';
      };
      m.querySelectorAll('[data-how]').forEach(b => b.onclick = () => { how = b.dataset.how; m.querySelectorAll('[data-how]').forEach(x => x.classList.toggle('active', x === b)); label(); });
      boxes.forEach(b => b.onchange = label);
      m.querySelector('#all').onclick = () => { const on = !boxes.every(b => b.checked); boxes.forEach(b => b.checked = on); label(); };
      label();
      go.onclick = async () => {
        const list = picked(); if (!list.length) return;
        working(go, how === 'copy' ? 'Copying…' : 'Moving…');
        let n = 0;
        try {
          for (const c of list) {
            if (!cloud && how === 'move') { c.owner = target.id; c.updatedAt = Date.now(); await Store.put(c); n++; continue; }
            // A copy gets a new id, so this device's deleted-set markers can never hide it from the other account.
            const copy = Object.assign({}, c, { id: uid(), owner: target.id, updatedAt: Date.now() });
            if (cloud) await other.save(copy);
            await Store.put(copy);
            if (how === 'move') await delC(c.id);
            n++;
          }
        } catch (err) {
          idle(go);
          return showErr(m, (n ? (n === 1 ? '1 set was sent before this went wrong: ' : `${n} sets were sent before this went wrong: `) : '') + (err.message || err));
        }
        const name = target.name;
        finish();
        toast(how === 'copy' ? (n === 1 ? `Copied 1 set to ${name}.` : `Copied ${n} sets to ${name}.`) : (n === 1 ? `Moved 1 set to ${name}.` : `Moved ${n} sets to ${name}.`), 4000);
        renderChrome();
      };
    }

    stepMe();
  }

  // ---------- getting started: a checklist for new accounts ----------
  // Accounts made since this checklist existed carry u.getStarted = { done: { step: time }, seen: [step], collapsed?, hidden?, rewardedAt? }.
  // Older accounts have no such field and never see it. Steps tick themselves off: most are recorded where they
  // happen (markStep), and syncSteps also catches ones done another way, such as a key that was already on this device.
  const GS_XP = 50;
  const GS_STEPS = [
    { id: 'avatar', icon: 'user', title: 'Choose your avatar', desc: 'Pick the picture that shows next to your name.', action: 'Choose' },
    { id: 'key', icon: 'key', title: 'Add your Claude API key', desc: 'Notely makes your sets with your own key. A set usually costs a few cents.', action: 'Add key', href: '#settings/key' },
    { id: 'set', icon: 'sparkles', title: 'Create your first set', desc: 'Snap photos of your notes and Claude turns them into cards and questions.', action: 'Create', href: '#create' },
    { id: 'roadmap', icon: 'route', title: 'Finish a roadmap step', desc: 'Study the cards, then take quizzes that keep coming back to what you miss.', action: 'Open roadmap', go: 'roadmap' },
    { id: 'notemon', icon: 'swords', title: 'Play a Notemon battle', desc: 'Master a set on its roadmap, then battle monsters with its questions.', action: 'Open Notemon', href: '#notemon' },
    { id: 'lecture', icon: 'lecture', title: 'Listen to a lecture', desc: 'Hear your notes explained out loud while the words light up.', action: 'Listen', go: 'lecture' },
  ];
  const gsOf = u => (u && u.getStarted && !u.getStarted.hidden ? u.getStarted : null);
  const gsCount = g => GS_STEPS.filter(x => g.done && g.done[x.id]).length;
  const isSample = c => String(c.id).startsWith('sample-');
  // Tick one step. Returns true if it was new, so the caller knows to save the account.
  function markStep(u, id) {
    const g = gsOf(u); if (!g) return false;
    g.done = g.done || {};
    if (g.done[id]) return false;
    g.done[id] = Date.now(); return true;
  }
  // Catch steps done some other way, and give the reward once every step is done.
  function syncSteps(u) {
    const g = gsOf(u); if (!g) return;
    const s = u.stats || {};
    let changed = false;
    const tick = (cond, id) => { if (cond && markStep(u, id)) changed = true; };
    tick(API.hasKey(settings().apiKey), 'key');
    tick(s.flashRuns || s.quizzes, 'roadmap');
    tick(s.monstersCaught || s.notemonWins, 'notemon');
    tick(s.lectures, 'lecture');
    if (gsCount(g) === GS_STEPS.length && !g.rewardedAt) {
      g.rewardedAt = Date.now(); s.xp = (s.xp || 0) + GS_XP; changed = true;
      toast(`Getting started complete · +${GS_XP} XP`, 4000);
    }
    if (changed) saveUser(u);
  }
  // A progress ring: the share of steps done, drawn as an arc.
  function ringSVG(n, total) {
    const r = 15.5, len = 2 * Math.PI * r;
    return `<svg class="gs-ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="track" cx="18" cy="18" r="${r}"/>${n ? `<circle class="fill" cx="18" cy="18" r="${r}" stroke-dasharray="${len.toFixed(2)}" stroke-dashoffset="${(len * (1 - n / total)).toFixed(2)}"/>` : ''}</svg>`;
  }
  function sideStartHTML(u) {
    const el = document.getElementById('sideStart'), g = gsOf(u);
    if (!g) { el.innerHTML = ''; return; }
    const n = gsCount(g), total = GS_STEPS.length, all = n === total;
    el.innerHTML = `<a href="#home/start" class="side-start-link ${all ? 'complete' : ''}">
      <span class="gs-mini">${ringSVG(n, total)}${all ? I('check') : ''}</span>
      <span><b>Get started</b><small>${all ? 'All done' : `${n} of ${total} done`}</small></span></a>`;
    el.querySelector('a').onclick = e => { if (location.hash === '#home/start') { e.preventDefault(); route(); } };
  }
  function getStartedHTML(u) {
    const g = gsOf(u); if (!g) return '';
    const total = GS_STEPS.length, n = gsCount(g);
    if (n === total) return `<section class="gs complete" id="getStarted" aria-labelledby="gs-title">
      <div class="gs-head">
        <span class="gs-ring-wrap">${ringSVG(n, total)}${I('trophy')}</span>
        <div class="gs-titles"><h2 id="gs-title">You're all set</h2><p>You've tried everything Notely does. +${GS_XP} XP added to your level.</p></div>
        <button type="button" class="btn secondary" id="gs-hide">Dismiss</button>
      </div></section>`;
    const seen = new Set(g.seen || []), next = GS_STEPS.find(x => !g.done[x.id]);
    return `<section class="gs ${g.collapsed ? 'collapsed' : ''}" id="getStarted" aria-labelledby="gs-title">
      <div class="gs-head">
        <span class="gs-ring-wrap">${ringSVG(n, total)}<b>${n}/${total}</b></span>
        <div class="gs-titles"><h2 id="gs-title">Get started with Notely</h2><p>${n} of ${total} done · Finish them all for +${GS_XP} XP</p></div>
        <div class="gs-tools">
          <button type="button" class="icon-btn" id="gs-toggle" aria-expanded="${!g.collapsed}" aria-controls="gs-list" title="${g.collapsed ? 'Show steps' : 'Hide steps'}">${I('chevronDown')}</button>
          <button type="button" class="icon-btn" id="gs-hide" title="Hide checklist">${I('x')}</button>
        </div>
      </div>
      <ol class="gs-list" id="gs-list" ${g.collapsed ? 'hidden' : ''}>${GS_STEPS.map(x => {
        const done = !!g.done[x.id], cls = [done ? 'done' : '', x === next ? 'next' : '', done && !seen.has(x.id) ? 'fresh' : ''].join(' ');
        return `<li class="gs-step ${cls}">
          <span class="gs-check">${done ? I('check') : I(x.icon)}</span>
          <span class="gs-text"><b>${esc(x.title)}</b><small>${esc(x.desc)}</small></span>
          ${done ? `<span class="gs-done">Done</span>` : `<button type="button" class="btn ${x === next ? 'primary' : 'secondary'} small" data-gs="${x.id}">${esc(x.action)}</button>`}
        </li>`;
      }).join('')}</ol>
    </section>`;
  }
  function wireGetStarted(u, list, scrollTo) {
    const box = app.querySelector('#getStarted'), g = gsOf(u); if (!box || !g) return;
    // Remember which ticks have been shown, so a newly done step animates once.
    const doneIds = GS_STEPS.filter(x => g.done[x.id]).map(x => x.id);
    if (doneIds.some(id => !(g.seen || []).includes(id))) { g.seen = doneIds; saveUser(u); }
    if (scrollTo) box.scrollIntoView({ block: 'center' });
    const toggle = box.querySelector('#gs-toggle');
    if (toggle) toggle.onclick = () => { g.collapsed = !g.collapsed; saveUser(u); renderHome(); };
    box.querySelector('#gs-hide').onclick = async () => {
      if (gsCount(g) < GS_STEPS.length && !(await modal({ title: 'Hide the checklist?', okText: 'Hide', body: '<p>It won\'t come back, but everything on it stays in the menu and on your sets.</p>' }))) return;
      g.hidden = Date.now(); saveUser(u); renderChrome(); renderHome();
    };
    box.querySelectorAll('[data-gs]').forEach(b => b.onclick = async () => {
      const step = GS_STEPS.find(x => x.id === b.dataset.gs);
      if (step.id === 'avatar') return chooseAvatar(u);
      if (step.href) { location.hash = step.href; return; }
      // Roadmap, Notemon and Lecture open your newest set.
      // With no set yet, the sample set lets you try them before adding a key.
      let c = list[0];
      if (!c) { b.disabled = true; c = await sampleCreation(u); await putC(c); toast('Sample added'); }
      location.hash = `#${step.go}/${c.id}`;
    });
  }
  async function chooseAvatar(u) {
    const a = await pickAvatar(u.avatar); if (!a) return;
    u.avatar = a; markStep(u, 'avatar'); saveUser(u); renderChrome(); renderHome();
  }

  // ---------- Notemon hub ----------
  // Notemon has its own page (#notemon, in the sidebar) and a banner on Home, so it isn't just a small button on
  // each set. The page shows a monster parade, your Notemon stats, a collection of the 10 species you've caught
  // (u.stats.dex = { speciesIndex: timesCaught }, filled in from each battle's result) and the sets to battle with.
  const NM_SPECIES = [
    ['Slime', 'Tough and squishy. Patches itself up.'],
    ['Bat', 'Bites twice and screeches.'],
    ['Cyclops', 'Winds up huge eye beams.'],
    ['Ghost', 'Vanishes to dodge your hits and drains your energy.'],
    ['Dragon', 'Breathes fire and roars.'],
    ['Puffcap', 'A sleepy mushroom that puffs poison spores.'],
    ['Crab', 'Pinches twice. Its spiky shell pricks back.'],
    ['Golem', 'Slow and heavy. Its stomps break your chain.'],
    ['Clockwork Owl', 'Turns back time to undo your damage.'],
    ['Kraken', 'Inks you, and the tide keeps rising.'],
  ];
  const NM_PARADE = [1, 3, 4, 6, 9]; // the dragon (4) stands in the middle, as the boss
  const dexOf = u => (u.stats && u.stats.dex) || {};
  const dexCount = u => Object.keys(dexOf(u)).filter(k => dexOf(u)[k] > 0).length;
  // A monster with its own idle animation (the battle's .mon-N rules), optionally hidden as a silhouette.
  const nmSprite = (k, cls = '') => `<span class="mon mon-${k} nm-mon ${cls}">${Icons.monster(k)}</span>`;
  // Quick battle uses the set you used most recently; with no sets yet, the sample set.
  const recentSet = list => list.slice().sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))[0];
  // Notemon unlocks one set at a time: a set can be battled once it is Mastered (every topic mastered and the
  // roadmap's final check passed). Once earned it stays unlocked (c.stats.mastered), even if the set changes later.
  // "100 cards", or "40 of 100 cards" when the set is big and only its key cards are studied (Roadmap card cap).
  const cardsLabel = c => {
    const all = (c.cards || []).length, cap = c.cardCap;
    if (!cap || cap.off) return `${all} cards`;
    return `${(c.cards || []).filter(k => k && !k.capped).length} of ${all} cards`;
  };
  // Questions on cards left out by the card cap don't count while only the key cards are studied.
  const questionCount = c => {
    const all = [...(c.questions || []), ...(c.written || [])];
    if (!c.cardCap || c.cardCap.off) return all.length;
    const live = Games._kit.liveIn(c);
    return all.filter(q => live(q) || q.excluded).length;
  };
  const nmUnlocked = c => !!((c.stats && c.stats.mastered) || (Roadmap.summary(c) || {}).complete);
  // The locked set closest to Mastered (share of topics mastered, then most recently used): where to point people.
  const nmClosest = list => {
    const share = c => { const r = Roadmap.summary(c); return r && r.total ? r.mastered / r.total + (r.status === 'check' ? 1 : 0) : 0; };
    return list.filter(c => !nmUnlocked(c)).sort((a, b) => share(b) - share(a) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))[0];
  };
  // Why a set is locked, and the roadmap button that gets it unlocked.
  function nmLockInfo(c) {
    const r = Roadmap.summary(c), st = r ? r.status : 'new';
    if (st === 'check') return { short: 'Final check next', why: 'Every topic is mastered. Pass the final check to unlock Notemon for this set.', href: `#roadmap/${c.id}/check`, action: `${I('shield')} Take the final check`, r };
    if (st === 'learning') return { short: `${r.mastered} of ${r.total} topics mastered`, why: 'Master every topic on the roadmap, then pass the final check to unlock Notemon for this set.', href: `#roadmap/${c.id}`, action: `${I('route')} Continue the roadmap`, r };
    return { short: 'Roadmap not started', why: 'Master this set on its roadmap to unlock Notemon battles with it.', href: `#roadmap/${c.id}`, action: `${I('route')} Start the roadmap`, r };
  }
  // Quick battle uses the mastered set you used most recently.
  function quickBattle(u, list) {
    const c = recentSet(list.filter(nmUnlocked)); if (!c) return;
    battleFrom = location.hash.startsWith('#notemon') ? 'notemon' : 'home';
    location.hash = `#notemon/${c.id}`;
  }
  // Quick battle's button, or, with no mastered set yet, the way to get one.
  function nmQuickHTML(list) {
    if (list.some(nmUnlocked)) return `<button type="button" class="btn battle big" id="nmQuick">${I('swords')} Quick battle</button>`;
    const c = nmClosest(list);
    return c ? `<a class="btn primary go big" href="${nmLockInfo(c).href}">${nmLockInfo(c).action}</a>`
      : `<a class="btn primary big" href="#create">${I('plus')} Create a set</a>`;
  }
  function nmQuickNote(list) {
    const q = recentSet(list.filter(nmUnlocked));
    if (q) return `<small class="nm-quick-note"><span>Quick battle uses</span> <b class="nm-set-name">${esc(q.name)}</b></small>`;
    const c = nmClosest(list);
    return c ? `<small class="nm-quick-note nm-lock-note">${I('lock')} <span>Battles unlock when you master a set. Closest:</span> <b class="nm-set-name">${esc(c.name)}</b></small>`
      : `<small class="nm-quick-note nm-lock-note">${I('lock')} <span>Make a set and master it on its roadmap to unlock battles.</span></small>`;
  }
  // A locked Notemon button: it opens the set's locked screen, which says how to unlock it.
  const nmLockedBtn = (c, label, cls = '') => `<a class="btn battle locked ${cls}" href="#notemon/${c.id}" title="Master this set to unlock Notemon">${I('lock')} ${label}</a>`;
  function nmBannerHTML(u, list) {
    const found = dexCount(u), s = u.stats;
    const dots = NM_SPECIES.map((_, k) => `<i class="${dexOf(u)[k] ? 'on' : ''}"></i>`).join('');
    return `<section class="nm-banner" aria-labelledby="nm-banner-title">
      <div class="nm-banner-stage" aria-hidden="true">${NM_PARADE.map((k, i) => nmSprite(k, i === 2 ? 'boss' : '')).join('')}<span class="nm-ground"></span></div>
      <div class="nm-banner-text">
        <span class="nm-eyebrow">${I('notemon')} Notemon</span>
        <h2 id="nm-banner-title">Battle monsters with what you know</h2>
        <p>Every right answer lands a hit. Chain combos, fire Finishers and catch all five.</p>
        ${list.some(nmUnlocked) ? '' : nmQuickNote(list)}
        <div class="nm-dex-dots" title="${found} of 10 monsters found"><span class="nm-dots">${dots}</span><small>${found} of 10 monsters found</small>${s.notemonWins ? `<small class="nm-sep">${s.notemonWins} battles won</small>` : ''}</div>
      </div>
      <div class="nm-banner-actions">
        ${nmQuickHTML(list)}
        <a class="btn nm-link" href="#notemon">Open Notemon ${I('arrowRight')}</a>
      </div>
    </section>`;
  }
  async function renderNotemonHub() {
    const u = currentUser();
    const list = mine(await Store.all(), u);
    const dex = dexOf(u), found = dexCount(u);
    // Mastered sets (the ones you can battle) come first, then the rest by most recently used.
    const sets = list.slice().sort((a, b) => nmUnlocked(b) - nmUnlocked(a) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    const open = sets.filter(nmUnlocked).length;
    const ults = window.NotemonEngine ? NotemonEngine.ULTS : [];
    const setRow = c => {
      const st = c.stats || {};
      if (!nmUnlocked(c)) {
        const L = nmLockInfo(c);
        return `<li class="nm-set locked">
        <span class="nm-set-cover">${c.cover ? `<img src="${c.cover}" alt="">` : `<span>${esc(Cover.emoji(c))}</span>`}<i class="nm-set-lock">${I('lock')}</i></span>
        <span class="nm-set-text"><b class="nm-set-name">${esc(c.name)}</b><span class="nm-set-best muted nm-set-why">Locked · ${L.short}</span></span>
        ${roadmapButton(c)}
      </li>`;
      }
      const caught = st.notemonBest ? `<span class="nm-set-best">${I('swords')} Best: ${st.notemonBest}/5 caught</span>` : '<span class="nm-set-best muted">Not battled yet</span>';
      return `<li class="nm-set">
        <span class="nm-set-cover">${c.cover ? `<img src="${c.cover}" alt="">` : `<span>${esc(Cover.emoji(c))}</span>`}</span>
        <span class="nm-set-text"><b class="nm-set-name">${esc(c.name)}</b>${caught}</span>
        <a class="btn battle" href="#notemon/${c.id}" data-nmset>${I('swords')} Battle</a>
      </li>`;
    };
    app.innerHTML = `<section class="nm-hub">
      <div class="nm-hero">
        <div class="nm-hero-text">
          <span class="nm-eyebrow">${I('notemon')} Notemon</span>
          <h1>Battle your notes</h1>
          <p>Turn any set into a monster battle. Every right answer lands a hit, moves chain into combos, and each monster you beat is yours to keep.</p>
          <div class="row nm-hero-actions">
            ${nmQuickHTML(list)}
            ${open > 1 ? `<a class="btn nm-link" href="#nm-sets" id="nmPick">Pick a set ${I('arrowRight')}</a>` : ''}
          </div>
          ${nmQuickNote(list)}
        </div>
        <div class="nm-hero-stage" aria-hidden="true">${NM_PARADE.map((k, i) => nmSprite(k, i === 2 ? 'boss' : '')).join('')}<span class="nm-ground"></span></div>
      </div>

      <div class="section-head"><h2>Monster collection</h2><span class="nm-found">${found} of 10 monsters found</span></div>
      <p class="muted nm-dex-hint">${found ? 'Catch every species to complete your collection.' : 'Beat monsters in a battle to catch them. Each new species you catch shows up here.'}</p>
      <ul class="nm-dex">${NM_SPECIES.map(([name, blurb], k) => {
        const n = dex[k] || 0;
        return n ? `<li class="nm-card got">
            <div class="nm-card-art">${nmSprite(k)}</div>
            <b>${esc(name)}</b>
            <p>${esc(blurb)}</p>
            ${ults[k] ? `<span class="nm-ult" title="Ultimate">${I('burst')} <span>${esc(ults[k])}</span></span>` : ''}
            <span class="nm-count">×${n}</span>
          </li>` : `<li class="nm-card">
            <div class="nm-card-art">${nmSprite(k, 'shadow')}</div>
            <b>???</b>
            <p>Not caught yet</p>
          </li>`;
      }).join('')}</ul>

      <div class="section-head" id="nm-sets"><h2>Choose a set to battle</h2>${sets.length ? `<a href="#create">${I('plus')} New set</a>` : ''}</div>
      ${sets.length && open < sets.length ? `<p class="muted nm-dex-hint">${I('lock')} A set unlocks for battles once you master it: every topic on its roadmap, then the final check.</p>` : ''}
      ${sets.length ? `<ul class="nm-sets">${sets.map(setRow).join('')}</ul>`
        : `<div class="empty small"><p>Make a set from your notes, then battle monsters with its questions.</p><div class="row center"><a class="btn primary" href="#create">${I('plus')} Create your first set</a></div></div>`}
    </section>`;
    const qb = app.querySelector('#nmQuick'); if (qb) qb.onclick = () => quickBattle(u, list);
    const pick = app.querySelector('#nmPick');
    if (pick) pick.onclick = e => { e.preventDefault(); app.querySelector('#nm-sets').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    app.querySelectorAll('[data-nmset]').forEach(a => a.onclick = () => { battleFrom = 'notemon'; });
  }

  // ---------- Home ----------
  async function renderHome(scrollToStart) {
    const u = currentUser();
    const list = mine(await Store.all(), u);
    if (list.some(c => !isSample(c)) && markStep(u, 'set')) { saveUser(u); syncSteps(u); renderChrome(); }
    // From the sidebar's "Get started": open the checklist if it was folded away.
    if (scrollToStart && u.getStarted && u.getStarted.collapsed) { u.getStarted.collapsed = false; saveUser(u); }
    const s = u.stats, xp = s.xp, lv = level(xp), lo = xpForLevel(lv), hi = xpForLevel(lv + 1);
    // Home shows only the few sets used most recently (studied, edited or created); the rest live in Your creations.
    // Sets still being made come first, in the same three spots.
    const pending = myJobs().filter(j => j.state !== 'done');
    const recent = list.slice().sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, Math.max(0, 3 - pending.length));
    app.innerHTML = `<section class="home">
      <div class="profile-head">
        <button type="button" class="avatar-btn" id="avatarBtn" title="Change avatar">${avatarHTML(u, 'xl')}</button>
        <div class="profile-text">
          <div class="name-row"><h1>${esc(u.name)}</h1><button class="icon-btn" id="editName" title="Change username">${I('pencil')}</button></div>
          <div class="level-row"><b>Level ${lv}</b><span class="xpbar"><i style="width:${Math.round((xp - lo) / (hi - lo) * 100)}%"></i></span><small>${xp - lo} / ${hi - lo} XP</small></div>
        </div>
        <a class="btn primary big" href="#create">${I('sparkles')} New set</a>
      </div>

      ${getStartedHTML(u)}

      ${nmBannerHTML(u, list)}

      <div class="section-head"><h2>Recent notes</h2>${list.length ? `<a href="#creations">See all ${I('arrowRight')}</a>` : ''}</div>
      ${list.length || pending.length ? `<div class="grid recent-grid">${pending.slice(0, 3).map(jobTileHTML).join('')}${recent.map(tileHTML).join('')}</div>`
        : `<div class="empty small"><p>No notes yet. Snap photos of your notes and Claude will turn them into a game.</p><div class="row center"><a class="btn primary" href="#create">${I('plus')} Create your first set</a><button class="btn ghost" id="sample">Load a sample</button></div></div>`}
    </section>`;
    app.querySelector('#avatarBtn').onclick = () => chooseAvatar(u);
    const qb = app.querySelector('#nmQuick'); if (qb) qb.onclick = () => quickBattle(u, list);
    wireGetStarted(u, list, scrollToStart);
    app.querySelector('#editName').onclick = () => renameFlow(u, renderHome);
    const smp = app.querySelector('#sample'); if (smp) smp.onclick = async () => { await putC(await sampleCreation(u)); toast('Sample added'); renderHome(); };
    wireTiles();
    wireJobs(app);
  }
  async function renameFlow(u, after) {
    const v = await modal({ title: 'Change username', okText: 'Save', body: `<input class="input" value="${esc(u.name)}" maxlength="24">` });
    if (v == null) return;
    const name = v.trim();
    if (!/^[\w.-]{2,24}$/.test(name)) return toast('Username must be 2–24 characters: letters, numbers, dots, dashes or underscores.', 4000);
    if (users().some(x => x.id !== u.id && x.name.toLowerCase() === name.toLowerCase())) return toast('That username is already taken on this device.');
    if (u.cloud) { try { await Cloud.changeUsername(name); } catch (err) { return toast(err.message, 4000); } }
    else { u.name = name; saveUser(u); }
    renderChrome(); after(); toast('Username updated');
  }

  // ---------- Your Creations ----------
  // The page shows your binders (named groups of sets, drawn as ring binders with a tape name tag) and then the
  // sets that aren't in one. #creations/<binderId> opens a binder. Sets and binders follow the chosen sort.
  // Binder logic (sorting, grouping, name checks) is in js/binders.js; this is the page around it.
  const SORT_LABELS = { newest: 'Newest first', oldest: 'Oldest first', recent: 'Recently used', name: 'Name (A–Z)', progress: 'Most mastered', custom: 'Custom order' };
  const setProgress = c => { const r = Roadmap.summary(c); return r && r.total ? (r.complete ? 1.01 : r.mastered / r.total) : null; };
  // Binder colours: one a person picked (b.color, an index into COLORS), else one chosen from the id.
  // A folder uses its own colour if it has one, else its binder's.
  const COLORS = ['Blue', 'Sky blue', 'Gold', 'Green', 'Slate', 'Teal', 'Red', 'Purple', 'Pink', 'Orange'];
  const validColor = n => Number.isInteger(n) && n >= 0 && n < COLORS.length;
  const binderShade = b => (validColor(b.color) ? b.color : Cover.hash(b.id) % 6);
  const folderShade = (b, f) => (validColor(f.color) ? f.color : binderShade(b));
  // Pick a colour. Resolves with an index, 'binder' (a folder going back to its binder's colour), or null.
  function pickColor(current, inherit) {
    let pick = current;
    const sw = (v, i) => `<button type="button" class="swatch${v === pick ? ' active' : ''}" data-v="${v}" data-shade="${i}" title="${esc(t(COLORS[i]))}" aria-label="${esc(t(COLORS[i]))}"><i></i></button>`;
    return modal({
      title: 'Change color', okText: 'Save',
      body: `<div class="swatches">${COLORS.map((_, i) => sw(String(i), i)).join('')}</div>
        ${inherit != null ? `<button type="button" class="btn ghost small swatch-inherit${pick === 'binder' ? ' active' : ''}" data-v="binder"><span class="swatch-dot" data-shade="${inherit}"></span> Same as binder</button>` : ''}`,
      onOpen(m) {
        m.querySelectorAll('[data-v]').forEach(btn => btn.onclick = () => {
          pick = btn.dataset.v; m.querySelectorAll('[data-v]').forEach(x => x.classList.toggle('active', x === btn));
        });
      },
    }).then(v => (v == null || pick == null ? null : pick === 'binder' ? 'binder' : +pick));
  }

  async function renderCreations(openId, folderId) {
    const u = currentUser();
    const list = mine(await Store.all(), u);
    const pending = myJobs().filter(j => j.state !== 'done');
    const open = openId ? Binders.find(u, openId) : null;
    if (openId && !open) { location.replace('#creations'); return; }
    if (!list.length && !pending.length && !Binders.list(u).length) {
      app.innerHTML = `<section class="empty">
        <div class="empty-ico">${I('library')}</div>
        <h1>Your creations</h1>
        <p>Nothing here yet. Snap some photos of your notes and let Claude turn them into a game.</p>
        <div class="row center"><a class="btn primary big" href="#create">${I('plus')} Create your first set</a><button class="btn ghost" id="sample">Load a sample</button></div>
      </section>`;
      app.querySelector('#sample').onclick = async () => { await putC(await sampleCreation(u)); toast('Sample added'); renderCreations(); };
      return;
    }
    const mode = Binders.sortMode(u.setSort);
    const custom = mode === 'custom';
    const sorted = Binders.sort(list, mode, setProgress, u.setOrder);
    const groups = Binders.group(u, sorted, custom);
    const dragHint = custom ? `<p class="hint reorder-hint">${I('grip')} Drag the handles to put things in your own order.</p>` : '';
    const sortHTML = `<label class="sort-pick" title="Sort sets">${I('sort')}<select class="input" id="sortSel" aria-label="Sort sets">${Binders.SORTS.map(k => `<option value="${k}"${k === mode ? ' selected' : ''}>${esc(SORT_LABELS[k])}</option>`).join('')}</select></label>`;

    if (open && folderId && !Binders.findFolder(open, folderId)) { location.replace(`#creations/${open.id}`); return; }
    if (open) {
      const fg = Binders.groupFolders(u, open, sorted, custom);
      const folder = folderId ? Binders.findFolder(open, folderId) : null;
      const inBinder = fg.reduce((n, g) => n + g.sets.length, 0);
      const menu = folder ? `<details class="menu"><summary aria-label="More">${I('more')}</summary><div class="menu-list">
              <button data-folder-act="rename" data-binder="${open.id}" data-id="${folder.id}">${I('pencil')} Rename folder</button>
              <button data-folder-act="color" data-binder="${open.id}" data-id="${folder.id}">${I('palette')} Change color</button>
              <button data-folder-act="delete" data-binder="${open.id}" data-id="${folder.id}" class="danger">${I('trash')} Delete folder</button>
            </div></details>`
        : `<details class="menu"><summary aria-label="More">${I('more')}</summary><div class="menu-list">
              <button data-binder-act="folder" data-id="${open.id}">${I('folder')} New folder</button>
              <button data-binder-act="rename" data-id="${open.id}">${I('pencil')} Rename binder</button>
              <button data-binder-act="color" data-id="${open.id}">${I('palette')} Change color</button>
              <button data-binder-act="delete" data-id="${open.id}" class="danger">${I('trash')} Delete binder</button>
            </div></details>`;
      let body;
      if (folder) {
        const sets = fg.find(g => g.folder && g.folder.id === folder.id).sets;
        body = `<p class="lib-count">${esc(setCount(sets.length))}</p>
          ${sets.length ? `<div class="grid set-grid folder-sets">${sets.map(tileHTML).join('')}</div>`
            : `<div class="empty small binder-empty"><p>This folder is empty. Open a set's ⋯ menu and choose Move to binder, or drag a set onto this folder in its binder.</p></div>`}`;
      } else {
        const fgs = fg.filter(g => g.folder), loose = fg.find(g => !g.folder).sets;
        body = `<p class="lib-count">${esc(setCount(inBinder))}${fgs.length ? ' · ' + esc(folderCount(fgs.length)) : ''}</p>
          ${fgs.length ? `<h2 class="section-label">Folders</h2><div class="grid folder-grid">${fgs.map(g => folderCardHTML(open, g.folder, g.sets)).join('')}</div>
            <h2 class="section-label">${loose.length ? 'Not in a folder' : ''}</h2>` : ''}
          ${loose.length ? `<div class="grid set-grid">${loose.map(tileHTML).join('')}</div>`
            : fgs.length ? `<p class="hint">Every set in this binder is in a folder.</p>`
            : `<div class="empty small binder-empty"><p>This binder is empty. Open a set's ⋯ menu and choose Move to binder, or drag a set onto this binder on Your creations.</p><div class="row"><a class="btn secondary" href="#creations">${I('arrowLeft')} Your creations</a></div></div>`}`;
      }
      app.innerHTML = `<section class="binder-page${folder ? ' folder-page' : ''}">
        ${folder ? `<a class="btn ghost back-link" href="#creations/${open.id}">${I('arrowLeft')} <span data-no-i18n>${esc(open.name)}</span></a>`
          : `<a class="btn ghost back-link" href="#creations">${I('arrowLeft')} Your creations</a>`}
        <div class="page-head binder-head" data-shade="${folder ? folderShade(open, folder) : binderShade(open)}">
          <div class="binder-title">
            ${folder ? `<button type="button" class="folder-mini" data-folder-act="color" data-binder="${open.id}" data-id="${folder.id}" title="Change color" aria-label="Change color">${I('folder')}</button>${tapeHTML(folder, 'big', open.id)}`
              : `<button type="button" class="binder-mini" data-binder-act="color" data-id="${open.id}" title="Change color" aria-label="Change color">${I('binder')}</button>${tapeHTML(open, 'big')}`}
            ${menu}
          </div>
          <div class="row tight">${folder ? '' : `<button class="btn secondary" id="newFolder">${I('folder')} New folder</button>`}${sortHTML}</div>
        </div>
        ${dragHint ? body.replace('</p>', '</p>' + dragHint) : body}
      </section>`;
      const nf = app.querySelector('#newFolder'); if (nf) nf.onclick = () => newFolderFlow(open.id);
      app.querySelectorAll('[data-folder-act]').forEach(b => b.onclick = e => folderAction(b.dataset.folderAct, b.dataset.binder, b.dataset.id, e));
      wireBinderDrops();
      if (custom) {
        wireReorder(app.querySelector('.folder-grid'), el => el.dataset.folder, ids => saveFolderOrder(open.id, ids));
        app.querySelectorAll('.set-grid').forEach(g => wireReorder(g, el => el.dataset.set, saveSetOrder));
      }
    } else {
      const binders = sortBinders(groups.filter(g => g.binder), mode);
      const loose = groups.find(g => !g.binder).sets;
      app.innerHTML = `<section class="creations">
        <div class="page-head"><h1>Your creations</h1><div class="row tight"><button class="btn secondary" id="newBinder">${I('binder')} New binder</button><a class="btn primary" href="#create">${I('plus')} New</a></div></div>
        <div class="lib-bar"><p class="lib-count">${esc(setCount(list.length))}${binders.length ? ' · ' + esc(binderCount(binders.length)) : ''}</p>${sortHTML}</div>
        ${dragHint}
        ${binders.length ? `<h2 class="section-label">Binders</h2>
          <div class="grid binder-grid">${binders.map(g => binderCardHTML(g.binder, g.sets)).join('')}</div>` : ''}
        ${binders.length ? `<h2 class="section-label">${loose.length || pending.length ? 'Not in a binder' : ''}</h2>` : ''}
        ${loose.length || pending.length ? `<div class="grid set-grid">${pending.map(jobTileHTML).join('')}${loose.map(tileHTML).join('')}</div>`
          : binders.length ? `<p class="hint">Every set is in a binder.</p>` : ''}
        ${!binders.length && list.length > 1 ? `<p class="hint binder-tip">${I('binder')} Tip: make a binder to keep sets for one class together.</p>` : ''}
      </section>`;
      app.querySelector('#newBinder').onclick = () => newBinderFlow();
      wireBinderDrops();
      if (custom) {
        wireReorder(app.querySelector('.binder-grid'), el => el.dataset.binder, saveBinderOrder);
        wireReorder(app.querySelector('.set-grid'), el => el.dataset.set, saveSetOrder);
      }
    }
    app.querySelector('#sortSel').onchange = e => { const next = Binders.sortMode(e.target.value); if (next === 'custom') startCustomOrder(u, list, mode); u.setSort = next; saveUser(u); renderCreations(openId, folderId); };
    app.querySelectorAll('[data-binder-act]').forEach(b => b.onclick = e => binderAction(b.dataset.binderAct, b.dataset.id, e));
    app.querySelectorAll('.binder-tape').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); editTape(b); });
    wireTiles();
    wireJobs(app);
  }
  const setCount = n => (n === 1 ? '1 set' : `${n} sets`);
  const binderCount = n => (n === 1 ? '1 binder' : `${n} binders`);
  // Binders follow the set sort where it means something for a binder: its own age, its name, or its most recently used set.
  function sortBinders(groups, mode) {
    const latest = g => Math.max(g.binder.createdAt || 0, ...g.sets.map(c => c.updatedAt || c.createdAt || 0));
    const by = {
      newest: (a, b) => (b.binder.createdAt || 0) - (a.binder.createdAt || 0),
      oldest: (a, b) => (a.binder.createdAt || 0) - (b.binder.createdAt || 0),
      recent: (a, b) => latest(b) - latest(a),
    }[mode];
    return by ? groups.slice().sort(by) : groups; // name and progress: alphabetical, as Binders.group gives them
  }

  // The tape name tag. Pressing it turns it into a text box to rename the binder there and then.
  // For a folder, pass its binder's id too.
  function tapeHTML(b, size = '', binderId = '') {
    return `<button type="button" class="binder-tape ${size}" data-id="${b.id}"${binderId ? ` data-binder="${binderId}"` : ''}${b.name.length > 12 ? ' data-long' : ''} title="${binderId ? 'Rename folder' : 'Rename binder'}"><span class="binder-name">${esc(b.name)}</span></button>`;
  }
  // A binder drawn as a ring binder: sheets peeking out (more sets, more sheets), three rings on the spine,
  // the tape label across the cover, and stickers showing the emojis of the first sets inside.
  function binderCardHTML(b, sets) {
    const sheets = Math.min(3, sets.length);
    const stickers = sets.slice(0, 3).map((c, i) => `<span class="binder-sticker" data-i="${i}">${esc(Cover.emoji(c))}</span>`).join('');
    return `<article class="binder-card" data-binder="${b.id}" data-shade="${binderShade(b)}">
      <a class="binder-art" href="#creations/${b.id}" aria-label="${esc(t('Open binder'))}: ${esc(b.name)}" data-no-i18n>
        <span class="binder-sheets" data-n="${sheets}" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="binder-cover" aria-hidden="true"><span class="binder-spine"></span><span class="binder-rings"><i></i><i></i><i></i></span><span class="binder-stickers">${stickers}</span></span>
      </a>
      ${tapeHTML(b)}
      <div class="binder-foot">
        <a href="#creations/${b.id}" class="binder-count">${esc(setCount(sets.length))}</a>
        <details class="menu"><summary aria-label="More">${I('more')}</summary><div class="menu-list">
          <a href="#creations/${b.id}">${I('binder')} Open</a>
          <button data-binder-act="rename" data-id="${b.id}">${I('pencil')} Rename binder</button>
          <button data-binder-act="color" data-id="${b.id}">${I('palette')} Change color</button>
          <button data-binder-act="delete" data-id="${b.id}" class="danger">${I('trash')} Delete binder</button>
        </div></details>
      </div>
    </article>`;
  }

  function editTape(btn) {
    const u = currentUser(), parent = btn.dataset.binder ? Binders.find(u, btn.dataset.binder) : null;
    const b = parent ? Binders.findFolder(parent, btn.dataset.id) : Binders.find(u, btn.dataset.id); if (!b) return;
    const problem = v => (parent ? Binders.folderNameProblem(parent, v, b.id) : Binders.nameProblem(u, v, b.id));
    const inp = document.createElement('input');
    inp.className = 'binder-tape-input ' + (btn.classList.contains('big') ? 'big' : '');
    inp.value = b.name; inp.maxLength = Binders.MAX_NAME; inp.setAttribute('aria-label', t(parent ? 'Folder name' : 'Binder name'));
    btn.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      if (save && Binders.cleanName(inp.value) !== b.name) {
        const why = problem(inp.value);
        if (why) toast(t(why), 3500); else { b.name = Binders.cleanName(inp.value); saveUser(u); }
      }
      route();
    };
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); };
    inp.onblur = () => finish(true);
  }

  // Ask for a name; returns the new binder or null.
  async function newBinderFlow() {
    const u = currentUser();
    const v = await modal({ title: 'New binder', okText: 'Create', body: `<input class="input" maxlength="${Binders.MAX_NAME}" placeholder="e.g. Biology">` });
    if (v == null) return null;
    const why = Binders.nameProblem(u, v);
    if (why) { toast(t(why), 3500); return null; }
    const b = { id: uid(), name: Binders.cleanName(v), createdAt: Date.now() };
    u.binders = Binders.list(u).concat([b]); saveUser(u);
    if (/^#creations/.test(location.hash)) route();
    return b;
  }

  async function binderAction(action, id, e) {
    const details = e.target.closest('details'); if (details) details.open = false;
    const u = currentUser(), b = Binders.find(u, id); if (!b) return;
    if (action === 'folder') return newFolderFlow(id);
    if (action === 'color') { const c = await pickColor(String(binderShade(b))); if (c != null && c !== 'binder') { b.color = c; saveUser(u); route(); } return; }
    if (action === 'rename') {
      const v = await modal({ title: 'Rename binder', okText: 'Save', body: `<input class="input" maxlength="${Binders.MAX_NAME}" value="${esc(b.name)}">` });
      if (v == null) return;
      const why = Binders.nameProblem(u, v, b.id);
      if (why) return toast(t(why), 3500);
      b.name = Binders.cleanName(v); saveUser(u); route();
    } else if (action === 'delete') {
      const inside = mine(await Store.all(), u).filter(c => Binders.of(u, c) === id);
      const ok = await modal({ title: t('Delete binder "{name}"?', { name: b.name }), userTitle: true, okText: 'Delete binder', body: `<p>${inside.length ? 'The sets inside stay in Your creations. Only the binder goes.' : 'This binder is empty.'}</p>` });
      if (!ok) return;
      for (const c of inside) { Sync.place(c, '', ''); await putC(c); }
      u.binders = Binders.list(u).filter(x => x.id !== id); saveUser(u);
      toast('Binder deleted');
      if (location.hash.startsWith(`#creations/${id}`)) location.hash = '#creations'; else route();
    }
  }

  // Put a set in a binder (and optionally one of its folders); empty binderId takes it out of any binder.
  async function moveToBinder(c, binderId, folderId = '') {
    const u = currentUser();
    if ((Binders.of(u, c) || '') === (binderId || '') && (Binders.folderOf(u, c) || '') === (folderId || '')) return;
    Sync.place(c, binderId, folderId);
    await putC(c);
    const b = Binders.find(u, binderId), f = folderId ? Binders.findFolder(b, folderId) : null;
    toast(f ? t('Moved to {name}', { name: `${b.name} › ${f.name}` }) : b ? t('Moved to {name}', { name: b.name }) : 'Taken out of the binder');
    route();
  }
  // Every binder, each followed by its folders ("Biology › Plants"), then "Not in a binder" and "New binder…".
  async function moveFlow(c) {
    const u = currentUser(), cb = Binders.of(u, c), cf = Binders.folderOf(u, c);
    const cur = cb ? (cf ? `${cb}/${cf}` : cb) : '__none';
    const options = [];
    for (const b of Binders.ordered(u)) {
      options.push({ value: b.id, label: b.name, icon: I('binder'), user: true });
      for (const f of Binders.orderedFolders(b)) options.push({ value: `${b.id}/${f.id}`, label: `${b.name} › ${f.name}`, icon: I('folder'), user: true, sub: true });
    }
    options.push({ value: '__none', label: 'Not in a binder', icon: I('library') }, { value: '__new', label: 'New binder…', icon: I('plus') });
    const v = await modal({ title: 'Move to binder', options, current: cur, onOpen(m) {
      m.querySelectorAll('.opt').forEach((o, i) => { if (options[i].user) o.querySelector('b').setAttribute('data-no-i18n', ''); if (options[i].sub) o.classList.add('sub'); });
    } });
    if (v == null) return;
    if (v === '__new') { const b = await newBinderFlow(); if (b) moveToBinder(c, b.id); return; }
    if (v === '__none') return moveToBinder(c, '');
    const [bid, fid] = v.split('/');
    moveToBinder(c, bid, fid || '');
  }

  const folderCount = n => (n === 1 ? '1 folder' : `${n} folders`);
  // A folder inside a binder, drawn as a file folder: a back panel with a tab, sheets standing up inside, and a
  // front flap with a paper label (press it to rename). It takes its binder's colour.
  function folderCardHTML(b, f, sets) {
    const sheets = Math.min(3, sets.length);
    const stickers = sets.slice(0, 3).map((c, i) => `<span class="binder-sticker" data-i="${i}">${esc(Cover.emoji(c))}</span>`).join('');
    return `<article class="folder-card" data-binder="${b.id}" data-folder="${f.id}" data-shade="${folderShade(b, f)}">
      <a class="folder-art" href="#creations/${b.id}/${f.id}" aria-label="${esc(t('Open folder'))}: ${esc(f.name)}" data-no-i18n>
        <span class="folder-back" aria-hidden="true"></span>
        <span class="binder-sheets folder-sheets" data-n="${sheets}" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="folder-front" aria-hidden="true"><span class="binder-stickers">${stickers}</span></span>
      </a>
      ${tapeHTML(f, '', b.id)}
      <div class="binder-foot">
        <a href="#creations/${b.id}/${f.id}" class="binder-count">${esc(setCount(sets.length))}</a>
        <details class="menu"><summary aria-label="More">${I('more')}</summary><div class="menu-list">
          <a href="#creations/${b.id}/${f.id}">${I('folder')} Open</a>
          <button data-folder-act="rename" data-binder="${b.id}" data-id="${f.id}">${I('pencil')} Rename folder</button>
          <button data-folder-act="color" data-binder="${b.id}" data-id="${f.id}">${I('palette')} Change color</button>
          <button data-folder-act="delete" data-binder="${b.id}" data-id="${f.id}" class="danger">${I('trash')} Delete folder</button>
        </div></details>
      </div>
    </article>`;
  }
  async function newFolderFlow(binderId) {
    const u = currentUser(), b = Binders.find(u, binderId); if (!b) return null;
    const v = await modal({ title: 'New folder', okText: 'Create', body: `<input class="input" maxlength="${Binders.MAX_NAME}" placeholder="e.g. Unit 1">` });
    if (v == null) return null;
    const why = Binders.folderNameProblem(b, v);
    if (why) { toast(t(why), 3500); return null; }
    const f = { id: uid(), name: Binders.cleanName(v), createdAt: Date.now() };
    b.folders = Binders.folders(b).concat([f]); saveUser(u);
    if (/^#creations/.test(location.hash)) route();
    return f;
  }
  async function folderAction(action, binderId, id, e) {
    const details = e.target.closest('details'); if (details) details.open = false;
    const u = currentUser(), b = Binders.find(u, binderId), f = Binders.findFolder(b, id); if (!f) return;
    if (action === 'color') {
      const c = await pickColor(validColor(f.color) ? String(f.color) : 'binder', binderShade(b));
      if (c == null) return;
      if (c === 'binder') delete f.color; else f.color = c;
      saveUser(u); route(); return;
    }
    if (action === 'rename') {
      const v = await modal({ title: 'Rename folder', okText: 'Save', body: `<input class="input" maxlength="${Binders.MAX_NAME}" value="${esc(f.name)}">` });
      if (v == null) return;
      const why = Binders.folderNameProblem(b, v, f.id);
      if (why) return toast(t(why), 3500);
      f.name = Binders.cleanName(v); saveUser(u); route();
    } else if (action === 'delete') {
      const inside = mine(await Store.all(), u).filter(c => Binders.folderOf(u, c) === id && Binders.of(u, c) === binderId);
      const ok = await modal({ title: t('Delete folder "{name}"?', { name: f.name }), userTitle: true, okText: 'Delete folder', body: `<p>${inside.length ? 'The sets inside stay in the binder. Only the folder goes.' : 'This folder is empty.'}</p>` });
      if (!ok) return;
      for (const c of inside) { Sync.place(c, binderId, ''); await putC(c); }
      b.folders = Binders.folders(b).filter(x => x.id !== id); saveUser(u);
      toast('Folder deleted');
      if (location.hash === `#creations/${binderId}/${id}`) location.hash = `#creations/${binderId}`; else route();
    }
  }


  // ---------- Custom order: drag binders, folders and sets by their handle ----------
  // Pointer events, so it works with a mouse, a finger or a pen; the arrow keys move a focused handle too.
  // onSave(ids) gets the grid's ids in their new order.
  function wireReorder(grid, idOf, onSave) {
    if (!grid) return;
    const items = () => [...grid.children].filter(el => idOf(el));
    const save = () => onSave(items().map(idOf));
    for (const item of items()) {
      const grip = document.createElement('button');
      grip.type = 'button'; grip.className = 'grip'; grip.draggable = false;
      grip.title = t('Drag to reorder'); grip.setAttribute('aria-label', t('Drag to reorder'));
      grip.innerHTML = I('grip');
      item.prepend(grip); item.classList.add('can-reorder');
      grip.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.preventDefault(); e.stopPropagation();
        const start = item.getBoundingClientRect(), offX = e.clientX - start.left, offY = e.clientY - start.top;
        let moved = false, px = e.clientX, py = e.clientY, raf = 0, scroller = 0;
        item.classList.add('lifting'); grid.classList.add('reordering');
        const place = () => {
          item.style.transform = '';
          const base = item.getBoundingClientRect();
          item.style.transform = `translate(${px - offX - base.left}px, ${py - offY - base.top}px) scale(1.03)`;
        };
        const move = ev => {
          if (ev.pointerId !== e.pointerId) return;
          px = ev.clientX; py = ev.clientY;
          if (Math.abs(px - e.clientX) + Math.abs(py - e.clientY) > 4) moved = true;
          // The card under the pointer swaps places with the one being dragged.
          const over = items().find(el => { if (el === item) return false; const r = el.getBoundingClientRect(); return px > r.left && px < r.right && py > r.top && py < r.bottom; });
          if (over) {
            const list = items(), from = list.indexOf(item), to = list.indexOf(over);
            grid.insertBefore(item, from < to ? over.nextSibling : over);
          }
          cancelAnimationFrame(raf); raf = requestAnimationFrame(place);
          clearInterval(scroller);
          const edge = py < 70 ? -1 : py > innerHeight - 70 ? 1 : 0;
          if (edge) scroller = setInterval(() => { scrollBy(0, edge * 14); place(); }, 16);
        };
        const end = () => {
          removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
          cancelAnimationFrame(raf); clearInterval(scroller);
          item.classList.remove('lifting'); grid.classList.remove('reordering'); item.style.transform = '';
          if (moved) save();
        };
        // Listen on the window: moving the card in the page would drop a pointer capture on its handle.
        addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
      });
      grip.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
      grip.addEventListener('keydown', e => {
        const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!dir) return;
        e.preventDefault();
        const list = items(), i = list.indexOf(item), j = i + dir;
        if (j < 0 || j >= list.length) return;
        grid.insertBefore(item, dir < 0 ? list[j] : list[j].nextSibling);
        grip.focus(); save();
      });
    }
  }
  // Saving each kind of order. Sets: only the ones on screen moved, so they're merged into the full order.
  function saveBinderOrder(ids) { const u = currentUser(); u.binders = Binders.arrange(Binders.list(u), ids); saveUser(u); }
  function saveFolderOrder(binderId, ids) { const u = currentUser(), b = Binders.find(u, binderId); if (!b) return; b.folders = Binders.arrange(Binders.folders(b), ids); saveUser(u); }
  async function saveSetOrder(ids) {
    const u = currentUser();
    const all = Binders.sort(mine(await Store.all(), u), 'custom', null, u.setOrder).map(c => c.id);
    u.setOrder = Binders.mergeOrder(all, ids); saveUser(u);
  }
  // Switching to Custom for the first time starts from what's on screen now, so nothing jumps around.
  function startCustomOrder(u, list, oldMode) {
    if (u.customOrderSet) return;
    u.setOrder = Binders.sort(list, oldMode, setProgress, u.setOrder).map(c => c.id);
    const groups = sortBinders(Binders.group(u, []).filter(g => g.binder).map(g => Object.assign(g, { sets: list.filter(c => Binders.of(u, c) === g.binder.id) })), oldMode);
    u.binders = Binders.arrange(Binders.list(u), groups.map(g => g.binder.id));
    for (const b of u.binders) if (b.folders) b.folders = Binders.orderedFolders(b);
    u.customOrderSet = true;
  }

  // Desktop: drag a set tile onto a binder (or, inside a binder, onto a folder) to file it.
  function wireBinderDrops() {
    app.querySelectorAll('.set-grid .tile:not(.job-tile)').forEach(tile => {
      const id = tile.dataset.set; if (!id) return;
      tile.draggable = true;
      tile.ondragstart = e => { if (tile.classList.contains('lifting')) return e.preventDefault(); e.dataTransfer.setData('text/x-notely-set', id); e.dataTransfer.effectAllowed = 'move'; tile.classList.add('dragging'); app.classList.add('drag-on'); };
      tile.ondragend = () => { tile.classList.remove('dragging'); app.classList.remove('drag-on'); };
    });
    app.querySelectorAll('.binder-card, .folder-card').forEach(card => {
      card.ondragover = e => { if (e.dataTransfer.types.includes('text/x-notely-set')) { e.preventDefault(); card.classList.add('drop'); } };
      card.ondragleave = e => { if (!card.contains(e.relatedTarget)) card.classList.remove('drop'); };
      card.ondrop = async e => {
        e.preventDefault(); card.classList.remove('drop'); app.classList.remove('drag-on');
        const c = await Store.get(e.dataTransfer.getData('text/x-notely-set'));
        if (c) moveToBinder(c, card.dataset.binder, card.dataset.folder || '');
      };
    });
  }

  function wireTiles() { app.querySelectorAll('[data-action]').forEach(b => b.onclick = e => tileAction(b.dataset.action, b.dataset.id, e)); }

  function tileHTML(c) {
    const st = c.stats || {};
    const best = [];
    if (st.notemonBest) best.push(`Notemon ${st.notemonBest}/5`);
    if (st.lectures) best.push(`Lecture heard ${st.lectures}x`);
    const prepping = prep.get(c.id);
    const lectureNote = prepping ? `<span class="tile-prep"><span class="spinner"></span> ${esc(prepping.text)}</span>` : (c.lecture ? `<span class="tile-prep ok">${I('check')} Lecture ready</span>` : '');
    const cover = c.cover ? `style="background-image:url(${c.cover})"` : '';
    return `<article class="tile" data-set="${c.id}">
      <div class="tile-cover" ${cover}>${c.cover ? '' : Cover.html(c)}</div>
      <div class="tile-body">
        ${kickerHTML(c)}
        <div class="tile-title-row">
          <h2>${esc(c.name)}</h2>
          <details class="menu"><summary aria-label="More">${I('more')}</summary><div class="menu-list">
            <button data-action="rename" data-id="${c.id}">${I('pencil')} Rename</button>
            <button data-action="view" data-id="${c.id}">${I('layers')} View cards</button>
            <button data-action="move" data-id="${c.id}">${I('binder')} Move to binder</button>
            <button data-action="delete" data-id="${c.id}" class="danger">${I('trash')} Delete</button>
          </div></details>
        </div>
        <p class="tile-sub">${esc(c.subject || '')}</p>
        <p class="tile-meta">${cardsLabel(c)} · ${questionCount(c)} questions${best.length ? ' · ' + best.join(' · ') : ''}</p>
        ${lectureNote}
        <div class="row tile-actions">
          ${roadmapButton(c)}
          ${nmUnlocked(c) ? `<a class="btn battle" href="#notemon/${c.id}">${I('notemon')} Notemon</a>` : nmLockedBtn(c, 'Notemon')}
          <a class="btn secondary" href="#lecture/${c.id}">${I('lecture')} Lecture</a>
        </div>
      </div>
    </article>`;
  }

  // The set's main button follows its roadmap: green "Roadmap" while learning, a shiny blue "Check" once every
  // topic is mastered and the final check is next, and a shiny gold "Mastered" after passing it.
  function roadmapButton(c) {
    const r = Roadmap.summary(c), st = r ? r.status : 'new';
    if (st === 'check') return `<a class="btn primary shine" href="#roadmap/${c.id}/check">${I('shield')} Check</a>`;
    if (st === 'mastered') return `<a class="btn gold shine" href="#roadmap/${c.id}">${I('trophy')} Mastered</a>`;
    return `<a class="btn primary go" href="#roadmap/${c.id}">${I('route')} Roadmap</a>`;
  }

  // Where the set's roadmap stands: not started, how many topics are mastered, or all of them.
  function kickerHTML(c) {
    const r = Roadmap.summary(c);
    if (r && r.complete) return `<span class="tile-kicker done">${I('award', 'gold')} All ${r.total} topics mastered</span>`;
    if (r && r.status === 'check') return `<span class="tile-kicker next">${I('shield')} All ${r.total} topics mastered · final check next</span>`;
    if (r && r.started) return `<span class="tile-kicker">${I('route')} ${r.mastered} of ${r.total} topics mastered</span>`;
    return `<span class="tile-kicker">${I('route')} Roadmap not started</span>`;
  }

  async function tileAction(action, id, e) {
    const details = e.target.closest('details'); if (details) details.open = false;
    const c = await Store.get(id); if (!c) return;
    const refresh = () => route();
    if (action === 'rename') {
      const v = await modal({ title: 'Rename', okText: 'Save', body: `<input class="input" value="${esc(c.name)}" maxlength="80">` });
      if (v && v.trim()) { c.name = v.trim(); await putC(c); refresh(); }
    } else if (action === 'move') {
      await moveFlow(c);
    } else if (action === 'view') {
      await modal({ title: c.name, userTitle: true, okText: 'Close', body: `<div class="cardlist"><p class="summary">${esc(c.summary || '')}</p>${c.cards.map(k => `<div class="cardrow"><b>${esc(k.front)}</b><span>${esc(k.back)}</span></div>`).join('')}</div>` });
    } else if (action === 'delete') {
      const v = await modal({ title: `Delete "${c.name}"?`, okText: 'Delete', body: '<p>This cannot be undone.</p>' });
      if (v) { await delC(id); toast('Deleted'); refresh(); }
    }
  }

  // ---------- Create ----------
  // A set comes from photos of notes, a typed topic (for things you can't photograph), or both.
  // The form only collects what to make. Pressing Generate hands it to a background job and empties the form,
  // so another set can be started while earlier ones are still being written.
  const createState = { topic: '', name: '', instructions: '', files: [], error: '', errorKind: '', errorLink: null };

  // ---------- Sets being made (background jobs) ----------
  // Each job is one call to Claude with its own AbortController, so several can run at once and each can be cancelled.
  // state: 'running' | 'failed' | 'done'. A done job only lingers as a "Ready" row while you stay on the Create page.
  // Jobs live in memory: closing or reloading the tab stops them (the page asks first).
  const jobs = [];
  const myJobs = () => { const u = currentUser(); return u ? jobs.filter(j => j.owner === u.id) : []; };
  const runningJobs = () => jobs.filter(j => j.state === 'running');
  const jobLabel = j => j.name || j.topic || t('Photos of notes ({n})', { n: j.files.length });
  window.addEventListener('beforeunload', e => { if (runningJobs().length) { e.preventDefault(); e.returnValue = ''; } });

  function jobErrorHTML(j) {
    return `${esc(j.error)}${j.errorLink ? ` <a class="btn primary small" href="${esc(j.errorLink)}" target="_blank" rel="noopener">Add credits</a>` : ''}${j.errorKind === 'auth' ? ' <a class="btn ghost small" href="#settings">Open Settings</a>' : ''}`;
  }
  // A placeholder tile in the Home and Your creations grids while a set is being made, or after it failed.
  function jobTileHTML(j) {
    const failed = j.state === 'failed';
    const cover = j.preview ? `style="background-image:url(${j.preview})"` : '';
    return `<article class="tile job-tile${failed ? ' failed' : ''}" data-job="${j.id}" aria-busy="${!failed}">
      <div class="tile-cover" ${cover}>${j.preview ? '' : I(j.source === 'topic' ? 'book' : 'camera')}</div>
      <div class="tile-body">
        <span class="tile-kicker">${failed ? `${I('info')} Could not make this set` : `<span class="spinner"></span> Being made`}</span>
        <h2 class="job-name">${esc(jobLabel(j))}</h2>
        ${failed ? `<p class="job-error">${jobErrorHTML(j)}</p>` : `<p class="tile-meta">${esc(j.status)}</p>`}
        <div class="row tile-actions">
          ${failed ? `<button class="btn primary" data-job-act="retry" data-id="${j.id}">${I('repeat')} Try again</button>
            <button class="btn secondary" data-job-act="remove" data-id="${j.id}">${I('x')} Remove</button>`
            : `<button class="btn secondary" data-job-act="cancel" data-id="${j.id}">${I('x')} Cancel</button>`}
        </div>
      </div>
    </article>`;
  }
  // One compact row per job on the Create page.
  function jobRowHTML(j) {
    const icon = j.state === 'running' ? '<span class="spinner"></span>' : j.state === 'done' ? I('check') : I('info');
    const detail = j.state === 'running' ? esc(j.status)
      : j.state === 'done' ? esc(`Ready · ${j.cards} cards · ${j.questions} questions`)
      : jobErrorHTML(j);
    const actions = j.state === 'running' ? `<button class="btn small" data-job-act="cancel" data-id="${j.id}">${I('x')} Cancel</button>`
      : j.state === 'done' ? `<a class="btn primary go small" href="#roadmap/${j.setId}">${I('route')} Open</a>`
      : `<button class="btn primary small" data-job-act="retry" data-id="${j.id}">${I('repeat')} Try again</button><button class="btn ghost small" data-job-act="remove" data-id="${j.id}" aria-label="Remove">${I('x')}</button>`;
    return `<li class="job-row ${j.state}" data-job="${j.id}">
      <span class="job-ico">${icon}</span>
      <div class="job-text"><b class="job-name">${esc(jobLabel(j))}</b><small>${detail}</small></div>
      <div class="job-actions">${actions}</div>
    </li>`;
  }
  function jobsListHTML() {
    const list = myJobs();
    if (!list.length) return '';
    const n = list.filter(j => j.state === 'running').length;
    return `<div class="section-head jobs-head"><h2>${n ? `Being made (${n})` : 'Your new sets'}</h2></div>
      <ul class="job-list">${list.map(jobRowHTML).join('')}</ul>
      ${n ? '<p class="hint">You can start another set below, or leave this page. Keep this tab open until they finish.</p>' : ''}`;
  }
  function wireJobs(root) {
    root.querySelectorAll('[data-job-act]').forEach(b => b.onclick = e => {
      e.preventDefault();
      const j = jobs.find(x => x.id === b.dataset.id); if (!j) return;
      const act = b.dataset.jobAct;
      if (act === 'cancel') { if (j.ctrl) j.ctrl.abort(); dropJob(j); toast(`Cancelled "${jobLabel(j)}"`); }
      else if (act === 'remove') dropJob(j);
      else if (act === 'retry') runJob(j);
    });
  }
  function clearDoneJobs() { for (const j of jobs.slice()) if (j.state === 'done') jobs.splice(jobs.indexOf(j), 1); }
  function dropJob(j) {
    const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1);
    if (j.preview) URL.revokeObjectURL(j.preview);
    jobsChanged(true);
  }
  // Redraw what shows the jobs. A status change swaps just that job's row or tile, so typing in the form isn't interrupted.
  // `structure` = a job was added, finished or removed: the job list is redrawn, and Home / Your creations re-render.
  function jobsChanged(structure, j) {
    renderChrome();
    const path = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (path === 'create') {
      const go = app.querySelector('#go');
      if (go) go.innerHTML = `${I('sparkles')} ${runningJobs().length ? 'Generate another' : 'Generate with Claude'}`;
      if (!structure && j) {
        const row = app.querySelector(`.job-row[data-job="${j.id}"]`);
        if (row) { row.outerHTML = jobRowHTML(j); wireJobs(app.querySelector('#jobs')); return; }
      }
      const box = app.querySelector('#jobs');
      if (box) { box.innerHTML = jobsListHTML(); box.hidden = !myJobs().length; wireJobs(box); }
    } else if (path === 'creations' || path === 'home' || !path) {
      if (!structure && j) {
        const tile = app.querySelector(`.job-tile[data-job="${j.id}"]`);
        if (tile) { tile.outerHTML = jobTileHTML(j); wireJobs(app); }
        return;
      }
      route();
    }
  }

  function renderCreate() {
    const s = settings();
    const st = createState;
    app.innerHTML = `<section class="create">
      <h1>Create a study set</h1>
      ${API.hasKey(s.apiKey) ? '' : `<div class="banner">${I('key')}<div>Notely makes sets with your own Claude API key. Add one in <a href="#settings">Settings</a>.</div></div>`}

      <div class="jobs" id="jobs" ${myJobs().length ? '' : 'hidden'}>${jobsListHTML()}</div>

      <p class="lead">Add photos of your notes, type a topic, or both.</p>

      <label class="field"><span>Name <small>(optional, Claude will title it otherwise)</small></span>
        <input class="input" id="name" placeholder="e.g. Chapter 4 – Cell Division" value="${esc(st.name)}" maxlength="80"></label>

      <div class="field"><span>Photos of your notes</span>
        <label class="dropzone" id="drop">
          <input type="file" id="files" accept="image/*" multiple hidden>
          <div class="drop-ico">${I('camera')}</div>
          <div><b>Tap to add photos</b><br><small>or drag &amp; drop · several pages at once is fine</small></div>
        </label>
        <div class="previews" id="previews"></div>
      </div>

      <label class="field"><span>Topic</span>
        <input class="input" id="topic" placeholder="e.g. Animal Farm reading comprehension" maxlength="200" autocomplete="off">
        <small class="hint">For things you can't photograph, like a book you read. Claude adds what it knows about the topic, so check anything that matters.</small></label>

      <label class="field"><span>Special instructions <small>(optional)</small></span>
        <textarea class="input" id="instructions" rows="3" maxlength="1000" placeholder="e.g. Only chapters 1–3, not 4–6."></textarea>
        <small class="hint">Tell Claude what to focus on or skip when it makes your cards and quiz.</small></label>

      <div class="error ${st.errorKind === 'credits' ? 'credits' : ''}" id="error" ${st.error ? '' : 'hidden'}>${st.errorKind === 'credits' ? I('key') : ''}<div>${esc(st.error)}${st.errorLink ? ` <a class="btn primary small" href="${esc(st.errorLink)}" target="_blank" rel="noopener">Add credits</a>` : ''}${st.errorKind === 'auth' ? ' <a class="btn ghost small" href="#settings">Open Settings</a>' : ''}</div></div>
      <div class="row">
        <button class="btn primary big" id="go">${I('sparkles')} ${runningJobs().length ? 'Generate another' : 'Generate with Claude'}</button>
      </div>
      <p class="hint">Photos are compressed in your browser and sent only to the Claude API. Nothing is uploaded anywhere else.</p>
    </section>`;

    const nameEl = app.querySelector('#name');
    nameEl.oninput = () => st.name = nameEl.value;
    const instrEl = app.querySelector('#instructions');
    instrEl.value = st.instructions;
    instrEl.oninput = () => st.instructions = instrEl.value;
    const topicEl = app.querySelector('#topic');
    topicEl.value = st.topic;
    topicEl.oninput = () => st.topic = topicEl.value;
    topicEl.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); generate(); } };
    const fileInput = app.querySelector('#files');
    fileInput.onchange = () => { addFiles(fileInput.files); fileInput.value = ''; };
    const drop = app.querySelector('#drop');
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
    app.querySelector('#go').onclick = generate;
    wireJobs(app.querySelector('#jobs'));
    renderPreviews();
  }
  function addFiles(list) {
    for (const f of list) if (f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)) createState.files.push(f);
    renderPreviews();
  }
  function renderPreviews() {
    const box = app.querySelector('#previews'); if (!box) return;
    box.innerHTML = createState.files.map((f, i) => `<div class="preview"><img src="${URL.createObjectURL(f)}" alt=""><button type="button" class="x" data-rm="${i}" aria-label="Remove">${I('x')}</button><span>${i + 1}</span></div>`).join('');
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { createState.files.splice(+b.dataset.rm, 1); renderPreviews(); });
  }
  // Check the form, hand it to a new background job, and empty the form for the next set.
  function generate() {
    const st = createState, s = settings(), u = currentUser();
    st.error = ''; st.errorKind = ''; st.errorLink = null;
    // Photos, a topic, or both. With a topic, Claude also draws on its own knowledge.
    const topicMode = !!st.topic.trim();
    if (!topicMode && !st.files.length) { st.error = 'Add photos of your notes, type a topic, or both.'; return renderCreate(); }
    if (!API.canGenerate(s.apiKey)) { st.error = 'Add your Claude API key in Settings first.'; st.errorKind = 'auth'; return renderCreate(); }
    const j = {
      id: uid(), owner: u.id, source: topicMode ? 'topic' : 'photos', state: 'running', status: '',
      topic: topicMode ? st.topic.trim() : '', name: st.name.trim(), instructions: st.instructions.trim(),
      files: st.files.slice(),
    };
    if (j.files.length) j.preview = URL.createObjectURL(j.files[0]);
    jobs.push(j);
    st.files = []; st.topic = ''; st.name = ''; st.instructions = '';
    renderCreate();
    window.scrollTo({ top: 0, behavior: 'smooth' }); // the new job's row is at the top of the page
    toast(`Making "${jobLabel(j)}". You can start another set now.`, 3500);
    runJob(j);
  }
  // Make one set. Runs on its own: it reads nothing from the form, so the form is free for the next set.
  async function runJob(j) {
    const s = settings();
    const ctrl = new AbortController(), signal = ctrl.signal;
    Object.assign(j, { ctrl, state: 'running', error: '', errorKind: '', errorLink: null, status: '' });
    // After Cancel (or a retry), this run must not touch the job any more.
    const live = () => j.ctrl === ctrl && !signal.aborted && jobs.includes(j);
    const show = m => { if (live()) { j.status = m; jobsChanged(false, j); } };
    jobsChanged(true);
    try {
      let r, cover = null;
      if (j.topic) {
        // Topic, with or without photos: with them, Claude uses the notes and its own knowledge of the topic.
        const images = [];
        if (j.files.length) {
          show('Compressing photos…');
          for (const f of j.files) { images.push(await API.toBase64(f)); if (!live()) return; }
          cover = await API.thumbnail(j.files[0]);
          if (!live()) return;
        }
        show('Writing your set with Claude…');
        let langName = '';
        try { langName = new Intl.DisplayNames(['en'], { type: 'language' }).of(I18N.lang) || ''; } catch (e) { /* older browsers */ }
        r = await API.generateTopic({ images, topic: j.topic, name: j.name, instructions: j.instructions, langName, apiKey: s.apiKey, model: s.model, signal });
      } else {
        show('Compressing photos…');
        const images = [];
        for (const f of j.files) { images.push(await API.toBase64(f)); if (!live()) return; }
        cover = await API.thumbnail(j.files[0]);
        if (!live()) return;
        show('Reading your notes with Claude…');
        r = await API.generate({ images, name: j.name, instructions: j.instructions, apiKey: s.apiKey, model: s.model, signal });
      }
      if (!live()) return;
      // Before anyone studies it: drop every item that disagrees with the notes or quizzes on something no card teaches.
      show('Double-checking every question…');
      r = await factCheck(r, s, signal);
      if (!live()) return;
      const c = sanitize(r, { name: j.name, cover, owner: j.owner, topic: j.topic });
      // More cards than anyone can study (Claude is asked for at most 40): study only the most important ones.
      if ((c.cards || []).length > Roadmap.CARD_CAP) {
        show('Picking the key cards…');
        await Roadmap.capCards(c, s, signal);
        if (!live()) return;
      }
      await putC(c);
      // The reward goes to whoever started the set, even if someone else is logged in by now.
      const cur = currentUser();
      const owner = cur && cur.id === j.owner ? cur : users().find(x => x.id === j.owner);
      if (owner && owner.stats) { owner.stats.xp += 25; markStep(owner, 'set'); saveUser(owner); }
      Object.assign(j, { state: 'done', ctrl: null, setId: c.id, name: c.name, cards: c.cards.length, questions: c.questions.length + c.written.length, files: [] });
      if (j.preview) { URL.revokeObjectURL(j.preview); j.preview = null; }
      // Only the Create page keeps a "Ready" row; elsewhere the real tile takes the job's place.
      if (!location.hash.startsWith('#create')) jobs.splice(jobs.indexOf(j), 1);
      toast(`Created "${c.name}" · ${c.cards.length} cards, ${c.questions.length + c.written.length} questions`, 4000);
      jobsChanged(true);
      if (s.autoLecture !== false) prepareLecture(c);
    } catch (e) {
      if (!live()) return; // cancelled or removed
      Object.assign(j, { state: 'failed', ctrl: null, error: e.message || String(e), errorKind: e.kind || '', errorLink: e.link || null });
      toast(`Could not make "${jobLabel(j)}"`, 4000);
      jobsChanged(true);
    }
  }
  // The fact check (API.verify) on a freshly generated set. If the check itself fails (network, overload), the
  // set is kept as it is and is checked again when its roadmap opens (Roadmap.audit).
  async function factCheck(r, s, signal) {
    try {
      const v = await API.verify({ notes: r.notes, set: { cards: r.cards, questions: r.questions, written: r.written }, apiKey: s.apiKey, model: s.model, signal });
      // Never let the check empty a set: if it flags nearly everything, something went wrong with the check.
      if ((v.cards || []).length < 2) return r;
      return { ...r, cards: v.cards, questions: v.questions, written: v.written, _checked: true };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      return r;
    }
  }
  function sanitize(r, meta) {
    const topic = x => String(x.topic || '').trim(); // a topic name here; Roadmap.fromNames turns it into an id
    const cards = (r.cards || []).filter(k => k && k.front && k.back).map(k => ({ front: String(k.front).trim(), back: String(k.back).trim(), topic: topic(k),
      wrong: (Array.isArray(k.wrong) ? k.wrong : []).map(x => String(x).trim()).filter(x => x && x !== String(k.back).trim()).slice(0, 3) }));
    // `card`: the front of the card a question tests (kept only when it names one), so Not needed on that card hides it too.
    const fronts = new Set(cards.map(k => k.front.toLowerCase()));
    const card = q => { const f = String(q.card || '').trim(); return f && fronts.has(f.toLowerCase()) ? { card: f } : {}; };
    const questions = (r.questions || []).filter(q => q && q.question && Array.isArray(q.choices) && q.choices.length === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4)
      .map(q => ({ question: String(q.question).trim(), choices: q.choices.map(x => String(x).trim()), answer: q.answer, explanation: String(q.explanation || '').trim(), topic: topic(q), ...card(q) }));
    const written = (r.written || []).filter(q => q && q.question && q.answer)
      .map(q => ({ question: String(q.question).trim(), answer: String(q.answer).trim(), accepted: (Array.isArray(q.accepted) ? q.accepted : []).map(x => String(x).trim()).filter(Boolean), explanation: String(q.explanation || '').trim(), topic: topic(q), ...card(q) }));
    // One name per species (Notemon picks the name that matches whichever species it draws); old replies without a
    // species are skipped, and Notemon makes up a fitting name from the subject instead.
    const kinds = NotemonEngine.SPECIES_KEYS, seen = new Set();
    const monsters = (r.monsters || []).filter(m => m && m.name && kinds.includes(m.species) && !seen.has(m.species) && seen.add(m.species))
      .map(m => ({ species: m.species, name: String(m.name).trim() }));
    const notes = Prompts.notesText(r);
    if (cards.length < 2) throw new Error(meta.topic ? 'Claude could not write enough cards on this topic. Try describing it in more detail.' : 'Claude could not find enough content in these photos. Try clearer or closer photos.');
    const c = {
      id: uid(), createdAt: Date.now(), owner: meta.owner,
      name: meta.name || r.title || 'Untitled notes',
      subject: r.subject || '', summary: r.summary || '',
      emoji: String(r.emoji || '').trim().slice(0, 16), cover: meta.cover,
      ...(meta.topic ? { source: 'topic', topic: meta.topic } : {}),
      // The notes as Claude transcribed them: the source of truth for reviews, the final check and the answer checker.
      ...(notes ? { notes } : {}),
      ...(r._checked ? { checked: Roadmap.AUDIT_V } : {}),
      cards, questions, written, monsters, stats: {}, model: r._model,
    };
    Roadmap.fromNames(c, r.topics);
    return c;
  }

  // The language Claude writes a lecture in, named in English for the prompt ("German", "Simplified Chinese").
  function lectureLangName(code) {
    try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code === 'zh' ? 'zh-Hans' : code) || 'English'; } catch (e) { return 'English'; }
  }

  // Background: write the lecture with Claude, then generate its audio, right after a set is created.
  const prep = new Map(); // creation id -> { text }
  async function prepareLecture(c) {
    if (prep.has(c.id)) return;
    prep.set(c.id, { text: 'Writing lecture…' });
    try {
      const s = settings();
      if (!c.lecture) {
        // Lectures are written and read in the interface language.
        const lang = I18N.lang;
        const r = await API.lecture({ creation: c, apiKey: s.apiKey, model: s.model, langName: lectureLangName(lang) });
        const sections = (r.sections || []).map(x => ({ heading: String(x.heading || '').trim(), paragraphs: (x.paragraphs || []).map(t => String(t).trim()).filter(Boolean) })).filter(x => x.paragraphs.length);
        if (!sections.length) throw new Error('empty lecture');
        c.lecture = { title: r.title || c.name, sections, createdAt: Date.now(), model: r._model, lang };
        c.audioClips = {};
        await putC(c);
      }
      await AudioGen.ensure(c, { save: cc => putC(cc), onProgress: pr => { prep.set(c.id, { text: pr.text }); } });
      toast(`Lecture and audio ready for "${c.name}"`, 4000);
    } catch (e) {
      toast(`Lecture prep for "${c.name}" stopped: ${e.message || e}. Open Lecture to retry.`, 6000);
    } finally { prep.delete(c.id); if (/^#(home|creations)/.test(location.hash) || !location.hash) route(); }
  }

  // ---------- Settings ----------
  // #settings/key (from the getting-started checklist) jumps to the API key field.
  function focusKey() {
    const k = app.querySelector('#key'); if (!k) return;
    app.querySelector('#api-key').scrollIntoView({ block: 'start' });
    k.focus({ preventScroll: true });
  }
  // One list per topic, each row a label on the left and its control on the right. Every control saves the
  // moment it changes (there is no Save button). Rarely needed things sit under "More options".
  function renderSettings() {
    const s = settings(), u = currentUser();
    const row = (label, desc, control, cls = '') => `<div class="set-row ${cls}"><div class="set-text"><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><div class="set-ctl">${control}</div></div>`;
    const toggle = (id, on, disabled) => `<label class="switch"><input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span class="sr-only">On</span></label>`;
    // Lecture voice: the voices for the interface language, since lectures are written in it.
    const vLang = I18N.lang, vOpts = AudioGen.voiceOptions(vLang), vCur = AudioGen.voiceFor(vLang);
    const pwDesc = u.cloud ? 'Use it to log in on any device.' : !u.passHash ? 'Not set' : u.passwordChangedAt ? 'Changed ' + relTime(u.passwordChangedAt) : 'Use it to log in on this device.';
    app.innerHTML = `<section class="settings">
      <h1>Settings</h1>

      <div class="set-profile">
        <button type="button" class="avatar-btn" id="acc-avatar" title="Change avatar">${avatarHTML(u, 'lg')}</button>
        <div class="set-profile-text">
          <div class="name-row"><b class="set-name" data-no-i18n>${esc(u.name)}</b><button class="icon-btn" id="acc-name" title="Change username">${I('pencil')}</button></div>
          <small>${u.cloud ? 'Cloud account · works on every device' : 'Saved on this device only'}</small>
        </div>
        <button class="btn ghost" id="acc-logout" aria-label="Log out">${I('logout')} <span class="set-logout-text">Log out</span></button>
      </div>

      <h2 class="section-label" id="api-key">Claude API key</h2>
      <div class="set-group"><div class="set-block">
        ${API.hosted() ? `<p class="hint">For now Notely makes sets with a shared key, so you don't need one. If you add your own, Notely uses yours instead.</p>`
          : `<p class="hint">Notely makes your sets with your own key. Anthropic bills you directly, usually a few cents per set. <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Get a key</a></p>`}
        <div class="row nowrap"><input class="input" id="key" type="password" placeholder="sk-ant-…" value="${esc(s.apiKey || '')}" autocomplete="off" spellcheck="false" aria-label="Claude API key"><button class="btn secondary" id="show" type="button">Show</button></div>
        <small id="key-status"></small>
      </div></div>

      <h2 class="section-label">Preferences</h2>
      <div class="set-group">
        ${row('Color mode', '', `<div class="mode-switch" role="group" aria-label="Color mode">${[['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']].map(([v, ic, l]) => `<button type="button" data-color-mode="${v}" aria-pressed="${NotelyMode.get() === v}">${I(ic)} ${l}</button>`).join('')}</div>`, 'inline')}
        ${row('Language', '', I18N.selectHTML('boxed'), 'inline')}
        ${row('Lecture voice', 'Reads your lectures aloud.', `<select class="input" id="kokoroVoice" aria-label="Lecture voice">${vOpts.map(([v, n, d]) => `<option value="${v}" ${vCur === v ? 'selected' : ''}>${esc(AudioGen.engineName(vLang))} ${n} · ${d}</option>`).join('')}</select>`)}
        ${row('Make lectures automatically', 'Writes a lecture and its audio each time you create a set.', toggle('autoLecture', s.autoLecture !== false), 'inline')}
        ${row('Install Notely', `<span id="install-status">${Install.status()}</span>`, Install.button('secondary'), 'inline install-row')}
      </div>

      <h2 class="section-label">Password and recovery</h2>
      <div class="set-group">
        ${row('Password', pwDesc, `<button class="btn secondary" id="acc-pass">Change</button>`, 'inline')}
        ${row('Security question', u.recoveryQ ? esc(u.recoveryQ) : 'Not set. It lets you reset a forgotten password.', `<button class="btn secondary" id="acc-q">${u.recoveryQ ? 'Change' : 'Set up'}</button>`, 'inline')}
      </div>

      <h2 class="section-label">Your data</h2>
      <div class="set-group">
        ${row('Back up your sets', u.cloud ? 'Your sets sync to your account. Download a copy to keep as well.' : 'Your sets live in this browser. Download a copy to keep them safe.', `<button class="btn secondary" id="export">${I('download')} Download</button>`, 'inline')}
        ${row('Restore from a backup', 'Adds the sets from a Notely backup file.', `<label class="btn secondary">${I('upload')} Import <input type="file" id="import" accept="application/json" hidden></label>`, 'inline')}
        ${row('Send sets to another account', 'Copy or move your study sets into another Notely account.', `<button class="btn secondary" id="send-sets">${I('switch')} Send</button>`, 'inline')}
        ${u.cloud ? '' : row('Move to another device', 'Downloads your account and sets as one file. Import it on the other device from the log-in screen.', `<button class="btn secondary" id="acc-export">${I('download')} Export account</button>`, 'inline')}
      </div>

      <details class="set-more">
        <summary>${I('chevronRight', 'chev')} More options</summary>
        <div class="set-group">
          ${row('Claude model', 'The model that writes your sets and lectures.', `<select class="input" id="model" aria-label="Claude model">${MODELS.map(([v, l]) => `<option value="${v}" ${s.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
          ${row('Faster lecture audio', !navigator.gpu ? 'Needs a graphics card this browser can use. Not available here.' : AudioGen.engineOf(vLang) === 'kokoro' ? 'Uses your graphics card. The first time, it downloads a 326 MB voice model instead of 92 MB.' : 'Uses your graphics card to make lecture audio.', toggle('audioGpu', s.audioGpu && navigator.gpu, !navigator.gpu), 'inline')}
          ${row('Sample set', 'Adds a ready-made set about photosynthesis to try things out.', `<button class="btn secondary" id="sample">Add</button>`, 'inline')}
        </div>
        <h3 class="set-sub">Local audio helper</h3>
        <p class="hint">For PCs with the Python tools set up: <code>tools\\start_audio_helper.bat</code> makes audio faster and with exact word timing. <span id="helper-status">${s.audioEngine === 'helper' ? 'Checking helper…' : 'Off. Choose Local helper only below to use it.'}</span></p>
        <div class="set-group">
          ${row('Audio engine', '', `<select class="input" id="audioEngine" aria-label="Audio engine">${[['browser', 'In-browser (default)'], ['helper', 'Local helper only']].map(([v, l]) => `<option value="${v}" ${(s.audioEngine === 'helper' ? 'helper' : 'browser') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
          ${row('Helper address', '', `<input class="input" id="helperUrl" value="${esc(s.helperUrl || 'http://localhost:8788')}" aria-label="Helper address" spellcheck="false">`)}
        </div>
        <h3 class="set-sub">Delete</h3>
        <div class="set-group">
          ${row('Delete account', u.cloud ? 'Removes your profile and sets from the cloud. This cannot be undone.' : 'Removes your stats. Your sets stay on this device.', `<button class="btn secondary danger" id="acc-delete">${I('trash')} Delete</button>`, 'inline')}
          ${row('Clear this browser', 'Removes every account, set and setting saved in this browser.', `<button class="btn secondary danger" id="wipe">Clear</button>`, 'inline')}
        </div>
      </details>
    </section>`;

    const save = patch => Store.settings.update(patch);
    // Account
    app.querySelector('#acc-avatar').onclick = async () => { const a = await pickAvatar(u.avatar); if (a) { u.avatar = a; markStep(u, 'avatar'); saveUser(u); renderChrome(); renderSettings(); } };
    app.querySelector('#acc-name').onclick = () => renameFlow(u, renderSettings);
    app.querySelector('#acc-logout').onclick = () => logout(false);
    app.querySelector('#acc-pass').onclick = async () => {
      if (u.cloud) { if (await cloudChangePasswordFlow(u)) toast('Password changed'); return; }
      if (!u.passHash) return toast('Log out and back in to set a password.'); if (await changePasswordFlow(u)) { toast('Password changed'); renderSettings(); }
    };
    app.querySelector('#acc-q').onclick = async () => {
      if (u.cloud) { if (await cloudQuestionFlow(u)) { toast('Security question saved'); renderSettings(); } return; }
      if (!u.passHash) return toast('Log out and back in to set a password first.'); if (await securityQuestionFlow(u)) { toast('Security question saved'); renderSettings(); }
    };
    const accX = app.querySelector('#acc-export'); if (accX) accX.onclick = () => exportAccount(u);
    app.querySelector('#acc-delete').onclick = async () => {
      if (u.cloud) {
        const ok = await modal({ title: `Delete account "${u.name}"?`, okText: 'Delete', body: `<p>Your profile and study sets will be removed from the cloud. This cannot be undone.</p>${pwField('cur', 'Enter your password to confirm')}<div class="error" hidden></div>`,
          onOpen(m, close) { wireEyes(m); m.querySelector('#m-ok').onclick = async () => { try { await Cloud.deleteAccount(m.querySelector('#cur').value); close(true); } catch (err) { showErr(m, err.message); } }; } });
        if (ok) { Store.users.setCurrent(null); toast('Account deleted'); location.hash = '#login'; route(); }
        return;
      }
      const v = u.passHash ? await confirmWithPassword(u, `Delete account "${u.name}"?`, 'Your stats will be removed. Your note sets stay on this device.', 'Delete')
        : await modal({ title: `Delete account "${u.name}"?`, okText: 'Delete', body: '<p>Your stats will be removed. Your note sets stay on this device.</p>' });
      if (v) { Store.users.save(users().filter(x => x.id !== u.id)); Store.users.setCurrent(null); loginTarget = null; toast('Account deleted'); location.hash = '#login'; route(); }
    };

    // API key: saved as you type.
    const key = app.querySelector('#key'), keyStatus = app.querySelector('#key-status');
    const showKeyStatus = () => { keyStatus.textContent = key.value.trim() ? 'Saved. It stays in this browser and is only sent to Anthropic.' : API.hosted() ? 'Using the shared key.' : 'No key yet. Notely needs one to make sets.'; };
    showKeyStatus();
    let keyTimer = null;
    // A newly added key also ticks "Add your Claude API key" on the getting-started checklist (renderChrome).
    const saveKey = () => { save({ apiKey: key.value.trim() }); showKeyStatus(); if (key.value.trim()) renderChrome(); };
    key.oninput = () => { clearTimeout(keyTimer); keyTimer = setTimeout(saveKey, 300); };
    key.onchange = () => { clearTimeout(keyTimer); saveKey(); };
    app.querySelector('#show').onclick = e => { key.type = key.type === 'password' ? 'text' : 'password'; e.currentTarget.textContent = key.type === 'password' ? 'Show' : 'Hide'; };

    // Preferences. Light/Dark applies and is remembered right away (localStorage notely.appearance, see index.html).
    app.querySelectorAll('[data-color-mode]').forEach(b => b.onclick = () => { NotelyMode.set(b.dataset.colorMode); app.querySelectorAll('[data-color-mode]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    app.querySelector('#kokoroVoice').onchange = e => {
      if (vLang === 'en') save({ kokoroVoice: e.target.value });
      else save({ lectureVoices: Object.assign({}, settings().lectureVoices, { [vLang]: e.target.value }) });
      toast('Voice saved. New lectures will use it.');
    };
    const installStatus = () => { const el = app.querySelector('#install-status'); if (el) el.textContent = Install.status(); };
    document.addEventListener('notely:install', installStatus);
    window.addEventListener('hashchange', () => document.removeEventListener('notely:install', installStatus), { once: true });
    app.querySelector('#autoLecture').onchange = e => save({ autoLecture: e.target.checked });
    app.querySelector('#model').onchange = e => save({ model: e.target.value });
    app.querySelector('#audioGpu').onchange = e => save({ audioGpu: e.target.checked });
    app.querySelector('#audioEngine').onchange = e => { save({ audioEngine: e.target.value }); checkHelper(); };
    app.querySelector('#helperUrl').onchange = e => { save({ helperUrl: e.target.value.trim() || 'http://localhost:8788' }); checkHelper(); };
    // The helper lives on localhost, and contacting it makes Chrome ask for local network access.
    // So Notely only looks for it when Audio engine is set to Local helper only.
    const checkHelper = () => {
      const el = app.querySelector('#helper-status');
      if (Store.settings.get().audioEngine !== 'helper') { if (el) el.textContent = 'Off. Choose Local helper only below to use it.'; return; }
      if (el) el.textContent = 'Checking helper…';
      AudioGen.helperHealth(true).then(h => { const el = app.querySelector('#helper-status'); if (el) el.textContent = h ? `Helper is running (voice ${h.voice}, ${h.clips} clips on disk).` : 'Helper not running. Start the helper, or switch Audio engine back to In-browser.'; });
    };
    // Only look for the helper once someone opens More options.
    const more = app.querySelector('.set-more');
    more.addEventListener('toggle', () => { if (more.open && !more.dataset.checked) { more.dataset.checked = '1'; checkHelper(); } });

    // Data
    app.querySelector('#export').onclick = async () => {
      const blob = new Blob([JSON.stringify({ notely: 2, users: users(), creations: await Store.all() })], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `notely-${localDay()}.json`; a.click();
    };
    app.querySelector('#import').onchange = async e => {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        const list = data.creations || data;
        let n = 0;
        for (const c of list) if (c && c.id && Array.isArray(c.cards)) { markDeleted(c.id, false); await putC(c); n++; }
        if (Array.isArray(data.users)) { const cur = users(); for (const iu of data.users) if (iu && iu.id && !cur.some(x => x.id === iu.id)) cur.push(iu); Store.users.save(cur); }
        toast(`Imported ${n} set${n === 1 ? '' : 's'}`);
      } catch (err) { toast('Import failed: ' + err.message); }
    };
    app.querySelector('#sample').onclick = async () => { await putC(await sampleCreation(u)); toast('Sample added'); };
    app.querySelector('#send-sets').onclick = () => sendSetsFlow(u);
    app.querySelector('#wipe').onclick = async () => {
      const v = await modal({ title: 'Delete everything?', okText: 'Delete all', body: '<p>All accounts, note sets and settings will be removed from this browser.</p>' });
      if (v) { await Store.clear(); localStorage.clear(); try { sessionStorage.clear(); } catch (e) { /* ignore */ } toast('All data deleted'); location.hash = '#signup'; route(); }
    };
  }

  // ---------- Roadmap / Notemon / Lecture ----------
  const PLAY = {
    roadmap: { name: 'Roadmap', icon: 'route' },
    notemon: { name: 'Notemon', icon: 'notemon' },
    lecture: { name: 'Lecture', icon: 'lecture' },
  };
  async function renderPlay(id, kind, sub) {
    const c = await Store.get(id);
    if (!c) { app.innerHTML = `<section class="empty"><p>That set no longer exists.</p><a class="btn primary" href="#creations">Back</a></section>`; return; }
    const m = PLAY[kind];
    // Inside a roadmap step, Back leads to the roadmap; elsewhere to the set list.
    // A battle started from the Notemon page or Home goes back there.
    const backTo = kind === 'notemon' ? battleFrom : 'creations';
    const back = kind === 'roadmap' && sub ? `<a class="btn ghost" href="#roadmap/${c.id}">${I('arrowLeft')} Roadmap</a>` : `<a class="btn ghost" href="#${backTo}">${I('arrowLeft')} Back</a>`;
    const other = kind !== 'roadmap' ? `<a class="btn ghost" href="#roadmap/${c.id}">${I('route')} Roadmap</a>`
      : nmUnlocked(c) ? `<a class="btn battle small" href="#notemon/${c.id}">${I('swords')} Notemon battle</a>` : nmLockedBtn(c, 'Notemon battle', 'small');
    app.innerHTML = `<section class="play ${kind === 'roadmap' && !sub ? 'wide' : ''}">
      <div class="play-head">
        ${back}
        <div class="play-title"><b>${esc(c.name)}</b><span>${I(m.icon)} ${esc(m.name)}</span></div>
        ${sub ? '<span></span>' : other}
      </div>
      <div class="game" id="game"></div>
    </section>`;
    const root = app.querySelector('#game');
    const u = currentUser();
    if (kind === 'lecture') {
      const s = settings();
      cleanup = Lecture.render(root, c, {
        settings: s,
        saveSettings: patch => Store.settings.update(patch),
        lang: () => I18N.lang,
        generate: () => API.lecture({ creation: c, apiKey: s.apiKey, model: s.model, langName: lectureLangName(I18N.lang) }),
        save: cc => putC(cc),
        done: r => onDone(c, r),
        started: () => { const me = currentUser(); if (me && markStep(me, 'lecture')) { saveUser(me); renderChrome(); } },
        confirm: (title, text) => modal({ title, okText: 'Rewrite', body: `<p>${esc(text)}</p>` }),
        exportForAudio: cc => {
          const blob = new Blob([JSON.stringify({ notely: 2, creations: [{ id: cc.id, name: cc.name, lecture: cc.lecture }] })], { type: 'application/json' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
          a.download = `lecture-${cc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'set'}.json`; a.click();
          toast('Downloaded. Run tools/make_audio.py on that file, then push the audio folder.', 5000);
        },
      });
      return;
    }
    if (kind === 'roadmap') {
      cleanup = Roadmap.render(root, c, {
        settings,
        save: cc => putC(cc),
        done: r => onDone(c, r),
        toast,
        confirm: (title, text, okText) => modal({ title, okText, body: `<p>${esc(text)}</p>` }),
      }, sub);
      return;
    }
    if (!nmUnlocked(c)) { renderNotemonLocked(root, c); return; }
    const ctx = {
      done: r => onDone(c, r),
      player: () => avatarHTML(u, 'sprite-avatar'),
      restart: () => { if (cleanup) cleanup(); cleanup = Games.notemon(root, c, ctx); },
    };
    cleanup = Games.notemon(root, c, ctx);
  }

  // A set that isn't Mastered yet can't be battled: say why, show how far along its roadmap is, and link to it.
  function renderNotemonLocked(root, c) {
    const L = nmLockInfo(c), r = L.r;
    const pct = r && r.total ? Math.round(r.mastered / r.total * 100) : 0;
    root.innerHTML = `<div class="nm-locked">
      <div class="nm-locked-art" aria-hidden="true">${nmSprite(4, 'shadow')}<span class="nm-locked-badge">${I('lock')}</span></div>
      <h2>Notemon is locked for this set</h2>
      <p class="nm-locked-why">${L.why}</p>
      ${r && r.total ? `<div class="nm-locked-progress"><span class="xpbar"><i style="width:${pct}%"></i></span><small>${r.mastered} of ${r.total} topics mastered</small></div>` : ''}
      <div class="row center"><a class="btn primary go" href="${L.href}">${L.action}</a></div>
    </div>`;
  }

  // ---------- sample ----------
  async function sampleCreation(u) {
    let lecture = null;
    try { const r = await fetch('audio/sample_lecture.json', { cache: 'no-cache' }); if (r.ok) { const L = await r.json(); lecture = { title: L.title, sections: L.sections, createdAt: Date.now(), model: 'sample' }; } } catch (e) { /* offline or file:// */ }
    return {
      lecture,
      id: 'sample-' + uid(), createdAt: Date.now(), owner: u ? u.id : undefined, name: 'Photosynthesis (sample)', subject: 'Biology – Plant Processes', emoji: '🌱',
      summary: 'Photosynthesis converts light energy into chemical energy stored in glucose. It happens in chloroplasts and has two stages: the light-dependent reactions and the Calvin cycle.',
      cover: null, stats: {},
      topics: [
        { id: 't0', name: 'Chloroplasts and the equation' }, { id: 't1', name: 'Light-dependent reactions' },
        { id: 't2', name: 'The Calvin cycle' }, { id: 't3', name: 'Light and pigments' }, { id: 't4', name: 'Leaves and limiting factors' },
      ],
      cards: [
        { front: 'Where does photosynthesis take place?', back: 'In the chloroplasts', topic: 't0' },
        { front: 'Overall equation for photosynthesis', back: '6CO₂ + 6H₂O + light → C₆H₁₂O₆ + 6O₂', topic: 't0' },
        { front: 'Pigment that absorbs light', back: 'Chlorophyll', topic: 't3' },
        { front: 'Where do light-dependent reactions occur?', back: 'Thylakoid membranes', topic: 't1' },
        { front: 'Where does the Calvin cycle occur?', back: 'The stroma', topic: 't2' },
        { front: 'Products of the light-dependent reactions', back: 'ATP, NADPH and O₂', topic: 't1' },
        { front: 'Source of the oxygen released', back: 'Splitting of water (photolysis)', topic: 't1' },
        { front: 'Enzyme that fixes CO₂ in the Calvin cycle', back: 'RuBisCO', topic: 't2' },
        { front: 'Molecule that CO₂ combines with in carbon fixation', back: 'RuBP (ribulose bisphosphate)', topic: 't2' },
        { front: 'Colours of light chlorophyll absorbs best', back: 'Red and blue', topic: 't3' },
        { front: 'Why do leaves look green?', back: 'Green light is reflected, not absorbed', topic: 't3' },
        { front: 'Openings in leaves that let CO₂ in', back: 'Stomata', topic: 't4' },
        { front: 'Three limiting factors of photosynthesis', back: 'Light intensity, CO₂ concentration, temperature', topic: 't4' },
        { front: 'Stack of thylakoids', back: 'Granum (plural grana)', topic: 't0' },
      ],
      questions: [
        { question: 'Which stage of photosynthesis produces ATP and NADPH?', choices: ['Calvin cycle', 'Light-dependent reactions', 'Glycolysis', 'Krebs cycle'], answer: 1, explanation: 'The light-dependent reactions in the thylakoids convert light energy into ATP and NADPH used by the Calvin cycle.', topic: 't1' },
        { question: 'The oxygen released during photosynthesis comes from…', choices: ['Carbon dioxide', 'Glucose', 'Water', 'Chlorophyll'], answer: 2, explanation: 'Photolysis splits water molecules, releasing O₂ as a by-product.', topic: 't1' },
        { question: 'Where does the Calvin cycle take place?', choices: ['Thylakoid membrane', 'Stroma', 'Cytoplasm', 'Mitochondrial matrix'], answer: 1, explanation: 'The Calvin cycle runs in the stroma, the fluid inside the chloroplast.', topic: 't2' },
        { question: 'Which enzyme catalyses carbon fixation?', choices: ['ATP synthase', 'Amylase', 'RuBisCO', 'Catalase'], answer: 2, explanation: 'RuBisCO attaches CO₂ to RuBP, the first step of the Calvin cycle.', topic: 't2' },
        { question: 'A plant is given plenty of light and water but photosynthesis stays slow. The most likely limiting factor is…', choices: ['Chlorophyll colour', 'CO₂ concentration', 'Leaf size', 'Oxygen level'], answer: 1, explanation: 'With light and water abundant, CO₂ availability is the remaining limiting factor.', topic: 't4' },
        { question: 'Why do most leaves appear green?', choices: ['They absorb green light', 'They reflect green light', 'They produce green glucose', 'Green light is the most energetic'], answer: 1, explanation: 'Chlorophyll absorbs red and blue light and reflects green.', topic: 't3' },
        { question: 'CO₂ enters the leaf through the…', choices: ['Cuticle', 'Xylem', 'Stomata', 'Phloem'], answer: 2, explanation: 'Stomata are pores, mostly on the underside of the leaf, that allow gas exchange.', topic: 't4' },
        { question: 'Which of these is a product, not a reactant, of photosynthesis?', choices: ['Carbon dioxide', 'Water', 'Light', 'Glucose'], answer: 3, explanation: 'Glucose and oxygen are the products; CO₂, water and light are inputs.', topic: 't0' },
        { question: 'A stack of thylakoids is called a…', choices: ['Stroma', 'Granum', 'Lamella', 'Cristae'], answer: 1, explanation: 'Grana are stacks of thylakoid discs inside the chloroplast.', topic: 't0' },
        { question: 'Which colours of light drive photosynthesis most effectively?', choices: ['Green and yellow', 'Red and blue', 'Orange and green', 'Ultraviolet only'], answer: 1, explanation: 'Chlorophyll absorbs red and blue wavelengths most strongly.', topic: 't3' },
      ],
      written: [
        { question: 'What green pigment in chloroplasts absorbs light energy?', answer: 'Chlorophyll', accepted: [], explanation: 'Chlorophyll absorbs mostly red and blue light.', topic: 't3' },
        { question: 'Which enzyme attaches CO₂ to RuBP in the Calvin cycle?', answer: 'RuBisCO', accepted: ['Rubisco', 'ribulose bisphosphate carboxylase'], explanation: 'RuBisCO catalyses carbon fixation, the first step of the Calvin cycle.', topic: 't2' },
        { question: 'What are the pores in a leaf that let carbon dioxide in called?', answer: 'Stomata', accepted: ['Stoma', 'Stomates'], explanation: 'Stomata, mostly on the underside of the leaf, allow gas exchange.', topic: 't4' },
        { question: 'What is the splitting of water by light energy called?', answer: 'Photolysis', accepted: [], explanation: 'Photolysis releases oxygen, protons and electrons from water.', topic: 't1' },
        { question: 'In which part of the chloroplast does the Calvin cycle take place?', answer: 'Stroma', accepted: ['The stroma'], explanation: 'The stroma is the fluid around the thylakoids.', topic: 't2' },
      ],
      monsters: [{ species: 'slime', name: 'Chlorophyllis' }, { species: 'bat', name: 'Count Stomatula' }, { species: 'cyclops', name: 'Thylaclops' },
        { species: 'ghost', name: 'Photon Phantom' }, { species: 'dragon', name: 'Glucodrake' }, { species: 'mushroom', name: 'Sporophyll' },
        { species: 'crab', name: 'Calvin Crab' }, { species: 'golem', name: 'RuBisCOlossus' }, { species: 'owl', name: 'Professor Photowl' }, { species: 'kraken', name: 'Stromakraken' }],
    };
  }

  app.innerHTML = '<div class="lec-loading"><span class="spinner"></span></div>';
  // Pages that only list sets can be redrawn after a sync without interrupting anything.
  const listPage = () => /^#?(home|creations(\/[\w-]+)?)?$/.test(location.hash);
  Cloud.init().finally(async () => {
    // On every page load, catch up with the cloud (including sets deleted on another device) before showing
    // anything, so a set is never opened, and saved, from an old copy. A slow or offline sync stops holding
    // the page after a few seconds and finishes in the background.
    const p = Cloud.enabled() && Cloud.profile();
    if (!p) return route();
    let shown = false;
    const sync = syncDown(p).then(changed => { if (shown && changed && listPage()) route(); });
    await Promise.race([sync, new Promise(res => setTimeout(res, 4000))]);
    shown = true; route();
  });
  // Coming back to a tab or installed app that sat in the background: catch up again.
  let hiddenAt = 0, syncing = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const p = Cloud.enabled() && Cloud.profile();
    if (!p || syncing || !hiddenAt || Date.now() - hiddenAt < 30000) return;
    syncing = true;
    try { if (await syncDown(p) && listPage()) route(); } finally { syncing = false; }
  });
})();
