// What the answer checker (Prompts.JUDGE_SYSTEM / judgeContent) is told. Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Prompts = require('../js/prompts.js');

const item = { question: 'What animals does Napoleon secretly raise and later use to chase Snowball off the farm?', answer: 'Dogs',
  accepted: ['guard dogs'], explanation: 'Napoleon takes puppies away.', setName: 'Animal Farm', context: ['Napoleon → the pigs\' leader'] };

test('judgeContent: the checker sees the question, the answer, the material and the typed answer', () => {
  const c = Prompts.judgeContent(item, "Jessie and Bluebell's 9 puppies");
  assert.match(c, /Question: What animals does Napoleon/);
  assert.match(c, /Expected answer: Dogs/);
  assert.match(c, /Also accepted: guard dogs/);
  assert.match(c, /Napoleon → the pigs' leader/);
  assert.match(c, /<answer>Jessie and Bluebell's 9 puppies<\/answer>/);
  assert.doesNotMatch(c, /made from a topic/);
});

test('judgeContent: topic sets let the checker use well-known facts', () => {
  assert.match(Prompts.judgeContent({ ...item, fromTopic: true }, 'puppies'), /made from a topic/);
});

test('judgeContent: a long typed answer is cut', () => {
  assert.ok(Prompts.judgeContent(item, 'x'.repeat(1000)).length < 1000);
});

test('JUDGE_SYSTEM: accepts correct, more specific answers; rejects wrong details and guess lists', () => {
  const s = Prompts.JUDGE_SYSTEM;
  assert.match(s, /more detailed or more specific answer that is still correct/);
  assert.match(s, /Jessie and Bluebell's 9 puppies" is right/);
  assert.match(s, /"He gets shot" is right/);
  assert.match(s, /"He is killed" would be wrong/);
  assert.match(s, /Any detail in it is wrong/);
  assert.match(s, /several possible answers/);
  assert.doesNotMatch(s, /more specific in a way that changes the meaning/);
  assert.deepEqual(Prompts.JUDGE_SCHEMA.required, ['reason', 'same']);
});

test('set and review prompts ask for correct, more specific answers in accepted', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'prompts.js'), 'utf8');
  // Both `accepted` schema fields (new sets, review questions), the written-question hint and the review prompt.
  assert.ok((src.match(/particular instance/g) || []).length >= 4);
  assert.match(JSON.stringify(Prompts.SCHEMA), /Jessie and Bluebell/);
  assert.match(JSON.stringify(Prompts.REVIEW_SCHEMA), /Jessie and Bluebell/);
});

test('judgeContent: the Snowball question reaches the checker with its question and answer', () => {
  const c = Prompts.judgeContent({ question: 'What happens to Snowball physically during the Battle of the Cowshed?', answer: 'He is wounded',
    explanation: 'Snowball leads the defense and is wounded in the battle.', setName: 'Animal Farm Deep Comprehension', fromTopic: true }, 'He gets shot');
  assert.match(c, /Question: What happens to Snowball physically/);
  assert.match(c, /Expected answer: He is wounded/);
  assert.match(c, /<answer>He gets shot<\/answer>/);
});
