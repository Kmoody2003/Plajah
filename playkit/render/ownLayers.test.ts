import test from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu'; import { mrt, output, vec4 } from 'three/tsl';
import { ownLayers } from './ownLayers';
test('in a picture with layers its own values take the place of the picture\'s', () => {
  const scene = mrt({ output, normal: vec4(1, 1, 1, 1) } as never) as unknown as THREE.MRTNode, clear = vec4(0, 0, 0, 0);
  const both = scene.merge(ownLayers({ output, normal: clear }) as never) as unknown as { outputNodes: Record<string, unknown>; isMRTNode: boolean };
  assert.ok(both.isMRTNode); assert.equal(both.outputNodes.normal, clear); assert.equal(both.outputNodes.output, output);
});
test('as the whole output it is the colour alone, whatever the picture is', () => {
  const own = ownLayers({ output, normal: vec4(0, 0, 0, 0) }) as unknown as { members: unknown[]; setup(b: unknown): unknown; isOutputStructNode: boolean };
  const props: Record<string, unknown> = {}; own.setup({ getNodeProperties: () => props, renderer: { getRenderTarget: () => null } });
  assert.ok(own.isOutputStructNode); assert.equal(own.members.length, 1);
});
