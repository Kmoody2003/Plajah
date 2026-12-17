// ═══════════════════════════════════════════════════════════════════════════
// renderQueue — Fabula's BACKGROUND render queue.
//
// A module-level store, not React state: it outlives the Deliver page, workspace switches, scene /
// edit switches and page changes. Every job carries a frozen SNAPSHOT of its timeline (clips cut
// to the range, media pool, mixer, LUT, palette) taken when it was queued, so you can keep
// editing — even the same sequence — while it renders exactly what you queued.
//
// Jobs run one at a time: RENDER (Pixels engine → H.264 master at the target size/rate) then
// optional TRANSCODE (ffmpeg: desktop app or in-browser pack). Subscribe with useSyncExternalStore.
// ═══════════════════════════════════════════════════════════════════════════

import { renderFabulaToBlob } from '../fabulaRender';
import { buildFfmpegArgs } from '../crossover/engine';
import { rangeClips } from './rangeClips';
import { buildMpeg2Args } from './mpeg2';
import { planDelivery, spansFor, type DeliverPlan, type DeliverRange, type DeliverSettings, type TimelineFormat } from './deliver';
import { canDirectSinglePassEncode } from './hyperRender/codecSelect';
import {
  buildNativeSwarmManifest,
  probeNativeDesktopHyperRender,
  runNativeDesktopSwarmExport,
  type HyperRenderRunReport,
} from './hyperRender';

export type JobStatus = 'queued' | 'rendering' | 'encoding' | 'done' | 'error' | 'canceled';

export interface RenderJob {
  id: string;
  label: string;
  sequence: string;
  rangeTag: string;
  plan: DeliverPlan;
  fileName: string;
  durationSec: number;
  status: JobStatus;
  pct: number;
  stage?: string;
  etaSec?: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  result?: { url?: string; blob?: Blob; path?: string; name: string; sizeBytes: number; note?: string };
  /** HyperRender performance telemetry captured on completion (fps, × realtime, pass-through/cache hits). */
  telemetry?: HyperRenderRunReport;
  /** Closed captions written into the MPEG-2 pictures (A/53 / DVD line 21), from this caption track. */
  captions?: { trackId: string; channel?: 1 | 2; maxRows?: number };
  /** Frozen inputs (not shown in UI). */
  snap: { clips: any[]; mediaPool: any[]; trackSettings: any; cubeLut: any; palette: string[] };
}

type Listener = () => void;
const state = { jobs: [] as RenderJob[], running: false, autoDownload: true };
let version = 0;
let snapshot = { jobs: state.jobs, running: false, version };
const listeners = new Set<Listener>();
let abort: AbortController | null = null;

const emit = () => { version++; snapshot = { jobs: [...state.jobs], running: state.running, version }; listeners.forEach((l) => { try { l(); } catch { /* */ } }); };
const patch = (id: string, p: Partial<RenderJob>) => { const j = state.jobs.find((x) => x.id === id); if (j) { Object.assign(j, p); emit(); } };

export const renderQueue = {
  subscribe(l: Listener) { listeners.add(l); return () => listeners.delete(l); },
  getSnapshot() { return snapshot; },

  /** Queue one job per range span. The timeline is snapshotted NOW. */
  add(input: {
    sequence: string; settings: DeliverSettings; timeline: TimelineFormat; custom?: { w: number; h: number };
    clips: any[]; mediaPool: any[]; trackSettings?: any; cubeLut?: any; palette?: string[];
    range: DeliverRange; end: number; markIn?: number | null; markOut?: number | null; markers?: { t: number }[];
    fileName?: string; presetLabel: string;
    captions?: { trackId: string; channel?: 1 | 2; maxRows?: number };
  }): RenderJob[] {
    const plan = planDelivery(input.settings, input.timeline, input.custom);
    const spans = spansFor(input.range, input.end, input.markIn, input.markOut, input.markers);
    const frozenPool = JSON.parse(JSON.stringify(input.mediaPool || []));
    const base = (input.fileName || input.sequence || 'Fabula Cut').trim().replace(/[\\/:*?"<>|]+/g, '_');
    const made = spans.map((sp) => ({
      id: Math.random().toString(36).slice(2, 10),
      label: input.presetLabel, sequence: input.sequence, rangeTag: sp.tag, plan,
      fileName: `${base}${sp.tag !== 'ALL' ? '_' + sp.tag.replace(/[^\w]+/g, '') : ''}.${plan.ext}`,
      durationSec: sp.t1 - sp.t0, status: 'queued' as JobStatus, pct: 0,
      captions: plan.transcode?.type === 'mpeg2' ? input.captions : undefined,
      snap: { clips: JSON.parse(JSON.stringify(rangeClips(input.clips || [], sp.t0, sp.t1))), mediaPool: frozenPool, trackSettings: JSON.parse(JSON.stringify(input.trackSettings || {})), cubeLut: input.cubeLut || null, palette: input.palette || [] },
    }));
    state.jobs.push(...made);
    emit();
    return made;
  },

  remove(id: string) { const j = state.jobs.find((x) => x.id === id); if (j && (j.status === 'rendering' || j.status === 'encoding')) return; if (j?.result?.url) URL.revokeObjectURL(j.result.url); state.jobs = state.jobs.filter((x) => x.id !== id); emit(); },
  clearFinished() { state.jobs.filter((j) => ['done', 'error', 'canceled'].includes(j.status)).forEach((j) => j.result?.url && URL.revokeObjectURL(j.result.url)); state.jobs = state.jobs.filter((j) => !['done', 'error', 'canceled'].includes(j.status)); emit(); },
  retry(id: string) { patch(id, { status: 'queued', pct: 0, error: undefined, stage: undefined }); },
  move(id: string, dir: -1 | 1) { const i = state.jobs.findIndex((j) => j.id === id); const k = i + dir; if (i < 0 || k < 0 || k >= state.jobs.length) return; [state.jobs[i], state.jobs[k]] = [state.jobs[k], state.jobs[i]]; emit(); },
  /** Stop the running job (it goes back to queued) and pause the queue. */
  stop() { state.running = false; abort?.abort(); emit(); },
  cancel(id: string) { const j = state.jobs.find((x) => x.id === id); if (!j) return; if (j.status === 'rendering' || j.status === 'encoding') { (j as any)._cancel = true; abort?.abort(); } else if (j.status === 'queued') patch(id, { status: 'canceled' }); },
  setAutoDownload(v: boolean) { state.autoDownload = v; emit(); },
  get autoDownload() { return state.autoDownload; },

  async start() {
    if (state.running) return;
    state.running = true; emit();
    try {
      for (;;) {
        if (!state.running) break;
        const job = state.jobs.find((j) => j.status === 'queued');
        if (!job) break;
        await runJob(job);
      }
    } finally { state.running = false; abort = null; emit(); }
  },
};

function eta(job: RenderJob, pct: number) {
  if (!job.startedAt || pct < 0.02) return undefined;
  const elapsed = (performance.now() - job.startedAt) / 1000;
  return Math.max(0, (elapsed * (1 - pct)) / pct);
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function runJob(job: RenderJob) {
  abort = new AbortController();
  const signal = abort.signal;
  const { plan } = job;
  // Wave 3 Fast Path: Plajah.WinUI Native Dual-Silicon NVENC + Intel QSV Single-Pass Swarm
  // (bypasses 2-generation H.264 intermediate for local disk video cuts in H.264/HEVC 10-bit/AV1/ProRes/DNxHR/FFV1).
  try {
    const nativeCaps = await probeNativeDesktopHyperRender();
    if (nativeCaps?.available && (!plan.transcode || plan.transcode.type === 'recipe')) {
      const targetCodec = plan.transcode?.type === 'recipe' ? (plan.transcode.recipe.videoCodecId || 'h264') : 'h264';
      const targetContainer = plan.transcode?.type === 'recipe' ? plan.transcode.recipe.containerId : 'mp4';
      const targetAudioCodec = plan.transcode?.type === 'recipe' ? (plan.transcode.recipe.audioCodecId || 'aac') : 'aac';
      const built = buildNativeSwarmManifest({
        jobId: job.id,
        outputPath: job.fileName,
        clips: job.snap.clips,
        mediaPool: job.snap.mediaPool,
        container: targetContainer,
        videoCodec: targetCodec,
        audioCodec: targetAudioCodec,
        audioBitrate: plan.transcode?.type === 'recipe' ? plan.transcode.recipe.audioBitrate : '320k',
        width: plan.render.w,
        height: plan.render.h,
        fps: plan.render.fps,
        bitrateBps: plan.render.bitrate,
        tenBit: targetCodec === 'h265' || targetCodec === 'prores',
        proResProfile: plan.transcode?.type === 'recipe' ? plan.transcode.recipe.proresProfile : null,
        dnxProfile: plan.transcode?.type === 'recipe' ? plan.transcode.recipe.dnxProfile : null,
        hasCubeLut: !!job.snap.cubeLut,
      });
      if (built.eligible && built.manifest) {
        patch(job.id, { status: 'rendering', pct: 0.02, stage: `Native ${nativeCaps.summary}`, startedAt: performance.now(), error: undefined });
        const nativeRes = await runNativeDesktopSwarmExport(
          built.manifest,
          (pct, stage) => patch(job.id, { pct, stage, etaSec: eta(job, pct) }),
          signal,
        );
        if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
        if (nativeRes?.ok && nativeRes.outputPath) {
          const note = `${nativeRes.summary} · ${nativeRes.passthroughSegments} pass-through / ${nativeRes.renderedSegments} rendered in ${(nativeRes.elapsedMs / 1000).toFixed(1)}s`;
          patch(job.id, {
            status: 'done',
            pct: 1,
            stage: undefined,
            etaSec: undefined,
            finishedAt: performance.now(),
            result: { path: nativeRes.outputPath, name: job.fileName, sizeBytes: nativeRes.sizeBytes, note },
          });
          return;
        }
      }
    }
  } catch (nativeErr: any) {
    if (signal.aborted || nativeErr?.name === 'AbortError') throw nativeErr;
    // Gracefully fall through to Wave 1+2 WebGPU/WebCodecs HyperRender
  }

  // Single-pass hardware direct-encode bypass: if the recipe targets MP4 HEVC/AV1 + AAC and the
  // local GPU WebCodecs encoder supports it directly, skip the slow two-generation H.264 → FFmpeg pass!
  let directCodec: 'h264' | 'h265' | 'av1' | 'vp9' = 'h264';
  let skipTranscode = !plan.transcode;
  if (plan.transcode?.type === 'recipe' && plan.transcode.kind === 'video') {
    const r = plan.transcode.recipe;
    if (r.containerId === 'mp4' && r.audioCodecId === 'aac' && (r.videoCodecId === 'h265' || r.videoCodecId === 'av1')) {
      const supported = await canDirectSinglePassEncode(
        r.videoCodecId,
        r.containerId,
        plan.render.w,
        plan.render.h,
        plan.render.fps,
        plan.render.bitrate,
      );
      if (supported) {
        directCodec = supported.codecId;
        skipTranscode = true;
      }
    }
  }
  const renderShare = skipTranscode ? 1 : 0.6;
  patch(job.id, { status: 'rendering', pct: 0, stage: skipTranscode && directCodec !== 'h264' ? `HyperRender Direct ${directCodec.toUpperCase()}` : 'Rendering', startedAt: performance.now(), error: undefined });
  let capturedTelemetry: HyperRenderRunReport | undefined;
  try {
    // The caption track going into the MPEG-2 as CLOSED captions is left out of the picture
    // (subtitle clips otherwise burn in), so viewers don't see the words twice.
    const cc = job.captions;
    const renderClips = cc ? job.snap.clips.filter((c: any) => !(c?.kind === 'subtitle' && c.trackId === cc.trackId)) : job.snap.clips;
    const master = await renderFabulaToBlob({
      clips: renderClips, mediaPool: job.snap.mediaPool, format: { w: plan.render.w, h: plan.render.h, fps: plan.render.fps },
      palette: job.snap.palette, title: job.fileName, trackSettings: job.snap.trackSettings, cubeLut: job.snap.cubeLut,
      bitrate: plan.render.bitrate, quality: plan.render.quality, exactFps: true, videoCodec: directCodec,
      onTelemetry: (t) => { capturedTelemetry = t; },
      onProgress: (p, stage) => { const pct = p * renderShare; patch(job.id, { pct, stage: stage || 'Rendering', etaSec: eta(job, pct) }); },
      signal,
    });
    if (signal.aborted) throw new DOMException('Canceled', 'AbortError');
    if (!master) throw new Error('The renderer produced nothing (empty timeline or cancelled).');
    let result: RenderJob['result'];
    if (skipTranscode || !plan.transcode) {
      const teleNote = capturedTelemetry
        ? `${capturedTelemetry.effectiveFps} fps (${capturedTelemetry.realtimeMultiplier}× RT)${capturedTelemetry.passthroughFrames + capturedTelemetry.cachedFrames > 0 ? ` · ${capturedTelemetry.passthroughFrames + capturedTelemetry.cachedFrames} instant frames` : ''}`
        : undefined;
      result = { blob: master, url: URL.createObjectURL(master), name: job.fileName, sizeBytes: master.size, note: teleNote };
    } else {
      patch(job.id, { status: 'encoding', stage: 'Encoding' });
      const run = await import('./mpeg2Run');
      const onProgress = (pr: { progress: number; line?: string }) => { const pct = renderShare + (pr.progress || 0) * (1 - renderShare); patch(job.id, { pct, stage: pr.line || 'Encoding', etaSec: eta(job, pct) }); };
      const t = plan.transcode;
      // Captioned MPEG-2: cues come from the frozen snapshot, so they match exactly what was queued.
      let cues: any[] = [];
      if (t.type === 'mpeg2' && job.captions) {
        const { cuesOfTrack } = await import('../../components/Fabula/captions/captionClips');
        cues = cuesOfTrack(job.snap.clips, job.captions.trackId);
      }
      if (t.type === 'mpeg2' && cues.length) {
        const out = await run.deliverMpeg2Captioned(master, job.fileName.replace(/\.[^.]+$/, ''), t.presetId, { fps: t.fps },
          { cues, channel: job.captions!.channel, maxRows: job.captions!.maxRows }, onProgress, signal, job.durationSec);
        const r = out.report;
        const note = r.pass
          ? `${cues.length} closed captions in the video, read back clean (${r.layers.map((l) => l.layer).join(' + ')})`
          : `closed captions read back WITH PROBLEMS: ${r.layers.filter((l) => !l.pass).map((l) => `${l.layer} ${l.missing} missing, ${l.textErrors} text errors, ${Math.max(l.worstStartFrames, l.worstEndFrames)} frames off`).join('; ') || r.warnings[0] || 'see log'}`;
        result = { blob: out.blob, url: out.blob ? URL.createObjectURL(out.blob) : undefined, path: out.outputPath, name: out.name, sizeBytes: out.sizeBytes, note };
      } else {
      const out = t.type === 'mpeg2'
        ? await run.deliverWithArgs(master, job.fileName, (_e, i, o) => buildMpeg2Args(i, o, t.presetId, { fps: t.fps }), onProgress, signal, job.durationSec, 'Encoding MPEG-2')
        : await run.deliverWithArgs(master, job.fileName, (enc, i, o) => buildFfmpegArgs(i, { ...t.recipe, hwAccel: enc.length ? 'auto' : 'none' }, o, t.kind, enc.length ? enc : undefined), onProgress, signal, job.durationSec);
      result = { blob: out.blob, url: out.blob ? URL.createObjectURL(out.blob) : undefined, path: out.outputPath, name: out.name, sizeBytes: out.sizeBytes };
      }
    }
    patch(job.id, { status: 'done', pct: 1, stage: undefined, etaSec: undefined, finishedAt: performance.now(), result, telemetry: capturedTelemetry });
    if (state.autoDownload && result?.blob) download(result.blob, result.name);
  } catch (e: any) {
    const canceled = signal.aborted || e?.name === 'AbortError';
    const user = (job as any)._cancel; delete (job as any)._cancel;
    patch(job.id, canceled
      ? { status: user ? 'canceled' : 'queued', pct: 0, stage: undefined, etaSec: undefined }
      : { status: 'error', error: String(e?.message || e).slice(0, 240), stage: undefined, etaSec: undefined });
  }
}
