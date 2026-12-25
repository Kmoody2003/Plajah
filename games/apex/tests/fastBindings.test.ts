// The lighter bindings check makes the same calls, in the same order, as three's own.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error three ships no types for its internals
import ThreeBindings from 'three/src/renderers/common/Bindings.js';
// @ts-expect-error three ships no types for its internals
import ChainMap from 'three/src/renderers/common/ChainMap.js';
import { installFastBindings, fastBindingsState } from '../../../playkit/render/fastBindings';

type Tex = { id: number; version: number; isStorageTexture?: boolean; mipmapsAutoUpdate?: boolean };
function world(): { run(fast: boolean, steps: Array<() => void>): string[] } {
  return { run(fast, steps) {
    const log: string[] = [], group = { version: 1 }, shared = { version: 1 };
    const texA: Tex = { id: 3, version: 1 }, texB: Tex = { id: 7, version: 1 }, texS: Tex = { id: 9, version: 1, isStorageTexture: true, mipmapsAutoUpdate: true };
    const sampled = (t: Tex, g: { version: number }, store = false): Record<string, unknown> => ({ groupNode: g, isSampledTexture: true, texture: t, version: 0, store, update() { if (this.version !== (this.texture as Tex).version) { this.version = (this.texture as Tex).version; return true; } return false; } });
    const sampler = (t: Tex): Record<string, unknown> => ({ groupNode: group, isSampler: true, texture: t, version: 0, update() { if (this.version !== (this.texture as Tex).version) { this.version = (this.texture as Tex).version; return true; } return false; } });
    let dirty = true;
    const ubo = { groupNode: group, isUniformBuffer: true, isBuffer: true, updateRanges: [1] as unknown[], update: () => dirty, clearUpdateRanges() { this.updateRanges = []; log.push('clearRanges'); } };
    const storage = { groupNode: shared, isStorageBuffer: true, isBuffer: true, updateRanges: [] as unknown[], attribute: { isIndirectStorageBufferAttribute: true }, update: () => false };
    const g1 = { bindings: [ubo, sampled(texA, group), sampler(texA), sampled(texB, group), sampled(texS, group, true)] }, g2 = { bindings: [storage] };
    const texData = new Map<Tex, { generation: number; bindGroups: Set<unknown>; isDefaultTexture: boolean }>(), bData = new Map<object, Record<string, unknown>>(), own = new Map<object, Record<string, unknown>>();
    const of = <K extends object, V>(m: Map<K, V>, k: K, make: () => V): V => { let v = m.get(k); if (!v) m.set(k, v = make()); return v; };
    const groupsData = new ChainMap();
    const self = {
      backend: { get: (o: object) => of(bData, o, () => ({})), updateBinding: () => log.push('updateBinding'), updateBindings: (g: unknown, _a: unknown, ci: number, v: number) => log.push(`rebuild ${g === g1 ? 'g1' : 'g2'} ${ci} ${v}`), generateMipmaps: () => log.push('mips') },
      nodes: { groupsData, updateGroup(b: { groupNode: { version: number } }) { let d = groupsData.get([b.groupNode, b]); if (!d) groupsData.set([b.groupNode, b], d = {}); if (d.version !== b.groupNode.version) { d.version = b.groupNode.version; return true; } return false; } },
      textures: { get: (t: Tex) => of(texData, t, () => ({ generation: 0, bindGroups: new Set(), isDefaultTexture: false })), updateTexture: (t: Tex) => { log.push('tex ' + t.id); of(texData, t, () => ({ generation: 0, bindGroups: new Set(), isDefaultTexture: false })).generation = t.version; }, updateSampler: (t: Tex) => { log.push('sampler ' + t.id); return 's' + t.version; }, needsMipmaps: () => true },
      attributes: { update: (_a: unknown, type: number) => log.push('attr ' + type) },
      get: (o: object) => of(own, o, () => ({})),
      _update: ThreeBindings.prototype._update as (g: unknown, all: unknown) => void,
    };
    Object.setPrototypeOf(self, ThreeBindings.prototype);
    if (fast) { assert.equal(installFastBindings({ _bindings: self }), true); fastBindingsState.enabled = true; }
    const all = [g1, g2], draw = (): void => { for (const g of all) self._update(g, all); log.push('--'); };
    const ctx = { group, shared, texA, texB, texS, setDirty: (v: boolean) => { dirty = v; } };
    (world as unknown as { ctx: typeof ctx }).ctx = ctx;
    draw();
    for (const s of steps) { s(); draw(); }
    return log;
  } };
}
const ctx = (): { group: { version: number }; shared: { version: number }; texA: Tex; texB: Tex; texS: Tex; setDirty(v: boolean): void } => (world as unknown as { ctx: ReturnType<typeof ctx> }).ctx;

test('same calls as three across first draw, repeats, texture changes and group changes', () => {
  const steps = [
    () => { /* nothing changed, group not bumped: every binding is skipped */ },
    () => { ctx().group.version++; ctx().setDirty(false); },
    () => { ctx().group.version++; ctx().texB.version++; },
    () => { ctx().shared.version++; },
    () => { ctx().group.version++; ctx().texA.version++; ctx().texS.version++; ctx().setDirty(true); },
  ];
  const three = world().run(false, steps), fast = world().run(true, steps);
  assert.ok(three.some((l) => l.startsWith('rebuild g1')) && three.includes('mips') === false && three.includes('attr 4'));
  assert.deepEqual(fast, three);
});

test('declines when the renderer is not shaped like three r184', () => {
  assert.equal(installFastBindings({}), false);
  assert.equal(installFastBindings({ _bindings: { _update() { /* no nodes, textures or backend */ } } }), false);
});
