// /api/gamestudio/jobs — Studio jobs for platform admins (services/gamestudio/jobs). Mounted behind
// authMiddleware + requireVerifiedAdmin in server.ts. Jobs run where the GPU and Python envs are: the local
// server or the desktop app. On Cloud Run (K_SERVICE set) they're off unless STUDIO_JOBS=1.
//
//   GET  /kinds              job kinds with their inputs (Forge characters filled in)
//   GET  /                   recent jobs
//   POST /                   { kind, inputs } → { job } | 400 { errors }
//   GET  /:id                one job
//   GET  /:id/events         Server-Sent Events: snapshot, then log/progress/status
//   POST /:id/cancel         stop it

import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { JOB_KINDS, defaultJobEnv, type JobEnv } from '../services/gamestudio/jobs/kinds';
import { createJobQueue, type JobEvent, type JobQueue } from '../services/gamestudio/jobs/queue';

export function listForgeCharacters(env: JobEnv): string[] {
  const dir = path.join(env.repo, 'scripts', 'eraclash3d', 'characters');
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'forge.json')))
      .map(d => d.name).sort();
  } catch { return []; }
}

export interface JobsRouterDeps { queue?: JobQueue; env?: JobEnv; enabled?: boolean }

export function createGameStudioJobsRouter(deps: JobsRouterDeps = {}): Router {
  const env = deps.env ?? defaultJobEnv();
  const enabled = deps.enabled ?? (!process.env.K_SERVICE || process.env.STUDIO_JOBS === '1');
  const queue = deps.queue ?? createJobQueue({ env, forgeCharacters: () => listForgeCharacters(env) });
  const r = Router();

  r.use((_req, res, next) => {
    if (!enabled) return res.status(503).json({ error: 'Studio jobs run on the Plajah desktop app or the local server, where the GPU tools are installed.' });
    next();
  });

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
