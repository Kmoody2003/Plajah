import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { Props } from '../../games/era-clash-3d/src/props';
import { GpuDynamicResolution } from '../../games/era-clash-3d/src/core/perfKit';

async function check() {
  let sample = 0, h = 720;
  const renderer = { backend: { hasFeature: () => true }, resolveTimestampsAsync: async () => sample };
  const d = new GpuDynamicResolution(renderer as unknown as T.WebGPURenderer,
    {start:h, min:380, max:720, targetMs:16.7, apply: v => { h = v; }});
  async function frames(n: number) {
    for (let i = 0; i < n; i++) { d.afterRender(1/60); await Promise.resolve(); }
  }
  await frames(120);
  assert.ok(d.stale);
  sample = 30;
  await frames(120);
  assert.ok(!d.stale && h < 720 && h >= 380);
  d.setBounds(380, 460, 400);
  sample = 5;
  await frames(180);
  assert.ok(h <= 460 && 460 - h < 8); // controller steps in 8-pixel increments

  const props = new Props({} as never);
  const proxy = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial());
  props.add(proxy, 'crate');
  props.batch();
  const batch = props.group.children.find(o => o instanceof T.InstancedMesh) as T.InstancedMesh;
  const version = batch.instanceMatrix.version;
  props.sync(false);
  assert.equal(batch.instanceMatrix.version, version);
  const body = props.bodies[0];
  props.grab(body);
  proxy.position.x = 21;
  props.sync(false);
  assert.equal(batch.instanceMatrix.array[12], 21);
  body.held = false;
  proxy.position.x = 22;
  props.sync(false);
  assert.equal(batch.instanceMatrix.array[12], 22);
  body.gone = true;
  props.sync(false);
  assert.equal(batch.instanceMatrix.array[0], 0);
  console.log('PASS timing fallback, recovery, bounds, sleeping props, held props, settling, breakage');
}
void check();
