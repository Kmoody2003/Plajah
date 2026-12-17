import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  classifySegmentForWorker,
  GopRenderWorkerPool,
  type WorkerLike,
} from '../services/fabula/hyperRender/workerPool.ts';
import {
  buildNativeSwarmManifest,
  buildSimpleGradeFilterGraph,
  resolveLocalDiskPath,
} from '../services/fabula/hyperRender/nativeDesktopBridge.ts';
import type { GopSegment } from '../services/fabula/hyperRender/gopPlanner.ts';

const readText = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const makeSeg = (index: number, startSec = 0, endSec = 2): GopSegment => ({
  index,
  startFrame: Math.round(startSec * 30),
  endFrame: Math.round(endSec * 30),
  startSec,
  endSec,
  frameCount: Math.round((endSec - startSec) * 30),
  recipeHash: `hash-${index}`,
  mode: 'render',
  isStaticSpan: false,
  clipIds: ['c1'],
});

test('Wave 2 workerPool: classifies clean multi-track video/image/color + grade/homography as worker-eligible', () => {
  const pool = [
    { id: 'v1', type: 'video', url: 'blob:v1' },
    { id: 'img1', type: 'image', url: 'blob:img1' },
  ];
  const clips = [
    {
      id: 'c1', trackId: 'v1', assetId: 'v1', start: 0, duration: 4, srcIn: 1.5,
      opacity: 0.9,
      transform: { scale: 1.1, x: 0.05, y: -0.02, rot: 0.1 },
      grade: { bri: 1.15, con: 1.05, sat: 1.2, warm: 0.1, hue: 90, blur: 0 },
      homography: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    },
    { id: 'c2', trackId: 'v2', assetId: 'img1', start: 0, duration: 4, opacity: 0.5 },
  ];

  const check = classifySegmentForWorker(makeSeg(0, 0, 2), clips, pool);
  assert.equal(check.eligible, true);
  assert.equal(check.slices.length, 2);
  assert.equal(check.slices[0].kind, 'video');
  assert.equal(check.slices[0].srcIn, 1.5);
  assert.ok(Math.abs((check.slices[0].grade?.hue || 0) - Math.PI / 2) < 1e-6, 'hue converts deg→rad');
  assert.equal(check.slices[1].trackOrder, 2);

  // Rejects titles, Forge FX, Resolve wheels, Cube LUTs, CSS blur, transitions
  assert.equal(classifySegmentForWorker(makeSeg(0, 0, 2), clips, pool, { hasCubeLut: true }).eligible, false);
  assert.equal(
    classifySegmentForWorker(makeSeg(0, 0, 2), [...clips, { id: 't1', trackId: 't1', kind: 'title', text: 'Hi', start: 0, duration: 2 }], pool).eligible,
    false,
  );
  assert.equal(
    classifySegmentForWorker(makeSeg(0, 0, 2), [{ ...clips[0], forgeEffects: [{ id: 'f1', effectId: 'glow', enabled: true }] }], pool).eligible,
    false,
  );
  assert.equal(
    classifySegmentForWorker(makeSeg(0, 0, 2), [{ ...clips[0], grade: { bri: 1, con: 1, sat: 1, hue: 0, warm: 0, blur: 4 } }], pool).eligible,
    false,
  );
});

test('Wave 2 GopRenderWorkerPool: executes GOPs concurrently across workers and supports instant abort', async () => {
  let inflight = 0;
  let peakInflight = 0;
  const abortedJobs: string[] = [];

  const makeMockWorker = (): WorkerLike => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage(msg: any) {
        if (msg.type === 'abort') {
          abortedJobs.push(msg.jobId);
          const t = timers.get(msg.jobId);
          if (t) { clearTimeout(t); timers.delete(msg.jobId); }
          inflight = Math.max(0, inflight - 1);
          w.onmessage?.({ data: { type: 'gop-error', jobId: msg.jobId, segmentIndex: 0, message: 'Aborted', aborted: true } });
          return;
        }
        if (msg.type === 'compile-gop') {
          inflight++;
          if (inflight > peakInflight) peakInflight = inflight;
          const t = setTimeout(() => {
            timers.delete(msg.jobId);
            inflight--;
            w.onmessage?.({
              data: {
                type: 'gop-result',
                jobId: msg.jobId,
                segmentIndex: msg.segmentIndex,
                recipeHash: msg.recipeHash,
                codec: 'avc1.4D0033',
                width: msg.width,
                height: msg.height,
                frameCount: 60,
                durationUs: 2_000_000,
                packets: [{ data: new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), type: 'key', relTimestampUs: 0, durationUs: 33333 }],
                skippedStaticFrames: 5,
                backend: 'webgpu-zero-copy',
                elapsedMs: 12,
              },
            });
          }, 30);
          timers.set(msg.jobId, t);
        }
      },
      terminate() {
        for (const t of timers.values()) clearTimeout(t);
        timers.clear();
      },
    };
    return w;
  };

  const pool = new GopRenderWorkerPool(2, makeMockWorker);
  try {
    const results = await Promise.all([0, 1, 2, 3].map((idx) =>
      pool.compileGop({
        segment: makeSeg(idx, idx * 2, (idx + 1) * 2),
        slices: [],
        width: 1920,
        height: 1080,
        fps: 30,
        bitrate: 12_000_000,
        videoCodec: 'h264',
      }),
    ));
    assert.equal(results.length, 4);
    assert.equal(peakInflight, 2, '2 workers must run 2 GOPs simultaneously');
    assert.equal(pool.telemetry().webgpuZeroCopyGops, 4);
    assert.equal(pool.telemetry().skippedStaticFrames, 20);

    // Abort mid-GOP frees worker cleanly
    const ac = new AbortController();
    const p = pool.compileGop({
      segment: makeSeg(9, 0, 2),
      slices: [],
      width: 1920,
      height: 1080,
      fps: 30,
      bitrate: 12_000_000,
      videoCodec: 'h264',
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 5);
    await assert.rejects(() => p, /Abort/);
    assert.equal(abortedJobs.length, 1);
  } finally {
    pool.dispose();
  }
});

test('Wave 3 nativeDesktopBridge: builds Dual-Silicon NVENC+QSV manifests with pass-through, grade filters, and single-pass ProRes/HEVC 10-bit', () => {
  assert.equal(resolveLocalDiskPath({ localPath: 'D:\\Footage\\shot1.mp4' }), 'D:\\Footage\\shot1.mp4');
  assert.equal(resolveLocalDiskPath({ url: 'file:///C:/Media/clip%201.mov' }), 'C:/Media/clip 1.mov');
  assert.equal(resolveLocalDiskPath({ url: 'https://cdn.example.com/clip.mp4' }), null);

  const fg = buildSimpleGradeFilterGraph({ bri: 1.2, con: 1.1, sat: 1.3, hue: 15 });
  assert.ok(fg && fg.includes('eq=brightness=0.2000') && fg.includes('hue=h=15.00'));

  const mediaPool = [
    { id: 'a1', type: 'video', url: 'blob:1', localPath: 'D:\\Edit\\camA.mp4' },
    { id: 'a2', type: 'video', url: 'blob:2', localPath: 'D:\\Edit\\camB.mp4' },
  ];
  const clips = [
    { id: 'c1', trackId: 'v1', assetId: 'a1', start: 0, duration: 4, srcIn: 2 },
    { id: 'c2', trackId: 'v1', assetId: 'a2', start: 4, duration: 2, srcIn: 0, grade: { bri: 1.1, con: 1, sat: 1.2, hue: 0, warm: 0, blur: 0 } },
  ];

  // H.264 with matching metadata → first 2 GOPs pass-through, 3rd GOP rendered with eq filter
  const h264Plan = buildNativeSwarmManifest({
    jobId: 'job-1',
    outputPath: 'D:\\Exports\\cut.mp4',
    clips,
    mediaPool,
    container: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
    width: 1920,
    height: 1080,
    fps: 30,
    bitrateBps: 14_000_000,
    sourceMetadata: {
      a1: { codec: 'avc', width: 1920, height: 1080, fps: 30, rotation: 0 },
      a2: { codec: 'avc', width: 1920, height: 1080, fps: 30, rotation: 0 },
    },
  });
  assert.equal(h264Plan.eligible, true);
  assert.equal(h264Plan.manifest!.segments.length, 3);
  assert.equal(h264Plan.manifest!.segments[0].mode, 'passthrough');
  assert.equal(h264Plan.manifest!.segments[1].mode, 'passthrough');
  assert.equal(h264Plan.manifest!.segments[2].mode, 'render');
  assert.ok(h264Plan.manifest!.segments[2].videoFilterGraph?.includes('eq='));

  // Single-pass ProRes HQ mastering (10-bit, never copies H.264 bitstream)
  const proresPlan = buildNativeSwarmManifest({
    jobId: 'job-2',
    outputPath: 'D:\\Exports\\master.mov',
    clips,
    mediaPool,
    container: 'mov',
    videoCodec: 'prores',
    audioCodec: 'pcm_s24le',
    proResProfile: '3',
    width: 3840,
    height: 2160,
    fps: 23.976,
    bitrateBps: 120_000_000,
  });
  assert.equal(proresPlan.eligible, true);
  assert.equal(proresPlan.manifest!.tenBit, true);
  assert.ok(proresPlan.manifest!.segments.every((s) => s.mode === 'render'));

  // Remote cloud-only asset gracefully declines native direct mode (falls back to Wave 1+2 WebGPU/WebCodecs)
  const cloudPlan = buildNativeSwarmManifest({
    jobId: 'job-3',
    outputPath: 'out.mp4',
    clips: [{ id: 'c1', trackId: 'v1', assetId: 'remote1', start: 0, duration: 2 }],
    mediaPool: [{ id: 'remote1', type: 'video', url: 'https://cdn.example.com/v.mp4' }],
    container: 'mp4',
    videoCodec: 'h264',
    audioCodec: 'aac',
    width: 1920,
    height: 1080,
    fps: 30,
    bitrateBps: 10_000_000,
  });
  assert.equal(cloudPlan.eligible, false);
  assert.equal(cloudPlan.reason, 'remote-or-blob-asset');
});

test('Wave 3 native C++20, Slang shader, and WinUI C# Dual-Silicon contracts stay intact', () => {
  const slang = readText('playkit/shaders/fabula_hyper_composite.slang');
  assert.match(slang, /void csCompositeAndPackNV12/);
  assert.match(slang, /yuvRec709ToRgb/);
  assert.match(slang, /rgbToYuvRec709/);
  assert.match(slang, /Texture3D<float4> gCubeLut/);

  const cpp = readText('native/plajah-playkit-native/src/fabula_video_pipeline.cpp');
  assert.match(cpp, /D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS/);
  assert.match(cpp, /Dual-Silicon Swarm/);
  assert.match(cpp, /FabulaNativeVideoPipeline::runSelfTest/);

  const mainCpp = readText('native/plajah-playkit-native/src/main.cpp');
  assert.match(mainCpp, /--fabula-probe/);
  assert.match(mainCpp, /--fabula-self-test/);

  const cmake = readText('native/plajah-playkit-native/CMakeLists.txt');
  assert.match(cmake, /fabula_video_pipeline\.cpp/);

  const cs = readText('windows-native/Plajah.WinUI/FabulaHyperRenderService.cs');
  assert.match(cs, /-hwaccel.*cuda/);
  assert.match(cs, /scale_cuda/);
  assert.match(cs, /scale_qsv/);
  assert.match(cs, /hevc_nvenc/);
  assert.match(cs, /hevc_qsv/);
  assert.match(cs, /prores_ks/);
  assert.match(cs, /dnxhd/);
  assert.match(cs, /Channel\.CreateUnbounded/);
});
