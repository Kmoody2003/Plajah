// Pulse 8.3 — Localhost-Only Audio File Playback Deck Folder Router.
// Mounted in server.ts at `/api/pulse/deck` ONLY when running locally (never Cloud Run / prod).
//
//   GET  /api/pulse/deck/default              → scans DEFAULT_LOCAL_PULSE_DECK_DIR (if present)
//   POST /api/pulse/deck/scan { folderPath }  → scans a user-supplied local folder, returns opaque stream URLs
//   GET  /api/pulse/deck/stream/:token/:id    → HTTP Range-capable audio stream for a registered file

import fs from 'node:fs';
import { Router, type Request, type Response } from 'express';
import {
  DEFAULT_LOCAL_PULSE_DECK_DIR,
  LocalDeckRegistry,
  isLoopbackAddress,
  parseByteRange,
} from '../services/pulse/localDeckScan';

export interface PulseDeckRouterDeps {
  defaultDir?: string;
  /** Override for tests; defaults to disabling in production / Cloud Run (`K_SERVICE`). */
  allowLocalFs?: boolean;
  /** Override loopback check for unit tests. */
  isLoopback?: (req: Request) => boolean;
}

function defaultIsLoopback(req: Request): boolean {
  const remote = req.socket?.remoteAddress || req.ip || '';
  const host = String(req.hostname || '').toLowerCase();
  return isLoopbackAddress(remote) && (host === '' || isLoopbackAddress(host));
}

export function createPulseDeckRouter(deps: PulseDeckRouterDeps = {}): Router {
  const router = Router();
  const registry = new LocalDeckRegistry('/api/pulse/deck/stream');
  const defaultDir = deps.defaultDir ?? DEFAULT_LOCAL_PULSE_DECK_DIR;
  const enabled =
    deps.allowLocalFs ??
    (process.env.NODE_ENV !== 'production' && !process.env.K_SERVICE);
  const checkLoopback = deps.isLoopback ?? defaultIsLoopback;

  // Hard security wall: never expose host filesystem in production or to non-loopback clients.
  router.use((req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!enabled) {
      res.status(403).json({ error: 'Local folder deck is disabled in production. Use Browse Folder instead.' });
      return;
    }
    if (!checkLoopback(req)) {
      res.status(403).json({ error: 'Local folder deck is only available from localhost.' });
      return;
    }
    next();
  });

  router.get('/default', (_req: Request, res: Response) => {
    try {
      const scan = registry.registerFolder(defaultDir, { dedupeBySizeAndStem: true });
      res.json(scan);
    } catch (e) {
      res.status(404).json({ error: String((e as Error)?.message ?? e), folderPath: defaultDir });
    }
  });

  router.post('/scan', (req: Request, res: Response) => {
    const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath : '';
    const dedupe = req.body?.dedupe !== false;
    try {
      const scan = registry.registerFolder(folderPath, { dedupeBySizeAndStem: dedupe });
      res.json(scan);
    } catch (e) {
      res.status(400).json({ error: String((e as Error)?.message ?? e) });
    }
  });

  router.get('/stream/:token/:id', (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    const id = String(req.params.id || '');
    const entry = registry.resolveStreamFile(token, id);
    if (!entry) {
      res.status(404).json({ error: 'Audio track not found.' });
      return;
    }

    const total = entry.sizeBytes;
    const parsed = parseByteRange(req.headers.range, total);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', entry.mimeType);

    if (parsed === 'unsatisfiable') {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }

    if (parsed) {
      const chunkLen = parsed.end - parsed.start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`);
      res.setHeader('Content-Length', String(chunkLen));
      fs.createReadStream(entry.absPath, { start: parsed.start, end: parsed.end }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    fs.createReadStream(entry.absPath).pipe(res);
  });

  return router;
}
