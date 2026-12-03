import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStencil, composeStencils, loopSubdivide, smoothNormals, weld, type SubdivMesh } from '../playkit/head/subdiv';
import { fitCageRobust, fitCageToLandmarks, outlineConstraints, similarity, type OutlineFrame } from '../playkit/head/headFit';
import { HEAD_TIERS, applyDetail, buildHeadLevels, cageDeltas, detailPyramid, extractHeadCage, levelStats, upsample, type BodySource } from '../playkit/head/headMesh';

/** A UV sphere standing on a tube: the sphere + upper tube move with `head`/`neck`, the lower tube with `chest`.
 *  The column at u = 0 is doubled (a UV seam), like a glTF body. */
function body(): BodySource {
  const segs = 16, rings = 14, pos: number[] = [], uv: number[] = [], region: number[] = [], si: number[] = [], sw: number[] = [], index: number[] = [];
  // rings from the tube's foot (y = 0) up over the sphere to just short of the pole
  const profile: Array<[number, number]> = [];
  for (let r = 0; r < 5; r++) profile.push([0.05, r * 0.03]);                                   // tube, 0 … 0.12
  for (let r = 1; r < rings - 4; r++) { const a = -Math.PI / 2 + 0.55 + (Math.PI - 0.75) * r / (rings - 5); profile.push([0.1 * Math.cos(a), 0.22 + 0.1 * Math.sin(a)]); }
  for (let r = 0; r < profile.length; r++) for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2, [rad, y] = profile[r];
    pos.push(rad * Math.cos(a), y, rad * Math.sin(a)); uv.push(s / segs, r / (profile.length - 1));
    region.push(r < 5 ? 14 : 0);
    const bone = r < 2 ? 0 : r < 5 ? 1 : 2;                                                     // chest, neck, head
    si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0);
  }
  const W = segs + 1;
  for (let r = 0; r < profile.length - 1; r++) for (let s = 0; s < segs; s++) {
    const a = r * W + s, b = a + 1, c = a + W, d = c + 1;
    index.push(a, c, b, b, c, d);
  }
  return { position: Float32Array.from(pos), index: Uint32Array.from(index), uv: Float32Array.from(uv), region: Uint8Array.from(region),
    skinIndex: Uint16Array.from(si), skinWeight: Float32Array.from(sw), boneNames: ['chest', 'neck', 'head'] };
}

const rowSums = (S: { rows: number; ptr: Uint32Array; w: Float32Array }) => Array.from({ length: S.rows }, (_, r) => { let t = 0; for (let k = S.ptr[r]; k < S.ptr[r + 1]; k++) t += S.w[k]; return t; });

test('a subdivision step keeps old vertices, adds one per edge and quadruples the triangles', () => {
  const b = body(), m: SubdivMesh = { position: b.position, index: b.index };
  const step = loopSubdivide(m), nv = b.position.length / 3;
  const edges = new Set<string>();
  for (let t = 0; t < b.index.length; t += 3) for (const [x, y] of [[0, 1], [1, 2], [2, 0]]) { const i = b.index[t + x], j = b.index[t + y]; edges.add(i < j ? `${i},${j}` : `${j},${i}`); }
  assert.equal(step.mesh.position.length / 3, nv + edges.size);
  assert.equal(step.mesh.index.length, b.index.length * 4);
  for (const s of [...rowSums(step.smooth), ...rowSums(step.linear)]) assert.ok(Math.abs(s - 1) < 1e-5);
});

test('both sides of a UV seam stay in the same place, with their own UVs', () => {
  const b = body();
  let m: SubdivMesh = { position: b.position, index: b.index }, uv = b.uv;
  for (let l = 0; l < 2; l++) { const s = loopSubdivide(m); uv = applyStencil(s.linear, uv, 2); m = s.mesh; }
  const { count } = weld(m.position), nv = m.position.length / 3;
  // open borders only at the foot and the hole at the top: every point edge is used by two faces otherwise
  const { point } = weld(m.position), use = new Map<string, number>();
  for (let t = 0; t < m.index.length; t += 3) for (const [x, y] of [[0, 1], [1, 2], [2, 0]]) { const i = point[m.index[t + x]], j = point[m.index[t + y]], k = i < j ? `${i},${j}` : `${j},${i}`; use.set(k, (use.get(k) ?? 0) + 1); }
  const open = [...use.values()].filter((n) => n === 1).length;
  assert.equal(open, 2 * 16 * 4, 'only the two rims are open (16 segments, twice refined)');
  assert.ok(nv > count, 'the seam is still doubled');
  const us = new Set<number>(); for (let i = 0; i < nv; i++) us.add(+uv[i * 2].toFixed(4));
  assert.ok(us.has(0) && us.has(1), 'u = 0 and u = 1 both survive');
});

test('the head comes off at the neck and the cut never moves', () => {
  const b = body(), cage = extractHeadCage(b);
  assert.ok(cage.position.length < b.position.length);
  let minY = Infinity; for (let i = 1; i < cage.position.length; i += 3) minY = Math.min(minY, cage.position[i]);
  assert.ok(Math.abs(minY - 0.06) < 1e-6, 'the cut is the ring where the neck bone takes over');
  const cut = [...cage.pinned].filter(Boolean).length;
  assert.equal(cut, 17, 'the whole cut ring is pinned (16 + the seam twin)');
  const levels = buildHeadLevels(cage, 2);
  for (const L of levels) for (let i = 0; i < L.pinned.length; i++) if (L.pinned[i]) {
    assert.ok(Math.abs(L.position[i * 3 + 1] - 0.06) < 1e-6);
    // on the body's own polygon: within the chord sag of a 16-gon of radius 0.05
    const r = Math.hypot(L.position[i * 3], L.position[i * 3 + 2]);
    assert.ok(r <= 0.05 + 1e-6 && r >= 0.05 * Math.cos(Math.PI / 16) - 1e-6);
  }
  assert.equal([...levels[2].pinned].filter(Boolean).length, 16 * 4 + 1);
});

test('levels: counts grow 4×, edges halve, skin weights stay normalised, regions carry', () => {
  const levels = buildHeadLevels(extractHeadCage(body()), HEAD_TIERS.high);
  const st = levels.map(levelStats);
  for (let l = 1; l < st.length; l++) {
    assert.equal(st[l].triangles, st[l - 1].triangles * 4);
    assert.ok(st[l].meanEdgeMm < st[l - 1].meanEdgeMm * 0.56 && st[l].meanEdgeMm > st[l - 1].meanEdgeMm * 0.44);
  }
  const top = levels[2];
  for (let i = 0; i < top.position.length / 3; i++) {
    const w = top.skinWeight[i * 4] + top.skinWeight[i * 4 + 1] + top.skinWeight[i * 4 + 2] + top.skinWeight[i * 4 + 3];
    assert.ok(Math.abs(w - 1) < 1e-5);
  }
  assert.ok([...top.region].includes(14) && [...top.region].includes(0));
  const n = smoothNormals(top.position, top.index);
  for (let i = 0; i < n.length; i += 3) assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 1e-4);
});

test('a shape made on the cage reaches a level the same way the refined shape does', () => {
  const b = body(), cage = extractHeadCage(b);
  // a "shape": push the front of the head out, as dense body deltas
  const bodyD = new Float32Array(b.position.length);
  for (let i = 0; i < b.position.length / 3; i++) if (b.position[i * 3 + 1] > 0.2) bodyD[i * 3] = 0.01 * Math.max(0, b.position[i * 3]) / 0.1;
  const d = cageDeltas(cage, bodyD), levels = buildHeadLevels(cage, 2), top = levels[2];
  const moved = Float32Array.from(cage.position, (v, i) => v + d[i]);
  const viaDelta = upsample(top, d), direct = buildHeadLevels({ ...cage, position: moved }, 2)[2].position;
  let worst = 0;
  for (let i = 0; i < direct.length; i++) worst = Math.max(worst, Math.abs(top.position[i] + viaDelta[i] - direct[i]));
  assert.ok(worst < 1e-6, `rest + upsampled delta = refined shape (off by ${worst})`);
  // and the composed stencil equals going level by level
  const two = applyStencil(composeStencils(levels[1].fromBelow!, levels[2].fromBelow!), cage.position, 3);
  for (let i = 0; i < two.length; i++) assert.ok(Math.abs(two[i] - top.position[i]) < 1e-6);
});

test('fine detail: applied along the normal, split across levels, nothing on the cut', () => {
  const levels = buildHeadLevels(extractHeadCage(body()), 2), top = levels[2], n = top.position.length / 3;
  // a broad swell plus fine ripples
  const disp = new Float32Array(n);
  for (let i = 0; i < n; i++) { const y = top.position[i * 3 + 1], a = Math.atan2(top.position[i * 3 + 2], top.position[i * 3]); disp[i] = 0.004 * Math.sin(y * 20) + 0.0005 * Math.sin(a * 40); }
  const out = applyDetail(top, { level: 2, disp });
  for (let i = 0; i < n; i++) {
    const moved = Math.hypot(out[i * 3] - top.position[i * 3], out[i * 3 + 1] - top.position[i * 3 + 1], out[i * 3 + 2] - top.position[i * 3 + 2]);
    assert.ok(Math.abs(moved - (top.pinned[i] ? 0 : Math.abs(disp[i]))) < 1e-6);
  }
  const pyr = detailPyramid(levels, { level: 2, disp });
  assert.equal(pyr.length, 3);
  assert.equal(pyr[0].disp.length, levels[0].position.length / 3);
  // the broad swell survives to the cage; the ripples are what the lower levels lose
  const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  assert.ok(rms(pyr[0].disp) > 0.5 * rms(disp), 'most of the detail is broad and reaches the cage');
  assert.ok(pyr[1].lostRms > 0 && pyr[0].lostRms > 0 && pyr[1].lostRms < 0.0006, 'level 1 loses about the ripples, no more');
  assert.throws(() => applyDetail(levels[1], { level: 2, disp }));
});

test('fitting: a turned, scaled, reshaped copy of the bound points pulls the cage onto it; the cut stays', () => {
  const cage = extractHeadCage(body()), levels = buildHeadLevels(cage, 1), L = levels[1], n = L.position.length / 3;
  // bind 120 "landmarks" to front-facing head vertices of level 1
  const vertex: number[] = [];
  for (let i = 0; i < n && vertex.length < 120; i += 3) if (L.position[i * 3 + 1] > 0.17 && L.position[i * 3] > 0.02 && !L.pinned[i]) vertex.push(i);
  const binding = { level: 1, vertices: n, vertex };
  // the "person": the same points with the front pushed out up to 6 mm, then scaled ×12.5 and turned 20° about y
  const c = Math.cos(0.35), s = Math.sin(0.35), lm: number[] = [];
  for (const v of vertex) {
    const x = L.position[v * 3] + 0.006 * Math.max(0, L.position[v * 3] - 0.02) / 0.08, y = L.position[v * 3 + 1], z = L.position[v * 3 + 2];
    lm.push(12.5 * (c * x + s * z), 12.5 * y + 3, 12.5 * (-s * x + c * z));
  }
  const sim = similarity(lm, vertex.flatMap((v) => [L.position[v * 3], L.position[v * 3 + 1], L.position[v * 3 + 2]]), new Float32Array(vertex.length).fill(1));
  assert.ok(Math.abs(sim.s - 1 / 12.5) < 0.002, `scale found (${sim.s})`);
  const fit = fitCageToLandmarks(cage, levels, binding, lm, undefined, { stiffness: 1 });
  assert.ok(fit.beforeMm > 0.5 && fit.afterMm < fit.beforeMm * 0.25, `${fit.beforeMm} → ${fit.afterMm} mm`);
  for (let i = 0; i < cage.pinned.length; i++) if (cage.pinned[i]) assert.equal(Math.hypot(fit.delta[i * 3], fit.delta[i * 3 + 1], fit.delta[i * 3 + 2]), 0);
  // one landmark thrown 5 cm off: the robust fit lets it go instead of tearing the surface toward it
  const bad = [...lm]; bad[30] += 0.05 * 12.5;
  const plain = fitCageToLandmarks(cage, levels, binding, bad, undefined, { stiffness: 1 }), robust = fitCageRobust(cage, levels, binding, bad, undefined, { stiffness: 1 });
  const peak = (d: Float32Array) => { let m = 0; for (let i = 0; i < d.length; i += 3) m = Math.max(m, Math.hypot(d[i], d[i + 1], d[i + 2])); return m; };
  assert.ok(robust.dropped >= 1 && peak(robust.delta) < peak(plain.delta) * 0.6, `peak ${peak(plain.delta)} → ${peak(robust.delta)}`);
  assert.throws(() => fitCageToLandmarks(cage, levels, { ...binding, vertices: 5 }, lm));
});

test('outlines: bare-skin edges place the surface; hair only pulls in what pokes out', () => {
  const cage = extractHeadCage(body()), L = buildHeadLevels(cage, 1)[1], n = L.position.length / 3;
  // a straight-on camera, 1000 px per metre, picture y down
  const M = [[1000, 0, 0], [0, -1000, 0]], t = [200, 400];
  const rowsFor = (scaleX: number, skin: boolean): OutlineFrame['rows'] => {
    const lo = new Map<number, number>(), hi = new Map<number, number>();
    for (let i = 0; i < n; i++) { if (L.pinned[i]) continue; const y = Math.round((t[1] - 1000 * L.position[i * 3 + 1]) / 2) * 2, x = 1000 * L.position[i * 3] * scaleX + t[0];
      lo.set(y, Math.min(lo.get(y) ?? Infinity, x)); hi.set(y, Math.max(hi.get(y) ?? -Infinity, x)); }
    return [...lo.keys()].sort((a, b) => a - b).map((y) => [y, lo.get(y)!, hi.get(y)!, skin, skin]);
  };
  const frame = (rows: OutlineFrame['rows']): OutlineFrame => ({ frame: 0, theta: 0, M, t, rows });
  // the person's head is 10% narrower, bare skin: every row asks its outermost vertices to come in
  const narrow = outlineConstraints(L, L.position, [frame(rowsFor(0.9, true))]);
  assert.ok(narrow.cons.length >= 30 && narrow.rmsMm > 2, `${narrow.cons.length} constraints, ${narrow.rmsMm} mm, ${narrow.rows} rows`);
  let inward = 0;
  for (const c of narrow.cons) { const x = L.position[c.vertex * 3]; if (Math.abs(c.target[0]) < Math.abs(x) + 1e-9) inward++;
    assert.ok(Math.abs(c.target[1] - L.position[c.vertex * 3 + 1]) < 1e-9 && Math.abs(c.target[2] - L.position[c.vertex * 3 + 2]) < 1e-9, 'moved sideways only'); }
  assert.ok(inward > narrow.cons.length * 0.95);
  // the same outline but wider and hairy: the surface is somewhere inside, nothing is asked
  assert.equal(outlineConstraints(L, L.position, [frame(rowsFor(1.2, false))]).cons.length, 0);
  // hairy and narrower than the head: the head pokes out through the hair, so it is pulled in, at half weight
  const poke = outlineConstraints(L, L.position, [frame(rowsFor(0.9, false))]);
  assert.ok(poke.cons.length >= 30 && poke.cons.every((c) => Math.abs(c.w - narrow.cons[0].w / 2) < 1e-9));
  // an outline that already fits asks for (almost) nothing
  assert.ok(outlineConstraints(L, L.position, [frame(rowsFor(1, true))]).rmsMm < 0.6);
});

test('a refined head on the body keeps every body vertex id, stays closed at the cut, and upsamples cage data', async () => {
  const { planHeadRefine, upsampleOnBody, spreadToAppended } = await import('../playkit/head/refineBody');
  const b = body(), nv = b.position.length / 3, plan = planHeadRefine(b, { level: 1 });
  const nCage = plan.cage.bodyVertex.length;
  assert.equal(plan.bodyCount, nv);
  assert.equal(plan.count, nv + plan.head.position.length / 3 - nCage);
  // cage vertices keep their body ids; appended ones follow the body's own
  for (let i = 0; i < nCage; i++) assert.equal(plan.bodyId[i], plan.cage.bodyVertex[i]);
  assert.equal(plan.bodyId[nCage], nv);
  // triangles: the body's own outside the head, four for each of the head's
  const headTris = plan.cage.index.length / 3, bodyTris = b.index.length / 3;
  assert.equal(plan.index.length / 3, bodyTris - headTris + headTris * 4 + 16);                 // + the 16 body triangles along the cut, each split in two
  for (const v of plan.index) assert.ok(v < plan.count);
  // the mesh is still closed along the cut: positions of the whole refined body, welded, have no edge used once
  // other than the body's own open ends (the tube's foot and the hole at the pole)
  const pos = new Float32Array(plan.count * 3); pos.set(b.position);
  for (let i = 0; i < plan.bodyId.length; i++) pos.set(plan.head.position.subarray(i * 3, i * 3 + 3), plan.bodyId[i] * 3);
  const open = (position: Float32Array, index: Uint32Array) => {
    const { point } = weld(position), n = new Map<string, number>();
    for (let t = 0; t < index.length; t += 3) for (const [x, y] of [[0, 1], [1, 2], [2, 0]]) { const i = point[index[t + x]], j = point[index[t + y]]; const k = i < j ? `${i},${j}` : `${j},${i}`; n.set(k, (n.get(k) ?? 0) + 1); }
    return [...n.values()].filter((c) => c === 1).length;
  };
  assert.equal(open(pos, plan.index), 16 + 32);                                 // only the body's own open ends: the tube's foot (16 edges) and the hole at the pole, now in the head (32)
  // a constant shift of the cage comes up as the same shift everywhere on the head except the pinned cut
  const data = new Float32Array(plan.count * 3);
  for (let i = 0; i < nCage; i++) if (!plan.cage.pinned[i]) data[plan.cage.bodyVertex[i] * 3 + 1] = 0.01;
  upsampleOnBody(plan, data, 3);
  let moved = 0;
  for (let i = 0; i < plan.bodyId.length; i++) { const y = data[plan.bodyId[i] * 3 + 1]; assert.ok(y >= -1e-6 && y <= 0.01 + 1e-6); if (y > 0.0099) moved++; }
  assert.ok(moved > plan.bodyId.length * 0.6);
  // per-vertex values that are not smoothed reach the appended vertices from their parents
  const m = new Map<number, number>(); for (let i = 0; i < nCage; i++) m.set(plan.cage.bodyVertex[i], 2);
  spreadToAppended(plan, (v) => m.get(v), (x, y) => (x + y) / 2, (v, x) => m.set(v, x));
  for (let v = nv; v < plan.count; v++) assert.equal(m.get(v), 2);
});
