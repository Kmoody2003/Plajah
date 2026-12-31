// Simulated drivers for Apex's online open world: real tickets, real server, real client. Each drives a circle that is an
// exact function of server time, so a game tab can be checked against where every car truly is.
//   npx tsx labs/playnet/apexBots.ts [count=6] [seconds=60] [x z]      (against npm run realtime:lab)
import { WebSocket } from 'ws';
import { RealtimeClient } from '../../services/realtime/client';
const [count = 6, seconds = 60, cx = 0, cz = 0, cy = 0] = process.argv.slice(2).filter(a => !a.startsWith('--')).map(Number);
const CARS = ['kestrel'], R = 45, V = 22;
/** --switch: each driver does something different, half of every 20 s in the car, half out of it. */
const SWITCH = process.argv.includes('--switch');
const DOES = [{ by: 'foot', act: '' }, { by: 'foot', act: 'fish' }, { by: 'air', act: 'heron' }, { by: 'foot', act: '', room: 'club:elsewhere' }, { by: 'ride', act: 'skate' }, { by: 'foot', act: 'hoops' }];
const PICK = ['jack', 'plajah', 'chora', 'elise', 'scribe', 'reello'];
function life(i: number, now: number) {
  const at = (now / 1000 + i * 3) % 20;
  const p0 = { x: cx - 12 + (i % 3) * 9, z: cz + Math.floor(i / 3) * 9 }, park = { px: p0.x, py: 0, pz: p0.z, pyaw: 0 };
  if (at < 10) { const a = (at / 10) * Math.PI * 2, r = 22, w = Math.PI * 2 / 10; return { x: p0.x + (1 - Math.cos(a)) * r, z: p0.z + Math.sin(a) * r, vx: Math.sin(a) * r * w, vz: Math.cos(a) * r * w, yaw: Math.atan2(Math.sin(a), Math.cos(a)), y: 0, by: 'drive', act: '', room: '' }; }
  const d = DOES[i % DOES.length], v = d.by === 'air' ? 12 : d.by === 'ride' ? 5 : d.act === 'fish' ? 0 : 2.2, R2 = d.by === 'air' ? 25 : 3, a = ((at - 10) * v) / R2;
  return { x: p0.x + 2 + (1 - Math.cos(a)) * R2, z: p0.z + Math.sin(a) * R2, vx: Math.sin(a) * v, vz: Math.cos(a) * v, yaw: Math.atan2(Math.sin(a), Math.cos(a)), y: d.by === 'air' ? cy + 14 : cy, by: d.by, act: d.act, room: (d as any).room ?? '', ...park };
}
/** Bot i at server time t (ms). Same formula in apexOnline.mjs. */
const pose = (i: number, t: number) => { const a = (t / 1000) * (V / R) + i * 1.05; return { x: cx + Math.sin(a) * R, z: cz + Math.cos(a) * R, vx: Math.cos(a) * V, vz: -Math.sin(a) * V, yaw: Math.atan2(Math.cos(a), -Math.sin(a)) }; };
let seen = 0;
for (let i = 0; i < count; i++) {
  const rt = new RealtimeClient({ apiBase: 'http://127.0.0.1:4341', getToken: async () => `tok-bot${i}`, game: 'apex-world', WebSocketImpl: WebSocket as any, onEvent: e => { if (e.type === 'error') console.error('bot', i, e.message); if (e.type === 'states' && !i) seen += e.states.length; } });
  await rt.connect(await rt.joinShard({ region: 'ironport' })); rt.setReady(true); rt.setCard(JSON.stringify({ pick: PICK[i % PICK.length] }));
  setInterval(() => { if (rt.phase === 'running') rt.sendState({ y: 0, ...(SWITCH ? life(i, rt.serverNow()) : pose(i, rt.serverNow())), steer: 0.1, spd: V, drift: false, brake: false, lap: 0, splineT: 0, car: CARS[0], paint: 0x2060c0 + i * 9000 }); }, 33);
}
console.log(`${count} drivers in`);
setTimeout(() => { console.log(`bot 0 received ${seen} updates`); process.exit(0); }, seconds * 1000);
