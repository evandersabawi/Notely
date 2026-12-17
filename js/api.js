// Generation. The browser calls the Claude API directly with the user's own key. When Notely runs on its own
// server (server.js) with a shared key, people without a key of their own go through that server instead:
// it posts to api/claude and the server adds the key, which never reaches the browser.
// Prompts live in js/prompts.js.
// Also contains client-side image compression helpers.
const API = (() => {
  const ENDPOINT = 'https://api.anthropic.com/v1/messages';
  const HOSTED_ENDPOINT = 'api/claude';
  // server.js sets this in index.html when it has a shared key.
  const hosted = () => !!(typeof window !== 'undefined' ? window : globalThis).NOTELY_HOSTED;
  // Can this person generate? With their own key, or with the shared one.
  const hasKey = apiKey => !!apiKey || hosted();
  const { SCHEMA, SYSTEM, LECTURE_SCHEMA, LECTURE_SYSTEM } = Prompts;

  // Models offered to people who bring their own key. Older saved choices map to their successors.
  const MODELS = [
    ['claude-opus-5-5', 'Claude Opus 5.5 (default, best quality)'],
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (cheaper, faster)'],
    ['claude-haiku-5-5', 'Claude Haiku 5.5 (cheapest)'],
    ['claude-fable-5-1', 'Claude Fable 5.1 (most capable, most expensive)'],
  ];
  const DEFAULT_MODEL = 'claude-opus-5-5';
  const RENAMED = { 'claude-opus-5': 'claude-opus-5-5', 'claude-sonnet-5': 'claude-sonnet-5-5' };
  const model = m => { m = RENAMED[m] || m; return MODELS.some(([v]) => v === m) ? m : DEFAULT_MODEL; };

  // Turn an API error into something a student can act on.
  const BILLING_URL = 'https://console.anthropic.com/settings/billing';
  function friendlyError(status, j, shared) {
    const raw = (j && j.error && j.error.message) || '';
    const type = (j && j.error && j.error.type) || '';
    let msg, link = null, kind = 'api';
    // Limits and problems of the shared key are the site's, not the student's.
    if (shared) {
      if (type === 'shared_limit') return Object.assign(new Error(/today/.test(raw)
        ? 'Notely\'s shared Claude key has reached its limit for today. Add your own key in Settings to keep going.'
        : 'You have made a lot of requests this hour. Wait a while, or add your own Claude API key in Settings.'), { kind: 'rate', status, raw });
      if (status === 401 || status === 403 || type === 'billing_error' || type === 'not_configured' || /credit balance|billing/i.test(raw)) {
        return Object.assign(new Error('Notely\'s shared Claude key is not working right now. You can add your own key in Settings to keep going.'), { kind: 'auth', status, raw });
      }
    }
    if (status === 401 || type === 'authentication_error') { msg = 'Your API key was rejected. Check that it is pasted correctly in Settings.'; kind = 'auth'; }
    else if (type === 'billing_error' || /credit balance|purchase credits|plans & billing|billing/i.test(raw)) {
      msg = 'You are out of Claude credits, so nothing can be generated right now. Add credits (about $5 covers many sets) and try again.'; link = BILLING_URL; kind = 'credits';
    }
    else if (status === 403 || type === 'permission_error') { msg = 'This API key is not allowed to use that model. Pick another model in Settings.'; kind = 'auth'; }
    else if (status === 429) { msg = 'Claude is rate-limiting your key for the moment. Wait a minute and try again.'; kind = 'rate'; }
    else if (status === 529 || status >= 500) { msg = 'Claude is overloaded right now. Try again in a few minutes.'; kind = 'busy'; }
    else if (status === 413) { msg = 'Too many or too large photos in one set. Try fewer photos at once.'; }
    else msg = raw || (status + ' error from the Claude API.');
    const err = new Error(msg); err.kind = kind; err.link = link; err.raw = raw; err.status = status;
    return err;
  }

  // Read a streamed (server-sent events) Messages response. Returns { text, after, stopReason, stopDetails, model, usage }.
  // Streaming lets a long set (big topic, many photos) take as long as it needs without the request timing out.
  async function readStream(res) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', text = '', after = null, stopReason = null, stopDetails = null, model = '', usage = {};
    const handle = raw => {
      const data = raw.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
      if (!data) return;
      let ev; try { ev = JSON.parse(data); } catch (e) { return; }
      if (ev.type === 'message_start' && ev.message) { model = ev.message.model || model; usage = { ...usage, ...(ev.message.usage || {}) }; }
      else if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { text += ev.delta.text; if (after != null) after += ev.delta.text; }
      // A refusal fallback partway through: the fallback model goes on from the text so far. Also keep what
      // comes after the switch on its own, in case it starts over instead.
      else if (ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'fallback') after = '';
      else if (ev.type === 'message_delta') {
        if (ev.delta && ev.delta.stop_reason) stopReason = ev.delta.stop_reason;
        if (ev.delta && ev.delta.stop_details) stopDetails = ev.delta.stop_details;
        if (ev.usage) usage = { ...usage, ...ev.usage };
      }
      else if (ev.type === 'error') throw friendlyError(ev.error && ev.error.type === 'overloaded_error' ? 529 : 500, ev);
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
    }
    if (buf.trim()) handle(buf);
    return { text, after, stopReason, stopDetails, model, usage };
  }

  // A reply cut off by max_tokens is unfinished JSON. Keep everything up to the last complete object or array
  // inside it and close the brackets that are still open, so a set that ran out of room near the end (say, in
  // the monster names) still has its cards and questions. Returns the parsed object, or null.
  function salvageJSON(out) {
    const stack = [];
    let inStr = false, esc = false, cut = -1, cutStack = null;
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') {
        stack.pop();
        if (stack.length) { cut = i + 1; cutStack = stack.slice(); }
      }
    }
    if (cut < 0) return null;
    const closers = cutStack.reverse().map(c => (c === '{' ? '}' : ']')).join('');
    try { return JSON.parse(out.slice(0, cut) + closers); } catch (e) { return null; }
  }

  // One structured-output request to Claude. Returns the parsed JSON object.
  // `cutMsg`: what to tell the student if the reply runs out of room and cannot be used.
  // `salvage(parsed)`: optional; returns true if a cut-off reply is still complete enough to use.
  async function request({ apiKey, model: m, system, content, schema, maxTokens = 32000, effort = 'high', signal, cutMsg, salvage }) {
    const shared = !apiKey && hosted();
    if (!apiKey && !shared) throw new Error('No API key set. Add one in Settings.');
    const body = {
      model: model(m),
      max_tokens: maxTokens,
      stream: true,
      system,
      thinking: { type: 'adaptive' },
      messages: [{ role: 'user', content }],
      output_config: { effort, format: { type: 'json_schema', schema } },
    };
    const headers = shared ? { 'content-type': 'application/json' } : {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    // Server-side refusal fallbacks ("default" routing) on the tiers that support it.
    if (/^claude-(opus-5|sonnet-5-5|fable)/.test(body.model)) {
      body.fallbacks = 'default';
      headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    }
    const offline = () => { const err = new Error('Could not reach the Claude API. Check your internet connection.'); err.kind = 'network'; return err; };
    let res, data;
    try {
      res = await fetch(shared ? HOSTED_ENDPOINT : ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch (e) {
      if (signal && signal.aborted) throw e;
      throw offline();
    }
    if (!res.ok) {
      let j = null;
      try { j = await res.json(); } catch (e) { /* ignore */ }
      throw friendlyError(res.status, j, shared);
    }
    try { data = await readStream(res); }
    catch (e) {
      if ((signal && signal.aborted) || e.kind) throw e;
      throw offline();
    }
    if (data.stopReason === 'refusal') {
      const why = data.stopDetails && data.stopDetails.explanation ? ' ' + data.stopDetails.explanation : '';
      throw new Error('Claude declined this request.' + why);
    }
    let parsed = null;
    if (data.stopReason === 'max_tokens') {
      parsed = salvage ? salvageJSON(data.text) : null;
      if (!parsed || !salvage(parsed)) throw new Error(cutMsg || 'The response was cut off. Please try again.');
      parsed._cut = true;
    } else {
      for (const t of [data.text, data.after]) {
        if (t == null || parsed) continue;
        try { parsed = JSON.parse(t); } catch (e) { /* try the next */ }
      }
      if (!parsed) throw new Error('Could not parse the generated result. Please try again.');
    }
    parsed._model = data.model;
    parsed._usage = data.usage;
    return parsed;
  }

  // Study sets are long (cards with wrong answers, questions, written questions), and thinking shares the
  // max_tokens budget, so give them plenty of room. A set cut off near the end is kept if it is still usable.
  const SET_MAX_TOKENS = 64000;
  const usableSet = r => Array.isArray(r.topics) && r.topics.length > 0 && Array.isArray(r.cards) && r.cards.length >= 8
    && Array.isArray(r.questions) && r.questions.length >= 3;

  // Photos of notes -> study set.
  async function generate({ images, name, mode, instructions, apiKey, model: m, onStatus, signal }) {
    if (!images.length) throw new Error('Add at least one photo of your notes.');
    onStatus && onStatus('Reading your notes with Claude…');
    return request({ apiKey, model: m, system: SYSTEM, content: Prompts.setContent(images, name, mode, instructions), schema: SCHEMA, signal,
      maxTokens: SET_MAX_TOKENS, salvage: usableSet, cutMsg: 'This set was too long to finish. Try fewer photos at once.' });
  }

  // A typed topic (photos optional) -> study set, written from Claude's own knowledge.
  // `images` (optional): photos of notes to use alongside the topic.
  async function generateTopic({ images = [], topic, name, mode, instructions, langName, apiKey, model: m, signal }) {
    if (!String(topic || '').trim()) throw new Error('Type a topic to study.');
    const system = images.length ? Prompts.TOPIC_NOTES_SYSTEM : Prompts.TOPIC_SYSTEM;
    return request({ apiKey, model: m, system, content: Prompts.topicContent(topic, name, mode, instructions, langName, images), schema: SCHEMA, signal,
      maxTokens: SET_MAX_TOKENS, salvage: usableSet,
      cutMsg: images.length ? 'This set was too long to finish. Try fewer photos at once, or a narrower topic.' : 'This set was too long to finish. Try a narrower topic, such as a few chapters or one theme.' });
  }

  // Study set -> spoken lecture script (text only, no photos needed).
  async function lecture({ creation, apiKey, model: m, langName }) {
    return request({ apiKey, model: m, system: LECTURE_SYSTEM, content: Prompts.lectureContent(creation, langName), schema: LECTURE_SCHEMA, maxTokens: 16000, effort: 'medium' });
  }

  // Older set without topics -> topic groups (by item index). Small, text only.
  async function topics({ creation, apiKey, model: m, signal }) {
    return request({ apiKey, model: m, system: Prompts.TOPICS_SYSTEM, content: Prompts.topicsContent(creation), schema: Prompts.TOPICS_SCHEMA, maxTokens: 16000, effort: 'low', signal });
  }

  // Weak topics after a roadmap quiz -> a short lesson per topic and new questions for the next quiz.
  async function review({ creation, focus, apiKey, model: m, signal }) {
    return request({ apiKey, model: m, system: Prompts.REVIEW_SYSTEM, content: Prompts.reviewContent(creation, focus), schema: Prompts.REVIEW_SCHEMA, maxTokens: 32000, effort: 'medium', signal });
  }

  // Fact check: reads a new set (or a review step's lessons and questions) against the student's notes (or,
  // for sets made before notes were kept, against its cards and lessons) and drops every item that disagrees
  // with them, and every question on something the student was not taught. `set` is { cards, questions, written, lessons }; returns it
  // without the flagged items, plus `dropped` (how many went) and `problems` (what the check said).
  // Runs on the student's own model: this is the step that keeps wrong questions out, so it gets the best one.
  // `studied`: what the student was already taught, when it is not among the items (see Prompts.verifyContent).
  // Without notes, the cards and lessons (in the items or in `studied`) are the source.
  async function verify({ notes, set, studied = [], apiKey, model: m, signal }) {
    const hasNotes = !!String(notes || '').trim();
    const items = Prompts.verifyItems(set);
    if (!items.length || (!hasNotes && !studied.length && !(set.cards || []).length)) return { ...set, dropped: 0, problems: [] };
    const r = await request({ apiKey, model: m, system: Prompts.verifySystem(hasNotes), content: Prompts.verifyContent(notes, set, studied),
      schema: Prompts.VERIFY_SCHEMA, maxTokens: 24000, effort: 'medium', signal });
    const problems = Array.isArray(r.problems) ? r.problems : [];
    return { ...Prompts.dropFlagged(set, problems), problems };
  }

  // Cards marked Not needed + the questions left -> [{ question: text, card: front }] for each question that tests
  // a dropped card's fact (js/roadmap.js linkDropped). Small, text only.
  async function links({ cards, questions, apiKey, model: m, signal }) {
    if (!cards.length || !questions.length) return [];
    const r = await request({ apiKey, model: m, system: Prompts.LINKS_SYSTEM, content: Prompts.linksContent(cards, questions), schema: Prompts.LINKS_SCHEMA, maxTokens: 8000, effort: 'low', signal });
    return (Array.isArray(r.links) ? r.links : [])
      .filter(l => l && questions[l.question] && cards[l.card])
      .map(l => ({ question: questions[l.question].question, card: cards[l.card].front }));
  }

  // Live cards + read lessons + quiz questions -> [{ question: text, by: { card: front } | { lesson: i } | null }]
  // for each question Claude answered for (js/roadmap.js teachCheck). null = nothing the student studied teaches it.
  // Small, text only.
  async function taught({ cards, lessons = [], questions, apiKey, model: m, signal }) {
    if (!questions.length) return [];
    const r = await request({ apiKey, model: m, system: Prompts.TAUGHT_SYSTEM, content: Prompts.taughtContent(cards, lessons, questions), schema: Prompts.TAUGHT_SCHEMA, maxTokens: 12000, effort: 'low', signal });
    const out = [], seen = new Set();
    for (const t of Array.isArray(r.taught) ? r.taught : []) {
      const q = t && questions[t.question];
      if (!q || seen.has(t.question)) continue;
      const m2 = /^\s*([CL])\s*(\d+)\s*$/i.exec(String(t.by || ''));
      let by = null;
      if (m2 && m2[1].toUpperCase() === 'C' && cards[+m2[2]]) by = { card: cards[+m2[2]].front };
      else if (m2 && m2[1].toUpperCase() === 'L' && +m2[2] < lessons.length) by = { lesson: +m2[2] };
      else if (!/^\s*none\s*$/i.test(String(t.by || ''))) continue; // unreadable: leave the question as it was
      seen.add(t.question);
      out.push({ question: q.question, by });
    }
    return out;
  }

  // A set with too many cards -> the indexes of the `n` most important, most important first (js/roadmap.js
  // capCards). Small, text only. Invalid or repeated numbers are dropped; the caller tops up a short list.
  async function rank({ creation, cards, n, apiKey, model: m, signal }) {
    const r = await request({ apiKey, model: m, system: Prompts.RANK_SYSTEM, content: Prompts.rankContent(creation, cards, n), schema: Prompts.RANK_SCHEMA, maxTokens: 16000, effort: 'medium', signal });
    const seen = new Set();
    return (Array.isArray(r.keep) ? r.keep : []).filter(i => Number.isInteger(i) && i >= 0 && i < cards.length && !seen.has(i) && seen.add(i)).slice(0, n);
  }

  // Does a typed quiz answer mean the same as the expected one? A small, fast call on Haiku (the user's own
  // key); if the key may not use Haiku, their chosen model. Resolves true or false; throws on any failure,
  // and the caller then keeps the local verdict.
  const JUDGE_MODEL = 'claude-haiku-5-5';
  async function judge({ item, typed, apiKey, model: m, signal }) {
    const args = { apiKey, system: Prompts.JUDGE_SYSTEM, content: Prompts.judgeContent(item, typed), schema: Prompts.JUDGE_SCHEMA, maxTokens: 2000, effort: 'low', signal };
    let r;
    try { r = await request({ ...args, model: JUDGE_MODEL }); }
    catch (e) {
      if (e.status !== 403 && e.status !== 404 || model(m) === JUDGE_MODEL) throw e;
      r = await request({ ...args, model: m });
    }
    return r.same === true;
  }

  // Can this user generate at all? Needs their own Claude API key, or a shared one on this site.
  const canGenerate = hasKey;

  // ---------- image helpers ----------
  async function loadBitmap(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (e) {
      return new Promise((res, rej) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); res(img); };
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Unsupported image: ' + file.name)); };
        img.src = url;
      });
    }
  }
  function draw(bmp, maxSide) {
    const w = bmp.width, h = bmp.height;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }
  // Downscale for the API (longest side 1568px is the sweet spot for vision).
  async function toBase64(file) {
    const bmp = await loadBitmap(file);
    const c = draw(bmp, 1568);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }
  // Small cover thumbnail stored with the creation.
  async function thumbnail(file) {
    const bmp = await loadBitmap(file);
    return draw(bmp, 480).toDataURL('image/jpeg', 0.7);
  }

  return { hosted, hasKey, generate, generateTopic, lecture, topics, review, verify, judge, links, taught, rank, canGenerate, toBase64, thumbnail, friendlyError, SCHEMA, MODELS, DEFAULT_MODEL, model };
})();
