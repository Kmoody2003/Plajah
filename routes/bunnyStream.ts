// routes/bunnyStream.ts — on-demand video hosting on Bunny Stream (Mux replacement for VOD, plan phase 2).
//
//   GET  /api/video-host/provider            → { provider: 'bunny' | 'mux', cdnHost? }   (public)
//   POST /api/video-host/bunny/uploads       { title, trace?, thumbnailTimeMs? } → { videoId, tus, playback }
//   POST /api/video-host/bunny/uploads/:id/resume                    → fresh TUS headers (owner, still uploading)
//   GET  /api/video-host/bunny/videos/:id    → state + playback URLs (owner or admin)
//   GET  /api/video-host/bunny/videos/:id/play → signed, expiring links to a private film (its owner only)
//   DELETE /api/video-host/locker/:videoId   → removes a personal_videos film: hosted copy, then record (owner only)
//   POST /api/bunny/webhook                  raw body, HMAC-checked (bunnyWebhookHandler)
//
// OFF unless BUNNY_STREAM_ENABLED=1 and every BUNNY_STREAM_* value is set: provider answers 'mux' and the
// Bunny routes answer 503 bunny_off, so production stays on Mux until the switch is flipped.
// Browser uploads go straight to Bunny over TUS with per-video signed headers; the library key never
// leaves the server. Server-only Firestore record: hostedVideos/{guid} { provider, ownerUid, title,
// trace, state, createdAt, updatedAt, durationSec?, maxResolution? } (no client rule matches it).

import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  bunnyHlsUrl, bunnyMp4Url, bunnyPreviewUrl, bunnyThumbnailUrl, isBunnyGuid, maxResolution, videoStatusState,
  webhookStatusState, type BunnyPrivateConfig, type BunnyStreamConfig,
} from '../services/bunnyStream/core';
import type { BunnyVideo, SignedPlayback, TusUploadAuth } from '../services/bunnyStream/server';
import { bunnyDocFields, lockerDocFields, lockerGuids } from '../services/video/playback';

export interface HostedVideoRecord {
  provider: 'bunny';
  ownerUid: string;
  title: string;
  trace?: string;
  state: string;
  createdAt: number;
  updatedAt: number;
  durationSec?: number;
  maxResolution?: number;
  /** 'private' = the token-locked library for locker films. Absent = the shared library. */
  library?: 'private';
}

/** What removing a locker film did to its hosted copy. */
export type LockerHostedResult = 'deleted' | 'none' | 'kept-in-use' | 'kept-no-owner-record';

export interface LockerDeps {
  /** These reads must THROW on a failed read: "could not look" must never pass for "not there". */
  getDoc: (videoId: string) => Promise<Record<string, any> | null>;
  getHosted: (guid: string) => Promise<HostedVideoRecord | null>;
  /** True when another record of the same owner still plays this hosted video. */
  usedElsewhere: (guid: string, videoId: string, uid: string) => Promise<boolean>;
  deleteDoc: (videoId: string) => Promise<boolean>;
  deleteVideo: (cfg: BunnyStreamConfig, guid: string) => Promise<void>;
}

export interface BunnyRouteDeps {
  config: () => BunnyStreamConfig | null;
  /** The token-locked library. Null/absent = not set up: private uploads and signed links answer 503 private_off. */
  privateConfig?: () => BunnyPrivateConfig | null;
  sign?: (cfg: BunnyPrivateConfig, guid: string) => SignedPlayback;
  locker?: LockerDeps;
  /** Runs before the upload handler: auth + capability checks (sets req.uid). */
  uploadGuards: RequestHandler[];
  /** Runs before the status handler: auth (sets req.uid). */
  readGuards: RequestHandler[];
  isAdmin: (req: Request) => Promise<boolean>;
  store: {
    get: (guid: string) => Promise<HostedVideoRecord | null>;
    set: (guid: string, rec: HostedVideoRecord) => Promise<boolean>;
    patch: (guid: string, fields: Partial<HostedVideoRecord>) => Promise<boolean>;
  };
  api: {
    createVideo: (cfg: BunnyStreamConfig, title: string, thumbnailTimeMs?: number) => Promise<BunnyVideo>;
    getVideo: (cfg: BunnyStreamConfig, guid: string) => Promise<BunnyVideo>;
    tusUploadAuth: (cfg: BunnyStreamConfig, guid: string) => TusUploadAuth;
  };
  now?: () => number;
}

export function playbackFor(cdnHost: string, guid: string, v?: Pick<BunnyVideo, 'hasMP4Fallback' | 'availableResolutions'>) {
  const top = maxResolution(v?.availableResolutions);
  const mp4Height = ([1080, 720, 480, 360, 240] as const).find(h => h <= top);
  return {
    hlsUrl: bunnyHlsUrl(cdnHost, guid),
    thumbnailUrl: bunnyThumbnailUrl(cdnHost, guid),
    previewUrl: bunnyPreviewUrl(cdnHost, guid),
    mp4Url: v?.hasMP4Fallback && mp4Height ? bunnyMp4Url(cdnHost, guid, mp4Height) : undefined,
  };
}

/** Patch that finishes a doc which was waiting on a Bunny upload (its muxUploadId is `bunny:<guid>`).
 *  Keeps the creator's own poster and any duration already measured from the local file. */
export function finishedDocPatch(cdnHost: string, guid: string, existing: Record<string, any>, v: Pick<BunnyVideo, 'width' | 'height' | 'length'>): Record<string, unknown> {
  const f = bunnyDocFields(guid, cdnHost);
  const shape = v.width > 0 && v.height > 0 ? (v.width / v.height < 0.9 ? 'VERTICAL' : v.width / v.height <= 1.1 ? 'SQUARE' : 'HORIZONTAL') : '';
  return {
    bunnyVideoId: f.bunnyVideoId, bunnyCdnHost: f.bunnyCdnHost, videoHost: f.videoHost,
    url: f.url, muxUploadId: null, status: 'ready',
    ...(existing.thumbnailUrl ? {} : { thumbnailUrl: f.thumbnailUrl }),
    ...(shape && !existing.aspectRatio ? { aspectRatio: shape } : {}),
    ...(!existing.duration && v.length > 0 ? { duration: Math.round(v.length) } : {}),
  };
}

/** Same job for a `personal_videos` doc. A film in the private library stores only its id, never an address. */
export function finishedLockerPatch(cdnHost: string, guid: string, isPrivate: boolean, existing: Record<string, any>, v: Pick<BunnyVideo, 'width' | 'height' | 'length'>): Record<string, unknown> {
  if (!isPrivate) return finishedDocPatch(cdnHost, guid, existing, v);
  return { ...lockerDocFields(guid), status: 'ready', ...(!existing.duration && v.length > 0 ? { duration: Math.round(v.length) } : {}) };
}

const privateOff = (res: Response) => res.status(503).json({ error: 'private_off' });
const off = (res: Response) => res.status(503).json({ error: 'bunny_off' });
const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

export function createBunnyStreamRouter(deps: BunnyRouteDeps): Router {
  const r = Router();
  const now = deps.now ?? Date.now;
  const privateCfg = () => deps.privateConfig?.() ?? null;
  const cfgFor = (rec: Pick<HostedVideoRecord, 'library'>): BunnyStreamConfig | null => (rec.library === 'private' ? privateCfg() : deps.config());

  r.get('/provider', (_req, res) => {
    const cfg = deps.config();
    res.set('Cache-Control', 'public, max-age=60');
    res.json(cfg ? { provider: 'bunny', cdnHost: cfg.cdnHost, ...(privateCfg() ? { privateReady: true } : {}) } : { provider: 'mux' });
  });

  r.post('/bunny/uploads', ...deps.uploadGuards, async (req: Request, res: Response) => {
    const wantsPrivate = req.body?.private === true;
    const cfg = wantsPrivate ? privateCfg() : deps.config();
    if (!cfg) return wantsPrivate ? privateOff(res) : off(res); // never quietly put a private film in the shared library
    const uid = (req as any).uid as string | undefined;
    if (!uid) return res.status(401).json({ error: 'Sign in to upload' });
    const title = String(req.body?.title || '').slice(0, 200);
    const trace = String(req.body?.trace || '').slice(0, 255);
    const thumb = Number(req.body?.thumbnailTimeMs);
    try {
      const video = await deps.api.createVideo(cfg, title, Number.isFinite(thumb) && thumb > 0 ? thumb : undefined);
      if (!isBunnyGuid(video?.guid)) throw new Error('Bunny returned no video id');
      const t = now();
      // Ownership is recorded BEFORE the browser gets upload rights, so no video is ever anonymous.
      const saved = await deps.store.set(video.guid, { provider: 'bunny', ownerUid: uid, title, trace, state: 'uploading', createdAt: t, updatedAt: t, ...(wantsPrivate ? { library: 'private' as const } : {}) });
      if (!saved) throw new Error('could not record the upload');
      res.json({ videoId: video.guid, tus: deps.api.tusUploadAuth(cfg, video.guid), ...(wantsPrivate ? {} : { playback: playbackFor(cfg.cdnHost, video.guid) }) });
    } catch (e: any) {
      console.error('[bunny] create upload:', e?.message);
      res.status(502).json({ error: 'Could not start the upload' });
    }
  });

  // Resume an interrupted upload: fresh signed headers for the SAME video (owner only, still uploading).
  // tus-js-client then continues from the last byte Bunny has.
  r.post('/bunny/uploads/:id/resume', ...deps.uploadGuards, async (req: Request, res: Response) => {
    if (!deps.config()) return off(res);
    const guid = req.params.id;
    if (!isBunnyGuid(guid)) return res.status(400).json({ error: 'Bad video id' });
    const uid = (req as any).uid as string | undefined;
    if (!uid) return res.status(401).json({ error: 'Sign in to upload' });
    const rec = await deps.store.get(guid);
    if (!rec) return res.status(404).json({ error: 'Not found' });
    if (rec.ownerUid !== uid) return res.status(403).json({ error: 'Not your upload' });
    if (rec.state !== 'uploading') return res.status(409).json({ error: 'Upload already finished' });
    const cfg = cfgFor(rec);
    if (!cfg) return privateOff(res);
    res.json({ videoId: guid, tus: deps.api.tusUploadAuth(cfg, guid), ...(rec.library === 'private' ? {} : { playback: playbackFor(cfg.cdnHost, guid) }) });
  });

  r.get('/bunny/videos/:id', ...deps.readGuards, async (req: Request, res: Response) => {
    if (!deps.config()) return off(res);
    const guid = req.params.id;
    if (!isBunnyGuid(guid)) return res.status(400).json({ error: 'Bad video id' });
    const uid = (req as any).uid as string | undefined;
    const rec = await deps.store.get(guid);
    if (!rec) return res.status(404).json({ error: 'Not found' });
    if (rec.ownerUid !== uid && !(await deps.isAdmin(req))) return res.status(403).json({ error: 'Not your video' });
    const cfg = cfgFor(rec);
    if (!cfg) return privateOff(res);
    try {
      const v = await deps.api.getVideo(cfg, guid);
      const state = videoStatusState(v.status);
      const fields: Partial<HostedVideoRecord> = { state, updatedAt: now(), durationSec: v.length || undefined, maxResolution: maxResolution(v.availableResolutions) || undefined };
      if (state !== rec.state) await deps.store.patch(guid, defined(fields));
      res.json({
        videoId: guid, state, encodeProgress: v.encodeProgress, durationSec: v.length, width: v.width, height: v.height,
        maxResolution: fields.maxResolution, ...(rec.library === 'private' ? { library: 'private' } : state === 'ready' ? playbackFor(cfg.cdnHost, guid, v) : {}),
      });
    } catch (e: any) {
      console.error('[bunny] status:', e?.message);
      res.status(502).json({ error: 'Could not read video status' });
    }
  });

  // Signed links to a private film. The owner only: not admins, and never decided from the client-written doc.
  r.get('/bunny/videos/:id/play', ...deps.readGuards, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    const cfg = privateCfg();
    if (!cfg || !deps.sign) return privateOff(res);
    const guid = req.params.id;
    if (!isBunnyGuid(guid)) return res.status(400).json({ error: 'Bad video id' });
    const uid = (req as any).uid as string | undefined;
    if (!uid) return res.status(401).json({ error: 'Sign in to watch' });
    const rec = await deps.store.get(guid);
    // One answer for "not there" and "not yours", so nobody can probe for other people's films.
    if (!rec || rec.library !== 'private' || rec.ownerUid !== uid) return res.status(404).json({ error: 'Not found' });
    res.json(deps.sign(cfg, guid));
  });

  // Remove a locker film. The hosted copy goes first: if that fails the record stays and the owner can try again,
  // so a film can never be left behind with nothing pointing at it.
  r.delete('/locker/:videoId', ...deps.readGuards, async (req: Request, res: Response) => {
    const locker = deps.locker;
    if (!locker) return off(res);
    const videoId = String(req.params.videoId || '');
    if (!/^[\w-]{1,80}$/.test(videoId)) return res.status(400).json({ error: 'Bad video id' });
    const uid = (req as any).uid as string | undefined;
    if (!uid) return res.status(401).json({ error: 'Sign in first' });
    try {
      const doc = await locker.getDoc(videoId);
      if (!doc || doc.ownerId !== uid) return res.status(404).json({ error: 'Not found' });
      let hosted: LockerHostedResult = 'none';
      for (const guid of lockerGuids(doc)) {
        // The owner writes their own locker doc, so its video id proves nothing: hostedVideos (server-written) decides.
        const rec = await locker.getHosted(guid);
        if (!rec) { hosted = 'kept-no-owner-record'; console.warn('[locker] no owner record, hosted copy kept:', guid); continue; }
        if (rec.ownerUid !== uid) return res.status(403).json({ error: 'Not your video' });
        if (rec.state === 'deleted') { hosted = 'deleted'; continue; }
        if (await locker.usedElsewhere(guid, videoId, uid)) { hosted = 'kept-in-use'; continue; }
        const cfg = cfgFor(rec);
        if (!cfg) return rec.library === 'private' ? privateOff(res) : off(res);
        await locker.deleteVideo(cfg, guid);
        await deps.store.patch(guid, { state: 'deleted', updatedAt: now() });
        hosted = 'deleted';
      }
      if (!(await locker.deleteDoc(videoId))) throw new Error('record not deleted');
      res.json({ ok: true, hosted });
    } catch (e: any) {
      console.error('[locker] delete:', e?.message);
      res.status(502).json({ error: 'Could not remove this film. Try again.' });
    }
  });

  return r;
}

/** POST /api/bunny/webhook — mount with express.raw({ type: '*\/*' }) so req.body is the exact bytes.
 *  The payload is only a hint: state is re-read from Bunny's API, never taken from the body. */
export function bunnyWebhookHandler(deps: Pick<BunnyRouteDeps, 'config' | 'privateConfig' | 'store' | 'api' | 'now'> & {
  verify: (raw: Buffer, headers: Request['headers'], key: string) => boolean;
  /** Finish whatever docs were waiting on this upload (server side, so a closed tab doesn't matter). Must be idempotent. */
  onReady?: (cfg: BunnyStreamConfig, guid: string, v: BunnyVideo, rec: HostedVideoRecord) => Promise<void>;
}): RequestHandler {
  const now = deps.now ?? Date.now;
  return async (req, res) => {
    const shared = deps.config();
    if (!shared) return off(res);
    const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    // Each library signs with its own key; the key that fits says which library is speaking.
    const cfg = [shared, deps.privateConfig?.()].find(c => c && deps.verify(raw, req.headers, c.readOnlyKey));
    if (!cfg) return res.status(401).json({ error: 'Bad signature' });
    let body: any;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Bad JSON' }); }
    if (body?.IsLiveStreamWebhook) return res.json({ ok: true, ignored: 'live' });
    if (String(body?.VideoLibraryId) !== cfg.libraryId) return res.json({ ok: true, ignored: 'library' });
    const guid = body?.VideoGuid;
    if (!isBunnyGuid(guid)) return res.status(400).json({ error: 'Bad video id' });
    const hinted = webhookStatusState(Number(body?.Status));
    if (hinted === null) return res.json({ ok: true, ignored: 'status' });
    const rec = await deps.store.get(guid);
    if (!rec) return res.json({ ok: true, ignored: 'unknown video' }); // not created through Plajah
    try {
      if (hinted === 'deleted') { await deps.store.patch(guid, { state: 'deleted', updatedAt: now() }); return res.json({ ok: true }); }
      const v = await deps.api.getVideo(cfg, guid);
      const state = videoStatusState(v.status);
      await deps.store.patch(guid, defined({ state, updatedAt: now(), durationSec: v.length || undefined, maxResolution: maxResolution(v.availableResolutions) || undefined }));
      if (state === 'ready' && deps.onReady) await deps.onReady(cfg, guid, v, rec);
      res.json({ ok: true });
    } catch (e: any) {
      console.error('[bunny] webhook:', e?.message);
      res.status(500).json({ error: 'retry' }); // 5xx → Bunny retries (30 s … 2 h)
    }
  };
}
