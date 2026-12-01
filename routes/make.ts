// routes/make.ts — Plajah Make's planner for people without an on-device model (web, phones).
//   POST /api/make/plan  { user: "Room: {...}\nRequest: ..." }  → { text }  (the model's JSON plan)
// The client sends only the request and the room context, in the same "user" text the on-device planner
// gets. The server always writes the system prompt itself (services/make/planner.ts plannerPrompt), so this
// is not a general chat proxy. The client clamps the answer to the catalog (parsePlanJson) as it does for
// the on-device model. Signed-in only; a small daily cap per account.
import express from 'express';
import { plannerPrompt } from '../services/make/planner';
import type { MakeContext } from '../services/make/types';

export interface MakeRouterDeps {
  callerUid(req: express.Request): Promise<string | null>;
  /** Cheap text lane (Pokee first, Gemini fallback): system + user → JSON text. */
  generate(system: string, user: string): Promise<string>;
  now?: () => number;
  dailyLimit?: number;
}

const SOURCES = new Set(['photos', 'fabula', 'chora', 'tela', 'aria', 'app', 'studio']);
const ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5']);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Parse and clean what the client sent. Returns null for anything that isn't a Make request. */
export function readPlanRequest(user: unknown): { text: string; ctx: MakeContext } | null {
  if (typeof user !== 'string' || user.length > 6000) return null;
  const m = user.match(/^Room: (\{.*\})\nRequest: ([\s\S]+)$/);
  if (!m) return null;
  let raw: any;
  try { raw = JSON.parse(m[1]); } catch { return null; }
  const text = m[2].trim().slice(0, 2000);
  if (!text || !raw || !SOURCES.has(raw.source)) return null;
  const ctx: MakeContext = { source: raw.source };
  const label = str(raw.label, 120); if (label) ctx.label = label;
  if (ASPECTS.has(raw.aspect)) ctx.aspect = raw.aspect;
  const refLabel = str(raw.refLabel, 80); if (refLabel) ctx.refLabel = refLabel;
  if (typeof raw.refImageUrl === 'string') ctx.refImageUrl = 'selected'; // the model only needs to know there is one
  const key = str(raw.key, 40); if (key) ctx.key = key;
  if (Number.isFinite(raw.bpm)) ctx.bpm = Math.max(20, Math.min(300, Math.round(raw.bpm)));
  if (Number.isFinite(raw.bars)) ctx.bars = Math.max(1, Math.min(64, Math.round(raw.bars)));
  const place = str(raw.placeTarget, 80); if (place) ctx.placeTarget = place;
  return { text, ctx };
}

export function createMakeRouter(deps: MakeRouterDeps) {
  const r = express.Router();
  const now = deps.now ?? Date.now;
  const cap = deps.dailyLimit ?? 150;
  const used = new Map<string, { day: number; n: number }>();

  r.post('/plan', async (req, res) => {
    const uid = await deps.callerUid(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to plan with Aria.' });
    const parsed = readPlanRequest(req.body?.user);
    if (!parsed) return res.status(400).json({ error: 'Not a Make request.' });
    const day = Math.floor(now() / 86_400_000);
    const u = used.get(uid);
    const n = u && u.day === day ? u.n : 0;
    if (n >= cap) return res.status(429).json({ error: "You've reached today's planning limit. Plans still work with the built-in planner." });
    used.set(uid, { day, n: n + 1 });
    try {
      const { system, user } = plannerPrompt(parsed.text, parsed.ctx);
      const text = await deps.generate(system, user);
      res.json({ text: text.slice(0, 20000) });
    } catch {
      res.status(503).json({ error: 'The planner is busy. The built-in planner will be used.' });
    }
  });
  return r;
}
