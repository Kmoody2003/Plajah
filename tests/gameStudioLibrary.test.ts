// Asset library (phase C) and Character Forge in the Characters room (phase D).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createLibraryStore } from '../services/gamestudio/library/store';
import { checkNewAsset, searchAssets, withVersion, type Asset } from '../services/gamestudio/library/schema';
import { checkNewCharacter, createForgeCharacter, forgeCharacterState, parseForgeReport } from '../services/gamestudio/forge/state';
import { FORGE_STEPS } from '../services/gamestudio/forge/steps';
import { FORGE_STAGES, type JobEnv } from '../services/gamestudio/jobs/kinds';
import { createStudioHost } from '../services/gamestudio/host';

const tmp = (p: string) => fs.mkdtempSync(path.join(process.env.STUDIO_TEST_TMP || os.tmpdir(), p));

test('assets are checked: kind, name and the right file type', () => {
  assert.deepEqual(checkNewAsset({ kind: 'character', name: 'Haru', file: 'a.glb' }), []);
  assert.match(checkNewAsset({ kind: 'character', name: 'Haru', file: 'a.png' }).join(), /saved as \.glb or \.vrm/);
  assert.match(checkNewAsset({ kind: 'robot', name: '' }).join(), /character, prop, motion or material/);
});

test('versions count up and search finds by name, tag and kind', () => {
  let a: Asset = { id: 'x', kind: 'prop', name: 'Stone Lantern', source: { pipeline: 'photo3d' }, tags: ['shrine'], versions: [], createdAt: 1, updatedAt: 1 };
  a = withVersion(a, { file: 'a.glb', bytes: 1, at: 2 });
  a = withVersion(a, { file: 'a.glb', bytes: 1, at: 3, score: 91 });
  assert.deepEqual(a.versions.map(v => v.n), [1, 2]);
  const b: Asset = { ...a, id: 'y', kind: 'character', name: 'Haru', tags: ['forge'], updatedAt: 9 };
  assert.deepEqual(searchAssets([a, b], { text: 'shrine' }).map(x => x.id), ['x']);
  assert.deepEqual(searchAssets([a, b], { kind: 'character' }).map(x => x.id), ['y']);
  assert.deepEqual(searchAssets([a, b]).map(x => x.id), ['y', 'x'], 'newest first');
});

test('the library copies files in, keeps versions, and trashes instead of deleting', () => {
  const root = tmp('lib-');
  const src = path.join(root, 'haru.glb'); fs.writeFileSync(src, 'glb-1');
  const lib = createLibraryStore(path.join(root, 'library'));
  const one = lib.addFile({ kind: 'character', name: 'Haru', file: src, source: { pipeline: 'character-forge' }, score: 83.8 });
  assert.ok('asset' in one);
  fs.writeFileSync(src, 'glb-2');
  const two = lib.addFile({ kind: 'character', name: 'haru', file: src, source: { pipeline: 'character-forge' }, score: 88 });
  assert.ok('asset' in two && two.asset.id === (one as any).asset.id, 'same kind + name = a new version');
  const id = (two as any).asset.id;
  assert.equal(fs.readFileSync(lib.filePath(id, 1)!, 'utf8'), 'glb-1');
  assert.equal(fs.readFileSync(lib.filePath(id)!, 'utf8'), 'glb-2');
  assert.deepEqual(lib.get(id)!.versions.map(v => v.score), [83.8, 88]);
  assert.ok(lib.remove(id));
  assert.equal(lib.list().length, 0);
  assert.equal(fs.readdirSync(path.join(root, 'library', '_trash')).length, 1);
  assert.match(('errors' in (lib.addFile({ kind: 'prop', name: 'Ghost', file: path.join(root, 'nope.glb'), source: { pipeline: 'x' } }) as any) ? (lib.addFile({ kind: 'prop', name: 'Ghost', file: path.join(root, 'nope.glb'), source: { pipeline: 'x' } }) as any).errors.join() : ''), /isn't there/);
});

test('the Forge report\'s gates are read for the score card', () => {
  const md = `# Haru: Forge report\n\n2026-11-13 07:00 · spec x\n\n## Against the gates\n\n| Gate | Target | Now | |\n|---|---|---|---|\n| Overall (shape and colour, every view) | 95% | 83.8% | **11 short** |\n| Head (outline overlap, mean of views) | 85% | 86.1% | |\n\n## By view\n| View | Shape |\n`;
  const r = parseForgeReport(md);
  assert.equal(r.date, '2026-11-13 07:00');
  assert.equal(r.overall, 83.8);
  assert.deepEqual(r.gates.map(g => [g.met, g.short]), [[false, '11 short'], [true, undefined]]);
});

test('the Characters room explains every Forge stage, in the Forge\'s order', () => {
  assert.deepEqual(FORGE_STEPS.map(s => s.id), [...FORGE_STAGES]);
  for (const s of FORGE_STEPS) assert.ok(s.what.simple.length > 20 && s.what.pro.length > 10, s.id);
});

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('a new character needs an id, a name, an outfit, a portrait and a turnaround', () => {
  const errs = checkNewCharacter({ id: 'Bad Id', name: '', kit: 'nope', images: { portrait: 'x', turnaround: PNG } as any }, ['tosei-gusoku'], []);
  assert.equal(errs.length, 4);
  assert.match(checkNewCharacter({ id: 'haru', name: 'H', kit: 'tosei-gusoku', images: { portrait: PNG, turnaround: PNG } }, ['tosei-gusoku'], ['haru']).join(), /already a character/);
  assert.deepEqual(checkNewCharacter({ id: 'old-fisher', name: 'Old Fisher', kit: 'tosei-gusoku', images: { portrait: PNG, turnaround: PNG } }, ['tosei-gusoku'], []), []);
});

test('creating a character writes its art and a forge.json the Forge can run', () => {
  const repo = tmp('repo-'); const art = tmp('art-');
  process.env.FORGE_ART_ROOT = art; process.env.FORGE_WORK_ROOT = path.join(art, 'work');
  const env: JobEnv = { repo, python: 'py', node: 'node', roots: [repo, art] };
  const c = createForgeCharacter(env, { id: 'old-fisher', name: 'Old Fisher', kit: 'kosode-hakama', body: { height: 1.66 }, images: { portrait: PNG, turnaround: PNG } });
  const spec = JSON.parse(fs.readFileSync(path.join(repo, 'scripts/eraclash3d/characters/old-fisher/forge.json'), 'utf8'));
  assert.equal(spec.body.height, 1.66);
  assert.deepEqual(spec.kit, { preset: 'kosode-hakama' });
  assert.equal(spec.out.character, 'public/games/studio/characters/old-fisher.glb');
  assert.ok(fs.existsSync(spec.art.portrait) && fs.existsSync(spec.art.turnaround));
  assert.equal(c.artReady.portrait, true);
  assert.deepEqual(c.stagesDone, []);
  assert.equal(c.model.exists, false);
  delete process.env.FORGE_ART_ROOT; delete process.env.FORGE_WORK_ROOT;
});

test('a finished Forge job lands in the library with its art and score; game characters stay first-party', () => {
  const repo = tmp('repo-');
  const lib = createLibraryStore(path.join(repo, 'lib'));
  const dir = path.join(repo, 'scripts/eraclash3d/characters/haru'); fs.mkdirSync(dir, { recursive: true });
  const glb = path.join(repo, 'public/games/era-clash/3d/assets/characters/samurai_v3.glb'); fs.mkdirSync(path.dirname(glb), { recursive: true }); fs.writeFileSync(glb, 'glb');
  fs.writeFileSync(path.join(dir, 'forge.json'), JSON.stringify({ id: 'haru', name: 'Haru', kit: 'tosei-gusoku', art: { portrait: 'D:/a/front.png', turnaround: 'D:/a/sheet.png' }, out: { character: 'public/games/era-clash/3d/assets/characters/samurai_v3.glb' } }));
  const runs: any[] = [];
  const host = createStudioHost({ env: { repo, python: 'py', node: 'node', roots: [repo] }, library: lib, enabled: true, queueOptions: { killTree: () => {}, spawn: () => { const c: any = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => true; c.pid = 1; runs.push(c); return c; } } });
  const j = host.queue.start('forge.run', { character: 'haru' });
  assert.ok('job' in j);
  runs[0].stdout.emit('data', '[forge haru 99s] score: overall 83.8% (gate 95%), head 83.1%\n');
  runs[0].emit('close', 0);
  const done = host.queue.get((j as any).job.id)!;
  assert.equal(done.status, 'done');
  assert.equal(done.libraryIds?.length, 1);
  const a = lib.get(done.libraryIds![0])!;
  assert.equal(a.name, 'Haru');
  assert.equal(a.versions[0].score, 83.8);
  assert.equal(a.firstParty, true);
  assert.deepEqual(a.source.art, ['D:/a/front.png', 'D:/a/sheet.png']);
  assert.equal(forgeCharacterState(host.env, 'haru')!.model.exists, true);
});
