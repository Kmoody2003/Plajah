// playkit/render/stillSubtrees.ts
//
// Parts of the world that never move are no longer walked every frame.
//
// three's render() calls scene.updateMatrixWorld(), which visits every object in the scene to see whether its position changed, even objects with
// matrixAutoUpdate off. In Apex (2026-12-23, 34,767 objects, about 2,400 of them moving) that walk was 4-5% of the main thread, every frame.
//
// A group marked still is skipped whole while nothing under it has changed. It is walked again, once, when:
//   - something is added to or removed from it (at any depth),
//   - updateMatrix() is called on anything under it (the usual way to place an object that has matrixAutoUpdate off),
//   - its parent moved, or the group itself was moved,
//   - markMoved(object) is called (for code that writes .matrix directly and sets matrixWorldNeedsUpdate itself).
// A group that holds any object with matrixAutoUpdate on is never skipped, so marking a group that turns out to animate costs nothing and breaks nothing.
// Not caught: switching matrixAutoUpdate on for an object already under a skipped group without touching anything else; call markMoved then.
import { Object3D } from 'three';

type Still = { dirty: boolean; auto: number; px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number; sx: number; sy: number; sz: number; pw: Float64Array; n: number; fix: boolean };
type O = Object3D & { __still?: Still; __stillKids?: boolean };

/** `enabled` can be switched at any time for an A/B; `skipped` and `walked` count groups since the last resetCounts() */
export const stillSubtrees = { enabled: true, skipped: 0, walked: 0, roots: 0, resetCounts(): void { this.skipped = 0; this.walked = 0; },
  /** review: called when a clean group is made to walk again (who keeps a group from being skipped?) */
  onDirty: null as null | ((root: Object3D, from: Object3D) => void) };

const proto = Object3D.prototype as unknown as Record<string, (...a: unknown[]) => unknown> & { __playkitStill?: boolean };
let walk: (this: Object3D, force?: boolean) => void;

function flag(from: Object3D | null): void {
  for (let p = from as O | null; p; p = p.parent as O | null) if (p.__still && !p.__still.dirty) { p.__still.dirty = true; if (stillSubtrees.onDirty) stillSubtrees.onDirty(p, from!); }
}
function countAuto(root: Object3D): number {
  let n = 0;
  const visit = (o: Object3D): void => { const c = o.children; for (let i = 0; i < c.length; i++) { if (c[i].matrixAutoUpdate) n++; visit(c[i]); } };
  visit(root);
  return n;
}
/** everything under a `fix` group is fixed by declaration: placed by position and added is enough, it is composed once and then left alone */
function fixAll(root: Object3D): void {
  const visit = (o: Object3D): void => { const c = o.children; for (let i = 0; i < c.length; i++) { const k = c[i] as O; if (k.__still && !k.__still.fix) continue; k.matrixAutoUpdate = false; visit(k); } };
  visit(root);
}
function install(): void {
  if (proto.__playkitStill) { walk = proto.__playkitStillWalk as typeof walk; return; }
  proto.__playkitStill = true;
  walk = proto.updateMatrixWorld as typeof walk;
  (proto as Record<string, unknown>).__playkitStillWalk = walk;
  const add = proto.add, remove = proto.remove, clear = proto.clear, updateMatrix = proto.updateMatrix;
  proto.add = function (this: O, ...objs: unknown[]) {
    const r = add.apply(this, objs);
    if (this.__stillKids) for (const o of objs) if (o && (o as Object3D).isObject3D && (o as Object3D).parent === this) markStill(o as Object3D);
    flag(this);
    return r;
  };
  proto.remove = function (this: O, ...objs: unknown[]) { flag(this); return remove.apply(this, objs); };
  proto.clear = function (this: O) { flag(this); return clear.apply(this); };
  proto.updateMatrix = function (this: O) { updateMatrix.call(this); if (!this.matrixAutoUpdate) flag(this); };
}

function update(this: O, force?: boolean): void {
  const s = this.__still!;
  let moved = false;
  if (this.matrixAutoUpdate) {
    const p = this.position, q = this.quaternion, c = this.scale;
    moved = p.x !== s.px || p.y !== s.py || p.z !== s.pz || q.x !== s.qx || q.y !== s.qy || q.z !== s.qz || q.w !== s.qw || c.x !== s.sx || c.y !== s.sy || c.z !== s.sz;
    if (moved) { s.px = p.x; s.py = p.y; s.pz = p.z; s.qx = q.x; s.qy = q.y; s.qz = q.z; s.qw = q.w; s.sx = c.x; s.sy = c.y; s.sz = c.z; }
  }
  // `force` says nothing here: a parent with matrixAutoUpdate on (a Scene, any plain Group) passes it every frame. Compare the parent's world itself.
  const pe = this.parent ? this.parent.matrixWorld.elements : null;
  if (pe) for (let i = 0; i < 16; i++) if (pe[i] !== s.pw[i]) { moved = true; for (let j = 0; j < 16; j++) s.pw[j] = pe[j]; break; }
  if (stillSubtrees.enabled && !moved && !s.dirty && s.auto === 0 && !this.matrixWorldNeedsUpdate) { stillSubtrees.skipped++; return; }
  // a group kept awake by self-updating objects is counted again now and then: code often switches matrixAutoUpdate off after placing, which no event reports
  const recount = s.dirty || (s.auto > 0 && (++s.n & 63) === 0);
  s.dirty = false;
  walk.call(this, force || moved);
  if (recount) { if (s.fix) fixAll(this); s.auto = countAuto(this); }
  stillSubtrees.walked++;
}

/** This group and everything under it stands still unless one of the events above says otherwise. Safe to call twice.
 *  `fix`: the group holds only fixed scenery, so objects added with matrixAutoUpdate still on are composed once and switched to fixed (an object under
 *  it that is later moved by position needs updateMatrix(), like any fixed object). Nested still groups without `fix` keep their own rule. */
export function markStill(root: Object3D, opts?: { fix?: boolean }): void {
  install();
  const o = root as O;
  if (o.__still) { if (opts?.fix && !o.__still.fix) { o.__still.fix = true; o.__still.dirty = true; } return; }
  o.__still = { dirty: true, auto: 0, px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 0, sx: 0, sy: 0, sz: 0, pw: new Float64Array(16).fill(NaN), n: 0, fix: !!opts?.fix };
  o.updateMatrixWorld = update;
  stillSubtrees.roots++;
  flag(o.parent);
}
/** Every child of this container is its own still group (the container itself may hold moving children too). With no options, children added later are
 *  marked as they arrive; with `except` or `fix` only the children there now are marked. */
export function markStillChildren(container: Object3D, opts?: { fix?: boolean; except?: (child: Object3D) => boolean }): void {
  install();
  for (const c of container.children) if (!opts?.except?.(c)) markStill(c, opts);
  if (!opts) (container as O).__stillKids = true;
}
/** For code that writes an object's .matrix itself, or switches its matrixAutoUpdate on: the groups above it are walked once more. */
export function markMoved(o: Object3D): void { flag(o); }

/** Review: the objects under skipped groups whose world matrix is not what a full walk would give. Empty when all is well. */
export function staleUnderStill(scene: Object3D, limit = 20): string[] {
  const bad: string[] = [], m = scene.matrixWorld.clone();
  const visit = (o: Object3D, under: boolean, fixedAbove = false): void => {
    const here = under || !!(o as O).__still, fixed = (o as O).__still ? (o as O).__still!.fix : fixedAbove;
    for (const c of o.children) {
      if (bad.length >= limit) return;
      if (here) {
        if (c.matrixAutoUpdate || fixed) { const e = c.matrix.clone(); c.matrix.compose(c.position, c.quaternion, c.scale); const same = e.equals(c.matrix); c.matrix.copy(e); if (!same) bad.push((c.name || c.type) + (fixed ? ' (moved after it was fixed)' : ' (moved, matrixAutoUpdate on)')); }
        m.multiplyMatrices(o.matrixWorld, c.matrix);
        const a = m.elements, b = c.matrixWorld.elements; let d = 0;
        for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
        if (d > 1e-4 && c.matrixWorldAutoUpdate) bad.push(`${c.name || c.type} (off by ${d.toPrecision(3)})`);
      }
      visit(c, here, fixed);
    }
  };
  visit(scene, false);
  return bad;
}
