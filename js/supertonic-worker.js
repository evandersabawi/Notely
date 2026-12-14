// Web worker that runs Supertonic 3 (js/supertonic.js) on ONNX Runtime Web, for lectures in German, Spanish,
// French, Italian, Portuguese, Japanese and Korean. Nothing to install: the model (about 400 MB, the official
// archived release) downloads once from Hugging Face and is kept in the browser's Cache Storage.
// Same messages as js/kokoro-worker.js: load -> progress* -> ready, synth -> done | error.
const ORT_VERSION = '1.22.0';
const ORT = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const MODEL = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';
const CACHE = 'notely-supertonic-3';
const FILES = { dp: 'onnx/duration_predictor.onnx', enc: 'onnx/text_encoder.onnx', vec: 'onnx/vector_estimator.onnx', voc: 'onnx/vocoder.onnx' };
// Byte sizes, for one progress bar across the four files when the server does not say.
const SIZES = { dp: 3.7e6, enc: 36.4e6, vec: 256.5e6, voc: 101.4e6 };

importScripts(ORT + 'ort.webgpu.min.js', 'supertonic.js?v=1');
ort.env.wasm.wasmPaths = ORT;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

let tts = null, device = 'wasm';
const styles = new Map();

// Fetch through Cache Storage, reporting bytes as they arrive (the first time only).
async function cached(url, onBytes) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) { const b = await hit.arrayBuffer(); onBytes && onBytes(b.byteLength, true); return b; } } catch (e) { cache = null; }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not download the voice model (${r.status})`);
  const total = +r.headers.get('content-length') || 0;
  const reader = r.body.getReader();
  const parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes && onBytes(got, false, total); }
  const buf = new Uint8Array(got); let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  if (cache) { try { await cache.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch (e) { /* storage full: works, just downloads again next time */ } }
  return buf.buffer;
}

async function load(m) {
  if (tts) return;
  const want = m.device === 'webgpu' && self.navigator && navigator.gpu ? 'webgpu' : 'wasm';
  const all = Object.values(SIZES).reduce((a, b) => a + b, 0);
  const done = {};
  const report = (key, n) => {
    done[key] = n;
    const sum = Object.values(done).reduce((a, b) => a + b, 0);
    self.postMessage({ type: 'progress', status: 'progress', file: FILES[key], progress: Math.min(100, sum / all * 100), loaded: sum, total: all });
  };
  const [cfg, indexer] = await Promise.all([fetch(MODEL + 'onnx/tts.json').then(r => r.json()), cached(MODEL + 'onnx/unicode_indexer.json').then(b => JSON.parse(new TextDecoder().decode(b)))]);
  // One file at a time, so only one model file is in memory before ONNX Runtime takes it.
  const sessions = {};
  let ep = want;
  for (const k of Object.keys(FILES)) {
    const buf = await cached(MODEL + FILES[k], (n, hit) => report(k, hit ? SIZES[k] : n));
    try { sessions[k] = await ort.InferenceSession.create(buf, { executionProviders: [ep], graphOptimizationLevel: 'all' }); }
    catch (e) { if (ep === 'wasm') throw e; ep = 'wasm'; sessions[k] = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); }
  }
  device = ep;
  tts = Supertonic.create(ort, { sessions, cfg, indexer });
  self.postMessage({ type: 'progress', status: 'ready' });
}

async function style(name) {
  if (!Supertonic.VOICES.includes(name)) name = 'F1';
  if (!styles.has(name)) styles.set(name, cached(MODEL + `voice_styles/${name}.json`).then(b => Supertonic.styleFromJSON(ort, JSON.parse(new TextDecoder().decode(b)))));
  return styles.get(name);
}

self.onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      await load(m);
      self.postMessage({ type: 'ready', device });
    } else if (m.type === 'synth') {
      if (!tts) throw new Error('Model not loaded');
      const r = await tts.synth(m.text, { lang: m.lang || 'na', style: await style(m.voice), steps: 8, speed: 1.05 });
      const audio = new Float32Array(r.audio);
      self.postMessage({ type: 'done', id: m.id, audio, sr: r.sr }, [audio.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: (err && err.message) || String(err) });
  }
};
