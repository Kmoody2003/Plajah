// Plajah Make engine: rule planner, model-plan clamping, follow-ups, routing/pricing, runner.
// Run: npm run test:make
import test from 'node:test';
import assert from 'node:assert/strict';

import { ruleParse, parsePlanJson, planRequest, revisePlan, snapSeconds } from '../services/make/planner';
import { routePlan } from '../services/make/route';
import { newRun, runPlan, RunError, pickedOutput, isPlajahStorage, remakeDue, type Executors } from '../services/make/runner';
import { whatItMakes, creditsLine } from '../services/make/money';
import { NO_LOCAL, type LocalCaps, type MakeContext } from '../services/make/types';
import { editOp } from '../services/make/editOp';
import { readPlanRequest, createMakeRouter } from '../routes/make';
import express from 'express';
import type { AddressInfo } from 'node:net';

const FABULA: MakeContext = { source: 'fabula', aspect: '16:9', refImageUrl: '/clip14.jpg', refLabel: 'clip 14', placeTarget: 'V2 at 00:00' };
const CHORA: MakeContext = { source: 'chora', key: 'D minor', bpm: 92, bars: 8, placeTarget: 'the pad track at bar 9' };
const PHOTOS: MakeContext = { source: 'photos', aspect: '4:5' };
const PC: LocalCaps = { ...NO_LOCAL, image: true, edit: true, music: true, planner: true };

test('video request → stills, animate the pick, place on the timeline', () => {
  const p = ruleParse('the harbor at night, slow push in, fog, 6 seconds', FABULA);
  assert.deepEqual(p.steps.map(s => s.kind), ['image', 'video', 'place']);
  const [still, vid, place] = p.steps;
  assert.equal(still.count, 4);
  assert.equal(vid.fromStep, still.id);
  assert.equal(vid.seconds, 6);
  assert.equal(vid.move, 'push_in');
  assert.equal(vid.engine, 'motion');
  assert.equal(place.fromStep, vid.id);
  assert.match(place.label, /V2 at 00:00/);
  assert.match(p.reply, /clip 14/);
});

test('"straight to video" and "with sound" change the plan', () => {
  const p = ruleParse('straight to video, waves with sound', { source: 'aria' });
  assert.deepEqual(p.steps.map(s => s.kind), ['video']);
  assert.equal(p.steps[0].engine, 'cinema');
});

test('seconds snap to what the engine allows', () => {
  assert.equal(snapSeconds('motion', 5), 6);
  assert.equal(snapSeconds('motion', 3), 4);
  assert.equal(snapSeconds('motion-pro', 7), 5);
  assert.equal(snapSeconds('motion'), 6);
});

test('music uses the room key/tempo and places on the track', () => {
  const p = ruleParse('add a soft pad under the intro, same key', CHORA);
  assert.equal(p.steps[0].kind, 'music');
  assert.match(p.steps[0].label, /D minor, 92 BPM/);
  assert.equal(p.steps[0].count, 3);
  assert.equal(ruleParse('two loops please', CHORA).steps[0].count, 2);
  assert.equal(p.steps.at(-1)!.kind, 'place');
});

test('image request in Photos keeps the room aspect, no place step', () => {
  const p = ruleParse('two posters of an easter sunrise, detailed', PHOTOS);
  assert.equal(p.steps.length, 1);
  assert.equal(p.steps[0].count, 2);
  assert.equal(p.steps[0].aspect, '4:5');
  assert.equal(p.steps[0].engine, 'pro-image');
});

test('voice: quoted text is what gets read', () => {
  const p = ruleParse('narrate "Welcome to Sunday service"', { source: 'aria' });
  assert.equal(p.steps[0].kind, 'voice');
  assert.equal(p.steps[0].prompt, 'Welcome to Sunday service');
});

test('model plans are clamped to the catalog', () => {
  const reply = 'Sure! ```json {"title":"X","reply":"ok","steps":[{"id":"a","kind":"image","engine":"imagen-ultra","count":9,"label":"stills"},{"id":"b","kind":"video","engine":"motion","seconds":7,"resolution":"8k","fromStep":"a","label":"go"},{"id":"c","kind":"place","label":"put it"}]} ```';
  const p = parsePlanJson(reply, FABULA)!;
  assert.ok(p);
  assert.equal(p.steps[0].engine, 'spark-image');
  assert.equal(p.steps[0].count, 4);
  assert.equal(p.steps[1].seconds, 8); // 7 s: equal distance to 6 and 8, ties go longer
  assert.equal(p.steps[1].resolution, '1080p');
  assert.equal(p.steps[2].fromStep, 'b');
  assert.equal(parsePlanJson('no json here', FABULA), null);
  assert.equal(parsePlanJson('{"steps":[{"kind":"teleport"}]}', FABULA), null);
});

test('planRequest falls back to rules when the lane fails or returns junk', async () => {
  const bad = await planRequest('a red car', PHOTOS, { fn: async () => 'nope', kind: 'device' });
  assert.equal(bad.plannedBy, 'rules');
  const thrown = await planRequest('a red car', PHOTOS, { fn: async () => { throw new Error('gpu busy'); }, kind: 'device' });
  assert.equal(thrown.plannedBy, 'rules');
  const good = await planRequest('a red car', PHOTOS, { fn: async () => '{"title":"Red car","reply":"ok","steps":[{"kind":"image","count":2,"label":"two"}]}', kind: 'device' });
  assert.equal(good.plannedBy, 'device');
});

test('follow-ups: pick, seconds, aspect, no stills, mode', () => {
  const p = ruleParse('harbor at night, push in', FABULA);
  const r1 = revisePlan(p, 'use the second one');
  assert.deepEqual(r1.pick, { stepId: p.steps[0].id, index: 1 });
  const r2 = revisePlan(p, 'make it 4 seconds and vertical');
  assert.equal(r2.plan.steps[1].seconds, 4);
  assert.equal(r2.plan.steps[1].aspect, '9:16');
  const r3 = revisePlan(p, 'skip the stills');
  assert.deepEqual(r3.plan.steps.map(s => s.kind), ['video', 'place']);
  assert.equal(r3.plan.steps[0].fromStep, undefined);
  assert.equal(revisePlan(p, 'do it on my pc').mode, 'local');
  assert.equal(revisePlan(p, 'hmm').understood, false);
});

test('routing: auto puts stills on the PC and video in the cloud, priced from the catalog', () => {
  const r = routePlan(ruleParse('harbor at night, push in, 6 seconds', FABULA), 'auto', PC);
  assert.deepEqual(r.steps.map(s => s.where), ['local', 'cloud', 'room']);
  assert.equal(r.steps[0].credits, 0);
  assert.equal(r.steps[1].credits, 150); // motion 1080p 25/s × 6
  assert.equal(r.totalCredits, 150);
  assert.ok(r.needsApproval);
  assert.ok(!r.blocked);
});

test('routing: web user (no PC) → all cloud; This PC mode blocks video; music needs the PC', () => {
  const web = routePlan(ruleParse('harbor at night, push in', FABULA), 'auto', NO_LOCAL);
  assert.equal(web.steps[0].where, 'cloud');
  assert.equal(web.steps[0].credits, 16); // spark 4 × 4
  const local = routePlan(ruleParse('harbor at night, push in', FABULA), 'local', PC);
  assert.ok(local.blocked);
  assert.match(local.steps[1].blocked!, /Switch to Auto or Cloud/);
  const music = routePlan(ruleParse('a soft pad', CHORA), 'cloud', NO_LOCAL);
  assert.ok(music.blocked);
  const free = routePlan(ruleParse('a soft pad', CHORA), 'auto', PC);
  assert.equal(free.needsApproval, false);
});

const okExec = (log: string[]): Executors => ({
  local: async (s, input) => { log.push(`local:${s.id}:${input?.url ?? ''}`); return Array.from({ length: s.count ?? 1 }, (_, i) => ({ url: `/l/${s.id}/${i}`, mime: 'image/png' })); },
  cloud: async (s, input) => { log.push(`cloud:${s.id}:${input?.url ?? ''}`); return { outputs: [{ url: `/c/${s.id}`, mime: 'video/mp4' }], credits: s.credits ?? 0 }; },
  room: async (s, input) => { log.push(`room:${s.id}:${input.url}`); },
});

test('runner: needs approval for cloud, chains the pick, places, counts credits', async () => {
  const plan = routePlan(ruleParse('harbor at night, push in, 6 seconds', FABULA), 'auto', PC);
  const run = newRun('r1', 'harbor', 'fabula', plan, 1);
  await assert.rejects(runPlan(run, { executors: okExec([]), ctx: FABULA, approved: false }), (e: any) => e instanceof RunError && e.code === 'needs_approval');
  const log: string[] = [];
  const picked = { ...run, picks: { s1: 2 } };
  const done = await runPlan(picked, { executors: okExec(log), ctx: FABULA, approved: true });
  assert.deepEqual(log, ['local:s1:', 'cloud:s2:/l/s1/2', 'room:s3:/c/s2']);
  assert.equal(done.creditsSpent, 150);
  assert.deepEqual(Object.values(done.status), ['done', 'done', 'done']);
  assert.equal(pickedOutput(done, 's1')!.url, '/l/s1/2');
});

test('runner: pause for a pick, then continue from the next step', async () => {
  const plan = routePlan(ruleParse('harbor at night, push in', FABULA), 'auto', PC);
  const log: string[] = [];
  const first = await runPlan(newRun('r2', 'h', 'fabula', plan, 1), { executors: okExec(log), ctx: FABULA, approved: true, pauseBefore: s => s.kind === 'video' });
  assert.equal(first.status.s1, 'done');
  assert.equal(first.status.s2, 'waiting');
  const next = await runPlan({ ...first, picks: { s1: 1 } }, { executors: okExec(log), ctx: FABULA, approved: true, fromStepId: 's2' });
  assert.equal(next.status.s3, 'done');
  assert.equal(log[1], 'cloud:s2:/l/s1/1');
});

test('runner: a failed cloud step charges nothing and skips the rest', async () => {
  const plan = routePlan(ruleParse('harbor at night, push in', FABULA), 'auto', PC);
  const exec: Executors = { ...okExec([]), cloud: async () => { throw new Error('provider down'); } };
  const r = await runPlan(newRun('r3', 'h', 'fabula', plan, 1), { executors: exec, ctx: FABULA, approved: true });
  assert.equal(r.status.s2, 'failed');
  assert.equal(r.status.s3, 'skipped');
  assert.equal(r.creditsSpent, 0);
  assert.equal(r.errors.s2, 'provider down');
});

test('money lines are plain', () => {
  assert.equal(creditsLine(150), '150 credits ($1.50)');
  assert.equal(creditsLine(0), 'Free');
  assert.equal(whatItMakes(1240), 'About 310 quick images, or 49 seconds of Motion video.');
});

test('runner: PC-made inputs and room selections are uploaded before a cloud step', async () => {
  const plan = routePlan(ruleParse('harbor at night, push in', FABULA), 'auto', PC);
  const seen: string[] = [];
  const up: string[] = [];
  const exec: Executors = {
    ...okExec([]),
    cloud: async (_s, input) => { seen.push(input!.url); return { outputs: [{ url: '/c/v', mime: 'video/mp4' }], credits: 100 }; },
    upload: async o => { up.push(o.url); return `https://firebasestorage.googleapis.com/v0/b/x/o/${encodeURIComponent(o.url)}`; },
  };
  await runPlan(newRun('r4', 'h', 'fabula', plan, 1), { executors: exec, ctx: FABULA, approved: true });
  assert.deepEqual(up, ['/l/s1/0']);
  assert.match(seen[0], /^https:\/\/firebasestorage\.googleapis\.com\//);

  // Animate the room's own selection: no stills step, the selected frame is uploaded.
  const direct = routePlan(ruleParse('animate this frame, push in', FABULA), 'auto', PC);
  let refSeen = '';
  const exec2: Executors = { ...exec, cloud: async (_s, _i, ctx) => { refSeen = ctx.refImageUrl!; return { outputs: [{ url: '/c/v', mime: 'video/mp4' }], credits: 100 }; } };
  await runPlan(newRun('r5', 'h', 'fabula', direct, 1), { executors: exec2, ctx: FABULA, approved: true });
  assert.match(refSeen, /firebasestorage/);
  assert.ok(isPlajahStorage(refSeen));
  assert.ok(!isPlajahStorage('data:image/png;base64,xx'));
});

test('remake is due only after the pick changes', async () => {
  const plan = routePlan(ruleParse('harbor at night, push in', FABULA), 'auto', PC);
  const done = await runPlan({ ...newRun('r6', 'h', 'fabula', plan, 1), picks: { s1: 1 } }, { executors: okExec([]), ctx: FABULA, approved: true });
  assert.equal(remakeDue(done), undefined);
  assert.equal(remakeDue({ ...done, picks: { s1: 3 } })?.id, 's2');
});

test('titles read like names', () => {
  assert.equal(ruleParse('add a soft pad under the intro, same key', CHORA).title, 'A soft pad under the intro');
  assert.equal(ruleParse('An opening shot for this cut: the harbor at night', FABULA).title, 'An opening shot for this cut');
  assert.equal(ruleParse('two posters of an easter sunrise over the empty tomb, lilies', PHOTOS).title, 'Two posters of an easter sunrise');
});

test('edits: this PC only upscales and relights; other edits go to the cloud', () => {
  const sel = { ...PHOTOS, refImageUrl: '/p.png', refLabel: 'the poster' };
  assert.equal(editOp(ruleParse('upscale this image', sel).steps[0]), 'upscale');
  const up = routePlan(ruleParse('upscale this image', sel), 'auto', PC);
  assert.equal(up.steps[0].where, 'local');
  const vars = routePlan(ruleParse('variations of this image', sel), 'auto', PC);
  assert.equal(vars.steps[0].where, 'cloud');
  assert.ok(routePlan(ruleParse('expand this image', sel), 'local', PC).blocked);
});

test('music without an engine says so plainly', () => {
  const r = routePlan(ruleParse('a soft pad', CHORA), 'auto', { ...PC, music: false });
  assert.ok(r.blocked);
  assert.match(r.steps[0].blocked!, /still in testing/);
});

test('server planner: only Make requests, cleaned, signed in, capped', async () => {
  assert.equal(readPlanRequest('hello'), null);
  assert.equal(readPlanRequest('Room: {"source":"hacker"}\nRequest: x'), null);
  const ok = readPlanRequest('Room: {"source":"chora","key":"D minor","bpm":92.4,"refImageUrl":"https://evil/x","extra":1}\nRequest: a soft pad')!;
  assert.deepEqual(ok, { text: 'a soft pad', ctx: { source: 'chora', refImageUrl: 'selected', key: 'D minor', bpm: 92 } });

  const seen: string[] = [];
  const app = express();
  app.use(express.json());
  app.use('/api/make', createMakeRouter({
    callerUid: async req => (req.headers.authorization === 'Bearer t' ? 'u1' : null),
    generate: async (system, user) => { seen.push(system.slice(0, 30), user); return '{"steps":[]}'; },
    dailyLimit: 2,
  }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/make/plan`;
  const post = (body: object, auth = 'Bearer t') => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ user: 'Room: {"source":"aria"}\nRequest: a cat' }, '')).status, 401);
    assert.equal((await post({ user: 'write me an essay' })).status, 400);
    const r1 = await post({ user: 'Room: {"source":"aria"}\nRequest: a cat' });
    assert.equal(r1.status, 200);
    assert.equal((await r1.json()).text, '{"steps":[]}');
    assert.match(seen[0], /You plan creative generation/); // system prompt is the server's own
    assert.equal((await post({ user: 'Room: {"source":"aria"}\nRequest: a dog' })).status, 200);
    assert.equal((await post({ user: 'Room: {"source":"aria"}\nRequest: a bird' })).status, 429);
  } finally { server.close(); }
});
