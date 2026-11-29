// The Logic room: rules built by picking, read as sentences, checked for blanks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULE_STARTERS, addAction, choicesFor, removeAction, ruleFromStarter, ruleProblems, setAction, setActionParam, setEvent, setWhenParam } from '../services/gamestudio/ruleEditor';
import { ruleSentence } from '../services/gamestudio/rules';
import { applyOp } from '../services/gamestudio/ops';
import type { GameLevel, GameProject } from '../services/gamestudio/schema';

const level = (over: Partial<GameLevel> = {}): GameLevel => ({ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [{ id: 'gate', kind: 'trigger', name: 'the east gate', box: { center: [0, 1, 0], size: [4, 2, 4] } }], instances: [], look: {}, rules: [], ...over });
const project = (l = level()): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'arena-shooter', runtime: { game: 'rift-realm' }, startLevel: l.id, levels: [l, { ...level({ id: 'glacial', name: 'Glacial Citadel', zones: [] }) }], assets: [], rules: [] } as unknown as GameProject);

test('every starter makes a complete rule that reads as a sentence', () => {
  const l = level();
  for (const s of RULE_STARTERS.filter(x => x.id !== 'blank')) {
    const r = ruleFromStarter(l, s.id);
    assert.match(ruleSentence(r), /^When .+, .+\.$/, s.id);
  }
  assert.equal(ruleSentence(ruleFromStarter(l, 'clear-to-win')), 'When every enemy is down, win the level.');
});

test('swapping the event keeps only the blanks the new event has', () => {
  let r = ruleFromStarter(level(), 'reach-to-win');
  r = setWhenParam(r, 'zone', 'gate');
  assert.equal(ruleSentence(r, (k, id) => k === 'zone' && id === 'gate' ? 'the east gate' : undefined), 'When a player reaches the east gate, win the level.');
  r = setEvent(r, 'levelStart');
  assert.deepEqual(r.when, { event: 'levelStart' });
});

test('actions can be swapped, filled, added and removed', () => {
  let r = ruleFromStarter(level(), 'clear-to-win');
  r = setAction(r, 0, 'showText');
  r = setActionParam(r, 0, 'text', 'You held the shrine!');
  r = addAction(r, 'winLevel');
  r = setActionParam(r, 1, 'next', 'glacial');
  assert.equal(ruleSentence(r, (k, id) => k === 'level' && id === 'glacial' ? 'Glacial Citadel' : undefined), 'When every enemy is down, show "You held the shrine!" and win the level and go on to Glacial Citadel.');
  r = removeAction(r, 0);
  assert.equal(r.do.length, 1);
});

test('blanks offer this game\'s own levels, places and cast', () => {
  const p = project(); const l = p.levels[0];
  assert.deepEqual(choicesFor('level', p, l), [{ id: 'glacial', name: 'Glacial Citadel' }]);
  assert.deepEqual(choicesFor('zone', p, l), [{ id: 'gate', name: 'the east gate' }]);
  assert.equal(choicesFor('text', p, l), null, 'free text is typed');
});

test('empty blanks are listed in plain words; going on to a next level is optional', () => {
  const p = project(); const l = p.levels[0];
  const reach = ruleFromStarter(l, 'reach-to-win');
  assert.deepEqual(ruleProblems(reach, p, l), ['When: choose a place.']);
  assert.deepEqual(ruleProblems(setWhenParam(reach, 'zone', 'gate'), p, l), []);
  assert.match(ruleProblems(setWhenParam(reach, 'zone', 'old-door'), p, l).join(), /isn't in this game any more/);
  assert.match(ruleProblems({ ...reach, do: [] }, p, l).join(), /at least one thing/);
});

test('a written rule is an ordinary undoable op', () => {
  const p = project();
  const r = ruleFromStarter(p.levels[0], 'clear-to-win');
  const { project: after, inverse } = applyOp(p, { op: 'putRule', levelId: 'shrine', rule: r });
  assert.equal(after.levels[0].rules.length, 1);
  const { project: back } = applyOp(after, inverse);
  assert.equal(back.levels[0].rules.length, 0);
});
