// The checks every code-built part must pass before it is saved or shipped. Each check says what it found in
// plain words, so the lab, Make and the tests all show the same reasons.
import { BUDGETS, LOD_SHARE } from './budget';
import { buildPart, type BuiltPart, type Shell } from './build';
import { getFamily } from './registry';
import type { CollisionShape, V3 } from './types';

export interface Check { id: string; label: string; ok: boolean; detail: string }
export interface Report { ok: boolean; checks: Check[] }

/** Every directed edge used once, and its reverse once: closed, manifold and consistently wound. */
export function openEdges(s: Shell): number {
  const n = s.positions.length / 3;
  const count = new Map<number, number>();
  const I = s.indices;
  for (let i = 0; i < I.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = I[i + k], b = I[i + (k + 1) % 3];
    if (a === b) continue;
    const key = a * n + b;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  let bad = 0;
  for (const [key, c] of count) {
    const a = Math.floor(key / n), b = key % n;
    if (c !== 1 || count.get(b * n + a) !== 1) bad++;
  }
  return bad;
}

export function degenerateTris(s: Shell, minArea = 1e-10): number {
  const P = s.positions, I = s.indices;
  let bad = 0;
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    if (a === b || b === c || a === c) { bad++; continue; }
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (!(area > minArea)) bad++;
  }
  return bad;
}

export function shellVolume(s: Shell): number {
  const P = s.positions, I = s.indices; let v = 0;
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}

export function insideShape(p: V3, c: CollisionShape, m: number): boolean {
  switch (c.type) {
    case 'box': return Math.abs(p[0] - c.center[0]) <= c.half[0] + m && Math.abs(p[1] - c.center[1]) <= c.half[1] + m && Math.abs(p[2] - c.center[2]) <= c.half[2] + m;
    case 'sphere': return Math.hypot(p[0] - c.center[0], p[1] - c.center[1], p[2] - c.center[2]) <= c.r + m;
    case 'cylinder': return Math.abs(p[1] - c.center[1]) <= c.halfHeight + m && Math.hypot(p[0] - c.center[0], p[2] - c.center[2]) <= c.r + m;
    case 'capsule': {
      const ab: V3 = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
      const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - c.a[0]) * ab[0] + (p[1] - c.a[1]) * ab[1] + (p[2] - c.a[2]) * ab[2]) / L2));
      return Math.hypot(p[0] - c.a[0] - ab[0] * t, p[1] - c.a[1] - ab[1] * t, p[2] - c.a[2] - ab[2] * t) <= c.r + m;
    }
  }
}

export function shapeBounds(c: CollisionShape): { min: V3; max: V3 } {
  switch (c.type) {
    case 'box': return { min: [0, 1, 2].map(k => c.center[k] - c.half[k]) as V3, max: [0, 1, 2].map(k => c.center[k] + c.half[k]) as V3 };
    case 'sphere': return { min: c.center.map(v => v - c.r) as V3, max: c.center.map(v => v + c.r) as V3 };
    case 'cylinder': return { min: [c.center[0] - c.r, c.center[1] - c.halfHeight, c.center[2] - c.r], max: [c.center[0] + c.r, c.center[1] + c.halfHeight, c.center[2] + c.r] };
    case 'capsule': return { min: [0, 1, 2].map(k => Math.min(c.a[k], c.b[k]) - c.r) as V3, max: [0, 1, 2].map(k => Math.max(c.a[k], c.b[k]) + c.r) as V3 };
  }
}

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;

export function validatePart(part: BuiltPart, opts: { determinism?: boolean } = {}): Report {
  const fam = getFamily(part.family.id)!;
  const checks: Check[] = [];
  const push = (id: string, label: string, ok: boolean, detail: string) => checks.push({ id, label, ok, detail });

  // closed shells, no slivers, facing out — every LOD
  const holes: string[] = [], slivers: string[] = [], inward: string[] = [];
  part.shells.forEach((shells, li) => shells.forEach(s => {
    if (openEdges(s)) holes.push(`${s.name} (LOD${li})`);
    const d = degenerateTris(s); if (d) slivers.push(`${s.name} (LOD${li}, ${d})`);
    if (shellVolume(s) <= 0) inward.push(`${s.name} (LOD${li})`);
  }));
  const shellCount = part.shells.reduce((n, l) => n + l.length, 0);
  push('watertight', 'Watertight', !holes.length, holes.length ? `Open or non-manifold: ${holes.slice(0, 4).join(', ')}${holes.length > 4 ? '…' : ''}` : `All ${shellCount} shells are closed.`);
  push('degenerate', 'No degenerate triangles', !slivers.length, slivers.length ? `Zero-area triangles in ${slivers.slice(0, 4).join(', ')}` : 'Every triangle has area.');
  push('outward', 'Faces point outward', !inward.length, inward.length ? `Inside-out: ${inward.slice(0, 4).join(', ')}` : 'Every shell has positive volume.');

  // budget
  const b = BUDGETS[part.budgetClass][part.tier];
  const over: string[] = [];
  part.lods.forEach((l, i) => { if (l.triangles > Math.round(b.triangles * LOD_SHARE[i])) over.push(`LOD${i} ${l.triangles} > ${Math.round(b.triangles * LOD_SHARE[i])} triangles`); });
  if (part.lods[0].draws > b.draws) over.push(`${part.lods[0].draws} draws > ${b.draws}`);
  part.lods.forEach((l, i) => { if (i && l.draws > part.lods[0].draws) over.push(`LOD${i} uses more materials than LOD0`); });
  const tex = Math.max(0, ...part.materials.map(m => m.texture?.size ?? 0));
  if (tex > b.texture) over.push(`texture ${tex}px > ${b.texture}px`);
  const folded = Object.keys(part.remaps).length;
  push('budget', `Within budget (${part.budgetClass}, ${part.tier})`, !over.length,
    over.length ? over.join('; ') : `${part.lods.map(l => l.triangles).join(' / ')} triangles, ${part.lods[0].draws} draws${folded ? ` (${folded} material${folded > 1 ? 's' : ''} folded to fit)` : ''}, ${tex ? `${tex}px` : 'no'} textures.`);

  const shrinking = part.lods.every((l, i) => !i || l.triangles <= part.lods[i - 1].triangles) && part.lods[2].triangles < part.lods[0].triangles;
  push('lods', 'LODs get lighter', shrinking, part.lods.map((l, i) => `LOD${i} ${l.triangles}`).join(', '));

  // sockets
  const { min, max } = part.bounds;
  const pad = 0.08;
  const missing = fam.requiredSockets.filter(k => !part.sockets.some(s => s.kind === k));
  const astray = part.sockets.filter(s => s.pos.some((v, k) => v < min[k] - pad || v > max[k] + pad)).map(s => s.name);
  const names = new Set<string>(); const dupes = part.sockets.filter(s => names.size === names.add(s.name).size).map(s => s.name);
  const groupsWithoutPivot = part.groups.filter(g => !part.sockets.some(s => s.name === g));
  const sockOk = !missing.length && !astray.length && !dupes.length && !groupsWithoutPivot.length;
  push('sockets', 'Sockets present', sockOk,
    sockOk ? part.sockets.map(s => s.name).join(', ')
      : [missing.length && `missing ${missing.join(', ')}`, astray.length && `off the part: ${astray.join(', ')}`, dupes.length && `duplicate ${dupes.join(', ')}`, groupsWithoutPivot.length && `moving part without a pivot socket: ${groupsWithoutPivot.join(', ')}`].filter(Boolean).join('; '));

  // symmetry
  if (fam.symmetry) {
    const axis = fam.symmetry === 'x' ? 0 : 2;
    const q = (v: number) => Math.round(v / 0.0005);
    const keys = new Set<string>();
    const pts: V3[] = [];
    for (const s of part.shells[0]) if (!s.asym) for (let i = 0; i < s.positions.length; i += 3) {
      const p: V3 = [s.positions[i], s.positions[i + 1], s.positions[i + 2]];
      pts.push(p); keys.add(`${q(p[0])},${q(p[1])},${q(p[2])}`);
    }
    let miss = 0;
    for (const p of pts) {
      const m: V3 = [...p]; m[axis] = -m[axis];
      const [x, y, z] = m.map(q);
      let hit = false;
      for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) for (let dz = -1; dz <= 1 && !hit; dz++) hit = keys.has(`${x + dx},${y + dy},${z + dz}`);
      if (!hit) miss++;
    }
    push('symmetry', `Mirror-symmetric in ${fam.symmetry.toUpperCase()}`, miss === 0, miss ? `${miss} of ${pts.length} vertices have no mirror twin.` : `${pts.length} vertices match their mirror (inlays excepted).`);
  }

  // collision
  if (!part.collision.length) push('collision', 'Collision shape', false, 'No collision shapes.');
  else {
    const body = part.shells[0].filter(s => !s.minor);
    let n = 0, inside = 0;
    for (const s of body) for (let i = 0; i < s.positions.length; i += 3) {
      const p: V3 = [s.positions[i], s.positions[i + 1], s.positions[i + 2]];
      n++; if (part.collision.some(c => insideShape(p, c, 0.015))) inside++;
    }
    const cover = n ? inside / n : 0;
    const ext = [0, 1, 2].map(k => max[k] - min[k]);
    const loose = part.collision.map(shapeBounds).some(sb => [0, 1, 2].some(k => sb.min[k] < min[k] - Math.max(0.03, ext[k] * 0.15) || sb.max[k] > max[k] + Math.max(0.03, ext[k] * 0.15)));
    const ok = cover >= 0.9 && !loose;
    push('collision', 'Collision fits the shape', ok, `${part.collision.length} shape${part.collision.length > 1 ? 's' : ''} (${[...new Set(part.collision.map(c => c.type))].join(', ')}) cover ${(cover * 100).toFixed(0)}% of the surface${loose ? '; reaches past the part by more than ' + cm(0.03) : ''}.`);
  }

  if (opts.determinism !== false) {
    const again = buildPart(part.recipe, { tier: part.tier });
    push('deterministic', 'Same recipe, same part', again.hash === part.hash, again.hash === part.hash ? `Rebuilt: hash ${part.hash} again.` : `Rebuilt hash ${again.hash} differs from ${part.hash}.`);
  }

  return { ok: checks.every(c => c.ok), checks };
}
