import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TIMING, IntroTimeline, introSeen, lineupSec, markIntroSeen } from '../src/broadcast/introPlan';
import { RACE_DAY_ANCHOR, introLines, radioHost, speakableName, type IntroFacts } from '../src/broadcast/introScript';
import { cleanDriverName, resolveDriverName } from '../src/broadcast/driverName';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
/** runs a timeline at 60 fps; `readyAt` = seconds until the race is ready; returns the beats in order and when it finished */
function run(tl: IntroTimeline, readyAt: number, maxSec = 120): { beats: string[]; doneAt: number; handoffAt: number } {
  const beats: string[] = []; let t = 0, handoffAt = -1;
  while (t < maxSec) {
    const st = tl.step(1 / 60, t >= readyAt);
    t += 1 / 60;
    if (st.changed && st.phase !== 'done') { beats.push(st.beat); if (st.beat === 'garage') handoffAt = t; }
    if (st.phase === 'done') return { beats, doneAt: t, handoffAt };
  }
  return { beats, doneAt: -1, handoffAt };
}

const STORY = DEFAULT_TIMING.open + DEFAULT_TIMING.track + DEFAULT_TIMING.lineup + DEFAULT_TIMING.hero;

test('a race that is ready at once still gets the whole story (circuit, field, player car), then the full hand-off', () => {
  const r = run(new IntroTimeline(), 0);
  assert.deepEqual(r.beats.slice(0, 4), ['track', 'lineup', 'hero', 'garage']);   // 'open' is on air from the start
  assert.ok(Math.abs(r.handoffAt - STORY) < 0.1, `hand-off at ${r.handoffAt}`);
  assert.deepEqual(r.beats.slice(-3), ['garage', 'sky', 'clouds']);
  const handoff = DEFAULT_TIMING.garageSec + DEFAULT_TIMING.skySec + DEFAULT_TIMING.cloudMinSec;
  assert.ok(Math.abs(r.doneAt - r.handoffAt - handoff) < 0.1, 'garage, sky and clouds play in full');
});

test('a slow load stretches the show with filler shots, up to the cap', () => {
  const r = run(new IntroTimeline(), 25);
  assert.ok(r.beats.includes('filler'));
  assert.ok(r.handoffAt >= 25 && r.handoffAt <= 25 + DEFAULT_TIMING.filler + 0.1, `hand-off at ${r.handoffAt}`);
  const capped = run(new IntroTimeline(), 1e9, 200);
  assert.ok(Math.abs(capped.handoffAt - DEFAULT_TIMING.capSec) < 0.05, 'never past the cap');
  // ...and the clouds hold (fully covered) until ready, at most cloudHoldCapSec
  const c = capped.doneAt - capped.handoffAt - DEFAULT_TIMING.garageSec - DEFAULT_TIMING.skySec;
  assert.ok(Math.abs(c - DEFAULT_TIMING.cloudHoldCapSec) < 0.1, `clouds held ${c}`);
});

test('ready mid-filler: cuts once the filler shot has been on air long enough', () => {
  const at = STORY + 0.4;
  const r = run(new IntroTimeline(), at);
  assert.ok(r.handoffAt >= at && r.handoffAt < STORY + 0.1 + DEFAULT_TIMING.minShotSec, `hand-off at ${r.handoffAt}`);
});

test('skip only after the first viewing, and never skips the hand-off', () => {
  const fresh = new IntroTimeline();
  assert.equal(fresh.skip(), false);
  const seen = new IntroTimeline(DEFAULT_TIMING, true);
  seen.step(0.5, false);
  assert.equal(seen.skip(), true);
  assert.equal(seen.state.beat, 'garage');
  assert.equal(seen.skip(), false, 'the hand-off cannot be skipped');
  const store = mem();
  assert.equal(introSeen('circuit', store), false);
  markIntroSeen('circuit', store);
  assert.equal(introSeen('circuit', store), true);
  assert.equal(introSeen('festival', store), false, 'each format counts on its own');
});

test('the lineup shot scales with the field', () => {
  assert.equal(lineupSec(2), 6);
  assert.equal(lineupSec(12), 12);
});

const facts = (name: string, format: IntroFacts['format'] = 'circuit'): IntroFacts => ({
  format, circuit: 'Ironport Grand Circuit', tag: 'CITY CIRCUIT', facts: ['4.2 km  ·  13 corners  ·  clockwise', 'Riverside straight into the RenCen hairpin'], laps: 3,
  grid: [{ name: 'L. Vance', car: 'Kestrel GT', isPlayer: false }, { name, car: 'Aurelia S', isPlayer: true }],
  player: { name, car: 'Aurelia S', slot: 2, carNumber: 27 }, weather: 'light rain',
});

test('names: shown always, said only when a voice can say them', () => {
  assert.ok(speakableName('Kenne'));
  assert.ok(speakableName('María José'));
  assert.ok(speakableName("D'Angelo Moody"));
  assert.ok(!speakableName('xX_N0sc0pe_Xx'));
  assert.ok(!speakableName('KRZYSZTOF'));
  assert.ok(!speakableName('Brrrt'));
  assert.ok(!speakableName('A'));
  const hero = introLines(facts('xX_N0sc0pe_Xx'), RACE_DAY_ANCHOR, 0).hero[0];
  assert.match(hero.caption, /xX_N0sc0pe_Xx/);
  assert.doesNotMatch(hero.spoken, /N0sc0pe/);
  assert.match(hero.spoken, /our driver in car 27/);
  const ok = introLines(facts('Kenne'), RACE_DAY_ANCHOR, 1).hero[0];
  assert.match(ok.spoken, /Kenne/);
});

test('scripts use only the facts the race has', () => {
  const f = facts('Kenne');
  for (const seed of [0, 1, 2, 3]) {
    for (const ls of Object.values(introLines({ ...f, weather: null }, RACE_DAY_ANCHOR, seed))) for (const l of ls) {
      assert.doesNotMatch(l.caption, /\{|\}/, 'no unfilled template');
      assert.doesNotMatch(l.caption, /Conditions at/, 'no weather line without weather');
    }
  }
  const radio = radioHost({ stageName: 'Mari Vega', personality: { catchphrases: ['Coffee optional, joy mandatory.'] }, show: { name: 'Morning Drive' } });
  assert.equal(radio.kind, 'radio');
  const open = introLines(facts('Kenne', 'festival'), radio, 0).open[0];
  assert.match(open.caption, /Plajah FM/);
  assert.ok(RACE_DAY_ANCHOR.proposal, 'the anchor stays marked as a proposal until approved');
});

test('driver name: chosen, else Plajah, else Driver; cleaned', () => {
  assert.deepEqual(resolveDriverName('  Speedy   K ', 'Kenne M'), { name: 'Speedy K', source: 'chosen' });
  assert.deepEqual(resolveDriverName('', 'Kenne M'), { name: 'Kenne M', source: 'plajah' });
  assert.deepEqual(resolveDriverName(null, null), { name: 'Driver', source: 'default' });
  assert.equal(cleanDriverName('<script>x</script>'), 'scriptxscript');
  assert.equal(cleanDriverName('a'), null);
  assert.equal(cleanDriverName('x'.repeat(40))?.length, 20);
});
