// playkit/render/quickObjects.ts
//
// The record three keeps for each drawn thing, found without four look-ups in weak maps (three r184).
//
// For every draw three asks object > material > picture > lights for its record, goes through the names of the geometry's buffers, and works out a key that is the same for every
// draw of the picture. On Apex's street that was 7 ms of a 60 ms frame (2026-12-30, 850 draws). Here the last few records sit on the object itself, the buffers are a plain list,
// and the key is worked out once a picture. Whatever is not exactly as it was goes the long way through three, so the result is the same.
import { REVISION } from 'three/webgpu';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Entry { material: Any; context: object; lights: object; pass: string | undefined; ro: Any; ids: object | null; names: string[]; at: number[] }

export const quickObjects = { enabled: true, installed: false, quick: 0, long: 0 };
const KEEP = 8;

export function installQuickObjects(rendererIn: object): boolean {
  const r = rendererIn as Any, objects = r._objects as Any | undefined, long = objects?.get as ((...a: unknown[]) => Any) | undefined;
  if (quickObjects.installed || REVISION !== '184' || !objects || typeof long !== 'function') return quickObjects.installed;
  // what three works out for every draw, and is one number for all that receive shadow in this picture and one for all that do not
  const key = [{ calls: -1, scene: null, lights: null, ctx: 0, v: 0, value: 0 }, { calls: -1, scene: null, lights: null, ctx: 0, v: 0, value: 0 }] as Any[];
  const dynamic = (ro: Any): number => {
    const k = key[ro.object.receiveShadow ? 1 : 0], c = r.contextNode, calls = r.info.calls;
    if (k.calls !== calls || k.scene !== ro.scene || k.lights !== ro.lightsNode || k.ctx !== c.id || k.v !== c.version) { k.value = ro.getDynamicCacheKey(); k.calls = calls; k.scene = ro.scene; k.lights = ro.lightsNode; k.ctx = c.id; k.v = c.version; }
    return k.value;
  };
  objects.get = function (this: unknown, object: Any, material: Any, scene: unknown, camera: Any, lights: object, context: object, clip: unknown, pass?: string): Any {
    if (!quickObjects.enabled) return long.call(this, object, material, scene, camera, lights, context, clip, pass);
    const list = object.__quick as Entry[] | undefined;
    if (list) for (let i = 0; i < list.length; i++) {
      const e = list[i]; if (e.context !== context || e.material !== material || e.lights !== lights || e.pass !== pass) continue;
      const ro = e.ro, g = object.geometry;
      if (ro.geometry !== g || ro.version !== material.version || ro.attributesId !== e.ids || !e.ids || camera.isArrayCamera || ro.camera.isArrayCamera || ro.scene !== scene) break;
      let same = true; for (let j = 0, n = e.names, at = e.at; j < n.length; j++) { const a = g.attributes[n[j]]; if (a === undefined || a.id !== at[j]) { same = false; break; } }
      if (!same) break;
      ro.camera = camera; ro.updateClipping(clip);
      if (ro.clippingNeedsUpdate || ro.initialNodesCacheKey !== (material.isShadowPassMaterial === true ? ro.getDynamicCacheKey() : dynamic(ro))) break;
      quickObjects.quick++; return ro;
    }
    quickObjects.long++;
    const ro = long.call(this, object, material, scene, camera, lights, context, clip, pass), l: Entry[] = object.__quick ??= [], ids = ro.attributesId as Record<string, number> | null;
    let e = l.find((q) => q.context === context && q.material === material && q.lights === lights && q.pass === pass);
    if (!e) { e = { material, context, lights, pass, ro: null as unknown as Any, ids: null, names: [], at: [] }; if (l.length >= KEEP) l.shift(); l.push(e); }
    if (e.ro !== ro) { e.ro = ro; const gone = ro.onDispose, mine = e; ro.onDispose = function (this: unknown) { const i = l.indexOf(mine); if (i >= 0 && mine.ro === ro) l.splice(i, 1); gone.call(this); }; }
    if (e.ids !== ids) { e.ids = ids; e.names = ids ? Object.keys(ids) : []; e.at = e.names.map((n) => ids![n]); }
    return ro;
  };
  return quickObjects.installed = true;
}
