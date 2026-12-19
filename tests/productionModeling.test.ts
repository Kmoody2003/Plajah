import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOverlaps } from '../services/cad/overlaps';
import { pictureToClay } from '../services/argilla/pictureClay';
import { selectCanonicalVideoFrames } from '../services/characterRigger/sheetAnalyzer';
import { computeRenderResidualCorrections } from '../services/characterRigger/headGeometryFit';

test('repeated frontal frames do not invent a turnaround', () => {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let y = 5; y < 60; y++) for (let x = 21; x < 43; x++)
    data.set([150, 95, 65, 255], 4 * (64 * y + x));
  const frames = [0, 1, 2, 3].map(timeSec => ({ timeSec, rgba: { width: 64, height: 64, data } }));
  const result = selectCanonicalVideoFrames(frames);
  assert.ok(result.front);
  assert.equal(result.threeQuarter, undefined);
  assert.equal(result.profile, undefined);
  assert.equal(result.back, undefined);
  assert.equal(selectCanonicalVideoFrames([...frames, { ...frames[0], yawEstimate: -0.9 }]).profile?.yawEstimate, -0.9);
});

test('oblique errors affect the acceptance score even at zero frontal error', () => {
  const lm = Array.from({ length: 468 }, (_, i) => ({ x: i % 100, y: Math.floor(i / 100) }));
  const shifted = lm.map((p, i) => i === 1 ? { ...p, x: p.x + 10 } : p);
  const check = computeRenderResidualCorrections(lm, lm, 0.063, {
    qRenderLm: shifted, qRefLm: lm, qYawRad: Math.PI / 4,
  });
  assert.ok(check.rmsMm > 0);
  assert.ok(check.geometryPct < 100);
});

test('invalid depth samples fall back to finite clay', async () => {
  const mask = new Float32Array(32 * 32);
  for (let y = 4; y < 28; y++) mask.fill(1, y * 32 + 5, y * 32 + 27);
  const field = await pictureToClay({ mask, maskSize: 32, aspect: 1,
    depth: new Float32Array(1024).fill(NaN), depthSize: 32 }, { grid: 12, band: 0.08 });
  assert.ok(field.values.length > 0 && field.values.every(Number.isFinite));
});

test('overlap review excludes contact and duplicate element pairs', () => {
  const part = (id: string, x: number, elementId = id) => ({ id, name: id, elementId,
    positions: new Float32Array([x,0,0,x+1,1,0,x,0,1]), indices: new Uint32Array([0,1,2]) });
  const parts = [part('a',0), part('b',1), part('c',0.5), part('d',0.5,'c')];
  const result = findOverlaps(parts);
  assert.equal(result.pairs.length, 2);
  assert.deepEqual(result.pairs[0].depth, [0.5,1,1]);
  assert.equal(findOverlaps(parts, 1).truncated, true);
});

import * as THREE from 'three';
import { checkExportSkin } from '../components/avatar/designer/exportGlb';

test('GLB skin preflight rejects invalid joints and weights without editing the live rig', () => {
  const mesh = new THREE.SkinnedMesh();
  mesh.bind(new THREE.Skeleton([new THREE.Bone()]));
  mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0],3));
  const weights = new THREE.Float32BufferAttribute([1,0,0,0],4);
  const joints = new THREE.Uint16BufferAttribute([0,0,0,0],4);
  mesh.geometry.setAttribute('skinWeight', weights);
  mesh.geometry.setAttribute('skinIndex', joints);
  checkExportSkin(mesh);
  weights.setX(0, 0.5);
  assert.throws(() => checkExportSkin(mesh), /normalized/);
  assert.equal(weights.getX(0), 0.5);
  weights.setX(0, 1);
  joints.setX(0, 1);
  assert.throws(() => checkExportSkin(mesh), /invalid bone/);
});
