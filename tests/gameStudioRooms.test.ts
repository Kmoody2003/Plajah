// The rooms of Plajah Game Studio: every pipeline we built our games with has a room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO_ROOMS, studioRoom } from '../services/gamestudio/rooms';

test('the Studio lists the full suite, in order, World first', () => {
  assert.deepEqual(STUDIO_ROOMS.map(r => r.id), ['world', 'props', 'characters', 'motion', 'logic', 'look', 'story', 'worlds', 'test']);
});

test('World and Story are open; the asset rooms are honest about being next', () => {
  assert.equal(studioRoom('world').status, 'live');
  assert.equal(studioRoom('story').status, 'live');
  assert.equal(studioRoom('logic').status, 'live', 'the rule writer is open');
  assert.equal(studioRoom('motion').status, 'building', 'the Motion room is open to admins while it is finished');
  assert.equal(studioRoom('props').status, 'building', 'the Props room is open to admins while it is finished');
  assert.equal(studioRoom('characters').status, 'building', 'Character Forge is open to admins while it is finished');
});

test('Character Forge is the Characters room', () => {
  assert.match(studioRoom('characters').door.simple, /Character Forge/);
  assert.ok(studioRoom('characters').absorbs.some(a => a.includes('forge.ts')));
});

test('every room says what it will do, step by step, and which tools it brings in', () => {
  for (const r of STUDIO_ROOMS) {
    assert.ok(r.door.simple.length > 20 && r.door.pro.length > 20, r.id);
    assert.ok(r.steps.length >= 3, r.id);
    assert.ok(r.absorbs.length >= 1, r.id);
  }
});
