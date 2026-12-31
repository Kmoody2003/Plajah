// playkit/render/settledDraws.ts
//
// Things that stand still stop costing per-draw work (three r184, WebGPU backend).
//
// For every object of every pass three re-runs the shader's update nodes, re-checks each vertex buffer, and compares every uniform with what the card
// already has. Its own shortcut (NodeMaterialObserver) is off as soon as the pass writes motion vectors or the material has a node on it, which in a
// Playkit game is every object. Most of a world is parked scenery whose values were the same last frame.
//
// One object per shader and material (the "lead") goes through the full check each render. If nothing of its own changed, nothing changed for the
// others that share the shader and the material either, and those that have not moved skip the check. The bookkeeping is a version per
// shader+material: an object with the current version holds the current values.
// A still object that cannot skip (it is the lead, often because nothing shares its shader, or its version is old) takes a light check: everything
// but its place and its vertex buffers.
// Most of what gets a light check never changes either: once COAST_AFTER checks in a row found nothing, its own values are looked at every eighth picture only. What a picture shares
// (camera, light, shadow) is still brought up to date every time, and the first change found puts it back on a check every picture.
//   - moved, new, re-geometried or re-buffered objects always take the full path
//   - a shader with an update node this file does not know to be the same for all (skinning, morphs, per-object callbacks) never skips; its still objects get the light check
//   - values a game changes every frame must sit in the render group (`frameUniform`), or each change sends every object down the full path
import { REVISION } from 'three/webgpu';
import { materialEnvIntensity, materialEnvRotation, materialRefractionRatio, modelNormalMatrix, modelWorldMatrixInverse, renderGroup, velocity } from 'three/tsl';
import { bindingChanges, fastBindingsState } from './fastBindings';

type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Key { version: number; renderId: number; led: boolean; bump: boolean; lead: Rec | null; unsafe: string | null; before: AnyObj[]; nodes: AnyObj[]; common: AnyObj[]; light: boolean }
interface Rec {
  key: Key; state: object; material: object; bindings: unknown; attributes: unknown; index: unknown; indirect: unknown;
  version: number; epoch: number; buffers: { version: number }[]; versions: number; dynamic: boolean; matrix: Float64Array; still: boolean; drawn: boolean; skip: boolean; light: boolean; quiet: number; slot: number;
}

export const settledDraws = {
  installed: false, enabled: true, /** what has not changed for a while is checked every eighth picture */ coast: true,
  /** check instead of skip: what would have skipped (or been checked lightly) runs in full, and anything that did change is listed in `wrong` (by material) */
  verify: false, wrong: new Map<string, number>(),
  /** since the last read: draws that skipped, light checks, leads in full, and the reasons the others did not */
  counts: { skipped: 0, coasted: 0, light: 0, lead: 0, moved: 0, stale: 0, buffers: 0, unsafe: 0, fresh: 0 },
  /** update nodes that keep a shader on the full path, by kind */
  unsafe: new Map<string, number>(),
};

const COAST_AFTER = 16;
const DYNAMIC = 35048;                                                  // DynamicDrawUsage: three uploads these every render, whatever their version
const SAME_FOR_ALL = new Set<unknown>([materialEnvIntensity, materialEnvRotation, materialRefractionRatio, modelNormalMatrix, modelWorldMatrixInverse]);
const MATRIX_SCOPES = new Set(['worldMatrix', 'position', 'scale', 'direction', 'radius']);

/** null when the node gives the same value to every still object of one shader and material, else what it is */
function perObject(node: AnyObj): string | null {
  if (node.getUpdateType() !== 'object' || node.isUniformGroup) return null;
  if (SAME_FOR_ALL.has(node) || node.isTextureNode || node.type === 'VelocityNode' || node.isMaterialReferenceNode) return null;
  if (node.type === 'ModelNode') return MATRIX_SCOPES.has(node.scope) ? null : 'ModelNode ' + node.scope;
  if (node.type === 'Object3DNode') return node.object3d && MATRIX_SCOPES.has(node.scope) ? null : 'Object3DNode ' + node.scope;
  if (node.type === 'RendererReferenceNode') return null;
  if ((node.type === 'ReferenceNode' || node.type === 'ReferenceBaseNode') && node.object !== null && node.object !== undefined) return null;
  return `${node.type} ${node.name || node.property || ''}`.trim();
}

/** checking only: every uniform the card holds for this object, as text */
function held(ro: AnyObj): string[] {
  const out: string[] = [];
  // (a picture's version is left out: three notes it one check after the picture itself was swapped)
  for (const g of ro._bindings) if (g.bindings[0]?.groupNode.shared !== true) for (const b of g.bindings) {
    if (b.isUniformsGroup) for (const u of b.uniforms) out.push(`${u.name}#${u.nodeUniform?.node?.id}=${Array.from(b.buffer.slice(u.offset, u.offset + u.itemSize) as Float32Array).map((x) => x.toFixed(3))}`);
    else if (b.isSampledTexture) out.push(`${b.name}:${b.texture?.name || b.texture?.id}g${b.generation ?? ''}`);
  }
  return out;
}

/** the node only says where the object is */
const isPlace = (n: AnyObj): boolean => n === modelNormalMatrix as unknown || n === modelWorldMatrixInverse as unknown || n.type === 'VelocityNode' || (n.type === 'ModelNode' && MATRIX_SCOPES.has(n.scope));

function unsafeReason(state: AnyObj): string | null {
  for (const n of state.updateNodes) { const why = perObject(n); if (why) return why; }
  for (const n of state.updateBeforeNodes) if (n.getUpdateBeforeType() === 'object') return 'before ' + n.type;
  for (const n of state.updateAfterNodes) if (n.getUpdateAfterType() === 'object' && n.type !== 'VelocityNode') return 'after ' + n.type;
  return null;
}

/** Call once after init and `installFastBindings`, before the first shader is built. False, changing nothing, if three is not the release this mirrors. */
export function installSettledDraws(rendererIn: object): boolean {
  const r = rendererIn as AnyObj, nodes = r._nodes as AnyObj | undefined, bindings = r._bindings as AnyObj | undefined, textures = r._textures as AnyObj | undefined;
  if (REVISION !== '184' || !fastBindingsState.installed || typeof nodes?.needsRefresh !== 'function' || typeof nodes.updateAfter !== 'function'
    || typeof bindings?.updateForRender !== 'function' || typeof textures?._destroyTexture !== 'function') return false;
  // the camera's last view matrix is one value for the whole render; three keeps a copy per object, which would change on all of them every frame
  (velocity as unknown as AnyObj).previousCameraViewMatrix.setGroup(renderGroup);

  const keys = new WeakMap<object, WeakMap<object, Key>>(), counts = settledDraws.counts;
  const vel = velocity as unknown as AnyObj;
  const place = new Set<unknown>([modelNormalMatrix, modelWorldMatrixInverse, vel.previousModelWorldMatrix]);   // + each ModelNode's uniform, as they turn up
  let velocityRender = -1;                                              // the render in which the velocity node last noted the camera
  let slots = 0;
  let epoch = 0;                                                        // a destroyed texture takes its bind groups with it: everyone checks again

  const keyOf = (state: AnyObj, material: object): Key => {
    let byState = keys.get(material);
    if (!byState) keys.set(material, byState = new WeakMap());
    let k = byState.get(state);
    if (!k) {
      const unsafe = unsafeReason(state);
      byState.set(state, k = { version: 0, renderId: -1, led: false, bump: true, lead: null, unsafe, before: state.updateBeforeNodes, nodes: state.updateNodes.filter((n: AnyObj) => !isPlace(n)),
        common: state.updateNodes.filter((n: AnyObj) => !isPlace(n) && n.getUpdateType() !== 'object'),
        light: state.updateAfterNodes.every((n: AnyObj) => n.type === 'VelocityNode') });
      for (const n of state.updateNodes) if (n.type === 'ModelNode' && isPlace(n)) place.add(n.uniformNode);
      if (unsafe) settledDraws.unsafe.set(unsafe, (settledDraws.unsafe.get(unsafe) ?? 0) + 1);
    }
    return k;
  };
  const sum = (list: { version: number }[]): number => { let n = 0; for (let i = 0; i < list.length; i++) n += list[i].version; return n; };
  const sameMatrix = (a: Float64Array, b: ArrayLike<number>): boolean => { for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false; return true; };

  /** still since its last finished draw, with the same vertex data */
  const isStill = (rec: Rec, ro: AnyObj): boolean => {
    if (!rec.still || !sameMatrix(rec.matrix, ro.object.matrixWorld.elements)) { counts.moved++; return false; }
    const g = ro.geometry;
    if (rec.dynamic || rec.epoch !== epoch || rec.attributes !== ro.attributes || rec.index !== g.index || rec.indirect !== g.indirect || sum(rec.buffers) !== rec.versions) { counts.buffers++; return false; }
    return true;
  };

  /** the full check without the object's place and buffers; true if it has to be done in full after all */
  const light = (self: AnyObj, ro: AnyObj, rec: Rec): boolean => {
    const key = rec.key;
    if (!key.light || !fastBindingsState.enabled) return true;
    const frame = self.getNodeFrameForRender(ro) as AnyObj;
    for (let i = 0; i < key.before.length; i++) frame.updateBeforeNode(key.before[i]);
    self.getNodeFrameForRender(ro);                                     // a shadow or reflection drawn just now used the same frame
    if (velocityRender !== frame.renderId) { velocityRender = frame.renderId; frame.updateNode(vel); }
    if (settledDraws.coast && !settledDraws.verify && rec.quiet >= COAST_AFTER && key.unsafe === null && rec.version === key.version && (rec.slot = (rec.slot + 1) & 3) !== 0) {
      for (let i = 0; i < key.common.length; i++) frame.updateNode(key.common[i]);
      const groups = ro._bindings as AnyObj[]; for (let i = 0; i < groups.length; i++) if (groups[i].bindings[0]?.groupNode.shared === true) bindings._update(groups[i], groups);
      counts.coasted++; return false;
    }
    for (let i = 0; i < key.nodes.length; i++) frame.updateNode(key.nodes[i]);
    rec.light = true; bindingChanges.place = place;
    try { bindings.updateForRender(ro); } finally { rec.light = false; bindingChanges.place = null; }
    counts.light++;
    return rec.skip = settledDraws.verify;                              // checking: the full pass after this one must find nothing left to change
  };

  const needsRefresh = nodes.needsRefresh as (ro: AnyObj) => boolean;
  nodes.needsRefresh = function (this: AnyObj, ro: AnyObj): boolean {
    if (!settledDraws.enabled || ro.bundle) return needsRefresh.call(this, ro);
    const rec = ro.__pkSettled as Rec | undefined;
    if (!rec || rec.state !== ro._nodeBuilderState || rec.material !== ro.material || rec.bindings !== ro._bindings) { counts.fresh++; return true; }
    const key = rec.key;
    if (key.unsafe !== null) { counts.unsafe++; return isStill(rec, ro) ? light(this, ro, rec) : true; }
    const renderId = this.nodeFrame.renderId as number, current = rec.version === key.version;
    if (key.renderId !== renderId) { key.renderId = renderId; key.bump = !key.led; key.led = false; key.lead = null; }
    if (!key.led && (current || key.bump)) {
      if (!current) key.version++;                                      // nobody drawn last time held the current values: start again from this one
      key.led = true; key.lead = rec;
      if (isStill(rec, ro)) return light(this, ro, rec);
      counts.lead++;
      return true;
    }
    if (!isStill(rec, ro)) return true;
    if (!current) { counts.stale++; return light(this, ro, rec); }
    counts.skipped++;
    return rec.skip = settledDraws.verify;
  };

  const updateForRender = bindings.updateForRender as (ro: AnyObj) => void;
  bindings.updateForRender = function (this: AnyObj, ro: AnyObj): void {
    if (!settledDraws.enabled) { ro.__pkSettled = undefined; updateForRender.call(this, ro); return; }
    bindingChanges.own = !fastBindingsState.enabled; bindingChanges.value = false;
    // checking: keep what each uniform held, to name the one that had changed after all
    const was = settledDraws.verify && ro.__pkSettled?.skip && !ro.__pkSettled.light ? held(ro) : null;
    updateForRender.call(this, ro);
    const state = ro._nodeBuilderState as AnyObj | null;
    if (!state) return;
    let rec = ro.__pkSettled as Rec | undefined;
    if (!rec || rec.state !== state || rec.material !== ro.material || rec.bindings !== ro._bindings) {
      rec = ro.__pkSettled = { key: keyOf(state, ro.material), state, material: ro.material, bindings: ro._bindings, attributes: null, index: null, indirect: null,
        version: -1, epoch: -1, buffers: [], versions: 0, dynamic: false, matrix: new Float64Array(16).fill(NaN), still: false, drawn: false, skip: false, light: false, quiet: 0, slot: slots++ & 3 } as Rec;
    }
    const key = rec.key;
    if (rec.skip) {
      rec.skip = false;
      const late = was && bindingChanges.value ? held(ro).filter((v, i) => v !== was[i]) : [];
      if (late.length) { const n = `${ro.object.name || ro.object.type} / ${ro.material.name || ro.material.type} ${late.slice(0, 3).join(' ')}`; settledDraws.wrong.set(n, (settledDraws.wrong.get(n) ?? 0) + 1); }
    }
    if (key.lead === rec && bindingChanges.own) key.version++;
    // before a lead has been found this render, "current" cannot be claimed: the values may have moved on from what the version stands for
    rec.version = key.led ? key.version : -1;
    if (rec.light) { rec.quiet = bindingChanges.own ? 0 : rec.quiet + 1; return; }
    rec.quiet = 0;
    rec.epoch = epoch;
    const g = ro.geometry, m = ro.object.matrixWorld.elements as ArrayLike<number>;
    if (rec.attributes !== ro.attributes || rec.index !== g.index || rec.indirect !== g.indirect || rec.attributes === null) {
      rec.attributes = ro.attributes; rec.index = g.index; rec.indirect = g.indirect;
      const own: AnyObj[] = [...ro.getAttributes()];
      if (g.index) own.push(g.index);
      if (g.indirect) own.push(g.indirect);
      for (const group of ro._bindings) if (group.bindings[0]?.groupNode.shared !== true) for (const b of group.bindings) if (b.isStorageBuffer && b.attribute) own.push(b.attribute);
      rec.attributes = ro.attributes;
      rec.buffers = own.map((a) => (a.isInterleavedBufferAttribute ? a.data : a) as { version: number });
      rec.dynamic = !fastBindingsState.strictAttrVersions && (rec.buffers as AnyObj[]).some((a) => a.usage === DYNAMIC);
    }
    rec.versions = sum(rec.buffers);
    // still = the last finished draw had this matrix too, so the "where it was" matrix of the motion vectors is on the card as well
    rec.still = rec.drawn && sameMatrix(rec.matrix, m);
    rec.drawn = false;
    if (!rec.still) for (let i = 0; i < 16; i++) rec.matrix[i] = m[i];
  };

  // three keeps "already updated in this render" in WeakMaps; for a node that is its own reference the note sits on the node
  const frame = nodes.nodeFrame as AnyObj, plain = Object.getPrototypeOf(frame).updateNode as ((n: AnyObj) => void) | undefined;
  if (plain) frame.updateNode = function (this: AnyObj, node: AnyObj): void {
    const type = node.getUpdateType();
    if (type === 'object') { node.updateReference(this); node.update(this); return; }
    if (type !== 'render' && type !== 'frame') return;
    if (!settledDraws.enabled || node.updateReference(this) !== node) { plain.call(this, node); return; }
    const seen = node.__pkSeen ??= { frame: null, render: -1, frameId: -1 };
    if (seen.frame !== this) { seen.frame = this; seen.render = seen.frameId = -1; }
    if (type === 'render') { if (seen.render !== this.renderId && node.update(this) !== false) seen.render = this.renderId; }
    else if (seen.frameId !== this.frameId && node.update(this) !== false) seen.frameId = this.frameId;
  };

  const updateAfter = nodes.updateAfter as (ro: AnyObj) => void;
  nodes.updateAfter = function (this: AnyObj, ro: AnyObj): void {
    updateAfter.call(this, ro);
    const rec = ro.__pkSettled as Rec | undefined;
    if (rec) rec.drawn = true;
  };

  const destroy = textures._destroyTexture as (t: unknown) => void;
  textures._destroyTexture = function (this: AnyObj, t: unknown): void { epoch++; destroy.call(this, t); };

  settledDraws.installed = true;
  return true;
}
