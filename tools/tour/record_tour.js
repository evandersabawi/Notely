// Records the tour video on the landing page (img/landing/tour.mp4 and tour-poster.jpg).
//
// It drives the real app in a headless browser: sign up, add a key, add a photo of notes, generate, the roadmap,
// a Notemon turn and the lecture. Claude is not called: the two API requests (the set and its lecture) are
// answered with the sample set from js/app.js and audio/sample_lecture.json, and Firebase is switched off so the
// account stays in the browser. The key typed in is a made-up placeholder.
//
// Needs Node, Playwright and ffmpeg. From the repository root:
//   python -m http.server 8765          (in another terminal)
//   node tools/tour/record_tour.js      (writes the video and prints the chapter times for js/landing.js)
// The notes photo is tools/tour/notes.png, a screenshot of tools/tour/notes.html at 900x1200.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const BASE = process.env.NOTELY_URL || 'http://localhost:8765/';
const OUT = path.join(ROOT, 'img/landing');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'notely-tour-'));
const W = 1280, H = 800;

// ---------- canned Claude answers, built from the app's own sample set ----------
function sampleSet() {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const a = src.indexOf('      topics: [', src.indexOf('async function sampleCreation'));
  const b = src.indexOf('\n', src.indexOf('      monsters: [', a));
  const obj = Function(`return ({${src.slice(a, b)}});`)();
  const name = Object.fromEntries(obj.topics.map(t => [t.id, t.name]));
  const tp = x => ({ ...x, topic: name[x.topic] });
  return {
    title: 'Photosynthesis', subject: 'Biology – Plant Processes',
    summary: 'Photosynthesis converts light energy into chemical energy stored in glucose. It happens in chloroplasts and has two stages: the light-dependent reactions and the Calvin cycle.',
    topics: obj.topics.map(t => t.name), cards: obj.cards.map(tp), questions: obj.questions.map(tp), written: obj.written.map(tp), monsters: obj.monsters,
  };
}
const SET = sampleSet();
const LECTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'audio/sample_lecture.json'), 'utf8'));
const ANSWERS = new Map([
  ...SET.questions.map(q => [q.question, q.choices[q.answer]]),
  ...SET.cards.map(k => [k.front, k.back]),
  ...SET.written.map(q => [q.question, q.answer]),
]);
const reply = obj => JSON.stringify({ id: 'msg_tour', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 0, output_tokens: 0 } });

// A drawn mouse pointer, since headless recordings have none.
const CURSOR = `(() => {
  const add = () => {
    if (document.getElementById('tour-cursor')) return;
    const c = document.createElement('div'); c.id = 'tour-cursor';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10 19z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><i></i>';
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);transition:none';
    const s = document.createElement('style');
    s.textContent = '#tour-cursor svg{position:absolute;left:-5px;top:-3px}#tour-cursor i{position:absolute;left:-16px;top:-16px;width:32px;height:32px;border-radius:50%;border:2px solid #1f6fc2;opacity:0;transform:scale(.4)}#tour-cursor.down i{animation:tourc .45s ease-out}@keyframes tourc{0%{opacity:.9;transform:scale(.4)}100%{opacity:0;transform:scale(1.3)}}';
    document.head.appendChild(s); document.body.appendChild(c);
    const xy = JSON.parse(sessionStorage.getItem('tourxy') || '[640,400]');
    c.style.transform = 'translate(' + xy[0] + 'px,' + xy[1] + 'px)';
    addEventListener('mousemove', e => { c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; sessionStorage.setItem('tourxy', JSON.stringify([e.clientX, e.clientY])); }, true);
    addEventListener('mousedown', () => { c.classList.remove('down'); void c.offsetWidth; c.classList.add('down'); }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();`;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: 'light', locale: 'en-US', recordVideo: { dir: TMP, size: { width: W, height: H } } });
  await ctx.addInitScript(`try { localStorage.setItem('notely.lang', 'en'); } catch (e) {}`);
  await ctx.addInitScript(CURSOR);
  await ctx.route('**/js/firebase-config.js*', r => r.fulfill({ contentType: 'application/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  await ctx.route('https://api.anthropic.com/**', async r => {
    const body = JSON.parse(r.request().postData() || '{}');
    const isLecture = JSON.stringify(body.output_config || {}).includes('"sections"');
    if (!isLecture) await new Promise(res => setTimeout(res, 3200)); // "Reading your notes with Claude…"
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: reply(isLecture ? { title: LECTURE.title, sections: LECTURE.sections } : SET) });
  });
  const p = await ctx.newPage();
  const born = Date.now();
  p.on('pageerror', e => console.log('page error:', e.message));

  const sleep = ms => p.waitForTimeout(ms);
  let mx = W / 2, my = H / 2;
  async function moveTo(sel, { dx = 0, dy = 0, ms = 650 } = {}) {
    const el = typeof sel === 'string' ? p.locator(sel).first() : sel;
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    const x = b.x + b.width / 2 + dx, y = b.y + b.height / 2 + dy;
    const steps = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      await p.mouse.move(mx + (x - mx) * e, my + (y - my) * e);
      await sleep(ms / steps);
    }
    mx = x; my = y;
  }
  async function click(sel, opts) { await moveTo(sel, opts); await sleep(140); await p.mouse.down(); await sleep(60); await p.mouse.up(); await sleep(250); }
  async function type(sel, text, delay = 55) { await click(sel); await p.keyboard.type(text, { delay }); }
  const marks = [];
  const mark = title => { marks.push({ title, t: (Date.now() - born) / 1000 }); console.log('chapter', title); };

  try {
  // 1. Sign up
  await p.goto(BASE + '#signup');
  await p.waitForSelector('#uname'); await sleep(900);
  mark('Sign up');
  await sleep(500);
  await type('#uname', 'maya');
  await type('#new', 'photosynthesis!', 35);
  await type('#conf', 'photosynthesis!', 35);
  await type('#ans', 'Biscuit', 50);
  await click('form button[type=submit]');
  await sleep(1600);

  // 2. Add the key (from the getting-started checklist)
  mark('Add your key');
  await click('text=Add key');
  await sleep(700);
  await type('#key', 'sk-ant-api03-tour-placeholder-key', 22);
  await p.keyboard.press('Tab');
  await sleep(1400);

  // 3. Snap your notes
  mark('Snap your notes');
  await click('.sidebar a[data-nav="create"]');
  await sleep(900);
  await moveTo('#drop');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), (async () => { await sleep(120); await p.mouse.down(); await p.mouse.up(); })()]);
  await chooser.setFiles(path.join(__dirname, 'notes.png'));
  await sleep(1300);
  await click('#go');
  await p.waitForURL(/#creations/, { timeout: 20000 });
  await sleep(2200);

  // 4. Roadmap: a few flash cards, then the quiz
  mark('Follow the roadmap');
  await click('a[href^="#roadmap/"]');
  await sleep(1300);
  await click('#rm-now .btn.primary, .rm-now .btn.primary, .btn.primary.go');
  await sleep(900);
  for (let i = 0; i < 2; i++) {
    await click('#fc'); await sleep(1300);
    await click('#got'); await sleep(700);
  }
  await click('button:has-text("Skip to the quiz")');
  await sleep(1100);
  if (!(await p.locator('.qtext').count())) { await click('.btn.primary.go:visible'); await sleep(1000); }
  for (let i = 0; i < 3; i++) {
    const q = (await p.locator('.qtext').first().innerText()).trim();
    const ans = ANSWERS.get(q);
    if (await p.locator('.choice').count()) {
      const btn = ans ? p.locator('.choice', { hasText: ans }).first() : p.locator('.choice').first();
      await click(btn);
    } else {
      await type('#typed', ans || 'chlorophyll', 70); await sleep(200); await p.keyboard.press('Enter');
    }
    await sleep(1500);
    await click('#next');
    await sleep(600);
  }

  // 5. Notemon, then the lecture
  mark('Battle and listen');
  const id = await p.evaluate(() => (location.hash.split('/')[1]));
  await p.goto(BASE + '#notemon/' + id); await sleep(1300);
  await click('.move.strike');
  await sleep(700);
  {
    const q = (await p.locator('.qtext').first().innerText()).trim();
    const ans = ANSWERS.get(q);
    await click(ans ? p.locator('.choice', { hasText: ans }).first() : p.locator('.choice').first());
  }
  await sleep(2600);
  await p.goto(BASE + '#lecture/' + id); await sleep(1500);
  await click('#play');
  await sleep(6500);
  } catch (e) { await p.screenshot({ path: path.join(TMP, 'failed.png') }); console.log('failed, see', path.join(TMP, 'failed.png')); throw e; }
  const end = (Date.now() - born) / 1000;

  await p.close();
  const raw = await p.video().path();
  await ctx.close(); await browser.close();

  // Trim to the first chapter, encode for the web, take a poster frame.
  const start = marks[0].t - 0.3;
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start), '-to', String(end), '-i', raw, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-movflags', '+faststart', '-an', path.join(OUT, 'tour.mp4')]);
  const at = name => (marks.find(m => m.title === name).t - start);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(at('Follow the roadmap') + 1.8), '-i', path.join(OUT, 'tour.mp4'), '-frames:v', '1', '-q:v', '4', path.join(OUT, 'tour-poster.jpg')]);
  console.log('\nChapters for js/landing.js:');
  marks.forEach(m => console.log(`  ${m.title}: ${(m.t - start).toFixed(1)}`));
  console.log('Length:', (end - start).toFixed(1), 's');
})();
