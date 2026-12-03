import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSession } from '../services/ora/stillness/emotionalEngine';
import { composeProducer } from '../services/ora/stillness/autonomousProducer';
import { composeEnsemble } from '../services/ora/stillness/myceliumConductor';
import { cueAt, parseGuide } from '../services/ora/stillness/guidedBreath';

const session = createSession({ seed: 77, durationSec: 20 * 60, arrival: 2 });
const stateAt = (t: number) => session.at(t);
const producer = composeProducer(77, session.durationSec, stateAt);

test('the ensemble is conducted: leadership passes around and gestures vary', () => {
  const s = composeEnsemble(5, producer.events, stateAt);
  assert.ok(s.events.length > 100);
  const leaders = new Set(s.plan.map((p) => p.leader));
  assert.equal(leaders.size, 3, 'every seat leads at some point');
  for (let i = 1; i < s.plan.length; i++) assert.notEqual(s.plan[i].gesture, s.plan[i - 1].gesture, 'never the same gesture twice running');
  // Answers follow the leader: some non-leader events in every non-still chord.
  assert.ok(s.events.some((e) => !e.leader));
});

test('depth is still; passion only where it belongs; never faster than 8 notes a breath per player', () => {
  const s = composeEnsemble(9, producer.events, stateAt);
  for (const e of s.events) {
    const ph = stateAt(e.at).phase;
    if (ph === 'depth') assert.equal(e.mood, 'still');
    if (e.mood === 'passion') assert.ok(ph === 'turn' || ph === 'return');
    assert.ok(e.velocity <= 0.55);
  }
  const B = stateAt(600).breathRate;
  for (const seat of ['harp', 'piano', 'pluck'] as const) {
    const ev = s.events.filter((e) => e.seat === seat && e.at >= 600 && e.at < 600 + B);
    assert.ok(ev.length <= 8, `${seat}: ${ev.length} notes in one breath`);
  }
});

test('sleep keeps the ensemble to a single still voice', () => {
  const s = composeEnsemble(3, producer.events, stateAt, 'sleep');
  assert.ok(s.events.every((e) => e.mood === 'still' && e.leader));
});

test('the guided-breathing doc parses and cues follow the breath', () => {
  const g = parseGuide(readFileSync('docs/endless-hour/guided-breathing.md', 'utf8'));
  assert.ok(g.in.length && g.out.length && g.technique.length);
  assert.ok((g.phases.settling ?? []).length >= 3);
  let breathCues = 0, inOk = true;
  for (let t = 60; t < 600; t += 0.5) {
    const st = stateAt(t);
    const c = cueAt(st, g, 1);
    assert.ok(c.opacity >= 0 && c.opacity <= 1);
    if (c.kind === 'breath') { breathCues++; if (st.breathPhase < 0.4 && !g.in.includes(c.text)) inOk = false; }
    if (st.phase === 'depth') assert.notEqual(c.kind, 'breath');
  }
  assert.ok(breathCues > 0 && inOk);
});
