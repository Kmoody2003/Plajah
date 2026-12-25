// playkit/render/steadyShadowKeys.ts
//
// Stops three.js re-hashing every shadow caster's material, every frame (WebGPURenderer, r184).
//
// three draws all of a light's casters through one shared shadow material and copies each caster's alphaTest onto it. Material's alphaTest setter
// raises `version` whenever the value crosses zero, so a scene that mixes cut-out casters (leaves, fences) with solid ones moves the shared version
// several times a frame. RenderObjects.get() compares each caster's remembered version with it, finds it stale, and rebuilds that caster's whole
// cache key: a string of every material property, hashed. Measured 2026-12-23 in Apex (city circuit, high tier): about 11 MB of garbage a second
// and 108-195 keys a frame, none of which ever came out different.
//
// Here the shared material reports one version to cut-out casters and another to solid ones. A caster sees the same number every frame, so nothing
// is re-hashed; if its own material changes between cut-out and solid it sees the other number, re-hashes once and is rebuilt, as before.
// A real change to the shadow material (needsUpdate) still moves both.
import { ShadowNode } from 'three/webgpu';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `enabled` may be switched at any time for an A/B; `steadied` counts the shadow materials handled */
export const steadyShadowKeys = { enabled: true, steadied: 0 };

function steady(m: AnyObj): void {
  m.__playkitSteadyKeys = true;
  let base: number = m.version;
  const cut = (): number => (m._alphaTest > 0 ? 1 : 0);
  Object.defineProperty(m, 'version', {
    configurable: true, enumerable: true,
    get(): number { return base * 2 + (steadyShadowKeys.enabled ? cut() : 0); },
    set(v: number) { if (v !== base * 2 + (steadyShadowKeys.enabled ? cut() : 0)) base++; },
  });
  Object.defineProperty(m, 'alphaTest', {
    configurable: true, enumerable: true,
    get(): number { return m._alphaTest; },
    set(v: number) { if (!steadyShadowKeys.enabled && (m._alphaTest > 0) !== (v > 0)) base++; m._alphaTest = v; },
  });
  steadyShadowKeys.steadied++;
}

/** Call once, any time before or after the first render. Returns false where three's internals are not as expected (nothing is changed then). */
export function installSteadyShadowKeys(): boolean {
  const proto = ShadowNode?.prototype as unknown as AnyObj | undefined;
  if (typeof proto?.renderShadow !== 'function') return false;
  if (proto.__playkitSteadyKeys) return true;
  proto.__playkitSteadyKeys = true;
  const draw = proto.renderShadow;
  proto.renderShadow = function (this: unknown, frame: AnyObj) {
    const m = frame?.scene?.overrideMaterial as AnyObj | null | undefined;
    if (m && m.isShadowPassMaterial === true && !m.__playkitSteadyKeys && '_alphaTest' in m) steady(m);
    return draw.call(this, frame);
  };
  return true;
}
