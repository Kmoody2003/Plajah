// playkit/render/fastBindings.ts
//
// A lighter version of three's per-draw bindings check (renderers/common/Bindings.js `_update`, r184), which was the largest single function on
// Apex's game thread: 8.4% of it at a city block with 1,900 draws (2026-12-23). For every binding of every draw three looked a version up through
// two WeakMaps (NodeManager.updateGroup) and, for every texture, two more records it only needs when the bind group has to be rebuilt.
// Here the version sits on the binding itself, and the rebuild key is worked out only when a rebuild is due. The result is the same.
//
// Written against three r184. `installFastBindings` checks three's release and the parts it uses, and does nothing if either differs.
import { REVISION } from 'three/webgpu';

type Binding = {
  groupNode: { version: number; shared?: boolean }; isStorageBuffer?: boolean; isUniformsGroup?: boolean; isUniformBuffer?: boolean; isSampledTexture?: boolean; isSampler?: boolean; isBuffer?: boolean;
  attribute?: { isIndirectStorageBufferAttribute?: boolean }; texture?: Tex; update(): boolean; generation?: number; samplerKey?: string; store?: boolean;
  updateRanges?: unknown[]; clearUpdateRanges?(): void; _pkGroup?: object; _pkVersion?: number;
};
type Tex = { id: number; version: number; isStorageTexture?: boolean; mipmapsAutoUpdate?: boolean };
type BindGroup = { bindings: Binding[] };
type TexData = { generation?: number; bindGroups: Set<BindGroup>; isDefaultTexture?: boolean };
type Bindings = {
  backend: { get(o: object): { attribute?: unknown; externalTexture?: unknown }; updateBinding(b: Binding): void; updateBindings(g: BindGroup, all: unknown, cacheIndex: number, version: number): void; generateMipmaps(t: Tex): void };
  nodes: { updateGroup(b: Binding): boolean };
  textures: { get(t: Tex): TexData; updateTexture(t: Tex): void; updateSampler(t: Tex): string; needsMipmaps(t: Tex): boolean };
  attributes: { update(a: unknown, type: number): void };
  get(o: object): { needsMipmap?: boolean };
  _update(g: BindGroup, all: unknown): void;
};
const STORAGE = 3, INDIRECT = 4;                                        // AttributeType in three's renderers/common/Constants.js

export const fastBindingsState = { installed: false, enabled: true, strictAttrVersions: false };
/** own: something in the drawn object's own group (not shared by the render) changed since this was last cleared; read by settledDraws.ts */
export const bindingChanges = { own: false,
  /** set while a still object is checked: the uniform nodes that hold only its place, which need no comparing */
  place: null as Set<unknown> | null,
  /** a value or picture that can be compared changed (plain arrays always go up again, so they count in `own` only) */
  value: false,
  /** diagnosis: which uniforms change on still objects, by name */
  why: null as Map<string, number> | null };

type Uniforms = { uniforms: { nodeUniform?: { node?: unknown } }[]; updateByType(u: unknown): boolean | undefined; _pkRest?: unknown[] };
function note(u: unknown): void { const n = (u as { nodeUniform?: { node?: { name?: string; uuid?: string; id?: number; value?: unknown } }; name?: string }), k = `${n.name} #${n.nodeUniform?.node?.id} ${n.nodeUniform?.node?.name ?? ''}`; bindingChanges.why!.set(k, (bindingChanges.why!.get(k) ?? 0) + 1); }
function updateRest(group: Uniforms, place: Set<unknown>): boolean {
  const rest = group._pkRest ??= group.uniforms.filter((u) => !place.has(u.nodeUniform?.node));
  let updated = false;
  for (let i = 0; i < rest.length; i++) if (group.updateByType(rest[i]) === true) { updated = true; if (bindingChanges.why) note(rest[i]); }
  return updated;
}

function update(this: Bindings, bindGroup: BindGroup, bindings: unknown): void {
  const backend = this.backend, list = bindGroup.bindings;
  let rebuild = false;
  for (let i = 0; i < list.length; i++) {
    const binding = list[i], group = binding.groupNode;
    // NodeManager.updateGroup: has this binding seen this version of its group?
    if (binding._pkGroup === group && binding._pkVersion === group.version) continue;
    binding._pkGroup = group; binding._pkVersion = group.version;
    if (binding.isStorageBuffer) {
      const attribute = binding.attribute!, data = backend.get(binding);
      this.attributes.update(attribute, attribute.isIndirectStorageBufferAttribute ? INDIRECT : STORAGE);
      if (data.attribute !== attribute) { data.attribute = attribute; rebuild = true; }
      if (attribute.isIndirectStorageBufferAttribute) bindingChanges.own = true;
    }
    if (binding.isUniformBuffer) {
      if (bindingChanges.place !== null && binding.isUniformsGroup ? updateRest(binding as unknown as Uniforms, bindingChanges.place) : binding.update()) { backend.updateBinding(binding); if (group.shared !== true) { bindingChanges.own = true; if (binding.isUniformsGroup) bindingChanges.value = true; else if (bindingChanges.why) bindingChanges.why.set('array', (bindingChanges.why.get('array') ?? 0) + 1); } }
    } else if (binding.isSampledTexture) {
      const updated = binding.update(), texture = binding.texture!;
      if (updated) {
        if (group.shared !== true) { bindingChanges.own = bindingChanges.value = true; bindingChanges.why?.set('texture', (bindingChanges.why.get('texture') ?? 0) + 1); }
        const data = this.textures.get(texture);
        this.textures.updateTexture(texture);
        if (binding.generation !== data.generation) { binding.generation = data.generation; rebuild = true; }
        data.bindGroups.add(bindGroup);
      }
      if (texture.isStorageTexture === true && texture.mipmapsAutoUpdate === true) {
        const data = this.get(texture);
        if (binding.store === true) data.needsMipmap = true;
        else if (this.textures.needsMipmaps(texture) && data.needsMipmap === true) { backend.generateMipmaps(texture); data.needsMipmap = false; }
      }
    } else if (binding.isSampler) {
      if (binding.update()) {
        const key = this.textures.updateSampler(binding.texture!);
        if (binding.samplerKey !== key) { binding.samplerKey = key; rebuild = true; }
      }
    }
    if (binding.isBuffer && binding.updateRanges!.length > 0) binding.clearUpdateRanges!();
  }
  if (!rebuild) return;
  bindingChanges.own = bindingChanges.value = true;
  // the key three keeps rebuilt bind groups under: from every sampled texture of the group, whether or not its group version moved this draw
  let cache = true, cacheIndex = 0, version = 0;
  for (let i = 0; i < list.length; i++) {
    const binding = list[i];
    if (!binding.isSampledTexture || binding.isStorageBuffer || binding.isUniformBuffer) continue;
    const texture = binding.texture!;
    if (backend.get(texture).externalTexture !== undefined || this.textures.get(texture).isDefaultTexture) cache = false;
    else { cacheIndex = cacheIndex * 10 + texture.id; version += texture.version; }
  }
  backend.updateBindings(bindGroup, bindings, cache ? cacheIndex : 0, version);
}

/** Swap in the lighter check on this renderer. Returns false, changing nothing, if three's internals are not the ones this was written for. */
export function installFastBindings(renderer: unknown): boolean {
  const b = (renderer as { _bindings?: Bindings })._bindings;
  if (!b || typeof b._update !== 'function' || !b.nodes?.updateGroup || !b.textures?.updateSampler || !b.backend?.updateBindings || !b.attributes?.update) return false;
  // the function mirrored above is r184's; a bundler renames its variables, so the check is the release number, not the text
  if (REVISION !== '184') return false;
  const original = Object.getPrototypeOf(b)._update as Bindings['_update'];
  b._update = function (this: Bindings, g, all) { if (fastBindingsState.enabled) update.call(this, g, all); else original.call(this, g, all); };
  // three r184 WebGPU Attributes.update() checks `data.version < attr.version || attr.usage === DynamicDrawUsage`,
  // unconditionally calling queue.writeBuffer on 100% of every DynamicDrawUsage buffer on EVERY scene & shadow pass
  // even when needsUpdate was never set (13.3 MB/frame in Apex!). Match WebGL2 by uploading strictly on version++!
  const attrs = b.attributes as unknown as {
    get?(a: unknown): { version?: number };
    _getBufferAttribute?(a: unknown): { version: number };
    backend?: { updateAttribute?(a: unknown): void };
    update(a: unknown, type: number): void;
  };
  if (typeof attrs.get === 'function' && typeof attrs._getBufferAttribute === 'function' && typeof attrs.backend?.updateAttribute === 'function') {
    const origAttrUpdate = attrs.update.bind(attrs);
    attrs.update = function (a: unknown, type: number) {
      if (!fastBindingsState.enabled) { origAttrUpdate(a, type); return; }
      const data = attrs.get!(a);
      if (data.version === undefined) { origAttrUpdate(a, type); return; }
      const ba = attrs._getBufferAttribute!(a);
      if (data.version < ba.version) {
        attrs.backend!.updateAttribute!(a);
        data.version = ba.version;
      }
    };
    fastBindingsState.strictAttrVersions = true;
  }
  fastBindingsState.installed = true;
  return true;
}
