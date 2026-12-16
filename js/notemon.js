// Notemon: the monster battle game mode.
//
// Each turn: the monster shows what it plans to do (its intent), you pick a move, then answer a question.
// A right answer lands your move; a wrong one makes it miss. Then the monster acts.
// Moves chain into combos, monsters each have their own personality, and wild events shake things up.
//
// The rules (Engine) are plain functions with no DOM, so they can be simulated in Node to tune balance:
//   node -e "global.window={};require('./js/notemon.js');console.log(window.NotemonEngine.simulate(0.8))"
(() => {
  // ---------------- rules ----------------
  const MOVES = {
    strike:   { name: 'Strike',   icon: 'swords', lo: 16, hi: 21, desc: 'Steady damage.' },
    blast:    { name: 'Blast',    icon: 'zap',    lo: 4,  hi: 30, desc: 'Wild damage. Could be huge.' },
    guard:    { name: 'Guard',    icon: 'shield', lo: 0,  hi: 0,  desc: 'Block most of the next hit and heal a little.' },
    finisher: { name: 'Finisher', icon: 'star',   lo: 38, hi: 48, desc: 'Needs 3 energy. Huge damage that can’t be dodged or blocked.' },
    // Hidden move. Only Second Wind can push energy past full; at 4 energy this unlocks.
    // Answer ULTRA_QUESTIONS right in a row, each against the clock, and it fires at once: the monster gets no turn.
    ultra:    { name: 'Ultra Energy Blast', icon: 'burst', lo: 95, hi: 125, desc: 'Answer 3 in a row against the clock. Fires instantly and can’t be dodged or blocked.' },
    // Its lightning twin. Chain Lightning's extra energy can overcharge you too, and that charge unlocks this one instead:
    // the same 3 timed questions, then VOLT_BOLTS bolts come down (the last one the biggest) and leave the monster stunned.
    volt:     { name: 'Ultra Lightning Blast', icon: 'zap', lo: 14, hi: 18, lastLo: 30, lastHi: 40, desc: 'Answer 3 in a row against the clock. Five bolts strike at once, can’t be dodged or blocked, and leave it stunned.' },
  };
  // The charged Finishers: while you're overcharged, the Finisher button turns into one of these. Overpowered on purpose
  // (easter eggs, like the Ultras, and exempt from the balance targets), so they're the hardest thing in the game to land:
  // CHARGED_QUESTIONS right in a row, CHARGED_SECONDS each. Fires instantly and can't be dodged or blocked; a miss fizzles
  // it and spends all your energy. Second Wind's charge gives the Overdrive Finisher, Chain Lightning's the Storm Finisher.
  Object.assign(MOVES, {
    overdrive: { name: 'Overdrive Finisher', icon: 'star', lo: 170, hi: 210, heal: 25, desc: 'Answer 5 in a row, 7 seconds each. Fires instantly for colossal damage, and the leftover energy heals you 25 HP.' },
    stormfin:  { name: 'Storm Finisher',     icon: 'zap',  lo: 150, hi: 185, stun: true, desc: 'Answer 5 in a row, 7 seconds each. You become lightning: fires instantly for colossal damage and leaves it stunned.' },
  });
  // Charged moves: while you're overcharged, Strike, Blast and Guard each get a charged version. Which three you get
  // depends on what charged you (`over`): Second Wind's energy or Chain Lightning's lightning. They hit harder than a
  // combo but not as hard as the Finisher, and take VARIANT_QUESTIONS right in a row, VARIANT_SECONDS each. They only
  // spend the extra (fourth) energy, so the Finisher is still ready afterwards; a miss fizzles them and spends it too.
  // Unlike the Ultras they aren't instant: the monster still gets its turn (unless they block it or stun it).
  Object.assign(MOVES, {
    eslash:  { name: 'Energy Slash',    base: 'strike', over: 'ultra', icon: 'swords', lo: 36, hi: 42, pierce: true, desc: 'A blade of pure energy. Cuts through shields and can’t be dodged.' },
    ecannon: { name: 'Energy Cannon',   base: 'blast',  over: 'ultra', icon: 'zap',    lo: 30, hi: 46, desc: 'A huge beam. Wild damage that can’t be dodged or blocked.' },
    barrier: { name: 'Barrier Burst',   base: 'guard',  over: 'ultra', icon: 'shield', lo: 20, hi: 26, heal: 18, block: true, desc: 'Nothing gets through this turn and you heal 18 HP. Then the barrier bursts into it.' },
    tstrike: { name: 'Thunder Strike',  base: 'strike', over: 'volt',  icon: 'swords', lo: 28, hi: 34, stun: true, desc: 'A lightning-fast strike that stuns it, so it skips its next turn.' },
    lblast:  { name: 'Lightning Blast', base: 'blast',  over: 'volt',  icon: 'zap',    lo: 11, hi: 15, bolts: 3, desc: 'Three bolts strike at once. Can’t be dodged or blocked.' },
    sguard:  { name: 'Static Guard',    base: 'guard',  over: 'volt',  icon: 'shield', lo: 26, hi: 32, block: true, desc: 'Nothing gets through this turn, and the static shocks it hard.' },
  });
  const VARIANTS = ['eslash', 'ecannon', 'barrier', 'tstrike', 'lblast', 'sguard'];
  const isVariant = move => VARIANTS.includes(move);
  const VARIANT_QUESTIONS = 3, VARIANT_SECONDS = 20;
  const VOLT_BOLTS = 5;
  // The two hidden moves. Whichever overcharged you last (Second Wind or Chain Lightning) decides which one you get.
  const ULTRAS = ['ultra', 'volt'];
  const CHARGED = ['overdrive', 'stormfin'];
  // Every move answered against the clock (both Ultras and both charged Finishers) is played the same way.
  const isUltra = move => ULTRAS.includes(move) || CHARGED.includes(move);
  const isCharged = move => CHARGED.includes(move);
  const MAX_ENERGY = 3, OVERCHARGE = 4;
  const ULTRA_QUESTIONS = 3, ULTRA_SECONDS = 10;
  const CHARGED_QUESTIONS = 5, CHARGED_SECONDS = 7;
  const questionsFor = move => isCharged(move) ? CHARGED_QUESTIONS : isVariant(move) ? VARIANT_QUESTIONS : ULTRA_QUESTIONS;
  const secondsFor = move => isCharged(move) ? CHARGED_SECONDS : isVariant(move) ? VARIANT_SECONDS : ULTRA_SECONDS;
  // Every move answered as a run of questions against the clock.
  const isTimed = move => isUltra(move) || isVariant(move);

  // Checked longest first. `seq` is the end of your chain of landed moves.
  // Secret combos end in the Finisher. They're easter eggs: left out of "How combos work" and never hinted at
  // until you've landed one once (the screen remembers which you've found). Their middle pair is never a combo
  // itself, so the chain survives long enough to reach the Finisher.
  const COMBOS = [
    { id: 'meteor',   name: 'Thunder Meteor', seq: ['blast', 'strike', 'finisher'], secret: true, mult: 1.2, desc: 'Hits harder and stuns the monster, so it skips its next turn.' },
    { id: 'nova',     name: 'Supernova',      seq: ['blast', 'guard', 'finisher'],  secret: true, mult: 1.5, desc: 'Half again as much damage.' },
    { id: 'guardian', name: 'Guardian Star',  seq: ['strike', 'guard', 'finisher'], secret: true, heal: 25, guard: true, desc: 'Heal 25 HP, and your Guard blocks most of the next hit.' },
    { id: 'phantom',  name: 'Phantom Rush',   seq: ['strike', 'strike', 'finisher'], secret: true, hits: 5, lo: 10, hi: 14, merge: true, desc: 'You move so fast you leave afterimages, and all five of them strike at once.' },
    // Three-move combos. A three-move combo beats the two-move combo hiding in its last two moves.
    { id: 'triple',  name: 'Triple Strike', seq: ['strike', 'strike', 'strike'], desc: 'Double damage.' },
    { id: 'riposte', name: 'Riposte',       seq: ['strike', 'guard', 'strike'],  mult: 1.5, noDamage: true, desc: 'Half again as much damage, and you take no damage this turn.' },
    { id: 'prism',   name: 'Prism Shot',    seq: ['blast', 'guard', 'blast'],    hits: 3, lo: 8, hi: 16, desc: 'Your Guard splits the Blast into three beams.' },
    { id: 'fortress', name: 'Fortress',     seq: ['strike', 'strike', 'guard'],  noDamage: true, heal: 10, desc: 'Nothing gets through this turn, and you heal 10 HP.' },
    { id: 'breaker', name: 'Shield Breaker', seq: ['strike', 'strike', 'blast'], lo: 10, hi: 22, mult: 2, strip: true, desc: 'Smashes any shield first, then hits for double damage.' },
    { id: 'counter', name: 'Counter',       seq: ['guard', 'strike'],            desc: 'Extra damage, and you take no damage this turn.' },
    { id: 'thunder', name: 'Thunderclap',   seq: ['strike', 'blast'],            desc: 'Hits harder and stuns the monster, so it skips its next turn.' },
    { id: 'overload', name: 'Overload',     seq: ['blast', 'blast'],             recoil: 8, desc: 'Double damage, but you take 8 damage too.' },
    { id: 'ricochet', name: 'Ricochet',     seq: ['guard', 'blast'],             desc: 'Hits twice.' },
    { id: 'wind',    name: 'Second Wind',   seq: ['guard', 'guard'],             desc: 'Heal 20 HP and gain an extra energy.' },
  ];
  // Combo chains: land one more move right after a two-move combo to grow it into a bigger one.
  // A chain is a combo of its own: `from` is the combo it grows from and `then` the move that grows it.
  const CHAINS = [
    { id: 'rapid',  name: 'Rapid Blast',     from: 'overload', then: 'blast',  hits: 6, lo: 3, hi: 8, merge: true, desc: 'A machine-gun burst of six quick blasts.' },
    { id: 'arc',    name: 'Chain Lightning', from: 'thunder',  then: 'blast',  lo: 18, hi: 30, energy: 1, desc: 'A second bolt arcs into it, and the lightning gives you an extra energy.' },
    { id: 'gale',   name: 'Gale Slash',      from: 'wind',     then: 'strike', mult: 2, heal: 10, desc: 'The wind rides your Strike: double damage, and you heal 10 HP.' },
    { id: 'fist',    name: 'Thunder Fist',   from: 'thunder',  then: 'strike', mult: 2, desc: 'The lightning still crackling on you wraps your fist: double damage.' },
    { id: 'cyclone', name: 'Cyclone',        from: 'wind',     then: 'blast',  hits: 3, lo: 8, hi: 14, merge: true, desc: 'The whirlwind catches your Blast and spins it into three hits.' },
    { id: 'rebound', name: 'Rebound Kick',   from: 'ricochet', then: 'strike', mult: 1.6, strip: true, desc: 'You bounce off the mirror into a flying kick that smashes any shield first.' },
    { id: 'pointblank', name: 'Point Blank', from: 'counter',  then: 'blast',  lo: 22, hi: 34, desc: 'Fired from right up close, so the Blast can’t roll low.' },
    { id: 'reactor', name: 'Reactor',        from: 'overload', then: 'guard',  heal: 25, desc: 'Your Guard soaks up the leftover blast: heal 25 HP instead of the usual 3.' },
    // Secret chains: a two-move combo grown with the Finisher. Easter eggs, like the secret combos above.
    { id: 'judgement', name: 'Judgement Bolt', from: 'thunder', then: 'finisher', secret: true, mult: 1.6, desc: 'The storm’s biggest bolt rides your Finisher down: 1.6× damage.' },
    { id: 'bigbang',   name: 'Big Bang',       from: 'overload', then: 'finisher', secret: true, mult: 1.9, recoil: 12, desc: 'Almost double damage, but the blast hurts you for 12 too.' },
    { id: 'checkmate', name: 'Checkmate',      from: 'counter', then: 'finisher', secret: true, mult: 1.4, noDamage: true, desc: 'Hits harder, and it can’t touch you this turn.' },
  ];
  // `last` is the id of the combo you landed on your previous turn, if any (see S.lastCombo).
  function comboFor(chain, move, last = null) {
    if (last) { const k = CHAINS.find(x => x.from === last && x.then === move); if (k) return k; }
    const c = [...chain, move];
    return COMBOS.find(k => k.seq.length <= c.length && k.seq.every((m, i) => c[c.length - k.seq.length + i] === m)) || null;
  }
  // `plain` = the player chose a normal hit instead of the combo this move would finish.
  const nextCombo = (S, move, plain = false) => plain ? null : comboFor(S.chain, move, S.lastCombo);
  const ALL_COMBOS = [...COMBOS, ...CHAINS];

  // What each monster likes to do. Index = the monster's place in the line-up (and its sprite).
  const INTENTS = {
    jab:    { label: 'Attack',      icon: 'swords' },
    double: { label: 'Double hit',  icon: 'layers' },
    charge: { label: 'Charging up', icon: 'timer' },
    mega:   { label: 'Mega attack', icon: 'zap' },
    shield: { label: 'Shield up',   icon: 'shield' },
    heal:   { label: 'Heal',        icon: 'heart' },
    screech:{ label: 'Screech',     icon: 'volume' },
    vanish: { label: 'Vanish',      icon: 'eyeOff' },
    drain:  { label: 'Energy drain', icon: 'target' },
    fire:   { label: 'Fire breath', icon: 'flame' },
    roar:   { label: 'Roar',        icon: 'dizzy' },
    spores: { label: 'Spore puff',  icon: 'spore' },
    shell:  { label: 'Spiky shell', icon: 'spikes' },
    quake:  { label: 'Quake',       icon: 'quake' },
    rewind: { label: 'Rewind',      icon: 'rewind' },
    ink:    { label: 'Ink cloud',   icon: 'droplet' },
    tide:   { label: 'Rising tide', icon: 'waves' },
    ultCharge: { label: 'Charging ultimate', icon: 'timer' },
    ultimate:  { label: 'Ultimate',  icon: 'burst' }, // the label shown is the monster's own ultimate (ULTS)
  };
  // There are 10 species. Each battle draws 5 of them at random, in a random order (S.lineup), so a species can
  // turn up in any slot. How hard a monster hits and how much HP it has depend on its slot (S.mi), not its species;
  // the species decides what it does. Whoever ends up last is the boss and gets angry at half HP.
  const SPECIES = [
    { jab: 5, heal: 2, shield: 1 },                       // 0 slime: tanky, patches itself up
    { double: 4, jab: 2, screech: 2 },                    // 1 bat: quick double bites, ear-splitting screech
    { charge: 3, jab: 3, shield: 2 },                     // 2 cyclops: winds up huge beams
    { jab: 4, vanish: 3, drain: 2 },                      // 3 ghost: slippery, sometimes hides what it's doing
    { fire: 3, jab: 3, charge: 2, roar: 1 },              // 4 dragon: burns, roars
    { jab: 4, spores: 3, heal: 1 },                       // 5 puffcap (mushroom): sleepy, puffs poison spores
    { double: 3, jab: 3, shell: 2 },                      // 6 crab: pinches twice, curls into a spiky shell that pricks back
    { jab: 3, quake: 3, charge: 2 },                      // 7 golem: slow and heavy, stomps that break your chain
    { jab: 3, double: 2, rewind: 2 },                     // 8 clockwork owl: turns back time to undo your damage
    { jab: 3, double: 2, ink: 2, tide: 2 },               // 9 kraken: inks you so you can't see it coming, the tide keeps rising
  ];
  const SPECIES_COUNT = SPECIES.length, LINEUP = 5;
  // ---------------- names ----------------
  // Each set's monsters are named after its subject, and each name has to suit the creature it's on: a clockwork
  // owl is never "Pathosaurus Rex". New sets get one name per species from Claude (monsters: [{species, name}]).
  // Older sets only have 5 names written before species were drawn at random, so they get a name built here from
  // the set's subject instead, in that species' style. The same set and species always get the same name.
  const SPECIES_KEYS = ['slime', 'bat', 'cyclops', 'ghost', 'dragon', 'mushroom', 'crab', 'golem', 'owl', 'kraken'];
  // {W}: a word from the subject ("Rhetoric"); {s}: its first syllable or two, for blends ("Rhet").
  const NAME_STYLES = [
    ['{W} Slime', '{s}oozle', 'Gloopy {W}', '{s}goo'],                         // 0 slime
    ['Count {W}', '{s}bat', '{W} Nightwing', 'Fangs of {W}'],                  // 1 bat
    ['One-Eyed {W}', '{s}oclops', '{W} Eye', 'Big-Eye {W}'],                   // 2 cyclops
    ['{W} Phantom', '{s}oghoul', 'Boo-{W}', 'Ghost of {W}'],                    // 3 ghost
    ['{W} Wyrm', '{s}odrake', '{W} Dragon', 'Flamejaw {W}'],                   // 4 dragon
    ['{W} Puffcap', '{s}oshroom', 'Spore of {W}', 'Toadstool {W}'],            // 5 mushroom
    ['Sir {W} Pincer', '{s}ocrab', '{W} Snapper', 'Clawdius {W}'],             // 6 crab
    ['{W} Golem', '{s}olith', 'Boulder {W}', 'Stone {W}'],                     // 7 golem
    ['Professor {W} Hoot', '{s}owl', 'Tick-Tock {W}', 'Hoot of {W}'],          // 8 clockwork owl
    ['{W} Kraken', '{s}otopus', '{W} Tentacle', 'Inky {W}'],                    // 9 kraken
  ];
  const DULL = new Set(['and', 'the', 'for', 'with', 'from', 'into', 'about', 'notes', 'note', 'class', 'lesson', 'unit', 'chapter', 'intro', 'introduction', 'review', 'quiz', 'test', 'exam', 'study', 'part', 'week', 'basics', 'reading', 'comprehension', 'untitled', 'des', 'les', 'del', 'los', 'las', 'der', 'die', 'das', 'und', 'una', 'con', 'per', 'della']);
  const hashStr = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  // Words from the subject and title worth naming a monster after: Latin letters only (so blends stay readable),
  // 4+ letters, not filler like "notes" or "unit".
  function nameWords(set) {
    const words = [];
    for (const src of [set && set.subject, set && set.name, ...((set && set.topics) || []).map(t => t && t.name)]) {
      for (const w of String(src || '').split(/[^A-Za-zÀ-ÿ'-]+/)) {
        const clean = w.replace(/^['-]+|['-]+$/g, '');
        if (clean.length >= 4 && !DULL.has(clean.toLowerCase()) && !words.some(x => x.toLowerCase() === clean.toLowerCase())) words.push(clean[0].toUpperCase() + clean.slice(1));
      }
    }
    return words;
  }
  // "Rhetoric" -> "Rhet", "Photosynthesis" -> "Phot", "Biology" -> "Bi": up to the first consonant after a vowel run,
  // never ending in a vowel (the blend endings start with "o" or a consonant of their own).
  function stem(word) {
    const m = /^[^aeiouyà-ÿ]*[aeiouyàáâãäåèéêëìíîïòóôõöùúûü]+[^aeiouyàáâãäåèéêëìíîïòóôõöùúûü]?/i.exec(word);
    return (m ? m[0] : word.slice(0, 4)).replace(/[aeiouyàáâãäåèéêëìíîïòóôõöùúûü]+$/i, '') || word.slice(0, 3);
  }
  function monsterName(set, sp) {
    sp = ((sp % SPECIES_COUNT) + SPECIES_COUNT) % SPECIES_COUNT;
    const own = ((set && set.monsters) || []).find(m => m && m.name && m.species === SPECIES_KEYS[sp]);
    if (own) return String(own.name);
    const words = nameWords(set), seed = hashStr(((set && set.id) || '') + ':' + sp);
    const styles = NAME_STYLES[sp];
    if (!words.length) return ['Wild Slime', 'Wild Bat', 'Wild Cyclops', 'Wild Ghost', 'Wild Dragon', 'Wild Puffcap', 'Wild Crab', 'Wild Golem', 'Clockwork Owl', 'Wild Kraken'][sp];
    const W = words[seed % words.length], s = stem(W);
    const style = styles[(seed >>> 8) % styles.length];
    // A blend only works when the stem is a real syllable; otherwise use a whole-word style.
    const pick = style.includes('{s}') && s.length < 3 ? styles.find(x => !x.includes('{s}')) : style;
    return pick.replace('{W}', W).replace('{s}', s);
  }

  // Every monster has one ultimate per fight. It takes half your current HP (so on its own it can never knock you
  // out) and ignores fury and rage. It is always telegraphed: the monster spends a whole turn charging it (doing
  // nothing else), then fires on the next turn. A landed Guard cuts it to a fifth of your HP, Counter dodges it,
  // and a stun (Thunderclap, or the monster tripping) breaks it for good.
  // It becomes possible once the monster is down to ULT_FROM of its HP, and is certain by ULT_SURE.
  const ULTS = ['Big Gulp', 'Night Swarm', 'Doom Gaze', 'Soul Siphon', 'Inferno Nova', 'Spore Bloom', 'Riptide Crush', 'Landslide', 'Midnight Toll', 'Maelstrom'];
  const ULT_SHARE = 0.5, ULT_GUARD_MULT = 0.5, ULT_FROM = 0.7, ULT_SURE = 0.4, ULT_CHANCE = 0.4;
  // Dodging special moves: when a mega attack or an ultimate fires, you get one quick-time event to get out of the
  // way (keys on a keyboard, tap targets on a touch screen). Every prompt must be hit, in order, inside its window;
  // one wrong key, a stray tap, a press before the first prompt or a window running out and you take the hit.
  // Windows shrink from the first prompt to the last. They're meant to be a challenge, since a dodge takes the whole
  // hit away, but fair: the first prompt leaves time to spot it and react (Evander couldn't hit the first key of the
  // old 800 ms windows), and taps get more time than keys because a finger has to travel to the target.
  // tapPx is the target's size; a tap counts anywhere within tapSlop of its centre, so a slightly-off thumb still hits.
  const DODGE = {
    mega:     { prompts: 4, keys: ['up', 'down', 'left', 'right'],          keyMs: [1500, 1000], tapMs: [1700, 1150], tapPx: 88, tapSlop: 1.6 },
    ultimate: { prompts: 6, keys: ['up', 'down', 'left', 'right', 'space'], keyMs: [1300, 800],  tapMs: [1500, 950],  tapPx: 76, tapSlop: 1.5 },
  };
  const HIDDEN_CHANCE = [0.15, 0.25, 0.25, 0.45, 0.3, 0.15, 0.2, 0.2, 0.3, 0.25]; // chance each species hides its next move, so you can't always plan your Guard
  // New species' tricks.
  const POISON_TURNS = 3, POISON_DMG = 3;   // puffcap's spores: 3 damage a turn for 3 turns (a Guard keeps them out)
  const SPIKE_SHARE = 0.35;                 // crab's spiky shell pricks back about a third of a plain hit (combos and the Finisher are safe)
  const REWIND_SHARE = 0.5;                 // owl's rewind undoes half the damage you dealt that turn
  const TIDE_STEP = 0.2, TIDE_MAX = 3;     // kraken's rising tide: +20% damage for the rest of the fight, up to 3 times
  const INK_TURNS = 2;                      // kraken's ink hides its next 2 moves

  const EVENTS = [
    { id: 'lucky',  w: 3, text: 'Lucky star! Your next hit is a sure crit.' },
    { id: 'berry',  w: 3, text: 'Healing berry! +10 HP.' },
    { id: 'surge',  w: 3, text: 'Energy surge! +1 energy.' },
    { id: 'trip',   w: 2, text: '{name} tripped! It loses its next turn.' },
    { id: 'double', w: 2, text: 'Double trouble! Your next hit deals double damage.' },
    // The monster can get lucky too. Its bonus waits for its next ordinary attack (never a mega attack or its ultimate),
    // and the intent shows the boosted damage, so you can see it coming and Guard.
    { id: 'monLucky',  w: 1.5, mon: true, text: '{name} found a lucky star! Its next attack is a sure crit.' },
    { id: 'monDouble', w: 1,   mon: true, text: '{name} is pumped up! Its next attack deals double damage.' },
  ];
  // Raised from 0.18 when the monster's two events were added, so your own events come a bit more often and win rates stay where they were.
  const EVENT_CHANCE = 0.27;
  const MON_CRIT = 1.5, MON_DOUBLE = 2;
  // Intents a monster's Lucky / Double damage can boost: its ordinary attacks.
  const boostable = it => !!HITS[it] && it !== 'mega';
  // The multiplier the monster's bonus puts on its current intent (1 when it has none, or the intent can't use it).
  const monBonus = m => !boostable(m.intent) ? 1 : m.double ? MON_DOUBLE : m.lucky ? MON_CRIT : 1;

  function mkRng(rand = Math.random) {
    return {
      f: rand,
      int: (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1)),
      chance: p => rand() < p,
      pick: weights => { const e = Object.entries(weights).filter(([, w]) => w > 0); let r = rand() * e.reduce((s, [, w]) => s + w, 0); for (const [k, w] of e) { if ((r -= w) < 0) return k; } return e[e.length - 1][0]; },
    };
  }

  // Five different species out of the ten, shuffled.
  function drawLineup(rng, n = LINEUP) {
    const all = Array.from({ length: SPECIES_COUNT }, (_, i) => i);
    for (let i = all.length - 1; i > 0; i--) { const j = rng.int(0, i); [all[i], all[j]] = [all[j], all[i]]; }
    return all.slice(0, n);
  }
  function newBattle(names, rand, lineup) {
    const rng = mkRng(rand);
    const S = {
      rng, names, lineup: lineup && lineup.length >= names.length ? lineup.slice() : drawLineup(rng, names.length),
      you: { hp: 100, max: 100, energy: 0, over: null, burn: 0, poison: 0, weak: false, lucky: false, double: false },
      mon: null, mi: 0, chain: [], streak: 0, caught: [], answered: 0, correct: 0, combos: 0, bestHit: 0, turn: 0,
    };
    startMonster(S);
    return S;
  }
  function startMonster(S) {
    const max = 65 + S.mi * 27; // PR #49 had 63+26n and the new species brought it to 62+25n; the extra combo chains bring it back up
    S.sp = S.lineup[S.mi] % SPECIES_COUNT; // the species in this slot
    S.mon = { hp: max, max, shield: 0, stun: false, charged: false, vanish: false, enraged: false, roared: false, phase2: false, intent: null, hidden: false, ultCharging: false, ultUsed: false, tide: 0, inked: 0, lucky: false, double: false };
    rollIntent(S);
  }
  const monLo = S => Math.round(4 + 1 * S.mi), monHi = S => Math.round(8 + 2 * S.mi);
  const CATCH_HEAL = 35;
  const GUARD_MULT = 0.4;   // Guard blocks 60% of a hit
  const GUARD_HEAL = 3;
  // A hot streak fires the monster up: from 3 right answers in a row it hits harder, +12% per answer, up to +48% at 6.
  // It uses your streak from before the turn, so the damage shown in the intent is what you'll really take.
  const FURY_STEP = 0.12, FURY_FROM = 2, FURY_MAX_STREAK = 6;
  const fury = streak => 1 + FURY_STEP * Math.max(0, Math.min(streak, FURY_MAX_STREAK) - FURY_FROM);

  // How hard each attacking intent hits: one entry per hit, as a multiple of the monster's base roll.
  const HITS = { jab: [1], double: [0.65, 0.65], mega: [2.4], drain: [0.8], fire: [0.9], spores: [0.5], shell: [0.4], quake: [1], ink: [0.7] };
  // Everything that makes the monster hit harder: enraged, the kraken's tide, and your streak firing it up.
  const monMult = (m, streak) => (m.enraged ? 1.25 : 1) * (1 + TIDE_STEP * (m.tide || 0)) * fury(streak);
  // The damage the monster's intent will really do to you, using the same rounding as playTurn.
  // With a move, it assumes you answer right and land it (Guard blocks most, Counter and a stun block all).
  // Returns null when the intent isn't an attack; otherwise { lo, hi, raw: { lo, hi }, why }.
  function incoming(S, move, plain = false) {
    const m = S.mon, k = HITS[m.intent];
    if (!k && m.intent !== 'ultimate') return null;
    let raw;
    if (k) {
      const enr = monMult(m, S.streak);
      const roll = base => k.reduce((t, x) => t + Math.round(base * x * enr), 0);
      const b = monBonus(m);
      raw = { lo: Math.round(roll(monLo(S)) * b), hi: Math.round(roll(monHi(S)) * b) };
    } else {
      // The ultimate takes half the HP you'll have when it lands: after your Guard's heal or Overload's recoil.
      let hp = S.you.hp;
      if (move && canUse(S, move)) {
        let combo = isTimed(move) ? null : nextCombo(S, move, plain);
        if (combo && combo.secret && !(S.known || []).includes(combo.id)) combo = null; // don't give away a secret
        if (move === 'guard') hp += Math.min(S.you.max - hp, combo && combo.id === 'wind' ? 20 : combo && combo.heal ? combo.heal : GUARD_HEAL);
        else if (combo && combo.heal) hp += Math.min(S.you.max - hp, combo.heal);
        if (combo && combo.recoil) hp = Math.max(1, hp - combo.recoil);
        if (isVariant(move) && MOVES[move].heal) hp += Math.min(S.you.max - hp, MOVES[move].heal);
      }
      const n = ultDamage(hp); raw = { lo: n, hi: n };
    }
    let why = null, mult = 1;
    if (m.stun) why = 'stunned';
    else if (move) {
      let combo = canUse(S, move) && !isTimed(move) ? nextCombo(S, move, plain) : null;
      if (combo && combo.secret && !(S.known || []).includes(combo.id)) combo = null; // don't give away a secret
      if (isVariant(move) && canUse(S, move)) why = MOVES[move].block ? 'block' : MOVES[move].stun ? 'tstun' : null;
      else if (combo && combo.id === 'meteor') why = 'meteor';
      else if (combo && combo.noDamage) why = 'combo';
      else if (combo && combo.guard) { why = 'guard'; mult = k ? GUARD_MULT : ULT_GUARD_MULT; }
      else if (isUltra(move)) why = isCharged(move) ? 'charged' : 'ultra';
      else if (combo && combo.id === 'counter') why = 'counter';
      else if (combo && combo.id === 'thunder') why = 'thunder';
      else if (move === 'guard') { why = 'guard'; mult = k ? GUARD_MULT : ULT_GUARD_MULT; }
    }
    if (why && why !== 'guard') return { lo: 0, hi: 0, raw, why };
    return { lo: Math.round(raw.lo * mult), hi: Math.round(raw.hi * mult), raw, why };
  }

  const ultDamage = hp => Math.floor(hp * ULT_SHARE);
  function rollIntent(S) {
    const m = S.mon, r = S.rng;
    if (m.ultCharging) { m.intent = 'ultimate'; m.hidden = false; return; }
    if (m.charged) { m.intent = 'mega'; m.hidden = false; return; }
    if (!m.ultUsed && m.hp <= m.max * ULT_FROM && (m.hp <= m.max * ULT_SURE || r.chance(ULT_CHANCE))) { m.intent = 'ultCharge'; m.hidden = false; return; }
    const w = Object.assign({}, SPECIES[S.sp]);
    if (m.tide >= TIDE_MAX) w.tide = 0;
    if (m.roared) w.roar = 0;
    if (m.hp >= m.max) w.heal = 0;
    if (m.shield > 0) w.shield = 0;
    if (S.you.energy === 0) w.drain = 0;
    if (S.mon.intent && S.mon.intent !== 'jab') w[S.mon.intent] = Math.min(w[S.mon.intent] || 0, 1); // rarely the same trick twice
    m.intent = r.pick(w);
    m.hidden = r.chance(HIDDEN_CHANCE[S.sp]);
    m.inkedNow = m.inked > 0;
    if (m.inked > 0) { m.inked--; m.hidden = true; }
  }

  // A wild event that may happen at the start of a turn. Returns the event or null.
  function rollEvent(S) {
    if (S.turn < 2 || !S.rng.chance(EVENT_CHANCE)) return null;
    const w = {}; EVENTS.forEach(e => { w[e.id] = e.w; });
    if (S.you.hp >= S.you.max) w.berry = 0;
    if (S.you.energy >= MAX_ENERGY) w.surge = 0;
    if (S.mon.lucky || S.mon.double) { w.monLucky = 0; w.monDouble = 0; } // one bonus at a time
    const id = S.rng.pick(w), ev = EVENTS.find(e => e.id === id);
    if (ev.id === 'lucky') S.you.lucky = true;
    if (ev.id === 'berry') S.you.hp = Math.min(S.you.max, S.you.hp + 10);
    if (ev.id === 'surge') S.you.energy = gain(S.you.energy, MAX_ENERGY);
    if (ev.id === 'trip') S.mon.stun = true;
    if (ev.id === 'double') S.you.double = true;
    if (ev.id === 'monLucky') S.mon.lucky = true;
    if (ev.id === 'monDouble') S.mon.double = true;
    return ev;
  }

  // What the screen needs to draw the fight at one moment, so steps can be shown in order.
  function snapshot(S) {
    const y = S.you, m = S.mon;
    return {
      name: S.names[Math.min(S.mi, S.names.length - 1)], mi: S.mi, sp: S.sp, streak: S.streak, caught: S.caught.length,
      you: { hp: y.hp, max: y.max, energy: y.energy, over: y.over, burn: y.burn, poison: y.poison, weak: y.weak, lucky: y.lucky, double: y.double },
      mon: { hp: m.hp, max: m.max, shield: m.shield, enraged: m.enraged, vanish: m.vanish, stun: m.stun, ultCharging: m.ultCharging, tide: m.tide, inkedNow: !!m.inkedNow, lucky: !!m.lucky, double: !!m.double },
    };
  }

  // +1 energy up to `cap`, never taking away overcharge you already have.
  const gain = (e, cap) => Math.max(e, Math.min(cap, e + 1));
  // `you.over` remembers what overcharged you: 'volt' (Chain Lightning) or 'ultra' (Second Wind).
  // The charged Finisher you'd get right now, if any: it takes the Finisher's place while you're overcharged.
  const chargedFinisher = S => S.you.energy >= OVERCHARGE ? (S.you.over === 'volt' ? 'stormfin' : 'overdrive') : null;
  const canUse = (S, move) => move === 'finisher' ? S.you.energy >= MAX_ENERGY
    : isUltra(move) ? S.you.energy >= OVERCHARGE && (S.you.over === 'volt') === (move === 'volt' || move === 'stormfin')
    : isVariant(move) ? S.you.energy >= OVERCHARGE && (S.you.over === 'volt' ? 'volt' : 'ultra') === MOVES[move].over : true;
  // The charged Strike, Blast and Guard you can use right now (none unless you're overcharged).
  const variantsFor = S => VARIANTS.filter(mv => canUse(S, mv));
  // Push energy past full. Says so when you become overcharged, or when the charge changes kind.
  function overcharge(S, kind, add) {
    const you = S.you, was = you.energy, wasKind = you.over;
    you.energy = gain(you.energy, OVERCHARGE);
    if (you.energy < OVERCHARGE) return;
    you.over = kind;
    if (was < OVERCHARGE || wasKind !== kind) add(kind === 'volt'
      ? { who: 'you', fx: 'overcharge', volt: true, log: 'Supercharged! Lightning crackles past full…' }
      : { who: 'you', fx: 'overcharge', log: 'Overcharged! Your energy spills past full…' });
  }

  // Play one turn. Returns a list of steps for the screen to show one at a time:
  // { who: 'you'|'mon', log, dmg?, heal?, crit?, combo?, fx? } plus a final { end: 'caught'|'won'|'lost' } when relevant.
  // Ultra Energy Blast: `right` = how many of its questions were answered right (all of them lands it).
  // `plain`: the player turned down the combo this move would finish and just does the move's normal hit.
  // The move still joins the chain like any other move, but a combo waiting to grow is let go.
  function playTurn(S, move, correct, right = correct ? 1 : 0, plain = false) {
    const r = S.rng, you = S.you, m = S.mon, name = S.names[S.mi], steps = [];
    let out = steps; // where add() puts steps: resolveDodge() collects the rest of a paused turn in a new list
    const add = st => { st.snap = snapshot(S); out.push(st); return st; };
    S.turn++;
    const fierce = fury(S.streak); // streak before this turn's answer, as the intent showed
    let guardMult = 1, noDamage = false, instant = false, blockLog = null;
    // The crab's spiky shell is up while you make your move (unless it's stunned): plain hits prick you back.
    m.spiky = m.intent === 'shell' && !m.stun;
    const hpBefore = m.hp;

    if (isUltra(move)) {
      const volt = move === 'volt' || move === 'stormfin', fin = isCharged(move);
      if (fin) S.chargedTries = (S.chargedTries || 0) + 1; else S.ultraTries = (S.ultraTries || 0) + 1;
      S.lastCombo = null;
      S.answered += Math.min(questionsFor(move), right + (correct ? 0 : 1)); S.correct += right;
      you.energy = 0; you.over = null;
      if (!correct) {
        S.streak = 0; S.chain = [];
        add({ who: 'you', fx: 'fizzle', volt, kind: move, log: fin ? 'The Finisher fizzled! Your energy is spent.' : volt ? 'The lightning fizzled! Your energy is spent.' : 'The blast fizzled! Your energy is spent.' });
      } else if (fin) {
        S.streak += right; S.chain = []; S.chargedLanded = (S.chargedLanded || 0) + 1; instant = true;
        const M = MOVES[move], doubled = you.double;
        const dmg = Math.round(r.int(M.lo, M.hi) * (doubled ? 2 : 1));
        you.double = false; you.weak = false; you.lucky = false;
        m.shield = 0; m.vanish = false;
        m.hp = Math.max(0, m.hp - dmg);
        S.bestHit = Math.max(S.bestHit, dmg);
        const heal = M.heal ? Math.min(you.max - you.hp, M.heal) : 0;
        you.hp += heal;
        const stunned = !!M.stun && m.hp > 0;
        if (stunned) m.stun = true; // it skips its next turn too (and an ultimate it's charging breaks)
        add({ who: 'you', dmg, heal: heal || undefined, stunned, ultra: true, volt, kind: move, doubled, fx: 'ultra', n: dmg,
          log: move === 'stormfin' ? (stunned ? 'Storm Finisher! {name} takes {n} and is stunned!' : 'Storm Finisher! {name} takes {n}!')
            : heal ? 'Overdrive Finisher! {name} takes {n}, and you recover {b} HP!' : 'Overdrive Finisher! {name} takes {n}!', b: heal });
      } else {
        S.streak += right; S.chain = []; S.ultras = (S.ultras || 0) + 1; instant = true;
        const M = MOVES[move];
        // The lightning comes down as VOLT_BOLTS bolts; Double damage doubles every one of them.
        const k = you.double ? 2 : 1, doubled = you.double;
        const bolts = volt ? Array.from({ length: VOLT_BOLTS }, (_, i) => k * (i < VOLT_BOLTS - 1 ? r.int(M.lo, M.hi) : r.int(M.lastLo, M.lastHi))) : null;
        const dmg = volt ? bolts.reduce((a, b) => a + b, 0) : Math.round(r.int(M.lo, M.hi) * k);
        you.double = false; you.weak = false; you.lucky = false;
        m.shield = 0; m.vanish = false;
        m.hp = Math.max(0, m.hp - dmg);
        S.bestHit = Math.max(S.bestHit, dmg);
        if (volt && m.hp > 0) m.stun = true; // it skips its next turn too (and an ultimate it's charging breaks)
        if (volt) add({ who: 'you', dmg, bolts, stunned: m.hp > 0, ultra: true, volt: true, kind: move, doubled, fx: 'ultra', log: m.hp > 0 ? 'Ultra Lightning Blast! {name} takes {n} and is stunned!' : 'Ultra Lightning Blast! {name} takes {n}!', n: dmg });
        else add({ who: 'you', dmg, ultra: true, kind: move, doubled, fx: 'ultra', log: 'Ultra Energy Blast! {name} takes {n}!', n: dmg });
      }
    } else if (isVariant(move)) {
      const M = MOVES[move], volt = M.over === 'volt';
      S.variantTries = (S.variantTries || 0) + 1;
      S.answered += Math.min(VARIANT_QUESTIONS, right + (correct ? 0 : 1)); S.correct += right;
      you.energy = Math.min(you.energy, MAX_ENERGY); you.over = null; // only the extra energy is spent, hit or miss
      S.chain = []; S.lastCombo = null;
      if (!correct) {
        S.streak = 0;
        add({ who: 'you', fx: 'fizzle', volt, kind: move, log: 'Your charged move fizzled! The extra energy is spent.' });
      } else {
        S.streak += right; S.variantsLanded = (S.variantsLanded || 0) + 1;
        // Lucky makes it a sure crit; Double damage and Weakened count as usual. Shields and dodges don't.
        const sure = you.lucky, doubled = you.double, weak = you.weak;
        const k = (sure ? 1.5 : 1) * (doubled ? 2 : 1) * (weak ? 0.5 : 1);
        you.lucky = false; you.double = false; you.weak = false;
        const bolts = M.bolts ? Array.from({ length: M.bolts }, () => Math.round(r.int(M.lo, M.hi) * k)) : null;
        const dmg = bolts ? bolts.reduce((a, b) => a + b, 0) : Math.round(r.int(M.lo, M.hi) * k);
        if (M.pierce) m.shield = 0;
        m.vanish = false;
        m.hp = Math.max(0, m.hp - dmg);
        S.bestHit = Math.max(S.bestHit, dmg);
        const heal = M.heal ? Math.min(you.max - you.hp, M.heal) : 0;
        you.hp += heal;
        const stunned = !!M.stun && m.hp > 0;
        if (stunned) m.stun = true;
        if (M.block) { noDamage = true; blockLog = move === 'sguard' ? '{name} attacks, but the static throws it back!' : '{name} attacks, but your barrier holds!'; }
        const log = { eslash: 'Energy Slash! {name} takes {n}!', ecannon: 'Energy Cannon! {name} takes {n}!', lblast: 'Lightning Blast! {name} takes {n}!', sguard: 'Static Guard! {name} takes {n}!',
          tstrike: stunned ? 'Thunder Strike! {name} takes {n} and is stunned!' : 'Thunder Strike! {name} takes {n}!',
          barrier: heal ? 'Barrier Burst! {name} takes {n}, and you recover {b} HP.' : 'Barrier Burst! {name} takes {n}!' }[move];
        add({ who: 'you', fx: 'hit', variant: move, move, dmg, crit: sure, sure, doubled, weak, bolts, heal: heal || undefined, stunned, volt, n: dmg, b: heal, log });
      }
    } else if (!correct) {
      S.answered++;
      S.streak = 0; S.chain = []; S.lastCombo = null;
      add({ who: 'you', fx: 'miss', log: 'Wrong answer! Your move missed.' });
    } else {
      S.answered++; S.correct++; S.streak++;
      const combo = nextCombo(S, move, plain);
      S.chain = combo ? [] : [...S.chain, move].slice(-2);
      S.lastCombo = combo && !combo.from && combo.seq.length === 2 ? combo.id : null; // only two-move combos can grow
      if (combo) S.combos++;
      if (move !== 'finisher') you.energy = gain(you.energy, MAX_ENERGY);

      if (move === 'guard') {
        guardMult = GUARD_MULT;
        if (combo && combo.noDamage) noDamage = true;
        const heal = Math.min(you.max - you.hp, combo && combo.id === 'wind' ? 20 : combo && combo.heal ? combo.heal : GUARD_HEAL);
        you.hp += heal;
        if (combo && combo.id === 'fortress') add({ who: 'you', combo, heal, fx: 'heal', log: heal ? 'Combo! Nothing gets through, and you recover {n} HP.' : 'Combo! Nothing gets through.', n: heal });
        else if (combo && combo.id === 'wind') {
          add({ who: 'you', combo, heal, fx: 'heal', log: 'Combo! You recover {n} HP.', n: heal });
          overcharge(S, 'ultra', add);
        }
        else if (combo) add({ who: 'you', combo, heal, fx: 'heal', log: heal ? 'Combo! You recover {n} HP.' : 'Combo! You brace yourself.', n: heal });
        else add({ who: 'you', heal, fx: 'guard', log: heal ? 'You brace yourself and recover {n} HP.' : 'You brace yourself.', n: heal });
      } else {
        if (move === 'finisher') you.energy -= MAX_ENERGY; // overcharge left over is kept
        if (combo && combo.secret) S.secrets = [...new Set([...(S.secrets || []), combo.id])];
        const hits = combo && combo.id === 'ricochet' ? 2 : combo && combo.hits || 1;
        const pierce = move === 'finisher' || !!combo;
        const stripped = !!(combo && combo.strip && (m.shield > 0 || m.vanish));
        if (stripped) { m.shield = 0; m.vanish = false; }
        if (combo && combo.merge) { // Rapid Blast: many small hits, shown as one burst with the total
          let total = 0, absorbed = 0, crits = 0;
          const burst = [];
          for (let h = 0; h < hits; h++) {
            let d = r.int(combo.lo, combo.hi);
            if (you.lucky || r.chance(0.08 + 0.04 * Math.min(S.streak, 5))) { d *= 1.5; you.lucky = false; crits++; }
            if (you.double) { d *= 2; you.double = false; }
            if (you.weak) { d *= 0.5; you.weak = false; }
            d = Math.round(d);
            if (m.shield > 0 && move !== 'finisher') { const a = Math.min(m.shield, d); m.shield -= a; d -= a; absorbed += a; }
            burst.push(d); total += d;
          }
          m.vanish = false;
          m.hp = Math.max(0, m.hp - total);
          S.bestHit = Math.max(S.bestHit, total);
          add({ who: 'you', dmg: total, burst, crit: crits > 0, combo, move, hit: 0, fx: 'hit', log: combo.secret ? 'Secret combo! {name} takes {n}!' : 'Combo! {name} takes {n}!', n: total });
          if (absorbed) add({ who: 'mon', fx: 'shield', move, hit: 1, log: '{name}’s shield absorbed {n}.', n: absorbed });
        }
        for (let h = 0; h < hits && m.hp > 0 && !(combo && combo.merge); h++) {
          const mv = MOVES[move];
          let dmg = r.int(combo && combo.id === 'thunder' ? 20 : combo && combo.lo || mv.lo, combo && combo.hi || mv.hi);
          const sure = you.lucky, crit = sure || r.chance(0.08 + 0.04 * Math.min(S.streak, 5));
          if (crit) { dmg *= 1.5; you.lucky = false; }
          if (combo && (combo.id === 'triple' || combo.id === 'overload')) dmg *= 2;
          if (combo && combo.id === 'counter') dmg += 12;
          if (combo && combo.mult) dmg *= combo.mult;
          const doubled = you.double, weak = you.weak;
          if (you.double) { dmg *= 2; you.double = false; }
          if (you.weak) { dmg *= 0.5; you.weak = false; }
          dmg = Math.round(dmg);
          if (m.vanish && !pierce && r.chance(0.5)) { m.vanish = false; add({ who: 'mon', fx: 'dodge', move, combo: h === 0 ? combo : null, log: '{name} dodged your attack!' }); continue; }
          m.vanish = false;
          let absorbed = 0;
          if (m.shield > 0 && move !== 'finisher') { absorbed = Math.min(m.shield, dmg); m.shield -= absorbed; dmg -= absorbed; }
          m.hp = Math.max(0, m.hp - dmg);
          S.bestHit = Math.max(S.bestHit, dmg);
          const log = combo && h === 0 ? (combo.secret ? 'Secret combo! {name} takes {n}!' : 'Combo! {name} takes {n}!') : crit ? 'Critical hit! {name} takes {n}!' : 'You hit {name} for {n}!';
          if (dmg > 0 || !absorbed) add({ who: 'you', dmg, crit, sure: crit && sure, doubled, weak, absorbed, combo: h === 0 ? combo : null, stripped: h === 0 && stripped, move, hit: h, fx: 'hit', log, n: dmg });
          if (absorbed) add({ who: 'mon', fx: 'shield', combo: dmg > 0 || h > 0 ? null : combo, move, hit: h, animated: dmg > 0 || !absorbed ? false : true, log: '{name}’s shield absorbed {n}.', n: absorbed });
          if (m.spiky && !pierce && dmg > 0) {
            const back = Math.min(you.hp - 1, Math.round(dmg * SPIKE_SHARE));
            if (back > 0) { you.hp -= back; add({ who: 'you', fx: 'thorns', self: true, log: 'The spiky shell pricks you for {n}!', n: back, dmgYou: back }); }
          }
        }
        if (combo && (combo.id === 'thunder' || combo.id === 'meteor') && m.hp > 0) m.stun = true;
        if (combo && combo.guard) guardMult = GUARD_MULT;
        if (combo && combo.heal) {
          const heal = Math.min(you.max - you.hp, combo.heal), star = combo.id === 'guardian';
          you.hp += heal;
          add({ who: 'you', fx: 'comboHeal', heal, log: star ? (heal ? 'The star’s light heals you {n} HP.' : 'The star’s light surrounds you.') : heal ? 'You recover {n} HP.' : 'You’re already at full HP.', n: heal });
        }
        if (combo && combo.energy) overcharge(S, 'volt', add); // Chain Lightning's extra energy can spill past full
        if (combo && (combo.id === 'counter' || combo.noDamage)) noDamage = true;
        if (combo && combo.recoil) { const rec = combo.recoil; you.hp = Math.max(1, you.hp - rec); add({ who: 'you', fx: 'hurt', self: true, log: 'Recoil! You take {n}.', n: rec, dmgYou: rec }); }
      }
    }

    m.spiky = false;
    const dealt = Math.max(0, hpBefore - m.hp);
    // Monster knocked out: caught.
    if (m.hp <= 0) {
      S.caught.push({ name, index: S.sp });
      you.hp = Math.min(you.max, you.hp + CATCH_HEAL); you.burn = 0; you.poison = 0; you.weak = false;
      add({ who: 'mon', fx: 'caught', log: 'You caught {name}! +{n} HP.', n: CATCH_HEAL });
      S.mi++;
      if (S.mi >= S.names.length) { add({ end: 'won' }); return steps; }
      S.chain = []; S.lastCombo = null;
      startMonster(S);
      add({ who: 'mon', fx: 'appear', log: '{name} appears!', newMonster: true });
      return steps;
    }

    // Boss gets angry at half HP, once.
    if (S.mi === S.names.length - 1 && S.mi > 0 && !m.phase2 && m.hp <= m.max / 2) {
      m.phase2 = true; m.enraged = true; m.stun = false; m.shield = 0;
      const heal = Math.round(m.max * 0.1); m.hp += heal;
      add({ who: 'mon', fx: 'roar', log: '{name} is furious! Phase two!' });
    }

    // The Ultra Energy Blast is instant: the monster doesn't get to answer it.
    if (instant) { rollIntent(S); return steps; }

    // Monster's action.
    let qteDodged = false; // the player dodged a special move in its quick-time event (see DODGE)
    const tideMult = (m.enraged ? 1.25 : 1) * (1 + TIDE_STEP * m.tide);
    const dmgRoll = mult => Math.round(r.int(monLo(S), monHi(S)) * mult * tideMult * fierce);
    // The monster's Lucky / Double damage goes on its next ordinary attack, landed, guarded or dodged.
    const bonusMult = monBonus(m), boost = bonusMult > 1 && !m.stun ? (m.double ? 'double' : 'lucky') : null;
    if (boost) { if (boost === 'double') m.double = false; else m.lucky = false; }
    const hurtYou = (raw, log, extra = {}) => {
      if (boost) {
        raw = Math.round(raw * bonusMult);
        log = (boost === 'double' ? 'Double damage!' : 'Lucky crit!') + ' · ' + log;
        extra = Object.assign({ monBoost: boost }, extra);
      }
      let dmg = noDamage ? 0 : Math.round(raw * guardMult);
      const blocked = raw - dmg;
      you.hp = Math.max(0, you.hp - dmg);
      // Say what Guard took off in the same line, so the number you take never looks smaller than promised.
      if (qteDodged) log = m.intent === 'ultimate' ? 'You dodge the ultimate!' : 'You dodge the mega attack!';
      else if (noDamage) log = blockLog || '{name} attacks, but you dodge!';
      else if (blocked > 0) log += ' · Guard blocked {b}.';
      add(Object.assign({ who: 'mon', fx: 'attack', intent: m.intent, mi: S.sp, log, n: dmg, b: blocked, dmgYou: dmg, guarded: !noDamage && blocked > 0, dodged: noDamage, qteDodged }, extra));
    };
    // Its special moves (the mega attack and its ultimate) can be dodged in a quick-time event. With S.qte on
    // (the battle screen turns it on; the simulation doesn't), the turn pauses right before one lands: the last
    // step is { fx: 'qte' } and Engine.resolveDodge(S, dodged) plays out the rest of the turn.
    if (S.qte && !m.stun && !noDamage && (m.intent === 'mega' || m.intent === 'ultimate')) {
      add({ who: 'mon', fx: 'qte', qte: m.intent, mi: S.sp, log: m.intent === 'ultimate' ? '{name} unleashes its ultimate! Dodge it!' : '{name} unleashes a mega attack! Dodge it!' });
      S.pendingDodge = dodged => {
        S.pendingDodge = null; S.dodges = (S.dodges || 0) + (dodged ? 1 : 0);
        out = []; qteDodged = !!dodged; if (dodged) noDamage = true;
        monsterTurn();
        return out;
      };
      return steps;
    }
    return monsterTurn();
    function monsterTurn() {
    if (m.stun) {
      m.stun = false;
      if (m.ultCharging) { m.ultCharging = false; add({ who: 'mon', fx: 'ultBreak', log: '{name} is stunned and its ultimate fizzles!' }); }
      else add({ who: 'mon', fx: 'stunned', log: '{name} is stunned and can’t move!' });
      if (m.intent === 'mega') m.charged = true; // still holding the charge
    } else {
      const it = m.intent;
      if (it === 'jab') hurtYou(dmgRoll(1), '{name} hits you for {n}.');
      else if (it === 'double') hurtYou(dmgRoll(0.65) + dmgRoll(0.65), '{name} hits twice for {n}!');
      else if (it === 'charge') { m.charged = true; add({ who: 'mon', fx: 'charge', log: '{name} is charging up a big attack!' }); }
      else if (it === 'mega') { m.charged = false; hurtYou(dmgRoll(2.4), '{name} unleashes a mega attack for {n}!'); }
      else if (it === 'shield') { m.shield = 15 + 6 * S.mi; add({ who: 'mon', fx: 'shieldUp', log: '{name} raises a shield.' }); }
      else if (it === 'heal') { const h = Math.min(m.max - m.hp, 12 + 4 * S.mi); m.hp += h; add({ who: 'mon', fx: 'monHeal', log: '{name} heals {n} HP.', n: h }); }
      else if (it === 'screech') { you.weak = true; add({ who: 'mon', fx: 'screech', log: '{name} screeches! Your next move is weakened.' }); }
      else if (it === 'vanish') { m.vanish = true; add({ who: 'mon', fx: 'vanish', log: '{name} vanishes! Your next attack may miss.' }); }
      else if (it === 'drain') { you.energy = Math.max(0, you.energy - 1); hurtYou(dmgRoll(0.8), '{name} drains your energy and hits for {n}.'); }
      else if (it === 'fire') { hurtYou(dmgRoll(0.9), '{name} breathes fire for {n}! You’re burned.'); if (!noDamage && guardMult === 1) you.burn = 2; }
      else if (it === 'ultCharge') { m.ultCharging = true; m.ultUsed = true; add({ who: 'mon', fx: 'ultCharge', mi: S.sp, log: '{name} is gathering power for its ultimate!' }); }
      else if (it === 'ultimate') { m.ultCharging = false; const gm = guardMult; if (guardMult < 1) guardMult = ULT_GUARD_MULT; hurtYou(ultDamage(you.hp), '{name} unleashes its ultimate for {n}!', { ultimate: true }); guardMult = gm; }
      else if (it === 'roar') { m.roared = true; m.enraged = true; add({ who: 'mon', fx: 'roar', log: '{name} roars and becomes enraged!' }); }
      else if (it === 'spores') { const clean = noDamage || guardMult < 1; hurtYou(dmgRoll(0.5), clean ? '{name} puffs spores for {n}.' : '{name} puffs spores for {n}! You’re poisoned.'); if (!clean) you.poison = POISON_TURNS; }
      else if (it === 'shell') hurtYou(dmgRoll(0.4), '{name} pinches you from its shell for {n}.');
      else if (it === 'quake') {
        const steady = noDamage || guardMult < 1, broke = !steady && (S.chain.length > 0 || !!S.lastCombo);
        hurtYou(dmgRoll(1), broke ? '{name} stomps for {n}! The quake breaks your chain.' : '{name} stomps for {n}!', { quake: true, broke });
        if (!steady) { S.chain = []; S.lastCombo = null; }
      }
      else if (it === 'rewind') {
        const back = Math.min(m.max - m.hp, Math.round(dealt * REWIND_SHARE));
        m.hp += back;
        add({ who: 'mon', fx: 'rewind', n: back, log: back ? '{name} turns back time and undoes {n} damage!' : '{name} turns back time, but there’s nothing to undo.' });
      }
      else if (it === 'ink') { hurtYou(dmgRoll(0.7), '{name} squirts ink for {n}! You can’t see what it’s doing.'); m.inked = INK_TURNS; }
      else if (it === 'tide') { m.tide = Math.min(TIDE_MAX, m.tide + 1); add({ who: 'mon', fx: 'tide', log: 'The tide rises! {name} hits harder.' }); }
    }

    if (you.burn > 0 && you.hp > 0) { you.burn--; const b = 4; you.hp = Math.max(0, you.hp - b); add({ who: 'you', fx: 'hurt', log: 'The burn deals {n} damage.', n: b, dmgYou: b }); }
    if (you.poison > 0 && you.hp > 0) { you.poison--; const b = POISON_DMG; you.hp = Math.max(0, you.hp - b); add({ who: 'you', fx: 'poison', log: 'The poison deals {n} damage.', n: b, dmgYou: b }); }
    if (you.hp <= 0) { add({ end: 'lost' }); return out; }
    rollIntent(S);
    return out;
    }
  }
  // Finish a turn that paused for a dodge (see playTurn). Returns the rest of its steps.
  function resolveDodge(S, dodged) {
    return S.pendingDodge ? S.pendingDodge(dodged) : [];
  }

  // Rough balance check: a player who answers right with probability `acc`.
  // player 'random' (default) picks moves loosely; 'careful' reads the intent: Guards what it can see coming,
  // takes the combos that help and saves Overload for when it can afford the recoil.
  // 'hunter' plays like 'careful' but knows the secret Finisher combos and sets them up on purpose.
  // lowestHP = the lowest your HP got during the run (averaged), lowHP30 = share of runs that dipped to 30 or below.
  // `lineup` forces the species in each slot (e.g. [5, 5, 5, 5, 5] to test one species everywhere); otherwise random.
  function simulate(acc, runs = 4000, player = 'random', lineup = null) {
    let wins = 0, caught = 0, turns = 0, combos = 0, ultraTries = 0, ultras = 0, lowSum = 0, low30 = 0, secrets = 0;
    const names = ['A', 'B', 'C', 'D', 'E'];
    for (let i = 0; i < runs; i++) {
      const S = newBattle(names, Math.random, lineup);
      S.known = ALL_COMBOS.filter(k => k.secret).map(k => k.id);
      let over = false, low = S.you.hp;
      const play = (...a) => { const steps = playTurn(...a); steps.forEach(st => { if (st.combo && st.combo.secret) secrets++; if (st.snap) low = Math.min(low, st.snap.you.hp); }); low = Math.min(low, S.you.hp);
        const e = steps.find(st => st.end); if (e) { over = true; if (e.end === 'won') wins++; } };
      while (!over && S.turn < 400) {
        rollEvent(S);
        let move;
        const c = ['strike', 'blast', 'guard'].map(mv => [mv, nextCombo(S, mv)]).filter(([, k]) => k);
        const ub = ULTRAS.find(mv => canUse(S, mv));
        if (ub) {
          let right = 0; while (right < ULTRA_QUESTIONS && Math.random() < acc) right++;
          play(S, ub, right === ULTRA_QUESTIONS, right);
          continue;
        }
        const seen = S.mon.hidden ? null : incoming(S);
        if (canUse(S, 'finisher')) move = 'finisher';
        else if ((S.mon.intent === 'mega' || S.mon.intent === 'ultimate') && !S.mon.hidden) move = 'guard';
        else if (player === 'hunter' && S.you.energy === 2 && ['strike', 'blast'].includes(S.chain[S.chain.length - 1])) move = 'guard';
        else if (player === 'hunter' && S.you.energy === 1 && !(S.mon.intent === 'mega' && !S.mon.hidden)) move = 'blast';
        else if (player === 'careful' || player === 'hunter') {
          const good = c.find(([, k]) => k.id !== 'overload' || S.you.hp > 40);
          if (good) move = good[0];
          else if (!S.mon.hidden && (S.mon.intent === 'shell' || S.mon.intent === 'rewind')) move = 'guard'; // don't feed the spikes or the clock
          else if (seen && seen.hi >= 12) move = 'guard';
          else move = S.chain[S.chain.length - 1] === 'strike' ? 'blast' : 'strike';
        }
        else if (c.length && Math.random() < 0.7) move = c[0][0];
        else move = ['strike', 'strike', 'blast', 'guard'][Math.floor(Math.random() * 4)];
        play(S, move, Math.random() < acc);
      }
      caught += S.caught.length; turns += S.turn; combos += S.combos; ultras += S.ultras || 0; ultraTries += S.ultraTries || 0;
      lowSum += low; if (low <= 30) low30++;
    }
    return { acc, player, winRate: +(wins / runs).toFixed(2), lowestHP: Math.round(lowSum / runs), lowHP30: +(low30 / runs).toFixed(2),
      avgCaught: +(caught / runs).toFixed(2), avgTurns: Math.round(turns / runs), avgCombos: +(combos / runs).toFixed(1),
      secretsPerGame: +(secrets / runs).toFixed(2), ultraTriesPerGame: +(ultraTries / runs).toFixed(2), ultrasLandedPerGame: +(ultras / runs).toFixed(2) };
  }

  // ---------------- timed questions ----------------
  // The timed moves (both Ultras, both charged Finishers) give 7-10 seconds a question. Nobody can solve an equation
  // or work through a calculation that fast, so those moves only ask quick-recall questions: needsWorking() spots the
  // ones that need working out (Solve 2x + 3 = 11, Simplify, Evaluate 3(4 - 1)^2, What is 347 × 29, an answer of
  // "x = 4"). Recall about maths is still fine: "What does the c in E = mc² stand for?", "What is the formula for the
  // area of a circle?", "What is 7 × 8?". If a set has nothing else, a worked-out question gets WORKING_SECONDS instead.
  const WORKING_SECONDS = 45;
  // Verbs that ask you to work something out, in the interface languages.
  const WORK_WORDS = new RegExp([
    '\\b(solve|simplify|evaluate|calculate|compute|factori[sz]e|expand|differentiate|integrate|rearrange|work out|find the value|find the (?:derivative|integral|roots?|solutions?)|how much is|what is the value of)\\b',
    '\\b(resuelve|resolver|simplifica|simplificar|calcula|calcular|eval[uú]a|factoriza|deriva|integra|despeja|halla el valor)\\b',
    '\\b(r[ée]sou(?:s|dre)|simplifie[rz]?|calcule[rz]?|[ée]value[rz]?|factorise[rz]?|d[ée]veloppe[rz]?|d[ée]rive[rz]?|int[ée]gre[rz]?)\\b',
    '\\b(l[öo]se|l[öo]sen|vereinfache|berechne|berechnen|faktorisiere|leite .* ab|integriere)\\b',
    '\\b(risolvi|risolvere|semplifica|calcola|calcolare|fattorizza|deriva)\\b',
    '\\b(resolva|resolver|simplifique|calcule|fatore)\\b',
    '解け|解きなさい|求めよ|求めなさい|計算|簡単にせよ|因数分解|微分|積分',
    '求解|解方程|计算|化简|因式分解|求导|积分',
    '풀어|구하시오|구하라|계산|간단히|인수분해|미분|적분',
  ].join('|'), 'i');
  const OP = '[+\\-−–×÷*/^·]';
  function needsWorking(item) {
    if (!item) return false;
    if ('_work' in item) return item._work;
    // Year and page ranges ("1914-1918", "pp. 120–135") aren't subtraction.
    const q = String(item.q ?? item.question ?? '').replace(/\s+/g, ' ').replace(/\b\d{3,4}[-–]\d{2,4}\b/g, 'N');
    const right = item.choices ? String(item.choices[item.answer] ?? '') : String(item.answer ?? '');
    const work = (() => {
      if (WORK_WORDS.test(q)) return true;
      // An answer like "x = 4" or "y = -2.5" comes from solving something.
      if (/^\s*[a-zA-Z]\s*=\s*[−\-]?\s*\d/.test(right) && /\d/.test(q)) return true;
      // Percentages of something, and derivatives or integrals of a worked expression.
      if (/\d\s*%\s*(of|de|von|di|の)\s*\d/i.test(q)) return true;
      if (/\b(derivative|integral|antiderivative)s? of\b.*(\d|\^|[²³])/i.test(q)) return true;
      // Calculus and friends.
      if (/[∫∑∏∂√∛]|d\/d[a-z]|\blim\b|\blog_?\d|\bln\s*\(/.test(q)) return true;
      // An equation with an unknown in it: "2x + 3 = 11", "3(y - 1) = 12", "x² - 5x + 6 = 0".
      const coef = /(\d|\))\s*[a-zA-Z](?![a-zA-Z])|[a-zA-Z][²³]|[a-zA-Z]\s*\^\s*\d/;
      if (/[=<>≤≥]/.test(q) && coef.test(q) && /\d/.test(q)) return true;
      // Arithmetic: two operators or more, or one with a big number ("347 × 29"). "7 × 8" is quick recall.
      const runs = q.match(new RegExp(`[\\d(][\\d\\s.,()a-zA-Z²³]*?(?:\\s*${OP}\\s*[\\d(a-zA-Z][\\d.,()²³]*)+`, 'g')) || [];
      for (const run of runs) {
        if (!/\d/.test(run)) continue;
        const ops = (run.match(new RegExp(`(?<=[\\d)a-zA-Z²³]\\s*)${OP}(?=\\s*[\\d(a-zA-Z])`, 'g')) || []).length;
        const nums = run.match(/\d+(?:[.,]\d+)?/g) || [];
        if (ops >= 2) return true;
        if (ops === 1 && (nums.some(n => n.replace(/\D/g, '').length >= 3) || /[.,]\d/.test(run) || coef.test(run) || /\^/.test(run))) return true;
      }
      return false;
    })();
    try { Object.defineProperty(item, '_work', { value: work, enumerable: false }); } catch (e) { /* frozen item: just don't cache */ }
    return work;
  }

  // How the three basic moves can look. Purely visual: every look of a move does exactly the same thing.
  // The battle draws one at random each time, never the same look twice in a row.
  const LOOKS = {
    strike: ['cross', 'crescent', 'flurry', 'dash'],
    blast: ['orb', 'spread', 'beam', 'mortar', 'rain'],
    guard: ['bubble', 'hex', 'plates', 'wall'],
  };
  function pickLook(move, last, rand = Math.random) {
    const all = LOOKS[move]; if (!all) return null;
    const pool = all.filter(l => l !== last);
    return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  }

  const Engine = { LOOKS, pickLook, needsWorking, WORKING_SECONDS, MON_CRIT, MON_DOUBLE, EVENTS, EVENT_CHANCE, SPECIES, SPECIES_COUNT, SPECIES_KEYS, monsterName, drawLineup, POISON_TURNS, SPIKE_SHARE, REWIND_SHARE, ULTS, ULT_SHARE, ultDamage, monBonus, MOVES, COMBOS, CHAINS, ALL_COMBOS, INTENTS, MAX_ENERGY, OVERCHARGE, ULTRAS, CHARGED, chargedFinisher, isCharged, VARIANTS, isVariant, isTimed, variantsFor, VARIANT_QUESTIONS, VARIANT_SECONDS, questionsFor, secondsFor, VOLT_BOLTS, isUltra, ULTRA_QUESTIONS, ULTRA_SECONDS, CHARGED_QUESTIONS, CHARGED_SECONDS, comboFor, nextCombo, newBattle, rollEvent, playTurn, resolveDodge, DODGE, canUse, snapshot, simulate, monLo, monHi, incoming, fury };
  window.NotemonEngine = Engine;
  if (typeof Games === 'undefined') return; // Node simulation

  // ---------------- screen ----------------
  const { buildMC, choicesHTML, askChoices, endScreen, esc, wait, pct } = Games._kit;
  const I = Icons.icon;
  const fillName = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

  function notemon(root, c, ctx) {
    // Five slots; each gets its name once its species is drawn, so the name always fits the creature.
    const names = ['', '', '', '', ''];
    // Questions marked "Not needed" are left out, unless that would leave the battle with none at all.
    const fresh = () => { const p = buildMC(c); return p.length ? p : buildMC(c, { all: true }); };
    let pool = fresh(), qi = 0, alive = true;
    const nextQ = () => { if (qi >= pool.length) { pool = fresh(); qi = 0; } return pool[qi++]; };
    // The timed moves skip questions that need working out (Engine.needsWorking): the next quick-recall question is
    // swapped forward. Only when the whole set has none does a worked-out one come up, with a longer clock.
    const nextQuick = () => {
      for (let round = 0; round < 2; round++) {
        if (qi >= pool.length) { pool = fresh(); qi = 0; }
        const k = pool.findIndex((it, j) => j >= qi && !Engine.needsWorking(it));
        if (k >= 0) { [pool[qi], pool[k]] = [pool[k], pool[qi]]; return pool[qi++]; }
        if (!pool.slice(0, qi).some(it => !Engine.needsWorking(it))) break; // nothing quick anywhere in the set
        qi = pool.length; // the rest of this round is all working-out: start a fresh round
      }
      return nextQ();
    };
    const S = newBattle(names);
    S.lineup.forEach((sp, i) => { if (i < names.length) names[i] = monsterName(c, sp); });
    S.qte = true; // pause for a dodge when a special move fires (see dodge())
    // Secret combos you've found stay found, across battles, on this device.
    const SECRET_KEY = 'notely.notemon.secrets';
    const loadKnown = () => { try { const v = JSON.parse(localStorage.getItem(SECRET_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
    S.known = loadKnown();
    const discover = id => {
      if (S.known.includes(id)) return false;
      S.known = [...new Set([...loadKnown(), id])];
      try { localStorage.setItem(SECRET_KEY, JSON.stringify(S.known)); } catch (e) { /* storage blocked: it stays found for this battle */ }
      return true;
    };
    const shown = combo => combo && (!combo.secret || S.known.includes(combo.id)) ? combo : null;

    const monName = () => names[Math.min(S.mi, names.length - 1)];
    // The monster's next move, with the damage you'd really take. Once you've picked a move, the number
    // already counts it (Guard, Counter, Thunderclap), with the full hit struck through and a note on why.
    const WHY = {
      guard: 'Your Guard blocks most of it if you answer right.',
      counter: 'Counter: you take no damage if you answer right.',
      thunder: 'Thunderclap stuns it first if you answer right.',
      meteor: 'Thunder Meteor stuns it first if you answer right.',
      combo: 'This combo blocks all of it if you answer right.',
      stunned: 'It’s stunned and will skip this turn.',
      ultra: 'Land all 3 and it doesn’t get a turn.',
      charged: 'Land all 5 and it doesn’t get a turn.',
      block: 'Your charged Guard blocks all of it if you land all 3.',
      tstun: 'Thunder Strike stuns it first if you land all 3.',
    };
    // Notes under the intents that need one, so the danger and the ways out are always spelled out.
    const INTENT_NOTE = {
      ultCharge: 'Its ultimate comes next turn and takes half your HP.',
      ultimate: 'Guard halves it, Counter dodges it, a stun breaks it.',
      mega: 'When it fires, you get one quick chance to dodge it.',
      spores: 'Poisons you for 3 turns, unless you Guard.',
      shell: 'Plain hits prick you back. Combos and the Finisher are safe.',
      quake: 'Breaks your chain, unless you Guard.',
      rewind: 'Undoes half the damage you deal this turn.',
      ink: 'Hides its next 2 moves.',
      tide: 'It hits 20% harder for the rest of the fight.',
    };
    const span = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
    const intentHTML = (move, plain = false) => {
      const m = S.mon;
      if (m.hidden) return `<div class="intent hidden" title="It’s hiding what it will do">${I('eyeOff')}<span>???</span></div>`;
      const it = INTENTS[m.intent], d = Engine.incoming(S, move, plain);
      const cut = d && (d.lo !== d.raw.lo || d.hi !== d.raw.hi);
      const range = !d ? '' : cut ? ` <s>${span(d.raw.lo, d.raw.hi)}</s> <b class="ok">${span(d.lo, d.hi)}</b>` : ` <b>${span(d.lo, d.hi)}</b>`;
      const ult = m.intent === 'ultCharge' || m.intent === 'ultimate';
      const note = (d && d.why ? `<p class="intent-note">${WHY[d.why]}</p>` : INTENT_NOTE[m.intent] ? `<p class="intent-note">${INTENT_NOTE[m.intent]}</p>` : '')
        + (m.intent === 'ultimate' && !(d && d.lo === 0 && d.hi === 0) ? `<p class="intent-note">${INTENT_NOTE.mega}</p>` : '');
      const label = m.intent === 'ultimate' ? Engine.ULTS[S.sp] : it.label;
      // Its Lucky / Double damage is already in the numbers; the tag says why they're so big.
      const boosted = Engine.monBonus(m) > 1, tag = !boosted ? '' : m.double ? `<span class="intent-boost">×2</span>` : `<span class="intent-boost">${I('star')}Crit</span>`;
      return `<div class="intent ${m.intent === 'mega' || m.intent === 'charge' || boosted ? 'danger' : ult ? 'danger ult' : ''}" title="What it will do next">${I(it.icon)}<span>${label}</span>${tag}${range}</div>${note}`;
    };
    const badge = (on, cls, label, extra = '') => on ? `<span class="badge ${cls}"><span>${label}</span>${extra}</span>` : '';
    const monBadges = (m = S.mon, streak = S.streak) => {
      const f = Math.round((Engine.fury(streak) - 1) * 100);
      return badge(m.shield > 0, 'shield', 'Shield', ` <b>${m.shield}</b>`) + badge(m.enraged, 'bad', 'Enraged') + badge(m.tide > 0, 'bad', 'Rising tide', ` <b>+${Math.round(m.tide * 20)}%</b>`) + badge(f > 0, 'bad', 'Fired up', ` <b>+${f}%</b>`) + badge(m.vanish, '', 'Vanished') + badge(m.stun, 'ok', 'Stunned') + badge(m.lucky, 'bad boost', 'Lucky') + badge(m.double, 'bad boost', 'Double damage');
    };
    // Active bonuses stay on show until used: an aura on your character (twinkling stars for Lucky, a pulsing
    // double ring with ×2 for Double damage) and a strip above the moves and the question saying what they do.
    const AURA = `<span class="buff-aura" aria-hidden="true"><i class="ba-star"></i><i class="ba-star"></i><i class="ba-star"></i><i class="ba-ring"></i><i class="ba-ring"></i><b class="ba-x2">×2</b></span>`;
    const bonusHTML = (y = S.you) => {
      const out = [];
      if (y.lucky) out.push(`<span class="bonus lucky">${I('star')}<b>Lucky</b><span>Your next hit is a sure crit.</span></span>`);
      if (y.double) out.push(`<span class="bonus double">${I('layers')}<b>Double damage</b><span>Your next hit deals double damage.</span></span>`);
      // The monster's bonuses, in red: they're a warning, not a gift.
      const nm = { name: monName() };
      if (S.mon.lucky) out.push(`<span class="bonus foe lucky">${I('star')}<b>Lucky</b><span>${esc(fillName('{name}’s next attack is a sure crit.', nm))}</span></span>`);
      if (S.mon.double) out.push(`<span class="bonus foe double">${I('layers')}<b>Double damage</b><span>${esc(fillName('{name}’s next attack deals double damage.', nm))}</span></span>`);
      return out.length ? `<div class="bonuses">${out.join('')}</div>` : '';
    };
    const youBadges = (y = S.you, m = S.mon) => {
      return badge(y.energy >= OVERCHARGE, 'ultra' + (y.over === 'volt' ? ' volt' : ''), y.over === 'volt' ? 'Supercharged' : 'Overcharged') + badge(y.burn > 0, 'bad', 'Burned') + badge(y.poison > 0, 'bad', 'Poisoned') + badge(!!m.inkedNow, 'bad', 'Inked') + badge(y.weak, 'bad', 'Weakened') + badge(y.lucky, 'gold', 'Lucky') + badge(y.double, 'gold', 'Double damage');
    };
    // Three pips, plus a fourth glowing one only while overcharged (it stays a secret until then). Lightning's is electric blue.
    const energyHTML = (e = S.you.energy, over = S.you.over) => `<div class="energy ${e > MAX_ENERGY ? 'over' : ''}" title="Energy">${Array.from({ length: Math.max(MAX_ENERGY, e) }, (_, i) => `<i class="${i >= MAX_ENERGY ? 'on extra' + (over === 'volt' ? ' volt' : '') : i < e ? 'on' : ''}"></i>`).join('')}</div>`;
    // A move written out as icon + name. Plain text, not a button: it only names the move.
    const mvTag = mv => `<span class="mv-tag ${mv}">${I(MOVES[mv].icon)}<span>${MOVES[mv].name}</span></span>`;
    const seqHTML = seq => seq.map(mvTag).join('<span class="seq-arrow" aria-hidden="true">→</span>');
    // A combo's moves; a chain is written as the combo it grows from, then the move that grows it.
    const comboSeqHTML = k => k.from
      ? `<span class="mv-tag combo-chip">${I('layers')}<span>${COMBOS.find(x => x.id === k.from).name}</span></span><span class="seq-arrow" aria-hidden="true">→</span>${mvTag(k.then)}`
      : seqHTML(k.seq);
    // The moves you've landed in a row so far. The last ones can set up a combo.
    const chainHTML = () => {
      const ready = ['strike', 'blast', 'guard'].some(mv => canUse(S, mv) && nextCombo(S, mv));
      const grows = S.lastCombo && CHAINS.some(k => k.from === S.lastCombo && shown(k)); // secret chains never give themselves away
      if (grows) {
        const k = COMBOS.find(x => x.id === S.lastCombo);
        return `<div class="chain"><span class="chain-label">Your chain</span><span class="mv-tag combo-chip">${I('layers')}<span>${k.name}</span></span></div>
          <p class="chain-hint">Land the gold move next to grow your combo.</p>`;
      }
      const hint = !S.chain.length ? 'Land moves in a row to set up a combo.'
        : ready ? 'Gold moves finish a combo. A wrong answer resets your chain.'
        : 'A wrong answer resets your chain.';
      return `<div class="chain">${S.chain.length ? `<span class="chain-label">Your chain</span>${seqHTML(S.chain)}` : ''}</div>
        <p class="chain-hint">${hint}</p>`;
    };

    function frame() {
      root.innerHTML = `
        <div class="game-top"><span>Monster ${S.mi + 1}/${names.length}</span><span>${I('flame')} <span id="t-streak">streak ${S.streak}</span></span><span>${I('box')} <span id="t-caught">${S.caught.length} caught</span></span></div>
        <div class="arena nm">
          <div class="fighter player">
            <div class="badges" id="y-badges">${youBadges()}</div>
            <div class="sprite" id="p-sprite">${ctx.player()}${AURA}</div>
            <div class="hpbar"><i id="p-hp" style="width:${pct(S.you.hp, S.you.max)}%"></i></div>
            <div class="hpnum" id="p-num">You ${S.you.hp}/${S.you.max}</div>
            <div class="foot" id="y-energy">${energyHTML()}</div>
          </div>
          <div class="vs">VS</div>
          <div class="fighter monster">
            <div class="badges" id="m-badges">${monBadges()}</div>
            <div class="sprite mon mon-${S.sp} ${S.mi === names.length - 1 ? 'boss' : ''}" id="m-sprite">${Icons.monster(S.sp)}${AURA}</div>
            <div class="hpbar mon"><i id="m-hp" style="width:${pct(S.mon.hp, S.mon.max)}%"></i></div>
            <div class="hpnum" id="m-num">${esc(monName())} ${S.mon.hp}/${S.mon.max}</div>
            <div class="foot" id="m-intent">${intentHTML()}</div>
          </div>
          <div class="float" id="float-me"></div><div class="float" id="float-mon"></div>
          <div class="combo-pop" id="combo-pop"></div>
        </div>
        <div class="battle-log" id="log"></div>
        <div id="panel"></div>`;
    }
    const $ = sel => root.querySelector(sel);
    function refresh(sn = snapshot(S)) {
      if (!alive || !$('#p-hp')) return;
      const set = (sel, html) => { const e = $(sel); if (e && e.innerHTML !== html) e.innerHTML = html; };
      $('#p-hp').style.width = pct(sn.you.hp, sn.you.max) + '%';
      $('#m-hp').style.width = pct(sn.mon.hp, sn.mon.max) + '%';
      set('#p-num', `You ${sn.you.hp}/${sn.you.max}`);
      set('#m-num', esc(`${sn.name} ${sn.mon.hp}/${sn.mon.max}`));
      set('#y-energy', energyHTML(sn.you.energy, sn.you.over));
      set('#y-badges', youBadges(sn.you, sn.mon));
      const ps = $('#p-sprite');
      if (ps) { ps.classList.toggle('inked', !!sn.mon.inkedNow); ps.classList.toggle('buff-lucky', !!sn.you.lucky); ps.classList.toggle('buff-double', !!sn.you.double); }
      set('#m-badges', monBadges(sn.mon, sn.streak));
      set('#t-streak', `streak ${sn.streak}`);
      set('#t-caught', `${sn.caught} caught`);
      // The monster's mood shows in how it moves: charging its ultimate, enraged (faster), or worn out (slower).
      const ms = $('#m-sprite');
      if (ms) {
        ms.classList.toggle('buff-lucky', !!sn.mon.lucky); ms.classList.toggle('buff-double', !!sn.mon.double); // its Lucky / Double damage aura
        ms.classList.toggle('ult-charging', !!sn.mon.ultCharging);
        ms.classList.toggle('angry', !!sn.mon.enraged);
        ms.classList.toggle('weary', sn.mon.hp > 0 && sn.mon.hp <= sn.mon.max * 0.3 && !sn.mon.enraged);
      }
    }
    const say = (text, vars = {}) => { const l = $('#log'); if (l) l.classList.remove('event'); if (l) l.textContent = fillName(text, Object.assign({ name: monName() }, vars)); };
    function floatNum(which, text, cls) {
      const f = $(which === 'me' ? '#float-me' : '#float-mon'); if (!f) return;
      f.textContent = text; f.className = 'float ' + (which === 'me' ? 'me ' : 'mon ') + cls;
      void f.offsetWidth; f.classList.add('show');
    }
    // Replay a one-off CSS animation. The class comes off again when it ends (except 'caught', which must stay
    // hidden), so one sprite can lunge, then shake, then pulse without the classes fighting each other.
    function flash(el, cls) {
      const e = $(el); if (!e) return;
      e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls);
      if (cls !== 'caught') e.addEventListener('animationend', function off(ev) { if (ev.target !== e) return; e.classList.remove(cls); e.removeEventListener('animationend', off); });
    }

    // Secret combos only show up here once you've found one; until then nothing says they exist.
    function secretsHTML() {
      const all = ALL_COMBOS.filter(k => k.secret), found = all.filter(k => S.known.includes(k.id));
      if (!found.length) return '';
      const left = all.length - found.length;
      return `<p class="combo-intro secret-head">${I('star')} <span>Secret combos you’ve found</span></p>
        <ul class="secret-list">${found.map(k => `<li><span class="seq">${comboSeqHTML(k)}</span><span class="cinfo"><b>${k.name}</b><span class="cdesc">${k.desc}</span></span></li>`).join('')}</ul>
        ${left ? `<p class="secret-left">Secrets left to find: ${left}</p>` : ''}`;
    }

    // Step 1: choose a move.
    function chooseMove(msg) {
      if (!alive) return;
      $('#m-intent').innerHTML = intentHTML();
      refresh();
      // The crab's spiky shell: its spikes stand up while you choose and answer, and go down once it acts.
      $('#m-sprite')?.classList.toggle('spiky', S.mon.intent === 'shell' && !S.mon.hidden && !S.mon.stun);
      say(msg || 'Pick a move, then answer to land it.');
      const moves = ['strike', 'blast', 'guard', 'finisher'];
      // The hidden moves: one only shows up while you're overcharged, and they aren't listed anywhere else.
      const ub = Engine.ULTRAS.find(mv => canUse(S, mv));
      const ultra = ub ? `<button class="move ultra ${ub === 'volt' ? 'volt' : ''}" data-mv="${ub}">
          <span class="move-name">${I(MOVES[ub].icon)}<b>${MOVES[ub].name}</b><span class="ultra-tag">Unlocked</span></span>
          <small>${MOVES[ub].desc}</small>
        </button>` : '';
      // While you're overcharged, Strike, Blast and Guard each have a charged version too.
      const vs = Engine.variantsFor(S), vVolt = S.you.over === 'volt';
      const charged = vs.length ? `<div class="charged-row ${vVolt ? 'volt' : ''}">
          <p class="charged-head">${I(vVolt ? 'zap' : 'burst')}<b>${vVolt ? 'Supercharged moves' : 'Overcharged moves'}</b><span>3 in a row, 20 seconds each. Uses your extra energy.</span></p>
          <div class="charged-moves">${vs.map(mv => `<button class="move variant ${vVolt ? 'volt' : ''}" data-mv="${mv}">
            <span class="move-name">${I(MOVES[mv].icon)}<b>${MOVES[mv].name}</b></span>
            <small>${MOVES[mv].desc}</small>
          </button>`).join('')}</div>
        </div>` : '';
      $('#panel').innerHTML = `
        ${bonusHTML()}
        ${chainHTML()}
        ${ultra}
        ${charged}
        <div class="moves">${moves.map(mv => {
          // While you're overcharged the Finisher turns into its charged version (it spends the whole charge).
          const cf = mv === 'finisher' && Engine.chargedFinisher(S);
          if (cf) return `<button class="move finisher charged ${cf === 'stormfin' ? 'volt' : ''}" data-mv="${cf}">
            <span class="move-name">${I(MOVES[cf].icon)}<b>${MOVES[cf].name}</b><span class="ultra-tag">${cf === 'stormfin' ? 'Supercharged' : 'Overcharged'}</span></span>
            <small>${MOVES[cf].desc}</small>
          </button>`;
          const M = MOVES[mv], ok = canUse(S, mv), combo = ok ? shown(nextCombo(S, mv)) : null;
          return `<button class="move ${mv} ${combo ? 'has-combo' : ''}" data-mv="${mv}" ${ok ? '' : 'disabled'}>
            <span class="move-name">${I(M.icon)}<b>${M.name}</b></span>
            <small>${M.desc}</small>
            ${combo ? `<span class="combo-tag">
              <span class="ct-head">${I(combo.secret ? 'star' : 'layers')}<span>${combo.secret ? 'Secret combo' : 'Combo'}</span> <b>${combo.name}</b></span>
              <span class="ct-seq">${(combo.from ? [COMBOS.find(x => x.id === combo.from).name, MOVES[combo.then].name] : combo.seq.map(m => MOVES[m].name)).map(n => `<span>${n}</span>`).join('<span aria-hidden="true"> → </span>')}</span>
              <span class="ct-desc">${combo.desc}</span>
            </span>` : ''}
          </button>`;
        }).join('')}</div>
        <details class="combo-book"><summary>${I('layers')} <span>How combos work</span>${I('chevronDown', 'chev')}</summary>
          <p class="combo-intro">Land these moves one after another, answering right each time, to trigger a combo. A wrong answer resets your chain. Combo attacks can’t be dodged.</p>
          <p class="combo-intro">When a move would finish a combo, you can fire the combo or just do a normal hit.</p>
          <ul>${COMBOS.filter(k => !k.secret).map(k => `<li><span class="seq">${seqHTML(k.seq)}</span><span class="cinfo"><b>${k.name}</b><span class="cdesc">${k.desc}</span></span></li>`).join('')}</ul>
          <p class="combo-intro chain-head">${I('layers')} <span>Combo chains</span></p>
          <p class="combo-intro">Right after one of these combos, land one more move to grow it into a bigger combo.</p>
          <ul>${CHAINS.filter(k => !k.secret).map(k => `<li><span class="seq">${comboSeqHTML(k)}</span><span class="cinfo"><b>${k.name}</b><span class="cdesc">${k.desc}</span></span></li>`).join('')}</ul>
          ${secretsHTML()}
        </details>`;
      root.querySelectorAll('.move').forEach(b => b.onclick = () => ask(b.dataset.mv));
    }

    // Changed your mind? Back (before you answer) returns to the moves. The same question comes back next,
    // so backing out can't be used to skip a hard one. Nothing is spent: the turn hasn't happened yet.
    const backHTML = `<button type="button" class="move-back" aria-label="Back to moves">${I('arrowLeft')}<span>Back</span></button>`;
    function wireBack(onBack) {
      const b = root.querySelector('.move-back'); if (!b) return;
      b.onclick = () => { if (onBack) onBack(); qi = Math.max(0, qi - 1); chooseMove('Pick a different move.'); };
    }

    // Step 2: answer to land it.
    function ask(move) {
      if (Engine.isTimed(move)) return askUltra(move);
      const item = nextQ(), M = MOVES[move];
      // When this move would finish a combo you know about, you choose: fire the combo or just do the
      // move's normal hit. Secrets you haven't found aren't offered (that would give them away), so they
      // still go off as a surprise the first time.
      const combo = canUse(S, move) ? shown(nextCombo(S, move)) : null;
      let plain = false;
      const choiceHTML = () => !combo ? '' : `<div class="hit-choice" role="group" aria-label="Combo or normal hit">
          <button type="button" class="hc combo ${plain ? '' : 'on'}" data-plain="0" aria-pressed="${!plain}">${I(combo.secret ? 'star' : 'layers')}<span>${combo.secret ? 'Secret combo' : 'Combo'}</span> <b>${combo.name}</b></button>
          <button type="button" class="hc plain ${plain ? 'on' : ''}" data-plain="1" aria-pressed="${plain}">${I(M.icon)}<span>${move === 'guard' ? 'Normal guard' : 'Normal hit'}</span></button>
        </div>
        <p class="hc-note">${!plain ? combo.desc : combo.from ? 'No combo this time, so your last combo won’t grow.' : 'No combo this time. The move still joins your chain.'}</p>`;
      $('#m-intent').innerHTML = intentHTML(move);
      $('#panel').innerHTML = `<div class="qpanel"><div class="using">${I(M.icon)}<span>Your move</span> <b>${M.name}</b>${S.you.lucky ? `<span class="using-bonus lucky">${I('star')}Lucky</span>` : ''}${S.you.double ? `<span class="using-bonus double">×2</span>` : ''}${backHTML}</div><div id="hit-choice">${choiceHTML()}</div><p class="qtext">${esc(item.q)}</p>${choicesHTML(item)}<div id="after"></div></div>`;
      const wire = () => root.querySelectorAll('.hc').forEach(b => b.onclick = () => {
        if (plain === (b.dataset.plain === '1')) return;
        plain = b.dataset.plain === '1';
        $('#hit-choice').innerHTML = choiceHTML(); wire();
        $('#m-intent').innerHTML = intentHTML(move, plain);
      });
      wire();
      wireBack();
      say(combo ? 'Pick combo or normal hit, then answer to land it.' : 'Answer correctly to land your move.');
      askChoices(root, item).then(async ({ correct }) => {
        if (!alive) return;
        root.querySelector('.move-back')?.remove();
        root.querySelectorAll('.hc').forEach(b => { b.disabled = true; });
        if (!correct) await showMiss(item, 'Wrong! The answer was "{answer}".');
        else await wait(350);
        if (!alive) return;
        // A right answer keeps the question up: play() clears it, or a cut-scene fades it out.
        if (!correct) $('#panel').innerHTML = '';
        await play(playTurn(S, move, correct, correct ? 1 : 0, plain));
      });
    }

    // Show the right answer (and why) after a miss, and wait for Continue.
    async function showMiss(item, log) {
      const after = $('#after');
      after.innerHTML = `<div class="explain"><p class="qtext">${esc(item.explanation || '')}</p><button class="btn primary" id="cont">${I('arrowRight')} Continue</button></div>`;
      if (!item.explanation) after.querySelector('p').remove();
      say(log, { answer: item.choices[item.answer] });
      await new Promise(res => { after.querySelector('#cont').onclick = res; });
    }

    // The Ultra Energy Blast: ULTRA_QUESTIONS questions in a row, each against the clock. One miss or one timeout and it fizzles.
    async function askUltra(move = 'ultra') {
      const M = MOVES[move], n = Engine.questionsFor(move);
      let right = 0;
      for (let i = 0; i < n; i++) {
        const item = nextQuick();
        const secs = Engine.needsWorking(item) ? Math.max(Engine.WORKING_SECONDS, Engine.secondsFor(move)) : Engine.secondsFor(move);
        const pips = Array.from({ length: n }, (_, k) => `<i class="${k < i ? 'on' : k === i ? 'now' : ''}"></i>`).join('');
        $('#m-intent').innerHTML = intentHTML(move);
        const voltQ = move === 'volt' || move === 'stormfin' || (MOVES[move].over === 'volt');
        $('#panel').innerHTML = `<div class="qpanel ultra-q ${voltQ ? 'volt' : ''} ${Engine.isCharged(move) ? 'charged' : ''} ${Engine.isVariant(move) ? 'variant' : ''}">
          <div class="using">${I(M.icon)}<span>Your move</span> <b>${M.name}</b><span class="ultra-pips" aria-label="Question ${i + 1} of ${n}">${pips}</span>${i === 0 ? backHTML : ''}</div>
          <div class="ultra-clock">${I('timer')}<div class="ultra-bar"><i style="animation-duration:${secs}s"></i></div><span id="u-secs" aria-label="Seconds left">${secs}</span></div>
          <p class="qtext">${esc(item.q)}</p>${choicesHTML(item)}<div id="after"></div></div>`;
        say(i === 0 ? 'Charging! Answer {n} in a row before time runs out.' : 'Keep going! {n} to go.', { n: i === 0 ? n : n - i });
        const btns = [...root.querySelectorAll('.choice')];
        let left = secs, tick;
        const timeUp = new Promise(res => {
          tick = setInterval(() => {
            left--; const el = $('#u-secs'); if (el) el.textContent = Math.max(0, left);
            if (left <= 3) root.querySelector('.ultra-clock')?.classList.add('low');
            if (left <= 0) res({ correct: false, timeout: true });
          }, 1000);
        });
        // Only the first question can be backed out of: once one is answered, the move has started.
        let backed = false, unback;
        const backOut = new Promise(res => { unback = res; });
        if (i === 0) wireBack(() => { backed = true; clearInterval(tick); unback({ back: true }); });
        const res = await Promise.race([askChoices(root, item), timeUp, backOut]);
        clearInterval(tick);
        if (backed || res.back) return;
        root.querySelector('.move-back')?.remove();
        if (!alive) return;
        root.querySelector('.ultra-clock')?.classList.add('stop');
        if (res.timeout) { btns.forEach(b => b.disabled = true); btns[item.answer]?.classList.add('correct'); }
        if (!res.correct) {
          await showMiss(item, res.timeout ? 'Time’s up! The answer was "{answer}".' : 'Wrong! The answer was "{answer}".');
          if (!alive) return;
          $('#panel').innerHTML = '';
          return play(playTurn(S, move, false, right));
        }
        right++;
        await wait(350);
        if (!alive) return;
      }
      await play(playTurn(S, move, true, right)); // the cut-scene fades the question out
    }

    // The Finisher and the Ultra Energy Blast get full-screen cut-scenes (js/cinematic.js). The question fades out,
    // the fighters fly to the middle of the screen and the move plays out; the battle waits until it's over.
    // With reduced motion it's a short still card instead. Tap, Esc, Enter or Space skips it.
    let scene = null;
    // Which cut-scene a step plays, if any: the Finisher, the UEB, or the combo it lands (one step carries it).
    const COMBO_SCENES = ['triple', 'counter', 'thunder', 'overload', 'ricochet', 'wind', 'meteor', 'nova', 'guardian',
      'riposte', 'prism', 'fortress', 'breaker', 'rapid', 'arc', 'gale',
      'fist', 'cyclone', 'rebound', 'pointblank', 'reactor', 'phantom', 'judgement', 'bigbang', 'checkmate'];
    const sceneOf = st => {
      if (st.cined) return null;
      if (st.fx === 'ultra') return st.kind || (st.volt ? 'volt' : 'ultra');
      if (st.variant && st.fx === 'hit') return st.variant;
      if (st.fx === 'attack' && st.ultimate && st.dmgYou > 0) return 'ult';
      if (st.combo && COMBO_SCENES.includes(st.combo.id) && (st.fx === 'hit' || st.fx === 'heal' || (st.fx === 'shield' && st.animated))) return st.combo.id;
      if (st.fx === 'hit' && st.move === 'finisher') return 'finisher';
      return null;
    };
    // Things a combo scene shows that live on other steps: Ricochet's second hit, Overload's recoil, Second Wind's
    // heal and overcharge. The steps it covers don't animate again afterwards.
    function sceneExtras(steps, st) {
      const id = st.combo && st.combo.id, rest = steps.slice(steps.indexOf(st) + 1), x = {};
      if (id === 'ricochet') { const nx = rest.find(s => s.hit === 1 && (s.fx === 'hit' || s.fx === 'shield')); if (nx) { nx.cined = nx.covered = true; if (nx.fx === 'hit') x.dmg2 = nx.dmg; } }
      if (st.combo && st.combo.recoil) { const h = rest.find(s => s.fx === 'hurt' && s.self); if (h) x.recoil = h.dmgYou; }
      if (id === 'wind') { x.heal = st.heal; x.overcharge = rest.some(s => s.fx === 'overcharge'); }
      if (id === 'arc') x.overcharge = rest.some(s => s.fx === 'overcharge'); // the lightning's extra energy spilled past full
      if (id === 'guardian' || id === 'gale') { const h = rest.find(s => s.fx === 'comboHeal'); if (h) x.heal = h.heal; }
      if (id === 'fortress' || id === 'reactor') x.heal = st.heal;
      if (id === 'prism') { x.beams = [st.dmg]; rest.filter(s => s.hit > 0 && (s.fx === 'hit' || s.fx === 'shield')).forEach(s => { s.cined = s.covered = true; if (s.fx === 'hit') x.beams.push(s.dmg); }); }
      if (st.burst) { x.burst = st.burst; const sh = rest.find(s => s.fx === 'shield'); if (sh) sh.cined = sh.covered = true; }
      if (st.stripped) x.stripped = true;
      if (st.combo && st.combo.secret) x.secret = true;
      return x;
    }
    async function cinema(kind, st) {
      const clear = () => {
        const p = $('#panel'); if (p) p.innerHTML = '';
        if (Engine.isTimed(kind)) { $('#y-energy').innerHTML = energyHTML(); $('#y-badges').innerHTML = youBadges(); } // the overcharge is spent
      };
      if (!window.NotemonCinema || !$('#p-sprite') || !$('#m-sprite')) return clear();
      const ult = kind === 'ult', mi = (st.mi || 0) % Engine.ULTS.length;
      const name = ult ? Engine.ULTS[mi] : MOVES[kind] ? MOVES[kind].name : st.combo.name;
      // Your cut-scenes play a powered-up version when the hit is a crit or double damage (see boost in cinematic.js).
      const base = kind === 'volt' ? { bolts: st.bolts, stunned: st.stunned } : Engine.isCharged(kind) || Engine.isVariant(kind) ? { stunned: st.stunned, heal: st.heal, bolts: st.bolts } : st.extra;
      const extra = ult ? { mi, guarded: st.guarded, blocked: st.b } : Object.assign({}, base, { crit: !!st.crit, sure: !!st.sure, doubled: !!st.doubled });
      scene = NotemonCinema.play(kind, { root, me: $('#p-sprite'), mon: $('#m-sprite'), dmg: ult ? st.dmgYou : st.dmg, name, extra, onHidden: clear });
      await scene.done;
      scene = null;
    }

    // ---- attack animations ----
    // Every move and monster action gets a short CSS effect (.afx-* in styles.css) drawn in the arena between the
    // two fighters. attackFX plays the wind-up and resolves at the moment of impact with how long that took, so the
    // damage number lands with the hit. With reduced motion there are no effects and no wait.
    const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function centre(sel) {
      const arena = root.querySelector('.arena'), el = $(sel);
      if (!arena || !el) return null;
      const box = arena.getBoundingClientRect(), r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
    }
    // Put one effect element in the arena at `at`, aimed at `to` (sets --dx/--dy/--len/--ang), gone after `life` ms.
    function fxEl(cls, at, to, vars = {}, life = 1100) { return fxEl0(cls, at, to, vars, life); }
    function fxEl0(cls, at, to, vars = {}, life = 1100) {
      const arena = root.querySelector('.arena'); if (!arena || !at) return null;
      const e = document.createElement('span');
      e.className = 'afx ' + cls; e.setAttribute('aria-hidden', 'true');
      const v = Object.assign({ x: at.x + 'px', y: at.y + 'px' }, vars);
      if (to) { const dx = to.x - at.x, dy = to.y - at.y; Object.assign(v, { dx: dx + 'px', dy: dy + 'px', len: Math.hypot(dx, dy) + 'px', ang: Math.atan2(dy, dx) + 'rad' }); }
      e.style.cssText = Object.entries(v).map(([k, val]) => `--${k}:${val}`).join(';');
      arena.appendChild(e);
      setTimeout(() => e.remove(), life);
      return e;
    }
    const moveSprite = (sel, cls) => flash(sel, cls);
    async function attackFX(st) {
      if (st.cined) return 0; // already shown in a cut-scene
      const sc = sceneOf(st);
      if (sc && !Engine.isUltra(sc)) { const t0 = Date.now(); await cinema(sc, st); st.cined = true; return Date.now() - t0; }
      if (reduceMotion()) return 0;
      const me = centre('#p-sprite'), mon = centre('#m-sprite');
      if (!me || !mon) return 0;
      const t0 = Date.now(), done = () => Date.now() - t0;
      const pop = (at, c = 'var(--accent)', size = 1) => fxEl('afx-pop', at, null, { c, k: size });
      // Your attacks: the first hit of a move plays the full effect; Ricochet's second hit bounces in from above.
      // A sure crit (Lucky star) locks on first. A crit plays the move's own effect powered up (bigger, gold-edged),
      // and double damage plays it twice: the move lands, then a mirrored second copy hits again.
      // Crits, double damage, shields and dodges also add their own touch at impact.
      if ((st.fx === 'hit' || st.fx === 'dodge' || (st.fx === 'shield' && st.animated)) && st.move) {
        const ps = $('#p-sprite'); // the bonus is spent: its aura goes as the move starts
        if (ps && st.fx === 'hit') { if (st.sure) ps.classList.remove('buff-lucky'); if (st.doubled) ps.classList.remove('buff-double'); }
        if (st.sure) { await lockOn(mon); }
        const crit = st.fx === 'hit' && !!st.crit;
        if (st.fx === 'hit' && st.doubled) {
          await yourAttack(st, me, mon, { crit });
          flash('#m-sprite', crit ? 'crit-hit' : 'hit'); flash('.arena', 'jolt');
          await wait(170);
          await yourAttack(st, me, mon, { crit, twin: true });
        } else await yourAttack(st, me, mon, { crit });
        hitExtras(st, me, mon);
        return done();
      }
      return otherFX(st, me, mon, t0, done, pop);
    }
    // Lucky and Double damage arrive with a short effect on you, then their aura stays until you use them.
    // The monster's arrive the same way on the monster, in red.
    async function eventFX(ev) {
      if (reduceMotion() || !['lucky', 'double', 'monLucky', 'monDouble'].includes(ev.id)) return 0;
      if (ev.mon) return monEventFX(ev);
      const me = centre('#p-sprite'); if (!me) return 0;
      const t0 = Date.now();
      if (ev.id === 'lucky') {
        fxEl('afx-fallstar', me, null, {}, 900); await wait(520);
        fxEl('afx-rays', me, null, { c: 'var(--gold-fill)' }, 800);
        for (let i = 0; i < 8; i++) fxEl('afx-spark', me, null, { r: i * 45 + 'deg', c: 'var(--gold-fill)' }, 600);
      } else {
        [-1, 1].forEach(side => fxEl('afx-twin', { x: me.x + side * 80, y: me.y }, me, {}, 600)); await wait(380);
        const x = fxEl('afx-x2', { x: me.x, y: me.y - 34 }, null, {}, 1000); if (x) x.textContent = '×2';
        fxEl('afx-pop', me, null, { c: 'var(--gold-fill)', k: 1.8 }, 600);
        flash('.arena', 'jolt');
      }
      flash('#p-sprite', 'pulse');
      return Date.now() - t0;
    }
    async function monEventFX(ev) {
      const mon = centre('#m-sprite'); if (!mon) return 0;
      const t0 = Date.now();
      if (ev.id === 'monLucky') {
        fxEl('afx-fallstar foe', mon, null, {}, 900); await wait(520);
        fxEl('afx-rays', mon, null, { c: 'var(--bad)' }, 800);
        for (let i = 0; i < 8; i++) fxEl('afx-spark', mon, null, { r: i * 45 + 'deg', c: 'var(--bad)' }, 600);
      } else {
        [-1, 1].forEach(side => fxEl('afx-twin foe', { x: mon.x + side * 80, y: mon.y }, mon, {}, 600)); await wait(380);
        const x = fxEl('afx-x2 foe', { x: mon.x, y: mon.y - 34 }, null, {}, 1000); if (x) x.textContent = '×2';
        fxEl('afx-pop', mon, null, { c: 'var(--bad)', k: 1.8 }, 600);
        flash('.arena', 'jolt');
      }
      flash('#m-sprite', 'pulse');
      return Date.now() - t0;
    }
    // A sure crit: a gold sight closes in on the monster before you strike.
    async function lockOn(mon) {
      fxEl('afx-lock', mon, null, {}, 900);
      [0, 90, 180, 270].forEach(r => fxEl('afx-tick', mon, null, { r: r + 'deg' }, 900));
      await wait(420);
    }
    // What lands with the hit, on top of the move's own effect.
    function hitExtras(st, me, mon) {
      const at = st.fx === 'dodge' ? { x: mon.x + 30, y: mon.y } : mon;
      if (st.fx === 'dodge') { fxEl('afx-whiff', { x: mon.x - 10, y: mon.y }, null, {}, 600); return; }
      if (st.absorbed) {
        fxEl('afx-hex', mon, null, {}, 700);
        [200, 240, 280, 160, 320].forEach((deg, i) => fxEl('afx-spark', mon, null, { r: deg + 'deg', t: i * 20 + 'ms', c: 'var(--accent)' }, 600));
      }
      if (st.fx !== 'hit') return;
      if (st.sure) {
        fxEl('afx-star', at, null, {}, 1000);
        fxEl('afx-rays', at, null, { c: 'var(--gold-fill)' }, 900);
        fxEl('afx-veil', { x: 0, y: 0 }, null, { c: 'var(--gold-fill)' }, 500);
        flash('.arena', 'jolt-big');
      } else if (st.crit) {
        fxEl('afx-slash', at, null, { r: '45deg', c: '#fff', w: '150px' }, 600);
        fxEl('afx-slash', at, null, { r: '-45deg', c: '#fff', w: '150px' }, 600);
        fxEl('afx-pop', at, null, { c: '#fff', k: 2.2 }, 600);
        for (let i = 0; i < 8; i++) fxEl('afx-spark', at, null, { r: i * 45 + 22 + 'deg', c: 'var(--gold-fill)' }, 600);
        fxEl('afx-veil', { x: 0, y: 0 }, null, { c: '#fff' }, 400);
        flash('.arena', 'jolt');
      }
      if (st.doubled) setTimeout(() => { fxEl('afx-pop', { x: at.x + 14, y: at.y - 10 }, null, { c: 'var(--gold-fill)', k: 1.6 }, 600); fxEl('afx-echo', at, null, {}, 700); }, 130);
      if (st.weak && !st.crit) fxEl('afx-pop', at, null, { c: 'var(--muted)', k: 0.6 }, 500);
    }
    // Your move's own effect. Resolves at impact with how long it took.
    // `b` picks a variant: b.crit powers every piece up (.pw in styles.css), b.twin is double damage's second copy,
    // mirrored and tinted gold so the two read as separate hits.
    async function yourAttack(st, me, mon, b = {}) {
      const t0 = Date.now(), done = () => Date.now() - t0;
      const tag = (b.crit ? ' pw' : '') + (b.twin ? ' twin' : ''), flip = b.twin ? -1 : 1;
      const fxEl = (cls, at, to, vars, life) => fxEl0(cls + tag, at, to, vars, life);
      const pop = (at, c = 'var(--accent)', size = 1) => fxEl('afx-pop', at, null, { c: b.twin ? 'var(--gold-fill)' : c, k: size * (b.crit ? 1.5 : 1) });
      const kind = st.combo ? st.combo.id : st.move;
      {
        const target = st.fx === 'dodge' ? { x: mon.x + 30, y: mon.y } : mon;
        if (st.hit === 1) {
          fxEl('afx-orb', { x: mon.x - 60 * flip, y: mon.y - 90 }, target); await wait(200);
          pop(target); return done();
        }
        if (kind === 'strike' && !st.combo) return strikeLook(look(st, 'strike'), st, me, target, b, fxEl, pop, flip, done);
        if (kind === 'blast' && !st.combo) return blastLook(look(st, 'blast'), st, me, target, b, fxEl, pop, flip, done);
        if (kind === 'strike' || kind === 'counter' || kind === 'triple') {
          if (kind === 'counter') { fxEl('afx-shield', me, null, { c: 'var(--accent)' }, 700); await wait(160); }
          moveSprite('#p-sprite', b.crit ? 'lunge-r-big' : 'lunge-r'); await wait(b.crit ? 190 : 150);
          const cuts = kind === 'triple' ? [[-35, 0], [30, 70], [-10, 140]] : [[-35, 0], [35, 40]];
          if (b.crit) cuts.push([90, 90]); // a crit adds one more cut straight down the middle
          cuts.forEach(([deg, t]) => setTimeout(() => fxEl('afx-slash', target, null, { r: deg * flip + 'deg', c: kind === 'counter' || b.twin ? 'var(--gold-fill)' : 'var(--accent)' }, 600), t));
          await wait(kind === 'triple' ? 160 : 60);
          return done();
        }
        if (kind === 'blast' || kind === 'overload' || kind === 'ricochet' || kind === 'thunder') {
          moveSprite('#p-sprite', 'recoil');
          fxEl('afx-orb' + (kind === 'overload' ? ' big' : ''), b.twin ? { x: me.x, y: me.y - 26 } : me, target, {}, 700);
          await wait(240);
          if (kind === 'thunder') { fxEl('afx-bolt', target, null, {}, 700); await wait(90); }
          pop(target, kind === 'overload' ? 'var(--gold-fill)' : 'var(--accent)', kind === 'overload' ? 1.8 : 1);
          return done();
        }
        pop(target); return done(); // the Finisher outside a cut-scene (reduced motion is handled before)
      }
    }
    // The three basic moves each have a few looks (Engine.LOOKS); one is drawn per move, never the same twice in a row.
    // A double-damage hit plays its drawn look twice (st.look is kept on the step), a crit powers that look up.
    const lastLook = {};
    function look(st, move) {
      if (!st.look) { st.look = Engine.pickLook(move, lastLook[move]); lastLook[move] = st.look; }
      return st.look;
    }
    const jitter = n => (Math.random() * 2 - 1) * n;
    async function strikeLook(lk, st, me, target, b, fxEl, pop, flip, done) {
      const c = b.twin ? 'var(--gold-fill)' : 'var(--accent)';
      if (lk === 'crescent') { // one wide rising arc, a crit sends a second one back down
        moveSprite('#p-sprite', b.crit ? 'lunge-r-big' : 'lunge-r'); await wait(b.crit ? 170 : 130);
        fxEl('afx-crescent', target, null, { c, f: flip }, 600);
        if (b.crit) setTimeout(() => fxEl('afx-crescent down', target, null, { c, f: -flip }, 600), 110);
        await wait(90); return done();
      }
      if (lk === 'flurry') { // a burst of quick jabs all over the target
        moveSprite('#p-sprite', 'jab3'); await wait(90);
        const n = b.crit ? 9 : 6;
        for (let i = 0; i < n; i++) setTimeout(() => {
          const at = { x: target.x + jitter(24), y: target.y + jitter(22) };
          fxEl('afx-slash', at, null, { r: Math.round(jitter(75)) * flip + 'deg', c: i % 3 === 2 ? '#fff' : c, w: '88px' }, 450);
          pop(at, c, 0.5);
          if (i === n - 1) flash('.arena', 'jolt');
        }, i * 55);
        await wait(110); return done();
      }
      if (lk === 'dash') { // a blur straight through, then a flat cut and a late second one
        moveSprite('#p-sprite', 'dash-r'); fxEl('afx-streak', { x: me.x + 20, y: me.y + (b.twin ? -18 : 6) }, target, { c }, 500);
        await wait(170);
        fxEl('afx-slash', target, null, { r: -4 * flip + 'deg', c, w: '170px' }, 600);
        setTimeout(() => fxEl('afx-slash', { x: target.x, y: target.y + 10 }, null, { r: 10 * flip + 'deg', c: '#fff', w: '120px' }, 500), 110);
        if (b.crit) setTimeout(() => fxEl('afx-slash', { x: target.x, y: target.y - 12 }, null, { r: -18 * flip + 'deg', c, w: '150px' }, 500), 200);
        return done();
      }
      // cross: the classic X (a crit adds a cut straight down the middle)
      moveSprite('#p-sprite', b.crit ? 'lunge-r-big' : 'lunge-r'); await wait(b.crit ? 190 : 150);
      const cuts = [[-35, 0], [35, 40]];
      if (b.crit) cuts.push([90, 90]);
      cuts.forEach(([deg, t]) => setTimeout(() => fxEl('afx-slash', target, null, { r: deg * flip + 'deg', c }, 600), t));
      await wait(60); return done();
    }
    async function blastLook(lk, st, me, target, b, fxEl, pop, flip, done) {
      const c = b.twin ? 'var(--gold-fill)' : 'var(--accent)', from = b.twin ? { x: me.x, y: me.y - 26 } : me;
      if (lk === 'spread') { // three shots that curve in from above, straight and below
        moveSprite('#p-sprite', 'recoil');
        const arcs = b.crit ? [-70, -35, 0, 35, 70] : [-55, 0, 55];
        arcs.forEach((a, i) => setTimeout(() => fxEl('afx-orb curve', from, target, { arc: a * flip + 'px' }, 600), i * 60));
        await wait(300);
        arcs.forEach((a, i) => setTimeout(() => pop({ x: target.x + jitter(8), y: target.y + jitter(8) }, c, 0.7), i * 60));
        return done();
      }
      if (lk === 'beam') { // charge up, then a straight beam
        moveSprite('#p-sprite', 'recoil');
        fxEl('afx-charge', from, null, { c }, 360); await wait(230);
        fxEl('afx-beam' + (b.crit ? '' : ' mid'), { x: from.x + 16, y: from.y }, target, { c }, 600);
        await wait(110); pop(target, c, b.crit ? 1.6 : 1.1); return done();
      }
      if (lk === 'mortar') { // lobbed high, lands with a shockwave
        moveSprite('#p-sprite', 'recoil');
        fxEl('afx-orb lob', from, target, { arc: (b.twin ? -70 : -100) + 'px' }, 700); await wait(460);
        fxEl('afx-ring', { x: target.x, y: target.y + 18 }, null, { c }, 700);
        pop(target, c, 1.4); flash('.arena', 'jolt'); return done();
      }
      if (lk === 'rain') { // a shower of small shots from above
        moveSprite('#p-sprite', 'recoil');
        fxEl('afx-charge up', { x: me.x, y: me.y - 40 }, null, { c }, 400); await wait(140);
        const n = b.crit ? 10 : 7;
        for (let i = 0; i < n; i++) setTimeout(() => {
          const dx = jitter(50), land = { x: target.x + dx * 0.5, y: target.y + jitter(14) };
          fxEl('afx-drop-shot', { x: target.x + dx + 30 * flip, y: target.y - 170 }, land, { c }, 500);
          setTimeout(() => pop(land, c, 0.6), 230);
        }, i * 50);
        await wait(240); return done();
      }
      // orb: the classic single shot
      moveSprite('#p-sprite', 'recoil');
      fxEl('afx-orb', from, target, {}, 700);
      await wait(240); pop(target); return done();
    }
    function guardLook(lk, me) {
      const c = 'var(--accent)';
      if (lk === 'hex') {
        fxEl('afx-hex big', me, null, {}, 800);
        for (let i = 0; i < 6; i++) fxEl('afx-spark', me, null, { r: i * 60 + 30 + 'deg', t: 120 + i * 20 + 'ms', c }, 700);
      } else if (lk === 'plates') {
        [0, 120, 240].forEach(a => fxEl('afx-plate', me, null, { a: a + 'deg', c }, 1000));
      } else if (lk === 'wall') {
        fxEl('afx-wall', { x: me.x + 52, y: me.y }, null, { c }, 900);
        [-30, 0, 30].forEach((dy, i) => fxEl('afx-spark', { x: me.x + 52, y: me.y + dy }, null, { r: (i - 1) * 30 + 'deg', t: 200 + i * 40 + 'ms', c }, 700));
      } else fxEl('afx-shield', me, null, { c }, 800);
    }
    async function otherFX(st, me, mon, t0, done, pop) {
      if (st.fx === 'guard') { guardLook(look(st, 'guard'), me); return 0; }
      if (st.fx === 'heal' && st.combo) { [-24, 0, 24, -12, 12].forEach((dx, i) => fxEl('afx-plus', { x: me.x + dx, y: me.y + 10 }, null, { t: i * 70 + 'ms', c: 'var(--ok)' }, 1100)); return 0; }
      if (st.fx === 'hurt' && !st.self) { fxEl('afx-flame', { x: me.x, y: me.y + 20 }, { x: me.x, y: me.y - 40 }, { w: '60px' }, 700); await wait(120); return done(); }
      if (st.fx === 'hurt' && st.self) { pop(me, 'var(--bad)', 0.8); return 0; }
      if (st.fx === 'thorns') { // spikes fly off the crab's shell back at you
        [-18, -6, 6, 18].forEach((dy, i) => fxEl('afx-thorn', { x: mon.x - 20, y: mon.y + dy }, { x: me.x + 10, y: me.y + dy * 0.6 }, { c: '#2dd4bf', t: i * 40 + 'ms' }, 600));
        await wait(330); pop(me, 'var(--bad)', 1); return done();
      }
      if (st.fx === 'poison') { for (let i = 0; i < 5; i++) fxEl('afx-bubble', { x: me.x + (Math.random() * 2 - 1) * 22, y: me.y + 12 }, null, { t: i * 80 + 'ms', dx: (Math.random() * 2 - 1) * 10 + 'px' }, 1200); return 0; }
      if (st.fx === 'rewind') { // a clock face spins backwards over the owl
        fxEl('afx-clockface', mon, null, {}, 1200); fxEl('afx-clock', mon, null, {}, 1200); fxEl('afx-clockhands', mon, null, {}, 1200);
        const ms = $('#m-sprite'); if (ms) { ms.classList.add('rewinding'); setTimeout(() => ms.classList.remove('rewinding'), 1100); }
        if (st.n) [-24, 0, 24].forEach((dx, i) => fxEl('afx-plus', { x: mon.x + dx, y: mon.y + 12 }, null, { t: 300 + i * 90 + 'ms', c: '#fcd34d' }, 1300));
        return 0;
      }
      if (st.fx === 'tide') { fxEl('afx-tide', { x: 0, y: 0 }, null, {}, 1300); [0, 160].forEach(t => setTimeout(() => fxEl('afx-wave', mon, null, { c: '#38bdf8' }, 900), t)); return 0; }
      // The monster's turn.
      if (st.fx === 'attack') {
        if (!st.monBoost) return monsterAttack(st, me, mon, done, pop);
        // Its Lucky / Double damage: the aura goes as it starts. Lucky locks a red sight on you, then the hit lands
        // with a burst; Double damage plays its attack twice, the second time with a red echo.
        const ms = $('#m-sprite'); if (ms) ms.classList.remove('buff-' + st.monBoost);
        if (st.monBoost === 'lucky') {
          fxEl('afx-lock foe', me, null, {}, 900);
          [0, 90, 180, 270].forEach(r => fxEl('afx-tick foe', me, null, { r: r + 'deg' }, 900));
          await wait(420);
          await monsterAttack(st, me, mon, () => 0, pop);
          if (!st.dodged) {
            fxEl('afx-rays', me, null, { c: 'var(--bad)' }, 900);
            for (let i = 0; i < 8; i++) fxEl('afx-spark', me, null, { r: i * 45 + 22 + 'deg', c: 'var(--bad)' }, 600);
            fxEl('afx-veil', { x: 0, y: 0 }, null, { c: 'var(--bad)' }, 400);
            flash('.arena', 'jolt-big');
          }
          return done();
        }
        await monsterAttack(st, me, mon, () => 0, pop);
        flash('#p-sprite', 'hit'); await wait(200);
        await monsterAttack(st, me, mon, () => 0, pop);
        if (!st.dodged) {
          const x = fxEl('afx-x2 foe', { x: me.x, y: me.y - 40 }, null, {}, 1000); if (x) x.textContent = '×2';
          fxEl('afx-echo foe', me, null, {}, 700);
        }
        return done();
      }
      if (st.fx === 'ultCharge') { fxEl('afx-gather', mon, null, { c: 'var(--bad)' }, 900); setTimeout(() => fxEl('afx-gather', mon, null, { c: 'var(--gold-fill)' }, 900), 250); flash('.arena', 'jolt'); return 0; }
      if (st.fx === 'ultBreak') { [0, 1, 2].forEach(i => fxEl('afx-dizzy', { x: mon.x, y: mon.y - 52 }, null, { t: -i * 233 + 'ms' }, 1000)); for (let i = 0; i < 8; i++) fxEl('afx-shard', mon, null, { r: i * 45 + 'deg' }, 800); return 0; }
      return otherFX2(st, me, mon);
    }
    // Little helpers for the newer species' effects.
    function puffs(at, n, c, k = 1) {
      for (let i = 0; i < n; i++) {
        const a = Math.PI * 2 * i / n + Math.random() * 0.6, d = 26 + Math.random() * 18;
        fxEl('afx-puff', at, null, { c, s: Math.round((18 + Math.random() * 14) * k) + 'px', dx: Math.cos(a) * d + 'px', dy: Math.sin(a) * d - 10 + 'px', t: i * 30 + 'ms' }, 900);
      }
    }
    function rocks(at, n) {
      for (let i = 0; i < n; i++) fxEl('afx-rock', at, null, { s: 7 + Math.round(Math.random() * 8) + 'px', dx: (Math.random() * 2 - 1) * 60 + 'px', up: -20 - Math.random() * 40 + 'px', t: i * 15 + 'ms' }, 800);
    }
    // Moves only the newer species make. Returns true if it drew the attack.
    async function newSpeciesIntent(st, it, k, me, mon, landed, pop) {
      if (it === 'spores') { // a cloud of glowing spores drifts over and settles on you
        moveSprite('#m-sprite', 'atk-puff'); await wait(220);
        const o = { x: mon.x - 14, y: mon.y - 22 }, dx = me.x - o.x, dy = me.y - o.y;
        for (let i = 0; i < 16; i++) fxEl('afx-puff', o, null, { c: i % 3 ? '#f9a8d4' : '#bef264', s: 22 + Math.round(Math.random() * 20) + 'px', dx: dx + (Math.random() * 2 - 1) * 30 + 'px', dy: dy + (Math.random() * 2 - 1) * 30 + 'px', dur: '.8s', t: i * 28 + 'ms' }, 1300);
        await wait(560);
        puffs(me, 8, '#bef264', 1.3); pop(me, '#bef264', 1.2); landed();
        if (!st.guarded && !st.dodged) for (let i = 0; i < 8; i++) fxEl('afx-bubble', { x: me.x + (Math.random() * 2 - 1) * 26, y: me.y + 10 }, null, { t: i * 90 + 'ms', dx: (Math.random() * 2 - 1) * 10 + 'px' }, 1300);
        return true;
      }
      if (it === 'shell') { // tucks into its shell and gives you a quick nip from inside
        moveSprite('#m-sprite', 'atk-tuck'); await wait(260);
        fxEl('afx-pinch', me, null, { c: '#2dd4bf', r: '10deg' }, 500); await wait(170);
        pop(me, 'var(--bad)', 0.9); landed();
        return true;
      }
      if (it === 'quake') { // rears up and stomps: the ground cracks open towards you and rocks fly up under your feet
        moveSprite('#m-sprite', 'atk-stomp'); await wait(390);
        const foot = { x: mon.x, y: mon.y + 40 }, you = { x: me.x, y: me.y + 40 };
        flash('.arena', 'jolt-big');
        [0, 120, 240].forEach(t => fxEl('afx-quake', foot, null, { t: t + 'ms' }, 900));
        fxEl('afx-crack', foot, you, {}, 800);
        await wait(220);
        rocks({ x: me.x, y: me.y + 30 }, 9); pop(me, '#a8a29e', st.guarded ? 1 : 1.5); landed();
        return true;
      }
      if (it === 'ink') { // a blob of ink arcs over and splats right in your face
        moveSprite('#m-sprite', 'atk-squirt'); await wait(160);
        fxEl('afx-inkball', { x: mon.x - 20, y: mon.y }, me, {}, 450); await wait(380);
        fxEl('afx-splat', me, null, {}, 1200); landed(); flash('.arena', 'jolt');
        return true;
      }
      return false;
    }
    // Each monster attacks in its own way (set --tx/--ty so the sprite knows how far away you are).
    // Guarded hits clang off a shield, and a Counter makes you sidestep. Resolves at impact.
    async function monsterAttack(st, me, mon, done, pop) {
      const it = st.intent, sp = $('#m-sprite'), k = st.mi || 0; // k = species
      const landed = () => {
        if (st.dodged) { flash('#p-sprite', 'dodge'); fxEl('afx-whiff', { x: me.x + 10, y: me.y }, null, {}, 600); return; }
        if (st.guarded) {
          fxEl('afx-shield', me, null, { c: 'var(--accent)' }, 700);
          [300, 330, 30, 60, 0].forEach((deg, i) => fxEl('afx-spark', { x: me.x + 30, y: me.y }, null, { r: deg + 'deg', t: i * 20 + 'ms', c: 'var(--accent)' }, 600));
        }
      };
      if (sp) { sp.style.setProperty('--tx', (me.x - mon.x + 70) + 'px'); sp.style.setProperty('--ty', (me.y - mon.y) + 'px'); }
      if (it === 'ultimate') { moveSprite('#m-sprite', 'lunge-l'); await wait(150); landed(); return done(); } // dodged: no cut-scene
      {
        if (it === 'mega' && k === 7) { // golem: tears up a boulder and lobs it
          moveSprite('#m-sprite', 'atk-stomp'); await wait(300);
          fxEl('afx-boulder', { x: mon.x - 10, y: mon.y - 20 }, me, {}, 600); await wait(480);
          pop(me, '#a8a29e', st.guarded ? 1.2 : 2); rocks(me, 8); landed(); flash('.arena', 'jolt-big'); return done();
        }
        if (it === 'mega') {
          const eye = k === 2 ? { x: mon.x, y: mon.y - 4 } : mon;
          moveSprite('#m-sprite', 'recoil-l'); fxEl('afx-beam', eye, me, { c: k === 4 ? '#ff8a3d' : 'var(--bad)' }, 800); await wait(260); pop(me, 'var(--bad)', st.guarded ? 1.1 : 1.8); landed(); flash('.arena', 'jolt'); return done();
        }
        if (it === 'fire') { moveSprite('#m-sprite', 'atk-rear'); await wait(160); fxEl('afx-flame', { x: mon.x - 20, y: mon.y + 8 }, me, { w: '84px' }, 800); await wait(300); landed(); return done(); }
        if (it === 'drain') {
          moveSprite('#m-sprite', 'atk-phase'); await wait(340); pop(me, 'var(--bad)'); landed();
          [0, 90, 180, 270].forEach(t => setTimeout(() => fxEl('afx-orb drain', me, mon, {}, 700), t));
          return done();
        }
        const special = await newSpeciesIntent(st, it, k, me, mon, landed, pop);
        if (special) return done();
        const times = it === 'double' ? 2 : 1;
        for (let i = 0; i < times; i++) {
          const at = i ? { x: me.x + 10, y: me.y - 12 } : me, big = st.guarded ? 1 : i ? 1.4 : 1.6;
          if (k === 0) { // slime: hops over and belly-flops on you
            moveSprite('#m-sprite', 'atk-hop'); await wait(380);
            pop(at, 'var(--bad)', big); [200, 250, 290, 340, 20].forEach(deg => fxEl('afx-drop', at, null, { r: deg + 'deg', c: '#7ee787' }, 700));
          } else if (k === 1) { // bat: dives in and bites
            moveSprite('#m-sprite', 'atk-swoop'); await wait(i ? 230 : 270);
            fxEl('afx-fang', at, null, {}, 500); pop(at, 'var(--bad)', big * 0.8);
          } else if (k === 2) { // cyclops: a quick laser from its eye
            moveSprite('#m-sprite', 'atk-glare'); await wait(220);
            fxEl('afx-beam thin', { x: mon.x, y: mon.y - 4 }, at, { c: '#fb923c' }, 600); await wait(120); pop(at, '#fb923c', big);
          } else if (k === 3) { // ghost: vanishes, comes out of nowhere beside you and claws
            moveSprite('#m-sprite', 'atk-phase'); await wait(340);
            [-14, 0, 14].forEach((dy, j) => setTimeout(() => fxEl('afx-slash', { x: at.x, y: at.y + dy }, null, { r: '-60deg', c: '#93c5fd' }, 500), j * 40));
            pop(at, '#93c5fd', big * 0.8);
          } else if (k === 4) { // dragon: a heavy claw swipe
            moveSprite('#m-sprite', 'atk-claw'); await wait(280);
            [-16, 0, 16].forEach(dx => fxEl('afx-slash', { x: at.x + dx, y: at.y }, null, { r: '70deg', c: 'var(--bad)', w: '90px' }, 600));
            pop(at, 'var(--bad)', big); flash('.arena', 'jolt');
          } else if (k === 5) { // puffcap: hops over and bonks you with its cap, shaking loose a puff of spores
            moveSprite('#m-sprite', 'atk-bonk'); await wait(330);
            pop(at, '#f472b6', big); puffs(at, 5, '#f9a8d4', 0.8);
          } else if (k === 6) { // crab: scuttles in sideways and snaps a claw shut on you
            moveSprite('#m-sprite', 'atk-scuttle'); await wait(i ? 230 : 280);
            fxEl('afx-pinch', at, null, { c: '#2dd4bf', r: i ? '20deg' : '-15deg' }, 500); await wait(170);
            pop(at, 'var(--bad)', big * 0.8);
          } else if (k === 7) { // golem: a slow, heavy punch that sends chips of stone flying
            moveSprite('#m-sprite', 'atk-punch'); await wait(390);
            pop(at, '#a8a29e', big * 1.1); rocks(at, 6); flash('.arena', 'jolt');
          } else if (k === 8) { // clockwork owl: a clock hand sweeps round and cuts you like a blade
            moveSprite('#m-sprite', 'atk-flap'); await wait(160);
            fxEl('afx-hand', at, null, { r: i ? '-30deg' : '210deg' }, 500); await wait(330);
            pop(at, '#fcd34d', big * 0.9);
          } else { // kraken: a tentacle comes down on you like a whip
            moveSprite('#m-sprite', 'atk-lash'); await wait(140);
            const from = { x: mon.x - 30, y: mon.y - (i ? -30 : 60) };
            fxEl('afx-tentacle', from, at, { sw: i ? '70deg' : '-70deg' }, 600); await wait(300);
            pop(at, '#e879f9', big); flash('.arena', 'jolt');
          }
          if (i === 0) landed();
          if (i + 1 < times) await wait(k === 1 ? 160 : 260);
        }
        return done();
      }
    }
    function otherFX2(st, me, mon) {
      if (st.fx === 'screech' || st.fx === 'roar') { [0, 140, 280].forEach(t => setTimeout(() => fxEl('afx-wave', mon, null, { c: st.fx === 'roar' ? 'var(--bad)' : 'var(--gold)' }, 900), t)); if (st.fx === 'roar') flash('.arena', 'jolt'); return 0; }
      if (st.fx === 'shieldUp') { fxEl('afx-shield', mon, null, { c: 'var(--accent)' }, 900); return 0; }
      if (st.fx === 'monHeal') { [-24, 0, 24, -12, 12].forEach((dx, i) => fxEl('afx-plus', { x: mon.x + dx, y: mon.y + 10 }, null, { t: i * 70 + 'ms', c: 'var(--ok)' }, 1100)); return 0; }
      if (st.fx === 'charge') { fxEl('afx-gather', mon, null, { c: 'var(--bad)' }, 900); return 0; }
      if (st.fx === 'vanish') { moveSprite('#m-sprite', 'vanish-fx'); return 0; }
      if (st.fx === 'stunned') { [0, 1, 2].forEach(i => fxEl('afx-dizzy', { x: mon.x, y: mon.y - 52 }, null, { t: -i * 233 + 'ms' }, 1000)); return 0; }
      return 0;
    }

    // ---- dodging special moves ----
    // A quick-time event when a monster's mega attack or ultimate fires (rules and timings in Engine.DODGE).
    // Keyboards get arrow keys (or WASD) and, for ultimates, Space, one at a time; touch screens get targets
    // that pop up around the screen to tap. A wrong key, a tap well away from the target or a window running out
    // ends it. Presses before the first prompt are ignored (it shows after a random beat, so they can't help).
    // Resolves true if every prompt was hit in time.
    const QKEYS = {
      up: { glyph: '↑', alt: 'W', label: 'Up' }, down: { glyph: '↓', alt: 'S', label: 'Down' },
      left: { glyph: '←', alt: 'A', label: 'Left' }, right: { glyph: '→', alt: 'D', label: 'Right' },
      space: { glyph: 'Space', alt: '', label: 'Space' },
    };
    const KEYMAP = { ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ' ': 'space', Spacebar: 'space' };
    // Phones and tablets start with tap targets. The dodge also follows whatever you actually use: touching the
    // screen during a key dodge turns the current prompt into a target right away (with a fresh window), and pressing
    // an arrow key during a tap dodge does the reverse. The choice sticks for the rest of the battle.
    const mq = q => !!(window.matchMedia && matchMedia(q).matches);
    let tapDodge = mq('(pointer: coarse)') || mq('(hover: none)') || (navigator.maxTouchPoints > 0 && !mq('(pointer: fine)'));
    const ringSVG = '<svg class="qte-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/></svg>';
    function dodge(st) {
      const kind = st.qte === 'ultimate' ? 'ultimate' : 'mega', D = Engine.DODGE[kind];
      let tap = tapDodge;
      const name = kind === 'ultimate' ? Engine.ULTS[(st.mi || 0) % Engine.ULTS.length] : 'Mega attack';
      const box = document.createElement('div');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Dodge!');
      box.innerHTML = `<div class="qte-head"><b>Dodge!</b><span>${esc(name)}</span></div>
        <div class="qte-pips" aria-hidden="true">${Array.from({ length: D.prompts }, () => '<i></i>').join('')}</div>
        <div class="qte-stage" aria-live="assertive"><p class="qte-ready">Get ready…</p></div>
        <p class="qte-how"></p>`;
      const how = box.querySelector('.qte-how');
      const setMode = () => {
        box.className = `qte ${kind === 'ultimate' ? 'ult' : ''} ${tap ? 'tap' : 'keys'}`;
        how.textContent = tap ? 'Tap each target as it appears' : 'Press each key as it appears';
      };
      setMode();
      root.appendChild(box);
      const stage = box.querySelector('.qte-stage'), pips = [...box.querySelectorAll('.qte-pips i')];
      return new Promise(resolve => {
        let i = -1, cur = null, last = null, timer = 0, over = false, lastPos = null;
        const finish = (ok, msg) => {
          if (over) return; over = true;
          clearTimeout(timer);
          window.removeEventListener('keydown', onKey, true);
          box.classList.add(ok ? 'won' : 'lost');
          stage.innerHTML = `<p class="qte-result">${ok ? 'Dodged!' : msg}</p>`;
          if (!ok && i >= 0 && pips[i]) pips[i].className = 'miss';
          setTimeout(() => { box.remove(); resolve(ok); }, ok ? 650 : 800);
        };
        const windowMs = n => { const [a, b] = tap ? D.tapMs : D.keyMs, f = D.prompts > 1 ? n / (D.prompts - 1) : 1; return Math.round(a + (b - a) * f); };
        // Show prompt i (as a key or a target, whichever mode we're in) and start its window.
        const show = () => {
          const ms = windowMs(i);
          if (tap) {
            // Somewhere new each time, well away from the last one.
            let x, y, tries = 0;
            do { x = 14 + Math.random() * 72; y = 14 + Math.random() * 72; tries++; } while (lastPos && Math.hypot(x - lastPos[0], y - lastPos[1]) < 30 && tries < 20);
            lastPos = [x, y];
            stage.innerHTML = `<button type="button" class="qte-target" aria-label="Tap" style="left:${x}%;top:${y}%;--px:${D.tapPx}px;--t:${ms}ms">${ringSVG}<i></i></button>`;
            cur = 'tap';
          } else {
            const pool = D.keys.filter(k => k !== last);
            cur = pool[Math.floor(Math.random() * pool.length)]; last = cur;
            const k = QKEYS[cur];
            stage.innerHTML = `<div class="qte-key ${cur}" style="--t:${ms}ms" aria-label="${k.label}">${ringSVG}<span class="qk-glyph">${k.glyph}</span>${k.alt ? `<small>${k.alt}</small>` : ''}</div>`;
          }
          clearTimeout(timer);
          timer = setTimeout(() => finish(false, 'Too slow!'), ms);
        };
        const next = () => {
          if (over) return;
          if (!alive) return finish(false, '');
          if (i >= 0 && pips[i]) pips[i].className = 'on';
          i++;
          if (i >= D.prompts) return finish(true);
          if (pips[i]) pips[i].className = 'now';
          show();
        };
        // Switch between keys and taps mid-dodge; the prompt on screen is redrawn in the new mode.
        const switchTo = toTap => {
          tap = tapDodge = toTap; setMode();
          if (i >= 0) show();
        };
        function onKey(e) {
          if (over || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
          const k = KEYMAP[e.key] || KEYMAP[e.key.toLowerCase()];
          if (!k) return; // other keys (Shift, Tab, Esc…) don't count either way
          e.preventDefault(); e.stopPropagation();
          if (tap) { switchTo(false); return; }
          if (i < 0) return; // too early: ignored, the first prompt is still on its way
          if (k !== cur) return finish(false, 'Wrong key!');
          next();
        }
        window.addEventListener('keydown', onKey, true);
        box.addEventListener('pointerdown', e => {
          if (over) return;
          e.preventDefault();
          if (!tap) {
            if (e.pointerType === 'mouse') return; // a stray click doesn't count during a key dodge
            switchTo(true); return;
          }
          if (i < 0) return; // too early: ignored
          // Hit test by distance from the target's centre, so a thumb that lands a little off still counts.
          const t = stage.querySelector('.qte-target');
          if (!t) return;
          const r = t.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          if (Math.hypot(e.clientX - cx, e.clientY - cy) <= (r.width / 2) * D.tapSlop) next(); else finish(false, 'Missed!');
        });
        // A short warning, then the first prompt after a random beat, so it can't be timed in advance.
        timer = setTimeout(next, 1100 + Math.random() * 700);
      });
    }

    // Step 3: show what happened, one step at a time.
    async function play(steps) {
      // Your own cut-scene fades the question out itself; otherwise clear it now (a monster's ultimate comes later).
      if (!steps.some(st => sceneOf(st) && sceneOf(st) !== 'ult')) { const p = $('#panel'); if (p) p.innerHTML = ''; }
      steps.forEach(st => { const sc = sceneOf(st); if (sc && COMBO_SCENES.includes(sc)) st.extra = sceneExtras(steps, st); });
      for (const st of steps) {
        if (!alive) return;
        if (st.end === 'won') return win();
        if (st.end === 'lost') { await wait(500); return lose(); }
        if (st.newMonster) { frame(); refresh(); }
        if (st.intent || ['stunned', 'caught', 'ultBreak'].includes(st.fx)) $('#m-sprite')?.classList.remove('spiky');
        if (st.combo && !sceneOf(st)) {
          const p = $('#combo-pop');
          p.className = 'combo-pop';
          p.innerHTML = `<span>Combo!</span> <b>${st.combo.name}</b>`;
          p.classList.remove('show'); void p.offsetWidth; p.classList.add('show');
        }
        if (st.fx === 'ultCharge') {
          const p = $('#combo-pop');
          p.className = 'combo-pop ult';
          p.innerHTML = `<span>Ultimate</span> <b>${Engine.ULTS[(st.mi || 0) % Engine.ULTS.length]}</b>`;
          void p.offsetWidth; p.classList.add('show');
        }
        if (st.fx === 'qte') {
          // The special is about to land: dodge it, then play out the rest of the turn.
          flash('#m-sprite', 'pulse');
          say(st.log, { name: st.snap.name });
          refresh(st.snap);
          await wait(250);
          if (!alive) return;
          const ok = await dodge(st);
          if (!alive) return;
          return play(Engine.resolveDodge(S, ok));
        }
        if (st.fx === 'ultra') {
          await cinema(sceneOf(st), st);
          if (!alive) return;
          flash('#m-sprite', 'ultra-hit');
          floatNum('mon', '-' + st.dmg, 'big ultra');
        }
        const lead = await attackFX(st);
        if (!alive) return;
        let found = false;
        if (st.combo && st.combo.secret && st.fx === 'hit' && discover(st.combo.id)) {
          found = true;
          const p = $('#combo-pop');
          p.innerHTML = `<span>Secret combo found!</span> <b>${st.combo.name}</b>`;
          p.classList.add('secret'); p.classList.remove('show'); void p.offsetWidth; p.classList.add('show');
          p.addEventListener('animationend', () => p.classList.remove('secret'), { once: true });
        }
        if (st.fx === 'overcharge') flash('#p-sprite', 'pulse');
        if (st.fx === 'fizzle') flash('#p-sprite', 'hit');
        if (st.fx === 'hit') { flash('#m-sprite', st.crit ? 'crit-hit' : 'hit'); floatNum('mon', (st.crit ? '★ ' : '') + '-' + st.dmg + (st.doubled ? ' ×2' : ''), (st.crit || st.combo || st.doubled ? 'big' : '') + (st.sure ? ' sure' : st.crit ? ' crit' : '')); }
        if (st.dmgYou) { flash('#p-sprite', 'hit'); floatNum('me', (st.monBoost === 'lucky' ? '★ ' : '') + '-' + st.dmgYou + (st.monBoost === 'double' ? ' ×2' : ''), st.monBoost ? 'big foe' : ''); }
        if (st.dmgYou === 0 && st.fx === 'attack') floatNum('me', st.qteDodged ? 'Dodged!' : '0', 'ok');
        if (st.heal && st.fx !== 'caught') floatNum('me', '+' + st.heal, 'ok');
        if (st.fx === 'dodge') { flash('#m-sprite', 'dodge'); floatNum('mon', 'Miss', ''); }
        if (st.fx === 'miss') flash('#p-sprite', 'hit');
        if (st.fx === 'caught') flash('#m-sprite', 'caught');
        if (st.fx === 'roar' || st.fx === 'charge' || st.fx === 'ultCharge') flash('#m-sprite', 'pulse');
        if (st.fx === 'ultBreak') { flash('#m-sprite', 'hit'); floatNum('mon', 'Broken!', 'ok'); }
        if (st.fx === 'monHeal' || (st.fx === 'rewind' && st.n)) floatNum('mon', '+' + st.n, 'ok');
        if (st.fx === 'tide') flash('#m-sprite', 'pulse');
        if (st.broke) setTimeout(() => alive && floatNum('me', 'Chain broken!', ''), 700);
        say(st.log, { n: st.n, b: st.b, name: st.snap.name });
        refresh(st.snap);
        // The wind-up already took `lead` ms, so the turn isn't any longer than before.
        await wait(found ? 1800 : st.covered ? 450 : Math.max(450, (st.fx === 'ultra' ? 1500 : st.fx === 'caught' ? 1300 : st.combo || st.fx === 'overcharge' || st.fx === 'ultCharge' || st.crit ? 1200 : 950) - lead));
      }
      if (!alive) return;
      const ev = rollEvent(S);
      if (ev) { say(ev.text); flash('#log', 'event'); const t = await eventFX(ev); refresh(); await wait(Math.max(500, 1400 - t)); }
      chooseMove(ev ? ev.text : undefined);
    }

    const caughtHTML = () => `<div class="caught">${S.caught.map(m => `<span title="${esc(m.name)}">${Icons.monster(m.index)}</span>`).join('')}</div>`;
    const result = won => ({ type: 'notemon', caught: S.caught.length, species: S.caught.map(m => m.index), won, accuracy: pct(S.correct, S.answered), combos: S.combos, bestHit: S.bestHit });
    function win() {
      ctx.done(result(true));
      endScreen(root, {
        title: 'You caught them all!', icon: 'trophy',
        stats: [['caught', S.caught.length], ['accuracy', pct(S.correct, S.answered) + '%'], ['HP left', S.you.hp], ['combos', S.combos], ['best hit', S.bestHit]],
        again: ctx.restart, extra: caughtHTML(),
      });
    }
    function lose() {
      ctx.done(result(false));
      endScreen(root, {
        title: 'You fainted', icon: 'dizzy',
        stats: [['caught', S.caught.length], ['accuracy', pct(S.correct, S.answered) + '%'], ['combos', S.combos], ['best hit', S.bestHit]],
        again: ctx.restart, extra: S.caught.length ? caughtHTML() : '',
      });
    }

    frame();
    chooseMove(fillName('A wild {name} appears! Pick a move.', { name: monName() }));
    return () => { alive = false; if (scene) scene.stop(); };
  }

  Games.notemon = notemon;
})();
