import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSession } from '../services/ora/stillness/emotionalEngine';
import { composeProducer } from '../services/ora/stillness/autonomousProducer';
import { composeEnsemble } from '../services/ora/stillness/myceliumConductor';
import { breathShape, cueAt, mantraAt, parseGuide, practiceAt, PRACTICES } from '../services/ora/stillness/guidedBreath';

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
    if (c.kind === 'breath') {
      breathCues++;
      // An in-breath cue is an in-breath word: the doc's, or the practice's own.
      if (c.part === 'in' && !g.in.includes(c.text) && !(c.practice.cue?.in ?? []).includes(c.text)) inOk = false;
    }
    if (st.phase === 'depth') assert.notEqual(c.kind, 'breath');
  }
  assert.ok(breathCues > 0 && inOk);
});

test('the guide moves through practices and follows the music', () => {
  const g = parseGuide(readFileSync('docs/endless-hour/guided-breathing.md', 'utf8'));
  // Every practice has lines in the doc, and the mantras parse with their sources.
  for (const id of Object.keys(PRACTICES)) if (id !== 'arrive') assert.ok((g.practices as Record<string, string[]>)[id]?.length, `doc has no lines for practice ${id}`);
  assert.ok(g.mantras.all.length >= 10 && g.mantras.elevated.length && g.mantras.chant.length);
  assert.equal(g.mantras.all[0].source, 'Psalm 46:10');
  // Patterns are whole breaths, and the fullness curve is continuous and in range.
  for (const p of Object.values(PRACTICES)) {
    const pt = p.pattern;
    assert.ok(Math.abs(pt.in + (pt.topUp ?? 0) + (pt.holdIn ?? 0) + pt.out + (pt.holdOut ?? 0) - 1) < 1e-9, `${p.id} pattern must sum to 1`);
    let last = breathShape(0, pt).fullness;
    for (let x = 0.002; x < 1; x += 0.002) { const f = breathShape(x, pt).fullness; assert.ok(f >= 0 && f <= 1 && Math.abs(f - last) < 0.05, `${p.id} jumps at ${x}`); last = f; }
  }
  // Settling and Depth each use more than one practice across a long hour.
  const seen = { settling: new Set<string>(), depth: new Set<string>() };
  for (let t = 0; t < 7200; t += 10) { const st = stateAt(t); if (st.phase === 'settling' || st.phase === 'depth') seen[st.phase].add(practiceAt(st, 7).id); }
  assert.ok(seen.settling.size >= 2, `settling practices: ${[...seen.settling]}`);
  assert.ok(seen.depth.size >= 2, `depth practices: ${[...seen.depth]}`);
  // The music steers it: the monks → chanting; the groove → riding the pulse.
  let depthT = 0; while (stateAt(depthT).phase !== 'depth') depthT += 5;
  const depthState = stateAt(depthT + 30);
  assert.equal(practiceAt(depthState, 7, { chant: true }).id, 'chant');
  assert.equal(practiceAt(depthState, 7, { elevated: true }).id, 'pulse');
  // A mantra fades in, holds and fades out, and the elevated list is used during the groove.
  const m = mantraAt(40, g, 3, { elevated: true });
  assert.ok(m && g.mantras.elevated.some((x) => x.text === m.text) && m.opacity === 1);
  assert.equal(mantraAt(79, g, 3)!.opacity, 0);
});
