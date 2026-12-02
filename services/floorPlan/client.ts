/**
 * Browser side of the Floor Plan Builder's model stack.
 *
 * Lanes, tried in the planner's chosen order with automatic fallback:
 *   RULES  — agent.ts parser, instant and offline (on-site with no signal).
 *   LOCAL  — the user's own GPU: desktop-app LLM for the agent (services/ai/localLane.ts) and the Plajah GPU
 *            sidecar / Tela Diffusion runtime for decor renders. Nothing leaves the machine.
 *   CLOUD  — Gemini through /api/floor-plan for text/vision; GenCloud (credits, tiers, Stripe packs) for renders.
 * Every lane's output goes through sanitizeOps / sanitizeVision before it touches the plan.
 */
import { agentSystemPrompt, agentUserPrompt, parseAgentJson, parseCommand, type AgentTurn, type PlanOp } from './agent';
import { pickKeyframes, sanitizeVision, sharpness, VISION_SYSTEM, type VisionResult } from './capture';
import { decorEditPrompt, decorPrompt } from './decor';
import type { FloorPlan } from './model';
import { planFingerprintOf } from './integrity';

export type Lane = 'RULES' | 'LOCAL' | 'CLOUD';
export interface Img { mimeType: string; data: string }

async function idToken(): Promise<string | null> {
  try { const { auth } = await import('../firebase'); return (await auth.currentUser?.getIdToken()) || null; } catch { return null; }
}

async function api<T>(path: string, body: unknown): Promise<T> {
  const token = await idToken();
  if (!token) throw new Error('Sign in to use the cloud model (the offline editor still works).');
  const r = await fetch(`/api/floor-plan/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status}).`);
  return j as T;
}

export async function localModelReady(): Promise<boolean> {
  try { const { localStatus } = await import('../ai/localLane'); return (await localStatus()).available; } catch { return false; }
}

// ── Agent ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface AgentAnswer { reply: string; ops: PlanOp[]; lane: Lane; costUsd?: number | null }

/**
 * RULES first when they understand the message (free + instant), otherwise the preferred model lane, falling
 * back to the other model lane, then to a helpful "couldn't parse" from rules.
 */
export async function askAgent(plan: FloorPlan, history: AgentTurn[], message: string, prefer: Lane = 'CLOUD'): Promise<AgentAnswer> {
  const quick = parseCommand(message, plan);
  if (quick && (prefer === 'RULES' || isSimple(message))) return { ...quick, lane: 'RULES' };
  const order: Lane[] = prefer === 'LOCAL' ? ['LOCAL', 'CLOUD'] : prefer === 'CLOUD' ? ['CLOUD', 'LOCAL'] : [];
  let lastErr = '';
  for (const lane of order) {
    try {
      if (lane === 'LOCAL') {
        if (!(await localModelReady())) { lastErr = 'No on-device model is installed.'; continue; }
        const { createLocalLane } = await import('../ai/localLane');
        const text = await createLocalLane()(agentSystemPrompt(), agentUserPrompt(plan, history, message), 1200);
        return { ...parseAgentJson(text), lane };
      }
      const r = await api<{ reply: string; ops: PlanOp[]; usage?: { costUsd: number | null } }>('agent', { plan: slim(plan), history: history.slice(-10), message });
      return { reply: r.reply, ops: r.ops, lane, costUsd: r.usage?.costUsd };
    } catch (e: any) { lastErr = e?.message || String(e); }
  }
  if (quick) return { ...quick, lane: 'RULES' };
  return { reply: `I couldn't reach a model (${lastErr || 'offline'}). Offline I understand things like "180 guests", "72 inch rounds", "add a photo booth", "blush linens floor length", "move the bar near the entrance".`, ops: [], lane: 'RULES' };
}

/** Short imperative commands the rule parser handles exactly as well as a model. */
function isSimple(m: string) { return m.length < 90 && !/\b(why|how|should|suggest|recommend|idea|better|think|what if|best)\b/i.test(m); }

/** Drop attachments/review ids before sending a plan to a model. */
function slim(plan: FloorPlan): FloorPlan { const { attachments: _a, reviewRoomId: _r, ...rest } = plan; return rest as FloorPlan; }

// ── Capture ────────────────────────────────────────────────────────────────────────────────────────────────

/** Downscale to ≤ maxPx on the long edge and re-encode as JPEG (keeps uploads ≤ ~1 MB). */
export async function fileToImg(file: Blob, maxPx = 1600, quality = 0.86): Promise<Img> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return canvasToImg(c, quality);
}

export function canvasToImg(c: HTMLCanvasElement, quality = 0.86): Img {
  const url = c.toDataURL('image/jpeg', quality);
  return { mimeType: 'image/jpeg', data: url.split(',')[1] };
}

export const imgUrl = (i: Img) => `data:${i.mimeType};base64,${i.data}`;

/** Sample a walkthrough video every `every` seconds, score sharpness, keep the sharpest frame per segment. */
export async function videoKeyframes(file: Blob, n = 8, every = 0.5, onProgress?: (p: number) => void): Promise<Img[]> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video'); v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error('This video format cannot be read in the browser. Try MP4 (H.264).')); });
    const dur = Math.min(v.duration || 0, 600);
    const small = document.createElement('canvas'); small.width = 160; small.height = Math.round(160 * (v.videoHeight / Math.max(1, v.videoWidth)));
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    const seek = (t: number) => new Promise<void>(ok => { v.onseeked = () => ok(); v.currentTime = t; });
    const scores: { t: number; score: number }[] = [];
    for (let t = 0; t < dur; t += every) {
      await seek(t);
      sctx.drawImage(v, 0, 0, small.width, small.height);
      const d = sctx.getImageData(0, 0, small.width, small.height);
      scores.push({ t, score: sharpness(d.data, small.width, small.height) });
      onProgress?.(t / dur);
    }
    const out: Img[] = [];
    const big = document.createElement('canvas'); const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    big.width = Math.round(v.videoWidth * k); big.height = Math.round(v.videoHeight * k);
    for (const t of pickKeyframes(scores, n)) { await seek(t); big.getContext('2d')!.drawImage(v, 0, 0, big.width, big.height); out.push(canvasToImg(big)); }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Venue photos → rooms. Local first: the desktop app's Gemma 4 vision model (services/windowsBridgeService
 * nativeLlmLook — one picture per look, projector + model downloadable from the app) reads up to three photos on the
 * user's GPU and nothing leaves the PC; the most confident room wins. Falls back to the cloud (Gemini vision via
 * /api/floor-plan/analyze). Both answers go through sanitizeVision.
 */
export async function analyzeVenue(imgs: Img[], opts: { source?: 'PHOTOS' | 'VIDEO'; hint?: string; prefer?: Lane } = {}): Promise<VisionResult & { lane: Lane; model?: string }> {
  const source = opts.source === 'VIDEO' ? 'VIDEO' : 'AI_VISION';
  let localErr = '';
  if (opts.prefer !== 'CLOUD') {
    try {
      const { getNativeLlmStatus, nativeLlmLook, isWindowsApp } = await import('../windowsBridgeService');
      if (!isWindowsApp()) throw new Error('On-device vision runs in the Plajah desktop app.');
      const st = await getNativeLlmStatus();
      if (!st.vision) throw new Error('The Gemma 4 vision model is not installed yet (download it from the desktop app\'s AI settings).');
      let best: (VisionResult & { model: string }) | null = null;
      for (const img of imgs.slice(0, 3)) {
        const head = `${opts.hint ? `Planner notes: ${opts.hint}\n` : ''}This is one ${opts.source === 'VIDEO' ? 'keyframe of a walkthrough video' : 'photo'} of the venue.`;
        const r = await nativeLlmLook(imgUrl(img), `${VISION_SYSTEM}\n\n${head}`, { prefill: '{', maxTokens: 1600 });
        if (!r.success) { localErr = r.error || 'The on-device model could not answer.'; continue; }
        const text = r.text.trim().startsWith('{') ? r.text : `{${r.text}`;
        const parsed = sanitizeVision(JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || '{}'), source);
        const conf = parsed.rooms[0]?.source?.confidence ?? 0;
        if (parsed.rooms.length && conf > (best?.rooms[0]?.source?.confidence ?? -1)) best = { ...parsed, model: r.model };
      }
      if (best) return { ...best, lane: 'LOCAL' };
      localErr ||= 'The on-device model returned no room.';
    } catch (e: any) { localErr = e?.message || String(e); }
    if (opts.prefer === 'LOCAL') throw new Error(`${localErr} Switch to Cloud, or use the trace / CAD import tools.`);
  }
  // The server already sanitises (capture.ts sanitizeVision); rooms arrive validated and clamped.
  const r = await api<VisionResult & { usage?: { model?: string } }>('analyze', { images: imgs, hint: opts.hint, source: opts.source });
  return { ...r, lane: 'CLOUD', model: r.usage?.model };
}

// ── Decor renders ──────────────────────────────────────────────────────────────────────────────────────────
//
// CLOUD renders run through GenCloud (services/genCloud): Plajah engines on Plajah's provider accounts, paid in the
// user's credits (Plajah+ monthly allowance + Stripe credit packs), held on submit and charged only on success,
// moderated and labelled AI-generated. With a reference (the to-scale 3D snapshot, or the previous render for a
// follow-up edit) we use the instruction-editing engine so the layout is kept; without one, text-to-image.
// GenCloud only accepts reference images already in Plajah storage, so the snapshot is uploaded first.
// LOCAL renders stay free on the user's GPU (sidecar img2img).

export const DECOR_EDIT_ENGINE = 'edit-image';
export const DECOR_T2I_ENGINE = 'pro-image';
export const decorEngineFor = (hasReference: boolean) => (hasReference ? DECOR_EDIT_ENGINE : DECOR_T2I_ENGINE);

export interface Render { id: string; img?: Img; url?: string; prompt: string; ask: string; lane: Lane; at: number; model?: string; engine?: string; credits?: number; planFingerprint?: string }

/** A GenCloud refusal the UI can act on (out of credits → packs; lane locked → upgrade). */
export class RenderBlocked extends Error {
  constructor(message: string, public code?: string, public upgradeTo?: string) { super(message); }
}

async function uploadReference(planId: string, img: Img): Promise<string> {
  const { uploadPlanFile } = await import('./reviewService');
  const blob = await (await fetch(imgUrl(img))).blob();
  return (await uploadPlanFile(planId, blob, `render_ref_${Date.now()}.jpg`, 'RENDER')).url;
}

async function genCloudRender(engine: string, prompt: string, imageUrl: string | undefined, onStatus?: (s: string) => void) {
  const { genCloud, failed } = await import('../genCloud/client');
  const sub = await genCloud.submit({ engine, prompt, aspect: '16:9', count: 1, ...(imageUrl ? { imageUrl } : {}) });
  if (failed(sub)) throw new RenderBlocked(sub.error, sub.code, sub.upgradeTo);
  let job = sub.job;
  for (let i = 0; i < 120 && (job.status === 'queued' || job.status === 'running'); i++) {
    onStatus?.(job.status === 'queued' ? 'Queued…' : 'Rendering…');
    await new Promise(r => setTimeout(r, 2000));
    const j = await genCloud.job(job.id);
    if (!failed(j)) job = j.job;
  }
  if (job.status !== 'succeeded' || !job.outputs[0]?.url) throw new Error(job.error || 'The render did not finish (no credits were charged).');
  return { url: job.outputs[0].url, credits: job.credits, engine: job.engine };
}

export async function renderDecor(plan: FloorPlan, ask: string, opts: { reference?: Img; history?: Render[]; prefer?: Lane; view?: 'WIDE' | 'TABLESCAPE' | 'FOCAL' | 'ENTRANCE'; onStatus?: (s: string) => void } = {}): Promise<Render> {
  // Every render is stamped with the plan it was made from, so a client never approves a picture of an older layout.
  const planFingerprint = planFingerprintOf(plan);
  const prev = opts.history?.[opts.history.length - 1];
  const editing = !!prev && !!(prev.img || prev.url);
  const prompt = editing ? decorEditPrompt(plan, ask) : decorPrompt(plan, ask, { view: opts.view, withReference: !!opts.reference });
  const id = `r_${Date.now().toString(36)}`;
  const order: Lane[] = opts.prefer === 'LOCAL' ? ['LOCAL', 'CLOUD'] : ['CLOUD', 'LOCAL'];
  let lastErr = '';
  for (const lane of order) {
    try {
      if (lane === 'LOCAL') {
        // img2img from the previous render (edit) or the 3D snapshot (first render); strength keeps the layout.
        const src = editing ? (prev!.img ? imgUrl(prev!.img) : prev!.url) : opts.reference ? imgUrl(opts.reference) : undefined;
        const body = { prompt, negativePrompt: 'people, text, watermark, distorted furniture, extra tables, warped perspective', width: 1024, height: 640, steps: 6, modelId: 'auto', ...(src ? { sourceImage: src, strength: editing ? 0.45 : 0.62 } : {}) };
        for (const ep of ['http://127.0.0.1:51122/generate', '/api/local-ai/generate']) {
          try {
            const r = await fetch(ep, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const j = await r.json();
            if (j?.success && j.mediaUrl) return { id, url: j.mediaUrl, prompt, ask, lane, at: Date.now(), model: j.model || 'local', credits: 0, planFingerprint };
            lastErr = j?.error || 'Local generator returned nothing.';
          } catch (e: any) { lastErr = e?.message || 'Local generator not running.'; }
        }
        continue;
      }
      opts.onStatus?.('Preparing…');
      const refUrl = editing ? (prev!.url && /^https:\/\/(firebasestorage|storage)\.googleapis\.com\//.test(prev!.url) ? prev!.url : prev!.img ? await uploadReference(plan.id, prev!.img) : undefined)
        : opts.reference ? await uploadReference(plan.id, opts.reference) : undefined;
      const r = await genCloudRender(decorEngineFor(!!refUrl), prompt, refUrl, opts.onStatus);
      return { id, url: r.url, prompt, ask, lane, at: Date.now(), engine: r.engine, credits: r.credits, planFingerprint };
    } catch (e: any) {
      if (e instanceof RenderBlocked && opts.prefer !== 'CLOUD') { lastErr = e.message; continue; }
      if (e instanceof RenderBlocked) throw e;
      lastErr = e?.message || String(e);
    }
  }
  throw new Error(`Couldn't render (${lastErr}). Start the Plajah desktop GPU runtime for free local renders, or sign in for cloud renders.`)
}
