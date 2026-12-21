// Lexicon learning loop: skill graph, mastery (BKT + forgetting), scheduler, generators, loop + merge.
// Plan: docs/games/lexicon-learning-loop-plan.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { SkillGraph, type SkillNode } from '../playkit/learning/skillGraph';
import { DAY_MS, MasteryTracker, emptyLearner, mergeLearner, saneLearner, weekKey } from '../playkit/learning/mastery';
import { pickNextSkill } from '../playkit/learning/scheduler';
import { LEXICON_SKILLS, lexiconSkillGraph } from '../games/lexicon/src/learning/skills';
import { GENERATORS, generate } from '../games/lexicon/src/learning/generators';
import { LexiconLearning, placementPrior, verbForEnemy } from '../games/lexicon/src/learning/loop';
import { WORDS } from '../games/lexicon/src/words';
import type { LearnerState } from '../playkit/learning/mastery';

const seeded = (s = 7) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
const BANK = WORDS.map((w) => ({ w: w.w, def: w.def, tier: w.tier }));
const T0 = Date.UTC(2026, 11, 21, 12);

const node = (id: string, prereqs: string[] = [], extra: Partial<SkillNode> = {}): SkillNode =>
  ({ id, title: id, strand: 'operations', grade: 1, standards: [], prereqs, targets: [], verbs: ['rescue.math'], fluencySec: 5, ...extra });

// ── graph ──

test('the Lexicon skill graph is a valid DAG with standards, verbs and a generator for every skill', () => {
  const g = lexiconSkillGraph();
  assert.deepEqual(g.validate(), []);
  assert.equal(LEXICON_SKILLS.length, 23);
  for (const s of LEXICON_SKILLS) {
    assert.ok(s.standards.length > 0, `${s.id} has no standards`);
    assert.ok(GENERATORS[s.id], `${s.id} has no generator`);
  }
  assert.deepEqual(Object.keys(GENERATORS).sort(), LEXICON_SKILLS.map((s) => s.id).sort());
  assert.ok(g.ancestors('alg.two_step').has('math.add20'), 'two-step equations rest on adding within 20');
});

test('graph validation catches cycles and unknown prereqs', () => {
  const bad = new SkillGraph([node('a', ['b']), node('b', ['a']), node('c', ['zzz'])]);
  const errs = bad.validate();
  assert.ok(errs.some((e) => e.startsWith('cycle')));
  assert.ok(errs.some((e) => e.includes('unknown prereq zzz')));
});

// ── mastery ──

test('BKT: right answers raise P(known), wrong ones lower it, secure after a run', () => {
  const t = new MasteryTracker(new SkillGraph([node('x')]), undefined, () => 0.1, () => T0);
  const p0 = t.effective('x');
  t.record({ skill: 'x', ok: true, at: T0 });
  const p1 = t.effective('x', T0);
  assert.ok(p1 > p0);
  t.record({ skill: 'x', ok: false, at: T0 + 1000 });
  assert.ok(t.effective('x', T0 + 1000) < p1);
  for (let i = 0; i < 6; i++) t.record({ skill: 'x', ok: true, at: T0 + 2000 + i * 1000 });
  assert.equal(t.label('x', T0 + 9000), 'secure');
  assert.ok(t.peek('x')!.securedAt);
});

test('forgetting: a secure skill comes due for review, and spaced recall grows the half-life more than massed', () => {
  const g = new SkillGraph([node('x'), node('y')]);
  const t = new MasteryTracker(g, undefined, () => 0.1, () => T0);
  for (let i = 0; i < 8; i++) t.record({ skill: 'x', ok: true, at: T0 + i * 1000 });
  for (let i = 0; i < 8; i++) t.record({ skill: 'y', ok: true, at: T0 + i * 1000 });
  assert.equal(t.label('x', T0 + 10_000), 'secure');
  const later = T0 + 20 * DAY_MS;
  assert.equal(t.label('x', later), 'reviewing');
  assert.ok(t.isDue('x', later));
  assert.ok(t.effective('x', later) < t.effective('x', T0 + 10_000), 'P(known) decays with time');
  const hx = t.peek('x')!.halfLifeD;
  t.record({ skill: 'x', ok: true, at: later });                           // spaced
  t.record({ skill: 'y', ok: true, at: T0 + 9000 });                       // massed
  assert.ok(t.peek('x')!.halfLifeD / hx > t.peek('y')!.halfLifeD / hx);
});

test('fluency: a slow right answer grows memory less than a quick one', () => {
  const g = new SkillGraph([node('x'), node('y')]);
  const t = new MasteryTracker(g, undefined, () => 0.1, () => T0);
  t.record({ skill: 'x', ok: true, ms: 2000, at: T0 });
  t.record({ skill: 'y', ok: true, ms: 20000, at: T0 });
  assert.ok(t.peek('x')!.halfLifeD > t.peek('y')!.halfLifeD);
  assert.equal(t.peek('y')!.slowCorrect, 1);
});

test('misconception tags are counted per skill; timeouts are not diagnosed', () => {
  const t = new MasteryTracker(new SkillGraph([node('x')]), undefined, () => 0.1, () => T0);
  t.record({ skill: 'x', ok: false, tag: 'math.add_for_sub', at: T0 });
  t.record({ skill: 'x', ok: false, tag: 'math.add_for_sub', at: T0 + 1 });
  t.record({ skill: 'x', ok: false, tag: 'timeout', at: T0 + 2 });
  assert.deepEqual(t.peek('x')!.mis, { 'math.add_for_sub': 2 });
  assert.equal(t.recentTags().get('math.add_for_sub'), 2);
  assert.equal(t.recentTags().has('timeout'), false);
});

test('unlocking follows prerequisites', () => {
  const g = new SkillGraph([node('a'), node('b', ['a'])]);
  const t = new MasteryTracker(g, undefined, () => 0.1, () => T0);
  assert.equal(t.isUnlocked('a'), true);
  assert.equal(t.isUnlocked('b'), false);
  for (let i = 0; i < 4; i++) t.record({ skill: 'a', ok: true, at: T0 + i });
  assert.equal(t.isUnlocked('b', T0 + 10), true);
});

test('the recent log is capped and state survives a JSON round-trip', () => {
  const t = new MasteryTracker(new SkillGraph([node('x')]), undefined, () => 0.1, () => T0);
  for (let i = 0; i < 260; i++) t.record({ skill: 'x', ok: i % 3 !== 0, at: T0 + i, tag: i % 3 === 0 ? 'math.off_by_one' : null });
  assert.equal(t.state.recent.length, 200);
  const back = saneLearner(JSON.parse(JSON.stringify(t.state)));
  assert.deepEqual(back, t.state);
  assert.deepEqual(saneLearner({ skills: { x: 'junk' }, recent: [1, { s: 'x' }] }), emptyLearner());
});

test('mergeLearner keeps the copy with more practice per skill, unions logs, and is commutative', () => {
  const g = new SkillGraph([node('x'), node('y')]);
  const a = new MasteryTracker(g, undefined, () => 0.1, () => T0);
  const b = new MasteryTracker(g, undefined, () => 0.1, () => T0);
  a.record({ skill: 'x', ok: true, at: T0 + 1 });
  a.record({ skill: 'x', ok: true, at: T0 + 2 });
  b.record({ skill: 'x', ok: false, at: T0 + 3 });
  b.record({ skill: 'y', ok: true, at: T0 + 4 });
  const m1 = mergeLearner(a.state, b.state), m2 = mergeLearner(b.state, a.state);
  assert.deepEqual(m1, m2);
  assert.equal(m1.skills.x!.n, 2);
  assert.equal(m1.skills.y!.n, 1);
  assert.equal(m1.recent.length, 4);
  assert.deepEqual(mergeLearner(m1, m1), m1);
});

test('summary gives the adult view: labels, standards, misconceptions, growth by week', () => {
  const t = new MasteryTracker(lexiconSkillGraph(), undefined, () => 0.1, () => T0);
  for (let i = 0; i < 8; i++) t.record({ skill: 'math.add20', ok: true, at: T0 + i });
  t.record({ skill: 'math.sub20', ok: false, tag: 'math.add_for_sub', at: T0 + 20 });
  const s = t.summary(T0 + 30);
  assert.equal(s.skills.length, 23);
  assert.equal(s.skills.find((k) => k.id === 'math.add20')!.label, 'secure');
  assert.ok(s.skills.find((k) => k.id === 'math.add20')!.standards.includes('CCSS.1.OA.6'));
  assert.equal(s.topMisconceptions[0]!.tag, 'math.add_for_sub');
  assert.equal(s.securedByWeek[weekKey(T0)], 1);
  assert.equal(weekKey(Date.UTC(2026, 11, 21)), '2026-W52');
  assert.equal(weekKey(Date.UTC(2027, 0, 1)), '2026-W53');
});

// ── scheduler ──

test('scheduler: picks only from the context, prefers due review, avoids repeats, repairs misconceptions', () => {
  const g = new SkillGraph([node('a'), node('b'), node('c', [], { targets: ['m.bad'] })]);
  const t = new MasteryTracker(g, undefined, () => 0.5, () => T0);
  // a: make secure then let it decay
  for (let i = 0; i < 8; i++) t.record({ skill: 'a', ok: true, at: T0 - 30 * DAY_MS + i });
  const due = pickNextSkill(t, { candidates: ['a', 'b', 'c'], rng: seeded(), now: T0 })!;
  assert.equal(due.skill, 'a');
  assert.equal(due.reason, 'review');
  assert.equal(pickNextSkill(t, { candidates: ['b'], rng: seeded(), now: T0 })!.skill, 'b');
  // repeat penalty: just practised b, so c is preferred over b
  t.record({ skill: 'b', ok: true, at: T0 });
  t.record({ skill: 'a', ok: true, at: T0 + 1 });
  assert.equal(pickNextSkill(t, { candidates: ['b', 'c'], rng: seeded(), now: T0 + 2 })!.skill, 'c');
  // misconception repair: m.bad seen twice → c is chosen for repair
  const t2 = new MasteryTracker(g, undefined, () => 0.5, () => T0);
  t2.record({ skill: 'b', ok: false, tag: 'm.bad', at: T0 });
  t2.record({ skill: 'b', ok: true, at: T0 + 1 });
  t2.record({ skill: 'b', ok: false, tag: 'm.bad', at: T0 + 2 });
  t2.record({ skill: 'b', ok: true, at: T0 + 3 });
  const r = pickNextSkill(t2, { candidates: ['b', 'c'], rng: seeded(), now: T0 + 4 })!;
  assert.equal(r.skill, 'c');
  assert.equal(r.reason, 'repair');
});

test('scheduler: two misses in a row in a context → momentum pick from a secure skill', () => {
  const g = new SkillGraph([node('a'), node('b'), node('c')]);
  const t = new MasteryTracker(g, undefined, () => 0.3, () => T0);
  for (let i = 0; i < 8; i++) t.record({ skill: 'a', ok: true, at: T0 + i });
  t.record({ skill: 'b', ok: false, at: T0 + 10 });
  t.record({ skill: 'c', ok: false, at: T0 + 11 });
  const p = pickNextSkill(t, { candidates: ['a', 'b', 'c'], rng: seeded(), now: T0 + 12 })!;
  assert.equal(p.reason, 'momentum');
  assert.equal(p.skill, 'a');
});

test('scheduler: locked context falls back to the easiest skill', () => {
  const g = new SkillGraph([node('a'), node('b', ['a'], { grade: 3 }), node('c', ['a'], { grade: 2 })]);
  const t = new MasteryTracker(g, undefined, () => 0.05, () => T0);
  const p = pickNextSkill(t, { candidates: ['b', 'c'], rng: seeded(), now: T0 })!;
  assert.equal(p.reason, 'fallback');
  assert.equal(p.skill, 'c');
});

// ── generators ──

test('every generator makes a well-formed four-choice challenge with tags, feedback and steps (many seeds)', () => {
  for (const s of LEXICON_SKILLS) {
    const rng = seeded(11);
    for (let i = 0; i < 60; i++) {
      const c = generate(s.id, { rng, bank: BANK });
      assert.equal(c.skill, s.id);
      assert.equal(c.choices.length, 4, `${s.id}: ${c.prompt}`);
      assert.equal(new Set(c.choices).size, 4, `${s.id} duplicate choices: ${c.choices}`);
      assert.ok(c.answer >= 0 && c.answer < 4);
      assert.equal(c.tags[c.answer], null);
      assert.equal(c.why[c.answer], null);
      c.tags.forEach((tg, k) => { if (k !== c.answer) { assert.ok(tg, `${s.id} untagged distractor`); assert.ok(c.why[k]); } });
      assert.ok(c.steps.length >= 1 && c.nudge.length > 0);
    }
  }
});

test('maths generators are actually right', () => {
  const rng = seeded(3);
  const ev = (expr: string) => Function(`return (${expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')})`)() as number;
  for (let i = 0; i < 200; i++) {
    for (const id of ['math.add20', 'math.sub20', 'math.addsub100', 'math.mult', 'math.div', 'math.order_ops']) {
      const c = generate(id, { rng, bank: BANK });
      assert.equal(Number(c.choices[c.answer]), ev(c.prompt.replace('= ?', '')), `${id}: ${c.prompt}`);
    }
    const ma = generate('math.missing_addend', { rng, bank: BANK });
    const [a, s] = ma.prompt.match(/\d+/g)!.map(Number);
    assert.equal(a! + Number(ma.choices[ma.answer]), s);
    const two = generate('alg.two_step', { rng, bank: BANK });
    const [k, b, cc] = two.prompt.match(/\d+/g)!.map(Number);
    assert.equal(k! * Number(two.choices[two.answer]) + b!, cc);
    const add = generate('math.addsub100', { rng, bank: BANK });
    assert.ok(Number(add.choices[add.answer]) >= 0 && Number(add.choices[add.answer]) < 100);
  }
});

test('word-weight challenges always print the letter values (no memorising A=1…Z=26)', () => {
  const rng = seeded(5);
  for (let i = 0; i < 40; i++) {
    assert.match(generate('wv.sum', { rng, bank: BANK }).sub, /[A-Z]\(\d+\)/);
    for (const ch of generate('wv.compare', { rng, bank: BANK }).choices) assert.match(ch, /\(\d+(\+\d+)+\)/);
    for (const ch of generate('wv.target', { rng, bank: BANK }).choices) assert.match(ch, /\(\d+\) \+ .*\(\d+\)/);
  }
});

test('generators prefer the words the story still needs', () => {
  const rng = seeded(9);
  for (let i = 0; i < 30; i++) {
    const c = generate('vocab.meaning', { rng, bank: BANK, prefer: (e) => e.w === 'BRIDGE' });
    assert.equal(c.choices[c.answer], 'BRIDGE');
    assert.equal(c.entry?.w, 'BRIDGE');
  }
});

// ── the loop ──

const memStore = () => { let s: LearnerState | null = null; return { load: () => s, save: (x: LearnerState) => { s = JSON.parse(JSON.stringify(x)); }, get saved() { return s; } }; };

test('loop: enemy kinds map to verbs, placement follows difficulty', () => {
  assert.equal(verbForEnemy('hushling'), 'rescue.word');
  assert.equal(verbForEnemy('golem'), 'rescue.math');
  assert.equal(verbForEnemy('glyphmaw'), 'rescue.weight');
  const alg = LEXICON_SKILLS.find((s) => s.id === 'alg.two_step')!;
  assert.ok(placementPrior('scholar', alg) > placementPrior('explorer', alg));
});

test('loop: the rescue gets a skill from the right strand, records evidence and persists it', () => {
  let now = T0;
  const store = memStore();
  const L = new LexiconLearning({ difficulty: 'scribe', store, rng: seeded(21), now: () => now });
  const c = L.next('numeral', BANK);
  assert.ok(['operations', 'number', 'algebra'].includes(L.graph.get(c.skill)!.strand), c.skill);
  const wrong = (c.answer + 1) % 4;
  const r = L.record(c, wrong, 4000);
  assert.equal(r.ok, false);
  assert.equal(r.tag, c.tags[wrong]);
  assert.ok(r.feedback);
  assert.equal(store.saved!.recent.length, 1);
  now += 1000;
  const w = L.next('hushling', BANK);
  assert.ok(['phonics', 'spelling', 'morphology', 'vocabulary'].includes(L.graph.get(w.skill)!.strand), w.skill);
  const t = L.record(w, -1);
  assert.equal(t.tag, 'timeout');
  // a fresh loop on the same store resumes the record
  const L2 = new LexiconLearning({ difficulty: 'scribe', store, rng: seeded(1), now: () => now });
  assert.equal(L2.tracker.state.recent.length, 2);
});

test('loop: help fades as mastery grows (worked example → nudge → none) and the timer tightens', () => {
  let now = T0;
  const L = new LexiconLearning({ difficulty: 'explorer', rng: seeded(4), now: () => now });
  const first = L.next('numeral', BANK);
  assert.equal(first.skill, 'math.add20');
  assert.equal(first.hintLevel, 2, 'explorer starts add20 at 0.3 → nudge');
  L.tracker.record({ skill: 'math.add20', ok: false, at: now });
  L.tracker.record({ skill: 'math.add20', ok: false, at: now + 1 });
  now += 10;
  const low = L.next('numeral', BANK);
  if (low.skill === 'math.add20') { assert.equal(low.hintLevel, 3); assert.match(low.hint[0]!, /^Watch: /); assert.notEqual(low.hint[0], `Watch: ${low.prompt}`); }
  for (let i = 0; i < 10; i++) L.tracker.record({ skill: 'math.add20', ok: true, at: now + 20 + i });
  now += 100;
  // only add20 and its unlocked neighbours are candidates; force add20 by asking until it's picked
  let secure = L.next('numeral', BANK);
  for (let i = 0; i < 20 && secure.skill !== 'math.add20'; i++) secure = L.next('numeral', BANK);
  if (secure.skill === 'math.add20') { assert.equal(secure.hintLevel, 0); assert.equal(secure.timerScale, 1); }
  assert.equal(first.timerScale, 1.3);
});

test('loop: a simulated learner climbs the maths strand over a few sessions', () => {
  let now = T0;
  const L = new LexiconLearning({ difficulty: 'explorer', rng: seeded(8), now: () => now });
  const rng = seeded(99);
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const c = L.next('numeral', BANK);
    seen.add(c.skill);
    // a learner who knows anything practised 3+ times, and guesses on the rest
    const knows = (L.tracker.peek(c.skill)?.n ?? 0) >= 3;
    const choice = knows || rng() < 0.25 ? c.answer : (c.answer + 1) % 4;
    L.record(c, choice, 3000);
    now += 20_000 + (i % 40 === 39 ? DAY_MS : 0);
  }
  assert.ok(seen.has('math.mult'), `reached multiplication: ${[...seen].join(', ')}`);
  assert.ok(seen.size >= 6);
  const s = L.summary();
  assert.ok(s.counts.secure + s.counts.mastered + s.counts.reviewing >= 4);
});
