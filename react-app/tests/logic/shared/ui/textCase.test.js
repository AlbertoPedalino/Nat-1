import test from 'node:test';
import assert from 'node:assert/strict';
import { capitalize, oneLine, titleCase, tokenInitials } from '../../../../src/shared/ui/textCase.js';

test('capitalize raises the first letter and keeps the rest', () => {
  assert.equal(capitalize('beast'), 'Beast');
  assert.equal(capitalize('bonus action'), 'Bonus action');
  assert.equal(capitalize(''), '');
  assert.equal(capitalize(undefined), '');
});

test('titleCase capitalizes every word; underscores are spaces, apostrophes are not word starts', () => {
  assert.equal(titleCase("thieves' tools"), "Thieves' Tools");
  assert.equal(titleCase('half-elf'), 'Half-Elf');
  assert.equal(titleCase('animal_handling'), 'Animal Handling');
  assert.equal(titleCase('very rare'), 'Very Rare');
  assert.equal(titleCase('d20 test'), 'D20 Test');
});

// A token without a picture (map piece, initiative strip, creature) never shows an empty disc.
test('a token without a picture shows its initials, or a question mark', () => {
  assert.equal(tokenInitials('Goblin Boss'), 'GB');
  assert.equal(tokenInitials('Goblin Boss', 1), 'G');
  assert.equal(tokenInitials('  '), '?');
  assert.equal(tokenInitials(null), '?');
});

test('oneLine makes typed text one trimmed line, cut at the limit', () => {
  assert.equal(oneLine('  The \n  tavern\t by night  '), 'The tavern by night');
  assert.equal(oneLine('abcdef', 3), 'abc');
  assert.equal(oneLine(null), '');
  assert.equal(oneLine('   '), '');
});
