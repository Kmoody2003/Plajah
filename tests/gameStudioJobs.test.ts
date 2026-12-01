// Studio jobs (plan phase B): our pipeline scripts as jobs the Game Studio rooms start and watch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { JOB_KINDS, forgeProgress, insideRoots, jobKindById, validateInputs, type JobEnv } from '../services/gamestudio/jobs/kinds';
import { createJobQueue, type Spawner } from '../services/gamestudio/jobs/queue';
import { applyJobEvent, parseSse } from '../services/gamestudio/jobs/client';

const REPO = path.resolve('C:/repo');
const ENV: JobEnv = { repo: REPO, python: 'C:/py/python.exe', node: 'C:/node/node.exe', roots: [REPO, path.resolve('D:/plajah-tmp')] };

/** A fake child process we drive by hand. */
function fakeSpawner() {
  const runs: { cmd: string; args: string[]; env?: NodeJS.ProcessEnv; child: any }[] = [];
  const spawn: Spawner = (cmd, args, opts) => {
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.pid = 1000 + runs.length; child.kill = () => true;
    runs.push({ cmd, args, env: opts.env, child });
    return child;
  };
  return { spawn, runs };
}

test('every job kind wraps an existing script and says what you get', () => {
  assert.deepEqual(JOB_KINDS.map(k => k.id), ['runtime.check', 'forge.run', 'forge.rigMesh', 'props.photo', 'props.vehicleViews', 'props.cutPale', 'rig.autoRig', 'export.ktxPack']);
  for (const k of JOB_KINDS) assert.ok(k.blurb.length > 20 && k.title, k.id);
});

test('paths must stay inside the project or the asset folders', () => {
  assert.ok(insideRoots(path.join(REPO, 'public/x.glb'), ENV.roots));
  assert.ok(insideRoots('D:/plajah-tmp/out/a.png', ENV.roots));
  assert.ok(!insideRoots('C:/Windows/system32/x.dll', ENV.roots));
  assert.ok(!insideRoots(path.join(REPO, '../escape.glb'), ENV.roots));
  assert.ok(!insideRoots('C:/repository/x.glb', ENV.roots), 'a sibling folder whose name starts the same is not inside');
});

test('inputs are checked with messages a person can act on', () => {
  const cut = jobKindById('props.cutPale')!;
  const bad = validateInputs(cut, { sheet: 'C:/Windows/a.jpg', out: 'D:/plajah-tmp/a.png', box: '1 2 3' }, ENV);
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.some(e => /inside the project/.test(e)) && bad.errors.some(e => /4 whole numbers/.test(e)));
  const good = validateInputs(cut, { sheet: path.join(REPO, 's.jpg'), out: 'D:/plajah-tmp/a.png', box: '10, 20 300 400' }, ENV);
  assert.ok(good.ok && good.inputs.box.join() === '10,20,300,400' && good.inputs.up === 2);
  const forge = jobKindById('forge.run')!;
  assert.equal(validateInputs(forge, { character: 'nobody' }, ENV, ['haru']).ok, false);
  const rig = jobKindById('forge.rigMesh')!;
  assert.equal(validateInputs(rig, { in: path.join(REPO, 'a.glb'), out: path.join(REPO, 'b.glb'), hold: 'Right:dagger; rm -rf' }, ENV).ok, false);
});

test('Character Forge runs the real forge.ts with the character\'s spec, and only the stages asked for', () => {
  const k = jobKindById('forge.run')!;
  const v = validateInputs(k, { character: 'haru', stages: ['paint', 'score'], force: true }, ENV, ['haru']);
  assert.ok(v.ok);
  const c = k.command(v.ok ? v.inputs : {}, ENV);
  assert.equal(c.cmd, ENV.node);
  assert.ok(c.args[1].endsWith(path.join('scripts', 'eraclash3d', 'forge.ts')));
  assert.deepEqual(c.args.slice(2), ['paint', 'score', '--force']);
  assert.ok(c.env?.FORGE_SPEC?.endsWith(path.join('characters', 'haru', 'forge.json')));
});

test('Forge progress reads the stage, the percentage and the final score', () => {
  let p = forgeProgress('[forge haru 3s] intake: all checks pass', {})!;
  assert.equal(p.stage, 'intake');
  p = forgeProgress('[forge haru 40s] fit-head pass 2: head IoU 91.0%', p)!;
  assert.equal(p.stage, 'fit-head');
  p = forgeProgress('[forge haru 90s] paint done in 12 s', p)!;
  assert.equal(p.pct, Math.round((8 / 9) * 100));
  p = forgeProgress('[forge haru 99s] score: overall 93.4% (gate 90%), head 95.0%', p)!;
  assert.equal(p.score, 93.4);
  assert.equal(forgeProgress('some other line', p), null);
});

test('one GPU job at a time; CPU jobs run alongside; progress, logs and outputs flow', () => {
  const { spawn, runs } = fakeSpawner();
  const q = createJobQueue({ env: ENV, spawn, forgeCharacters: () => ['haru', 'lyra'], killTree: () => {} });
  const events: string[] = [];
  q.subscribe(e => events.push(e.type));
  const a = q.start('forge.run', { character: 'haru' });
  const b = q.start('forge.run', { character: 'lyra' });
  const c = q.start('forge.rigMesh', { in: path.join(REPO, 'a.glb'), out: path.join(REPO, 'b.glb') });
  assert.ok(a.ok && b.ok && c.ok);
  assert.equal(runs.length, 2, 'the second GPU job waits; the CPU job starts');
  assert.equal(q.get(b.ok ? b.job.id : '')?.status, 'queued');
  runs[0].child.stdout.emit('data', '[forge haru 1s] intake: all checks pass\n[forge haru 2s] intake done in 1 s\n');
  assert.equal(q.get(a.ok ? a.job.id : '')?.progress.stage, 'intake');
  runs[0].child.emit('close', 0);
  assert.equal(q.get(a.ok ? a.job.id : '')?.status, 'done');
  assert.equal(runs.length, 3, 'the waiting GPU job starts when the GPU frees up');
  runs[1].child.emit('close', 0);
  assert.equal(q.get(c.ok ? c.job.id : '')?.outputs[0]?.path, path.join(REPO, 'b.glb'));
  runs[2].child.stderr.emit('data', 'Traceback: boom\n');
  runs[2].child.emit('close', 1);
  const lj = q.get(b.ok ? b.job.id : '')!;
  assert.equal(lj.status, 'failed');
  assert.match(lj.error ?? '', /exit code 1/);
  assert.ok(lj.log.includes('Traceback: boom'));
  assert.ok(events.includes('log') && events.includes('progress') && events.includes('status'));
});

test('stopping a running job kills its process tree and frees the GPU', () => {
  const { spawn, runs } = fakeSpawner();
  const killed: number[] = [];
  const q = createJobQueue({ env: ENV, spawn, forgeCharacters: () => ['haru', 'lyra'], killTree: pid => killed.push(pid) });
  const a = q.start('forge.run', { character: 'haru' });
  q.start('forge.run', { character: 'lyra' });
  assert.ok(a.ok && q.cancel(a.job.id));
  assert.deepEqual(killed, [runs[0].child.pid]);
  assert.equal(q.get(a.ok ? a.job.id : '')?.status, 'cancelled');
  assert.equal(runs.length, 2, 'the next GPU job starts');
  runs[0].child.emit('close', null);
  assert.equal(q.get(a.ok ? a.job.id : '')?.status, 'cancelled', 'a late close does not overwrite Stopped');
  assert.equal(q.cancel(a.ok ? a.job.id : ''), false);
});

test('a missing tool says so plainly', () => {
  const q = createJobQueue({ env: ENV, spawn: () => { const c: any = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => true; setImmediate(() => c.emit('error', Object.assign(new Error('spawn'), { code: 'ENOENT' }))); return c; }, killTree: () => {} });
  const j = q.start('export.ktxPack', {});
  return new Promise<void>(r => setImmediate(() => { assert.match(q.get(j.ok ? j.job.id : '')!.error ?? '', /isn't installed/); r(); }));
});

test('the browser reads the event stream across chunk boundaries', () => {
  const one = parseSse('data: {"type":"log","id":"x","line":"a"}\n\ndata: {"type":"prog');
  assert.equal(one.events.length, 1);
  const two = parseSse(one.rest + 'ress","id":"x","progress":{"pct":50}}\n\n: ping\n\n');
  assert.equal(two.events.length, 1);
  assert.equal((two.events[0] as any).progress.pct, 50);
  let j = applyJobEvent(undefined, { type: 'snapshot', job: { id: 'x', log: [], progress: {}, status: 'running' } as any });
  j = applyJobEvent(j, { type: 'log', id: 'x', line: 'hi' });
  j = applyJobEvent(j, { type: 'status', id: 'x', status: 'done', exitCode: 0 });
  assert.equal(j?.status, 'done'); assert.deepEqual(j?.log, ['hi']);
});
