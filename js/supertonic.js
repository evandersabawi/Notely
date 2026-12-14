// Supertonic 3 text-to-speech (Supertone, OpenRAIL-M model, MIT sample code), run with ONNX Runtime.
// It reads text directly (no phonemizer) in 31 languages; Notely uses it for German, Spanish, French, Italian,
// Portuguese, Japanese and Korean lectures. Based on the official web example (supertone-inc/supertonic,
// web/helper.js), rewritten with flat typed arrays. Loaded by js/supertonic-worker.js in the browser and by
// the Node tests, so it only touches the `ort` object it is given.
(function (root) {
  const LANGS = ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi', 'na'];
  const VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];

  // Same clean-up as the official preprocessText, plus CJK full stops so the end-of-text check sees them.
  function preprocess(text, lang) {
    if (!LANGS.includes(lang)) lang = 'na';
    let t = String(text || '').normalize('NFKD');
    t = t.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '');
    const rep = { '–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
    for (const [k, v] of Object.entries(rep)) t = t.split(k).join(v);
    t = t.replace(/[♥☆♡©\\]/g, '');
    for (const [k, v] of Object.entries({ '@': ' at ', 'e.g.,': 'for example, ', 'i.e.,': 'that is, ' })) t = t.split(k).join(v);
    t = t.replace(/ ,/g, ',').replace(/ \./g, '.').replace(/ !/g, '!').replace(/ \?/g, '?').replace(/ ;/g, ';').replace(/ :/g, ':').replace(/ '/g, "'");
    while (t.includes('""')) t = t.replace('""', '"');
    while (t.includes("''")) t = t.replace("''", "'");
    t = t.replace(/\s+/g, ' ').trim();
    if (!/[.!?;:,'"')\]}…。」』】〉》›»！？]$/.test(t)) t += '.';
    return `<${lang}>${t}</${lang}>`;
  }

  // Text -> ids through the unicode indexer (a list indexed by code point, -1 for unknown characters).
  function encode(text, lang, indexer) {
    const s = preprocess(text, lang);
    const ids = [];
    for (let j = 0; j < s.length; j++) { const cp = s.codePointAt(j); ids.push(cp < indexer.length ? indexer[cp] : -1); }
    return ids;
  }

  // Long sentences are read in pieces (the model was trained on short ones): split at clause punctuation, then
  // at spaces, keeping each piece under maxLen characters.
  function chunk(text, lang) {
    const maxLen = (lang === 'ko' || lang === 'ja') ? 120 : 300;
    const s = String(text || '').trim();
    if (s.length <= maxLen) return s ? [s] : [];
    const parts = s.match(/[^,;:，、；：]+[,;:，、；：]?\s*/g) || [s];
    const out = []; let cur = '';
    const push = p => { if (cur && (cur + p).length > maxLen) { out.push(cur.trim()); cur = ''; } cur += p; };
    for (const p of parts) {
      if (p.length <= maxLen) { push(p); continue; }
      for (const w of p.split(/(?<=\s)/)) {
        if (w.length <= maxLen) { push(w); continue; }
        for (let i = 0; i < w.length; i += maxLen) push(w.slice(i, i + maxLen));
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // A voice style file ({style_ttl: {dims, data}, style_dp: {dims, data}}) -> tensors.
  function styleFromJSON(ort, j) {
    const flat = x => Float32Array.from(x.data.flat(Infinity));
    return { ttl: new ort.Tensor('float32', flat(j.style_ttl), j.style_ttl.dims), dp: new ort.Tensor('float32', flat(j.style_dp), j.style_dp.dims) };
  }

  function gaussian(n, rnd) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 2) {
      const u1 = Math.max(1e-4, rnd()), u2 = rnd(), r = Math.sqrt(-2 * Math.log(u1));
      out[i] = r * Math.cos(2 * Math.PI * u2);
      if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * u2);
    }
    return out;
  }

  // sessions: { dp, enc, vec, voc } ONNX sessions; cfg: tts.json; indexer: unicode_indexer.json.
  function create(ort, { sessions, cfg, indexer }) {
    const sr = cfg.ae.sample_rate;
    const chunkSize = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
    const latentDim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;

    async function inferOne(text, lang, style, steps, speed, rnd) {
      const ids = encode(text, lang, indexer), n = ids.length;
      const textIds = new ort.Tensor('int64', BigInt64Array.from(ids, x => BigInt(x)), [1, n]);
      const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n]);
      const { duration } = await sessions.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask });
      const dur = duration.data[0] / speed;
      const { text_emb } = await sessions.enc.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask });
      const wavLen = Math.floor(dur * sr);
      const L = Math.max(1, Math.ceil(wavLen / chunkSize));
      let xt = gaussian(latentDim * L, rnd);
      const latentMask = new ort.Tensor('float32', new Float32Array(L).fill(1), [1, 1, L]);
      const total = new ort.Tensor('float32', new Float32Array([steps]), [1]);
      for (let step = 0; step < steps; step++) {
        const out = await sessions.vec.run({
          noisy_latent: new ort.Tensor('float32', xt, [1, latentDim, L]), text_emb, style_ttl: style.ttl,
          latent_mask: latentMask, text_mask: textMask, current_step: new ort.Tensor('float32', new Float32Array([step]), [1]), total_step: total,
        });
        xt = out.denoised_latent.data instanceof Float32Array ? out.denoised_latent.data : Float32Array.from(out.denoised_latent.data);
      }
      const { wav_tts } = await sessions.voc.run({ latent: new ort.Tensor('float32', xt, [1, latentDim, L]) });
      const wav = wav_tts.data;
      return wav.subarray ? wav.subarray(0, Math.min(wav.length, wavLen)) : Float32Array.from(wav).subarray(0, wavLen);
    }

    // One sentence -> { audio: Float32Array, sr }. Pieces of a long sentence are joined with a short pause.
    async function synth(text, { lang = 'na', style, steps = 8, speed = 1.05, pause = 0.25, rnd = Math.random } = {}) {
      const pieces = chunk(text, lang);
      const wavs = [];
      for (const p of pieces) wavs.push(await inferOne(p, lang, style, steps, speed, rnd));
      const gap = Math.floor(pause * sr);
      const len = wavs.reduce((a, w) => a + w.length, 0) + gap * Math.max(0, wavs.length - 1);
      const audio = new Float32Array(len);
      let o = 0;
      wavs.forEach((w, i) => { if (i) o += gap; audio.set(w, o); o += w.length; });
      return { audio, sr };
    }
    return { synth, sr };
  }

  const api = { LANGS, VOICES, preprocess, encode, chunk, styleFromJSON, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Supertonic = api;
})(typeof self !== 'undefined' ? self : globalThis);
