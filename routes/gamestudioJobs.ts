// Game Studio tools for platform admins: jobs, the asset library and Character Forge. Mounted behind
// authMiddleware + requireVerifiedAdmin in server.ts. They run where the GPU and Python envs are (the local
// server or the desktop app); on Cloud Run (K_SERVICE set) they're off unless STUDIO_JOBS=1.
//
// /api/gamestudio/jobs
//   GET  /kinds  ·  GET /  ·  POST / { kind, inputs }  ·  GET /:id  ·  GET /:id/events (SSE)  ·  POST /:id/cancel
// /api/gamestudio/library
//   GET  /?kind=&q=  ·  GET /:id  ·  GET /:id/file?v=  ·  POST / { kind, name, file, tags }  ·  DELETE /:id (to trash)
// /api/gamestudio/forge
//   GET  /  ·  GET /kits  ·  GET /:id  ·  GET /:id/art/:which  ·  POST / (new character from art)

import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { JOB_KINDS, insideRoots } from '../services/gamestudio/jobs/kinds';
import type { JobEvent } from '../services/gamestudio/jobs/queue';
import { listForgeCharacters, studioHost, type StudioHost } from '../services/gamestudio/host';
import { ASSET_KINDS, type AssetKind } from '../services/gamestudio/library/schema';
import { artServable, checkNewCharacter, createForgeCharacter, forgeCharacterState } from '../services/gamestudio/forge/state';

export { listForgeCharacters };

const offOnCloud = (host: StudioHost) => (_req: Request, res: Response, next: NextFunction) => {
  if (!host.enabled) return res.status(503).json({ error: 'Studio tools run on the Plajah desktop app or the local server, where the GPU tools are installed.' });
  next();
};

const MIME: Record<string, string> = { '.glb': 'model/gltf-binary', '.vrm': 'model/gltf-binary', '.json': 'application/json', '.bvh': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ktx2': 'image/ktx2' };
const sendFile = (res: Response, file: string) => {
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=60');
  fs.createReadStream(file).on('error', () => res.status(404).end()).pipe(res);
};

export function createGameStudioJobsRouter(host: StudioHost = studioHost()): Router {
  const { env, queue } = host;
  const r = Router();
  r.use(offOnCloud(host));

  r.get('/kinds', (_req, res) => {
    const chars = listForgeCharacters(env);
    res.json({ kinds: JOB_KINDS.map(k => ({ id: k.id, title: k.title, blurb: k.blurb, room: k.room, gpu: k.gpu,
      inputs: k.inputs.map(i => ({ ...i, options: i.options === 'forge-characters' ? chars : i.options })) })) });
  });

  r.get('/', (_req, res) => { res.json({ jobs: queue.list() }); });

  r.post('/', (req: Request, res: Response) => {
    const kind = String(req.body?.kind ?? '');
    const out = queue.start(kind, (req.body?.inputs && typeof req.body.inputs === 'object') ? req.body.inputs : {}, (req as any).uid);
    if ('errors' in out) return res.status(400).json({ errors: out.errors });
    res.status(201).json({ job: out.job });
  });

  r.get('/:id', (req, res) => {
    const j = queue.get(req.params.id);
    if (!j) return res.status(404).json({ error: 'No job with that id (finished jobs are kept for a while, then dropped).' });
    res.json({ job: j });
  });

  r.get('/:id/events', (req, res) => {
    const j = queue.get(req.params.id);
    if (!j) return res.status(404).json({ error: 'No job with that id.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const send = (e: JobEvent) => { res.write(`data: ${JSON.stringify(e)}\n\n`); };
    send({ type: 'snapshot', job: j });
    const finished = (s: string) => s === 'done' || s === 'failed' || s === 'cancelled';
    if (finished(j.status)) return res.end();
    const off = queue.subscribe(e => {
      if (('id' in e ? e.id : e.job.id) !== j.id) return;
      send(e);
      if (e.type === 'status' && finished(e.status)) { off(); clearInterval(ping); res.end(); }
    });
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => { off(); clearInterval(ping); });
  });

  r.post('/:id/cancel', (req, res) => {
    if (!queue.cancel(req.params.id)) return res.status(409).json({ error: 'That job has already finished.' });
    res.json({ ok: true });
  });

  return r;
}

export function createGameStudioLibraryRouter(host: StudioHost = studioHost()): Router {
  const { library, env } = host;
  const r = Router();
  r.use(offOnCloud(host));

  r.get('/', (req, res) => {
    const kind = ASSET_KINDS.includes(req.query.kind as AssetKind) ? req.query.kind as AssetKind : undefined;
    res.json({ assets: library.list({ kind, text: typeof req.query.q === 'string' ? req.query.q : undefined }), root: library.root });
  });
  r.get('/:id', (req, res) => {
    const a = library.get(req.params.id);
    return a ? res.json({ asset: a }) : res.status(404).json({ error: 'Not in the library.' });
  });
  r.get('/:id/file', (req, res) => {
    const f = library.filePath(req.params.id, req.query.v ? Number(req.query.v) : undefined);
    if (!f || !fs.existsSync(f)) return res.status(404).json({ error: 'That file is missing from the library folder.' });
    sendFile(res, f);
  });
  r.post('/', (req, res) => {
    const file = String(req.body?.file ?? '');
    if (!insideRoots(file, env.roots)) return res.status(400).json({ errors: ['The file must be inside the project or the asset folders on D:.'] });
    const out = library.addFile({ kind: req.body?.kind, name: String(req.body?.name ?? ''), file: path.resolve(file), tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [], source: { pipeline: 'added-by-hand' } });
    if ('errors' in out) return res.status(400).json({ errors: out.errors });
    res.status(201).json({ asset: out.asset });
  });
  // A picture to make something from (a photo for a prop, a sheet of drawings): saved beside the library, returns its path.
  const uploads = path.join(path.dirname(library.root), 'uploads');
  const DATA = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/;
  const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'model/gltf-binary': '.glb', 'application/octet-stream': '.glb', 'text/plain': '.bvh' };
  const saveData = (dataUrl: unknown, base: string): string | null => {
    const m = DATA.exec(String(dataUrl ?? ''));
    if (!m || !EXT[m[1]]) return null;
    fs.mkdirSync(uploads, { recursive: true });
    const file = path.join(uploads, `${base.replace(/[^a-z0-9-]+/gi, '-').slice(0, 40) || 'upload'}-${Date.now().toString(36)}${EXT[m[1]]}`);
    fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    return file;
  };
  r.post('/source', (req, res) => {
    const file = saveData(req.body?.dataUrl, String(req.body?.name ?? 'source'));
    if (!file || !/\.(png|jpg)$/.test(file)) return res.status(400).json({ error: 'Send a PNG or JPG picture.' });
    res.status(201).json({ path: file });
  });
  // A model made in the browser (a sheet build, a sculpt, a kit piece) goes on the shelf.
  r.post('/upload', (req, res) => {
    const file = saveData(req.body?.dataUrl, String(req.body?.name ?? 'asset'));
    if (!file) return res.status(400).json({ errors: ['Send a model as a GLB, or a motion as a BVH.'] });
    const out = library.addFile({ kind: req.body?.kind, name: String(req.body?.name ?? ''), file, score: Number.isFinite(req.body?.score) ? req.body.score : undefined,
      tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String).slice(0, 12) : [],
      source: { pipeline: String(req.body?.pipeline ?? 'uploaded').slice(0, 40), art: Array.isArray(req.body?.art) ? req.body.art.map(String).slice(0, 6) : undefined, settings: typeof req.body?.settings === 'object' ? req.body.settings : undefined } });
    try { fs.unlinkSync(file); } catch { /* the library has its own copy */ }
    if ('errors' in out) return res.status(400).json({ errors: out.errors });
    res.status(201).json({ asset: out.asset });
  });
  r.delete('/:id', (req, res) => (library.remove(req.params.id) ? res.json({ ok: true, note: 'Moved to the library trash.' }) : res.status(404).json({ error: 'Not in the library.' })));
  return r;
}

export function createGameStudioForgeRouter(host: StudioHost = studioHost()): Router {
  const { env } = host;
  const r = Router();
  r.use(offOnCloud(host));
  const kits = async () => Object.keys((await import('../services/argilla/creature/wardrobe')).KIT_PRESETS);

  r.get('/', (_req, res) => { res.json({ characters: listForgeCharacters(env).map(id => forgeCharacterState(env, id)).filter(Boolean) }); });
  r.get('/kits', async (_req, res) => { res.json({ kits: await kits() }); });
  r.get('/:id', (req, res) => {
    const s = forgeCharacterState(env, req.params.id);
    return s ? res.json({ character: s }) : res.status(404).json({ error: 'No Forge character with that id.' });
  });
  r.get('/:id/art/:which', (req, res) => {
    const s = forgeCharacterState(env, req.params.id);
    const which = req.params.which as 'portrait' | 'turnaround' | 'flatLay';
    const p = s?.art[which];
    if (!s || !['portrait', 'turnaround', 'flatLay'].includes(which) || !artServable(env, p)) return res.status(404).json({ error: 'No art there.' });
    sendFile(res, p!);
  });
  r.get('/:id/model', (req, res) => {
    const s = forgeCharacterState(env, req.params.id);
    if (!s?.model.exists || !insideRoots(s.model.path, env.roots)) return res.status(404).json({ error: 'This character has not been built yet.' });
    sendFile(res, s.model.path);
  });
  r.post('/', async (req, res) => {
    const errors = checkNewCharacter(req.body ?? {}, await kits(), listForgeCharacters(env));
    if (errors.length) return res.status(400).json({ errors });
    try { res.status(201).json({ character: createForgeCharacter(env, req.body) }); }
    catch (e: any) { res.status(500).json({ error: `Couldn't save the character: ${e?.message ?? e}` }); }
  });
  return r;
}
