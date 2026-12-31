// Netcode measurement: the REAL realtime server and client, simulated players, and a link that delays, jitters and
// stalls like a real one (in-order, as TCP is: a lost packet holds up everything behind it).
//   npx tsx labs/playnet/netsim.ts racer|shooter|mmo [good|typical|bad] [--old]
// --old = first-generation frames, 20 updates a second and the smoothing Apex used before.
import { fork } from 'node:child_process';
import { WebSocket as NodeWS } from 'ws';
import { startRealtimeServer } from '../../services/realtime/server';
import { RealtimeClient, type RtState } from '../../services/realtime/client';
import { signTicket } from '../../services/realtime/ticket';
import { OpenWorldReferee } from '../../services/realtime/referee';
import { NET_PROFILES } from '../../services/realtime/profiles';
import { RemoteMotion } from '../../playkit/net/remoteMotion';
import type { RealtimeGameDef } from '../../services/realtime/games';

const [scene = 'racer', netName = 'typical'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
/** --why: list where the large errors are. */
const WHY = process.argv.includes('--why');
const OLD = process.argv.includes('--old');
const LINKS = { good: { base: 18, jitter: 4, loss: 0 }, typical: { base: 40, jitter: 14, loss: 0.01 }, bad: { base: 85, jitter: 40, loss: 0.03 } } as const;
const link = LINKS[netName as keyof typeof LINKS];
let seedN = 7; const rnd = () => { seedN = (seedN * 1103515245 + 12345) & 0x7fffffff; return seedN / 0x7fffffff; };

// One precise pump for every delayed delivery (Windows timers are too coarse to use one per packet).
const queue: Array<{ at: number; fn: () => void }> = [];
const pump = setInterval(() => { const n = performance.now(); let i = 0; while (i < queue.length) { if (queue[i].at <= n) queue.splice(i, 1)[0].fn(); else i++; } }, 1);
let bytesDown = 0, framesDown = 0;
class LossyWS {
  static OPEN = 1; binaryType = ''; onopen: any; onmessage: any; onclose: any; private ws: NodeWS; private up = 0; private down = 0;
  constructor(url: string) {
    this.ws = new NodeWS(url); this.ws.binaryType = 'arraybuffer';
    this.ws.on('open', () => this.onopen?.());
    this.ws.on('message', (d, bin) => { bytesDown += (d as ArrayBuffer).byteLength; framesDown++; const data = bin ? d : Buffer.from(d as any).toString(); this.later('down', () => this.onmessage?.({ data })); });
    this.ws.on('close', code => this.onclose?.({ code }));
  }
  get readyState() { return this.ws.readyState; }
  private later(way: 'up' | 'down', fn: () => void) {
    const n = performance.now();
    const at = Math.max(this[way], n + link.base + rnd() * link.jitter + (rnd() < link.loss ? link.base * 2 + 60 : 0));
    this[way] = at; queue.push({ at, fn });
  }
  send(d: any) { if (OLD && typeof d === 'string' && d.includes('"hello"')) d = d.replace(',"v":2', ''); this.later('up', () => { if (this.ws.readyState === 1) this.ws.send(d); }); }
  close() { this.ws.close(); }
}

const COUNT = { racer: 8, shooter: 8, mmo: 100 }[scene]!;
const profile = scene === 'racer' ? NET_PROFILES.racer : scene === 'shooter' ? NET_PROFILES.shooter : NET_PROFILES.mmo;
const def: RealtimeGameDef = {
  id: 'sim', title: 'sim', tickHz: OLD ? 20 : profile.tickHz, minPlayers: 1, maxPlayers: 128, countdownMs: 0, reconnectGraceMs: 5000,
  interestRadius: scene === 'mmo' ? 300 : 0, maxStateBytes: 600, dropIn: true, net: OLD ? undefined : profile, referee: () => new OpenWorldReferee(),
  ...(scene === 'shooter' ? { combat: { radius: 0.4, height: 1.8, maxHp: 1e6, maxRewindMs: 450, respawnMs: 1000, weapons: { rifle: { damage: 20, headshot: 40, range: 200, cooldownMs: 100 } } }, guard: { maxSpeedMps: 9, maxFallMps: 40 } } : {}),
};
const secret = 'simsecretsimsecretsimsecret';
let suspicion = 0;
// The server runs in its own process, as in production: a busy crowd of test players must not slow its clock.
if (process.argv.includes('--serve')) {
  let flags = 0, cpu = 0, n = 0, patched = false;
  const s = await startRealtimeServer({ port: 0, host: '127.0.0.1', ticketSecret: secret, postResult: async () => true, games: () => def, log: m => { if (m.includes('fair-play')) flags++; } });
  setInterval(() => { const r = s.rooms.get('r'); if (!r || patched) return; patched = true; const orig = r.tick.bind(r); (r as any).tick = () => { const a = performance.now(); orig(); cpu += performance.now() - a; n++; }; }, 20);
  process.on('message', m => { if (m === 'zero') { cpu = 0; n = 0; } else process.send!({ flags, cpu, n }); });
  process.on('disconnect', () => process.exit(0));
  process.send!({ port: s.port });
  await new Promise(() => {});
}
const child = fork(process.argv[1], [...process.argv.slice(2), '--serve'], { execArgv: process.execArgv });
const ask = (m?: string) => new Promise<any>(res => { child.once('message', res); if (m) child.send(m); });
const srv = { port: (await ask()).port as number };

// Where player i truly is at time t (seconds): the yardstick every drawn position is compared with.
const seeds = Array.from({ length: COUNT }, () => rnd());
const pose = (i: number, t: number) => {
  if (scene === 'racer') { const p = (t * 0.17 + i * 0.05), r = 260 + 70 * Math.sin(p * 3); return { x: Math.sin(p) * r, y: 0, z: Math.cos(p) * r }; }
  if (scene === 'shooter') { const w = 2.4 + seeds[i] * 2, a = 5.2 / w; return { x: i * 6 + a * Math.sin(w * t), y: 0, z: 30 + (i % 2) * 8 + 0.6 * a * Math.cos(w * 0.7 * t) }; }
  const w = 0.2 + seeds[i] * 0.2; return { x: ((i * 37) % 500) + 12 * Math.sin(w * t + i), y: 0, z: ((i * 91) % 500) + 12 * Math.cos(w * t + i) };
};
const full = (i: number, t: number) => { const h = 0.002, a = pose(i, t - h), b = pose(i, t + h), p = pose(i, t), vx = (b.x - a.x) / (2 * h), vz = (b.z - a.z) / (2 * h); return { ...p, vx, vz, yaw: Math.atan2(vx, vz) }; };

interface Me { rt: RealtimeClient; seen: Map<number, { m: RemoteMotion; old: { x: number; z: number; tx: number; tz: number; vx: number; vz: number }; last?: { x: number; z: number } }>; hits: number; shots: number; acc: number }
const t0 = Date.now(), T = () => (Date.now() - t0) / 1000;
const mine: Me[] = [];
for (let i = 0; i < COUNT; i++) {
  const me = { seen: new Map(), hits: 0, shots: 0, acc: rnd() * 0.05 } as unknown as Me;
  const ticket = signTicket({ k: 'join', iat: Date.now(), room: 'r', game: 'sim', seat: i, uid: `u${i}`, name: `P${i}`, min: 1, rated: false, exp: Date.now() + 60_000 }, secret);
  me.rt = new RealtimeClient({
    apiBase: '', getToken: async () => 'x', game: 'sim', WebSocketImpl: LossyWS as any,
    onEvent: e => {
      if (e.type === 'error') { console.error('player', i, e.message); (child.kill(), process.exit(1)); }
      if (e.type === 'gone') me.seen.delete(e.seat);
      if (e.type === 'hit' && e.by === i) me.hits++;
      if (e.type !== 'states') return;
      const now = me.rt.serverNow();
      for (const st of e.states as Array<RtState & Record<string, number>>) {
        let r = me.seen.get(st.seat);
        if (!r) me.seen.set(st.seat, r = { m: new RemoteMotion(profile.motion), old: { x: st.x, z: st.z, tx: st.x, tz: st.z, vx: 0, vz: 0 } });
        r.m.push({ at: st.at, x: st.x, y: st.y, z: st.z, vx: st.vx, vz: st.vz, yaw: st.yaw }, now);
        r.old.tx = st.x; r.old.tz = st.z; r.old.vx = st.vx; r.old.vz = st.vz;
      }
    },
  });
  (me.rt as any).url = `ws://127.0.0.1:${srv.port}`; (me.rt as any).open(ticket);
  mine.push(me);
}

const worst: Array<{ e: number; viewer: number; seat: number; dist: number; ageMs: number; delay: number; t: number }> = [];
const errs: number[] = [], jerk: number[] = []; let last = performance.now(), warm = scene === 'mmo' ? 6 : 3;
const sendGap = 1 / (OLD ? 20 : profile.sendHz);
let measuredFrom = 0;
const step = () => {
  const n = performance.now(), dt = Math.min(0.1, (n - last) / 1000); last = n;
  const t = T(); const live = t > warm;
  if (live && !measuredFrom) { measuredFrom = t; bytesDown = 0; framesDown = 0; child.send('zero'); }
  mine.forEach((me, i) => {
    me.acc += dt;
    if (me.acc >= sendGap) { me.acc %= sendGap; const p = full(i, t); me.rt.sendState({ ...p, spd: Math.hypot(p.vx, p.vz), lap: 1, car: 'kestrel', paint: 12733714, brake: false }); }
    if (scene === 'mmo' && i > 5) return;
    const now = me.rt.serverNow();
    for (const [seat, r] of me.seen) {
      let x: number, z: number;
      if (OLD) { const o = r.old, a = 1 - Math.exp(-12 * dt); o.tx += o.vx * dt; o.tz += o.vz * dt; o.x += (o.tx - o.x) * a; o.z += (o.tz - o.z) * a; x = o.x; z = o.z; }
      else { const p = r.m.sample(now); x = p.x; z = p.z; }
      if (live) {
        // Interp draws the past on purpose: compare with where the player was at that moment.
        const truth = full(seat, t - (OLD ? 0 : r.m.delayMs / 1000));
        const e = Math.hypot(x - truth.x, z - truth.z); errs.push(e);
        if (WHY && e > 3) { const v = pose(i, t); worst.push({ e: +e.toFixed(1), viewer: i, seat, dist: Math.round(Math.hypot(v.x - truth.x, v.z - truth.z)), ageMs: Math.round(now - r.m.latestAt), delay: Math.round(r.m.delayMs), t: +t.toFixed(1) }); }
        if (r.last && dt > 0.005) jerk.push(Math.abs(Math.hypot(x - r.last.x, z - r.last.z) - Math.hypot(truth.vx, truth.vz) * dt));
      }
      r.last = { x, z };
    }
  });
};
const frame = setInterval(step, 8);
setTimeout(() => { const n = mine.filter(m => m.rt.phase === 'running' && m.seen.size).length; if (n < COUNT) { console.error(`only ${n}/${COUNT} players are in and seeing others; phase ${mine[0].rt.phase}`); (child.kill(), process.exit(1)); } }, (warm - 0.2) * 1000);
if (scene === 'shooter') setInterval(() => {
  if (T() < warm || T() > warm + 9) return;
  mine.forEach((me, i) => {
    const target = (i + 1) % COUNT, r = me.seen.get(target); if (!r) return;
    const from = pose(i, T()); const now = me.rt.serverNow();
    const aim = OLD ? r.old : r.m.sample(now);                       // dead on what is on this player's screen
    const d = { x: aim.x - from.x, y: 0, z: aim.z - from.z };
    me.shots++; me.rt.shoot('rifle', { x: from.x, y: 1.2, z: from.z }, d, OLD ? now + 1e6 : now - r.m.delayMs);
  });
}, 150);
await new Promise(r => setTimeout(r, (warm + 10) * 1000));
clearInterval(frame); await new Promise(r => setTimeout(r, 600));
const srvStats = await ask('stats'); suspicion = srvStats.flags; const tickCpu = srvStats.cpu, ticks = srvStats.n;
const secs = T() - measuredFrom, q = (a: number[], p: number) => { a.sort((x, y) => x - y); return a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(3) : NaN; };
console.log(JSON.stringify({
  scene, net: netName, gen: OLD ? 'old' : 'new', errMedianM: q(errs, 0.5), err95M: q(errs, 0.95), jump99M: q(jerk, 0.99),
  kbpsDownPerPlayer: +(bytesDown * 8 / 1000 / secs / COUNT).toFixed(1), tickMs: +(tickCpu / Math.max(1, ticks)).toFixed(3), tickHz: +(ticks / (secs)).toFixed(1),
  ...(scene === 'shooter' ? { hitRate: +(mine.reduce((s, m) => s + m.hits, 0) / mine.reduce((s, m) => s + m.shots, 0)).toFixed(3), honestFlagged: suspicion, delayMs: Math.round([...mine[0].seen.values()][0]?.m.delayMs ?? 0) } : {}),
  ping: mine[0].rt.pingMs,
}));
if (WHY) { console.error(worst.length, 'over 3 m'); for (let k = 0; k < 14; k++) console.error(JSON.stringify(worst[Math.floor(worst.length * k / 14)])); }
clearInterval(pump); child.kill(); process.exit(0);
