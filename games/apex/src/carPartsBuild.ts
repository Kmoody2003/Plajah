// carPartsBuild.ts: a textured car's body from its file: the parts in the car's own frame, their normals faired, the panels, mirrors, plates and joints fitted.
// Only sums on geometry, so carParts.worker.ts runs it on another core while the menu or the race show stays on screen (carParts.ts).
import * as THREE from 'three';
import { fitSovereignPanels } from './sovereignPanels';
import { fitChampionship, formRaceJoints } from './championshipFit';
import { projectSovereignLights, fitSovereignOutlets, fitHeroPlate } from './sovereignOptics';
import { fitSovereignMirrors } from './sovereignMirrors';
import { refineGtr } from './gtrRefinement';
import type { ScanSpec } from './scancar';

export type Parts = Record<string, THREE.BufferGeometry>;
export interface CarPartsJob { url: string; file: string; spec: ScanSpec; align: number[] | null; coachwork: boolean; zoneDir: boolean; liveryAtlas: boolean; racePaint: boolean }

// Textured shells (game_ready.py): one normal per position across every primitive of a LOD file (so UV seams, the paint / trim
// border and the panel cuts never crease), then a light crease-preserving fairing. 12-17: the five paint-split shells (aurelia, corsair,
// legacy_gtr, solstice_r, sovereign) shipped normals split along their UV seams (a third of the vertices >5 deg off their twin at the same
// position, a fifth >20 deg), which read as hard-edged dark/light blotches in the clearcoat; every image-to-mesh shell also carries ~15 deg
// (p90) of facet noise between neighbours that broke reflections into patches. Character lines sharper than ~44 deg stay sharp.
export function fairShellNormals(geos: THREE.BufferGeometry[], passes = 2): void {
  const keyToId = new Map<number, number>();
  const ids: Int32Array[] = [];
  let uniq = 0;
  for (const geo of geos) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const id = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      // 0.5 mm grid, 15 bits per axis (+-8 m): an exact integer key below 2^53
      const k = (Math.round(pos.getX(i) * 2000) + 16384) * 1073741824 + (Math.round(pos.getY(i) * 2000) + 16384) * 32768 + (Math.round(pos.getZ(i) * 2000) + 16384);
      let u = keyToId.get(k);
      if (u === undefined) { u = uniq++; keyToId.set(k, u); }
      id[i] = u;
    }
    ids.push(id);
  }
  const acc = new Float64Array(uniq * 3);
  const cnt = new Float64Array(uniq);
  const deg = new Int32Array(uniq + 1);
  const tri = (geo: THREE.BufferGeometry, f: (a: number, b: number, c: number) => void): void => {
    const idx = geo.index ? geo.index.array : null;
    const n = idx ? idx.length : (geo.getAttribute('position') as THREE.BufferAttribute).count;
    for (let t = 0; t + 2 < n; t += 3) f(idx ? idx[t] : t, idx ? idx[t + 1] : t + 1, idx ? idx[t + 2] : t + 2);
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3();
  geos.forEach((geo, gi) => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, id = ids[gi];
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    // the shipped normals come from the denser source mesh: average them over the twins at each position (a face-normal rebuild of the
    // decimated LOD doubles its facet noise); a file without normals falls back to area-weighted face normals
    if (nrm) for (let i = 0; i < id.length; i++) { const u = id[i]; acc[u * 3] += nrm.getX(i); acc[u * 3 + 1] += nrm.getY(i); acc[u * 3 + 2] += nrm.getZ(i); cnt[u]++; }
    tri(geo, (i0, i1, i2) => {
      if (!nrm) {
        a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
        b.sub(a); e.subVectors(c, a); b.cross(e);
        for (const u of [id[i0], id[i1], id[i2]]) { acc[u * 3] += b.x; acc[u * 3 + 1] += b.y; acc[u * 3 + 2] += b.z; cnt[u] = 0; }
      }
      deg[id[i0] + 1] += 2; deg[id[i1] + 1] += 2; deg[id[i2] + 1] += 2;
    });
  });
  // twins facing opposite ways (both skins of a zero-thickness fin) would cancel: those keep their own normals and stay out of the fairing
  const keep = new Uint8Array(uniq);
  for (let u = 0; u < uniq; u++) if (cnt[u] > 1 && Math.hypot(acc[u * 3], acc[u * 3 + 1], acc[u * 3 + 2]) < 0.5 * cnt[u]) keep[u] = 1;
  for (let u = 0; u < uniq; u++) deg[u + 1] += deg[u];
  const adj = new Int32Array(deg[uniq]);
  const fill = deg.slice(0, uniq);
  geos.forEach((geo, gi) => {
    const id = ids[gi];
    tri(geo, (i0, i1, i2) => {
      const u0 = id[i0], u1 = id[i1], u2 = id[i2];
      adj[fill[u0]++] = u1; adj[fill[u0]++] = u2; adj[fill[u1]++] = u0; adj[fill[u1]++] = u2; adj[fill[u2]++] = u0; adj[fill[u2]++] = u1;
    });
  });
  let cur = new Float32Array(uniq * 3), nxt = new Float32Array(uniq * 3);
  for (let u = 0; u < uniq; u++) {
    const x = acc[u * 3], y = acc[u * 3 + 1], z = acc[u * 3 + 2], l = Math.hypot(x, y, z) || 1;
    cur[u * 3] = x / l; cur[u * 3 + 1] = y / l; cur[u * 3 + 2] = z / l;
  }
  for (let p = 0; p < passes; p++) {
    for (let u = 0; u < uniq; u++) {
      const nx = cur[u * 3], ny = cur[u * 3 + 1], nz = cur[u * 3 + 2];
      let sx = nx * 1.4, sy = ny * 1.4, sz = nz * 1.4;
      for (let k = keep[u] ? deg[u + 1] : deg[u]; k < deg[u + 1]; k++) {
        const v = adj[k]; if (keep[v]) continue;
        const vx = cur[v * 3], vy = cur[v * 3 + 1], vz = cur[v * 3 + 2];
        const d = nx * vx + ny * vy + nz * vz;
        if (d > 0.72) { const w = (d - 0.72) / 0.28; sx += vx * w; sy += vy * w; sz += vz * w; }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      nxt[u * 3] = sx / l; nxt[u * 3 + 1] = sy / l; nxt[u * 3 + 2] = sz / l;
    }
    const tmp = cur; cur = nxt; nxt = tmp;
  }
  geos.forEach((geo, gi) => {
    const id = ids[gi], nm = new Float32Array(id.length * 3), own = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < id.length; i++) {
      const u = id[i];
      // a twin more than 60 deg off the welded normal is a real hard edge (a sill, a lamp bezel): it stays sharp
      if (own && (keep[u] || own.getX(i) * cur[u * 3] + own.getY(i) * cur[u * 3 + 1] + own.getZ(i) * cur[u * 3 + 2] < 0.5)) {
        nm[i * 3] = own.getX(i); nm[i * 3 + 1] = own.getY(i); nm[i * 3 + 2] = own.getZ(i); continue;
      }
      nm[i * 3] = cur[u * 3]; nm[i * 3 + 1] = cur[u * 3 + 1]; nm[i * 3 + 2] = cur[u * 3 + 2];
    }
    geo.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
  });
}

/** in steps, so a page without workers can spread it over frames */
export function* buildCarParts(scene: THREE.Object3D, job: CarPartsJob): Generator<void, Parts> {
  const { file, spec, coachwork, zoneDir, liveryAtlas, racePaint } = job, alignMat = job.align ? new THREE.Matrix4().fromArray(job.align) : null;
  const parts: Parts = {};
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const key = (m.name || m.parent?.name || 'trim').replace(/\.\d+$/, '');
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld); if (alignMat) g.applyMatrix4(alignMat); parts[parts[key] ? `${key}#${m.id}` : key] = g;
  });
  yield;
  // zone files ship their normals faired offline (car_zones.py: same radius in metres on every LOD, trim kept crisp)
  if (coachwork && spec.id === 'legacy_gtr') refineGtr(parts, file);
  if (zoneDir && spec.id === 'sovereign') { fitSovereignPanels(parts, file); yield; fitSovereignMirrors(parts, file); projectSovereignLights(parts); fitSovereignOutlets(parts, file); fitHeroPlate(parts, file); }
  if (zoneDir && !liveryAtlas) return parts;
  // seam-welded, faired normals (fairShellNormals)
  if (liveryAtlas) {                                                        // keep hard trim edges from pulling the clearcoat normals across paint seams
    fairShellNormals([parts.paint, parts.trim], file === 'lod0' ? 4 : 2);
    if (parts.glass) fairShellNormals([parts.glass], 5);
  } else if (racePaint) {
    const panels = Object.entries(parts);
    for (const paint of [true, false]) {
      const surfaces = panels.filter(([key]) => /(^|_)paint$/.test(key.split('#')[0]) === paint).map(([, g]) => g);
      if (surfaces.length) { fairShellNormals(surfaces, paint && file === 'lod0' ? 4 : 2); yield; }
    }
  } else fairShellNormals(Object.values(parts));
  yield;
  if (liveryAtlas) fitChampionship(spec, parts, file);
  if (liveryAtlas || racePaint) formRaceJoints(spec, parts, file);
  return parts;
}

// ---------- across the worker boundary: plain arrays, handed over rather than copied ----------
interface PackedAttr { name: string; array: ArrayBufferView; size: number; norm: boolean }
export interface PackedGeo { key: string; attrs: PackedAttr[]; index: ArrayBufferView | null; groups: THREE.BufferGeometry['groups']; range: [number, number]; userData: Record<string, unknown> }
export function packParts(parts: Parts): { geos: PackedGeo[]; transfer: ArrayBuffer[] } {
  const seen = new Set<ArrayBuffer>();
  const own = (a: ArrayBufferView): ArrayBufferView => {                    // an array that shares its memory with another (glTF buffer views) gets its own
    const t = a as Float32Array; let r = t;
    if (t.byteLength !== t.buffer.byteLength || seen.has(t.buffer as ArrayBuffer)) r = t.slice() as Float32Array;
    seen.add(r.buffer as ArrayBuffer); return r;
  };
  const geos = Object.entries(parts).map(([key, g]): PackedGeo => ({ key,
    attrs: Object.entries(g.attributes).map(([name, a]) => {
      if ((a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) a = (a as unknown as THREE.InterleavedBufferAttribute).clone() as unknown as THREE.BufferAttribute;   // (without a target it de-interleaves)
      return { name, array: own(a.array as unknown as ArrayBufferView), size: a.itemSize, norm: a.normalized };
    }),
    index: g.index ? own(g.index.array as unknown as ArrayBufferView) : null, groups: g.groups.map((x) => ({ ...x })), range: [g.drawRange.start, g.drawRange.count], userData: JSON.parse(JSON.stringify(g.userData)) as Record<string, unknown> }));
  return { geos, transfer: [...seen] };
}
export function unpackParts(geos: PackedGeo[]): Parts {
  const out: Parts = {};
  for (const p of geos) {
    const g = out[p.key] = new THREE.BufferGeometry();
    for (const a of p.attrs) g.setAttribute(a.name, new THREE.BufferAttribute(a.array as Float32Array, a.size, a.norm));
    if (p.index) g.setIndex(new THREE.BufferAttribute(p.index as Uint32Array, 1));
    for (const x of p.groups) g.addGroup(x.start, x.count, x.materialIndex);
    g.setDrawRange(p.range[0], p.range[1] ?? Infinity); g.userData = p.userData;
  }
  return out;
}
