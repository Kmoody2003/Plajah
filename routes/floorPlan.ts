/**
 * Floor Plan Builder — cloud lane (Gemini) with the key held on the server.
 *
 *   POST /api/floor-plan/analyze   photos / video keyframes → rooms (vision, JSON)       body ≤ 24 MB
 *   POST /api/floor-plan/agent     plan + conversation + message → { reply, ops }         body ≤ 2 MB
 *   POST /api/floor-plan/decorate  prompt (+ reference snapshot, + prior turns) → image   body ≤ 24 MB
 *   GET  /api/floor-plan/providers which cloud generators this server has (Gemini, fal) + per-hour allowances
 *
 * Decor renders route to fal (FLUX Kontext-style editing keeps the 3D snapshot's layout) or Gemini's image model;
 * the caller may pin one with `provider`, otherwise AUTO prefers fal when FAL_KEY is set. Every answer carries an
 * estimated cost so the UI can show what a run cost, in the same spirit as services/ai/aiLane.ts.
 *
 * The browser's local lane (desktop app on-device model, GPU sidecar) does not come here; this is the cloud half
 * of the same operation language (services/floorPlan/agent.ts) so outputs are validated identically either way.
 * Same gate as routes/veo.ts: Firebase ID token required, anonymous accounts refused, server must hold the key.
 *
 * Mount: app.use('/api/floor-plan', apiLimiter, express.json({ limit: '24mb' }), floorPlanRouter)
 */
import { Router, type Request, type Response } from 'express';
import { verifyIdTokenDetailed, adminConfig } from '../services/firebaseAdminRest';
import { geminiGenerate, geminiKey, laneModel, type GeminiTurn } from '../services/ai/geminiLane';
import { falConfigured, falEditImage, falPricePerImage, falTextToImage } from '../services/ai/falLane';
import { VISION_SYSTEM, sanitizeVision } from '../services/floorPlan/capture';
import { agentSystemPrompt, agentUserPrompt, parseAgentJson, type AgentTurn } from '../services/floorPlan/agent';
import type { FloorPlan } from '../services/floorPlan/model';

export const floorPlanRouter = Router();

/** Image model for decor renders; override per deployment as new models ship. */
const IMAGE_MODEL = () => process.env.FLOORPLAN_IMAGE_MODEL || 'gemini-2.5-flash-image';
const MAX_IMAGES = 8;
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB per image after base64

/**
 * Generation allowance per signed-in user and hour. This is the single hook where subscription / AI plan tiers
 * plug in (look up the caller's plan, return its limits); until then the limits come from env with safe defaults.
 */
type Kind = 'render' | 'analysis' | 'agent';
const LIMITS: Record<Kind, () => number> = {
  render: () => Number(process.env.FLOORPLAN_RENDERS_PER_HOUR) || 40,
  analysis: () => Number(process.env.FLOORPLAN_ANALYSES_PER_HOUR) || 30,
  agent: () => Number(process.env.FLOORPLAN_AGENT_CALLS_PER_HOUR) || 200,
};
const usage = new Map<string, number[]>();
function allowance(uid: string, kind: Kind, consume: boolean): { allowed: boolean; used: number; limit: number } {
  const key = `${uid}:${kind}`, now = Date.now(), limit = LIMITS[kind]();
  const recent = (usage.get(key) || []).filter(t => now - t < 3_600_000);
  const allowed = recent.length < limit;
  if (allowed && consume) recent.push(now);
  usage.set(key, recent);
  return { allowed, used: recent.length, limit };
}

async function gate(req: Request, res: Response, need: 'gemini' | 'any' = 'gemini', kind?: Kind): Promise<{ uid: string } | null> {
  if (!adminConfig.hasCredentials()) { res.status(503).json({ error: 'Server not configured.' }); return null; }
  if (need === 'gemini' ? !geminiKey() : !geminiKey() && !falConfigured()) { res.status(503).json({ error: 'The cloud model is not configured on this server. Use the on-device lane or the offline editor.' }); return null; }
  const h = req.headers.authorization;
  const auth = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
  if (!auth) { res.status(401).json({ error: 'Sign in required.' }); return null; }
  if ((auth as any).isAnonymous) { res.status(403).json({ error: 'A registered account is required for cloud generation.' }); return null; }
  const uid = (auth as any).uid as string;
  if (kind) {
    const a = allowance(uid, kind, true);
    if (!a.allowed) { res.status(429).json({ error: `Hourly limit reached (${a.limit} ${kind === 'render' ? 'renders' : kind === 'analysis' ? 'venue analyses' : 'assistant calls'}). Use the on-device lane or try again later.` }); return null; }
  }
  return { uid };
}

floorPlanRouter.get('/providers', (_req, res) => {
  res.json({
    gemini: !!geminiKey(), fal: falConfigured(),
    renderDefault: falConfigured() ? 'FAL' : geminiKey() ? 'GEMINI' : null,
    falPricePerImage: falPricePerImage(),
    limitsPerHour: { render: LIMITS.render(), analysis: LIMITS.analysis(), agent: LIMITS.agent() },
  });
});

function images(raw: unknown): { mimeType: string; data: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_IMAGES).flatMap((x: any) => {
    const mimeType = String(x?.mimeType || '');
    const data = String(x?.data || '').replace(/^data:[^,]+,/, '');
    return /^image\/(png|jpeg|webp|heic|heif)$/.test(mimeType) && data.length > 100 && data.length <= MAX_IMAGE_B64 ? [{ mimeType, data }] : [];
  });
}

floorPlanRouter.post('/analyze', async (req, res) => {
  const who = await gate(req, res, 'gemini', 'analysis'); if (!who) return;
  const imgs = images(req.body?.images);
  if (!imgs.length) return res.status(400).json({ error: 'Send 1-8 photos (JPEG/PNG/WebP, ≤3 MB each).' });
  const hint = typeof req.body?.hint === 'string' ? req.body.hint.slice(0, 500) : '';
  const fromVideo = req.body?.source === 'VIDEO';
  try {
    const contents: GeminiTurn[] = [{ role: 'user', parts: [
      { text: `${fromVideo ? 'These are keyframes from one walkthrough video, in order.' : 'These are photos of one venue.'}${hint ? ` Planner notes: ${hint}` : ''}` },
      ...imgs.map(i => ({ inlineData: i })),
    ] }];
    const { text, usage } = await geminiGenerate({ model: laneModel('FLOORPLAN_VISION_MODEL'), system: VISION_SYSTEM, contents, json: true, maxTokens: 4000, temperature: 0.2, timeoutMs: 120_000 });
    let parsed: unknown = null;
    try { parsed = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || text); } catch { /* fall through */ }
    const result = sanitizeVision(parsed, fromVideo ? 'VIDEO' : 'AI_VISION');
    if (!result.rooms.length) return res.status(422).json({ error: 'Could not read a room from these images. Try wider shots that show corners and doors.' });
    return res.json({ ...result, usage });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'Vision analysis failed.' });
  }
});

floorPlanRouter.post('/agent', async (req, res) => {
  const who = await gate(req, res, 'gemini', 'agent'); if (!who) return;
  const plan = req.body?.plan as FloorPlan | undefined;
  const message = typeof req.body?.message === 'string' ? req.body.message.slice(0, 2000) : '';
  if (!plan || !Array.isArray(plan.items) || !Array.isArray(plan.rooms) || !message) return res.status(400).json({ error: 'plan and message are required.' });
  const history: AgentTurn[] = Array.isArray(req.body?.history) ? req.body.history.slice(-12).map((h: any) => ({ role: h?.role === 'agent' ? 'agent' : 'user', text: String(h?.text || '').slice(0, 1500), at: Number(h?.at) || 0 })) : [];
  try {
    const { text, usage } = await geminiGenerate({ model: laneModel('FLOORPLAN_AGENT_MODEL'), system: agentSystemPrompt(), contents: agentUserPrompt(plan, history, message), json: true, maxTokens: 1500, temperature: 0.3 });
    return res.json({ ...parseAgentJson(text), usage });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'The planning agent could not answer.' });
  }
});

floorPlanRouter.post('/decorate', async (req, res) => {
  const who = await gate(req, res, 'any', 'render'); if (!who) return;
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.slice(0, 6000) : '';
  if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
  const ref = images(req.body?.reference ? [req.body.reference] : [])[0];
  // Prior turns let "make the florals taller" edit the last render (conversational image editing).
  const prior: GeminiTurn[] = (Array.isArray(req.body?.history) ? req.body.history : []).slice(-4).flatMap((t: any) => {
    const img = images(t?.image ? [t.image] : [])[0];
    const parts = [...(t?.text ? [{ text: String(t.text).slice(0, 3000) }] : []), ...(img ? [{ inlineData: img }] : [])];
    return parts.length ? [{ role: t?.role === 'model' ? 'model' : 'user', parts }] as GeminiTurn[] : [];
  });
  // Provider: pinned by the caller, else fal when configured (instruction editing keeps the snapshot's layout).
  const asked = String(req.body?.provider || 'AUTO').toUpperCase();
  const provider = asked === 'GEMINI' && geminiKey() ? 'GEMINI' : asked === 'FAL' && falConfigured() ? 'FAL' : falConfigured() ? 'FAL' : 'GEMINI';
  if (provider === 'FAL') {
    try {
      // Follow-up edits apply to the last render; first renders restyle the 3D snapshot; no image → text-to-image.
      const lastModelImage = [...(Array.isArray(req.body?.history) ? req.body.history : [])].reverse().map((t: any) => (t?.role === 'model' ? images(t?.image ? [t.image] : [])[0] : undefined)).find(Boolean);
      const source = lastModelImage || ref;
      const r = source ? await falEditImage(prompt, source) : await falTextToImage(prompt);
      return res.json({ image: { mimeType: r.image.mimeType, data: r.image.data }, text: '', model: r.model, provider: 'FAL', seconds: r.seconds, estUsd: r.estUsd });
    } catch (e: any) {
      if (!geminiKey()) return res.status(502).json({ error: e?.message || 'Render failed.' });
      // fall through to Gemini
    }
  }
  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: geminiKey(), httpOptions: { timeout: 120_000 } } as any);
    const contents = [...prior, { role: 'user', parts: [{ text: prompt }, ...(ref ? [{ inlineData: ref }] : [])] }];
    const started = Date.now();
    const r: any = await ai.models.generateContent({ model: IMAGE_MODEL(), contents: contents as any, config: { responseModalities: ['TEXT', 'IMAGE'] } as any });
    const parts: any[] = r?.candidates?.[0]?.content?.parts || [];
    const img = parts.find(p => p?.inlineData?.data)?.inlineData;
    const text = parts.filter(p => typeof p?.text === 'string').map(p => p.text).join('\n').slice(0, 1000);
    if (!img) return res.status(502).json({ error: text || 'The image model returned no image (it may have declined the prompt).' });
    const u = r?.usageMetadata || {};
    const { costUsd } = await import('../services/ai/aiLane');
    return res.json({ image: { mimeType: img.mimeType || 'image/png', data: img.data }, text, model: IMAGE_MODEL(), provider: 'GEMINI', seconds: (Date.now() - started) / 1000, estUsd: costUsd(IMAGE_MODEL(), Number(u.promptTokenCount) || 0, Number(u.candidatesTokenCount) || 0) });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'Render failed.' });
  }
});
