// Wave 1 Vibe Mode + Desktop Ultra Phase A0 tests:
//   - LevelPhysics & expanded Look ops, undo parity, slider merge, validation
//   - Wave 1 Vibe RulePlayer actions
//   - AriaVibeDirector compound prompts + custom LLM tool-call validation guard
//   - /api/gamestudio/vibe route quota gating, staged beta access & refund on error
//   - Desktop Ultra tier, upscaler selection, pipeline passes & zero-egress B2 games/ object store scope

import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { applyOp, describeOp, History } from '../services/gamestudio/ops';
import { DEFAULT_PHYSICS, effectivePhysics } from '../services/gamestudio/schema';
import { validateProject } from '../services/gamestudio/validate';
import { newProjectFor, RUNTIMES } from '../services/gamestudio/runtime';
import { RulePlayer, type RuleHost } from '../services/gamestudio/rulePlayer';
import { ruleSentence } from '../services/gamestudio/rules';
import { AriaVibeDirector } from '../services/gamestudio/ariaVibeDirector';
import { fetchStudioAccess, resolveStudioBetaAccess, studioBetaModeFromEnv } from '../services/gamestudio/access';
import { createGameStudioVibeRouter } from '../routes/gamestudioVibe';
import { QUALITY_PROFILES, selectDesktopUpscaler } from '../playkit/core/engine';
import { buildRenderPipelinePlan } from '../playkit/render/pipeline';
import { gameChunkKey, gameManifestKey, parseObjectKey } from '../services/objectStore/objectKeys';
import { createObjectStoreRouter } from '../routes/objectStore';
import { RIFT_MP_ARENA_TEMPLATE, checkPublishable, copyUserTemplate, isFirstPartyProject, toUserCourse } from '../services/gamestudio/userTemplates';
import { VibeVoiceBridge, voiceScopeForMatch } from '../services/gamestudio/vibeVoiceBridge';
import { createDesktopLlmVibeAdapter, parseVibeToolCallsJson, type DesktopWebViewLike } from '../services/gamestudio/desktopLlmVibeAdapter';

test('setPhysics op undoes cleanly, merges slider drags, and validates bounds', () => {
  const base = newProjectFor('kith-circuit', 'Vibe Track');
  assert.ok(RUNTIMES['kith-circuit'], 'kith-circuit public creator runtime is registered');
  const lvlId = base.startLevel;

  let clock = 1000;
  const h = new History(base, () => clock);
  h.apply({ op: 'setPhysics', levelId: lvlId, physics: { gravity: -1.62, jumpMult: 2.0 } });
  clock += 100;
  h.apply({ op: 'setPhysics', levelId: lvlId, physics: { gravity: -2.0, jumpMult: 2.5 } });
  assert.equal(h.entries.length, 1, 'consecutive edits to the same physics keys merge into 1 undo step');
  assert.match(describeOp(base, { op: 'setPhysics', levelId: lvlId, physics: { gravity: -1.62 } }), /Set physics/);

  const eff = effectivePhysics(h.project.levels[0]);
  assert.equal(eff.gravity, -2.0);
  assert.equal(eff.jumpMult, 2.5);
  assert.equal(eff.timeScale, DEFAULT_PHYSICS.timeScale);
  assert.equal(validateProject(h.project).ok, true);

  h.undo();
  assert.equal(h.project.levels[0].physics, undefined);

  // Invalid bounds are rejected by validator
  const broken = applyOp(base, { op: 'setPhysics', levelId: lvlId, physics: { gravity: -999, timeScale: 0 } }).project;
  const v = validateProject(broken);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => e.path.includes('physics.gravity')));
  assert.ok(v.errors.some(e => e.path.includes('physics.timeScale')));
});

test('expanded Look weather/fog/sun fields validate and Vibe rules execute via RulePlayer', () => {
  const base = newProjectFor('rift-realm');
  const lvlId = base.startLevel;
  const okProj = applyOp(base, {
    op: 'setLook',
    levelId: lvlId,
    look: { preset: 'parlor-atelier-3d', weather: 'neon-mist', fogDensity: 0.4, sunElevation: -12, musicPrompt: 'cyber synthwave 128bpm' },
  }).project;
  assert.equal(validateProject(okProj).ok, true);

  const badProj = applyOp(base, { op: 'setLook', levelId: lvlId, look: { fogDensity: 2.5 } }).project;
  assert.equal(validateProject(badProj).ok, false);

  const called: string[] = [];
  const host: RuleHost = {
    showText: (t) => called.push(`text:${t}`),
    spawnWave: () => {},
    spawnBoss: () => {},
    giveItem: () => {},
    setTimer: () => {},
    win: () => {},
    lose: () => {},
    restartFromCheckpoint: () => {},
    setGravity: (g) => called.push(`grav:${g}`),
    setTimeScale: (s) => called.push(`scale:${s}`),
    scalePlayer: (s) => called.push(`player:${s}`),
    setWeather: (w) => called.push(`weather:${w}`),
    spawnPrefab: (p) => called.push(`prefab:${p}`),
  };
  const rule = {
    id: 'r-vibe',
    enabled: true,
    when: { event: 'levelStart' },
    if: [],
    do: [
      { action: 'setGravity', gravity: -1.62 },
      { action: 'setTimeScale', scale: 0.5 },
      { action: 'scalePlayer', scale: 2 },
      { action: 'setWeather', weather: 'storm' },
      { action: 'spawnPrefab', prefab: 'jump_pad' },
    ],
  };
  assert.match(ruleSentence(rule), /set gravity to -1\.62 m\/s²/);
  const rp = new RulePlayer([rule], [], host);
  rp.start();
  assert.deepEqual(called, ['grav:-1.62', 'scale:0.5', 'player:2', 'weather:storm', 'prefab:jump_pad']);
});

test('AriaVibeDirector turns compound natural-language prompts into ONE valid atomic undoable batch Op', async () => {
  const base = newProjectFor('rift-realm');
  const director = new AriaVibeDirector();

  const res = await director.direct({
    prompt: 'Set lunar gravity with double jump, switch to neon atelier night with storm, draw a looping asphalt race track, and build a Fable tavern with walkable interior',
    project: base,
    levelId: base.startLevel,
    anchorPos: [10, 0, -5],
  });

  assert.equal(res.ok, true, res.summary);
  assert.ok(res.op && res.op.op === 'batch');
  assert.ok(res.producedAssets.length >= 1, 'tavern routed through real AriaStudioAgent BIM pipeline');

  const h = new History(base);
  h.apply(res.op!);
  const lvl = h.project.levels[0];
  assert.equal(lvl.physics?.gravity, -1.62);
  assert.equal(lvl.physics?.jumpMult, 2.0);
  assert.equal(lvl.look.preset, 'parlor-atelier-3d');
  assert.equal(lvl.look.weather, 'storm');
  assert.ok((lvl.paths ?? []).some(p => p.kind === 'track' && p.closed));
  assert.ok(lvl.instances.length >= 1);
  assert.equal(validateProject(h.project).ok, true);

  // Single undo reverts the entire compound Aria Vibe prompt cleanly
  h.undo();
  assert.deepEqual(h.project.levels[0].instances, base.levels[0].instances);
  assert.equal(h.project.levels[0].physics, undefined);
  assert.deepEqual(h.project.levels[0].paths ?? [], []);
});

test('staged beta access gate defaults to admin-only and supports plus/all modes', async () => {
  assert.equal(studioBetaModeFromEnv({}), 'admin');
  assert.equal(studioBetaModeFromEnv({ GAMESTUDIO_BETA_MODE: 'plus' }), 'plus');
  assert.equal(studioBetaModeFromEnv({ GAMESTUDIO_BETA_MODE: 'all' }), 'all');

  assert.deepEqual(resolveStudioBetaAccess({ isAdmin: false, isPaid: true, betaMode: 'admin' }), { admin: false, beta: false, mode: 'admin' });
  assert.deepEqual(resolveStudioBetaAccess({ isAdmin: false, isPaid: true, betaMode: 'plus' }), { admin: false, beta: true, mode: 'plus' });
  assert.deepEqual(resolveStudioBetaAccess({ isAdmin: false, isPaid: false, betaMode: 'plus' }), { admin: false, beta: false, mode: 'plus' });
  assert.deepEqual(resolveStudioBetaAccess({ isAdmin: false, isPaid: false, betaMode: 'all' }), { admin: false, beta: true, mode: 'all' });

  const betaRes = { ok: true, status: 200, json: async () => ({ admin: false, beta: true }) } as unknown as Response;
  assert.equal(await fetchStudioAccess(async () => 'tok', async () => betaRes), 'beta');
});

test('/api/gamestudio/vibe route enforces staged access, daily quota, and refunds on failure', async () => {
  const counts = new Map<string, number>();
  let mode: 'admin' | 'plus' | 'all' = 'admin';
  const app = express();
  app.use(express.json(), createGameStudioVibeRouter({
    auth: (req: any, _res, next) => {
      const tok = String(req.headers.authorization || '').replace(/^Bearer /, '');
      if (tok) { req.uid = tok; req.isAnonymous = tok === 'anon'; }
      next();
    },
    isAdmin: async (req: any) => req.uid === 'admin1',
    isPaid: async (uid) => uid === 'plus1',
    betaMode: () => mode,
    freeLimit: () => 2,
    plusLimit: () => 5,
    bump: async (_kind, subject, limit) => {
      const next = (counts.get(subject) ?? 0) + 1;
      counts.set(subject, next);
      return next > limit;
    },
    refund: async (_kind, subject) => {
      counts.set(subject, Math.max(0, (counts.get(subject) ?? 1) - 1));
    },
  }));

  const srv = app.listen(0);
  const port = (srv.address() as any).port;
  const project = newProjectFor('kith-circuit');
  const post = (token: string, body: object) =>
    fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });

  try {
    // 1. Anonymous blocked (401)
    assert.equal((await post('anon', { prompt: 'lunar gravity', project, levelId: project.startLevel })).status, 401);
    // 2. Non-admin blocked while betaMode === 'admin' (403)
    assert.equal((await post('free1', { prompt: 'lunar gravity', project, levelId: project.startLevel })).status, 403);
    // 3. Admin allowed with unlimited quota
    const okAdmin = await post('admin1', { prompt: 'lunar gravity', project, levelId: project.startLevel });
    assert.equal(okAdmin.status, 200);
    const adminJson = await okAdmin.json();
    assert.equal(adminJson.ok, true);
    assert.equal(adminJson.limit, null);

    // 4. Open staged beta to all -> free user gets 2/day, 3rd call hits 429
    mode = 'all';
    assert.equal((await post('free1', { prompt: 'lunar gravity', project, levelId: project.startLevel })).status, 200);
    assert.equal((await post('free1', { prompt: 'stormy rain', project, levelId: project.startLevel })).status, 200);
    assert.equal((await post('free1', { prompt: 'turbo speed', project, levelId: project.startLevel })).status, 429);

    // 5. Failed turn (unknown levelId) refunds quota so user isn't charged
    const before = counts.get('plus1') ?? 0;
    const bad = await post('plus1', { prompt: 'lunar gravity', project, levelId: 'no-such-level' });
    assert.equal(bad.status, 422);
    assert.equal(counts.get('plus1') ?? 0, before, 'failed Vibe turn refunded daily quota');
  } finally {
    await new Promise<void>(r => srv.close(() => r()));
  }
});

test('Desktop Ultra Phase A0: tier profile, upscaler routing, render graph passes & B2 games/ scope', async () => {
  const ultra = QUALITY_PROFILES['desktop-ultra'];
  assert.equal(ultra.textureTier, '4k');
  assert.equal(ultra.targetFps, 120);
  assert.equal(ultra.nativeMotionVectors, true);

  assert.equal(selectDesktopUpscaler({ vendorName: 'nvidia', hasStreamlineSdk: true, supportsD3D12: true }), 'dlss');
  assert.equal(selectDesktopUpscaler({ vendorName: 'nvidia', hasStreamlineSdk: false, supportsD3D12: true }), 'fsr3');
  assert.equal(selectDesktopUpscaler({ vendorName: 'intel', hasStreamlineSdk: false, supportsD3D12: true }), 'xess');
  assert.equal(selectDesktopUpscaler({ vendorName: 'amd', hasStreamlineSdk: false, supportsD3D12: true }), 'fsr3');
  assert.equal(selectDesktopUpscaler({ vendorName: 'other', hasStreamlineSdk: false, supportsD3D12: false }), 'taau');

  const plan = buildRenderPipelinePlan('desktop-ultra', '3d');
  assert.ok(plan.passes.includes('motion-vectors-rg16f-reactive-mask'));
  assert.ok(plan.passes.includes('dxr-reflections'));
  assert.ok(plan.passes.includes('upscaler-dlss-temporal'));
  assert.ok(plan.passes.includes('reflex-low-latency-present'));

  // B2 games/ object store keys & permissions
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const mKey = gameManifestKey('apex', 'win-x64', 214);
  const cKeyA = gameChunkKey('apex', 'win-x64', 214, hashA);
  const cKeyB = gameChunkKey('apex', 'win-x64', 214, hashB);
  assert.deepEqual(parseObjectKey(mKey), { area: 'games', gameId: 'apex', platform: 'win-x64', build: '214', kind: 'manifest' });
  assert.deepEqual(parseObjectKey(cKeyA), { area: 'games', gameId: 'apex', platform: 'win-x64', build: '214', kind: 'chunk', chunkHash: hashA });
  assert.equal(parseObjectKey('games/../win-x64/1/manifest.json'), null);

  const app = express();
  const cfg = { endpoint: 'https://s3.us-east-005.backblazeb2.com', region: 'us-east-005', bucket: 'b', keyId: 'i', appKey: 'k' };
  app.use(express.json(), createObjectStoreRouter({
    verify: async (t: string) => ({ uid: t, isAnonymous: false }) as any,
    get: async () => null,
    isPaid: async () => false,
    isStaff: async (uid) => uid === 'staff1',
    config: () => cfg,
  }));
  const srv = app.listen(0);
  const port = (srv.address() as any).port;
  const sign = (token: string, body: object) =>
    fetch(`http://127.0.0.1:${port}/sign`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  try {
    // Signed-in players can GET manifest and batch GET chunks
    assert.equal((await sign('player1', { op: 'get', key: mKey })).status, 200);
    const batch = await sign('player1', { op: 'get', keys: [cKeyA, cKeyB] });
    assert.equal(batch.status, 200);
    assert.equal((await batch.json()).urls.length, 2);
    // Players CANNOT upload/delete game packages; staff CAN
    assert.equal((await sign('player1', { op: 'put', key: mKey, size: 1200, contentType: 'application/json' })).status, 403);
    assert.equal((await sign('staff1', { op: 'put', key: mKey, size: 1200, contentType: 'application/json' })).status, 200);
  } finally {
    await new Promise<void>(r => srv.close(() => r()));
  }
});

test('Rift Realm community multiplayer arena template is copyable & user-publishable while first-party rift-realm stays locked', () => {
  assert.equal(isFirstPartyProject(newProjectFor('rift-realm')), true, 'first-party Rift Realm campaign stays locked');
  assert.equal(checkPublishable(newProjectFor('rift-realm')).ok, false);

  const tpl = newProjectFor('rift-mp-arena', 'Community Arena Template');
  assert.equal(isFirstPartyProject(tpl), false);
  const copy = copyUserTemplate(tpl, { now: 123456, rand: () => 'mp99' });
  assert.equal(copy.fromTemplate, RIFT_MP_ARENA_TEMPLATE.id);
  assert.ok(copy.id.startsWith('rra_'));
  assert.equal(checkPublishable(copy).ok, true);

  const published = toUserCourse(copy, { uid: 'creator1', name: 'Kenne' }, { title: 'Lunar Sky Arena', now: 500 });
  assert.equal(published.userMade, true);
  assert.equal(published.gameId, 'rift-realm-mp');
  assert.equal(published.title, 'Lunar Sky Arena');
});

test('VibeVoiceBridge connects to Plajah Game Voice (/api/gamer/chat/voice rt_<matchId>), mutes, and handles 503 cleanly', async () => {
  assert.equal(voiceScopeForMatch('match-99'), 'rt_match-99');
  let fetchedUrl = '';
  let fetchedScope = '';
  let connectedUrl = '';
  let micEnabled: boolean | null = null;
  let disconnected = false;

  const bridge = new VibeVoiceBridge({
    apiBase: 'https://plajah.test',
    getToken: async () => 'id-tok',
    fetchImpl: (async (url: any, init: any) => {
      fetchedUrl = String(url);
      fetchedScope = JSON.parse(String(init?.body || '{}')).scope;
      return { ok: true, status: 200, json: async () => ({ url: 'wss://lk.plajah.test', token: 'lk-jwt', room: 'rt_match-99' }) };
    }) as any,
    roomFactory: async () => ({
      connect: async (u) => { connectedUrl = u; },
      disconnect: () => { disconnected = true; },
      localParticipant: { setMicrophoneEnabled: async (on) => { micEnabled = on; } },
    }),
  });

  const joined = await bridge.join('match-99');
  assert.equal(joined.ok, true);
  assert.equal(fetchedUrl, 'https://plajah.test/api/gamer/chat/voice');
  assert.equal(fetchedScope, 'rt_match-99');
  assert.equal(connectedUrl, 'wss://lk.plajah.test');
  assert.equal(micEnabled, true);
  assert.equal(bridge.snapshot.connected, true);

  await bridge.setMuted(true);
  assert.equal(micEnabled, false);
  assert.equal(bridge.snapshot.muted, true);

  await bridge.leave();
  assert.equal(disconnected, true);
  assert.equal(bridge.snapshot.connected, false);

  // Graceful 503 when LiveKit env is off
  const offBridge = new VibeVoiceBridge({
    getToken: async () => 'id-tok',
    fetchImpl: (async () => ({ ok: false, status: 503, json: async () => ({ available: false }) })) as any,
  });
  const resOff = await offBridge.join('match-99');
  assert.equal(resOff.ok, false);
  assert.match(resOff.error ?? '', /not configured/i);
});

test('DesktopLlmVibeAdapter talks LOCAL_LLM_REQUEST/LOCAL_LLM_RESULT and safely parses tool calls for AriaVibeDirector', async () => {
  const parsed = parseVibeToolCallsJson('Sure!\n```json\n[{"tool":"set_physics","physics":{"gravity":-2.5,"bounciness":0.85}},{"tool":"set_look","look":{"weather":"invalid_weather","exposure":1.2}},{"tool":"hack_dom"}]\n```');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].tool, 'set_physics');
  assert.equal(parsed[1].tool, 'set_look');
  assert.equal((parsed[1] as any).look.weather, undefined, 'invalid weather stripped safely');

  const listeners = new Set<(ev: { data?: any }) => void>();
  const fakeWv: DesktopWebViewLike = {
    postMessage(msg: any) {
      if (msg?.type === 'LOCAL_LLM_REQUEST') {
        setTimeout(() => {
          for (const fn of listeners) {
            fn({
              data: {
                type: 'LOCAL_LLM_RESULT',
                payload: {
                  requestId: msg.requestId,
                  success: true,
                  text: '[{"tool":"set_physics","physics":{"gravity":-3.0,"jumpMult":1.8}}]',
                },
              },
            });
          }
        }, 5);
      }
    },
    addEventListener: (_t, fn) => { listeners.add(fn); },
    removeEventListener: (_t, fn) => { listeners.delete(fn); },
  };

  const director = new AriaVibeDirector({ privateLlm: createDesktopLlmVibeAdapter({ webview: fakeWv, timeoutMs: 1000 }) });
  const proj = newProjectFor('rift-mp-arena', 'Desktop Local LLM Arena');
  const turn = await director.direct({ prompt: 'make jumps floatier', project: proj, levelId: proj.startLevel });
  assert.equal(turn.ok, true);
  assert.ok(turn.op);
  const next = applyOp(proj, turn.op!).project;
  assert.equal(next.levels[0].physics?.gravity, -3.0);
  assert.equal(next.levels[0].physics?.jumpMult, 1.8);
});
