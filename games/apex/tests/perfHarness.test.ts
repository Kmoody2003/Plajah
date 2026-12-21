// games/apex/tests/perfHarness.test.ts
//
// Unit tests for games/apex/tools/perf/{stats,compare,run}.mjs.
// Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/perfHarness.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClosedPathMetrics,
  compareReports,
  computeFrameStats,
  computeNoiseFloor,
  formatComparisonTable,
  samplePathPose,
} from '../tools/perf/stats.mjs';

test('computeFrameStats computes percentiles, slow-frame counts, and filters >=500ms stalls', () => {
  const stats = computeFrameStats([10, 12, 16, 17, 20, 35, 0, -5, 650]);
  assert.equal(stats.count, 6);
  assert.equal(stats.droppedStalls, 1);
  assert.equal(stats.p50, 16);
  assert.equal(stats.p95, 35);
  assert.equal(stats.p99, 35);
  assert.equal(stats.slowOver16_67, 3);
  assert.equal(stats.slowOver33, 1);
  assert.equal(stats.slowOver16_67Pct, 50);
  assert.equal(stats.slowOver33Pct, 16.67);
  assert.ok(stats.fps > 50 && stats.fps < 60);

  const empty = computeFrameStats([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.fps, 0);

  const slowAll = computeFrameStats([800, 1200, 1600]);
  assert.equal(slowAll.count, 3);
  assert.equal(slowAll.droppedStalls, 3);
  assert.equal(slowAll.usedUnfilteredFallback, true);
  assert.equal(slowAll.p50, 1200);
  assert.ok(slowAll.fps > 0 && slowAll.fps < 1);
  assert.equal(slowAll.slowOver33Pct, 100);
});

test('closed circuit camera path wraps identically across laps and supports [x,z] & {x,y,z}', () => {
  const objPts = [
    { x: 0, y: 10, z: 0 },
    { x: 100, y: 12, z: 0 },
    { x: 100, y: 14, z: 100 },
    { x: 0, y: 10, z: 100 },
  ];
  const m = buildClosedPathMetrics(objPts);
  assert.equal(m.length, 400);
  const lap0 = samplePathPose(m, 50, 6, 28);
  const lap1 = samplePathPose(m, 450, 6, 28);
  const lap2 = samplePathPose(m, 850, 6, 28);
  assert.deepEqual(lap1, lap0);
  assert.deepEqual(lap2, lap0);
  assert.equal(lap0.x, 50);
  assert.equal(lap0.y, 17);
  assert.equal(lap0.tx, 78);

  const arrM = buildClosedPathMetrics([[0, 0], [50, 0], [50, 50]]);
  assert.ok(arrM.length > 170 && arrM.length < 171);
});

test('compareReports flags deltas within run-to-run noise and reports missing counters', () => {
  const make = (tag: string, p50: number, p95: number, calls: number, triangles: number, heap?: number) => ({
    tag,
    weather: 'clear',
    coldLoadMs: 4200,
    env: { backend: 'webgl2', tier: 'mid', viewport: { width: 1280, height: 720 } },
    frames: { p50, p95, p99: p95 + 1, fps: 1000 / p50, slowOver16_67Pct: 10, slowOver33Pct: 1 },
    render: { callsMean: calls, trianglesMean: triangles },
    memory: heap === undefined ? { supported: false } : { usedJSHeapMB: heap },
  });
  const n1 = make('n1', 16.0, 20.0, 500, 100000, 120);
  const n2 = make('n2', 16.6, 20.8, 510, 102000, 122);
  const noise = computeNoiseFloor(n1, n2);
  assert.ok(Math.abs(noise.p50.abs - 0.6) < 0.01);

  const base = make('base', 16.0, 20.0, 500, 100000, 120);
  const cand = make('cand', 16.4, 17.5, 420, 82000); // p50 within noise, p95/calls/tris improved, heap missing
  const cmp = compareReports(base, cand, noise);
  const byKey = new Map(cmp.rows.map((r) => [r.key, r]));
  assert.equal(byKey.get('p50')?.status, 'within-noise');
  assert.equal(byKey.get('p95')?.status, 'improved');
  assert.equal(byKey.get('calls')?.status, 'improved');
  assert.equal(byKey.get('triangles')?.status, 'improved');
  assert.equal(byKey.get('jsHeapMB')?.status, 'missing');

  const table = formatComparisonTable(cmp);
  assert.match(table, /within-noise/);
  assert.match(table, /improved/);
  assert.match(table, /missing/);
});
