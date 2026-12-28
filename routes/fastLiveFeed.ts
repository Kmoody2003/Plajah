// A channel's live feed: the playout server (rust/plajah-playout) sends the whole channel to Plajah's own live origin,
// and Plajah TV plays that instead of putting the schedule together on every device.
//
//   POST   /api/fast/:ownerId/live-feed/key      the owner (or a platform admin) gets a new channel key, shown once
//   DELETE /api/fast/:ownerId/live-feed/key      the key stops working and viewers go back to the schedule
//   GET    /api/fast/:ownerId/live-feed/ticket   the playout server, with that key: where to send, good for 12 hours
//   GET    /api/fast/live-feeds                  which channels have a feed that is really on the origin now
//
// Storage: fastLiveFeeds/{ownerId} { on, keyHash, createdAt, createdBy, ticketAt }. Server only (default deny), so it needs
// no Firestore rule. The key itself is never kept, only its hash.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { originIngest, originIsLive, originLiveConfig, originPlaybackUrl, type OriginLiveConfig } from '../services/livewire/originLive';

const COLLECTION = 'fastLiveFeeds';
export interface FastLiveFeedDeps {
  authMiddleware: any;
  limiter: any;
  isAdmin: (req: any) => Promise<boolean>;
  read: (collection: string, id: string) => Promise<Record<string, any> | null>;
  patch: (collection: string, id: string, fields: Record<string, any>) => Promise<boolean>;
  query: (collection: string, filters: Array<{ field: string; op: string; value: any }>, limit?: number) => Promise<Array<{ id: string; data: Record<string, any> }>>;
  config?: () => OriginLiveConfig | null;
  isLive?: (cfg: OriginLiveConfig, streamId: string) => Promise<boolean>;
}
const hash = (k: string) => createHash('sha256').update(k).digest('hex');
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
/** The stream's name on the origin. deploy/live-origin/mediamtx.yml keeps no recording of these: they never end. */
export const feedStreamId = (ownerId: string) => `fast_${ownerId}`;
const OWNER_RE = /^[A-Za-z0-9_-]{1,120}$/;

export function createFastLiveFeedRouter(d: FastLiveFeedDeps) {
  const r = express.Router(); const config = d.config ?? (() => originLiveConfig()); const isLive = d.isLive ?? originIsLive;
  const mine = async (req: any, res: any, next: any) => {
    if (!OWNER_RE.test(req.params.ownerId)) return res.status(400).json({ error: 'That is not a channel.' });
    if (req.uid === req.params.ownerId || await d.isAdmin(req)) return next();
    res.status(403).json({ error: 'Only the owner of the channel can do that.' });
  };
  let known: { at: number; feeds: Promise<Array<{ ownerId: string; url: string }>> } | null = null;
  /** Asked again every 15 s at most, however many people are watching. */
  const feeds = () => {
    if (known && Date.now() - known.at < 15_000) return known.feeds;
    const cfg = config();
    const list = !cfg ? Promise.resolve([]) : d.query(COLLECTION, [{ field: 'on', op: 'EQUAL', value: true }], 200)
      .then(docs => Promise.all(docs.map(async x => (await isLive(cfg, feedStreamId(x.id)) ? { ownerId: x.id, url: originPlaybackUrl(cfg, feedStreamId(x.id)) } : null))))
      .then(l => l.filter((x): x is { ownerId: string; url: string } => !!x)).catch(() => []);
    known = { at: Date.now(), feeds: list }; return list;
  };

  r.post('/api/fast/:ownerId/live-feed/key', d.limiter, d.authMiddleware, mine, async (req: any, res) => {
    const key = `plf_${randomBytes(32).toString('base64url')}`;
    const ok = await d.patch(COLLECTION, req.params.ownerId, { on: true, keyHash: hash(key), createdAt: Date.now(), createdBy: req.uid });
    if (!ok) return res.status(503).json({ error: 'The key could not be saved. Try again.' });
    known = null; res.set('Cache-Control', 'no-store').json({ key });
  });
  r.delete('/api/fast/:ownerId/live-feed/key', d.limiter, d.authMiddleware, mine, async (req: any, res) => {
    const ok = await d.patch(COLLECTION, req.params.ownerId, { on: false, keyHash: '' });
    if (!ok) return res.status(503).json({ error: 'The key could not be removed. Try again.' });
    known = null; res.json({ ok: true });
  });
  r.get('/api/fast/:ownerId/live-feed/key', d.limiter, d.authMiddleware, mine, async (req: any, res) => {
    const f = await d.read(COLLECTION, req.params.ownerId); res.set('Cache-Control', 'no-store').json({ on: !!f?.on, since: f?.on ? f.createdAt ?? null : null, live: (await feeds()).some(x => x.ownerId === req.params.ownerId) });
  });
  const keyIn = (h: unknown) => /^Bearer (plf_[A-Za-z0-9_-]{20,100})$/.exec(String(h || ''))?.[1];
  /** Is this the channel's own key? For everything else a playout server asks for (routes/fastAds.ts). */
  const keyOk = async (ownerId: string, authorization: string) => { const key = keyIn(authorization); if (!key || !OWNER_RE.test(ownerId)) return false; const f = await d.read(COLLECTION, ownerId); return !!f?.on && !!f.keyHash && same(hash(key), String(f.keyHash)); };
  r.get('/api/fast/:ownerId/live-feed/ticket', d.limiter, async (req, res) => {
    res.set('Cache-Control', 'no-store'); const id = String(req.params.ownerId);
    const key = keyIn(req.headers.authorization);
    if (!key || !OWNER_RE.test(id)) return res.status(401).json({ error: 'The channel key is missing.' });
    const f = await d.read(COLLECTION, id);
    if (!f?.on || !f.keyHash || !same(hash(key), String(f.keyHash))) return res.status(403).json({ error: 'That is not the key of this channel.' });
    const cfg = config(); if (!cfg) return res.status(503).json({ error: 'Plajah cannot take live feeds right now.' });
    const stream = feedStreamId(id); void d.patch(COLLECTION, id, { ticketAt: Date.now() }).catch(() => {});
    res.json({ url: originIngest(cfg, stream, id).rtmpUrl, check: originPlaybackUrl(cfg, stream) });
  });
  r.get('/api/fast/live-feeds', async (_req, res) => { const list = await feeds(); res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'public, max-age=15').json({ feeds: list }); });
  return { router: r, keyOk, feedOf: async (ownerId: string) => (await feeds()).find(x => x.ownerId === ownerId)?.url ?? null };
}
