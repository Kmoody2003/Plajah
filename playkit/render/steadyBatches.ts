/**
 * Keeps a BatchedMesh's draw list still while a headset's chip draws with it.
 *
 * three.js keeps ONE list per batch. The shadow pass writes the list as the sun sees it, the picture writes it again as the eye sees it, both into the same
 * texture, in the middle of drawing. A chip that draws in tiles (Quest, Android phones) finishes a pass long after it was asked for, so the list it reads may
 * no longer be the one it was given: whole buildings come and go. Here the shadow pass has a list of its own, and the picture's list is written and sent
 * before the picture is begun. A batch with a list-maker of its own (`onBeforeRender` set on it: SurfaceArrayBatch) gets the same.
 *
 * The bones of skinned meshes go the same way: sent before the picture, not in the middle of it. Any picture or list that is sent while a pass is being
 * recorded makes such a chip break the pass off, or draw a surface half with the old data: cars and buildings with holes in them (2026-12-28).
 */
import * as THREE from 'three';
import { placeForDrawing } from './leanWorld';

interface Lists { tex: THREE.DataTexture; starts: Int32Array; counts: Int32Array; count: number }
type Batch = THREE.BatchedMesh & { _indirectTexture: THREE.DataTexture; _matricesTexture: THREE.DataTexture; _colorsTexture: THREE.DataTexture | null; _visibilityChanged: boolean; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; __shade?: Lists; __eye?: Lists & { changed: boolean }; __ready?: number };
type Bones = THREE.Skeleton & { __used?: number; __sent?: number; __work?: (this: THREE.Skeleton) => void };
type Hook = (this: Batch, ...a: unknown[]) => void;

export class SteadyBatches {
  private readonly known = new Set<Batch>(); private turn = 0; private open = false;
  /** lists written ahead for the last picture */
  ready = 0;
  private readonly undo: () => void;

  constructor(private readonly renderer: Pick<THREE.WebGLRenderer, 'initTexture'> & { properties?: { get(o: object): unknown } }) {
    const P = THREE.BatchedMesh.prototype as unknown as Record<'onBeforeRender' | 'onBeforeShadow' | 'onAfterShadow' | 'addGeometry', Hook>, list = P.onBeforeRender, before = P.onBeforeShadow, own = Object.prototype.hasOwnProperty.call(P, 'onAfterShadow'), after = P.onAfterShadow, add = P.addGeometry, me = this;
    const S = THREE.Skeleton.prototype as unknown as { computeBoneTexture(this: Bones): Bones }, make = S.computeBoneTexture;
    this.list = list;
    P.addGeometry = function (...a) { me.known.add(this); return add.apply(this, a); };                 // one that makes its own list never comes through the two below
    P.onBeforeRender = function (...a) { me.known.add(this); if (me.open && this.__ready === me.turn && !this.__eye) return; list.apply(this, a); };
    P.onBeforeShadow = function (r, _o, _c, shadowCamera, geometry, material) {
      me.known.add(this); const n = this._multiDrawStarts.length, src = this._indirectTexture; let s = this.__shade;
      if (!s || s.starts.length !== n || s.tex.image.width !== src.image.width) { s?.tex.dispose(); const d = src.image.data as Uint32Array; s = this.__shade = { tex: new THREE.DataTexture(new Uint32Array(d.length) as never, src.image.width, src.image.height, src.format as THREE.PixelFormat, src.type), starts: new Int32Array(n), counts: new Int32Array(n), count: 0 }; s.tex.needsUpdate = true; }
      this.__eye = { tex: src, starts: this._multiDrawStarts, counts: this._multiDrawCounts, count: this._multiDrawCount, changed: this._visibilityChanged };
      this._indirectTexture = s.tex; this._multiDrawStarts = s.starts; this._multiDrawCounts = s.counts; this._visibilityChanged = true;
      me.maker(this).call(this, r, null, shadowCamera, geometry, material);
      s.tex = this._indirectTexture;                                                                    // its maker may have made it larger
    };
    P.onAfterShadow = function () { const e = this.__eye; if (!e) return; this.__eye = undefined; this._indirectTexture = e.tex; this._multiDrawStarts = e.starts; this._multiDrawCounts = e.counts; this._multiDrawCount = e.count; this._visibilityChanged = e.changed; };
    // the renderer makes this picture the first time a skeleton is drawn: from then on it is known, whatever kind of skeleton it is
    S.computeBoneTexture = function () { me.skeletons.add(this); this.__used = me.turn; if (!this.__work) { const work = this.__work = this.update; this.update = function (this: Bones) { this.__used = me.turn; if (!me.skeletons.has(this)) me.skeletons.add(this); if (me.open && this.__sent === me.turn) return; work.call(this); }; } return make.call(this); };
    // a picture that changes while the game runs (a video wall, a sign, a dashboard)
    const T = THREE.Texture.prototype, need = Object.getOwnPropertyDescriptor(T, 'needsUpdate')!;
    Object.defineProperty(T, 'needsUpdate', { ...need, configurable: true, set(this: THREE.Texture, v: boolean) { need.set!.call(this, v); if (v === true && !me.open) me.changed.add(this); } });
    this.undo = () => { Object.defineProperty(T, 'needsUpdate', need); P.addGeometry = add; P.onBeforeRender = list; P.onBeforeShadow = before; if (own) P.onAfterShadow = after; else delete (P as Partial<typeof P>).onAfterShadow; S.computeBoneTexture = make; };
  }
  private readonly list: Hook; private readonly skeletons = new Set<Bones>(); private readonly changed = new Set<THREE.Texture>(); private held: THREE.Scene | null = null;
  private maker(b: Batch): Hook { return Object.prototype.hasOwnProperty.call(b, 'onBeforeRender') ? (b as unknown as { onBeforeRender: Hook }).onBeforeRender : this.list; }

  /** right before the picture is begun: every list as this camera sees it, and every skeleton in use, sent */
  begin(camera: THREE.Camera, scene?: THREE.Scene): void {
    // where everything stands is worked out here, once; the renderer finds it done
    if (scene?.matrixWorldAutoUpdate) { placeForDrawing(scene); scene.matrixWorldAutoUpdate = false; this.held = scene; }
    this.turn++; this.ready = 0;
    for (const b of this.known) {
      if (!b._indirectTexture || !b.geometry) { this.known.delete(b); continue; }
      if (!b.geometry.attributes.position) continue;                                                     // nothing in it yet
      let o: THREE.Object3D | null = b, seen = true; while (o && seen) { seen = o.visible; if (!o.parent && (scene ? o !== scene : !(o as THREE.Scene).isScene)) seen = false; o = o.parent; } if (!seen) continue;
      this.maker(b).call(b, this.renderer, null, camera, b.geometry, Array.isArray(b.material) ? b.material[0] : b.material); b.__ready = this.turn; this.ready++;
      this.renderer.initTexture(b._indirectTexture); this.renderer.initTexture(b._matricesTexture); if (b._colorsTexture) this.renderer.initTexture(b._colorsTexture);
    }
    for (const k of this.skeletons) {
      const age = this.turn - (k.__used ?? 0); if (age > 600) { this.skeletons.delete(k); continue; } if (age > 3 || !k.boneTexture) continue;       // out of sight: not worked out for nothing
      k.__work!.call(k); this.renderer.initTexture(k.boneTexture); k.__sent = this.turn;
    }
    // only what the chip has already: a new picture is sent when it is first needed, not because it exists
    for (const t of this.changed) if ((this.renderer.properties?.get(t) as { __webglTexture?: unknown } | undefined)?.__webglTexture && !(t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) this.renderer.initTexture(t);
    this.changed.clear(); this.open = true;
  }
  end(): void { this.open = false; if (this.held) { this.held.matrixWorldAutoUpdate = true; this.held = null; } }
  remove(): void { this.end(); this.undo(); this.known.clear(); this.skeletons.clear(); this.changed.clear(); }
}
