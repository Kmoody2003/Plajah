/**
 * services/forge/forgeRunner.ts — Unified hybrid execution engine for Plajah Forge.
 * Routes cleanly to:
 *  - Local Plajah Native GPU Sidecar / DirectML / TensorRT (`executeCreativeStudioTask`, 0 credits)
 *  - Plajah Cloud `/api/gen-cloud` (`genCloud.submit` + `genCloud.job`, Plajah+ subscription credits)
 *  - Tela Generative Inpaint / Outpaint (`executeGenerativeInpaint` / `executeGenerativeOutpaint`)
 * Every finished run is stored into the shared Make history so Photos › Made and embedded room docks stay in sync.
 */
import type { MakeOutput, MakeRun, MakeSource } from '../make/types';
import { genCloud, failed, type JobView } from '../genCloud/client';
import { uploadForCloud } from '../make/executors';
import { cloudAspect } from '../make/route';
import { executeCreativeStudioTask } from '../localAi/creativeStudioBridge';
import { savePaiGeneration } from '../localAi/paiGenerationHistory';
import type { Resolution } from '../genCloud/types';
import type { ForgeModel } from './forgeCatalog';
import { appMakeEngine } from '../../components/make/appMake';

export interface ForgeRunRequest {
  model: ForgeModel;
  prompt: string;
  aspect?: '1:1' | '4:5' | '16:9' | '9:16' | '3:4' | '4:3';
  count?: number;
  seconds?: number;
  resolution?: Resolution;
  sourceImageUrl?: string;
  loraId?: string;
  loraWeight?: number;
  scaleFactor?: 2 | 4;
  creativity?: number; // 0..100
  resemblance?: number; // 0..100
  sourceRoom?: MakeSource;
  parentRunId?: string;
  title?: string;
}

export interface ForgeProgress {
  phase: 'preparing' | 'uploading_ref' | 'queued' | 'running' | 'saving';
  percent: number;
  label: string;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('Cancelled.')); }, { once: true });
  });

async function pollCloudJob(job: JobView, onProgress?: (p: ForgeProgress) => void, signal?: AbortSignal): Promise<JobView> {
  let cur = job;
  for (let i = 0; i < 360 && (cur.status === 'queued' || cur.status === 'running'); i++) {
    onProgress?.({
      phase: cur.status === 'queued' ? 'queued' : 'running',
      percent: Math.min(92, 18 + i * 4),
      label: cur.status === 'queued' ? 'Waiting for Plajah Cloud worker…' : 'Forging on Plajah Cloud…',
    });
    await sleep(i < 10 ? 1500 : 3500, signal);
    const res = await genCloud.job(cur.id);
    if (!failed(res)) cur = res.job;
  }
  return cur;
}

/** Upload a data:/blob: reference image to Firebase Storage when sending it to Plajah Cloud. */
async function ensureCloudRefUrl(url?: string, onProgress?: (p: ForgeProgress) => void): Promise<string | undefined> {
  if (!url) return undefined;
  if (/^https:\/\/[^/]*(firebasestorage|storage)\.googleapis\.com\//i.test(url)) return url;
  onProgress?.({ phase: 'uploading_ref', percent: 12, label: 'Uploading reference to Plajah storage…' });
  return uploadForCloud({ stepId: 'ref', url, mime: 'image/png', where: 'local', picked: true });
}

/** Run a Forge creation on either This PC (Local GPU) or Plajah Cloud, saving directly into shared Make history. */
export async function executeForgeRun(
  req: ForgeRunRequest,
  onProgress?: (p: ForgeProgress) => void,
  signal?: AbortSignal,
): Promise<MakeRun> {
  const engine = appMakeEngine();
  const runId = engine.newId();
  const title = (req.title || req.prompt || req.model.name).trim().slice(0, 64);
  const stepId = `forge_${req.model.backendId}`;
  const outputs: MakeOutput[] = [];
  let creditsSpent = 0;

  if (req.model.runtime === 'local') {
    onProgress?.({ phase: 'preparing', percent: 10, label: `Starting ${req.model.name} on This PC (Free)…` });

    if (req.model.modality === 'audio') {
      const url = await runLocalVoice(req.prompt, req.model.backendId, signal);
      outputs.push({ stepId, url, mime: 'audio/wav', where: 'local', picked: true });
    } else {
      const op =
        req.model.modality === 'upscale'
          ? 'detail_enhance'
          : req.model.modality === 'video'
          ? 'cinema_motion'
          : req.model.backendId === 'ic_light_fc'
          ? 'relight_scene'
          : 'cinema_generate';

      if (op !== 'cinema_generate' && !req.sourceImageUrl) {
        throw new Error(`${req.model.name} needs a source image first — pick an image from your creations or upload one.`);
      }

      const runs = op === 'cinema_generate' ? Math.max(1, Math.min(4, req.count ?? 1)) : 1;
      for (let i = 0; i < runs; i++) {
        if (signal?.aborted) throw new Error('Cancelled.');
        const res = await executeCreativeStudioTask(
          {
            op,
            prompt: req.prompt,
            modelId: req.model.backendId,
            loraId: req.loraId,
            loraWeight: req.loraWeight,
            aspect: req.aspect === '3:4' ? '4:5' : req.aspect,
            sourceImageUrl: req.sourceImageUrl,
            scaleFactor: req.scaleFactor ?? 4,
            hallucinationLevel: req.creativity ?? 35,
            resemblance: req.resemblance ?? 65,
            durationSec: req.seconds && req.seconds <= 3 ? 3 : 5,
          },
          (p) =>
            onProgress?.({
              phase: 'running',
              percent: Math.round(((i + p.percent / 100) / runs) * 90),
              label: `This PC (${req.model.name}) · ${i + 1}/${runs} · ${p.percent}%`,
            }),
        );
        if (res.error || !res.outputUrls.length) {
          throw new Error(res.error || 'Local GPU engine is offline. Start Plajah Desktop GPU engine or switch to Cloud.');
        }
        for (const outUrl of res.outputUrls) {
          const mime = outUrl.match(/^data:([^;,]+)/)?.[1] ?? (req.model.modality === 'video' ? 'video/mp4' : 'image/png');
          outputs.push({
            stepId,
            url: outUrl,
            mime,
            width: res.width,
            height: res.height,
            where: 'local',
            picked: true,
          });
          if (mime.startsWith('image/')) {
            void savePaiGeneration({
              url: outUrl,
              jxlUrl: res.jxlUrl,
              thumbUrl: res.thumbUrl,
              prompt: req.prompt,
              modelId: req.model.backendId,
              modelName: req.model.name,
              aspect: req.aspect,
              width: res.width || 1024,
              height: res.height || 1024,
              seed: res.seed,
              sourceImageUrl: req.sourceImageUrl,
              op,
              durationMs: res.durationMs,
              hardware: res.hardwareBackend,
            }).catch(() => {});
          }
        }
      }
    }
  } else {
    // Cloud execution via /api/gen-cloud (fal.ai & Plajah partner routes against user's Plajah+ credits)
    if (req.model.needsSourceImage && !req.sourceImageUrl) {
      throw new Error(`${req.model.name} needs a reference image first — select a creation or attach an image.`);
    }
    const cloudRef = await ensureCloudRefUrl(req.sourceImageUrl, onProgress);
    onProgress?.({ phase: 'queued', percent: 15, label: `Submitting to ${req.model.name}…` });

    const submitted = await genCloud.submit({
      engine: req.model.backendId,
      prompt: req.prompt,
      aspect: cloudAspect(req.aspect),
      count: req.model.modality === 'image' ? Math.max(1, Math.min(4, req.count ?? 1)) : undefined,
      seconds: req.model.modality === 'video' ? req.seconds ?? req.model.durations?.[0] ?? 4 : undefined,
      resolution: req.model.modality === 'video' ? req.resolution ?? req.model.resolutions?.[0] : undefined,
      imageUrl: cloudRef,
      text: req.model.modality === 'audio' ? req.prompt : undefined,
    });
    if (failed(submitted)) throw new Error(submitted.error);

    const finished = await pollCloudJob(submitted.job, onProgress, signal);
    if (finished.status !== 'succeeded') {
      throw new Error(finished.error || 'Cloud job failed. Credits were automatically released.');
    }
    creditsSpent = finished.credits;
    for (const o of finished.outputs) {
      outputs.push({
        stepId,
        url: o.url,
        mime: o.mime,
        width: o.width,
        height: o.height,
        seconds: o.seconds,
        where: 'cloud',
        picked: true,
      });
    }
  }

  onProgress?.({ phase: 'saving', percent: 96, label: 'Saving to Plajah Forge history…' });
  const run: MakeRun = {
    id: runId,
    title,
    prompt: req.prompt,
    source: req.sourceRoom || 'photos',
    parentRunId: req.parentRunId,
    createdAt: Date.now(),
    plan: {
      summary: `${req.model.name} (${req.model.runtime === 'local' ? 'This PC · Free' : 'Plajah Cloud'})`,
      steps: [
        {
          id: stepId,
          kind: req.model.modality === 'upscale' ? 'edit' : req.model.modality === 'audio' ? 'voice' : req.model.modality === 'video' ? 'video' : 'image',
          label: req.model.name,
          prompt: req.prompt,
          aspect: req.aspect,
          count: req.count,
          seconds: req.seconds,
          resolution: req.resolution,
          where: req.model.runtime,
          engine: req.model.runtime === 'cloud' ? (req.model.backendId as any) : undefined,
        },
      ],
    },
    outputs,
    creditsSpent,
  };

  engine.history.put(run);
  return run;
}

/** Save a studio result (Inpaint / Outpaint / Upscale) into shared Make history so it appears in Photos › Made. */
export function recordForgeOutput(opts: {
  title: string;
  prompt: string;
  url: string;
  mime?: string;
  where: 'local' | 'cloud';
  creditsSpent?: number;
  label: string;
  width?: number;
  height?: number;
  parentRunId?: string;
}): MakeRun {
  const engine = appMakeEngine();
  const run: MakeRun = {
    id: engine.newId(),
    title: opts.title.slice(0, 64),
    prompt: opts.prompt,
    source: 'photos',
    parentRunId: opts.parentRunId,
    createdAt: Date.now(),
    plan: {
      summary: opts.label,
      steps: [{ id: 'studio', kind: 'edit', label: opts.label, prompt: opts.prompt, where: opts.where }],
    },
    outputs: [
      {
        stepId: 'studio',
        url: opts.url,
        mime: opts.mime || 'image/png',
        width: opts.width,
        height: opts.height,
        where: opts.where,
        picked: true,
      },
    ],
    creditsSpent: opts.creditsSpent ?? 0,
  };
  engine.history.put(run);
  return run;
}

async function runLocalVoice(text: string, modelId: string, signal?: AbortSignal): Promise<string> {
  const endpoints = ['http://127.0.0.1:51122/voice'];
  if (typeof window !== 'undefined' && window.location?.origin && !window.location.origin.includes('51122')) {
    endpoints.push(`${window.location.origin}/api/local-ai/voice`);
  }
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, modelId }),
      });
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') || '';
      if (ct.startsWith('audio/')) {
        const blob = await res.blob();
        return URL.createObjectURL(blob);
      }
      const data = await res.json().catch(() => null);
      if (data?.audioUrl) return String(data.audioUrl);
    } catch {
      /* try next endpoint */
    }
  }
  throw new Error('Local voice engine (Kokoro / Fish Speech) is offline on this device. Switch to Cloud Voice or start Plajah Desktop.');
}
