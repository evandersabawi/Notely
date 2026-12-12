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
  assert.deepEqual(Marking.alternatives('1,000'), ['1,000']);
  assert.deepEqual(Marking.alternatives('salt and pepper'), ['salt and pepper']);
  assert.deepEqual(Marking.alternatives('Major claims'), ['Major claims']);
  // Each part on its own: only the right one passes, so "X or Y" with a wrong guess can't pass as a whole.
  const item = { answer: 'Major claims' };
  assert.deepEqual(Marking.alternatives('major claims or evidence').map(p => Marking.markWritten(p, item)), [true, false]);
});
