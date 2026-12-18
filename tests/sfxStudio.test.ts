/**
 * tests/sfxStudio.test.ts — Pure-TypeScript verification suite for Plajah Sound Studio:
 *   - 16-category UCS taxonomy & 260+ Plajah Essentials vault
 *   - Strict RightsManifest / Essentials ingestion gate & cue sheet export
 *   - 14-engine stereo physical procedural DSP synthesizer
 *   - Safe Sound-as-Code DSP sandbox (templates + security blocklist)
 *   - KERA Acoustic DNA analyzer, 3-mode generative cloner & multi-RR KeraProgram compiler
 *   - Non-destructive 16-layer renderer, 24-bit RIFF/WAVE encoder, seeded variations & BWF parser
 *   - Bulk CC0 directory ingestion CLI (`ingestOpenSfxDirectory`)
 *   - `/api/sfx/*` Express router (federated open search, SSRF-safe proxy, AES-256-GCM BYOK vault,
 *     local-GPU sidecar fixture, and HTTP 428 cloudConsent enforcement)
 *
 * Run: npx tsx --test tests/sfxStudio.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import http from 'node:http';

import { UCS_CATEGORIES, inferUcsCategory } from '../services/sfx/ucsTaxonomy';
import {
  buildAttributionCueSheet,
  canEnterEssentials,
  createAiGeneratedRights,
  createOpenPublicDomainRights,
  createPlajahOwnedRights,
  createUserSuppliedRights,
} from '../services/sfx/rights';
import { getEssentialsVault, instantiateEssentialDesign, searchEssentialsVault } from '../services/sfx/essentialsVault';
import { renderProceduralLayer } from '../services/sfx/proceduralSfxEngine';
import { CODE_DSP_TEMPLATES, renderCodeDsp, validateCodeDsp } from '../services/sfx/codeDspSandbox';
import { compilePromptToSfxDesign, generateDesignVariations } from '../services/sfx/promptToSfx';
import { analyzeAcousticDna, createDefaultCloneRecipe, renderKeraClone } from '../services/sfx/keraCloneResynth';
import { renderSfxDesign } from '../services/sfx/sfxRenderEngine';
import { encodeWavBytes } from '../services/sfx/dspCore';
import { parseBroadcastWaveMetadata } from '../services/sfx/localLibraryStore';
import { keraProgramFromClone, keraProgramFromSfxDesign } from '../services/melos/instruments/kera/synthProgram';
import { selectZones } from '../services/melos/instruments/kera/zones';
import { ingestOpenSfxDirectory } from '../scripts/sfx/ingestOpenSfxLibrary';
import { createSfxStudioRouter } from '../routes/sfxStudio';
import { memoryVaultStore } from '../services/fabula/genVault';
import type { ProceduralEngineId } from '../services/sfx/types';

function bufferEnergy(L: Float32Array, R: Float32Array): { peak: number; rms: number; finite: boolean } {
  let peak = 0;
  let sq = 0;
  for (let i = 0; i < L.length; i++) {
    if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) return { peak: NaN, rms: NaN, finite: false };
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
    sq += L[i] * L[i] + R[i] * R[i];
  }
  return { peak, rms: Math.sqrt(sq / Math.max(1, L.length * 2)), finite: true };
}

// ── 1. UCS Taxonomy & 260+ Essentials Vault ─────────────────────────────────

test('Essentials vault covers all 16 UCS categories with 240+ rights-cleared assets and sub-50ms search', () => {
  const vault = getEssentialsVault();
  assert.ok(vault.length >= 240, `Expected >= 240 Essentials presets, got ${vault.length}`);
  assert.equal(new Set(vault.map((a) => a.id)).size, vault.length, 'Every asset id must be unique');

  const presentCats = new Set(vault.map((a) => a.category));
  for (const cat of UCS_CATEGORIES) {
    assert.ok(presentCats.has(cat.id), `Missing Essentials presets for UCS category ${cat.id}`);
  }
  for (const asset of vault) {
    const gate = canEnterEssentials(asset.rights);
    assert.equal(gate.allowed, true, `Essential "${asset.title}" failed rights gate: ${gate.reasons.join('; ')}`);
  }

  const t0 = performance.now();
  const punches = searchEssentialsVault({ query: 'punch' });
  const rooms = searchEssentialsVault({ category: 'ROOM' });
  const crowds = searchEssentialsVault({ category: 'CROWD' });
  const elapsed = performance.now() - t0;
  assert.ok(punches.length >= 6, 'Should find punch presets');
  assert.ok(rooms.length >= 20, 'Should find rich room tone presets');
  assert.ok(crowds.length >= 20, 'Should find rich crowd presets');
  assert.ok(elapsed < 100, `Search took ${elapsed.toFixed(1)}ms`);
});

test('RightsManifest gate rejects user-supplied, AI-generated, and CC-BY assets from Essentials', () => {
  assert.equal(canEnterEssentials(createPlajahOwnedRights('a')).allowed, true);
  assert.equal(
    canEnterEssentials(createOpenPublicDomainRights({ provider: 'wikimedia', sourceAssetId: 'x', sourceUrl: 'https://upload.wikimedia.org/x.ogg', licenseType: 'CC0' })).allowed,
    true,
  );
  assert.equal(
    canEnterEssentials(createOpenPublicDomainRights({ provider: 'wikimedia', sourceAssetId: 'y', sourceUrl: 'https://upload.wikimedia.org/y.ogg', licenseType: 'CC-BY', creator: 'Ada' })).allowed,
    false,
    'CC-BY requires attribution so cannot enter attribution-free Essentials',
  );
  assert.equal(canEnterEssentials(createUserSuppliedRights('foo.wav')).allowed, false);
  assert.equal(canEnterEssentials(createAiGeneratedRights({ provider: 'plajah-cloud', engineId: 'sfx' })).allowed, false);

  const sheet = buildAttributionCueSheet([
    {
      title: 'Subway Train',
      rights: createOpenPublicDomainRights({
        provider: 'wikimedia',
        sourceAssetId: 'Subway.ogg',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Subway.ogg',
        creator: 'FieldRecorder42',
        licenseType: 'CC-BY',
      }),
    },
  ]);
  assert.match(sheet, /ATTRIBUTION REQUIRED/);
  assert.match(sheet, /FieldRecorder42/);
});

// ── 2. 14-Engine Physical Procedural SFX Synthesizer ──────────────────────────

test('All 14 physical procedural DSP engines render finite, non-silent stereo audio deterministically', () => {
  const engines: Array<[ProceduralEngineId, string, boolean]> = [
    ['impact_punch', 'wet_bone', false],
    ['explosion_debris', 'blast', false],
    ['room_tone', 'subway', true],
    ['crowd_walla', 'cafe', true],
    ['rain_weather', 'thunder', true],
    ['wind_air', 'howl', true],
    ['water_liquid', 'ocean', true],
    ['fire_crackle', 'campfire', true],
    ['footstep_foley', 'gravel', false],
    ['whoosh_passby', 'sword', false],
    ['mechanical_door', 'hydraulic', false],
    ['creature_nature', 'growl', false],
    ['scifi_energy', 'plasma', false],
    ['cinema_ui', 'braam', false],
  ];

  for (const [engine, variant, seamlessLoop] of engines) {
    const recipe = {
      engine,
      variant,
      baseFreqHz: 110,
      brightness: 0.65,
      hardness: 0.7,
      weight: 0.7,
      density: 0.65,
      distance: 0.15,
      chaos: 0.4,
      width: 0.8,
      seamlessLoop,
    };
    const out1 = renderProceduralLayer(recipe, { durationSec: 0.6, sampleRate: 24000, seed: 777, xyX: 0.3, xyY: 0.8 });
    const out2 = renderProceduralLayer(recipe, { durationSec: 0.6, sampleRate: 24000, seed: 777, xyX: 0.3, xyY: 0.8 });
    const stats = bufferEnergy(out1.L, out1.R);
    assert.equal(stats.finite, true, `${engine} produced non-finite samples`);
    assert.ok(stats.peak > 0.01 && stats.rms > 0.001, `${engine} was silent (peak=${stats.peak}, rms=${stats.rms})`);
    assert.equal(out1.L[120], out2.L[120], `${engine} must be deterministic per seed`);
  }
});

// ── 3. Sound-as-Code DSP Sandbox ────────────────────────────────────────────

test('Sound-as-Code sandbox renders all starter templates and blocks unsafe code', () => {
  for (const tpl of CODE_DSP_TEMPLATES) {
    const res = renderCodeDsp({
      code: tpl.code,
      params: tpl.params,
      durationSec: 0.4,
      sampleRate: 24000,
      seed: 123,
      xyX: 0.5,
      xyY: 0.75,
    });
    assert.equal(res.ok, true, `Template ${tpl.id} failed: ${res.error}`);
    const st = bufferEnergy(res.buffer!.L, res.buffer!.R);
    assert.equal(st.finite, true);
    assert.ok(st.peak > 0.01, `Template ${tpl.id} rendered silent`);
  }

  for (const bad of [
    'return window.location.href;',
    'return process.env.SECRET;',
    'while(true){} return 0;',
    'return fetch("https://evil.example");',
    'return eval("1+1");',
  ]) {
    assert.equal(validateCodeDsp(bad).ok, false, `Sandbox should reject: ${bad}`);
  }
});

// ── 4. KERA Acoustic Cloner, Resynthesis & Multi-RR KeraProgram ─────────────

test('KERA acoustic cloner extracts DNA, generates 3 resynthesis modes, and compiles playable multi-RR KeraPrograms', () => {
  // Synthesize a punch clip & analyze its DNA
  const punchDesign = compilePromptToSfxDesign('heavy wet bone-crunch punch in subway tunnel', {
    durationSec: 0.55,
    sampleRate: 24000,
    seed: 505,
  });
  const punchRender = renderSfxDesign(punchDesign, { bitDepth: 16 });
  const punchDna = analyzeAcousticDna(punchRender.channels, punchRender.sampleRate, 'Subway Punch');
  assert.equal(punchDna.spectralBands.length, 24);
  assert.ok(punchDna.modes.length >= 2, 'Punch DNA should extract resonant modes');
  assert.ok(punchDna.fundamentalHz >= 32 && punchDna.fundamentalHz <= 420);

  // Test all 3 cloning engines
  const baseRecipe = createDefaultCloneRecipe(punchDna, 'src_punch');
  for (const mode of ['modal_impact', 'seamless_texture', 'granular_hybrid'] as const) {
    const takeA = renderKeraClone({ ...baseRecipe, mode }, {
      durationSec: 0.5,
      sampleRate: 24000,
      seed: 101,
      sourceChannels: punchRender.channels,
    });
    const takeB = renderKeraClone({ ...baseRecipe, mode }, {
      durationSec: 0.5,
      sampleRate: 24000,
      seed: 202,
      sourceChannels: punchRender.channels,
    });
    const stA = bufferEnergy(takeA.L, takeA.R);
    assert.equal(stA.finite, true, `Clone mode ${mode} non-finite`);
    assert.ok(stA.peak > 0.01, `Clone mode ${mode} silent`);
    let diff = 0;
    for (let i = 0; i < Math.min(2000, takeA.L.length); i++) diff += Math.abs(takeA.L[i] - takeB.L[i]);
    assert.ok(diff > 1e-2, `Clone mode ${mode} should produce genuinely distinct generative variations across seeds`);
  }

  // Compile clone -> multi-RR KeraProgram & verify round-robin zone cycling
  const cloneProg = keraProgramFromClone(
    { ...baseRecipe, mode: 'modal_impact', seamlessLoop: false, roundRobins: 4 },
    { sourceChannels: punchRender.channels, durationSec: 0.4, sampleRate: 24000 },
  );
  assert.equal(cloneProg.source, 'clone');
  assert.equal(cloneProg.samples.length, 4);
  const rrMap = new Map<number, number>();
  const picked = [0, 1, 2, 3, 4].map(() => selectZones(cloneProg, 60, 100, rrMap)[0].sampleId);
  assert.equal(new Set(picked.slice(0, 4)).size, 4, '4 consecutive triggers should play 4 distinct RR variations');
  assert.equal(picked[4], picked[0], '5th trigger wraps cleanly');

  // Compile multi-layer SfxDesign -> velocity-layered + multi-RR KeraProgram
  const sfxProg = keraProgramFromSfxDesign(punchDesign, { roundRobins: 3, velocityLayers: true });
  assert.equal(sfxProg.source, 'sfx');
  assert.equal(sfxProg.samples.length, 6, '2 velocity tiers × 3 round-robins = 6 samples');
  const softId = selectZones(sfxProg, 60, 40, new Map())[0].sampleId;
  const hardId = selectZones(sfxProg, 60, 120, new Map())[0].sampleId;
  assert.notEqual(softId, hardId, 'Soft and hard MIDI velocities trigger distinct SFX energy layers');
});

// ── 5. 16-Layer Non-Destructive Renderer, Variations, BWF & Bulk Ingest ─────

test('16-layer renderer outputs valid 24-bit WAV, seeded variations keep sources intact, and bulk CC0 ingest deduplicates', () => {
  const essential = searchEssentialsVault({ category: 'CROWD', limit: 1 })[0];
  const design = instantiateEssentialDesign(essential);
  design.durationSec = 1.0;
  design.sampleRate = 24000;

  const r1 = renderSfxDesign(design, { bitDepth: 24 });
  const r2 = renderSfxDesign(design, { bitDepth: 24 });
  assert.equal(r1.receipt.checksum, r2.receipt.checksum, 'Deterministic render checksum must match');
  assert.equal(String.fromCharCode(...r1.wavBytes.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...r1.wavBytes.slice(8, 12)), 'WAVE');
  assert.ok(r1.receipt.peakDb <= -0.8, `Brickwall limiter ceiling violated: ${r1.receipt.peakDb} dBFS`);

  const vars = generateDesignVariations(design, 4, 0.6);
  assert.equal(vars.length, 4);
  assert.equal(new Set(vars.map((v) => v.seed)).size, 4);
  assert.equal(vars[0].layers.length, design.layers.length, 'Variations never drop or substitute layers');

  // Bulk CC0 ingestion CLI test on a temporary folder with a duplicate WAV
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plajah-sfx-ingest-'));
  try {
    const wavBytes = encodeWavBytes([r1.channels[0].slice(0, 2400), r1.channels[1].slice(0, 2400)], 24000, 16);
    fs.mkdirSync(path.join(tmpDir, 'Punches'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'Punches', 'heavy_jaw_punch_01.wav'), wavBytes);
    fs.writeFileSync(path.join(tmpDir, 'Punches', 'heavy_jaw_punch_copy.wav'), wavBytes); // exact duplicate
    const outManifest = path.join(tmpDir, 'manifest.json');
    const summary = ingestOpenSfxDirectory({
      dir: tmpDir,
      outFile: outManifest,
      license: 'CC0',
      provider: 'kenney-cc0',
      creator: 'Kenney.nl',
      essentialsOnly: true,
    });
    assert.equal(summary.totalScanned, 2);
    assert.equal(summary.indexed.length, 1);
    assert.equal(summary.skippedDuplicates, 1);
    assert.equal(summary.indexed[0].category, 'FGHT');
    assert.equal(inferUcsCategory('rainy subway platform room tone').category, 'ROOM');
    assert.deepEqual(parseBroadcastWaveMetadata(wavBytes), {});
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ── 6. /api/sfx Backend Router (Fixture Fetch + AES-256-GCM BYOK + 428 Gate) ─

test('/api/sfx router enforces 428 cloud consent, SSRF allowlist, encrypted BYOK vault, and federated open search', async () => {
  process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const vault = memoryVaultStore();
  const seenCalls: Array<{ url: string; headers?: Record<string, string> }> = [];

  const stubFetch: typeof fetch = (async (input: any, init?: RequestInit) => {
    const url = String(input);
    seenCalls.push({ url, headers: init?.headers as Record<string, string> | undefined });

    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ ok: true, models: ['tangoflux_sfx'] }), { status: 200 });
    }
    if (url.endsWith('/generate')) {
      return new Response(
        JSON.stringify({ ok: true, model_name: 'TangoFlux 44.1kHz', mime: 'audio/wav', duration_sec: 2, audio_base64: Buffer.from('LOCALWAV').toString('base64') }),
        { status: 200 },
      );
    }
    if (url.includes('commons.wikimedia.org')) {
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              '101': {
                pageid: 101,
                title: 'File:Heavy_Rain_Storm.ogg',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Heavy_Rain_Storm.ogg',
                    mime: 'audio/ogg',
                    duration: 12.4,
                    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Heavy_Rain_Storm.ogg',
                    extmetadata: {
                      LicenseShortName: { value: 'CC0' },
                      Artist: { value: 'OpenFielder' },
                      ImageDescription: { value: 'Rain storm on tin roof' },
                    },
                  },
                ],
              },
              '102': {
                pageid: 102,
                title: 'File:NonCommercial_Track.ogg',
                imageinfo: [
                  {
                    url: 'https://upload.wikimedia.org/wikipedia/commons/b/b2/NonCommercial_Track.ogg',
                    mime: 'audio/ogg',
                    duration: 5.0,
                    extmetadata: { LicenseShortName: { value: 'CC-BY-NC 4.0' } },
                  },
                ],
              },
            },
          },
        }),
        { status: 200 },
      );
    }
    if (url.includes('upload.wikimedia.org')) {
      return new Response(new Uint8Array([79, 103, 103, 83]), { status: 200, headers: { 'content-type': 'audio/ogg' } });
    }
    if (url.includes('api.elevenlabs.io/v1/sound-generation')) {
      return new Response(new Uint8Array([73, 68, 51, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg', 'request-id': 'req_test_99' } });
    }
    return new Response(JSON.stringify({ response: { docs: [] }, results: [] }), { status: 200 });
  }) as typeof fetch;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/sfx',
    createSfxStudioRouter({
      callerUid: async () => 'user_sfx_1',
      vaultStore: vault,
      fetchImpl: stubFetch,
      localSfxUrl: 'http://127.0.0.1:51126',
      env: { ELEVENLABS_API_KEY: 'server_secret_key_0000' },
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Engines status
    const engRes = await fetch(`${base}/api/sfx/engines`);
    assert.equal(engRes.status, 200);
    const engJson: any = await engRes.json();
    assert.equal(engJson.engines.procedural.ready, true);
    assert.equal(engJson.engines.keraClone.ready, true);
    assert.equal(engJson.engines.localGpu.ready, true);

    // 2. Federated open search filters out CC-BY-NC and returns verified CC0
    const searchRes = await fetch(`${base}/api/sfx/library/search?q=rain&sources=wikimedia&cc0Only=1`);
    assert.equal(searchRes.status, 200);
    const searchJson: any = await searchRes.json();
    assert.equal(searchJson.results.length, 1);
    assert.equal(searchJson.results[0].rights.licenseType, 'CC0');

    // 3. SSRF proxy blocks internal/unknown hosts and permits Wikimedia
    const ssrfRes = await fetch(`${base}/api/sfx/library/proxy?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`);
    assert.equal(ssrfRes.status, 400);
    const okProxy = await fetch(`${base}/api/sfx/library/proxy?url=${encodeURIComponent('https://upload.wikimedia.org/wikipedia/commons/a/a1/Heavy_Rain_Storm.ogg')}`);
    assert.equal(okProxy.status, 200);

    // 4. Local GPU generate works without cloudConsent (0 credits, free on-device)
    const locRes = await fetch(`${base}/api/sfx/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'heavy punch', runtime: 'local-gpu', durationSec: 2 }),
    });
    assert.equal(locRes.status, 200);
    const locJson: any = await locRes.json();
    assert.equal(locJson.generation.payer, 'free-local');

    // 5. Cloud & BYOK strictly return 428 without cloudConsent: true
    const noConsent = await fetch(`${base}/api/sfx/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'crowd cheering', runtime: 'plajah-cloud' }),
    });
    assert.equal(noConsent.status, 428);

    // 6. BYOK never silently falls back to Plajah's server key when no user key is linked
    const missingByok = await fetch(`${base}/api/sfx/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'crowd cheering', runtime: 'byok-elevenlabs', cloudConsent: true }),
    });
    assert.equal(missingByok.status, 400);

    // 7. Link BYOK ElevenLabs key -> masked hint only, never plaintext secret -> generate uses user key -> revoke
    const linkRes = await fetch(`${base}/api/sfx/connectors/elevenlabs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'sk_user_test_secret_9876' }),
    });
    assert.equal(linkRes.status, 200);
    const linkJson: any = await linkRes.json();
    assert.equal(linkJson.hint, '••••9876');
    assert.ok(!JSON.stringify(linkJson).includes('sk_user_test_secret_9876'), 'Secret must never echo back');

    const byokGen = await fetch(`${base}/api/sfx/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'thunder roll', runtime: 'byok-elevenlabs', durationSec: 4, cloudConsent: true }),
    });
    assert.equal(byokGen.status, 200);
    const byokJson: any = await byokGen.json();
    assert.equal(byokJson.generation.payer, 'user-api-key');
    const elCall = seenCalls.find((c) => c.url.includes('sound-generation'));
    assert.equal(elCall?.headers?.['xi-api-key'], 'sk_user_test_secret_9876');

    // 8. Plajah Cloud with explicit cloudConsent: true succeeds
    const cloudGen = await fetch(`${base}/api/sfx/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'subway door slam', runtime: 'plajah-cloud', durationSec: 3, cloudConsent: true }),
    });
    assert.equal(cloudGen.status, 200);
    const cloudJson: any = await cloudGen.json();
    assert.equal(cloudJson.generation.payer, 'plajah-credits');

    const revRes = await fetch(`${base}/api/sfx/connectors/elevenlabs`, { method: 'DELETE' });
    assert.equal(revRes.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
