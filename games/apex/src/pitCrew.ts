// The people of the pit lane: figures in overalls and closed helmets, baked from our own body model (tools/pit/bakeCrew.ts) in the working poses of a stop. The player's
// crew are drawn full and shift their weight (two poses a breath apart, blended by the graphics card); the other teams' are light still shapes. Two draws for everyone.
import * as THREE from 'three/webgpu';

interface Shape { name: string; far: boolean; n: number; tris: number; pos: number; dpos: number; nor: number; col: number; idx: number }
type Read = { pos: Int16Array; dpos: Int16Array | null; nor: Int8Array; col: Uint8Array; idx: Uint16Array };
let shapes: Promise<Map<string, Read> | null> | null = null;
const load = (): Promise<Map<string, Read> | null> => (shapes ??= (async () => {
  const r = await fetch('/games/apex/pit/crew.bin'); if (!r.ok) throw new Error('pit crew ' + r.status); const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true), at = 4 + n, m = new Map<string, Read>();
  for (const s of JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Shape[]) m.set(s.name + (s.far ? ':far' : ''), { pos: new Int16Array(b, at + s.pos, s.n * 3), dpos: s.dpos < 0 ? null : new Int16Array(b, at + s.dpos, s.n * 3), nor: new Int8Array(b, at + s.nor, s.n * 3), col: new Uint8Array(b, at + s.col, s.n * 4), idx: new Uint16Array(b, at + s.idx, s.tris * 3) });
  return m;
})().catch((e) => { shapes = null; console.warn('[apex] pit crew', e); return null; }));

type Place = (x: number, y: number, z: number, turn?: number) => THREE.Matrix4;
interface Member { shape: string; m: THREE.Matrix4; team: number; full: boolean; beat: 0 | 1 }
/** where each works, in bay space (pitGear.ts: x across, z from the lane at -7 to the back wall at 7), and which way they face (0: into the bay, pi: out to the lane) */
const FULL: [string, number, number, number][] = [
  ['gun', -2.3, -5.2, 2.2], ['gun', 2.4, -4.9, -2.3], ['wheel', -3.5, -5.0, 2.75], ['wheel', 3.6, -4.7, -2.7], ['board', 0.4, -7.2, Math.PI - 0.3], ['tablet', 3.7, 0.6, -2.1], ['watch', -3.3, 0.2, 2.5], ['tablet', -1.6, 5.2, 0.25],
];
const LIGHT: [string, number, number, number][][] = [[['watch', -3.2, -6.1, 2.9], ['wheel', 2.8, -5.6, -2.7]], [['tablet', 3.0, -6.0, -2.8], ['gun', -2.2, -5.4, 2.4], ['wheel', -3.6, -5.2, 2.9]], [['watch', 2.9, -6.2, -2.9], ['board', -1.2, -6.9, 2.9]]];

export class PitCrew {
  private members: Member[] = [];
  bay(place: Place, team: number, seed: number, full: boolean): void {
    (full ? FULL : LIGHT[seed % LIGHT.length]).forEach(([shape, x, z, turn], i) => this.members.push({ shape, m: place(x, 0.055, z, turn), team, full, beat: (i % 2) as 0 | 1 }));
  }
  /** the figures go into `group` once their file is here (it is small, and asked for as soon as a circuit's pit lane is planned) */
  build(group: THREE.Group, added: (o: THREE.Object3D) => void): { dispose(): void } {
    let gone = false; const made: THREE.Mesh[] = [], mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    void load().then((all) => {
      if (!all || gone) return;
      for (const full of [true, false]) {
        const who = this.members.filter((w) => w.full === full), parts = who.map((w) => all.get(w.shape + (full ? '' : ':far'))!); if (!who.length) continue;
        const n = parts.reduce((a, p) => a + p.pos.length, 0), pos = new Float32Array(n), nor = new Float32Array(n), col = new Float32Array(n), idx = new Uint32Array(parts.reduce((a, p) => a + p.idx.length, 0)), move = full ? [new Float32Array(n), new Float32Array(n)] : [], v = new THREE.Vector3(), T = new THREE.Color(), c = new THREE.Color(); let o = 0, q = 0;
        who.forEach((w, k) => {
          const p = parts[k], base = o / 3; T.setHex(w.team);
          for (let i = 0; i < p.pos.length; i += 3, o += 3) {
            v.set(p.pos[i], p.pos[i + 1], p.pos[i + 2]).multiplyScalar(1e-4).applyMatrix4(w.m).toArray(pos, o); v.set(p.nor[i], p.nor[i + 1], p.nor[i + 2]).transformDirection(w.m).toArray(nor, o);
            const j = (i / 3) * 4, t = p.col[j + 3] / 255; c.setRGB(p.col[j] / 255, p.col[j + 1] / 255, p.col[j + 2] / 255, THREE.SRGBColorSpace).lerp(T, t * 0.94).toArray(col, o);
            if (full && p.dpos) { const L = Math.hypot(p.dpos[i], p.dpos[i + 1], p.dpos[i + 2]) / 30000; if (L > 0) v.set(p.dpos[i], p.dpos[i + 1], p.dpos[i + 2]).transformDirection(w.m).multiplyScalar(L).toArray(move[w.beat], o); }
          }
          for (let i = 0; i < p.idx.length; i++) idx[q++] = base + p.idx[i];
        });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
        if (full) { g.morphAttributes.position = move.map((a) => new THREE.BufferAttribute(a, 3)); g.morphTargetsRelative = true; } g.computeBoundingSphere();
        const m = new THREE.Mesh(g, mat); m.name = full ? 'pit-crew' : 'pit-crews'; m.receiveShadow = true; m.castShadow = full; made.push(m);
        if (full) { m.updateMorphTargets(); const w = m.morphTargetInfluences!; m.onBeforeRender = () => { const t = performance.now() / 1000; w[0] = 0.5 + 0.38 * Math.sin(t * 0.9) + 0.12 * Math.sin(t * 2.3); w[1] = 0.5 + 0.36 * Math.sin(t * 0.7 + 2.1) + 0.14 * Math.sin(t * 1.9 + 1); }; }
        group.add(m); added(m);
      }
    });
    return { dispose: () => { gone = true; for (const m of made) m.geometry.dispose(); mat.dispose(); } };
  }
}
