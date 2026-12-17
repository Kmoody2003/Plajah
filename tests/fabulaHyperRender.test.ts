import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  toRationalRate,
  frameToSeconds,
  frameToMicroseconds,
  secondsToFrame,
  quantizeToSample,
  frameToAudioSample,
  audioSampleToFrame,
  readAcousticAudioClock,
} from '../services/fabula/hyperRender/avClock.ts';
import { FrameRingCache } from '../services/mediaEngine/frameRingCache.ts';
import {
  planTimelineGops,
  detectRenderSiliconTopology,
} from '../services/fabula/hyperRender/gopPlanner.ts';
import {
  GopRenderCache,
  SpeculativeGopPreRenderer,
  serializeGopArtifact,
  deserializeGopArtifact,
  type CompiledGopArtifact,
} from '../services/fabula/hyperRender/gopCache.ts';
import {
  rebaseGopArtifacts,
  spliceGopArtifactsToMp4,
  scheduleParallelGops,
} from '../services/fabula/hyperRender/smartPassthrough.ts';
import { computeStaticFrameKey } from '../services/fabula/hyperRender/index.ts';
import { setAvLatencyTrimMs, getAvLatencyTrimMs } from '../services/fabula/playbackEngine.ts';

test('avClock: exact rational rates and zero cumulative drift across a 2-hour 29.97fps timeline', () => {
  assert.deepEqual(toRationalRate(23.976), { num: 24000, den: 1001 });
  assert.deepEqual(toRationalRate('30000/1001'), { num: 30000, den: 1001 });
  assert.deepEqual(toRationalRate(59.94), { num: 60000, den: 1001 });
  assert.deepEqual(toRationalRate(60), { num: 60, den: 1 });

  // Frame 215,784 at 30000/1001 ≈ exactly 2 hours (7200.000s)
  const f = 215_784;
  const sec = frameToSeconds(f, 29.97);
  assert.equal(secondsToFrame(sec, 29.97), f);

  const t0 = frameToMicroseconds(f, 29.97);
  const t1 = frameToMicroseconds(f + 1, 29.97);
  assert.equal(t0.timestamp + t0.duration, t1.timestamp, 'consecutive microsecond intervals must be gapless');
  assert.ok(Math.abs(t0.duration - 33367) <= 1, `29.97fps frame duration should be ~33367us, got ${t0.duration}`);
});

test('avClock: sample-accurate audio quantization and frame↔sample conversion', () => {
  assert.equal(frameToAudioSample(30, 30, 48000), 48000);
  assert.equal(audioSampleToFrame(48000, 30, 48000), 30);
  assert.equal(frameToAudioSample(24, 24, 48000), 48000);
  // Quantizing to 48kHz sample grid lands on exact 1/48000 multiples
  const q = quantizeToSample(1.234567, 48000);
  assert.equal(Math.round(q * 48000), q * 48000);
});

test('avClock: acoustic output-latency compensation via getOutputTimestamp and base+outputLatency fallback', () => {
  // Hardware-correlated path
  const hwReading = readAcousticAudioClock(
    {
      currentTime: 10.06,
      sampleRate: 48000,
      baseLatency: 0.01,
      outputLatency: 0.04,
      getOutputTimestamp: () => ({ contextTime: 10.01, performanceTime: 5000 }),
    },
    5010, // +10ms since timestamp capture → acoustic = 10.02s
  );
  assert.equal(hwReading.hardwareCorrelated, true);
  assert.ok(Math.abs(hwReading.presentationTime - 10.02) < 1e-6);
  assert.ok(Math.abs(hwReading.outputLatencySec - 0.04) < 1e-6);

  // Fallback latency subtraction path (e.g., Bluetooth 55ms latency without getOutputTimestamp)
  const fbReading = readAcousticAudioClock({
    currentTime: 5.055,
    sampleRate: 48000,
    baseLatency: 0.005,
    outputLatency: 0.05,
  });
  assert.equal(fbReading.hardwareCorrelated, false);
  assert.ok(Math.abs(fbReading.presentationTime - 5.0) < 1e-6);

  // Trim setter clamps safely
  setAvLatencyTrimMs(45);
  assert.equal(getAvLatencyTrimMs(), 45);
  setAvLatencyTrimMs(9999);
  assert.equal(getAvLatencyTrimMs(), 250);
  setAvLatencyTrimMs(0);
});

test('FrameRingCache: instant reverse-stepping hits, bounded VRAM eviction, and gap rejection', () => {
  const closed: number[] = [];
  const makeFrame = (ts: number, dur = 1 / 30) => ({
    timestamp: ts,
    duration: dur,
    close() { closed.push(ts); },
  });

  const ring = new FrameRingCache<ReturnType<typeof makeFrame>>(6);
  for (let i = 0; i < 6; i++) ring.put(makeFrame(i / 30));

  // Reverse stepping hits every cached frame with zero misses
  for (let i = 5; i >= 0; i--) {
    const hit = ring.get(i / 30);
    assert.ok(hit, `expected ring hit for frame ${i}`);
    assert.ok(Math.abs(hit!.timestamp - i / 30) < 1e-5);
  }
  assert.equal(ring.stats().hits, 6);
  assert.equal(ring.stats().misses, 0);

  // Inserting beyond capacity evicts LRU and invokes close()
  ring.put(makeFrame(6 / 30));
  assert.equal(ring.stats().size, 6);
  assert.equal(ring.stats().evictions, 1);
  assert.equal(closed.length, 1);

  // Far-future timestamp past maxGap does not return stale frame
  assert.equal(ring.get(10.0), null);
  ring.clear();
  assert.equal(closed.length, 7);
});

test('gopPlanner: cut-aligned segmentation, smart pass-through classification, and surgical edit invalidation', () => {
  const pool = [
    { id: 'vA', type: 'video', url: 'blob:a', contentHash: 'hashA' },
    { id: 'vB', type: 'video', url: 'blob:b', contentHash: 'hashB' },
    { id: 'imgC', type: 'image', url: 'blob:c', contentHash: 'hashC' },
  ];
  const baseClips = [
    { id: 'c1', trackId: 'v1', assetId: 'vA', start: 0, duration: 4 },
    { id: 'c2', trackId: 'v1', assetId: 'vB', start: 4, duration: 4 },
    { id: 'c3', trackId: 'v1', assetId: 'vA', start: 8, duration: 4, grade: { bri: 1.3, con: 1, sat: 1, hue: 0, warm: 0, blur: 0 } },
    { id: 'c4', trackId: 'v1', assetId: 'imgC', start: 12, duration: 2 },
  ];
  const profile = {
    width: 1920,
    height: 1080,
    fps: 30,
    videoCodec: 'h264' as const,
    bitrate: 12_000_000,
    gopDurationSec: 2,
    sourceMetadata: {
      vA: { codec: 'avc', width: 1920, height: 1080, fps: 30, rotation: 0 },
      vB: { codec: 'avc', width: 1920, height: 1080, fps: 30, rotation: 0 },
    },
  };

  const plan1 = planTimelineGops(baseClips, pool, profile);
  assert.equal(plan1.segments.length, 7); // 4s(2) + 4s(2) + 4s(2) + 2s(1)
  // First 4 GOPs (c1 + c2 untouched H.264 1080p30) qualify for zero-render Smart Pass-Through!
  assert.equal(plan1.segments[0].mode, 'passthrough');
  assert.equal(plan1.segments[1].mode, 'passthrough');
  assert.equal(plan1.segments[2].mode, 'passthrough');
  assert.equal(plan1.segments[3].mode, 'passthrough');
  // c3 has active brightness grade → must render, NOT pass-through
  assert.equal(plan1.segments[4].mode, 'render');
  assert.equal(plan1.segments[5].mode, 'render');
  // c4 is a static image still → flagged isStaticSpan
  assert.equal(plan1.segments[6].mode, 'render');
  assert.equal(plan1.segments[6].isStaticSpan, true);
  assert.ok(plan1.passthroughRatio > 0.55);

  // Surgical edit test: add a title overlay over ONLY [4..6s] (segment index 2).
  // Every OTHER GOP hash must remain 100% identical so cached GOPs survive untouched!
  const editedClips = [
    ...baseClips,
    { id: 't1', trackId: 't1', kind: 'title', text: 'Breaking News', start: 4, duration: 2 },
  ];
  const plan2 = planTimelineGops(editedClips, pool, profile);
  assert.equal(plan2.segments.length, 7);
  assert.equal(plan2.segments[2].mode, 'render', 'overlay over [4..6s] disables pass-through only on that GOP');
  assert.notEqual(plan2.segments[2].recipeHash, plan1.segments[2].recipeHash, 'edited GOP hash changes');
  for (const unchangedIdx of [0, 1, 3, 4, 5, 6]) {
    assert.equal(
      plan2.segments[unchangedIdx].recipeHash,
      plan1.segments[unchangedIdx].recipeHash,
      `unrelated GOP ${unchangedIdx} must stay cache-hot`,
    );
  }
});

test('gopCache: binary serialization roundtrip, LRU eviction, and SpeculativeGopPreRenderer pause/resume', async () => {
  const sampleArt: CompiledGopArtifact = {
    recipeHash: 'aabbccdd11223344',
    codec: 'avc1.4D0033',
    width: 1920,
    height: 1080,
    frameCount: 2,
    durationUs: 66667,
    description: new Uint8Array([1, 77, 0, 51, 255, 225]),
    packets: [
      { data: new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), type: 'key', relTimestampUs: 0, durationUs: 33333 },
      { data: new Uint8Array([0, 0, 0, 2, 0x41, 0x9a]), type: 'delta', relTimestampUs: 33333, durationUs: 33334 },
    ],
    byteSize: 120,
    createdAt: 1_700_000_000_000,
  };

  const bin = serializeGopArtifact(sampleArt);
  const decoded = deserializeGopArtifact(bin);
  assert.ok(decoded);
  assert.equal(decoded!.recipeHash, sampleArt.recipeHash);
  assert.equal(decoded!.codec, sampleArt.codec);
  assert.deepEqual([...decoded!.description!], [...sampleArt.description!]);
  assert.equal(decoded!.packets.length, 2);
  assert.equal(decoded!.packets[0].type, 'key');
  assert.equal(decoded!.packets[1].type, 'delta');
  assert.deepEqual([...decoded!.packets[1].data], [...sampleArt.packets[1].data]);

  // LRU byte eviction test
  const cache = new GopRenderCache(180, false);
  cache.putSync({ ...sampleArt, recipeHash: 'h1', byteSize: 100 });
  cache.putSync({ ...sampleArt, recipeHash: 'h2', byteSize: 100 });
  assert.equal(cache.has('h1'), false, 'oldest GOP evicted when budget exceeded');
  assert.equal(cache.has('h2'), true);

  // Speculative background pre-renderer compiles dirty GOPs while idle
  const specCache = new GopRenderCache(1024 * 1024, false);
  const compiledHashes: string[] = [];
  const pre = new SpeculativeGopPreRenderer(specCache, async (seg) => {
    compiledHashes.push(seg.recipeHash);
    return { ...sampleArt, recipeHash: seg.recipeHash };
  });
  pre.updatePlan([
    { index: 0, startFrame: 0, endFrame: 60, startSec: 0, endSec: 2, frameCount: 60, recipeHash: 'gop-a', mode: 'render', isStaticSpan: false, clipIds: ['c1'] },
    { index: 1, startFrame: 60, endFrame: 120, startSec: 2, endSec: 4, frameCount: 60, recipeHash: 'gop-b', mode: 'render', isStaticSpan: false, clipIds: ['c2'] },
  ]);
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(compiledHashes, ['gop-a', 'gop-b']);
  assert.equal(pre.status().cached, 2);
  pre.dispose();
});

test('smartPassthrough: monotonic GOP rebase, lossless MP4 splicing, and Dual-Silicon Swarm work-stealing', async () => {
  // 1. Detect Dual-Silicon Swarm on RTX 4090 + Intel QuickSync desktop
  const swarmTopo = detectRenderSiliconTopology({
    nativeProfile: {
      gpu: { adapterName: 'NVIDIA GeForce RTX 4090', vendorName: 'nvidia', dedicatedVramMb: 24576 },
      video: { nvenc: true, nvdec: true, qsv: true, oneVpl: true },
      hardware: { nvidiaDriver: true, oneVpl: true },
    },
    hardwareConcurrency: 24,
  });
  assert.equal(swarmTopo.mode, 'dual-silicon-swarm');
  assert.equal(swarmTopo.slots.length, 3, 'RTX 4090 dual NVENC + Intel QSV = 3 concurrent silicon slots');

  // 2. Adaptive work-stealing scheduler: fast slot steals more GOPs, transient error retries on healthy slot
  const segs = Array.from({ length: 6 }, (_, index) => ({
    index,
    startFrame: index * 60,
    endFrame: (index + 1) * 60,
    startSec: index * 2,
    endSec: (index + 1) * 2,
    frameCount: 60,
    recipeHash: `h-${index}`,
    mode: 'render' as const,
    isStaticSpan: false,
    clipIds: [`c-${index}`],
  }));

  let injectedFailure = false;
  const run = await scheduleParallelGops({
    segments: segs,
    slots: [
      { id: 'nvenc-0', vendor: 'nvidia', backend: 'nvenc', label: 'NVENC #1', weight: 2 },
      { id: 'qsv-0', vendor: 'intel', backend: 'qsv', label: 'Intel QSV', weight: 1 },
    ],
    execute: async (seg, slot) => {
      if (slot.id === 'qsv-0' && !injectedFailure) {
        injectedFailure = true;
        throw new Error('simulated transient QSV busy');
      }
      // Use >35ms separation so Windows 15.6ms timer ticks never tie the fast & slow slots.
      await new Promise((r) => setTimeout(r, slot.id === 'nvenc-0' ? 1 : 45));
      return {
        recipeHash: seg.recipeHash,
        codec: 'avc1.4D0033',
        width: 1920,
        height: 1080,
        frameCount: 2,
        durationUs: 2_000_000,
        // Minimal valid AVCC config + NAL units so mp4-muxer writes real boxes
        description: new Uint8Array([1, 0x4d, 0x00, 0x28, 0xff, 0xe1, 0, 4, 0x67, 0x4d, 0x00, 0x28, 1, 0, 2, 0x68, 0xee]),
        packets: [
          { data: new Uint8Array([0, 0, 0, 4, 0x65, 0x88, 0x84, 0x21]), type: 'key' as const, relTimestampUs: 0, durationUs: 33333 },
          { data: new Uint8Array([0, 0, 0, 4, 0x41, 0x9a, 0x01, 0x02]), type: 'delta' as const, relTimestampUs: 33333, durationUs: 33334 },
        ],
        byteSize: 64,
        createdAt: Date.now(),
      };
    },
  });

  assert.equal(run.results.size, 6, 'all 6 GOPs completed including retried GOP');
  const nvencStats = run.slotStats.find((s) => s.slotId === 'nvenc-0')!;
  const qsvStats = run.slotStats.find((s) => s.slotId === 'qsv-0')!;
  assert.ok(nvencStats.segmentsCompleted > qsvStats.segmentsCompleted, 'faster NVENC slot should steal more GOPs');

  // 3. Rebase & lossless splice into real MP4 Blob
  const rebased = rebaseGopArtifacts(segs, run.results, 30);
  assert.equal(rebased.length, 12);
  for (let i = 1; i < rebased.length; i++) {
    assert.ok(rebased[i].timestampUs > rebased[i - 1].timestampUs, 'rebased timestamps must be strictly monotonic');
  }
  const mp4 = await spliceGopArtifactsToMp4({
    orderedSegments: segs,
    artifactsByIndex: run.results,
    width: 1920,
    height: 1080,
    fps: 30,
    muxerCodec: 'avc',
  });
  assert.ok(mp4 && mp4.size > 256, 'lossless GOP splicer must emit a valid MP4 blob');
  const head = new Uint8Array(await mp4!.slice(0, 16).arrayBuffer());
  assert.equal(String.fromCharCode(head[4], head[5], head[6], head[7]), 'ftyp', 'output starts with ISO-BMFF ftyp box');
});

test('computeStaticFrameKey: deduplicates static holds and returns null on dynamic video/shader frames', () => {
  const staticA = computeStaticFrameKey([
    { clip: { type: 'color', fillColor: '#10141c' }, opacity: 1, blendMode: 'normal' },
    { clip: { type: 'title', text: 'Chapter 1', subtitle: 'Intro' }, opacity: 1, blendMode: 'screen' },
  ]);
  const staticB = computeStaticFrameKey([
    { clip: { type: 'color', fillColor: '#10141c' }, opacity: 1, blendMode: 'normal' },
    { clip: { type: 'title', text: 'Chapter 1', subtitle: 'Intro' }, opacity: 1, blendMode: 'screen' },
  ]);
  const staticC = computeStaticFrameKey([
    { clip: { type: 'color', fillColor: '#10141c' }, opacity: 1, blendMode: 'normal' },
    { clip: { type: 'title', text: 'Chapter 2', subtitle: 'Next' }, opacity: 1, blendMode: 'screen' },
  ]);
  assert.ok(staticA);
  assert.equal(staticA, staticB);
  assert.notEqual(staticA, staticC);

  // Dynamic video layer returns null (must never skip!)
  assert.equal(
    computeStaticFrameKey([{ clip: { type: 'media', mediaType: 'video', mediaUrl: 'blob:1' }, opacity: 1, blendMode: 'normal' }]),
    null,
  );
  // Active shake returns null
  assert.equal(
    computeStaticFrameKey([{ clip: { type: 'color', fillColor: '#000' }, opacity: 1 }], { hasShake: true }),
    null,
  );
});
