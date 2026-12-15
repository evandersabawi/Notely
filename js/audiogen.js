// Generates lecture audio automatically and keeps it in the creation (IndexedDB), so Play never synthesizes.
// Sources, in order: clips already published in audio/manifest.json (exact word timings), clips already saved
// on this device, the optional local Python helper (tools/start_audio_helper.bat, English only, exact timings),
// and finally a voice model running inside the browser (nothing to install; word timing estimated per sentence):
// Kokoro for English and Chinese (js/kokoro-worker.js), Supertonic 3 for German, Spanish, French, Italian,
// Portuguese, Japanese and Korean (js/supertonic-worker.js). A lecture's language is c.lecture.lang ('en' if unset).
const AudioGen = (() => {
  const DEFAULT_VOICE = 'af_heart';
  const settings = () => Store.settings.get();
  const helperUrl = () => (settings().helperUrl || 'http://localhost:8788').replace(/\/$/, '');
  const voice = () => settings().kokoroVoice || DEFAULT_VOICE;
  // 'helper' = the local Python helper; anything else (including the old 'auto') = in the browser.
  // Notely only talks to the helper in 'helper' mode: on a hosted site, contacting localhost makes
  // Chrome ask for permission to reach "other apps and services on this device".
  const engine = () => settings().audioEngine === 'helper' ? 'helper' : 'browser';

  // ---------- voices per language ----------
  // Each entry: [id, name, description]. Descriptions are English and translated by js/i18n.js.
  const ST_VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'].map(v => [v, v, v[0] === 'F' ? 'female' : 'male']);
  const VOICES = {
    en: [
      ['af_heart', 'Heart', 'American English, female'], ['af_bella', 'Bella', 'American English, female'],
      ['af_sky', 'Sky', 'American English, female'], ['af_nicole', 'Nicole', 'American English, female'],
      ['af_sarah', 'Sarah', 'American English, female'], ['am_michael', 'Michael', 'American English, male'],
      ['am_adam', 'Adam', 'American English, male'], ['bf_emma', 'Emma', 'British English, female'],
      ['bm_george', 'George', 'British English, male'], ['bm_lewis', 'Lewis', 'British English, male'],
    ],
    zh: [
      ['zf_xiaobei', 'Xiaobei', 'female'], ['zf_xiaoni', 'Xiaoni', 'female'], ['zf_xiaoxiao', 'Xiaoxiao', 'female'], ['zf_xiaoyi', 'Xiaoyi', 'female'],
      ['zm_yunjian', 'Yunjian', 'male'], ['zm_yunxi', 'Yunxi', 'male'], ['zm_yunxia', 'Yunxia', 'male'], ['zm_yunyang', 'Yunyang', 'male'],
    ],
  };
  const ST_LANGS = ['de', 'es', 'fr', 'it', 'pt', 'ja', 'ko'];
  const engineOf = lang => (lang === 'en' || lang === 'zh' || !ST_LANGS.includes(lang)) ? 'kokoro' : 'supertonic';
  const engineName = lang => engineOf(lang) === 'kokoro' ? 'Kokoro' : 'Supertonic';
  const voiceOptions = lang => VOICES[lang] || (ST_LANGS.includes(lang) ? ST_VOICES : VOICES.en);
  // The chosen voice for a language (Settings > Lecture voice saves one per language).
  function voiceFor(lang) {
    if (!lang || lang === 'en' || !voiceOptions(lang).length) return voice();
    const v = (settings().lectureVoices || {})[lang];
    const opts = voiceOptions(lang);
    return opts.some(o => o[0] === v) ? v : opts[0][0];
  }

  async function sha256(text) {
    if (!crypto.subtle) return null;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- local Python helper (optional) ----------
  let helperCache = { t: 0, ok: null };
  async function helperHealth(force) {
    if (engine() !== 'helper') return null;
    if (!force && Date.now() - helperCache.t < 15000) return helperCache.ok;
    let ok = null;
    try {
      const r = await fetch(helperUrl() + '/health', { signal: AbortSignal.timeout(1500) });
      ok = r.ok ? await r.json() : null;
    } catch (e) { ok = null; }
    helperCache = { t: Date.now(), ok };
    return ok;
  }
  async function helperSynth(sentences) {
    const r = await fetch(helperUrl() + '/synthesize', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentences, voice: voice() }) });
    if (!r.ok) throw new Error('Audio helper error ' + r.status);
    const j = await r.json(); const out = {};
    for (const [h, e] of Object.entries(j.sentences || {})) {
      const bytes = Uint8Array.from(atob(e.data), ch => ch.charCodeAt(0));
      out[h] = { blob: new Blob([bytes], { type: 'audio/ogg; codecs=opus' }), dur: e.dur, words: e.words, voice: e.voice, src: 'helper', approx: false };
    }
    return out;
  }

  // ---------- in-browser voice models (one web worker per engine) ----------
  const WORKERS = {
    kokoro: { url: 'js/kokoro-worker.js?v=2', opts: { type: 'module' }, name: 'Kokoro', mb: 92, gpuMb: 326 },
    supertonic: { url: 'js/supertonic-worker.js?v=1', opts: {}, name: 'Supertonic', mb: 398, gpuMb: 398 },
  };
  let nextId = 1;
  const engines = {}; // engine -> { worker, ready, pending, listeners }
  function eng(name) {
    if (engines[name]) return engines[name];
    const e = engines[name] = { worker: null, ready: null, pending: new Map(), listeners: new Set() };
    e.worker = new Worker(WORKERS[name].url, WORKERS[name].opts);
    e.worker.onmessage = ev => {
      const m = ev.data;
      if (m.type === 'progress') { e.listeners.forEach(fn => fn(m)); return; }
      if (m.type === 'ready') { const p = e.pending.get('load'); if (p) { e.pending.delete('load'); p.resolve(m); } return; }
      const p = e.pending.get(m.id); if (!p) return; e.pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
    };
    e.worker.onerror = ev => {
      const err = new Error(`${WORKERS[name].name} worker failed: ` + (ev.message || 'unknown'));
      e.pending.forEach(p => p.reject(err)); e.pending.clear();
      e.worker.terminate(); delete engines[name]; // a fresh worker next time
    };
    return e;
  }
  function loadModel(onProgress, name = 'kokoro') {
    const e = eng(name);
    if (onProgress) e.listeners.add(onProgress);
    if (!e.ready) {
      const gpu = !!settings().audioGpu && !!navigator.gpu;
      e.ready = new Promise((resolve, reject) => {
        e.pending.set('load', { resolve, reject });
        e.worker.postMessage({ type: 'load', dtype: gpu ? 'fp32' : 'q8', device: gpu ? 'webgpu' : 'wasm' });
      }).catch(err => { e.ready = null; throw err; });
    }
    return e.ready.finally(() => { if (onProgress) e.listeners.delete(onProgress); });
  }
  function webSynth(text, lang = 'en') {
    const e = eng(engineOf(lang));
    return new Promise((resolve, reject) => {
      const id = nextId++;
      e.pending.set(id, { resolve, reject });
      e.worker.postMessage({ type: 'synth', id, text, lang, voice: voiceFor(lang) });
    });
  }
  function wavBlob(f32, sr) {
    const n = f32.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([buf], { type: 'audio/wav' });
  }
  // Word timing estimate for browser-made clips: share the sentence's duration by word length, with a little
  // extra weight for punctuation pauses. Sentence boundaries are exact; word positions are approximate.
  function estimateWords(words, dur) {
    const w = words.map(t => t.length + (/[,;:.!?，、；：。！？]$/.test(t) ? 2 : 0) + 1);
    const total = w.reduce((a, b) => a + b, 0) || 1;
    let t = 0.05; const out = [];
    for (const x of w) { const d = (dur - 0.1) * x / total; out.push([+t.toFixed(3), +(t + d).toFixed(3)]); t += d; }
    return out;
  }

  // ---------- the job: make sure every sentence of c.lecture has audio ----------
  const jobs = new Map(); // creation id -> { promise, progress, listeners, c }
  function sentencesOf(lecture) { return (lecture.sections || []).flatMap(s => (s.paragraphs || []).flatMap(p => Lecture.splitSentences(p))); }
  const validClip = k => k && k.blob instanceof Blob && k.blob.size > 0 && Array.isArray(k.words);

  function ensure(c, { onProgress, save } = {}) {
    if (!c || !c.lecture) return Promise.resolve({ generated: 0, missing: 0 });
    let job = jobs.get(c.id);
    if (job) { if (onProgress) { job.listeners.push(onProgress); onProgress(job.progress); } return job.promise.then(r => { Object.assign(c.audioClips = c.audioClips || {}, job.c.audioClips || {}); return r; }); }
    job = { c, listeners: onProgress ? [onProgress] : [], progress: { phase: 'checking', done: 0, total: 0, text: 'Checking audio…' } };
    const report = p => { job.progress = Object.assign(job.progress, p); job.listeners.forEach(fn => { try { fn(job.progress); } catch (e) { /* ignore */ } }); };
    job.promise = (async () => {
      const sents = sentencesOf(c.lecture);
      const lang = c.lecture.lang || 'en', wordsOf = s => Lecture.words(s, lang).map(w => w.text);
      const kind = engineOf(lang), W = WORKERS[kind];
      const hashes = await Promise.all(sents.map(sha256));
      const manifest = await Lecture.loadManifest();
      const published = (manifest && manifest.sentences) || {};
      c.audioClips = c.audioClips || {};
      const missing = [];
      sents.forEach((s, i) => { const h = hashes[i]; if (!h) return; if (published[h] && published[h].words && published[h].words.length === wordsOf(s).length) return; if (validClip(c.audioClips[h])) return; missing.push({ s, h }); });
      const total = missing.length;
      if (!total) { report({ phase: 'done', done: 0, total: 0, text: 'Audio ready' }); return { generated: 0, missing: 0 }; }
      let generated = 0, source = 'browser';
      // The local helper only speaks English; other languages are always made in the browser.
      const useHelper = lang === 'en' && engine() === 'helper' && await helperHealth(true);
      if (useHelper) {
        source = 'helper';
        report({ phase: 'generating', done: 0, total, source, text: `Generating audio on your PC… 0/${total}` });
        for (let i = 0; i < missing.length; i += 6) {
          const batch = missing.slice(i, i + 6);
          const clips = await helperSynth(batch.map(m => m.s));
          for (const m of batch) if (clips[m.h]) { c.audioClips[m.h] = clips[m.h]; generated++; }
          if (save) await save(c);
          report({ done: Math.min(total, i + batch.length), text: `Generating audio on your PC… ${Math.min(total, i + batch.length)}/${total}` });
        }
      } else if (engine() === 'helper' && lang === 'en') {
        throw new Error('The audio helper is not running. Start tools/start_audio_helper.bat, or switch the audio engine to In-browser in Settings.');
      } else {
        report({ phase: 'loading', done: 0, total, source, text: `Loading the ${W.name} voice model…` });
        const mb = settings().audioGpu && navigator.gpu ? W.gpuMb : W.mb;
        await loadModel(p => {
          if (p.status === 'progress' && p.file && /onnx|bin/.test(p.file)) report({ text: `Downloading the voice model (one time, ${Math.round((p.total || 0) / 1e6) || mb} MB)… ${Math.round(p.progress || 0)}%` });
          else if (p.status === 'ready') report({ text: 'Voice model ready' });
        }, kind);
        report({ phase: 'generating', text: `Generating audio in your browser… 0/${total}` });
        const t0 = Date.now();
        for (let i = 0; i < missing.length; i++) {
          const m = missing[i];
          const r = await webSynth(m.s, lang);
          const dur = r.audio.length / r.sr;
          c.audioClips[m.h] = { blob: wavBlob(r.audio, r.sr), dur: +dur.toFixed(3), words: estimateWords(wordsOf(m.s), dur), voice: voiceFor(lang), lang, src: 'browser', approx: true };
          generated++;
          if (save && (generated % 4 === 0 || i === missing.length - 1)) await save(c);
          const per = (Date.now() - t0) / (i + 1), left = Math.round(per * (missing.length - i - 1) / 1000);
          report({ done: i + 1, text: `Generating audio in your browser… ${i + 1}/${total}${left > 5 ? ` · about ${left >= 90 ? Math.round(left / 60) + ' min' : left + ' s'} left` : ''}` });
        }
      }
      report({ phase: 'done', done: total, total, text: 'Audio ready' });
      return { generated, missing: total, source };
    })().catch(err => { report({ phase: 'error', text: err.message || String(err) }); throw err; })
      .finally(() => jobs.delete(c.id));
    jobs.set(c.id, job);
    return job.promise;
  }
  const jobFor = id => jobs.get(id) || null;

  return { ensure, jobFor, helperHealth, loadModel, sentencesOf, sha256, validClip, DEFAULT_VOICE, VOICES, ST_VOICES, voiceOptions, voiceFor, engineName, engineOf };
})();
