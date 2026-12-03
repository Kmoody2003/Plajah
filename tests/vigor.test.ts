import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_COURSE, BODY_TOPICS, HOSTS, NOT_ADVICE, herbCard, linesFor, mineralCard, newsLines, recipeCard } from '../services/vigor/content';
import { EXERCISES, repDepth } from '../services/vigor/exercises';
import { F, FRAME_SIZE, MOCAP, sampleClip } from '../services/vigor/mocap';
import { pickHeadlines } from '../services/vigor/news';
import { BLOCK_SEC, CLASSES, buildBlock, positionAt, vigorEpg } from '../services/vigor/schedule';
import { COURSE_MODULE } from '../data/practice/courses/med-g912';
import { LOOK_BY_ID } from '../playkit/avatar/wardrobe/catalog';
import { BOTANICAL_HERBS } from '../data/holisticHealthData';

/** every half hour of one week, in local time */
const WEEK = Array.from({ length: 7 * 48 }, (_, i) => new Date(2026, 11, 6, 0, i * 30).getTime());

test('every block of a week fills exactly 30 minutes with no gaps', () => {
  for (const ms of WEEK) {
    const b = buildBlock(ms);
    let at = 0;
    for (const s of b.segments) {
      assert.equal(s.start, at, `${b.plan.id} ${s.kind} starts at ${s.start}, expected ${at}`);
      assert.ok(s.dur > 0, `${s.kind} has no length`);
      at += s.dur;
    }
    assert.equal(at, BLOCK_SEC);
  }
});

test('a class opens the block, then the magazine', () => {
  for (const ms of WEEK) {
    const { segments } = buildBlock(ms);
    assert.equal(segments[0].kind, 'welcome');
    const firstMag = segments.findIndex((s) => s.phase === 'magazine');
    assert.ok(segments.slice(firstMag).every((s) => s.phase === 'magazine'));
    for (const kind of ['body', 'herb', 'news']) assert.ok(segments.some((s) => s.kind === kind), `${new Date(ms)} has no ${kind}`);
  }
});

test('the same clock gives the same programme', () => {
  const ms = new Date(2026, 11, 7, 18, 30).getTime();
  const strip = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof RegExp ? x.source : x));
  assert.equal(strip(buildBlock(ms)), strip(buildBlock(ms + 29 * 60_000)));
  assert.equal(positionAt(ms + 60_000).index, positionAt(ms + 60_000).index);
});

test('position lands inside its segment, from the first second to the last', () => {
  const start = new Date(2026, 11, 8, 7, 0).getTime();
  for (let sec = 0; sec < BLOCK_SEC; sec += 7) {
    const p = positionAt(start + sec * 1000);
    assert.ok(p.t >= 0 && p.t < p.segment.dur, `second ${sec}`);
  }
});

test('mornings are gentle: no jumping and Foundations level', () => {
  for (const ms of WEEK.filter((m) => new Date(m).getHours() < 9)) {
    const b = buildBlock(ms);
    assert.equal(b.level, 'Foundations');
    assert.ok(!b.segments.some((s) => s.exercise === 'jacks'));
  }
});

test('every class uses known exercises, and each hard one has an easier option that is not hard itself', () => {
  for (const c of Object.values(CLASSES)) for (const id of [...c.warmup, ...c.main, ...c.cooldown]) assert.ok(EXERCISES[id], id);
  for (const e of Object.values(EXERCISES)) if (e.easier) assert.ok(EXERCISES[e.easier] && !EXERCISES[e.easier].easier, e.id);
});

test('counted sets last a whole number of reps', () => {
  for (const ms of WEEK) for (const s of buildBlock(ms).segments) {
    if (s.kind !== 'work' || !s.reps) continue;
    assert.ok(Math.abs(s.dur - s.reps * EXERCISES[s.exercise!].tempo) <= 0.5, `${s.exercise}`);
  }
});

test('a rep starts and ends at the top and reaches full depth', () => {
  assert.equal(repDepth(0), 0);
  assert.equal(repDepth(0.5), 1);
  assert.equal(repDepth(0.99), 0);
});

test('every line starts inside its segment and has a real host', () => {
  for (const ms of WEEK.slice(0, 96)) {
    const b = buildBlock(ms);
    for (const s of b.segments) for (const l of linesFor(s, b)) {
      assert.ok(l.at >= 0 && l.at < s.dur, `${s.kind}: "${l.text}" at ${l.at} of ${s.dur}`);
      assert.ok(HOSTS[l.who]);
      assert.ok(!/undefined|\[object/.test(l.text), l.text);
    }
  }
});

test('each host wears a look that exists in the Character Designer', () => {
  for (const h of Object.values(HOSTS)) assert.ok(LOOK_BY_ID.has(h.look), h.look);
});

test('herb cards keep every contraindication and interaction, unclipped', () => {
  BOTANICAL_HERBS.forEach((h, i) => {
    const caution = herbCard(i).caution!;
    for (const c of [...h.safetyAndInteractions.contraindications, ...h.safetyAndInteractions.potentialInteractions]) assert.ok(caution.includes(c), `${h.name}: ${c}`);
  });
  assert.ok(mineralCard(99).title && recipeCard(99).title);
});

test('body segments point at real lessons that have a question', () => {
  assert.equal(COURSE_MODULE.curriculum.id, BODY_COURSE);
  const lessons = COURSE_MODULE.curriculum.tracks.flatMap((t) => t.lessons.map((l) => l.id));
  for (const t of BODY_TOPICS) {
    assert.ok(lessons.includes(t.lessonId), t.lessonId);
    assert.ok(COURSE_MODULE.bank.questions.some((q) => q.lessonId === t.lessonId && q.kind === 'mcq'), t.lessonId);
  }
});

test('headlines: stale and undated ones are dropped and sources take turns', () => {
  const now = Date.UTC(2026, 11, 3);
  const h = (source: string, daysAgo: number, title = `${source} ${daysAgo}`) => ({ source, title, date: now - daysAgo * 86400_000, url: '' });
  const got = pickHeadlines([[h('CDC', 2), h('CDC', 1), h('CDC', 200)], [h('WHO', 3), { ...h('WHO', 1), date: 0 }]], now, 4);
  assert.deepEqual(got.map((x) => x.title), ['CDC 1', 'WHO 3', 'CDC 2']);
});

test('the timetable lists consecutive half hours', () => {
  const list = vigorEpg(new Date(2026, 11, 7, 18, 10).getTime(), 4);
  list.slice(1).forEach((e, i) => assert.equal(e.start, list[i].end));
});

test('headlines are read word for word with their source, inside the news segment', () => {
  const lines = newsLines(Array.from({ length: 6 }, (_, i) => ({ source: 'CDC', title: `Title ${i}` })));
  assert.equal(lines.length, 4);
  assert.equal(lines[0].text, 'From CDC: Title 0');
  const news = buildBlock(new Date(2026, 11, 7, 18, 0).getTime()).segments.find((x) => x.kind === 'news')!;
  assert.ok(lines.every((l) => l.at < news.dur));
});

test('neighbouring half hours are different classes, and hosts never read a cut-off sentence', () => {
  for (let i = 1; i < WEEK.length; i++) assert.notEqual(buildBlock(WEEK[i]).plan.id, buildBlock(WEEK[i - 1]).plan.id, new Date(WEEK[i]).toString());
  for (const ms of WEEK.slice(0, 96)) { const b = buildBlock(ms); for (const seg of b.segments) for (const l of linesFor(seg, b)) assert.ok(!l.text.includes('…'), l.text); }
});

test('recorded clips are well formed and loop without a jump', () => {
  assert.ok(MOCAP.squat && MOCAP.jacks);
  for (const [id, clip] of Object.entries(MOCAP)) {
    let last = sampleClip(clip!, 0);
    for (let i = 1; i <= 200; i++) {
      const f = sampleClip(clip!, i / 100);
      assert.equal(f.length, FRAME_SIZE);
      assert.ok(f.every(Number.isFinite), `${id} at ${i}`);
      assert.ok(Math.hypot(...f.map((x, j) => x - last[j])) < 0.9, `${id} jumps at ${i / 100}`);
      last = f;
    }
  }
});

test('the recorded squat lowers the hips to about parallel with both feet planted', () => {
  const top = sampleClip(MOCAP.squat!, 0), bottom = sampleClip(MOCAP.squat!, 0.5);
  const drop = top[F.hip + 1] - bottom[F.hip + 1];
  assert.ok(drop > 0.25 && drop < 0.45, `drop ${drop}`);
  for (const i of [F.lAnkle, F.lAnkle + 1, F.rAnkle, F.rAnkle + 1]) assert.ok(Math.abs(top[i] - bottom[i]) < 1e-6);
});

test('the recorded jack opens feet and raises arms half way through', () => {
  const closed = sampleClip(MOCAP.jacks!, 0), open = sampleClip(MOCAP.jacks!, 0.5);
  const spread = (f: number[]) => f[F.lAnkle] - f[F.rAnkle];
  assert.ok(spread(open) > spread(closed) * 2.5);
  assert.ok(closed[F.lUpperArm + 1] < -0.7 && open[F.lUpperArm + 1] > 0.3);
});

test('viewers are told it is a test and to check with a doctor', () => {
  assert.match(NOT_ADVICE, /test/i);
  assert.match(NOT_ADVICE, /doctor/i);
  const b = buildBlock(new Date(2026, 11, 7, 18, 0).getTime());
  assert.ok(linesFor(b.segments[0], b).some((l) => /test/i.test(l.text) && /doctor/i.test(l.text)));
});

