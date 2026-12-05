// Pulse 8.3 — "Remix this song yourself": the server half.
// Mounted in server.ts:  app.use('/api/pulse/remix', express.json({ limit: '4kb' }), createPulseRemixRouter({ authMiddleware }))
//
//   POST /api/pulse/remix   { hourMs, index, deviceSeed?, ephemeralSalt? }
//     → 200 { prodId, grooveId, name, closesAtMs, alreadyClaimed }
//     → 401 signed out · 403 guest account · 400 bad ticket
//     → 410 { reason: 'closed', closesAtMs } the window has passed; the song is gone for good
//
// The window is checked on this server's clock (services/pulse/remix.ts checkRemixWindow); the client
// sends only which song it heard, never a time. The song is rebuilt here from the schedule, so the
// project is the song that aired and nothing the client made up. It lands in the user's Chora Studio
// scratch production (plajah-ops melosProductions/scratch_{uid}/grooves/pulse_{hour}_{index}),
// which Chora Studio already lists and syncs. Claiming twice opens the same project and never
// overwrites edits; once written, the project is the user's to keep (the window guards claiming only).

import { Router } from 'express';
import { fsGet } from '../services/firebaseAdminRest';
import { fsCreateOnce } from '../services/safety/safetyServerIo';
import {
  buildPulseRemixProject, checkRemixWindow, parseRemixTicket, remixProjectId, scratchProductionId,
} from '../services/pulse/remix';
import { serializeGroove } from '../services/melos/beats/grooveDoc';
import { makeTaste } from '../services/pulse/taste';
import { defaultTasteIo, loadTasteSnapshot, type PulseTasteIo } from './pulseTaste';

export interface PulseRemixRouterDeps {
  authMiddleware: any;
  /** Injected for tests. */
  now?: () => number;
  tasteIo?: PulseTasteIo;
  io?: {
    get: (path: string) => Promise<Record<string, any> | null>;
    createOnce: (collection: string, id: string, data: Record<string, unknown>) => Promise<'created' | 'exists' | 'error'>;
  };
}

export function createPulseRemixRouter(deps: PulseRemixRouterDeps): Router {
  const r = Router();
  const now = deps.now ?? (() => Date.now());
  const io = deps.io ?? { get: fsGet, createOnce: fsCreateOnce };

  r.post('/', deps.authMiddleware, async (req: any, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const uid = String(req.uid || '');
    if (!uid) return res.status(401).json({ error: 'Sign in to remix this song.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Sign in with your Plajah account to keep this song.', code: 'ANONYMOUS_NOT_ALLOWED' });

    const ticket = parseRemixTicket(req.body);
    if (!ticket) return res.status(400).json({ error: 'That is not a Pulse song.' });

    const at = now();
    const check = checkRemixWindow(ticket, at);
    if ('reason' in check) {
      if (check.reason === 'closed') {
        return res.status(410).json({ error: 'This song has played and is gone for good. Pulse never plays a song twice.', reason: 'closed', closesAtMs: check.closesAtMs });
      }
      return res.status(400).json({ error: check.reason === 'not-started' ? 'That song has not played yet.' : 'That is not a Pulse song.', reason: check.reason });
    }

    // The user's Chora Studio scratch production, created the way grooveStore.ensureScratchProduction does.
    const prodId = scratchProductionId(uid);
    const prod = await io.get(`melosProductions/${prodId}`);
    if (!prod) {
      const made = await io.createOnce('melosProductions', prodId, {
        id: prodId, ownerUid: uid, title: 'My Grooves', workingTitle: 'Beats scratch space', status: 'SEED',
        padSkin: 'LAMPLIGHT', memberUids: [uid], visibility: 'PRIVATE', createdAt: at, updatedAt: at,
      });
      if (made === 'error') return res.status(503).json({ error: 'Could not reach your Chora Studio. Try again.' });
    } else if (prod.ownerUid !== uid) {
      return res.status(409).json({ error: 'Your Chora Studio space belongs to another account.' });
    }

    const grooveId = remixProjectId(ticket);
    // Rebuild with the same taste snapshot the player composed with, so the project is the song that aired.
    const snap = ticket.tasteDay ? await loadTasteSnapshot(ticket.tasteDay, deps.tasteIo ?? defaultTasteIo, at) : null;
    if (ticket.tasteDay && !snap) return res.status(503).json({ error: 'Could not reach Plajah. Try again.' });
    const { doc, origin } = buildPulseRemixProject(ticket, check.plan, uid, at, snap ? makeTaste(snap) : null);
    const written = await io.createOnce(`melosProductions/${prodId}/grooves`, grooveId, {
      ...serializeGroove(doc),
      pulseOrigin: origin,
    });
    if (written === 'error') return res.status(503).json({ error: 'Could not save the project. Try again before the window closes.', closesAtMs: check.closesAtMs });

    res.json({ prodId, grooveId, name: doc.name, closesAtMs: check.closesAtMs, alreadyClaimed: written === 'exists' });
  });

  return r;
}
