import test from 'node:test'; import assert from 'node:assert/strict'; import { faceFade } from './faceFade';
test('the face fades out over centimetres, never from one point to the next', () => {
  assert.equal(faceFade(0.05, 0.05), 1); assert.equal(faceFade(-0.05, 0.05), 0); assert.equal(faceFade(0.05, -0.06), 0);
  for (let z = -0.06; z < 0.02; z += 0.004) assert.ok(faceFade(0.05, z + 0.004) - faceFade(0.05, z) < 0.2);
});
