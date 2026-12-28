import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTORS, editFilm, PRE_ROLL, type FilmReel, type ShotSize } from '../src/broadcast/courseFilm';
import { DEFAULT_TIMING, IntroTimeline } from '../src/broadcast/introPlan';

const reel: FilmReel = { tod: 'golden', shots: (['wide', 'wide', 'wide', 'medium', 'medium', 'medium', 'medium', 'tight', 'tight', 'tight'] as ShotSize[]).map((size, i) => ({ name: size + i, size, sec: 13, file: size + i + '.mp4' })) };
const dice = (s: number) => () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };

test('every edit is long enough, stays inside its shots, and shows each picture once before any comes back', () => {
  for (let s = 1; s < 400; s++) {
    const { cuts } = editFilm(reel, dice(s)); let at = 0;
    for (const c of cuts) { assert.ok(Math.abs(c.at - at) < 1e-9); at += c.hold; assert.ok(c.from >= PRE_ROLL - 1e-9 && c.from + c.hold <= c.shot.sec, `${c.from}+${c.hold}`); assert.ok(c.hold >= 3.5); }
    assert.ok(at >= 60); const first = cuts.slice(0, reel.shots.length).map((c) => c.shot.name); assert.equal(new Set(first).size, first.length);
    for (let i = 1; i < cuts.length; i++) assert.notEqual(cuts[i].shot.name, cuts[i - 1].shot.name);
  }
});
test('two races in a row have another director and another opening picture', () => {
  for (let s = 1; s < 400; s++) { const a = editFilm(reel, dice(s)), b = editFilm(reel, dice(s * 7), { director: a.director, first: a.cuts[0].shot.name }); assert.notEqual(a.director, b.director); assert.notEqual(a.cuts[0].shot.name, b.cuts[0].shot.name); }
  assert.ok(DIRECTORS.length >= 5);
});
test('the film stays on until the live shots are set, at least ten seconds, and never past its cap', () => {
  const run = (setAt: number): { live: number; beats: string[] } => { const tl = new IntroTimeline({ ...DEFAULT_TIMING, open: 5.4, track: 4.8, scenic: 5 }); const beats = ['open']; for (let t = 0; t < 200; t += 1 / 60) { const st = tl.step(1 / 60, false, t >= setAt); if (st.changed) beats.push(st.beat); if (st.beat === 'lineup') return { live: t, beats }; } return { live: -1, beats }; };
  const fast = run(0); assert.ok(fast.live >= 10 && fast.live < 10.5, String(fast.live)); assert.deepEqual(fast.beats, ['open', 'track', 'lineup']);
  const slow = run(22); assert.ok(slow.live >= 22 && slow.live <= 27.1, String(slow.live)); assert.ok(slow.beats.includes('scenic'));
  const never = run(1e9); assert.ok(never.live > 30 && never.live < 48, String(never.live));
});
