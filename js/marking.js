// Marking typed answers in quizzes. No DOM, so it also runs in Node for the tests:
//   node --test
//
// A typed answer counts when it is the answer (or one of its `accepted` wordings) give or take:
// case, accents, punctuation, extra spaces and a leading "the/a/an"; symbols or words ("10%" or "about ten
// percent", "$5" or "5 dollars", "100°C", "&", "α"); singular or plural ("ellipsis" or
// "ellipses", "bacterium" or "bacteria"); and spelling slips, allowing more for longer words. Doubled letters
// ("elipsis") and swapped letters ("recieve") count as small slips. A slip is not allowed to turn the answer
// into a different term: numbers must match, the first letter must match (a silent first letter may be
// dropped: "sychology"), known opposite prefixes and endings must match ("hypertonic" is not "hypotonic",
// "lactase" is not "lactose"), and an answer that is as close to another term from the same set (say
// "meiosis" when the answer is "mitosis") is wrong.
const Marking = (() => {
  const ARTICLES = /^(the|a|an|el|la|los|las|le|les|l|der|die|das|il|lo|gli|o|os|as|un|une|una|uno|ein|eine)\s+/;

  // Numbers written different ways read the same: "10%", "10 per cent" and "ten percent" are all
  // "10 percent"; "$1,000", "1000 dollars" and "1,000 USD" are all "1000 dollar". A hedge in front of a number
  // ("about 10 percent", "approximately 5", "~3", "约10%") is dropped on both sides, so "10%" passes for
  // "About 10 percent". The number itself still has to match exactly: "9%" is not "about 10 percent".
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const NUMWORD = new Map([...ONES.map((w, i) => [w, i]), ...TENS.map((w, i) => [w, i * 10]).filter(([w]) => w)]);
  const SCALE = { hundred: 100, thousand: 1000, million: 1e6, billion: 1e9 };
  const NUMWORDS = [...NUMWORD.keys(), ...Object.keys(SCALE)].join('|');
  const NUMBER_WORDS = new RegExp(`\\b(?:${NUMWORDS})(?:[\\s-]+(?:${NUMWORDS}))*\\b`, 'g');
  // "twenty-five" → "25", "one hundred five" → "105", "three thousand" → "3000". Words that don't build
  // one number ("two three") stay separate numbers ("2 3").
  function wordsToNumber(phrase) {
    const out = [];
    let total = 0, cur = 0, open = false;
    const flush = () => { if (open) out.push(String(total + cur)); total = cur = 0; open = false; };
    for (const w of phrase.split(/[\s-]+/)) {
      if (NUMWORD.has(w)) {
        const v = NUMWORD.get(w);
        // A word fits only where a digit could still go: "twenty" then "five", "hundred" then anything.
        if (open && !(cur === 0 || (cur % 100 === 0 && v < 100) || (cur % 10 === 0 && cur % 100 >= 20 && v < 10))) flush();
        cur += v; open = true;
      } else if (w === 'hundred') { if (cur % 100 !== cur) flush(); cur = (cur || 1) * 100; open = true; }
      else { total += (cur || 1) * SCALE[w]; cur = 0; open = true; }
    }
    flush();
    return out.join(' ');
  }
  // Symbols and words for the same unit, each turned into one word that follows the number.
  const UNITS = [
    [/%|\bper\s?cents?\b|\bpercents?\b|\bpct\b|\bpor\s?ciento\b|\bpour\s?cent\b|\bper\s?cento\b|\bprozent\b|\bpor\s?cento\b|パーセント|퍼센트/g, ' percent '],
    [/\$|\bus\s?dollars?\b|\busd\b|\bdollars?\b|\bd[oó]lar(?:es)?\b/g, ' dollar '],
    [/€|\beur\b|\beuros?\b/g, ' euro '],
    [/£|\bgbp\b|\bpounds?(?:\s+sterling)?\b/g, ' pound '],
    [/¥|\bjpy\b|\byen\b|円/g, ' yen '],
    [/₩|\bkrw\b|\bwon\b|원/g, ' won '],
    [/¢|\bcents?\b/g, ' cent '],
  ];
  const UNIT_WORDS = 'percent|dollar|euro|pound|yen|won|cent|degrees';
  // Other symbols read as their words, so "salt & pepper" passes for "salt and pepper", "α-helix" for
  // "alpha helix", "-5" for "minus 5" and "100°C" for "100 degrees Celsius".
  const SYMBOLS = [
    // Temperatures: "40°C", "40 deg C", "40 degrees Celsius", "40 celsius" and "40C" are all "40 degrees celsius";
    // "310 K", "310K" and "310 kelvins" are "310 kelvin".
    [/°\s*c\b|\bdeg(?:rees?)?\s*c\b|(?:\bdeg(?:rees?)?\s+)?\b(?:celsius|centigrade)\b|(?<=\d)\s*c\b/g, ' degrees celsius '],
    [/°\s*f\b|\bdeg(?:rees?)?\s*f\b|(?:\bdeg(?:rees?)?\s+)?\bfahrenheit\b|(?<=\d)\s*f\b/g, ' degrees fahrenheit '],
    [/\bkelvins?\b|(?<=\d)\s*k\b/g, ' kelvin '],
    [/°|\bdeg\b|\bdegrees?\b/g, ' degrees '],
    [/(^|[\s(=:])[-−–]\s*(?=\d)|\bnegative\s+(?=\d)/g, '$1 minus '],
    [/&/g, ' and '], [/±/g, ' plus or minus '], [/\+/g, ' plus '], [/[−–]/g, ' minus '],
    [/≈/g, ' approximately '], [/≠/g, ' not equal to '], [/≤/g, ' less than or equal to '], [/≥/g, ' greater than or equal to '],
    // Logic: "¬p ∧ q" reads "not p and q", "p ⇒ q" "p implies q", "p ↔ q" "p if and only if q".
    [/↔|⟷|⇔|<->|<=>/g, ' if and only if '], [/⇒|⟹|=>/g, ' implies '], [/¬/g, ' not '], [/∧/g, ' and '], [/∨/g, ' or '],
    [/∴/g, ' therefore '], [/→|⟶|->/g, ' to '],
    [/=/g, ' equals '], [/</g, ' less than '], [/>/g, ' greater than '],
    [/×/g, ' times '], [/÷/g, ' divided by '], [/√/g, ' square root of '], [/∞/g, ' infinity '], [/@/g, ' at '],
    [/#\s*(?=\d)/g, ' number '], [/\bno\.\s*(?=\d)/g, ' number '],
    [/α/g, ' alpha '], [/β/g, ' beta '], [/γ/g, ' gamma '], [/[δΔ]/g, ' delta '], [/[εϵ]/g, ' epsilon '], [/θ/g, ' theta '],
    [/λ/g, ' lambda '], [/[μµ]/g, ' mu '], [/π/g, ' pi '], [/[σΣ]/g, ' sigma '], [/[ωΩ]/g, ' omega '], [/[φΦ]/g, ' phi '],
  ];
  // Hedges dropped in front of a number, on both sides (the number itself must still match).
  const HEDGES = /(?:\b(?:about|approximately|approx|around|roughly|circa|ca|some|aproximadamente|alrededor\s+del?|cerca\s+del?|environ|etwa|ungefahr|quasi|cerca\s+di)\b\.?|~)\s*(?=\d)|(?:約|约|大约|大約|약)\s*(?=\d)/g;
  function numbers(t) {
    t = t.replace(/(\d),(?=\d{3}\b)/g, '$1')                         // 1,000 → 1000
      .replace(/\d+(?:\.\d+)?/g, n => String(Number(n)))               // 10.0 → 10, 007 → 7
      .replace(/\b(hundred|thousand|million|billion) and (?=[a-z])/g, '$1 ')  // one hundred and five
      .replace(NUMBER_WORDS, wordsToNumber)                            // ten → 10
      .replace(/([$€£¥₩])\s*(\d+(?:\.\d+)?)/g, '$2$1');                // $5 → 5$ (then "5 dollar")
    for (const [re, word] of [...UNITS, ...SYMBOLS]) t = t.replace(re, word);
    t = t.replace(/\s+/g, ' ').replace(HEDGES, '');
    return t.replace(new RegExp(`\\b(${UNIT_WORDS}) \\1\\b`, 'g'), '$1');  // "us dollar dollar" → one
  }
  function norm(s) {
    let t = String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
    t = numbers(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return t.replace(ARTICLES, '');
  }

  // Edit distance where a typo costs 1, two swapped neighbours cost 1, and adding or dropping a doubled
  // letter costs 0.5 ("ellipsis" → "elipsis").
  function distance(a, b) {
    a = [...a]; b = [...b];
    const n = a.length, m = b.length;
    const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    const del = i => (i > 1 && a[i - 1] === a[i - 2]) || (i < n && a[i - 1] === a[i]) ? 0.5 : 1;
    const ins = j => (j > 1 && b[j - 1] === b[j - 2]) || (j < m && b[j - 1] === b[j]) ? 0.5 : 1;
    for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + del(i);
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + ins(j);
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(d[i - 1][j] + del(i), d[i][j - 1] + ins(j), d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[n][m];
  }

  // How many slips a word of this length may have (a doubled letter is half a slip). Words of 4 letters or
  // fewer must be exact.
  const tolerance = len => len <= 4 ? 0 : len <= 7 ? 1 : len <= 15 ? 1.5 : 2;

  // The singular and plural forms of one (lower-case) word, the word itself first.
  function forms(w) {
    const out = new Set([w]);
    if (w.length < 4 || /\d/.test(w)) return [...out];
    const add = x => { if (x.length >= 3) out.add(x); };
    const cut = k => w.slice(0, -k);
    if (/is$/.test(w)) add(cut(2) + 'es');                       // ellipsis → ellipses
    if (/[^aeiou]y$/.test(w)) add(cut(1) + 'ies');               // theory → theories
    if (/ies$/.test(w)) { add(cut(3) + 'y'); add(cut(3) + 'is'); }
    if (/(s|x|z|ch|sh)$/.test(w) && !/is$/.test(w)) add(w + 'es'); // process → processes
    if (/es$/.test(w)) { add(cut(2)); add(cut(2) + 'is'); }      // hypotheses → hypothesis
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) add(cut(1));    // cells → cell
    if (/us$/.test(w)) add(cut(2) + 'i');                        // nucleus → nuclei
    if (/i$/.test(w)) add(cut(1) + 'us');
    if (/um$/.test(w)) add(cut(2) + 'a');                        // bacterium → bacteria
    if (/on$/.test(w)) add(cut(2) + 'a');                        // phenomenon → phenomena
    if (/a$/.test(w)) { add(cut(1) + 'um'); add(cut(1) + 'on'); add(w + 'e'); } // larva → larvae
    if (/ae$/.test(w)) add(cut(1));
    if (/fe?$/.test(w)) add(w.replace(/fe?$/, 'ves'));           // leaf → leaves
    if (/ves$/.test(w)) { add(cut(3) + 'f'); add(cut(3) + 'fe'); }
    if (!/(s|x|z|ch|sh|y)$/.test(w)) add(w + 's');
    return [...out];
  }

  // Prefixes and endings that change the meaning while changing only a letter or two.
  const PREFIXES = [['hyper', 'hypo'], ['endo', 'exo', 'ecto'], ['intra', 'inter', 'extra'], ['homo', 'hetero'],
    ['pre', 'post'], ['sub', 'super', 'supra'], ['ante', 'anti'], ['micro', 'macro'], ['ab', 'ad']];
  const ENDINGS = [['philic', 'phobic'], ['blast', 'clast', 'cyte'], ['ase', 'ose'], ['trophic', 'tropic']];
  const longest = (w, group, at) => group.filter(x => at === 'start' ? w.startsWith(x) : w.endsWith(x)).sort((x, y) => y.length - x.length)[0];
  function clash(a, t) {
    for (const g of PREFIXES) { const x = longest(a, g, 'start'), y = longest(t, g, 'start'); if (x && y && x !== y) return true; }
    for (const g of ENDINGS) { const x = longest(a, g, 'end'), y = longest(t, g, 'end'); if (x && y && x !== y) return true; }
    return false;
  }

  // Does typed word t pass for answer word a (both normalised, a single word)?
  // `form` is true when a is the singular or plural made from the answer word: that allows half a slip less.
  function wordMatches(t, a, form = false) {
    if (t === a) return true;
    if (/\d/.test(t) || /\d/.test(a)) return false;
    if (t[0] !== a[0] && t[0] !== a[1]) return false;
    if (clash(a, t)) return false;
    const len = [...a].length;
    return distance(a, t) <= tolerance(len) - (form ? 0.5 : 0);
  }
  const anyForm = (t, w) => forms(w).some((f, i) => wordMatches(t, f, i > 0));

  // Does the typed text (normalised) pass for one answer wording (normalised)?
  function phraseMatches(t, a) {
    if (t === a) return true;
    const digits = x => (x.match(/\d+/g) || []).join(' ');
    if (digits(a) !== digits(t)) return false;
    const tw = t.split(' '), aw = a.split(' ');
    // Same number of words: each word on its own, so a slip in a short word ("Louis XIV") is not hidden by a
    // long one. The last word may be singular or plural.
    if (tw.length === aw.length) return aw.every((w, i) => i === aw.length - 1 ? anyForm(tw[i], w) : wordMatches(tw[i], w));
    // Otherwise compare without spaces ("photo synthesis").
    const ts = tw.join(''), as = aw.join('');
    if (ts === as) return true;
    return aw.length === 1 || tw.length === 1 ? anyForm(ts, as) : false;
  }

  // The wordings of an answer worth accepting: the whole thing, the part before a bracket, and the part
  // inside it ("RuBP (ribulose bisphosphate)" accepts either), and each side of " / ".
  // A statement in logic notation ("P → Q", "¬p ⇒ q", "p ↔ q") is also accepted in words: "if p, then q",
  // "p implies q", "p only if q", "q if p"; "p if and only if q", "p iff q". Only single-letter statements, so
  // an arrow between words ("glucose → pyruvate") still reads "to". The order matters: "if q then p" (the
  // converse) is not accepted. Any arrow counts for any other ("p -> q" for "p ⇒ q"): between two letters they mean the same.
  const LETTER = '([¬~!]?\\s*\\p{L})';
  const IMPLIES = new RegExp(`^\\s*${LETTER}\\s*(?:→|⟶|⇒|⟹|->|=>|⊃)\\s*${LETTER}\\s*$`, 'u');
  const IFF = new RegExp(`^\\s*${LETTER}\\s*(?:↔|⟷|⇔|<->|<=>|≡)\\s*${LETTER}\\s*$`, 'u');
  function logic(ans) {
    const say = x => x.replace(/^[¬~!]\s*/, 'not ');
    let m = String(ans).match(IMPLIES);
    if (m) { const [p, q] = [say(m[1]), say(m[2])]; return [`if ${p} then ${q}`, `if ${p} ${q}`, `${p} implies ${q}`, `${p} only if ${q}`, `${q} if ${p}`, `${p} to ${q}`]; }
    m = String(ans).match(IFF);
    if (m) { const [p, q] = [say(m[1]), say(m[2])]; return [`${p} if and only if ${q}`, `${p} iff ${q}`, `${q} if and only if ${p}`, `${q} iff ${p}`]; }
    return [];
  }

  function variants(ans) {
    const out = [ans, ...logic(ans)];
    const m = String(ans).match(/^(.*?)\s*\((.+)\)\s*$/);
    if (m) out.push(m[1], m[2]);
    if (/\s\/\s/.test(ans)) out.push(...String(ans).split(/\s\/\s/));
    return out;
  }
  const wordings = item => [...new Set([item.answer, ...(item.accepted || [])].flatMap(variants).map(norm).filter(Boolean))];

  // Is o the same term as a, give or take singular/plural?
  function sameTerm(o, a) {
    if (o === a) return true;
    const ow = o.split(' '), aw = a.split(' ');
    return ow.length === aw.length && ow.slice(0, -1).join(' ') === aw.slice(0, -1).join(' ') && forms(aw[aw.length - 1]).includes(ow[ow.length - 1]);
  }

  // How close typed text is to a wording, for telling two near matches apart (smaller is closer).
  const closeness = (t, a) => distance(t.replace(/ /g, ''), a.replace(/ /g, '')) / Math.max(1, a.replace(/ /g, '').length);

  // item: { answer, accepted?: [], others?: [] }. `others` are other terms from the same set (other answers,
  // wrong choices) that a near miss must not be closer to.
  function markWritten(typed, item) {
    const t = norm(typed);
    if (!t) return false;
    const mine = wordings(item);
    if (mine.includes(t)) return true;
    // The question (or the hint under it) names the temperature unit, so the number alone is enough:
    // "40" or "40 degrees" for "40°C". Only in the unit asked for: "40" is not "104°F".
    const u = askedUnit(item), num = t.replace(/ degrees$/, '');
    if (u && /^(?:minus )?\d+(?:\.\d+)?$/.test(num) && mine.includes(`${num} ${TEMP[u]}`)) return true;
    const hits = mine.filter(a => phraseMatches(t, a));
    if (!hits.length) return false;
    const best = Math.min(...hits.map(a => closeness(t, a)));
    // Other terms that are really this answer, or its plural, don't count against it.
    const rivals = (item.others || []).map(norm).filter(o => o && !mine.some(a => sameTerm(o, a)));
    return !rivals.some(o => o === t || (phraseMatches(t, o) && closeness(t, o) <= best));
  }

  // Temperature units, so a question can say which one it wants. An answer such as "40°C" under a question that
  // never says Celsius leaves the student guessing (Celsius, Fahrenheit or kelvin?), so the quiz shows
  // "Answer in °C" under it (unitHint). Older sets were written before the prompts asked for the unit.
  const TEMP = { '°C': 'degrees celsius', '°F': 'degrees fahrenheit', 'K': 'kelvin' };
  const unitOf = text => {
    const t = norm(text);
    return Object.keys(TEMP).find(u => new RegExp(`\\b${TEMP[u]}\\b`).test(t));
  };
  // The unit the answer is in, when the question does not already name it; else ''.
  function unitHint(item) {
    const u = unitOf(item.answer || '');
    return u && unitOf(item.q ?? item.question ?? '') !== u ? u : '';
  }
  // The unit the student is told to answer in (by the question or by the hint), if any.
  const askedUnit = item => unitOf(item.answer || '') || '';

  // A typed answer that offers alternatives ("major assertions or major claims", "mitosis / meiosis") split
  // into its parts, so the caller can require every part to be right: listing guesses must not pass. Splits on
  // " or " (and o / ou / oder / oppure / 或 / または / 또는), "/" and ";". Commas split too, but only when every
  // comma-separated piece is short (3 words or fewer) and none starts with a word like "then" or "so", so a
  // list of terms ("mitosis, meiosis") is split while a longer answer with a comma in it ("dogs, raised from
  // Jessie's puppies") or one sentence ("if p, then q") stays whole. One part means no alternatives.
  // A piece that starts with a word that carries on a sentence ("if p, then q", "it rains, so it floods") means
  // the comma is part of one answer, not a list.
  const CLAUSE = /^(?:then|so|but|because|since|which|that|who|whose|where|when|whenever|while|if|unless|therefore|thus|hence|yet|although|though|whereas|otherwise)\b/i;
  const OR = /\s+(?:or|o|ou|oder|oppure)\s+|\s*(?:或|または|또는|[/;])\s*/iu;
  const words = x => norm(x).split(' ').filter(Boolean).length;
  function alternatives(typed) {
    return String(typed ?? '').split(OR).flatMap(x => {
      const bits = x.split(/,\s+/);
      return bits.length > 1 && bits.every(b => words(b) <= 3 && !CLAUSE.test(b.trim())) ? bits : [x];
    }).map(x => x.trim()).filter(x => norm(x));
  }

  // Most alternatives a typed answer may offer ("X or Y") before it counts as guessing.
  const MAX_ALTERNATIVES = 3;
  // Marks a whole typed answer. `markOne(wording)` marks one wording and resolves 'spelling', 'meaning' or
  // false (games.js: the local check, then Claude). An answer that offers alternatives is right only when
  // every alternative is: one right guess among wrong ones is wrong. Resolves { correct, byMeaning }.
  async function markAnswer(item, typed, markOne) {
    if (markWritten(typed, item)) return { correct: true, byMeaning: false };
    // Split only when the answer itself is one thing (an answer like "cats, dogs" is checked whole).
    const parts = alternatives(item.answer).length > 1 ? [typed] : alternatives(typed);
    if (parts.length > MAX_ALTERNATIVES) return { correct: false, byMeaning: false };
    const marks = await Promise.all((parts.length ? parts : [typed]).map(p => markOne(p)));
    const correct = marks.every(Boolean);
    return { correct, byMeaning: correct && marks.includes('meaning') };
  }

  return { norm, distance, forms, markWritten, unitHint, alternatives, markAnswer, MAX_ALTERNATIVES };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Marking;
