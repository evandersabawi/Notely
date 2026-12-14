// Installable app (PWA): manifest, icons, service worker rules and the install text. Run with `node --test`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// PNG width and height from the file header.
function pngSize(f) { const b = fs.readFileSync(path.join(root, f)); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; }

test('the manifest is installable: name, standalone, start_url and 192/512 icons that exist at their stated size', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.short_name);
  assert.strictEqual(m.display, 'standalone');
  assert.ok(m.start_url && m.scope && m.id);
  const any = m.icons.filter(i => (i.purpose || 'any').includes('any'));
  assert.ok(any.some(i => i.sizes === '192x192') && any.some(i => i.sizes === '512x512'), 'any-purpose 192 and 512 icons');
  assert.ok(m.icons.some(i => i.purpose === 'maskable'), 'a maskable icon');
  [...m.icons, ...(m.screenshots || []), ...(m.shortcuts || []).flatMap(s => s.icons || [])].forEach(i => {
    assert.ok(fs.existsSync(path.join(root, i.src)), i.src);
    assert.strictEqual(pngSize(i.src), i.sizes, i.src);
  });
  (m.screenshots || []).forEach(s => assert.ok(['wide', 'narrow'].includes(s.form_factor), s.src));
});

test('index.html links the manifest and loads install.js before app.js', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  const i = html.indexOf('js/install.js?v='), a = html.indexOf('js/app.js?v=');
  assert.ok(i > 0 && i < a);
  assert.doesNotMatch(html, /github\.io/, 'no links to the old GitHub Pages address');
});

// Runs sw.js with a fake service worker scope and returns its fetch handler.
function loadSW(hostname = 'notely-sdnr.onrender.com') {
  const handlers = {};
  const self = { location: { hostname, origin: `https://${hostname}` }, registration: { scope: `https://${hostname}/` }, addEventListener: (t, fn) => { handlers[t] = fn; } };
  vm.runInNewContext(read('sw.js'), { self, URL, Response: class {}, caches: { open: () => new Promise(() => {}) }, fetch: () => new Promise(() => {}), setTimeout, clearTimeout });
  return handlers;
}
function handled(url, opts = {}) {
  const fetchFn = loadSW(opts.host).fetch;
  let used = false;
  fetchFn({ request: { method: opts.method || 'GET', url, mode: opts.mode || 'no-cors', headers: { has: h => h === 'range' && !!opts.range } }, respondWith: () => { used = true; }, waitUntil() {} });
  return used;
}

test('the service worker leaves other sites, POSTs, partial audio requests and itself alone', () => {
  const O = 'https://notely-sdnr.onrender.com';
  assert.strictEqual(handled('https://api.anthropic.com/v1/messages', { method: 'POST' }), false);
  assert.strictEqual(handled('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'), false);
  assert.strictEqual(handled('https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/x/onnx/vocoder.onnx'), false);
  assert.strictEqual(handled('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js'), false);
  assert.strictEqual(handled(O + '/audio/abc.opus', { range: true }), false);
  assert.strictEqual(handled(O + '/sw.js'), false);
  assert.strictEqual(handled(O + '/', { method: 'POST' }), false);
  assert.strictEqual(handled(O + '/js/app.js?v=46'), true);
  assert.strictEqual(handled(O + '/', { mode: 'navigate' }), true);
});

test('every Install app sentence is translated into all 8 other languages', () => {
  const src = read('js/install.js') + read('js/app.js');
  const keys = ['Install app', 'Install Notely as an app', 'Install Notely', 'You are using the Notely app.',
    'Notely is installed on this device. Open it from your desktop, Start menu or home screen.',
    'Opens in its own window, with an icon on your desktop or home screen, and works offline.',
    'In Safari, tap Share, then Add to Home Screen.',
    'In Chrome or Edge, use the install icon in the address bar, or Install Notely in the browser menu.',
    'Notely is installed. Open it from your desktop, Start menu or home screen.'];
  keys.forEach(k => assert.ok(src.includes(k), `still used in the code: ${k}`));
  for (const code of ['es', 'fr', 'de', 'pt', 'it', 'zh', 'ja', 'ko']) {
    let d = null; vm.runInNewContext(read(`js/lang/${code}.js`), { I18N: { register: (_, x) => { d = x; } } });
    keys.forEach(k => assert.ok(d[k] && d[k] !== k, `${code}: ${k}`));
  }
});
