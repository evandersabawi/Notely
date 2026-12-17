// Marking typed quiz answers (js/marking.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Marking = require('../js/marking.js');
const { markWritten, forms } = Marking;

const ok = (typed, answer, extra = {}) => assert.ok(markWritten(typed, { answer, ...extra }), `"${typed}" should count for "${answer}"`);
const no = (typed, answer, extra = {}) => assert.ok(!markWritten(typed, { answer, ...extra }), `"${typed}" should not count for "${answer}"`);

test('the MLA ellipsis question', () => {
  for (const t of ['Ellipsis', 'ellipses', 'elipsies', 'elipsis', 'ellipsis.', 'an ellipsis', 'elipses', 'ellipsus']) ok(t, 'Ellipsis');
  no('comma', 'Ellipsis');
  no('dash', 'Ellipsis');
});

test('singular and plural', () => {
  ok('hypotheses', 'Hypothesis');
  ok('hypothesis', 'Hypotheses');
  ok('bacteria', 'Bacterium');
  ok('nuclei', 'Nucleus');
  ok('theories', 'Theory');
  ok('phenomena', 'Phenomenon');
  ok('larvae', 'Larva');
  ok('leaves', 'Leaf');
  ok('cells', 'Cell');
  ok('processes', 'Process');
  ok('stomata', 'Stomata');
  ok('red blood cell', 'Red blood cells');
  ok('mitochondrion', 'Mitochondria');
  assert.deepStrictEqual(forms('ab'), ['ab']);
});

test('spelling slips, more for longer words', () => {
  ok('photosynthsis', 'Photosynthesis');
  ok('recieve', 'Receive');
  ok('mitocondria', 'Mitochondria');
  ok('chloroplats', 'Chloroplast');
  ok('Versailes', 'Versailles');
  ok('treaty of versailes', 'Treaty of Versailles');
  ok('photo synthesis', 'Photosynthesis');
  ok('sychology', 'Psychology');
  ok('deoxyribonucleic acid', 'Deoxyribonucleic acid');
  ok('deoxyribonucliec acid', 'Deoxyribonucleic acid');
});

test('short answers and numbers must be exact', () => {
  no('cel', 'Cell');
  no('call', 'Cell');
  no('ATP', 'ADP');
  no('Louis XVI', 'Louis XIV');
  no('1945', '1944');
  no('46 chromosomes', '23 chromosomes');
  ok('46', '46 chromosomes', { accepted: ['46'] });
});

test('a slip may not turn the answer into a different term', () => {
  no('meiosis', 'Mitosis');
  no('hypotonic', 'Hypertonic');
  no('exothermic', 'Endothermic');
  no('efferent', 'Afferent');
  no('affect', 'Effect');
  no('lactose', 'Lactase');
  no('hydrophobic', 'Hydrophilic');
  no('osteoclast', 'Osteoblast');
  no('adsorption', 'Absorption');
  no('macroeconomics', 'Microeconomics');
  no('interphase', 'Intraphase');
  no('anaphase', 'Metaphase');
  no('prophase', 'Telophase');
  no('ethene', 'Ethane', { others: ['Ethene', 'Ethyne'] });
});

test('a near miss closer to another term in the set is wrong', () => {
  const others = ['Sulfate', 'Sulfite', 'Sulfide'];
  ok('sulfate', 'Sulfate', { others });
  ok('sulphate', 'Sulfate', { others, accepted: ['Sulphate'] });
  no('sulfite', 'Sulfate', { others });
  // A term that is really the same answer does not count against it.
  ok('ellipses', 'Ellipsis', { others: ['Ellipses', 'Comma', 'Semicolon'] });
});

test('accepted wordings and bracketed answers', () => {
  ok('RuBP', 'RuBP (ribulose bisphosphate)');
  ok('ribulose bisphosphate', 'RuBP (ribulose bisphosphate)');
  ok('DNA', 'Deoxyribonucleic acid', { accepted: ['DNA'] });
  ok('Calvin cycle', 'Light-independent reactions / Calvin cycle');
  no('', 'Ellipsis');
});

test('alternatives: a typed answer offering choices is split so each can be checked', () => {
  assert.deepEqual(Marking.alternatives('major assertions or major claims'), ['major assertions', 'major claims']);
  assert.deepEqual(Marking.alternatives('mitosis / meiosis'), ['mitosis', 'meiosis']);
  assert.deepEqual(Marking.alternatives('a; b, c'), ['a', 'b', 'c']);
  assert.deepEqual(Marking.alternatives('mitosis, meiosis'), ['mitosis', 'meiosis']);
  // A comma inside a longer, detailed answer is not a list of guesses: kept whole for the checker.
  assert.deepEqual(Marking.alternatives("dogs, raised from Jessie and Bluebell's puppies"), ["dogs, raised from Jessie and Bluebell's puppies"]);
  assert.deepEqual(Marking.alternatives("Jessie and Bluebell's 9 puppies"), ["Jessie and Bluebell's 9 puppies"]);
  assert.deepEqual(Marking.alternatives('1,000'), ['1,000']);
  assert.deepEqual(Marking.alternatives('salt and pepper'), ['salt and pepper']);
  assert.deepEqual(Marking.alternatives('Major claims'), ['Major claims']);
  // Each part on its own: only the right one passes, so "X or Y" with a wrong guess can't pass as a whole.
  const item = { answer: 'Major claims' };
  assert.deepEqual(Marking.alternatives('major claims or evidence').map(p => Marking.markWritten(p, item)), [true, false]);
});

// markAnswer with a stand-in for Claude's check: `knows` maps a wording to Claude's verdict, and `asked`
// records what was sent to Claude.
function fakeJudge(item, knows) {
  const asked = [];
  const markOne = async p => {
    if (Marking.markWritten(p, item)) return 'spelling';
    asked.push(p);
    return knows[Marking.norm(p)] ? 'meaning' : false;
  };
  return { asked, markOne };
}
const dogs = { answer: 'Dogs', accepted: [] };
const pupsOK = { "jessie and bluebells 9 puppies": true, puppies: true, "dogs raised from jessie and bluebells puppies": true };

test('markAnswer: a more detailed correct answer goes to the checker whole and passes', async () => {
  const j = fakeJudge(dogs, pupsOK);
  assert.deepEqual(await Marking.markAnswer(dogs, "Jessie and Bluebell's 9 puppies", j.markOne), { correct: true, byMeaning: true });
  assert.deepEqual(j.asked, ["Jessie and Bluebell's 9 puppies"]);
  const k = fakeJudge(dogs, pupsOK);
  assert.equal((await Marking.markAnswer(dogs, "dogs, raised from Jessie and Bluebell's puppies", k.markOne)).correct, true);
  assert.equal(k.asked.length, 1);
});

test('markAnswer: the right answer needs no checker', async () => {
  const j = fakeJudge(dogs, {});
  assert.deepEqual(await Marking.markAnswer(dogs, 'the dogs', j.markOne), { correct: true, byMeaning: false });
  assert.deepEqual(j.asked, []);
});

test('markAnswer: lists of guesses still fail', async () => {
  const j = fakeJudge(dogs, pupsOK);
  assert.equal((await Marking.markAnswer(dogs, 'dogs or pigs', j.markOne)).correct, false);
  assert.equal((await Marking.markAnswer(dogs, 'pigs, sheep, dogs', j.markOne)).correct, false);
  assert.equal((await Marking.markAnswer(dogs, 'puppies / pigs', j.markOne)).correct, false);
  // More than three alternatives is guessing, whatever they are: not even sent to the checker.
  const k = fakeJudge(dogs, pupsOK);
  assert.equal((await Marking.markAnswer(dogs, 'dogs or puppies or pigs or hens', k.markOne)).correct, false);
  assert.deepEqual(k.asked, []);
  // Every part right (two wordings of the same answer) is fine.
  assert.equal((await Marking.markAnswer(dogs, 'dogs or puppies', fakeJudge(dogs, pupsOK).markOne)).correct, true);
});

test('markAnswer: an answer that is itself a list is checked whole', async () => {
  const item = { answer: 'Jessie, Bluebell' };
  const j = fakeJudge(item, {});
  assert.equal((await Marking.markAnswer(item, 'Jessie, Bluebell', j.markOne)).correct, true);
  assert.equal((await Marking.markAnswer(item, 'Bluebell, Jessie', j.markOne)).correct, false);
  assert.deepEqual(j.asked, ['Bluebell, Jessie']);
});

test('markAnswer: "He gets shot" for "He is wounded" goes to the checker whole (not split, not a guess list)', async () => {
  const item = { answer: 'He is wounded' };
  const j = fakeJudge(item, { 'he gets shot': true });
  assert.deepEqual(await Marking.markAnswer(item, 'He gets shot', j.markOne), { correct: true, byMeaning: true });
  assert.deepEqual(j.asked, ['He gets shot']);
  assert.equal((await Marking.markAnswer(item, 'he gets shot or killed', fakeJudge(item, { 'he gets shot': true }).markOne)).correct, false);
});

test('numbers written different ways: "10%" for "About 10 percent"', () => {
  for (const t of ['10%', '10 %', '10 percent', '10 per cent', 'ten percent', 'about 10%', '~10%', 'approx. 10%', 'roughly ten per cent', '10.0%'])
    ok(t, 'About 10 percent');
  ok('About 10 percent', '10%');
  for (const t of ['9%', '100%', '1%', '10', 'about 9 percent']) no(t, 'About 10 percent');
  ok('twenty-five', '25');
  ok('one hundred and five', '105');
  ok('3,200', 'three thousand two hundred');
  no('2 and 3', 'five');
  ok('approximately 5', '5');
});

test('money: symbols, codes and words are the same', () => {
  for (const t of ['$5', '5 dollars', '5 dollar', '5$', '5 USD', 'five dollars', 'about $5']) ok(t, '$5');
  for (const t of ['$1,000', '1000 dollars', '1,000 USD', 'one thousand dollars']) ok(t, '$1000');
  ok('€20', '20 euros');
  ok('£3.50', '3.50 pounds');
  ok('¥500', '500 yen');
  ok('50¢', '50 cents');
  no('$6', '$5');
  no('5 euros', '$5');
  no('£5', '$5');
});

test('other symbols read as their words', () => {
  ok('100°C', '100 degrees Celsius');
  ok('100 °C', '100 degrees C');
  ok('32°F', '32 degrees Fahrenheit');
  ok('90°', '90 degrees');
  no('100°F', '100°C');
  ok('-5', 'minus 5');
  ok('negative 5', '-5');
  no('5', '-5');
  ok('salt & pepper', 'salt and pepper');
  ok('α-helix', 'alpha helix');
  ok('β sheet', 'Beta sheets');
  ok('ΔH', 'delta H');
  ok('Ca2+', 'Ca²⁺');
  ok('x = 4', 'x equals 4');
  ok('a + b', 'a plus b');
  no('a - b', 'a + b');
  ok('E = mc²', 'E = mc2');
});

test('logic: a statement in symbols is also accepted in words, in the right order', async () => {
  const item = { answer: 'P → Q' };
  for (const t of ['if p, then q', 'If P then Q', 'p implies q', 'P only if Q', 'q if p', 'if P, Q', 'P ⇒ Q', 'p -> q']) {
    assert.equal(Marking.markWritten(t, item), true, t);
  }
  // The converse and the inverse are different statements.
  for (const t of ['if q, then p', 'q implies p', 'if not p then not q', 'p']) assert.equal(Marking.markWritten(t, item), false, t);
  assert.equal(Marking.markWritten('if not p then q', { answer: '¬p → q' }), true);
  assert.equal(Marking.markWritten('p iff q', { answer: 'p ↔ q' }), true);
  assert.equal(Marking.markWritten('q if and only if p', { answer: 'P ⇔ Q' }), true);
  assert.equal(Marking.norm('¬p ∧ q'), Marking.norm('not p and q'));
  assert.equal(Marking.norm('p ∨ q'), Marking.norm('p or q'));
  // An arrow between words still reads "to".
  assert.equal(Marking.markWritten('glucose to pyruvate', { answer: 'glucose → pyruvate' }), true);
  // The whole answer is marked, not "if p" and "then q" as two guesses.
  assert.deepEqual(await Marking.markAnswer(item, 'if p, then q', async () => false), { correct: true, byMeaning: false });
});

test('alternatives: a comma inside one sentence is not a list of guesses', () => {
  assert.deepEqual(Marking.alternatives('if p, then q'), ['if p, then q']);
  assert.deepEqual(Marking.alternatives('it rains, so it floods'), ['it rains, so it floods']);
  assert.deepEqual(Marking.alternatives('unless p, q'), ['unless p, q']);
  assert.deepEqual(Marking.alternatives('mitosis, meiosis'), ['mitosis', 'meiosis']);
});

test('temperatures: the unit is shown when the question leaves it out, and the number alone then counts', () => {
  const { unitHint } = Marking;
  const q = 'Above what temperature do photosynthesis enzymes stop working best?';
  assert.strictEqual(unitHint({ q, answer: '40°C' }), '°C');
  assert.strictEqual(unitHint({ q, answer: '104 degrees Fahrenheit' }), '°F');
  assert.strictEqual(unitHint({ q, answer: '310 K' }), 'K');
  assert.strictEqual(unitHint({ q: 'Above what temperature, in °C, do they stop?', answer: '40°C' }), '');
  assert.strictEqual(unitHint({ question: 'At how many degrees Celsius does water boil?', answer: '100 °C' }), '');
  assert.strictEqual(unitHint({ q, answer: 'Vitamin C' }), '');
  assert.strictEqual(unitHint({ q, answer: 'Mitosis' }), '');
  for (const t of ['40', '40 C', '40c', '40 degrees', '40 celsius', '40 degrees Celsius', '40°C']) ok(t, '40°C', { q });
  for (const t of ['40°F', '40 K', '104', '41', '4']) no(t, '40°C', { q, accepted: ['104°F'] });
  ok('310', '310 K', { q });
  ok('310 kelvins', '310 K', { q });
  ok('-5', '-5 °C', { q });
  no('5', '-5 °C', { q });
});
