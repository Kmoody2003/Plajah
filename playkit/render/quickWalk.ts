// playkit/render/quickWalk.ts
//
// Finding what is in view, once a frame instead of once for every picture of the frame (three r184).
//
// A frame is several pictures of the same world: the view, its see-through parts, one for each square of shadow. For each three visits every object under the scene. In Apex
// (2026-12-30, city up, driving) that was 45,000 visits a frame for 850 draws, and 35,000 of them only read that the thing is switched off: far cells, other levels of detail,
// circuits nobody is near. Here the first picture of the frame remembers for every group which children were on, and the others visit those alone. A thing switched OFF between two
// pictures is still left out (its own switch is read again); a thing switched ON between them would be missed, so `check` compares both ways and names what differs.
import { REVISION, type Object3D } from 'three/webgpu';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Walk = (this: unknown, o: Object3D, camera: unknown, order: number, list: unknown, clip: unknown) => void;
interface Kept { frame: number; on: Object3D[]; done: boolean }
type O = Object3D & { __kept?: Kept } & Any;

export const quickWalk = {
  enabled: true, installed: false, /** review: every later picture is also searched the long way */ check: false, missed: [] as string[], visits: 0,
  /** the pictures drawn in `draw` are all of one moment: nothing is switched on between them */
  during(draw: () => void): void { if (!this.installed || !this.enabled || live) { draw(); return; } live = true; frame++; try { draw(); } finally { live = false; } },
};
let live = false, frame = 0;

const plain = (o: O): boolean => !(o.isMesh || o.isLine || o.isPoints || o.isSprite || o.isLight || o.isLOD || o.isClippingGroup || o.isBundleGroup);
/** nothing to draw and nobody below it */
const empty = (o: O): boolean => o.children.length === 0 && plain(o);

export function installQuickWalk(rendererIn: object): boolean {
  const r = rendererIn as Any, own = r._projectObject as Walk | undefined;
  if (quickWalk.installed || REVISION !== '184' || typeof own !== 'function') return quickWalk.installed;
  r._projectObject = function (this: unknown, object: O, camera: Any, order: number, list: unknown, clip: unknown): void {
    if (!live) { own.call(this, object, camera, order, list, clip); return; }
    if (object.visible === false) return;
    quickWalk.visits++;
    if (!plain(object)) { own.call(this, object, camera, order, list, clip); return; }                   // (its children come back through here)
    if (object.isGroup === true && object.layers.test(camera.layers)) order = object.renderOrder;
    const k = object.__kept ??= { frame: 0, on: [], done: false };
    if (k.frame === frame && k.done) {
      if (quickWalk.check) for (const c of object.children as O[]) if (c.visible && !k.on.includes(c) && holds(c) && quickWalk.missed.length < 40) quickWalk.missed.push(path(c));
      for (let i = 0, on = k.on; i < on.length; i++) r._projectObject(on[i], camera, order, list, clip);
      return;
    }
    const all = object.children as O[], on = k.on; let n = 0; k.frame = frame; k.done = false;
    for (let i = 0; i < all.length; i++) {
      const c = all[i]; if (c.visible === false || empty(c)) continue;
      r._projectObject(c, camera, order, list, clip);
      if (!(plain(c) && c.__kept!.frame === frame && c.__kept!.on.length === 0)) on[n++] = c;             // (a group with nothing switched on in it is not visited again either)
    }
    on.length = n; k.done = true;
  };
  return quickWalk.installed = true;
}
function holds(o: O): boolean { return o.visible && (!plain(o) || (o.children as O[]).some(holds)); }
function path(o: Object3D): string { const up: string[] = []; for (let q: Object3D | null = o; q?.parent; q = q.parent) up.push(q.name || q.type); return up.reverse().join(' / '); }
