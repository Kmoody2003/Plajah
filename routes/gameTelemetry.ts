// First-party game telemetry API. Mounted in server.ts:
//
//   POST /api/games/telemetry            a batch from a game (JSON or text/plain from sendBeacon) → 204
//   GET  /api/games/telemetry/catalog    every game's event + tutorial catalog (public, no data)
//   GET  /api/games/telemetry/summary?game=rift-realm&days=14   rollup dashboard (platform admins only)
//
// Ingest never needs an account and never stores one: the batch names a random per-device install id.
// Storage: raw batches (30-day TTL) for debugging + sharded daily counters the dashboard reads. Rules live in
// services/gameTelemetry/core.ts; this file is only I/O. Spec: docs/GAME_TELEMETRY.md.

import { Router, type Request, type Response, type RequestHandler } from 'express';
import {
  parseBatch, rollupBumps, summarize, dayKey, daysBetween, shardOf, rollupId, ROLLUP_SHARDS, RAW_TTL_DAYS,
} from '../services/gameTelemetry/core';
import { TELEMETRY_GAMES, STANDARD_EVENTS, catalogFor } from '../services/gameTelemetry/catalog';

export const RAW = 'gameTelemetryBatches', DAILY = 'gameTelemetryDaily', SEEN = 'gameTelemetrySeen';

export interface TelemetryStore {
  /** Store one raw batch; expireAt drives the Firestore TTL policy. */
  putRaw(doc: Record<string, unknown>, expireAt: Date): Promise<boolean>;
  /** Atomic counter bumps on a doc, creating it when missing. */
  increment(collection: string, id: string, by: Record<string, number>, set?: Record<string, string | number>): Promise<boolean>;
  createOnce(collection: string, id: string, data: Record<string, unknown>): Promise<'created' | 'exists' | 'error'>;
  get(collection: string, id: string): Promise<Record<string, any> | null>;
}

export interface TelemetryDeps {
  store: TelemetryStore;
  /** Express gates for the admin summary (authMiddleware + requireVerifiedAdmin in production). */
  adminGate: RequestHandler[];
  now?: () => number;
  /** Ingest kill switch (env GAME_TELEMETRY=off). Answers 204 without storing, so games never retry. */
  enabled?: () => boolean;
}

export function createGameTelemetryRouter(deps: TelemetryDeps): Router {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const r = Router();

  r.get('/catalog', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ standard: STANDARD_EVENTS, games: TELEMETRY_GAMES });
  });

  r.post('/', async (req: Request, res: Response) => {
    if (deps.enabled && !deps.enabled()) return res.status(204).end();
    const at = now();
    const parsed = parseBatch(req.body, at);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const b = parsed.batch;
    // The day is the server's, not the client's: a wrong device clock can't write into another day.
    const day = dayKey(at);
    const shard = shardOf(b.install);
    res.status(204).end();                                   // the game never waits on storage
    try {
      const bumps = rollupBumps(b);
      // Daily active + new players, and D1/D7 retention credited back to the player's first day.
      const seen = await store.createOnce(SEEN, `${b.game}_${day}_${b.install}`, { game: b.game, day, at });
      if (seen === 'created') {
        bumps.players = (bumps.players ?? 0) + 1;
        const first = await store.createOnce(SEEN, `${b.game}_first_${b.install}`, { game: b.game, day, at });
        if (first === 'created') bumps.newPlayers = (bumps.newPlayers ?? 0) + 1;
        else if (first === 'exists') {
          const f = await store.get(SEEN, `${b.game}_first_${b.install}`);
          const gap = f?.day ? daysBetween(String(f.day), day) : 0;
          const key = gap === 1 ? 'd1' : gap === 7 ? 'd7' : gap === 30 ? 'd30' : null;
          if (key && f?.day) await store.increment(DAILY, rollupId(b.game, String(f.day), shard), { [`ret.${key}`]: 1 }, { game: b.game, day: String(f.day) });
        }
      }
      await Promise.all([
        store.increment(DAILY, rollupId(b.game, day, shard), bumps, { game: b.game, day }),
        store.putRaw({
          game: b.game, day, build: b.build, install: b.install, session: b.session, device: b.device,
          sent: b.sent, at, dropped: parsed.dropped, n: b.events.length, events: JSON.stringify(b.events),
        }, new Date(at + RAW_TTL_DAYS * 86400_000)),
      ]);
    } catch (e: any) {
      console.error('[telemetry] store failed:', e?.message || e);
    }
  });

  r.get('/summary', ...deps.adminGate, async (req: Request, res: Response) => {
    const cat = catalogFor(req.query.game);
    if (!cat) return res.status(400).json({ error: 'unknown game' });
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 14));
    const today = now();
    const keys = Array.from({ length: days }, (_, i) => dayKey(today - (days - 1 - i) * 86400_000));
    const docsByDay = await Promise.all(keys.map(async day => ({
      day,
      shards: await Promise.all(Array.from({ length: ROLLUP_SHARDS }, (_, s) => store.get(DAILY, rollupId(cat.id, day, s)).catch(() => null))),
    })));
    res.json(summarize(cat.id, docsByDay));
  });

  return r;
}

/** In-memory store for tests and the local lab. */
export function memoryTelemetryStore(): TelemetryStore & { raw: Array<Record<string, unknown>>; docs: Map<string, Record<string, any>> } {
  const docs = new Map<string, Record<string, any>>();
  const raw: Array<Record<string, unknown>> = [];
  const setPath = (o: Record<string, any>, path: string, by: number) => {
    const parts = path.split('.');
    let cur = o;
    for (const p of parts.slice(0, -1)) cur = (cur[p] ??= {});
    const last = parts[parts.length - 1];
    cur[last] = (cur[last] ?? 0) + by;
  };
  return {
    raw, docs,
    async putRaw(doc) { raw.push(doc); return true; },
    async increment(c, id, by, set = {}) {
      const key = `${c}/${id}`;
      const d = docs.get(key) ?? {};
      Object.assign(d, set);
      for (const [k, v] of Object.entries(by)) setPath(d, k, v);
      docs.set(key, d);
      return true;
    },
    async createOnce(c, id, data) { const key = `${c}/${id}`; if (docs.has(key)) return 'exists'; docs.set(key, { ...data }); return 'created'; },
    async get(c, id) { const d = docs.get(`${c}/${id}`); return d ? structuredClone(d) : null; },
  };
}
