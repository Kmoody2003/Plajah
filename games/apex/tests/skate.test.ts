import test from 'node:test';
import assert from 'node:assert/strict';
import { heightAt, makePark } from '../src/skate/park';
import { Skater, type SkateInput } from '../src/skate/skate';

const DT = 1 / 60;
const none: SkateInput = { push: false, brake: false, left: false, right: false, ollie: false, flip: false, grab: false, grind: false };
const big = makePark('t', 'Test Park', 'large', 'seed-1');

test('the park: a flat slab, quarter pipes rising to their coping at both ends, a funbox, a bowl below the floor', () => {
  assert.equal(heightAt(big, 0, 10), 0);
  const qp = big.els.find((e) => e.k === 'qp' && e.dir === 1)!;
  if (qp.k !== 'qp') throw new Error();
  assert.ok(heightAt(big, qp.x + 1, 0) > 0 && heightAt(big, qp.x + 1, 0) < heightAt(big, qp.x + 2.4, 0), 'the transition rises');
  assert.ok(Math.abs(heightAt(big, qp.x + 3.2, 0) - qp.h) < 0.05, 'the deck at coping height');
  assert.ok(heightAt(big, 0, 0) > 0.5, 'the funbox top');
  const bowl = big.els.find((e) => e.k === 'bowl')!; if (bowl.k !== 'bowl') throw new Error();
  assert.ok(heightAt(big, bowl.x, bowl.z) < -1.5, 'the bowl floor');
  assert.ok(big.grinds.some((g) => g.name === 'handrail') && big.grinds.some((g) => g.kind === 'coping') && big.lips.length > 2);
});

/** roll toward +x at a speed from a spot on the flat */
function roller(speed: number, x = 6, z = 0): Skater { const s = new Skater(big); s.x = x; s.z = z; s.y = heightAt(big, x, z); s.ux = 1; s.uz = 0; s.s = speed; s.face = Math.PI / 2; return s; }

test('a quarter pipe: roll in fast and the coping launches you straight up and back into the ramp; roll in slow and you come back down fakie', () => {
  const fast = roller(9), seen = new Set<string>();
  let peak = 0;
  for (let t = 0; t < 4; t += DT) { for (const e of fast.step(DT, none)) seen.add(e.kind); peak = Math.max(peak, fast.y); }
  assert.ok(seen.has('air'), 'airborne off the coping');
  assert.ok(peak > 2.3 + 0.8, `air above the coping: peak ${peak.toFixed(2)} m`);
  assert.ok(!seen.has('bail'), 'and back down into the transition cleanly');
  const slow = roller(5, 17);
  for (let t = 0; t < 4; t += DT) slow.step(DT, none);
  assert.ok(slow.ux < 0, 'rolled back down the other way');
});

test('ollie: a longer crouch pops higher; a kickflip with enough air lands for points, one started too low bails', () => {
  const pop = (hold: number): number => { const s = roller(4, -4, 10); let peak = 0; for (let t = 0; t < hold; t += DT) s.step(DT, { ...none, ollie: true }); s.step(DT, none); for (let t = 0; t < 1.5; t += DT) { s.step(DT, none); peak = Math.max(peak, s.y); } return peak; };
  assert.ok(pop(0.5) > pop(0.05) + 0.1, `crouched pop ${pop(0.5).toFixed(2)} vs quick ${pop(0.05).toFixed(2)}`);
  // a clean kickflip off a full pop
  let s = roller(4, -4, 10); for (let t = 0; t < 0.45; t += DT) s.step(DT, { ...none, ollie: true });
  const ev: string[] = [];
  let flipped = false;
  for (let t = 0; t < 2; t += DT) { const go = s.mode === 'air' && !flipped; if (go) flipped = true; for (const e of s.step(DT, { ...none, flip: go })) ev.push(e.kind === 'trick' ? e.name : e.kind); }
  assert.ok(ev.includes('Kickflip') && ev.includes('land') && !ev.includes('bail'), ev.join(','));
  // a 360 flip started just before touching down bails
  s = roller(4, -4, 10); s.step(DT, { ...none, ollie: true }); s.step(DT, none);
  const ev2: string[] = [];
  for (let t = 0; t < 2; t += DT) { const late = s.mode === 'air' && s.vy < -1.5 && s.y < 0.25; for (const e of s.step(DT, { ...none, push: late, flip: late })) ev2.push(e.kind); }
  assert.ok(ev2.includes('bail'), ev2.join(','));
});

test('grinds: jump onto the flat bar with the grind button and you lock on, slide it and score; a combo multiplies', () => {
  const bar = big.grinds.find((g) => g.name === 'flat bar')!;
  const s = new Skater(big); s.x = bar.a[0] + 1; s.z = bar.a[2] - 0.3; s.y = 0; s.ux = 1; s.uz = 0; s.s = 6; s.face = Math.PI / 2;
  for (let t = 0; t < 0.3; t += DT) s.step(DT, { ...none, ollie: true });
  const ev: { kind: string; name?: string; combo?: number; tricks?: number }[] = [];
  for (let t = 0; t < 4; t += DT) for (const e of s.step(DT, { ...none, grind: s.mode === 'air', left: s.balance > 0.3, right: s.balance < -0.3 })) ev.push(e as { kind: string });
  const g = ev.find((e) => e.kind === 'grind');
  assert.ok(g, `locked onto a rail: ${ev.map((e) => e.kind).join(',')}`);
  const land = ev.find((e) => e.kind === 'land');
  assert.ok(land && (land.combo ?? 0) > 100, `combo cashed in: ${JSON.stringify(land)}`);
});

test('a manual balanced with forward/back holds; left alone it tips over and bails', () => {
  const run = (assist: boolean): string[] => {
    const s = roller(5, -4, -8); const ev: string[] = [];
    for (const e of s.step(DT, { ...none, grind: true })) ev.push(e.kind);
    for (let t = 0; t < 4; t += DT) for (const e of s.step(DT, { ...none, push: assist && s.balance > 0.2, brake: assist && s.balance < -0.2 })) ev.push(e.kind === 'trick' ? e.name! : e.kind);
    return ev;
  };
  const held = run(true);
  assert.ok(held.includes('manual') && !held.includes('bail'), `held: ${held.join(',')}`);
  assert.ok(run(false).includes('bail'), run(false).join(','));
});
