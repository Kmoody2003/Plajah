// Screw threads for the picture only. The parts themselves keep a plain shank: files, clash checks and masses never see
// these. ISO 68-1 shape: 60 degrees, an eighth of a pitch flat at the crest and a quarter at the root.

import { type Solid, lathe } from './geometry';
import { type MechPart } from './parts';
import { PITCH } from './ratings';

type Built = Array<{ name: string; solid: Solid; color: string }>;
/** A helical skin from z0 to z1. `starts` threads run side by side. */
export function threadSkin(root: number, crest: number, pitch: number, z0: number, z1: number, starts = 1, profile = [0, 0.25, 0.5625, 0.6875], N = 32): Solid {
  const p: number[] = [], t: number[] = [], out = crest > root, first = -starts, last = Math.ceil((z1 - z0) / pitch) + 1, rows = (last - first) * 4; for (let a = 0; a <= N; a++) { const th = a / N * 2 * Math.PI; for (let i = 0; i < rows; i++) { const z = z0 + pitch * (first + Math.floor(i / 4) + profile[i % 4] + starts * a / N), r = i % 4 < 2 ? root : crest; p.push(r * Math.cos(th), r * Math.sin(th), Math.min(z1, Math.max(z0, z))); } }
  for (let a = 0; a < N; a++) for (let i = 0; i + 1 < rows; i++) { const q = a * rows + i, r = q + rows; if (p[q * 3 + 2] === p[(q + 1) * 3 + 2] && p[r * 3 + 2] === p[(r + 1) * 3 + 2]) continue; if (out) t.push(q, r, r + 1, q, r + 1, q + 1); else t.push(q, r + 1, r, q, q + 1, r + 1); } return { positions: p, indices: t };
}
/** The same part drawn with its thread, or null when it has none. */
export function withThread(part: MechPart, v: Record<string, number | string>): Built | null {
  const size = String(v.size), P = PITCH[size], d = part.id === 'lead-screw' ? 8 : Number(size.slice(1)); if (part.id === 'hex-nut' && P) { const b = part.build(v), z = b[0].solid.positions.filter((_, i) => i % 3 === 2); return [...b, { name: 'Thread', color: b[0].color, solid: threadSkin(d / 2 - 0.001, d / 2 - 0.5413 * P, P, Math.min(...z), Math.max(...z)) }]; }
  const lead = part.id === 'lead-screw'; if (!lead && !(P && ['hex-bolt', 'socket-screw', 'countersunk-screw'].includes(part.id))) return null; const pitch = lead ? 2 : P, root = lead ? 2.75 : d / 2 - 0.6134 * P, b = part.build(v); let top = 0;
  const thin = b.map((x, k) => { if (k) return x; const q = x.solid.positions.slice(); for (let i = 0; i < q.length; i += 3) { const r = Math.hypot(q[i], q[i + 1]), z = q[i + 2]; if (r > root && (Math.abs(r - d / 2) < 1e-3 || z <= d * 0.1 + 1e-6 || (lead && r < d / 2))) { q[i] *= root / r; q[i + 1] *= root / r; top = Math.max(top, z); } } return { ...x, solid: { positions: q, indices: x.solid.indices } }; });
  const long = lead ? top : Math.min(top, 2 * d + 12), c = Math.min(d * 0.1, long / 4), colour = b[0].color; // ISO 888: 2d + 12 of thread on a longer screw
  return [...thin, { name: 'Thread', color: colour, solid: threadSkin(root, d / 2, pitch, c, lead ? top - c : long, lead ? 4 : 1, lead ? [0, 0.366, 0.5, 0.866] : undefined) }, ...(top - long > 0.01 ? [{ name: 'Shank', color: colour, solid: lathe([[0, long], [d / 2, long], [d / 2, top], [0, top]], 48) }] : [])];
}
