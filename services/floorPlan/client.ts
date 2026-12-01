/**
 * Browser side of the Floor Plan Builder's model stack.
 *
 * Lanes, tried in the planner's chosen order with automatic fallback:
 *   RULES  — agent.ts parser, instant and offline (on-site with no signal).
 *   LOCAL  — the user's own GPU: desktop-app LLM for the agent (services/ai/localLane.ts) and the Plajah GPU
 *            sidecar / Tela Diffusion runtime for decor renders. Nothing leaves the machine.
 *   CLOUD  — Gemini through /api/floor-plan (key on the server).
 * Every lane's output goes through sanitizeOps / sanitizeVision before it touches the plan.
 */
import { agentSystemPrompt, agentUserPrompt, parseAgentJson, parseCommand, type AgentTurn, type PlanOp } from './agent';
import { pickKeyframes, sharpness, type VisionResult } from './capture';
import { decorEditPrompt, decorPrompt, type DecorTurn } from './decor';
import type { FloorPlan } from './model';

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
 * AI vision runs on the cloud lane: the desktop LLM bridge (windowsBridgeService.nativeLlmChat) is text-only today.
 * Offline / private capture uses the trace and photo-rectification tools (capture.ts roomFromTrace), no model.
 */
export async function analyzeVenue(imgs: Img[], opts: { source?: 'PHOTOS' | 'VIDEO'; hint?: string } = {}): Promise<VisionResult & { lane: Lane }> {
  // The server already sanitises (capture.ts sanitizeVision); rooms arrive validated and clamped.
  const r = await api<VisionResult>('analyze', { images: imgs, hint: opts.hint, source: opts.source });
  return { ...r, lane: 'CLOUD' };
}

// ── Decor renders ──────────────────────────────────────────────────────────────────────────────────────────

export interface Render { id: string; img?: Img; url?: string; prompt: string; ask: string; lane: Lane; at: number; model?: string }

export async function renderDecor(plan: FloorPlan, ask: string, opts: { reference?: Img; history?: Render[]; prefer?: Lane; view?: 'WIDE' | 'TABLESCAPE' | 'FOCAL' | 'ENTRANCE' } = {}): Promise<Render> {
  const prev = opts.history?.[opts.history.length - 1];
  const editing = !!prev?.img && !!opts.history?.length;
  const prompt = editing ? decorEditPrompt(plan, ask) : decorPrompt(plan, ask, { view: opts.view, withReference: !!opts.reference });
  const id = `r_${Date.now().toString(36)}`;
  const order: Lane[] = opts.prefer === 'LOCAL' ? ['LOCAL', 'CLOUD'] : ['CLOUD', 'LOCAL'];
  let lastErr = '';
  for (const lane of order) {
    try {
      if (lane === 'LOCAL') {
        // img2img from the previous render (edit) or the 3D snapshot (first render); strength keeps the layout.
        const src = editing ? prev!.img! : opts.reference;
        const body = { prompt, negativePrompt: 'people, text, watermark, distorted furniture, extra tables, warped perspective', width: 1024, height: 640, steps: 6, modelId: 'auto', ...(src ? { sourceImage: imgUrl(src), strength: editing ? 0.45 : 0.62 } : {}) };
        for (const ep of ['http://127.0.0.1:51122/generate', '/api/local-ai/generate']) {
          try {
            const r = await fetch(ep, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const j = await r.json();
            if (j?.success && j.mediaUrl) return { id, url: j.mediaUrl, prompt, ask, lane, at: Date.now(), model: j.model || 'local' };
            lastErr = j?.error || 'Local generator returned nothing.';
          } catch (e: any) { lastErr = e?.message || 'Local generator not running.'; }
        }
        continue;
      }
      const history: DecorTurn[] = (opts.history || []).slice(-2).flatMap(h => [{ role: 'user' as const, text: h.ask }, ...(h.img ? [{ role: 'model' as const, text: 'Render', image: h.img }] : [])]);
      const r = await api<{ image: Img; model: string }>('decorate', { prompt, reference: editing ? undefined : opts.reference, history: editing ? history : [] });
      return { id, img: r.image, prompt, ask, lane, at: Date.now(), model: r.model };
    } catch (e: any) { lastErr = e?.message || String(e); }
  }
  throw new Error(`Couldn't render (${lastErr}). Start the Plajah desktop GPU runtime for local renders, or sign in for cloud renders.`);
}
