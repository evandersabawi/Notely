// Drawn covers for sets without a photo (js/cover.js). Run: node --test
const test = require('node:test');
const assert = require('node:assert');
const Cover = require('../js/cover.js');

test('uses the emoji Claude picked, when it is an emoji', () => {
  assert.strictEqual(Cover.emoji({ name: 'Dinosaurs', emoji: '🦖' }), '🦖');
  assert.strictEqual(Cover.emoji({ name: 'Dinosaurs', emoji: 'dinosaur' }), '📚');
});

test('guesses an emoji for older sets from the title and subject', () => {
  assert.strictEqual(Cover.emoji({ name: 'Animal Farm Deep Comprehension', subject: 'English Literature - Animal Farm by George Orwell' }), '🐷');
  assert.strictEqual(Cover.emoji({ name: 'Photosynthesis', subject: 'Biology' }), '🌱');
  assert.strictEqual(Cover.emoji({ name: 'Spanish numbers' }), '🗣️');
  assert.strictEqual(Cover.emoji({ name: 'Spanish Civil War' }), '⚔️');
  assert.strictEqual(Cover.emoji({ name: 'Organic chemistry' }), '⚗️');
  assert.strictEqual(Cover.emoji({ name: 'Making friends' }), '📚'); // "making" is not "king"
});

test('the same set always gets the same cover', () => {
  const c = { id: 'abc', name: 'Animal Farm', subject: 'English' };
  assert.strictEqual(Cover.html(c), Cover.html({ ...c }));
  assert.match(Cover.html(c), /data-p="[0-5]"/);
  assert.doesNotMatch(Cover.html({ id: 'x', name: '<b>', emoji: '<img>' }), /<img>|<b>/);
});
