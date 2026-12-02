// Cuttings in Vesselbound: where a graded road (services/gamestudio/grading.ts) digs below the level's own ground,
// the level's floor over the trench must not be drawn. Every level material gets a mask: a fragment is dropped when
// it lies between a cutting's dug surface and a little above the ground that was there. Things standing taller
// than that (walls, trunks, rocks) stay. The trench itself is the sculpt mesh (sculptMesh.ts), which isn't masked.
// Shared by the World view (studioMain.ts) and Play (main.ts). Collision does the same in collision.ts (setCut).
//
// The mask reads a float texture of grid points (dug surface, old ground) updated in place, so moving a road only
// re-uploads the texture: no shader rebuild.

import * as THREE from 'three/webgpu';
import { floor, positionWorld, texture, uniform, vec2 } from 'three/tsl';
import { parseKey } from '../../../../services/gamestudio/sculpt';
import type { Cut } from '../../../../services/gamestudio/grading';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Grid points the mask covers on a side (at 1 m cells, 512 m: cuttings past that keep their floor). */
const SIZE = 512;
const NONE_TOP = 1e5, NONE_GROUND = -1e5;
const STUDIO_BITS = /^(instance:|studio-)/;

export class GroundCutMask {
  private readonly data = new Float32Array(SIZE * SIZE * 2);
  private readonly tex: THREE.DataTexture;
  /** (grid i of texel 0, grid j of texel 0, cell size): texel t holds grid point i0 + t */
  private readonly origin = uniform(new THREE.Vector3(0, 0, 1));
  readonly node: N;
  private readonly masked = new WeakSet<THREE.Material>();
  private any = false;

  constructor() {
    this.clear();
    this.tex = new THREE.DataTexture(this.data, SIZE, SIZE, THREE.RGFormat, THREE.FloatType);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.needsUpdate = true;
    const P: N = positionWorld;
    const o: N = this.origin;
    const fx: N = P.x.div(o.z).sub(o.x), fz: N = P.z.div(o.z).sub(o.y);
    const i: N = floor(fx), j: N = floor(fz), u: N = fx.sub(i), v: N = fz.sub(j);
    const at = (di: number, dj: number): N => texture(this.tex, vec2(i.add(di + 0.5).div(SIZE), j.add(dj + 0.5).div(SIZE)));
    const a = at(0, 0), b = at(1, 0), c = at(0, 1), d = at(1, 1);
    const lerp2 = (ch: 'r' | 'g'): N => a[ch].mul(u.oneMinus()).add(b[ch].mul(u)).mul(v.oneMinus()).add(c[ch].mul(u.oneMinus()).add(d[ch].mul(u)).mul(v));
    const top = lerp2('r'), ground = lerp2('g');
    // keep the fragment unless it's in the dug-away band (next to a point with no cut, `top` is huge: kept)
    this.node = P.y.lessThanEqual(top.add(0.03)).or(P.y.greaterThanEqual(ground.add(0.3)));
  }

  private clear() {
    for (let k = 0; k < SIZE * SIZE; k++) { this.data[k * 2] = NONE_TOP; this.data[k * 2 + 1] = NONE_GROUND; }
  }

  /** Show these cuttings (null or empty: none). Returns whether any are shown. */
  update(cuts: Map<string, Cut> | null | undefined, cell: number): boolean {
    if (!cuts?.size) {
      if (this.any) { this.clear(); this.tex.needsUpdate = true; this.any = false; }
      return false;
    }
    let i0 = Infinity, j0 = Infinity;
    for (const k of cuts.keys()) { const [i, j] = parseKey(k); if (i < i0) i0 = i; if (j < j0) j0 = j; }
    // a border of uncut texels round the edge (the texture clamps to its edge outside)
    i0 -= 2; j0 -= 2;
    this.clear();
    for (const [k, c] of cuts) {
      const [i, j] = parseKey(k);
      const ti = i - i0, tj = j - j0;
      if (ti < 1 || tj < 1 || ti >= SIZE - 1 || tj >= SIZE - 1) continue;
      this.data[(tj * SIZE + ti) * 2] = c.top;
      this.data[(tj * SIZE + ti) * 2 + 1] = c.ground;
    }
    this.origin.value.set(i0, j0, cell);
    this.tex.needsUpdate = true;
    this.any = true;
    return true;
  }

  /** Mask every material of the level's own meshes (once each; the Studio's own pieces, paths and sculpt are left alone). */
  apply(group: THREE.Object3D) {
    const walk = (o: THREE.Object3D) => {
      if (o !== group && STUDIO_BITS.test(o.name)) return;
      const m = o as THREE.Mesh;
      if (m.isMesh) for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as Array<THREE.Material & { maskNode?: N }>) {
        if (!mat || this.masked.has(mat) || mat.userData.shared) continue;
        this.masked.add(mat);
        mat.maskNode = mat.maskNode ? mat.maskNode.and(this.node) : this.node;
        mat.needsUpdate = true;
      }
      for (const c of o.children) walk(c);
    };
    walk(group);
  }
}
