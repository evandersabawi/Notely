// Installing Notely as an app (Chrome and Edge's "Install app", Android's "Add to home screen").
// It registers the service worker (sw.js), which makes Notely installable and lets it open offline, and
// keeps the browser's install prompt for Notely's own "Install app" buttons. Any element with
// data-install is such a button: clicking it opens the prompt, and it hides itself whenever the browser
// can't offer one (already installed, an unsupported browser, or the prompt was just used).
// Pages that show install state listen for the 'notely:install' event on document.
const Install = (() => {
  let deferred = null;                                    // the browser's saved install prompt
  const inApp = () => ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen'].some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;
  let installed = inApp();
  const canPrompt = () => !!deferred && !installed;
  // iPhone and iPad have no install prompt; people add it from the Share menu instead.
  const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function changed() {
    document.querySelectorAll('[data-install]').forEach(b => { b.hidden = !canPrompt(); });
    document.dispatchEvent(new CustomEvent('notely:install'));
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; changed(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; changed(); });

  // Opens the browser's install prompt. Resolves to 'accepted', 'dismissed' or null (no prompt to show).
  async function prompt() {
    if (!deferred) return null;
    const e = deferred; deferred = null; changed();       // a prompt can only be shown once
    try { await e.prompt(); const { outcome } = await e.userChoice; return outcome; } catch (err) { return null; }
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-install]'); if (b) { e.preventDefault(); prompt(); } });

  // The button markup, hidden until the browser offers an install prompt.
  const button = (cls = 'secondary', label = 'Install app') =>
    `<button type="button" class="btn ${cls} install-btn" data-install ${canPrompt() ? '' : 'hidden'} title="Install Notely as an app">${Icons.icon('install')}<span class="install-label">${label}</span></button>`;

  // One sentence on how things stand on this device, for Settings.
  const status = () => installed ? (inApp() ? 'You are using the Notely app.' : 'Notely is installed on this device. Open it from your desktop, Start menu or home screen.')
    : canPrompt() ? 'Opens in its own window, with an icon on your desktop or home screen, and works offline.'
    : ios() ? 'In Safari, tap Share, then Add to Home Screen.'
    : 'In Chrome or Edge, use the install icon in the address bar, or Install Notely in the browser menu.';

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(err => console.warn('Offline support is unavailable.', err)); });
  }

  return { canPrompt, installed: () => installed, inApp, prompt, button, status };
})();
