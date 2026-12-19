// The Ironworks steelworks (src/steelworksDistrict.ts) built offline on the real terrain, course, streets, railway and city: every piece and line passes
// the logic audit (src/ironworksAudit.ts), and the plant has what a steelworks needs, in process order.
// Offline Ironworks harness: the real height grid (port platform and course formation carved as region.ts does), the built course line, the city's
// buildings and streets, the Port Branch; builds the old district (ironworksDistrict.ts) and the steelworks (steelworksDistrict.ts), audits both.
// node ./node_modules/tsx/dist/cli.mjs D:/plajah-tmp/ironworks/harness.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// ---- DOM stubs for the canvas-painted materials ----
const ctx2d: any = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const fakeEl = () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
(globalThis as any).document = { createElement: fakeEl, createElementNS: fakeEl };
(globalThis as any).location = { search: '' };
const SRC = '../src/';
const R = new URL('../../../public/games/apex/region/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const { GRID } = await import('../src/grid');
const { carvePlatform } = await import('../src/portDistrict');
const { smoothClosedPath } = await import('../src/circuitSmooth');
const { industrialProfile, carveIndustrialCutting, carveCourseFormation } = await import('../src/industrialCircuit');
const { buildSteelworks, inSteelClear, STEEL_MISFIT } = await import('../src/steelworksDistrict');
const { auditIronworks } = await import('../src/ironworksAudit');
const J = (f: string) => JSON.parse(fs.readFileSync(R + f, 'utf8'));

const hm = J('height2.json'), W = hm.w, H = hm.h, mpp = hm.mpp;
GRID.ox = hm.ox ?? 0; GRID.oz = hm.oz ?? 0;
const raw = new Uint16Array(fs.readFileSync(R + 'height2.u16').buffer.slice(0));
const heights = new Float32Array(W * H); for (let i = 0; i < W * H; i++) heights[i] = hm.min + (raw[i] / 65535) * (hm.max - hm.min);
const hAt = (x: number, z: number): number => {
  const fi = (x - GRID.ox) / mpp + W / 2, fj = (z - GRID.oz) / mpp + H / 2, i = Math.max(0, Math.min(W - 2, Math.floor(fi))), j = Math.max(0, Math.min(H - 2, Math.floor(fj))), u = fi - i, v = fj - j;
  return heights[j * W + i] * (1 - u) * (1 - v) + heights[j * W + i + 1] * u * (1 - v) + heights[(j + 1) * W + i] * (1 - u) * v + heights[(j + 1) * W + i + 1] * u * v;
};
const port = J('port_district.json');
carvePlatform(heights, W, H, mpp, port);
const ind = J('industrial_circuit.json');
const xz = smoothClosedPath(ind.xz, undefined, 16, 6).xz as number[][];
const pts = xz.map((q) => ({ x: q[0], z: q[1] }));
const ys = industrialProfile(pts, ind.grade, hAt);
carveIndustrialCutting(heights, W, H, mpp, GRID.ox, GRID.oz, pts, ys, hAt);
carveCourseFormation(heights, W, H, mpp, GRID.ox, GRID.oz, pts, ys);
// ---- the course corridor ----
const dense: number[][] = []; const dIdx: number[] = [];
for (let i = 0; i < xz.length; i++) { const a = xz[i], b = xz[(i + 1) % xz.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 2)); for (let j = 0; j < k; j++) { dense.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); dIdx.push(i); } }
const ch = new Map<number, number[]>(); dense.forEach((p, i) => { const k = Math.floor(p[0] / 16) * 100003 + Math.floor(p[1] / 16); let a = ch.get(k); if (!a) ch.set(k, a = []); a.push(i); });
const courseNear = (x: number, z: number): { d: number; i: number } => { let bd = Infinity, bi = -1; const cx = Math.floor(x / 16), cz = Math.floor(z / 16); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (const j of ch.get((cx + a) * 100003 + cz + b) ?? []) { const d = Math.hypot(dense[j][0] - x, dense[j][1] - z); if (d < bd) { bd = d; bi = j; } } return { d: bd, i: bi }; };
const onCourse = (x: number, z: number, r: number): boolean => courseNear(x, z).d < 8 + r;
const elevated = (x: number, z: number): boolean => { const c = courseNear(x, z); if (c.d > 16) return false; const i = dIdx[c.i]; return ys[i] - hAt(xz[i][0], xz[i][1]) > 6; };
const courseY = (x: number, z: number): number | null => { const c = courseNear(x, z); return c.d < 20 ? ys[dIdx[c.i]] + 0.42 : null; };
// ---- streets, rails, city ----
const segs: number[][] = [];
for (const st of J('city_streets.json')) for (let i = 0; i < st.p.length - 1; i++) segs.push([...st.p[i], ...st.p[i + 1], 6]);
const um = J('user_map.json');
for (const f of um.features) if (f.type === 'road') for (let i = 0; i < f.pts.length - 1; i++) segs.push([...f.pts[i], ...f.pts[i + 1], 7]);
const rails: number[][] = [];
for (const f of um.features) if (f.type === 'rail') for (let i = 0; i < f.pts.length - 1; i++) rails.push([...f.pts[i], ...f.pts[i + 1], 10]);
const segD = (s: number[], x: number, z: number): number => { const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l2)); return Math.hypot(s[0] + dx * t - x, s[1] + dz * t - z); };
const near = (list: number[][], x: number, z: number, r: number): boolean => list.some((s) => Math.abs(x - (s[0] + s[2]) / 2) < Math.abs(s[2] - s[0]) / 2 + s[4] + r + 1 && Math.abs(z - (s[1] + s[3]) / 2) < Math.abs(s[3] - s[1]) / 2 + s[4] + r + 1 && segD(s, x, z) < s[4] + r);
const cityAll = J('city.json').items as any[];
const nearCircuit = (x: number, z: number, r: number): boolean => courseNear(x, z).d < r || xz.some((q) => Math.hypot(q[0] - x, q[1] - z) < r);
function cityFor(after: boolean): any[] {
  return cityAll.filter((it) => {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, c = Math.cos(it.rotY), sn = Math.sin(it.rotY);
    for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) { const lx = (a / 2 - 0.5) * it.w, lz = (b / 2 - 0.5) * it.d; if (onCourse(cx + lx * c + lz * sn, cz - lx * sn + lz * c, 1.5)) return false; }
    if (after && (inSteelClear(cx, cz) || (STEEL_MISFIT.test(it.slug ?? '') && courseNear(cx, cz).d < 450))) return false;
    return true;
  });
}
function insideOf(city: any[]) {
  return (x: number, z: number, m: number): boolean => city.some((it) => { const cx = it.bx ?? it.x, cz = it.bz ?? it.z; if (Math.abs(x - cx) > 120 || Math.abs(z - cz) > 120) return false; const c = Math.cos(it.rotY), s = Math.sin(it.rotY), dx = x - cx, dz = z - cz; return Math.abs(dx * c - dz * s) < it.w / 2 + m && Math.abs(dx * s + dz * c) < it.d / 2 + m + 2; });
}
// the Port Branch at the course bridge
const pb = um.features.find((f: any) => f.type === 'rail' && /port branch/i.test(f.name)).pts;
const bridge = ind.grade.find((g: any) => g.kind === 'bridge' && !g.road);
let rail: any; { let best = Infinity; for (let i = 1; i < pb.length; i++) { const a = pb[i - 1], b = pb[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((bridge.at[0] - a[0]) * dx + (bridge.at[1] - a[1]) * dz) / l2)), x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(x - bridge.at[0], z - bridge.at[1]); if (d < best) { best = d; rail = { x, z, dx, dz }; } } }
const water = (x: number, z: number): boolean => hAt(x, z) < 2.5;
const env = (city: any[]) => {
  const inside = insideOf(city);
  return { blocked: (x: number, z: number, r: number) => inside(x, z, r) || (r >= 5 && near(rails, x, z, 0)) || (!(r <= 1.5 && elevated(x, z)) && (onCourse(x, z, r) || near(segs, x, z, r))), inside };
};
const solidsOf = (city: any[]) => city.filter((it) => nearCircuit(it.bx ?? it.x, it.bz ?? it.z, 500)).map((it) => ({ x: it.bx ?? it.x, z: it.bz ?? it.z, hw: it.w / 2, hd: it.d / 2, c: Math.cos(it.rotY), s: Math.sin(it.rotY), what: 'city ' + (it.slug ?? '') }));

test('the steelworks passes its logic audit with nothing on the course, in a building, floating, or leading nowhere', () => {
  const city = cityFor(true), e = env(city);
  const s = buildSteelworks({ route: ind.xz, sectors: ind.sectors, ground: hAt, water, rail, blocked: e.blocked, course: pts, courseY: (i: number) => ys[i] + 0.42, piers: port.piers, deckY: port.platform.y });
  const a = auditIronworks(s.manifest, { onCourse, courseY, ground: hAt, water, solids: solidsOf(city), misfits: [] });
  assert.deepEqual(a.issues, []);
  for (const [k, min] of [['blast furnace', 1], ['BOF shop', 1], ['hot strip mill', 1], ['coil yard', 1], ['coke ovens', 1], ['ship unloader', 2], ['stockpile', 4], ['stacker-reclaimer', 2], ['gantry crane', 2], ['torpedo car', 1], ['buffer stop', 4], ['gatehouse', 1], ['car park', 1], ['grandstand', 2], ['marshal post', 8], ['plume', 3]] as const)
    assert.ok((s.counts[k] ?? 0) >= min, `${k}: ${s.counts[k] ?? 0} < ${min}`);
  assert.ok(s.solids.length > 50);
  assert.ok(s.fenceRuns.length >= 2);
});
