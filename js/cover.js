// Drawn covers for sets that have no photo (sets made from a topic, the sample set, sets whose photo was lost).
// No image service and no extra API call: an emoji (picked by Claude when the set is made, or guessed from the
// title and subject for older sets) on a blue/gold gradient. The gradient and layout come from a hash of the
// set's id and title, so a set always looks the same; the colours themselves live in styles.css (.dcover) and
// follow Light/Dark.
const Cover = (function () {
  // Checked in order against "title subject topic", first match wins: specific works and topics before
  // whole subjects.
  const KEYWORDS = [
    [/animal farm|orwell|\bpigs?\b|\bfarm/, '🐷'],
    [/1984|big brother|dystopi/, '👁️'],
    [/macbeth|hamlet|romeo|juliet|othello|king lear|shakespeare|\bplays?\b|drama|theat/, '🎭'],
    [/gatsby/, '🥂'], [/mockingbird/, '🐦'], [/lord of the flies/, '🪰'], [/of mice and men/, '🐭'],
    [/frankenstein|monster/, '🧟'], [/jekyll|hyde/, '🧪'], [/christmas carol|scrooge/, '👻'], [/harry potter|wizard|magic/, '🪄'],
    [/poem|poetry|sonnet|verse/, '🪶'],
    [/photosynth|plant|leaf|leaves|botan|flower|\btrees?\b/, '🌱'],
    [/\bdna\b|\bgenes?\b|genetic|heredit|evolution|darwin/, '🧬'],
    [/\bcells?\b|mitosis|meiosis|bacteri|virus|microb|immun/, '🦠'],
    [/heart|blood|circulat/, '🫀'], [/brain|neuro|nervous|psycholog|memory|\bmind\b/, '🧠'],
    [/anatom|body|skeleton|bone|muscle|\borgans?\b|medic|health|disease/, '🩺'],
    [/animal|zoolog|mammal|ecolog|ecosystem|habitat/, '🦊'], [/ocean|marine|sea\b|fish/, '🐠'],
    [/chem|atom|molecul|element|periodic|reaction|acid|bond/, '⚗️'],
    [/space|planet|astro|\bstars?\b|galax|solar|moon|cosmo/, '🪐'],
    [/electric|circuit|magnet|current|voltage/, '⚡'], [/physic|force|motion|energy|gravity|newton|wave|\blight\b/, '🧲'],
    [/weather|climate|volcan|earthquake|rock|geolog|earth science/, '🌋'],
    [/geograph|\bmaps?\b|countr|continent|capital|river|world/, '🌍'],
    [/war\b|wars\b|battle|militar|soldier|revolution/, '⚔️'],
    [/egypt|pharaoh|pyramid/, '🏺'], [/\brome\b|\broman|greece|greek|ancient|empire/, '🏛️'],
    [/histor|medieval|\bkings?\b|queen|civiliz|century/, '📜'],
    [/govern|politic|civics|\blaws?\b|constitution|democra|election/, '⚖️'],
    [/econom|market|financ|money|business|trade|account/, '📈'],
    [/spanish|español|french|français|german|deutsch|italian|japanese|chinese|korean|portuguese|latin|vocab|grammar|language|verb/, '🗣️'],
    [/calculus|algebra|equation|math|number|fraction|statistic|probab/, '🧮'], [/geometr|triangle|angle|trigonom/, '📐'],
    [/program|coding|code|computer|software|python|javascript|algorithm|data/, '💻'],
    [/music|song|piano|guitar|rhythm|melod/, '🎵'], [/\bart\b|paint|draw|sculpt/, '🎨'],
    [/sport|football|soccer|basketball|fitness|exercise/, '⚽'], [/cook|food|nutrition|recipe/, '🍎'],
    [/philosoph|ethic|moral/, '🤔'], [/relig|bible|church|faith|myth/, '🕊️'],
    [/novel|book|literat|english|reading|story|stories|chapter|character|author|writing|essay/, '📖'],
  ];

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // One emoji (Claude's, when it gave a sensible one), else a keyword guess, else a stack of books.
  function emoji(c) {
    const own = String((c && c.emoji) || '').trim();
    if (own && own.length <= 16 && /\p{Extended_Pictographic}/u.test(own)) return own;
    const text = [c && c.name, c && c.subject, c && c.topic].filter(Boolean).join(' ').toLowerCase();
    for (const [re, e] of KEYWORDS) if (re.test(text)) return e;
    return '📚';
  }

  // Inner HTML for a .tile-cover: style and markup. 6 palettes x mirrored layout, chosen by hash.
  function html(c) {
    const h = hash(String((c && c.id) || '') + '|' + String((c && c.name) || ''));
    const e = esc(emoji(c));
    return `<div class="dcover" data-p="${h % 6}"${(h >> 3) & 1 ? ' data-flip' : ''} aria-hidden="true">
      <span class="dcover-ghost">${e}</span><span class="dcover-badge"><span class="dcover-emoji">${e}</span></span>
    </div>`;
  }

  return { emoji, html, hash };
})();
if (typeof module !== 'undefined') module.exports = Cover;
