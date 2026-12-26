// The same few hundred shots, boiled down to one number. If two browsers agree on it, they agree on every ball to the last bit.
import { nineFootTable, rack, seeded, simulate } from '../../../playkit/physics/billiards';
export function proof(count = 250): string {
  const t = nineFootTable(), rnd = seeded(2026), f = new Float64Array(1), u = new Uint8Array(f.buffer); let h = 2166136261; const add = (v: number): void => { f[0] = v; for (const c of u) h = Math.imul(h ^ c, 16777619); };
  for (let i = 0; i < count; i++) {
    let balls = rack(t, i % 2 ? 'nine' : 'eight', i);
    for (let k = 0; k < 4; k++) { if (balls[0].pocket >= 0 || balls[0].off) break; const r = simulate(t, balls, 0, { ax: k ? (rnd() - 0.5) * 2e6 : 1e6, ay: (rnd() - 0.5) * (k ? 2e6 : 4000), speed: k ? 400 + rnd() * 5000 : 8000, side: (rnd() - 0.5) * 700, top: (rnd() - 0.5) * 700, raise: rnd() < 0.2 ? rnd() * 500 : 0 }); for (const b of r.balls) { add(b.x); add(b.y); add(b.pocket); } add(r.time); add(r.contacts.length); balls = r.balls; }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
