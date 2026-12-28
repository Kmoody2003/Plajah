import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three'; import { skinTextureName } from './skinMaterial';
test('a tone is matched to the photograph it is nearest to, as the eye sees it', () => {
  const s = { sex: 0.1, age: 29 }; assert.match(skinTextureName(s, '#946954'), /asian/); assert.match(skinTextureName(s, '#4a2f22'), /african/); assert.match(skinTextureName(s, '#d9b8a4'), /caucasian/);
  assert.match(skinTextureName({ ...s, blendA: 0.8, blendB: 0.1, blendC: 0.1 }, '#d9b8a4'), /african/, 'a chosen ancestry is kept'); void THREE;
});
