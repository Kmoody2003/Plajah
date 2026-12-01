/**
 * Floor Plan Builder — cloud lane (Gemini) with the key held on the server.
 *
 *   POST /api/floor-plan/analyze   photos / video keyframes → rooms (vision, JSON)       body ≤ 24 MB
 *   POST /api/floor-plan/agent     plan + conversation + message → { reply, ops }         body ≤ 2 MB
 *   POST /api/floor-plan/decorate  prompt (+ reference snapshot, + prior turns) → image   body ≤ 24 MB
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
import { VISION_SYSTEM, sanitizeVision } from '../services/floorPlan/capture';
import { agentSystemPrompt, agentUserPrompt, parseAgentJson, type AgentTurn } from '../services/floorPlan/agent';
import type { FloorPlan } from '../services/floorPlan/model';

export const floorPlanRouter = Router();

/** Image model for decor renders; override per deployment as new models ship. */
const IMAGE_MODEL = () => process.env.FLOORPLAN_IMAGE_MODEL || 'gemini-2.5-flash-image';
const MAX_IMAGES = 8;
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB per image after base64

async function gate(req: Request, res: Response): Promise<{ uid: string } | null> {
  if (!adminConfig.hasCredentials()) { res.status(503).json({ error: 'Server not configured.' }); return null; }
  if (!geminiKey()) { res.status(503).json({ error: 'The cloud model is not configured on this server. Use the on-device lane or the offline editor.' }); return null; }
  const h = req.headers.authorization;
  const auth = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
  if (!auth) { res.status(401).json({ error: 'Sign in required.' }); return null; }
  if ((auth as any).isAnonymous) { res.status(403).json({ error: 'A registered account is required for cloud generation.' }); return null; }
  return { uid: (auth as any).uid };
}

function images(raw: unknown): { mimeType: string; data: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_IMAGES).flatMap((x: any) => {
    const mimeType = String(x?.mimeType || '');
    const data = String(x?.data || '').replace(/^data:[^,]+,/, '');
    return /^image\/(png|jpeg|webp|heic|heif)$/.test(mimeType) && data.length > 100 && data.length <= MAX_IMAGE_B64 ? [{ mimeType, data }] : [];
  });
}

floorPlanRouter.post('/analyze', async (req, res) => {
  const who = await gate(req, res); if (!who) return;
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
  const who = await gate(req, res); if (!who) return;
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
  const who = await gate(req, res); if (!who) return;
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.slice(0, 6000) : '';
  if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
  const ref = images(req.body?.reference ? [req.body.reference] : [])[0];
  // Prior turns let "make the florals taller" edit the last render (conversational image editing).
  const prior: GeminiTurn[] = (Array.isArray(req.body?.history) ? req.body.history : []).slice(-4).flatMap((t: any) => {
    const img = images(t?.image ? [t.image] : [])[0];
    const parts = [...(t?.text ? [{ text: String(t.text).slice(0, 3000) }] : []), ...(img ? [{ inlineData: img }] : [])];
    return parts.length ? [{ role: t?.role === 'model' ? 'model' : 'user', parts }] as GeminiTurn[] : [];
  });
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
    return res.json({ image: { mimeType: img.mimeType || 'image/png', data: img.data }, text, model: IMAGE_MODEL(), seconds: (Date.now() - started) / 1000 });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'Render failed.' });
  }
});
