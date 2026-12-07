// /api/admin/game-worlds — the games ↔ Plajah Worlds link (services/gameWorldBridge.ts), platform admins only.
// Game Studio is admin-only for now, so every route sits behind deps.adminGate (authMiddleware +
// requireVerifiedAdmin in server.ts). Writes go through the service account (deps.store), so the Firestore
// rules file doesn't grow.
//
//   GET  /games                                   catalog games and the world each lives in
//   GET  /worlds/:worldId/studio-kit?game=<id>    world → Studio: cast, places, items, Forge seeds, briefs, beats
//   GET  /worlds/:worldId/shelf                   store products tagged with this world
//   POST /worlds/:worldId/sync/story              { gameId, story }          Studio story → characters/lore/beats
//   POST /worlds/:worldId/sync/telemetry          { gameId, days? }          campaign milestones → live timeline
//   POST /worlds/:worldId/sync/events             { gameId, events[] }       festival / season / store events
//   POST /worlds/:worldId/sync/store              {}                         products with this worldId → ITEM lore
//   POST /worlds/:worldId/publish                 { gameId, includeDraft? }  private game entries → public
//
// Every sync is safe to re-run (entries keyed by sourceApp GAME + sourceRefId) and answers a GameSyncReport.

import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  loadWorldForStudio, milestonesFromRollups, publishGameEntries, storeProductsToPayload, storyToWorldPayload,
  syncGameToWorld, worldEventsToPayload, worldShelf, worldToStudioKit,
  type GameWorldEvent, type GameWorldPayload, type LedgerEventLite, type TelemetryRollup, type WorldDocStore, type WorldProductLite,
  ledgerMilestones, mergePayloads,
} from '../services/gameWorldBridge';
import { validateGameStory, type GameStory } from '../services/gamestudio/story/schema';
import { ROLLUP_SHARDS, dayKey, rollupId } from '../services/gameTelemetry/core';
import { catalogFor } from '../services/gameTelemetry/catalog';
import { PLAJAH_GAMES_CATALOG } from '../data/plajahGamesCatalog';

export interface GameWorldsDeps {
  store: WorldDocStore;
  adminGate: RequestHandler[];
  /** Reads a telemetry rollup doc (collection gameTelemetryDaily). Unset → /sync/telemetry answers 503. */
  telemetryGet?: (collection: string, id: string) => Promise<Record<string, any> | null>;
  /** Store products tagged with a world. Unset → /shelf and /sync/store answer 503. */
  products?: (worldId: string) => Promise<WorldProductLite[]>;
  /** Gamer-ledger entries for a game since a time (achievements, live games). Optional: telemetry sync adds them when set. */
  ledger?: (gameId: string, sinceMs: number) => Promise<LedgerEventLite[]>;
  now?: () => number;
}

const ID_RE = /^[\w-]{1,128}$/;
const MAX_EVENTS = 200;


export function createGameWorldsRouter(deps: GameWorldsDeps): Router {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const r = Router();
  r.use(...deps.adminGate);

  const worldParam = (req: Request, res: Response): string | null => {
    const id = String(req.params.worldId || '');
    if (!ID_RE.test(id)) { res.status(400).json({ error: 'Bad world id.' }); return null; }
    return id;
  };
  const gameParam = (v: unknown, res: Response): string | null => {
    const id = String(v ?? '');
    if (!ID_RE.test(id)) { res.status(400).json({ error: 'gameId is required.' }); return null; }
    return id;
  };
  const gameTitle = (gameId: string) => PLAJAH_GAMES_CATALOG.find(g => g.id === gameId)?.title ?? catalogFor(gameId)?.title ?? gameId;
  const run = async (res: Response, worldId: string, gameId: string, payload: GameWorldPayload, projectId?: string) => {
    try { res.json(await syncGameToWorld(store, worldId, gameId, payload, { projectId, now })); }
    catch (e: any) { res.status(/does not exist/.test(String(e?.message)) ? 404 : 500).json({ error: String(e?.message || e) }); }
  };

  r.get('/games', (_req, res) => {
    res.json({ games: PLAJAH_GAMES_CATALOG.filter(g => g.worldId).map(g => ({ id: g.id, title: g.title, worldId: g.worldId })) });
  });

  r.get('/worlds/:worldId/studio-kit', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    const game = typeof req.query.game === 'string' && ID_RE.test(req.query.game) ? req.query.game : undefined;
    try {
      const w = await loadWorldForStudio(store, worldId);
      if (!w) return res.status(404).json({ error: 'No such world.' });
      res.json(worldToStudioKit(w.world, w.characters, w.lore, w.events, { excludeGameRefsFrom: game }));
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  r.get('/worlds/:worldId/shelf', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    if (!deps.products) return res.status(503).json({ error: 'Store lookup is not configured.' });
    res.json({ products: worldShelf(await deps.products(worldId), worldId) });
  });

  r.post('/worlds/:worldId/sync/story', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    const gameId = gameParam(req.body?.gameId, res); if (!gameId) return;
    const story = req.body?.story as GameStory;
    const check = validateGameStory(story);
    if (!check.ok) return res.status(400).json({ error: 'The story does not check out.', errors: check.errors.slice(0, 20) });
    await run(res, worldId, gameId, storyToWorldPayload(story, gameId, gameTitle(gameId)), gameId);
  });

  r.post('/worlds/:worldId/sync/telemetry', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    const gameId = gameParam(req.body?.gameId, res); if (!gameId) return;
    if (!deps.telemetryGet) return res.status(503).json({ error: 'Telemetry reads are not configured.' });
    const cat = catalogFor(gameId);
    if (!cat) return res.status(400).json({ error: 'That game sends no telemetry.' });
    const days = Math.min(90, Math.max(1, Number(req.body?.days) || 30));
    const today = now();
    const keys = Array.from({ length: days }, (_, i) => dayKey(today - (days - 1 - i) * 86400_000));
    const rollups: TelemetryRollup[] = [];
    for (const day of keys) {
      const shards = await Promise.all(Array.from({ length: ROLLUP_SHARDS }, (_, s) => deps.telemetryGet!('gameTelemetryDaily', rollupId(cat.id, day, s)).catch(() => null)));
      for (const d of shards) if (d) rollups.push({ ...d, day });
    }
    const title = gameTitle(gameId);
    let payload = milestonesFromRollups(gameId, rollups, { gameTitle: title });
    if (deps.ledger) payload = mergePayloads(payload, ledgerMilestones(gameId, await deps.ledger(gameId, today - days * 86400_000).catch(() => []), { gameTitle: title }));
    await run(res, worldId, gameId, payload);
  });

  r.post('/worlds/:worldId/sync/events', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    const gameId = gameParam(req.body?.gameId, res); if (!gameId) return;
    const raw = Array.isArray(req.body?.events) ? req.body.events.slice(0, MAX_EVENTS) : null;
    if (!raw) return res.status(400).json({ error: 'events must be a list.' });
    const kinds = new Set(['festival', 'season', 'store', 'live', 'world']);
    const events: GameWorldEvent[] = raw.filter((e: any) => e && /^[\w:.-]{1,128}$/.test(String(e.id ?? '')) && typeof e.title === 'string' && kinds.has(e.kind) && Number(e.at) > 0)
      .map((e: any) => ({ id: String(e.id), kind: e.kind, title: String(e.title).slice(0, 200), description: typeof e.description === 'string' ? e.description.slice(0, 2000) : undefined, at: Number(e.at), placeRef: typeof e.placeRef === 'string' ? e.placeRef.slice(0, 200) : undefined }));
    await run(res, worldId, gameId, worldEventsToPayload(gameId, events));
  });

  r.post('/worlds/:worldId/sync/store', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    if (!deps.products) return res.status(503).json({ error: 'Store lookup is not configured.' });
    await run(res, worldId, 'store', storeProductsToPayload(await deps.products(worldId), worldId), 'store');
  });

  r.post('/worlds/:worldId/publish', async (req, res) => {
    const worldId = worldParam(req, res); if (!worldId) return;
    const gameId = gameParam(req.body?.gameId, res); if (!gameId) return;
    try { res.json({ published: await publishGameEntries(store, worldId, gameId, { includeDraft: req.body?.includeDraft === true }) }); }
    catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  return r;
}

/** A WorldDocStore in memory (tests, the local lab). Docs keyed by full path. */
export function memoryWorldStore(seed: Record<string, Record<string, any>> = {}): WorldDocStore & { docs: Map<string, Record<string, any>> } {
  const docs = new Map(Object.entries(seed).map(([k, v]) => [k, { ...v }]));
  return {
    docs,
    async get(path) { const d = docs.get(path); return d ? { ...d } : null; },
    async list(col) {
      const depth = col.split('/').length + 1;
      return [...docs].filter(([p]) => p.startsWith(col + '/') && p.split('/').length === depth).map(([p, data]) => ({ id: p.split('/').pop()!, data: { ...data } }));
    },
    async set(path, data) { docs.set(path, { ...data }); },
    async patch(path, data) { docs.set(path, { ...(docs.get(path) || {}), ...data }); },
  };
}
