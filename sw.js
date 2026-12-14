// Notely's service worker. It makes Notely installable (Chrome and Edge's "Install app") and lets the
// app open with no internet connection. It never makes anyone wait on an old copy of the app:
//
// - Pages (index.html) always come from the network first. The cached copy is used only offline, or if
//   the network takes longer than a few seconds and a copy is already saved.
// - Files loaded with ?v=N (styles.css, js/*.js, js/lang/*.js) are cached by their full address. index.html
//   bumps N whenever a file changes (see the notely-cache-busting rule), so a new N is a new address and
//   is fetched fresh. Older versions of the same file are deleted when a new one is saved. The saved copy
//   is used at once and quietly re-checked in the background, so a change shipped without a bump still
//   arrives one load later instead of never.
// - Lecture clips in audio/ are named by a hash of their text, so they never change either.
// - Everything else from this site (images, the manifest, audio/manifest.json) comes from the network
//   first and falls back to the saved copy offline.
// - Requests to other sites are not touched at all: the Claude API, Firebase, Google Fonts, the voice
//   models on Hugging Face and jsDelivr go straight to the network as if there were no service worker.
//   (The voice models keep their own cache, 'notely-supertonic-3' and the like, which this file never deletes.)
// - On localhost every request goes to the network first, so local edits show up without bumping ?v=.
//
// Change CACHE's number only when this file's caching rules change; ordinary app updates don't need it.
const CACHE = 'notely-app-1';
const PREFIX = 'notely-app-';
const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(self.location.hostname);
const SCOPE = new URL('./', self.registration.scope).href;          // where index.html is saved
const PAGE_TIMEOUT = 4000;                                           // ms before a slow page falls back to the saved one
// Saved on install besides what index.html loads, so an offline start has its icons.
const EXTRA = ['manifest.webmanifest', 'img/logo.png', 'img/app-icon-192.png', 'img/app-icon-512.png', 'img/icon-maskable-512.png'];

// The same-origin files index.html loads (src="…" / href="…"), so they are ready before the first offline start.
function shellFiles(html) {
  const out = new Set();
  for (const m of html.matchAll(/\s(?:src|href)="([^"#]+)"/g)) {
    const u = new URL(m[1], SCOPE);
    if (u.origin === self.location.origin && u.pathname !== new URL(SCOPE).pathname) out.add(u.href);
  }
  EXTRA.forEach(f => out.add(new URL(f, SCOPE).href));
  return [...out];
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(SCOPE, { cache: 'no-cache' });
      if (!res.ok) return;
      const html = await res.clone().text();
      await cache.put(SCOPE, res);
      // One missing file must not stop the install, so each is saved on its own.
      await Promise.all(shellFiles(html).map(async url => {
        try { const r = await fetch(url, { cache: 'no-cache' }); if (r.ok) await keep(cache, url, r); } catch (e) { /* offline or gone */ }
      }));
    } catch (e) { /* offline while installing: pages are saved as they are visited */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(PREFIX) && n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Saves a response. For a ?v= file, also deletes the saved copies of its other versions.
// Non-page requests never get HTML back on purpose, so an HTML answer (a host's catch-all page) is not saved.
async function keep(cache, url, res) {
  if ((res.headers.get('content-type') || '').includes('text/html')) return;
  const u = new URL(url);
  if (u.searchParams.has('v')) {
    const keys = await cache.keys();
    await Promise.all(keys.filter(k => { const o = new URL(k.url); return o.pathname === u.pathname && o.href !== u.href; }).map(k => cache.delete(k)));
  }
  await cache.put(url, res);
}

const offline = () => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Notely</title><body style="font:16px system-ui;background:#0f141c;color:#e6e9ef;display:grid;place-items:center;min-height:90vh;text-align:center"><p>Notely needs the internet the first time it opens.<br>Connect and reload the page.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function page(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(SCOPE);
  const net = fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async res => {
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) await cache.put(SCOPE, res.clone());
    return res;
  });
  if (!saved || DEV) return net.catch(() => saved || offline());
  // Wait for the network, unless it is slow and a saved copy is ready; the fresh copy is still saved for next time.
  event.waitUntil(net.catch(() => {}));
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(saved), PAGE_TIMEOUT);
    net.then(res => { clearTimeout(timer); resolve(res); }, () => { clearTimeout(timer); resolve(saved); });
  });
}

// Serves the saved copy at once and refreshes it in the background, so that even a file changed without
// a ?v= bump is right from the next load on.
async function savedFirst(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const fresh = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async res => {
    if (res.ok && res.type === 'basic') await keep(cache, req.url, res.clone());
    return res;
  });
  if (hit) { event.waitUntil(fresh.catch(() => {})); return hit; }
  return fresh;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') await keep(cache, req.url, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // other sites: untouched
  if (req.headers.has('range')) return;                      // partial audio requests: let the browser handle them
  if (url.pathname.endsWith('/sw.js')) return;
  if (req.mode === 'navigate') { event.respondWith(page(event)); return; }
  const fixed = url.searchParams.has('v') || /\/audio\/[0-9a-f]{64}\.opus$/.test(url.pathname);
  event.respondWith(fixed && !DEV ? savedFirst(event) : networkFirst(req));
});
