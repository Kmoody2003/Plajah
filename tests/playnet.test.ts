import test from 'node:test';
import assert from 'node:assert/strict';
import { RelayRoom, type Peer } from '../services/realtime/room';
import { decodeBinaryFrame, encodeClientState2, SEAT_FULL, SEAT_GONE } from '../services/realtime/binaryCodec';
import { NET_PROFILES } from '../services/realtime/profiles';
import { OpenWorldReferee } from '../services/realtime/referee';
import { PositionHistory, rayCapsule } from '../services/realtime/lagComp';
import { Guard, type Suspicion } from '../services/realtime/guard';
import { RemoteMotion } from '../playkit/net/remoteMotion';
import { REALTIME_GAMES, type RealtimeGameDef } from '../services/realtime/games';

const base: RealtimeGameDef = {
  id: 't', title: 't', tickHz: 20, minPlayers: 1, maxPlayers: 200, countdownMs: 0, reconnectGraceMs: 5000, interestRadius: 0,
  maxStateBytes: 600, dropIn: true, net: NET_PROFILES.mmo, referee: () => new OpenWorldReferee(),
};
function rig(def: RealtimeGameDef, v2 = true) {
  let now = 1_000_000; const sus: Suspicion[] = [];
  const room = new RelayRoom({ id: 'r', def, min: 1, rated: false, now: () => now, onResult() {}, onSuspicion: s => sus.push(s) });
  const add = (seat: number, asV2 = v2) => {
    const json: any[] = [], frames: any[] = []; let bytes = 0;
    const peer: Peer = { send: m => json.push(m), sendBinary: b => { bytes += b.length; frames.push(decodeBinaryFrame(b)); }, close() {}, v2: asV2 };
    const j = room.join({ k: 'join', room: 'r', game: 't', uid: `u${seat}`, seat, name: `P${seat}`, min: 1, rated: false, iat: now, exp: now + 1e6 }, peer);
    assert.ok(j.ok);
    return { peer, json, frames, bytes: () => bytes, put: (s: any, at = now) => room.message(seat, peer, { t: 'state', s, at }), say: (m: any) => room.message(seat, peer, m), last: () => frames[frames.length - 1] };
  };
  return { room, add, sus, tick: (ms = 50) => { now += ms; room.tick(); }, now: () => now };
}

test('frames: only changed fields are sent after the first, and they carry the time they were true', () => {
  const r = rig({ ...base, net: NET_PROFILES.racer }), a = r.add(0), b = r.add(1);
  a.put({ x: 1, z: 2, car: 'kestrel' }); r.tick();
  let e = b.last().seats[0];
  assert.equal(e.flags & SEAT_FULL, SEAT_FULL); assert.deepEqual({ ...e.state }, { x: 1, z: 2, car: 'kestrel' });
  a.put({ x: 1.5, z: 2, car: 'kestrel' }, r.now() - 30); r.tick();
  e = b.last().seats[0];
  assert.equal(e.flags, 0); assert.deepEqual({ ...e.state }, { x: 1.5 });
  assert.equal(e.at, r.now() - 80);
});

test('frames: older clients in the same room still get whole states', () => {
  const r = rig({ ...base, net: NET_PROFILES.racer }), a = r.add(0), old = r.add(1, false);
  a.put({ x: 1, z: 2 }); r.tick(); a.put({ x: 3, z: 2 }); r.tick();
  assert.equal(old.last().kind, 'tick'); assert.deepEqual({ ...old.last().states[0] }, { seat: 0, x: 3, z: 2 });
});

test('client frame round trip', () => {
  const f: any = decodeBinaryFrame(encodeClientState2({ x: 12.345, brake: true, car: 'k' }, 1_700_000_000_123, 77));
  assert.equal(f.kind, 'state2'); assert.equal(f.at, 1_700_000_000_123); assert.equal(f.ack, 77);
  assert.ok(Math.abs(f.state.x - 12.345) < 0.002); assert.equal(f.state.brake, true); assert.equal(f.state.car, 'k');
});

test('crowds: joining never leaves far players frozen, and leaving range is announced once', () => {
  const r = rig(base), far = r.add(1), near = r.add(2);
  far.put({ x: 900, z: 0 }); near.put({ x: 10, z: 0 }); r.tick();
  const me = r.add(0);
  assert.deepEqual(me.json.find(m => m.t === 'welcome').states, []);
  me.put({ x: 0, z: 0 }); r.tick();
  assert.deepEqual(me.last().seats.map((s: any) => s.seat), [2]);
  near.put({ x: 700, z: 0 }); r.tick();
  assert.deepEqual(me.last().seats.map((s: any) => [s.seat, s.flags]), [[2, SEAT_GONE]]);
  const n = me.frames.length; r.tick(); assert.equal(me.frames.length, n);
  near.put({ x: 5, z: 0 }); r.tick();
  assert.equal(me.last().seats[0].flags, SEAT_FULL);
});

test('crowds: the byte budget holds and nobody is starved', () => {
  const def = { ...base, net: { ...NET_PROFILES.mmo, bytesPerSec: 6000 } };
  const r = rig(def), me = r.add(0), others = Array.from({ length: 80 }, (_, i) => r.add(i + 1));
  for (let k = 0; k < 200; k++) { me.put({ x: 0, z: 0 }); others.forEach((o, i) => o.put({ x: 20 + i + k * 0.01, z: i % 9, vx: k, vz: i, yaw: k / 9 })); r.tick(); }
  assert.ok(me.bytes() / 10 < 6000 * 1.35, `${me.bytes() / 10} B/s`);
  const last = new Map<number, number>(); me.frames.forEach((f, i) => f.seats.forEach((s: any) => last.set(s.seat, i)));
  assert.equal(last.size, 80); assert.ok(Math.min(...last.values()) > me.frames.length - 60);
});

test('slow connection: updates are thinned, not queued', () => {
  const r = rig({ ...base, net: NET_PROFILES.racer }), a = r.add(0), slow = r.add(1);
  const run = (n: number, lag: number) => { const f0 = slow.frames.length; for (let k = 0; k < n; k++) { a.put({ x: k }); r.tick(); const f = slow.frames[slow.frames.length - 1 - lag]; if (f) slow.say({ t: 'state', s: { x: 0 }, at: r.now(), ack: f.n }); } return slow.frames.length - f0; };
  assert.equal(run(20, 0), 20);
  assert.ok(run(60, 12) < 40);
});

const combat = { radius: 0.4, height: 1.8, maxHp: 100, maxRewindMs: 450, respawnMs: 1000, weapons: { rifle: { damage: 40, headshot: 100, range: 100, cooldownMs: 100 } } };
test('hits: judged where the shooter saw the target, not where it is now', () => {
  const r = rig({ ...base, net: NET_PROFILES.shooter, combat }), a = r.add(0), b = r.add(1);
  for (let k = 0; k <= 10; k++) { a.put({ x: 0, y: 0, z: 0 }); b.put({ x: k * 0.5, y: 0, z: 20 }); r.tick(); }
  const seen = r.now() - 250;                                       // target was at x=2.5 then, 5 by now
  a.say({ t: 'shot', w: 'rifle', ox: 0, oy: 1.2, oz: 0, dx: 2.75, dy: 0, dz: 20, at: seen });
  assert.equal(b.json.filter(m => m.t === 'hit').length, 1); assert.equal(b.json.find(m => m.t === 'hit').hp, 60);
  r.tick(200);
  a.say({ t: 'shot', w: 'rifle', ox: 0, oy: 1.2, oz: 0, dx: 2.75, dy: 0, dz: 20, at: r.now() });
  assert.equal(b.json.filter(m => m.t === 'hit').length, 1);
});
test('hits: down, no moving while down, back with full health; rate and muzzle position are enforced', () => {
  const r = rig({ ...base, net: NET_PROFILES.shooter, combat }), a = r.add(0), b = r.add(1);
  a.put({ x: 0, y: 0, z: 0 }); b.put({ x: 0, y: 0, z: 10 }); r.tick();
  const fire = (o = {}) => a.say({ t: 'shot', w: 'rifle', ox: 0, oy: 1.0, oz: 0, dx: 0, dy: 0, dz: 1, at: r.now(), ...o });
  fire({ ox: 8 }); assert.equal(b.json.filter(m => m.t === 'shot').length, 0);
  r.tick(400);
  for (let i = 0; i < 20; i++) fire();
  assert.equal(b.json.filter(m => m.t === 'hit').length, 3); assert.ok(b.json.some(m => m.t === 'down'));
  assert.ok(r.sus.some(s => s.kind === 'fire-rate'));
  r.tick(1100); assert.equal(b.json.find(m => m.t === 'up').hp, 100);
});
test('rays: capsule hit and miss', () => {
  const ray = { ox: 0, oy: 1, oz: 0, dx: 0, dy: 0, dz: 1 };
  assert.ok(Math.abs(rayCapsule(ray, { x: 0, y: 0, z: 10 }, 0.4, 1.8)!.dist - 9.6) < 1e-6);
  assert.equal(rayCapsule(ray, { x: 0.5, y: 0, z: 10 }, 0.4, 1.8), null);
  assert.equal(rayCapsule(ray, { x: 0, y: 0, z: -10 }, 0.4, 1.8), null);
  const h = new PositionHistory(); h.record(1, { at: 0, x: 0, y: 0, z: 0 }); h.record(1, { at: 100, x: 10, y: 0, z: 0 });
  assert.equal(h.at(1, 50)!.x, 5);
});

test('guard: a stall then a burst is fine, a speed hack and a teleport are not', () => {
  const g = new Guard({ maxSpeedMps: 10, maxFallMps: 30 }, () => {});
  g.move(0, 0, 0, 0, 0);
  for (let t = 50; t <= 1000; t += 50) assert.equal(g.move(0, t / 100, 0, 0, t), null);
  for (let k = 1; k <= 16; k++) assert.equal(g.move(0, 10 + k * 0.5, 0, 0, 1800), null, 'burst after a 0.8 s stall');
  assert.ok(g.move(0, 200, 0, 0, 1850));
  let refused = 0, x = 18; for (let t = 1900; t < 5000; t += 50) { const back = g.move(0, x += 1, 0, 0, t); if (back) { refused++; x = back.x; } }
  assert.ok(refused > 10);
});

test('motion: racers are drawn where they are now; a correction never pops', () => {
  const m = new RemoteMotion(NET_PROFILES.racer.motion), car = (t: number) => ({ at: t, x: Math.sin(t / 4000) * 200, y: 0, z: Math.cos(t / 4000) * 200, vx: Math.cos(t / 4000) * 50, vz: -Math.sin(t / 4000) * 50, yaw: t / 4000 + Math.PI / 2 });
  let worst = 0, step = 0, px = NaN, pz = 0;
  for (let t = 0; t < 3000; t += 8) {
    if (t % 32 === 0 && t >= 120) m.push(car(t - 120), t);
    if (t < 400) { m.sample(t); continue; }
    const p = m.sample(t), c = car(t); worst = Math.max(worst, Math.hypot(p.x - c.x, p.z - c.z));
    if (!Number.isNaN(px)) step = Math.max(step, Math.hypot(p.x - px, p.z - pz)); px = p.x; pz = p.z;
  }
  assert.ok(worst < 0.25, `worst ${worst}`); assert.ok(step < 0.6, `step ${step}`);
});
test('motion: a dropped player rolls to a halt; one rare stall does not lengthen the delay', () => {
  const m = new RemoteMotion(NET_PROFILES.shooter.motion);
  for (let t = 0; t < 4000; t += 16) { m.push({ at: t, x: t / 200, y: 0, z: 0, vx: 5, vz: 0, yaw: 0 }, t + 40); m.sample(t + 40); }
  const d = m.delayMs; assert.ok(d < 75, `delay ${d}`);
  m.push({ at: 4000, x: 20, y: 0, z: 0, vx: 5, vz: 0, yaw: 0 }, 4300); m.sample(4300); assert.ok(m.delayMs - d < 8);
  assert.ok(m.sample(60_000).x < 21);
});

test('games: every game keeps rates its room can run', () => {
  for (const g of Object.values(REALTIME_GAMES)) { assert.ok(g.tickHz <= 60); if (g.net) assert.equal(g.tickHz, g.net.tickHz); assert.ok(g.maxPlayers <= 250); }
});

// ---- Apex: racer and open-world crowd in one, so a player changes how they move all the time ----
import { OnlineSessionManager } from '../games/apex/src/onlineMultiplayer';

test('modes: each way of getting about has its own top speed; one jump is allowed, a stream of them is not', () => {
  const world = REALTIME_GAMES['apex-world'];
  const r = rig({ ...world, id: 't' }), a = r.add(0), b = r.add(1); b.put({ x: 0, z: 0 });
  const go = (by: string, mps: number, secs: number, from: number) => { let x = from, refused = 0; for (let t = 0; t < secs * 20; t++) { a.put({ x: x += mps / 20, y: 0, z: 0, by }); const n = a.json.filter(m => m.t === 'correct').length; r.tick(); refused = n; } a.json.length = 0; return { x, refused }; };
  const d = go('drive', 90, 5, 0); assert.equal(d.refused, 0, 'driving at 200 mph is fine');
  const w = go('foot', 6, 5, d.x + 2); assert.equal(w.refused, 0, 'getting out and running is fine');
  a.put({ x: w.x + 4000, y: 0, z: 0, by: 'foot' }); assert.equal(a.json.filter(m => m.t === 'correct').length, 0, 'fast travel');
  r.tick(3000);
  assert.ok(go('foot', 90, 5, w.x + 4000).refused > 50, 'car speed on foot is refused');
});

test('cards: a player look reaches those present and those who join later, once', () => {
  const r = rig(base), a = r.add(0), b = r.add(1);
  r.tick(600); a.say({ t: 'card', d: '{"pick":"jack"}' }); a.say({ t: 'card', d: 'x'.repeat(7000) });
  assert.deepEqual(b.json.filter(m => m.t === 'card').map(m => [m.seat, m.d]), [[0, '{"pick":"jack"}']]);
  assert.deepEqual(r.add(2).json.find(m => m.t === 'welcome').cards, [[0, '{"pick":"jack"}']]);
});

test('Apex handover: out of the car, a club, back in: the car stays put, the person never slides across the map', () => {
  let now = 1e6; const mgr = new OnlineSessionManager() as any;
  mgr.mode = 'persistent_world'; mgr.rt = { seat: 0, serverNow: () => now, nameOf: () => 'Bo', cards: new Map([[1, 'look']]), players: [], sendState() {}, phase: 'running' };
  const me = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, yaw: 0, steerAngle: 0, speedMps: 0 };
  let last: { x: number; z: number } | null = null, worst = 0;
  const feed = (s: any, secs: number, at?: (t: number) => any) => { for (let t = 0; t < secs * 1000; t += 16) { now += 16; if (t % 32 === 0) mgr.onRt({ type: 'states', states: [{ seat: 1, car: 'kestrel', ...s, ...(at?.(t / 1000) ?? {}), at: now - 60 }] }); mgr.step(0.016, me); const r = mgr.remotes.get('seat:1'); const p = r.out?.pos; if (p && last) worst = Math.max(worst, Math.hypot(p.x - last.x, p.z - last.z)); last = p ? { x: p.x, z: p.z } : null; } return mgr.remotes.get('seat:1'); };
  let r = feed({ by: 'drive', y: 0, z: 0, vx: 20, vz: 0 }, 1, t => ({ x: 100 + t * 20 }));
  assert.equal(r.out, null); assert.ok(r.pos.x > 118);
  const park = { px: 120, py: 0, pz: 0, pyaw: 1 };
  r = feed({ by: 'foot', y: 0, x: 120, vx: 0, vz: 2, act: '', room: '', ...park }, 2, t => ({ z: 2 + t * 2 }));
  assert.ok(r.out && Math.abs(r.out.pos.z - 5.8) < 0.5, `person at ${r.out?.pos.z}`); assert.ok(Math.abs(r.out.speed - 2) < 0.2);
  assert.ok(Math.hypot(r.pos.x - 120, r.pos.z) < 0.05, 'the car stands where it was left'); assert.equal(r.card, 'look');
  last = null; r = feed({ by: 'foot', x: 900, y: -400, z: 50, vx: 0, vz: 0, act: 'booth', room: 'club:ironport', ...park }, 1);
  assert.equal(r.out.room, 'club:ironport'); assert.ok(Math.abs(r.out.pos.x - 900) < 0.01);
  assert.ok(worst < 0.4, `largest step ${worst} m`);
  r = feed({ by: 'drive', y: 0, z: 0, vx: 0, vz: 0, x: 120 }, 0.3); assert.equal(r.out, null); assert.ok(Math.abs(r.pos.x - 120) < 0.1);
});
