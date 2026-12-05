// MEKA factory kits: velocity layers + round robins on a pad, and the Plajah kit manifest.
// Pure: tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc, padLayersLive, padSampleRefs } from '../services/melos/beats/grooveDoc';
import { applyUserKit } from '../services/melos/beats/kits/applyKit';
import { clearPad } from '../services/melos/beats/channelOps';
import { factoryKitRefs, factoryKitToUserKit } from '../services/melos/beats/kits/factoryKits';
import { FACTORY_KITS, FACTORY_KIT_TOKEN } from '../services/melos/beats/kits/factoryKitData';
import { applyVelCurve, pickLayerSample } from '../services/melos/beats/engine/voices';

test('every factory kit is 16 slots of well-formed, ascending velocity layers', () => {
  assert.ok(FACTORY_KITS.length >= 4);
  const ids = new Set<string>();
  for (const k of FACTORY_KITS) {
    assert.ok(!ids.has(k.id), `duplicate kit id ${k.id}`); ids.add(k.id);
    assert.equal(k.pads.length, 16, k.id);
    assert.ok(k.credit.length > 0 && (k.license === 'CC0-1.0' || k.license === 'CC-BY-4.0'), k.id);
    for (const p of k.pads) {
      if (!p) continue;
      assert.ok(p.L.length >= 1 && p.L.length <= 4, `${k.id}/${p.n}`);
      let prev = 0;
      for (const [maxVel, takes] of p.L) {
        assert.ok(maxVel > prev && maxVel <= 127, `${k.id}/${p.n} layer order`); prev = maxVel;
        assert.ok(takes.length >= 1);
        for (const t of takes) { assert.match(t.h, /^[0-9a-f]{64}$/); assert.ok(t.d > 0.02 && t.d <= 5); }
      }
      assert.equal(prev, 127, `${k.id}/${p.n} top layer must reach 127`);
    }
  }
});

test('a factory kit loads onto a Group with layered pads and Storage fallbacks', () => {
  const doc = newGrooveDoc('u');
  const kit = factoryKitToUserKit(FACTORY_KITS[0], FACTORY_KIT_TOKEN);
  applyUserKit(doc, 0, kit);
  const kick = doc.kit[0];
  assert.equal(kick.source, 'sample');
  assert.ok(padLayersLive(kick));
  const refs = padSampleRefs(kick);
  assert.ok(refs.length >= 4);
  for (const r of refs) {
    assert.match(r.key, /^melos\/beats\/samples\/[0-9a-f]{64}$/);
    assert.ok(r.lockerUrl?.includes(encodeURIComponent('meka/kits/v1/')) && r.lockerUrl.includes(FACTORY_KIT_TOKEN));
  }
  assert.equal(new Set(factoryKitRefs(kit).map((r) => r.key)).size, factoryKitRefs(kit).length);
});

test('velocity picks the layer, the counter rotates the round robin', () => {
  const doc = newGrooveDoc('u');
  applyUserKit(doc, 0, factoryKitToUserKit(FACTORY_KITS[0], FACTORY_KIT_TOKEN));
  const pad = doc.kit[0];
  const layers = pad.layers!;
  const soft = pickLayerSample(pad, 10, 0)!;
  const hard = pickLayerSample(pad, 127, 0)!;
  assert.equal(soft.key, layers[0].samples[0].key);
  assert.equal(hard.key, layers[layers.length - 1].samples[0].key);
  const top = layers[layers.length - 1].samples;
  if (top.length > 1) assert.notEqual(pickLayerSample(pad, 127, 1)!.key, hard.key);
  assert.equal(pickLayerSample(pad, 127, top.length)!.key, hard.key); // wraps
  // Layered pads get a gentle taper: the soft recording already carries the dynamics.
  assert.ok(applyVelCurve(pad, 40) > 0.4);
});

test('replacing or clearing the sample turns the layers off', () => {
  const doc = newGrooveDoc('u');
  applyUserKit(doc, 0, factoryKitToUserKit(FACTORY_KITS[0], FACTORY_KIT_TOKEN));
  const pad = doc.kit[2];
  pad.sample = { key: 'melos/beats/samples/abc', name: 'mine.wav', durationSec: 1 };
  assert.equal(padLayersLive(pad), false);
  assert.deepEqual(padSampleRefs(pad).map((r) => r.key), ['melos/beats/samples/abc']);
  assert.equal(pickLayerSample(pad, 127, 3)!.key, 'melos/beats/samples/abc');
  assert.ok(applyVelCurve(pad, 40) < 0.2); // back to the one-shot taper
  clearPad(doc, 4);
  assert.equal(doc.kit[4].layers, undefined);
  assert.deepEqual(padSampleRefs(doc.kit[4]), []);
});
