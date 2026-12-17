// Questions name the unit a measurement is answered in ("in °C"), so students never guess Celsius vs Fahrenheit.
const test = require('node:test');
const assert = require('node:assert');
const Prompts = require('../js/prompts.js');

test('every set prompt and the review prompt ask for the unit in the question', () => {
  for (const k of ['SYSTEM', 'TOPIC_SYSTEM', 'TOPIC_NOTES_SYSTEM', 'REVIEW_SYSTEM']) {
    assert.ok(typeof Prompts[k] === 'string', `${k} is exported`);
    assert.match(Prompts[k], /names the unit|says which unit to answer in/, `${k} asks for units`);
  }
});
