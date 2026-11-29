// The Props room (plan phase E): photo → prop as a job, props from a kit, and uploads to the library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { jobKindById, photoProgress, validateInputs, type JobEnv } from '../services/gamestudio/jobs/kinds';
import { KIT_PIECES, buildKitPiece } from '../services/gamestudio/props/kits';
import { createLibraryStore } from '../services/gamestudio/library/store';
import { createStudioHost } from '../services/gamestudio/host';
import { createGameStudioLibraryRouter } from '../routes/gamestudioJobs';

const tmp = (p: string) => fs.mkdtempSync(path.join(process.env.STUDIO_TEST_TMP || os.tmpdir(), p));

test('a prop from a photo runs the real photo loop into its own folder', () => {
  const repo = path.resolve('C:/repo');
  const env: JobEnv = { repo, python: 'py', node: 'node', roots: [repo, path.resolve('D:/Plajah Studio')] };
  const k = jobKindById('props.photo')!;
  assert.equal(k.room, 'props'); assert.equal(k.gpu, true);
  const v = validateInputs(k, { photo: 'D:/Plajah Studio/uploads/lantern.png', name: 'stone-lantern', subject: 'a stone lantern', rounds: 12 }, env);
  assert.ok('inputs' in v);
  const c = k.command((v as any).inputs, env);
  assert.ok(c.args[1].endsWith(path.join('scripts', 'gamestudio', 'photo3dLoop.ts')));
  assert.equal(c.args[2], path.resolve('D:/Plajah Studio/uploads/lantern.png'));
  const at = (f: string) => c.args[c.args.indexOf(f) + 1];
  assert.equal(at('--backend'), 'hunyuan_mini');
  assert.equal(at('--rounds'), '8', 'rounds are capped at 8');
  assert.equal(at('--lane'), 'local');
  assert.ok(at('--out').endsWith(path.join('photo3d', 'stone-lantern')));
  assert.equal(at('--subject'), 'a stone lantern');
  assert.equal(validateInputs(k, { photo: 'C:/Windows/a.png', name: 'x1' }, env).ok, false, 'photos must come from the project or asset folders');
});

test('each photo round reports how close it is to the photo', () => {
  let p = photoProgress('[3.1s] scan: hunyuan_mini 41 s, 120k faces', {})!;
  assert.equal(p.stage, 'scan');
  p = photoProgress('[60.2s] round 1: 71.4%  [shape 80, colour 62]  IoU 78.0%, ΔE 12.1, strict 69.0%  → keep going', p)!;
  assert.equal(p.score, 71.4); assert.equal(p.stage, 'round 1');
  p = photoProgress('[90.0s] round 2: 84.9%  [shape 88]  → keep going', p)!;
  assert.equal(p.score, 84.9);
  p = photoProgress('[99.0s] done: 71.4 → 84.9%, good enough; 4 model calls, $0.0000; written to D:/x', p)!;
  assert.equal(p.pct, 100);
  assert.equal(photoProgress('[99.1s]   + move part 3', { stage: 'round 2' }), null);
});

test('kit pieces build with normals for a GLB; hard surface is held back', () => {
  assert.ok(KIT_PIECES.length >= 16);
  assert.ok(!KIT_PIECES.some(p => p.group === 'Hard surface'), 'hard-surface pieces stay hidden until they meet the current-gen bar');
  for (const id of ['hs-cart', 'hs-pump', 'hs-bench', 'hs-lantern']) {
    const p = buildKitPiece(id);
    assert.equal(p.mesh.normals.length, p.mesh.positions.length, id);
    assert.ok(p.mesh.indices.length >= 3, id);
  }
  const a = buildKitPiece('nordic-spruce', 1), b = buildKitPiece('nordic-spruce', 2);
  assert.notEqual(a.mesh.positions.length + a.mesh.positions[7], b.mesh.positions.length + b.mesh.positions[7], 'a different seed grows a different tree');
});

test('a model made in the browser can be put on the shelf; only GLBs are accepted', async () => {
  const root = tmp('props-');
  const lib = createLibraryStore(path.join(root, 'library'));
  const host = createStudioHost({ env: { repo: root, python: 'py', node: 'node', roots: [root] }, library: lib, enabled: true });
  const express = createRequire(path.resolve('package.json'))('express');
  const app = express(); app.use(express.json({ limit: '5mb' })); app.use('/l', createGameStudioLibraryRouter(host));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as any).port}/l`;
  try {
    const glb = Buffer.from('glTF fake').toString('base64');
    const ok = await fetch(`${base}/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'prop', name: 'Hand cart', dataUrl: `data:model/gltf-binary;base64,${glb}`, pipeline: 'kit', tags: ['kit'] }) });
    assert.equal(ok.status, 201);
    const asset = (await ok.json()).asset;
    assert.equal(asset.source.pipeline, 'kit');
    assert.equal(fs.readFileSync(lib.filePath(asset.id)!, 'utf8'), 'glTF fake');
    const bad = await fetch(`${base}/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'prop', name: 'X', dataUrl: 'data:text/html;base64,PGgxPg==' }) });
    assert.equal(bad.status, 400);
    const bvh = Buffer.from('HIERARCHY\nROOT hip\n').toString('base64');
    const mo = await fetch(`${base}/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'motion', name: 'Wave', dataUrl: `data:text/plain;base64,${bvh}`, pipeline: 'capture', settings: { fps: 30 } }) });
    assert.equal(mo.status, 201, 'a captured motion (BVH) goes on the shelf too');
    const motion = (await mo.json()).asset;
    assert.ok(lib.filePath(motion.id)!.endsWith('.bvh'));
    assert.equal((motion.source.settings as any).fps, 30);
    const src = await fetch(`${base}/source`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'lantern photo', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }) });
    const p = (await src.json()).path;
    assert.ok(fs.existsSync(p) && p.endsWith('.png') && p.startsWith(path.join(root, 'uploads')));
  } finally { srv.close(); }
});
