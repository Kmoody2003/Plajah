// playkit/render/fastNodes.ts
// Two of three r184's small shader-building helpers, with the same answers for less work.
//
// Building one of Apex's surface shaders visits tens of thousands of nodes. Listing a node's children went through a generator, a Set and a getter read for every private
// field; the length of a type ('vec3' -> 3) through four regular expressions each time. Together 3.3 of 31 s of shader building in one race start (2026-12-26).
import * as THREE from 'three/webgpu';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Child { property: string; index?: number | string; childNode: AnyObj }

/** what Node._getChildren gives: the nodes held by a node's public fields, in arrays and plain objects too, less the ones in `ignores` */
export function childrenOf(node: AnyObj, ignores?: Set<unknown>): Child[] {
  const out: Child[] = [];
  ignores?.add(node);
  for (const property of Object.getOwnPropertyNames(node)) {
    if (property.charCodeAt(0) === 95) continue;                          // _private
    const v = node[property];
    if (v === null || typeof v !== 'object' && typeof v !== 'function' || v === node || ignores?.has(v)) continue;
    if (Array.isArray(v)) { for (let index = 0; index < v.length; index++) { const c = v[index]; if (c && c.isNode === true) out.push({ property, index, childNode: c }); } }
    else if (v.isNode === true) out.push({ property, childNode: v });
    else if (Object.getPrototypeOf(v) === Object.prototype) for (const index in v) { if (index.charCodeAt(0) === 95) continue; const c = v[index]; if (c && c.isNode === true) out.push({ property, index, childNode: c }); }
  }
  return out;
}

let done = false;
export function installFastNodes(): void {
  if (done) return; done = true;
  const node = THREE.Node.prototype as unknown as AnyObj, builder = THREE.NodeBuilder.prototype as unknown as AnyObj;
  if (typeof node._getChildren === 'function' && typeof node.getChildren === 'function') {
    node._getChildren = function (this: AnyObj, ignores?: Set<unknown>) { return childrenOf(this, ignores); };
    const own = node._getChildren;
    node.getChildren = function (this: AnyObj) { const l = this._getChildren === own ? childrenOf(this) : this._getChildren(); for (let i = 0; i < l.length; i++) l[i] = l[i].childNode; return l; };
  }
  const length = builder.getTypeLength as ((t: string) => number) | undefined;
  if (typeof length === 'function') {
    const known = new Map<string, number>();
    builder.getTypeLength = function (this: AnyObj, type: string) { let n = known.get(type); if (n === undefined) { n = length.call(this, type); if (typeof type === 'string') known.set(type, n); } return n; };
  }
}
