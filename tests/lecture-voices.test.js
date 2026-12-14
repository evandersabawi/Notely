// Lectures in every interface language: sentence and word splitting (js/lecture.js), the Chinese front end for
// Kokoro (js/zh-g2p.js, checked against misaki's own output), the Supertonic pipeline (js/supertonic.js, with a
// fake ONNX Runtime), voices per language (js/audiogen.js) and the lecture prompt (js/prompts.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const js = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/^const (\w+) =/m, 'var $1 =');
function load(files, extra = {}) {
  const ctx = vm.createContext({ console, Intl, TextEncoder, crypto, window: {}, Icons: { icon: () => '' }, ...extra });
  for (const f of files) vm.runInContext(js(f), ctx);
  return ctx;
}
const fixture = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));

test('sentences: English splits as before, Chinese and Japanese split at 。！？', () => {
  const { Lecture } = load(['lecture.js']);
  const s = Lecture.splitSentences;
  assert.deepStrictEqual([...s('Plants need light. Why? Because "light is energy!" Yes')], ['Plants need light.', 'Why?', 'Because "light is energy!"', 'Yes']);
  assert.deepStrictEqual([...s('光合作用很重要。为什么？因为植物需要光！')], ['光合作用很重要。', '为什么？', '因为植物需要光！']);
  assert.deepStrictEqual([...s('「光合成」は大切です。なぜでしょう？')], ['「光合成」は大切です。', 'なぜでしょう？']);
});

test('words: spaced languages split at spaces, Chinese and Japanese into words with punctuation attached', () => {
  const { Lecture } = load(['lecture.js']);
  const texts = (t, l) => Array.from(Lecture.words(t, l), w => w.text);
  assert.deepStrictEqual(texts('La photosynthèse, c\'est vital.', 'fr'), ['La', 'photosynthèse,', 'c\'est', 'vital.']);
  assert.deepStrictEqual(texts('광합성은 중요합니다.', 'ko'), ['광합성은', '중요합니다.']);
  const zh = Lecture.words('植物利用阳光，制造养分。', 'zh');
  assert.ok(zh.length >= 4, 'several words');
  assert.strictEqual(zh.map(w => w.text).join(''), '植物利用阳光，制造养分。', 'nothing lost or added');
  assert.ok(zh.every(w => /\p{L}/u.test(w.text)), 'no word is only punctuation');
  assert.ok(zh.some(w => w.text.endsWith('，')) && zh[zh.length - 1].text.endsWith('。'));
  for (const w of zh) assert.strictEqual('植物利用阳光，制造养分。'.slice(w.start, w.end), w.text, 'offsets point at the text (for speech boundary events)');
  const ja = Lecture.words('光合成は、光のエネルギーを使います。', 'ja');
  assert.strictEqual(ja.map(w => w.text).join(''), '光合成は、光のエネルギーを使います。');
  assert.ok(ja.length >= 5);
});

test('zh-g2p: every pinyin syllable matches misaki (Kokoro v1.0\'s Chinese front end)', () => {
  const Z = require('../js/zh-g2p.js');
  const table = fixture('misaki-zh-syllables.json');
  const bad = Object.entries(table).filter(([py, ipa]) => Z.syllable(py) !== ipa);
  assert.deepStrictEqual(bad, []);
  assert.strictEqual(Z.syllable('lv4'), Z.syllable('lü4'));
  assert.strictEqual(Z.syllable('de0'), Z.syllable('de5'), 'pinyin-pro writes the neutral tone as 0');
});

test('zh-g2p: whole sentences match misaki, given the same pinyin', () => {
  const Z = require('../js/zh-g2p.js');
  const strip = s => s.replace(/[\s,.!?;:，。！？：；…]/g, '');
  for (const { text, pinyin, misaki } of fixture('misaki-zh-sentences.json')) {
    const per = pinyin.split(' ');
    const offsets = {};
    // A fake pinyin-pro: returns the fixture's pinyin for each run of characters it is asked about.
    const fake = run => { const i = text.indexOf(run, offsets[run] || 0); offsets[run] = i + run.length; return per.slice(i, i + run.length); };
    const out = Z.g2p(text, fake);
    assert.strictEqual(strip(out), strip(misaki), text);
    assert.match(out, /[.!?]$/, 'ends with a stop the voice can hear');
  }
});

test('zh-g2p: numbers are read as Chinese words', () => {
  const Z = require('../js/zh-g2p.js');
  assert.strictEqual(Z.numbers('2024年'), '二零二四年');
  assert.strictEqual(Z.numbers('1.5度'), '一点五度');
  assert.strictEqual(Z.numbers('30%'), '百分之三十');
  assert.strictEqual(Z.numbers('10005人'), '一万零五人');
  assert.strictEqual(Z.numbers('1,400,000,000'), '十四亿');
  assert.strictEqual(Z.numbers('第105个'), '第一百零五个');
  assert.strictEqual(Z.numbers('-3'), '负三');
});

test('supertonic: text clean-up and language tags match the official example', () => {
  const ST = require('../js/supertonic.js');
  assert.strictEqual(ST.preprocess('Hallo — Welt', 'de'), '<de>Hallo - Welt.</de>');
  assert.strictEqual(ST.preprocess('“Bonjour” , le monde ! ', 'fr'), '<fr>"Bonjour", le monde!</fr>');
  assert.strictEqual(ST.preprocess('こんにちは。', 'ja'), '<ja>' + 'こんにちは。'.normalize('NFKD') + '</ja>', 'a Japanese full stop needs no extra period');
  assert.strictEqual(ST.preprocess('hola', 'xx'), '<na>hola.</na>', 'unknown languages use the language-free mode');
  const indexer = Array.from({ length: 0x3100 }, (_, i) => i % 7);
  const ids = ST.encode('ab', 'ko', indexer);
  assert.strictEqual(ids.length, '<ko>ab.</ko>'.length);
  assert.ok(ST.encode('😀x', 'de', [1, 2]).every(x => x === -1 || x >= 0));
});

test('supertonic: long sentences are read in pieces under the length limit', () => {
  const ST = require('../js/supertonic.js');
  const long = Array.from({ length: 40 }, (_, i) => `part ${i} of a long sentence,`).join(' ') + ' end.';
  const parts = ST.chunk(long, 'de');
  assert.ok(parts.length > 1 && parts.every(p => p.length <= 300));
  assert.strictEqual(parts.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' '));
  const ja = 'あ'.repeat(130) + '、' + 'い'.repeat(50) + '。';
  assert.ok(ST.chunk(ja, 'ja').every(p => p.length <= 120));
  assert.deepStrictEqual(ST.chunk('Kurz.', 'de'), ['Kurz.']);
});

test('supertonic: the inference loop feeds each model the right shapes and trims the audio', async () => {
  const ST = require('../js/supertonic.js');
  class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
  const ort = { Tensor };
  const cfg = { ae: { sample_rate: 44100, base_chunk_size: 512 }, ttl: { latent_dim: 24, chunk_compress_factor: 6 } };
  const calls = { vec: 0 };
  const sessions = {
    dp: { run: async f => { assert.deepStrictEqual(f.text_ids.dims, f.text_mask.dims.filter((_, i) => i !== 1)); return { duration: new Tensor('float32', new Float32Array([1.05]), [1]) }; } },
    enc: { run: async f => ({ text_emb: new Tensor('float32', new Float32Array(256 * f.text_ids.dims[1]), [1, 256, f.text_ids.dims[1]]) }) },
    vec: { run: async f => { calls.vec++; assert.strictEqual(f.noisy_latent.dims[1], 144); assert.strictEqual(f.current_step.data[0], calls.vec - 1); return { denoised_latent: new Tensor('float32', f.noisy_latent.data, f.noisy_latent.dims) }; } },
    voc: { run: async f => ({ wav_tts: new Tensor('float32', new Float32Array(f.latent.dims[2] * 3072).fill(0.1), [1, f.latent.dims[2] * 3072]) }) },
  };
  const tts = ST.create(ort, { sessions, cfg, indexer: Array.from({ length: 200 }, (_, i) => i) });
  const style = { ttl: new Tensor('float32', new Float32Array(50 * 256), [1, 50, 256]), dp: new Tensor('float32', new Float32Array(128), [1, 8, 16]) };
  const r = await tts.synth('Hallo Welt.', { lang: 'de', style, steps: 8, speed: 1.05 });
  assert.strictEqual(calls.vec, 8, 'eight denoising steps');
  assert.strictEqual(r.sr, 44100);
  assert.strictEqual(r.audio.length, Math.floor(Math.fround(1.05) / 1.05 * 44100), 'trimmed to the predicted duration (1.05 s at speed 1.05)');
});

test('voices: each language gets its engine and a valid default voice', () => {
  let saved = {};
  const ctx = load(['audiogen.js'], { Store: { settings: { get: () => saved } }, navigator: {} });
  const A = ctx.AudioGen;
  assert.strictEqual(A.engineOf('en'), 'kokoro');
  assert.strictEqual(A.engineOf('zh'), 'kokoro');
  for (const l of ['de', 'es', 'fr', 'it', 'pt', 'ja', 'ko']) assert.strictEqual(A.engineOf(l), 'supertonic', l);
  assert.strictEqual(A.voiceFor('en'), 'af_heart');
  assert.strictEqual(A.voiceFor('zh'), 'zf_xiaobei');
  assert.strictEqual(A.voiceFor('de'), 'F1');
  saved = { kokoroVoice: 'bm_george', lectureVoices: { ja: 'M2', zh: 'zm_yunxi', ko: 'not-a-voice' } };
  assert.strictEqual(A.voiceFor('en'), 'bm_george');
  assert.strictEqual(A.voiceFor('ja'), 'M2');
  assert.strictEqual(A.voiceFor('zh'), 'zm_yunxi');
  assert.strictEqual(A.voiceFor('ko'), 'F1', 'an unknown saved voice falls back to the default');
  assert.strictEqual(A.voiceOptions('fr').length, 10);
});

test('prompt: the lecture is written in the interface language', () => {
  const { Prompts } = load(['prompts.js']);
  const c = { name: 'Fotosíntesis', summary: 'x', cards: [{ front: 'a', back: 'b' }], questions: [] };
  assert.match(Prompts.lectureContent(c, 'German')[0].text, /Write the lecture in German\./);
  assert.match(Prompts.lectureContent(c, 'Japanese')[0].text, /Write the lecture in Japanese\. Use everyday kanji/);
  assert.match(Prompts.lectureContent(c)[0].text, /Write the lecture in English\./);
  assert.match(Prompts.LECTURE_SYSTEM, /numbers, dates, units/);
  assert.doesNotMatch(Prompts.LECTURE_SYSTEM, /same language as the notes/);
});
