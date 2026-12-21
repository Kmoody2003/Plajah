/* Kith Party online: every device must end up with the same match. Real Kith engines, 2–4 players, a simulated lossy network
 * (packets 3–9 frames late, out of order, 12% dropped), and the confirmed-frame checksums compared across all devices. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rollback } from '../components/kithParty/net/rollback';
import { partyGame, kombatGame, tennisGame, type KithMatchConfig } from '../components/kithParty/net/kithGames';

function lcg(seed: number) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; }; }

function run<S, I>(make: (local: number, send: (p: string) => void) => Rollback<S, I>, players: number, frames: number, input: (seat: number, f: number, r: () => number) => I, loss = 0.12) {
  let t = 0;
  const net = lcg(99);
  const queue: { at: number; to: number; d: string }[] = [];
  const rbs: Rollback<S, I>[] = [];
  for (let k = 0; k < players; k++) {
    rbs.push(make(k, (d: string) => {
      for (let j = 0; j < players; j++) if (j !== k && (d.startsWith('{"t":"r"') || net() > loss)) queue.push({ at: t + 3 + Math.floor(net() * 7), to: j, d });
    }));
  }
  const rng = Array.from({ length: players }, (_, k) => lcg(1000 + k));
  for (let f = 0; f < frames; f++) {
    t++;
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= t) { const p = queue.splice(i, 1)[0]; rbs[p.to].receive(p.d); }
    rbs.forEach((rb, k) => rb.step(1 / 60, () => input(k, rb.frame, rng[k])));
  }
  /* a few clean seconds so every input is confirmed */
  for (let f = 0; f < 240; f++) {
    t++;
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].at <= t) { const p = queue.splice(i, 1)[0]; rbs[p.to].receive(p.d); }
    rbs.forEach(rb => rb.step(1 / 60, () => input(0, -1, () => 0)));
  }
  return rbs;
}
function agree<S, I>(rbs: Rollback<S, I>[]) {
  const base = rbs[0].checksums();
  let common = 0, latest = 0;
  for (const rb of rbs.slice(1)) for (const [f, h] of rb.checksums()) { if (!base.has(f)) continue; common++; latest = Math.max(latest, f); assert.equal(h, base.get(f), `checksum differs at frame ${f}`); }
  /* the comparison reaches the end of the run, not just its start */
  const end = Math.min(...rbs.map(rb => rb.frame));
  assert.ok(latest >= end - 90, `last common checksum ${latest}, devices at ${rbs.map(rb => rb.frame)}`);
  return common;
}

const racing = (seat: number, f: number, r: () => number) => {
  if (f < 0) return { x: 0, y: -1, action: false, lanes: [false, false, false, false], item: false, special: false };
  const v = r();
  return { x: v < 0.3 ? -1 : v > 0.7 ? 1 : (v - 0.5), y: r() < 0.9 ? -1 : 1, action: r() < 0.2, lanes: [r() < .1, r() < .1, r() < .1, r() < .1], item: r() < 0.03, special: r() < 0.01, taps: r() < 0.05 ? [Math.floor(r() * 4)] : undefined };
};

test('kith racing: 4 players over a lossy network stay in step', () => {
  const c: KithMatchConfig = { game: 'circuit', characters: ['rello', 'chora', 'moki', 'zippi'], seed: 4242, delay: 2, course: 'crestfall-gardens' };
  const rbs = run((k, send) => new Rollback(partyGame(c, k, send)), 4, 1500, racing);
  const n = agree(rbs);
  assert.ok(n >= 60, `compared ${n} checksums`);
  for (const rb of rbs) assert.equal(rb.stats.desyncs, 0);
  assert.ok(rbs[0].state.players.some(p => p.progress > 0.05), 'the race actually moved');
  assert.ok(rbs.some(rb => rb.stats.rolled > 0), 'rollbacks happened');
});

test('crystal scramble and beat garden: 2 players stay in step', () => {
  for (const game of ['crystals', 'rhythm'] as const) {
    const c: KithMatchConfig = { game, characters: ['rello', 'nori'], seed: 7, delay: 2 };
    const rbs = run((k, send) => new Rollback(partyGame(c, k, send)), 2, 900, racing);
    assert.ok(agree(rbs) >= 20, game);
    }
});

test('kart kombat: 3 players stay in step', () => {
  const c: KithMatchConfig = { game: 'kombat', characters: ['rello', 'chora', 'pippa'], seed: 31, delay: 2 };
  const rbs = run((k, send) => new Rollback(kombatGame(c, k, send)), 3, 1500, (s, f, r) => f < 0 ? { x: 0, y: 0, action: false, item: false, special: false } : { x: r() * 2 - 1, y: r() < 0.85 ? -1 : 0.5, action: r() < 0.15, item: r() < 0.05, special: r() < 0.02 });
  assert.ok(agree(rbs) >= 30);
});

test('kith tennis: 2 players stay in step', () => {
  const c: KithMatchConfig = { game: 'tennis', characters: ['rello', 'chora'], seed: 5, delay: 2, tennisFormat: 'quick' };
  const rbs = run((k, send) => new Rollback(tennisGame(c, k, send)), 2, 1800, (s, f, r) => f < 0 ? { x: 0, y: 0, topspin: false, slice: false, special: false } : { x: r() * 2 - 1, y: r() * 2 - 1, topspin: r() < 0.2, slice: r() < 0.1, special: r() < 0.01, lob: r() < 0.05 });
  assert.ok(agree(rbs) >= 30);
});
