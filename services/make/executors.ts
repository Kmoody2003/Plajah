// services/make/executors.ts — the real executors: this PC (desktop GPU engine) and Plajah Cloud.
// Browser-only module (imports the gen-cloud client and the desktop bridge); tests use fakes instead.

import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, storage } from '../firebase';
import { genCloud, failed, type JobView } from '../genCloud/client';
import { getLocalEngineStatus } from '../localAi/localEngineDiscovery';
import { executeCreativeStudioTask } from '../localAi/creativeStudioBridge';
import { localStatus, createLocalLane } from '../ai/localLane';
import { cloudAspect } from './route';
import type { Executors, StepOutput } from './runner';
import type { PlannerLane } from './planner';
import { NO_LOCAL, type LocalCaps, type MakeOutput, type MakeStep } from './types';

/** What this PC can make right now. Web (no desktop engine) = nothing local. */
export async function detectCaps(): Promise<LocalCaps> {
  try {
    const [eng, llm] = await Promise.all([getLocalEngineStatus(), localStatus()]);
    if (!eng.online || eng.backend !== 'plajah_native') return { ...NO_LOCAL, planner: llm.available };
    const m = eng.models;
    return {
      image: m.flux || m.flux3Klein || m.sdxl,
      edit: m.supirDetail || m.icLight,
      video: m.wanVideo || m.ltxVideo,
      voice: m.kokoro,
      music: false, // Chora supplies its own music executor (room-level)
      planner: llm.available,
      asr: m.whisper,
    };
  } catch { return NO_LOCAL; }
}

/** The on-device planner lane, when the desktop model is present. */
export async function devicePlanner(): Promise<{ fn: PlannerLane; kind: 'device' } | undefined> {
  const s = await localStatus().catch(() => null);
  if (!s?.available) return undefined;
  return { fn: createLocalLane({}) as unknown as PlannerLane, kind: 'device' };
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('Stopped.')); }, { once: true });
});

async function waitJob(job: JobView, signal?: AbortSignal): Promise<JobView> {
  let j = job;
  for (let i = 0; i < 400 && (j.status === 'queued' || j.status === 'running'); i++) {
    await sleep(i < 10 ? 1500 : 4000, signal);
    const r = await genCloud.job(j.id);
    if (!failed(r)) j = r.job;
  }
  return j;
}

export const cloudExecutor: Executors['cloud'] = async (step, input, ctx, signal) => {
  const r = await genCloud.submit({
    engine: step.engine!, prompt: step.prompt || step.label, count: step.count, seconds: step.seconds,
    resolution: step.resolution, aspect: cloudAspect(step.aspect), imageUrl: input?.url ?? (step.kind === 'video' || step.kind === 'edit' ? ctx.refImageUrl : undefined),
    text: step.kind === 'voice' ? step.prompt : undefined,
  });
  if (failed(r)) throw new Error(r.error);
  const j = await waitJob(r.job, signal);
  if (j.status !== 'succeeded') throw new Error(j.error || 'The cloud job failed. Nothing was charged.');
  return { outputs: j.outputs.map(o => ({ url: o.url, mime: o.mime, width: o.width, height: o.height, seconds: o.seconds })), credits: j.credits };
};

function studioOp(step: MakeStep): 'cinema_generate' | 'detail_enhance' | 'cinema_motion' | null {
  if (step.kind === 'image') return 'cinema_generate';
  if (step.kind === 'edit') return 'detail_enhance';
  if (step.kind === 'video') return 'cinema_motion';
  return null;
}

export const desktopExecutor: Executors['local'] = async (step, input, ctx) => {
  const op = studioOp(step);
  if (!op) throw new Error(`This PC can't make ${step.kind} yet.`);
  const outs: StepOutput[] = [];
  const runs = op === 'cinema_generate' ? (step.count ?? 1) : 1;
  for (let i = 0; i < runs; i++) {
    const r = await executeCreativeStudioTask({
      op, prompt: step.prompt || step.label, aspect: step.aspect, sourceImageUrl: input?.url ?? (step.kind === 'video' || step.kind === 'edit' ? ctx.refImageUrl : undefined),
      cameraMovement: step.move, durationSec: step.kind === 'video' ? ((step.seconds ?? 5) <= 3 ? 3 : 5) : undefined,
    });
    if (r.error || !r.outputUrls.length) throw new Error(r.error || 'The PC returned nothing.');
    outs.push(...r.outputUrls.map(url => ({ url, mime: step.kind === 'video' ? 'video/mp4' : 'image/png', width: r.width, height: r.height })));
  }
  return outs;
};

/** PC-made results go to the user's own storage before a cloud step uses them (users/{uid}/make/). */
export async function uploadForCloud(o: MakeOutput): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in to send this to Plajah Cloud.');
  const blob = await (await fetch(o.url)).blob();
  const type = blob.type || o.mime || 'image/png';
  const ext = type.includes('jpeg') ? 'jpg' : type.includes('webp') ? 'webp' : type.includes('svg') ? 'svg' : type.includes('mp4') ? 'mp4' : 'png';
  const r = ref(storage, `users/${uid}/make/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
  await uploadBytes(r, blob, { contentType: type });
  return getDownloadURL(r);
}
