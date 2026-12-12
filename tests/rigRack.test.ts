// The Rig Rack (services/melos/beats/fx/rigRack.ts): flat serialization round-trips, every named
// rig is valid, editing keeps lanes legal, macros drive their targets, and the live graph builds
// every preset (each module a real catalog device), lines parallel lanes up and only rewires on a
// structural change. Runs on a fake AudioContext like melosFxChainLive.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FxChainHost, deviceByType, newInstance, type FxInstance } from '../services/melos/beats/fx/devices';
import {
  RIG_MODULES, SPLIT_CODE, RigRackDevice, assignMacro, decodeRig, effectiveParams, emptyRig, encodeRig,
  insertModule, macroLabel, moduleKnobs, moduleParamSpecs, moveSlot, removeSlot, rigGroups, rigModuleById, unassignMacro,
} from '../services/melos/beats/fx/rigRack';
import { rigPresets, RIG_PRESET_COUNT } from '../services/melos/beats/fx/rigPresets';

let connects = 0;
const param = () => ({ value: 0, setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; }, setTargetAtTime() { return this; }, cancelScheduledValues() { return this; }, exponentialRampToValueAtTime() { return this; } });
function fakeNode(): Record<string, unknown> {
  const store: Record<string | symbol, unknown> = {};
  return new Proxy(store, {
    get(t, k) {
      if (k === 'connect') return (dst: unknown) => { connects++; return dst; };
      if (k === 'disconnect') return () => undefined;
      if (k === 'getFloatFrequencyData' || k === 'getByteFrequencyData' || k === 'getFloatTimeDomainData' || k === 'getByteTimeDomainData' || k === 'start' || k === 'stop' || k === 'setPeriodicWave') return () => undefined;
      if (k === 'getChannelData') return () => new Float32Array(1 << 18);
      if (k === 'then') return undefined;
      if (!(k in t)) t[k] = param();
      return t[k];
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const ctx = new Proxy({ sampleRate: 48000, currentTime: 0 } as Record<string, unknown>, {
  get(t, k) {
    if (k in t) return t[k as string];
    if (typeof k === 'string' && k.startsWith('create')) return () => fakeNode();
    return undefined;
  },
}) as unknown as BaseAudioContext;

test('module codes are unique and every module runs a real catalog device', () => {
  assert.equal(new Set(RIG_MODULES.map((m) => m.code)).size, RIG_MODULES.length);
  assert.equal(new Set(RIG_MODULES.map((m) => m.id)).size, RIG_MODULES.length);
  for (const m of RIG_MODULES) {
    if (m.code === SPLIT_CODE) continue;
    const d = deviceByType(m.device);
    assert.ok(d, `${m.id}: no device ${m.device}`);
    const keys = new Set(d!.params.map((p) => p.key));
    for (const k of [...Object.keys(m.fixed ?? {}), ...Object.keys(m.defaults ?? {}), ...(m.keys ?? [])]) assert.ok(keys.has(k), `${m.id}: ${m.device} has no param ${k}`);
    assert.ok(moduleKnobs(m).length > 0, `${m.id} shows no knobs`);
  }
  // the categories Guitar Rig has: pedals, amps, cabs, rack FX (comp, EQ, mod, delay, reverb, pitch), splits
  for (const id of ['od', 'fuzz', 'head', 'cab', 'comp', 'eq', 'chorus', 'delay', 'reverb', 'pitch', 'split']) assert.ok(rigModuleById(id), id);
});

test('24 named rigs across clean, crunch, metal, bass, vocal and synth mangle — all valid', () => {
  const presets = rigPresets();
  assert.equal(presets.length, RIG_PRESET_COUNT);
  assert.ok(presets.length >= 20);
  for (const c of ['clean', 'crunch', 'metal', 'bass', 'vocal', 'synth']) assert.ok(presets.filter((p) => p.category === c).length >= 3, c);
  assert.equal(new Set(presets.map((p) => p.id)).size, presets.length);
  for (const p of presets) {
    const doc = decodeRig(p.params);
    assert.ok(doc.slots.length > 0, `${p.id} empty`);
    for (const s of doc.slots) {
      const def = RIG_MODULES.find((m) => m.code === s.code)!;
      const specs = new Set(moduleParamSpecs(def).map((x) => x.key));
      for (const k of Object.keys(s.params)) assert.ok(specs.has(k), `${p.id}: ${def.id} has no param ${k}`);
      for (const spec of moduleParamSpecs(def)) {
        const v = s.params[spec.key];
        assert.ok(v >= spec.min - 1e-9 && v <= spec.max + 1e-9, `${p.id}: ${def.id}.${spec.key} = ${v} outside ${spec.min}..${spec.max}`);
      }
    }
    assert.ok(doc.targets.some((t) => t.length > 0), `${p.id} has no macros`);
    // the macros named in the spec all survived encoding (none silently dropped)
    const n = doc.targets.reduce((a, t) => a + t.length, 0);
    assert.equal(n, Object.keys(p.params).filter((k) => /^t\d+_\d+_id$/.test(k)).length);
    // round trip
    assert.deepEqual(encodeRig(decodeRig(p.params)), p.params, `${p.id} does not round-trip`);
  }
});

test('a new Rig Rack instance arrives as a playable rig', () => {
  const inst = newInstance('rigrack')!;
  const doc = decodeRig(inst.params);
  assert.ok(doc.slots.length >= 3);
  assert.ok(doc.slots.some((s) => rigModuleById('head')!.code === s.code));
});

test('editing: insert, move, remove and splits keep the rack legal', () => {
  let doc = emptyRig();
  doc = insertModule(doc, rigModuleById('head')!.code, 0);
  doc = insertModule(doc, rigModuleById('cab')!.code, 1);
  doc = insertModule(doc, rigModuleById('od')!.code, 0);
  assert.deepEqual(doc.slots.map((s) => rigModuleById('od')!.code === s.code ? 'od' : s.code === 20 ? 'head' : 'cab'), ['od', 'head', 'cab']);
  doc = insertModule(doc, SPLIT_CODE, 3);
  doc = insertModule(doc, rigModuleById('chorus')!.code, 4, 1);
  doc = insertModule(doc, rigModuleById('delay')!.code, 5, 2);
  const g = rigGroups(doc);
  assert.equal(g.length, 4);
  assert.equal(g[3].kind, 'split');
  if (g[3].kind === 'split') { assert.equal(g[3].a.length, 1); assert.equal(g[3].b.length, 1); }
  // a split can't go inside a lane
  assert.equal(insertModule(doc, SPLIT_CODE, 5, 1), doc);
  // moving the split moves its lanes with it
  const splitId = doc.slots[3].id;
  const moved = moveSlot(doc, splitId, 0);
  assert.equal(moved.slots[0].code, SPLIT_CODE);
  assert.deepEqual(moved.slots.slice(1, 3).map((s) => s.lane), [1, 2]);
  assert.equal(rigGroups(moved).length, 4);
  // removing the split removes its lanes
  const removed = removeSlot(doc, splitId);
  assert.equal(removed.slots.length, 3);
  // an orphan lane slot (its split moved away) falls back to the main rack
  const orphan = moveSlot(doc, doc.slots[4].id, 0, 1);
  assert.equal(orphan.slots[0].lane, 0);
  // encoding drops nothing and leaves no stale keys behind
  const p = encodeRig(removed);
  assert.equal(p.n, 3);
  assert.ok(!Object.keys(p).some((k) => k.startsWith('s3')));
});

test('macros drive their targets, fixed params win, labels name the knob', () => {
  let doc = emptyRig();
  doc = insertModule(doc, rigModuleById('head')!.code, 0);
  const head = doc.slots[0];
  doc = assignMacro(doc, 0, { id: head.id, key: 'gain', lo: 0.2, hi: 0.8 });
  doc = assignMacro(doc, 0, { id: head.id, key: 'cab', lo: 0, hi: 5 }); // cab is fixed on a head
  doc.macros[0] = 0.5;
  const eff = effectiveParams(doc, doc.slots[0]);
  assert.ok(Math.abs(eff.gain - 0.5) < 1e-9);
  assert.equal(eff.cab, 6, 'a head keeps its line out whatever a macro says');
  assert.equal(macroLabel(doc, 0), 'Amp Gain');
  assert.equal(macroLabel(doc, 1), 'Macro 2');
  const back = decodeRig(encodeRig(doc));
  assert.deepEqual(back.targets[0].map((t) => t.key).sort(), ['cab', 'gain']);
  assert.equal(unassignMacro(doc, 0, head.id, 'gain').targets[0].length, 1);
  // removing the module drops its macro targets
  assert.equal(removeSlot(doc, head.id).targets[0].length, 0);
});

test('every preset builds as a live graph of real devices, on a track and on the master', () => {
  for (const p of rigPresets()) {
    const host = new FxChainHost(ctx);
    const inst: FxInstance = { id: 'rack', type: 'rigrack', on: true, params: p.params };
    host.setChain([inst]);
    const rack = host.nodeOf('rack') as RigRackDevice;
    assert.ok(rack instanceof RigRackDevice, p.id);
    for (const s of decodeRig(p.params).slots) {
      if (s.code === SPLIT_CODE) continue;
      assert.ok(rack.slotNode(s.id), `${p.id}: slot ${s.id} has no device`);
    }
    host.dispose();
  }
});

test('a knob move pushes params without rewiring; adding a module rewires', () => {
  const host = new FxChainHost(ctx);
  const inst = newInstance('rigrack')!;
  host.setChain([inst]);
  const rack = host.nodeOf(inst.id) as RigRackDevice;
  const doc = decodeRig(inst.params);
  const head = doc.slots.find((s) => s.code === rigModuleById('head')!.code)!;
  const node = rack.slotNode(head.id)!;
  let pushed = 0;
  const orig = node.setParams.bind(node);
  node.setParams = (p) => { pushed++; orig(p); };
  // count the rack's own rewires (the Web Audio stand-ins may reconnect inside a device)
  let rewires = 0;
  const r = rack as unknown as { rewire: () => void };
  const origRewire = r.rewire.bind(rack);
  r.rewire = () => { rewires++; origRewire(); };
  const turned = encodeRig({ ...doc, slots: doc.slots.map((s) => (s.id === head.id ? { ...s, params: { ...s.params, treble: 0.9 } } : s)) }); // (gain is on a macro in this rig)
  host.setChain([{ ...inst, params: turned }]);
  assert.equal(pushed, 1);
  assert.equal(rewires, 0, 'a knob move must not rewire');
  const grown = encodeRig(insertModule(decodeRig(turned), rigModuleById('delay')!.code, doc.slots.length));
  host.setChain([{ ...inst, params: grown }]);
  assert.equal(rewires, 1, 'a new module must be wired in');
  host.dispose();
});

test('parallel lanes and the dry path are lined up for the amp latency', () => {
  // lane A: a tube head (33.5 samples of resampling), lane B: a plain gain (0)
  let doc = emptyRig();
  doc = insertModule(doc, SPLIT_CODE, 0);
  doc = insertModule(doc, rigModuleById('head')!.code, 1, 1);
  doc = insertModule(doc, rigModuleById('gain')!.code, 2, 2);
  const rack = new RigRackDevice(ctx, deviceByType);
  rack.setParams(encodeRig({ ...doc, mix: 50 }));
  const internals = rack as unknown as { splits: Map<number, { delayA: DelayNode; delayB: DelayNode }>; dryDelay: DelayNode };
  const sp = internals.splits.get(doc.slots[0].id)!;
  assert.equal(sp.delayA.delayTime.value, 0);
  assert.ok(Math.abs(sp.delayB.delayTime.value - 33.5 / 48000) < 1e-9);
  assert.ok(Math.abs(internals.dryDelay.delayTime.value - 33.5 / 48000) < 1e-9);
  rack.dispose();
});
