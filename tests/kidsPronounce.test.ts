import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spoken } from '../services/kids/pronounce';

test('cast names are spelled the way they sound', () => {
  assert.equal(spoken("Tutto's turn. Thank you, Chora! Hi, Reello."), "Two Toe's turn. Thank you, Kora! Hi, Ree Low.");
});

test('other words are left alone', () => {
  assert.equal(spoken('The chorus sang a tutti.'), 'The chorus sang a tutti.');
});
