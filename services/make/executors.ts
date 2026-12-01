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
import { editOp } from './editOp';
import { makeMusic, musicEngine } from './musicExec';
import { deviceVoiceReady } from './voice';

/** What this PC can make right now. Web (no desktop engine) = nothing local. */
export async function detectCaps(): Promise<LocalCaps> {
  try {
    const [eng, llm, music, asr] = await Promise.all([getLocalEngineStatus(), localStatus(), musicEngine(), deviceVoiceReady()]);
    // Music (Chora's engines) and on-device speech-to-text don't need the desktop image engine.
    if (!eng.online || eng.backend !== 'plajah_native') return { ...NO_LOCAL, planner: llm.available, music: !!music, asr };
    const m = eng.models;
    return {
      image: m.flux || m.flux3Klein || m.sdxl,
      edit: m.supirDetail || m.icLight,
      video: m.wanVideo || m.ltxVideo,
      voice: m.kokoro,
      music: !!music,
      planner: llm.available,
      asr: asr || m.whisper,
    };
  } catch { return NO_LOCAL; }
}

/** Planner lane: the on-device model when the desktop app has one, else Plajah's server planner (signed in),
 *  else none (planRequest then uses the built-in rule planner). */
export async function devicePlanner(): Promise<{ fn: PlannerLane; kind: 'device' | 'cloud' } | undefined> {
  const s = await localStatus().catch(() => null);
  if (s?.available) return { fn: createLocalLane({}) as unknown as PlannerLane, kind: 'device' };
  if (!auth.currentUser || auth.currentUser.isAnonymous) return undefined;
  return { fn: serverPlanner, kind: 'cloud' };
}

/** POST /api/make/plan (routes/make.ts). Only the request + room travel; the server writes the system prompt. */
const serverPlanner: PlannerLane = async (_system, user) => {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) throw new Error('signed out');
  const base = (import.meta as any).env?.VITE_APP_URL ?? window.location.origin;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 15000);
  try {
    const res = await fetch(`${base}/api/make/plan`, {
      method: 'POST', signal: ac.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ user }),
    });
    if (!res.ok) throw new Error(`planner ${res.status}`);
    return String((await res.json()).text || '');
  } finally { clearTimeout(t); }
};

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

type StudioOp = 'cinema_generate' | 'detail_enhance' | 'relight_scene' | 'cinema_motion';

function studioOp(step: MakeStep): StudioOp | null {
  if (step.kind === 'image') return 'cinema_generate';
  if (step.kind === 'video') return 'cinema_motion';
  if (step.kind === 'edit') { const e = editOp(step); return e === 'upscale' ? 'detail_enhance' : e === 'relight' ? 'relight_scene' : null; }
  return null;
}

/** The desktop still compiler has no 3:4; 4:5 is the nearest portrait frame it knows. */
const localAspect = (a?: string) => (a === '3:4' ? '4:5' : a);

export const desktopExecutor: Executors['local'] = async (step, input, ctx, signal) => {
  if (step.kind === 'music') return makeMusic(step, ctx, signal);
  const op = studioOp(step);
  if (!op) throw new Error(step.kind === 'edit' ? 'This PC can upscale and relight. Variations and expand run on Plajah Cloud: switch to Auto or Cloud.' : `This PC can't make ${step.kind} yet.`);
  const source = input?.url ?? (step.kind === 'video' || step.kind === 'edit' ? ctx.refImageUrl : undefined);
  // Without a source the engine quietly makes a still instead; say so rather than mislabel the result.
  if (op !== 'cinema_generate' && !source) throw new Error(step.kind === 'video' ? 'This PC animates a still: make or pick a frame first, or switch to Cloud.' : 'Pick the image to edit first.');
  const outs: StepOutput[] = [];
  const runs = op === 'cinema_generate' ? (step.count ?? 1) : 1;
  for (let i = 0; i < runs; i++) {
    if (signal?.aborted) throw new Error('Stopped.');
    const r = await executeCreativeStudioTask({
      op, prompt: step.prompt || step.label, aspect: localAspect(step.aspect), sourceImageUrl: source,
      scaleFactor: op === 'detail_enhance' ? (/\b4x\b|4×/i.test(`${step.label} ${step.prompt}`) ? 4 : 2) : undefined,
      cameraMovement: step.move, durationSec: step.kind === 'video' ? ((step.seconds ?? 5) <= 3 ? 3 : 5) : undefined,
    });
    if (r.error || !r.outputUrls.length) throw new Error(r.error || 'The PC returned nothing.');
    outs.push(...r.outputUrls.map(url => ({ url, mime: mimeOf(url, step.kind === 'video' ? 'video/mp4' : 'image/png'), width: r.width, height: r.height })));
  }
  return outs;
};

/** data: URLs carry their own type; otherwise trust the step kind. */
const mimeOf = (url: string, fallback: string) => url.match(/^data:([^;,]+)/)?.[1] ?? fallback;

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
