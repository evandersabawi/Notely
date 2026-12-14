// Chinese text -> Kokoro phonemes, for Chinese lectures read by Kokoro-82M v1.0's Mandarin voices.
// A JavaScript port of misaki's ZHG2P (hexgrad/misaki 0.7.x: zh.py + transcription.py, Apache-2.0), the
// front end those voices were trained with: numbers to Chinese words (like cn2an), words split
// (Intl.Segmenter, where misaki uses jieba), pinyin with tone numbers and the 一/不 tone changes (pinyin-pro, where
// misaki uses pypinyin), then pinyin -> IPA with tone arrows. Chinese punctuation becomes the ASCII marks
// in Kokoro's vocabulary so the voice pauses at commas and full stops.
// Used by js/kokoro-worker.js in the browser and by the Node tests; `pinyin` is passed in.
(function (root) {
  const INITIALS = { b: 'p', c: 'ʦʰ', ch: 'ꭧʰ', d: 't', f: 'f', g: 'k', h: 'x', j: 'ʨ', k: 'kʰ', l: 'l', m: 'm', n: 'n', p: 'pʰ', q: 'ʨʰ', r: 'ɻ', s: 's', sh: 'ʂ', t: 'tʰ', x: 'ɕ', z: 'ʦ', zh: 'ꭧ' };
  const SYLLABIC = { hm: 'hm0', hng: 'hŋ0', m: 'm0', n: 'n0', ng: 'ŋ0' };
  const INTERJ = { io: 'jɔ0', 'ê': 'ɛ0', er: 'ɚ0', o: 'ɔ0' };
  const FINALS = {
    a: 'a0', ai: 'ai̯0', an: 'a0n', ang: 'a0ŋ', ao: 'au̯0', e: 'ɤ0', ei: 'ei̯0', en: 'ə0n', eng: 'ə0ŋ', i: 'i0', ia: 'ja0', ian: 'jɛ0n',
    iang: 'ja0ŋ', iao: 'jau̯0', ie: 'je0', in: 'i0n', iou: 'jou̯0', ing: 'i0ŋ', iong: 'jʊ0ŋ', ong: 'ʊ0ŋ', ou: 'ou̯0', u: 'u0', uei: 'wei̯0',
    ua: 'wa0', uai: 'wai̯0', uan: 'wa0n', uen: 'wə0n', uang: 'wa0ŋ', ueng: 'wə0ŋ', uo: 'wo0', o: 'wo0', 'ü': 'y0', 'üe': 'ɥe0', 'üan': 'ɥɛ0n', 'ün': 'y0n', io: 'jɔ0',
  };
  const AFTER_RETRO = { i: 'ɻ̩0' }, AFTER_DENTAL = { i: 'ɹ̩0' };
  const TONES = { 1: '˥', 2: '˧˥', 3: '˧˩˧', 4: '˥˩', 5: '' };
  // pypinyin's to_finals(strict=True): y/w spellings back to their standard finals.
  const YW = { yi: 'i', ya: 'ia', yo: 'o', ye: 'ie', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing', yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün', wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ueng' };

  function retone(p) {
    return p.replace(/˧˩˧/g, '↓').replace(/˧˥/g, '↗').replace(/˥˩/g, '↘').replace(/˥/g, '→')
      .replace(/ɻ̩/g, 'ɨ').replace(/ɹ̩/g, 'ɨ').replace(/̯/g, '');
  }

  // "zhong1" / "lü4" / "lv4" / "de0" -> IPA with tone arrows ('' if it is not a pinyin syllable).
  function syllable(py) {
    const m = /^([a-zêüv]+)([0-5])?$/.exec(String(py).toLowerCase());
    if (!m) return '';
    let s = m[1].replace(/v/g, 'ü');
    if (s[0] === 'y') s = s.replace('ü', 'u'); // "yü" is spelled "yu"
    const tone = +(m[2] || 5) || 5;
    let ipa;
    if (INTERJ[s]) ipa = INTERJ[s];
    else if (SYLLABIC[s]) ipa = SYLLABIC[s];
    else {
      let ini = '', fin = s;
      if (YW[s]) fin = YW[s];
      else {
        ini = ['zh', 'ch', 'sh'].includes(s.slice(0, 2)) ? s.slice(0, 2) : (INITIALS[s[0]] ? s[0] : '');
        fin = s.slice(ini.length);
        if ('jqx'.includes(ini) && ini) fin = { u: 'ü', ue: 'üe', uan: 'üan', un: 'ün' }[fin] || fin;
        fin = { iu: 'iou', ui: 'uei', un: 'uen' }[fin] || fin;
      }
      let f;
      if (['zh', 'ch', 'sh', 'r'].includes(ini) && AFTER_RETRO[fin]) f = AFTER_RETRO[fin];
      else if (['z', 'c', 's'].includes(ini) && AFTER_DENTAL[fin]) f = AFTER_DENTAL[fin];
      else f = FINALS[fin];
      if (!f) return '';
      ipa = (ini ? INITIALS[ini] : '') + f;
    }
    return retone(ipa.replace(/0/g, TONES[tone]));
  }

  // ---------- numbers -> Chinese (the parts of cn2an's an2cn transform a lecture needs) ----------
  const DIG = '零一二三四五六七八九';
  function int2cn(str) {
    str = str.replace(/^0+(?=\d)/, '');
    if (str.length > 16) return [...str].map(d => DIG[d]).join('');
    const n = str.length;
    if (str === '0') return '零';
    const units = ['', '十', '百', '千'], big = ['', '万', '亿', '万亿'];
    let out = '', zero = false;
    for (let i = 0; i < n; i++) {
      const d = +str[i], pos = n - 1 - i, u = pos % 4, g = Math.floor(pos / 4);
      if (d === 0) { zero = true; } else { if (zero && out) out += '零'; zero = false; out += DIG[d] + units[u]; }
      if (u === 0 && g > 0 && /[1-9]/.test(str.slice(Math.max(0, i - 3), i + 1))) { out += big[g]; zero = false; }
    }
    return out.replace(/^一十/, '十');
  }
  function num2cn(s) {
    let neg = '';
    if (s[0] === '-') { neg = '负'; s = s.slice(1); }
    const [a, b] = s.split('.');
    return neg + int2cn(a) + (b ? '点' + [...b].map(d => DIG[d]).join('') : '');
  }
  function numbers(text) {
    return String(text)
      .replace(/(\d{4})(?=年)/g, y => [...y].map(d => DIG[d]).join(''))
      .replace(/(?<![\d.])(-?\d+(?:\.\d+)?)\s*[%％]/g, (_, x) => '百分之' + num2cn(x))
      .replace(/(?<=\d),(?=\d{3})/g, '')
      .replace(/(?<![\d.])-?\d+(?:\.\d+)?/g, x => num2cn(x));
  }

  const PUNCT = { '，': ',', '、': ',', '。': '.', '．': '.', '！': '!', '？': '?', '；': ';', '：': ':', '…': '…', '“': '“', '”': '”', '‘': '“', '’': '”', '「': '“', '」': '”', '『': '“', '』': '”', '（': '(', '）': ')', '《': '“', '》': '”', '—': '—', '－': '—', '～': ',' };
  const HAN = /[一-鿿㐀-䶿]/;

  // text -> phoneme string for Kokoro. `pinyin` is pinyin-pro's pinyin function.
  function g2p(text, pinyin) {
    const t = numbers(String(text || '').normalize('NFKC').replace(/[。！？，]/g, c => c));
    const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
    let out = '';
    for (const run of t.match(/[一-鿿㐀-䶿]+|[^一-鿿㐀-䶿]+/g) || []) {
      if (HAN.test(run[0])) {
        const pys = pinyin(run, { toneType: 'num', type: 'array', toneSandhi: true, v: false });
        const words = seg ? [...seg.segment(run)].map(x => x.segment) : [...run];
        let i = 0;
        const parts = words.map(w => { const p = pys.slice(i, i + w.length).map(syllable).join(''); i += w.length; return p; });
        out += (out && !/[\s,.!?;:—…“(]$/.test(out) ? ' ' : '') + parts.filter(Boolean).join(' ');
      } else {
        let s = '';
        for (const ch of run) s += PUNCT[ch] !== undefined ? PUNCT[ch] : ch;
        s = s.replace(/[,.!?;:…]/g, m => m + ' ').toLowerCase();
        out += s;
      }
    }
    return out.replace(/\s+/g, ' ').replace(/\s+([,.!?;:…”)])/g, '$1').trim();
  }

  const api = { g2p, syllable, numbers, int2cn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ZhG2P = api;
})(typeof self !== 'undefined' ? self : globalThis);
