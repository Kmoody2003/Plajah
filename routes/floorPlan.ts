/**
 * Floor Plan Builder — cloud text/vision lane (Gemini) with the key held on the server.
 *
 *   POST /api/floor-plan/analyze   photos / video keyframes → rooms (vision, JSON)       body ≤ 24 MB
 *   POST /api/floor-plan/agent     plan + conversation + message → { reply, ops }         body ≤ 2 MB
 *   POST /api/floor-plan/vendors/search  category + near → local vendors (Google Places API (New) Text Search)
 *
 * Image generation is NOT here: décor renders go through GenCloud (/api/gen-cloud — white-label engines on fal /
 * Runware / Google, credits held and settled per job, Plajah+ tiers and Stripe credit packs, moderation,
 * AI-generated labelling). The on-device lanes (desktop app Gemma 4 vision, GPU sidecar renders) never come here.
 *
 * Same gate as routes/veo.ts: Firebase ID token required, anonymous accounts refused, server must hold the key.
 * Per-user hourly caps keep these two un-metered Gemini calls bounded.
 *
 * Mount: app.use('/api/floor-plan', apiLimiter, express.json({ limit: '24mb' }), floorPlanRouter)
 */
import { Router, type Request, type Response } from 'express';
import { verifyIdTokenDetailed, adminConfig } from '../services/firebaseAdminRest';
import { geminiGenerate, geminiKey, laneModel, type GeminiTurn } from '../services/ai/geminiLane';
import { VISION_SYSTEM, sanitizeVision } from '../services/floorPlan/capture';
import { agentSystemPrompt, agentUserPrompt, parseAgentJson, type AgentTurn } from '../services/floorPlan/agent';
import type { FloorPlan } from '../services/floorPlan/model';
import { VENDOR_SEARCH_TERMS, type VendorCategory } from '../services/floorPlan/vendors';

export const floorPlanRouter = Router();

const MAX_IMAGES = 8;
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB per image after base64

type Kind = 'analysis' | 'agent' | 'vendors';
const LIMITS: Record<Kind, () => number> = {
  analysis: () => Number(process.env.FLOORPLAN_ANALYSES_PER_HOUR) || 30,
  agent: () => Number(process.env.FLOORPLAN_AGENT_CALLS_PER_HOUR) || 200,
  vendors: () => Number(process.env.FLOORPLAN_VENDOR_SEARCHES_PER_HOUR) || 60,
};
const usage = new Map<string, number[]>();
function consume(uid: string, kind: Kind): { allowed: boolean; limit: number } {
  const key = `${uid}:${kind}`, now = Date.now(), limit = LIMITS[kind]();
  const recent = (usage.get(key) || []).filter(t => now - t < 3_600_000);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);
  usage.set(key, recent);
  return { allowed, limit };
}

const placesKey = () => process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';

async function gate(req: Request, res: Response, kind: Kind): Promise<{ uid: string } | null> {
  if (!adminConfig.hasCredentials()) { res.status(503).json({ error: 'Server not configured.' }); return null; }
  if (kind === 'vendors' ? !placesKey() : !geminiKey()) { res.status(503).json({ error: 'The cloud model is not configured on this server. Use the on-device lane or the offline editor.' }); return null; }
  const h = req.headers.authorization;
  const auth = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
  if (!auth) { res.status(401).json({ error: 'Sign in required.' }); return null; }
  if ((auth as any).isAnonymous) { res.status(403).json({ error: 'A registered account is required for cloud generation.' }); return null; }
  const uid = (auth as any).uid as string;
  const a = consume(uid, kind);
  if (!a.allowed) { res.status(429).json({ error: `Hourly limit reached (${a.limit} ${kind === 'analysis' ? 'venue analyses' : kind === 'vendors' ? 'vendor searches' : 'assistant calls'}). Use the on-device lane or try again later.` }); return null; }
  return { uid };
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
  const who = await gate(req, res, 'analysis'); if (!who) return;
  const imgs = images(req.body?.images);
  if (!imgs.length) return res.status(400).json({ error: 'Send 1-8 photos (JPEG/PNG/WebP, ≤3 MB each).' });
  const hint = typeof req.body?.hint === 'string' ? req.body.hint.slice(0, 500) : '';
  const fromVideo = req.body?.source === 'VIDEO';
  try {
    const contents: GeminiTurn[] = [{ role: 'user', parts: [
      { text: `${fromVideo ? 'These are keyframes from one walkthrough video, in order.' : 'These are photos of one venue.'}${hint ? ` Planner notes: ${hint}` : ''}` },
      ...imgs.map(i => ({ inlineData: i })),
    ] }];
    const { text, usage: u } = await geminiGenerate({ model: laneModel('FLOORPLAN_VISION_MODEL'), system: VISION_SYSTEM, contents, json: true, maxTokens: 4000, temperature: 0.2, timeoutMs: 120_000 });
    let parsed: unknown = null;
    try { parsed = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || text); } catch { /* fall through */ }
    const result = sanitizeVision(parsed, fromVideo ? 'VIDEO' : 'AI_VISION');
    if (!result.rooms.length) return res.status(422).json({ error: 'Could not read a room from these images. Try wider shots that show corners and doors.' });
    return res.json({ ...result, usage: u });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'Vision analysis failed.' });
  }
});

floorPlanRouter.post('/agent', async (req, res) => {
  const who = await gate(req, res, 'agent'); if (!who) return;
  const plan = req.body?.plan as FloorPlan | undefined;
  const message = typeof req.body?.message === 'string' ? req.body.message.slice(0, 2000) : '';
  if (!plan || !Array.isArray(plan.items) || !Array.isArray(plan.rooms) || !message) return res.status(400).json({ error: 'plan and message are required.' });
  const history: AgentTurn[] = Array.isArray(req.body?.history) ? req.body.history.slice(-12).map((h: any) => ({ role: h?.role === 'agent' ? 'agent' : 'user', text: String(h?.text || '').slice(0, 1500), at: Number(h?.at) || 0 })) : [];
  try {
    const { text, usage: u } = await geminiGenerate({ model: laneModel('FLOORPLAN_AGENT_MODEL'), system: agentSystemPrompt(), contents: agentUserPrompt(plan, history, message), json: true, maxTokens: 1500, temperature: 0.3 });
    return res.json({ ...parseAgentJson(text), usage: u });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'The planning agent could not answer.' });
  }
});

/**
 * Local vendor discovery. Google Places API (New) Text Search — needs the Places API (New) enabled on the key
 * (GOOGLE_PLACES_API_KEY, else GOOGLE_MAPS_API_KEY). Places has no email; planners send RFQs by email they add,
 * the vendor's website inquiry form, or phone.
 */
floorPlanRouter.post('/vendors/search', async (req, res) => {
  const who = await gate(req, res, 'vendors'); if (!who) return;
  const category = String(req.body?.category || 'RENTALS') as VendorCategory;
  const near = typeof req.body?.near === 'string' ? req.body.near.slice(0, 200).trim() : '';
  if (!near) return res.status(400).json({ error: 'Add the venue city or address to search near.' });
  const term = typeof req.body?.query === 'string' && req.body.query.trim() ? req.body.query.slice(0, 80) : (VENDOR_SEARCH_TERMS[category] || 'event services');
  try {
    const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': placesKey(),
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.googleMapsUri,places.businessStatus',
      },
      body: JSON.stringify({ textQuery: `${term} near ${near}`, pageSize: 15 }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: j?.error?.message || `Places search failed (${r.status}).` });
    const vendors = (j.places || []).filter((p: any) => p.businessStatus !== 'CLOSED_PERMANENTLY').map((p: any) => ({
      id: `gp_${p.id}`, name: p.displayName?.text || 'Vendor', category, address: p.formattedAddress, phone: p.nationalPhoneNumber || p.internationalPhoneNumber,
      website: p.websiteUri, rating: p.rating, reviews: p.userRatingCount, mapsUrl: p.googleMapsUri, source: 'DISCOVERY',
    }));
    return res.json({ vendors, attribution: 'Results from Google Maps' });
  } catch (e: any) {
    return res.status(502).json({ error: e?.message || 'Vendor search failed.' });
  }
});
