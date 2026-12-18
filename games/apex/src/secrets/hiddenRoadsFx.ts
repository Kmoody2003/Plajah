import { tunnelLining } from '../tunnelLining';
import { buildTunnelKit, tunnelRenderCfg } from '../tunnelKit';
// Hidden roads in the world: the tunnels (a lined tube with lamps, the rock lid over the cutting, a concrete headwall round each portal) and the
// discovery (a road is off the map, the satnav and the signs until a driver is on it; the first drive into a tunnel is its own find). The road
// surfaces themselves are laid by buildScenicRoads() like any designed road.
import * as THREE from 'three';
import { LID_HALF, LID_U, leftNormal, nearestSample, type HiddenRoad } from './hiddenRoads';

const WALL = 4.6, RISE = 2.6;          // the tube: vertical walls, then an elliptical arch

/** the tube's inside outline across the road (s along the left normal, h above the road), wall to arch to wall */
function tubeProfile(hw: number): [number, number][] {
  const p: [number, number][] = [[-hw, -0.25], [-hw, WALL]];
  for (let k = 1; k < 10; k++) { const t = Math.PI * (k / 10); p.push([-hw * Math.cos(t), WALL + RISE * Math.sin(t)]); }
  p.push([hw, WALL], [hw, -0.25]);
  return p;
}

export interface HiddenHost { scene: THREE.Scene; banner: (text: string, kind: string, ms?: number) => void; discover: (key: string) => boolean; known: (key: string) => boolean }

export class HiddenRoads {
  readonly group = new THREE.Group();
  private hash = new Map<number, number[]>();       // 32 m cells -> [road, sample, ...]
  private lastCheck = 0;
  onFind: ((r: HiddenRoad) => void) | null = null;

  constructor(private host: HiddenHost, readonly roads: HiddenRoad[]) {
    this.group.name = 'hidden-roads';
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8b877f, roughness: 0.92, side: THREE.DoubleSide });
    const rock = new THREE.MeshStandardMaterial({ color: 0x6b6152, roughness: 1, side: THREE.DoubleSide });
    const head = new THREE.MeshStandardMaterial({ color: 0x9a958b, roughness: 0.85 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x332a1a, emissive: 0xffc070, emissiveIntensity: 2.2 });
    const lampGeo = new THREE.BoxGeometry(0.5, 0.12, 1.6);
    const lamps: THREE.Matrix4[] = [];
    roads.forEach((r, ri) => {
      for (let i = 0; i < r.xz.length; i++) { const k = this.key(r.xz[i][0], r.xz[i][1]); let l = this.hash.get(k); if (!l) { l = []; this.hash.set(k, l); } l.push(ri, i); }
      for (const t of r.tunnels) {
        const hw = r.half + 2.2, prof = tubeProfile(hw);
        // the tube, from a little outside each portal
        const a = Math.max(0, t.from - 1), b = Math.min(r.xz.length - 1, t.to + 1);
        const pos: number[] = [], idx: number[] = [], m = prof.length;
        for (let i = a; i <= b; i++) {
          const [nx, nz] = leftNormal(r.xz, i), p = r.xz[i];
          for (const [s, h] of prof) pos.push(p[0] + nx * s, r.y[i] + h, p[1] + nz * s);
          if ((i - a) % 3 === 0 && i > a && i < b) {           // a lamp in the crown every 12 m
            const o = new THREE.Object3D(); o.position.set(p[0], r.y[i] + WALL + RISE - 0.1, p[1]); o.rotation.y = Math.atan2(-nz, nx) + Math.PI / 2; o.updateMatrix(); lamps.push(o.matrix.clone());
          }
        }
        for (let q = 0; q < b - a; q++) for (let k = 0; k < m - 1; k++) { const o = q * m + k, n = o + m; idx.push(o, n, o + 1, o + 1, n, n + 1); }
        const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tg.setIndex(idx); tg.computeVertexNormals();
        const tube = new THREE.Mesh(tg, tunnelLining(tg,m,0,concrete.color.getHex())); tube.name = `tunnel:${r.id}`; tube.receiveShadow = true; tube.castShadow = !tunnelRenderCfg.off; tube.userData.cols = m; tube.userData.drop = 0.25; this.group.add(tube);
        // fitted out (tunnelKit.ts): sealed floor over the shoulders to the wall, tiles, sodium luminaires, jet fans, exits, SOS niches, signals, name plates
        const rings: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
        for (let i = t.from; i <= t.to; i++) { const [nx, nz] = leftNormal(r.xz, i); rings.push({ x: r.xz[i][0], y: r.y[i], z: r.xz[i][1], nx, nz }); }
        if (rings.length > 2) this.group.add(buildTunnelKit({ id: `${r.id}:${t.from}`, name: r.name, rings, roadHalf: r.half, wallHalf: hw, wallH: WALL, rise: RISE, lift: 0.19, plateOut: 1.25, plateY: WALL + RISE + 0.75, footHalf: LID_HALF + 2, lamp: 'sodium' }).group);
        // the rock lid over the cutting: the natural ground across the road, never lower than the tube's crown plus a metre and a half of rock,
        // its edges tucked under the untouched hillside
        const lp: number[] = [], li: number[] = [], U = LID_U.length;
        for (let i = t.from; i <= t.to; i++) {
          const [nx, nz] = leftNormal(r.xz, i), p = r.xz[i], row = r.lid[i];
          LID_U.forEach((u, k) => {
            const nat = row.length ? row[k] : r.y[i] + 12;
            const y = Math.abs(u) >= 0.99 ? nat - 2 : Math.max(nat, Math.abs(u) <= 0.5 ? r.y[i] + WALL + RISE + 1.5 : -Infinity);
            lp.push(p[0] + nx * u * LID_HALF, y, p[1] + nz * u * LID_HALF);
          });
        }
        for (let q = 0; q < t.to - t.from; q++) for (let k = 0; k < U - 1; k++) { const o = q * U + k, n = o + U; li.push(o, o + 1, n, o + 1, n + 1, n); }
        const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setIndex(li); lg.computeVertexNormals();
        const lid = new THREE.Mesh(lg, rock); lid.name = `tunnel-lid:${r.id}`; lid.receiveShadow = true; lid.castShadow = true; this.group.add(lid);
        // a concrete headwall round each portal: the lid's outline down to below the road, with the tube's arch cut out of it
        for (const end of [t.from, t.to]) {
          const row = r.lid[end], y0 = r.y[end];
          const top = LID_U.map((u, k) => [u * LID_HALF, Math.max((row.length ? row[k] : y0 + 12) - y0, Math.abs(u) <= 0.5 ? WALL + RISE + 1.5 : 1.5)] as [number, number]);
          const sh = new THREE.Shape();
          sh.moveTo(-LID_HALF, -1.5); for (const [s, h] of top) sh.lineTo(s, Math.min(h, WALL + RISE + 6)); sh.lineTo(LID_HALF, -1.5); sh.closePath();
          const hole = new THREE.Path(); const hp = tubeProfile(hw).map(([s, h]) => [s, Math.max(-0.05, h)] as [number, number]);
          hole.moveTo(hp[0][0], hp[0][1]); for (let k = 1; k < hp.length; k++) hole.lineTo(hp[k][0], hp[k][1]); hole.closePath(); sh.holes.push(hole);
          const g = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: false });
          const [nx, nz] = leftNormal(r.xz, end), fx = nz, fz = -nx;       // along the road (left normal turned back)
          const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(nx, 0, nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-fx, 0, -fz));
          basis.setPosition(r.xz[end][0] - fx * 0.6 * (end === t.from ? -1 : 1), y0, r.xz[end][1] - fz * 0.6 * (end === t.from ? -1 : 1));
          g.applyMatrix4(basis);
          const hm = new THREE.Mesh(g, head); hm.name = `portal:${r.id}`; hm.castShadow = true; hm.receiveShadow = true; this.group.add(hm);
        }
      }
    });
    if (lamps.length) { const im = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length); lamps.forEach((mm, i) => im.setMatrixAt(i, mm)); im.name = 'tunnel-lamps'; this.group.add(im); }
    host.scene.add(this.group);
  }

  private key(x: number, z: number): number { return (Math.floor(x / 32) + 4096) * 8192 + Math.floor(z / 32) + 4096; }

  /** roads (and tunnels) a driver has found */
  found(): HiddenRoad[] { return this.roads.filter((r) => this.host.known('road:' + r.id)); }

  /** where the car is: on a hidden road the first time, it is found (on the map from then); the first drive into a tunnel is its own find */
  step(x: number, z: number): void {
    const now = performance.now(); if (now - this.lastCheck < 250) return; this.lastCheck = now;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this.hash.get(this.key(x + a * 32, z + b * 32)); if (!l) continue;
      for (let q = 0; q < l.length; q += 2) {
        const r = this.roads[l[q]], i = l[q + 1], p = r.xz[i];
        if (Math.hypot(p[0] - x, p[1] - z) > r.half + 3) continue;
        if (this.host.discover('road:' + r.id)) {
          this.host.banner(`DISCOVERED · ${r.name.toUpperCase()}${r.note ? ' · ' + r.note : ''}`, 'gold', 3600);
          this.onFind?.(r);
        }
        const t = r.tunnels.find((tt) => i >= tt.from && i <= tt.to);
        if (t && this.host.discover(`tunnel:${r.id}:${t.from}`)) this.host.banner(`SECRET TUNNEL · ${Math.round((t.to - t.from) * 4)} m under the hill`, 'gold', 3200);
        return;
      }
    }
  }

  /** is a point on a hidden road the driver has not found yet (the map and the satnav leave it out) */
  hiddenAt(x: number, z: number): boolean {
    const l = this.hash.get(this.key(x, z)); if (!l) return false;
    for (let q = 0; q < l.length; q += 2) { const r = this.roads[l[q]]; if (!this.host.known('road:' + r.id) && nearestSample(r, x, z).d < r.half + 6) return true; }
    return false;
  }
}
