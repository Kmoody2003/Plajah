// playkit/render/frameUniform.ts
//
// A TSL uniform with one value for the whole render: time, sun, weather, night, the player's lamps. three's plain `uniform()` lives in the object
// group, so every draw compares it and uploads its own copy; these sit in the render group, checked and uploaded once per render.
// Not for values that differ between objects sharing a material (onObjectUpdate).
import { renderGroup, uniform, uniformArray } from 'three/tsl';

type AnyFn = (...a: unknown[]) => { setGroup(g: unknown): unknown };

export const frameUniform = ((...a: unknown[]) => (uniform as unknown as AnyFn)(...a).setGroup(renderGroup)) as unknown as typeof uniform;
export const frameUniformArray = ((...a: unknown[]) => (uniformArray as unknown as AnyFn)(...a).setGroup(renderGroup)) as unknown as typeof uniformArray;
