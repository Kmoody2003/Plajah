// Museum proxy: holds the Smithsonian / Europeana keys server-side so the browser never needs them.
// GET /api/museum/artifacts?q=&sources=smithsonian,europeana&limit=&only3d=1
import express from 'express';
import { REGIONS, type MuseumRegion } from '../services/museum/regions';
import { searchArtifacts, fetchArtifacts3D, type ArtifactSource } from '../services/artifactsService';
import { searchArtworks } from '../services/artMuseumService';
import { fromNasa, type Found } from '../services/drawings/archive';

const ALLOWED: ArtifactSource[] = ['met', 'artic', 'cleveland', 'opencontext', 'smithsonian', 'europeana', 'commons', 'loc', 'harvard', 'rijks', 'nga', 'dpla', 'wellcome', 'jps', 'npm'];
const cache = new Map<string, { at: number; artifacts: unknown[] }>();
const TTL_MS = 10 * 60 * 1000;

export function createMuseumRouter(opts: { limiter?: express.RequestHandler } = {}) {
  const router = express.Router();
  // Same idea for the gallery / education rails (ArtWork shape, with museum content tags for the
  // fail-closed education filter). GET /api/museum/art?q=&limit=&sources=artic,met&edu=1
  const artCache = new Map<string, { at: number; works: unknown[] }>();
  router.get('/api/museum/art', opts.limiter ?? ((_q, _r, n) => n()), async (req, res) => {
    const q = String(req.query.q ?? '').slice(0, 200);
    const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 24));
    const sources = String(req.query.sources ?? 'artic,met').split(',').filter((s): s is 'artic' | 'met' => s === 'artic' || s === 'met');
    const educationSafe = req.query.edu === '1';
    const key = `${q}|${limit}|${sources.join(',')}|${educationSafe}`;
    const hit = artCache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return res.json({ works: hit.works });
    const works = await searchArtworks(q, { limit, sources: sources.length ? sources : undefined, educationSafe });
    if (works.length) artCache.set(key, { at: Date.now(), works });
    res.set('Cache-Control', 'public, max-age=300').json({ works });
  });
  // The NGA dataset takes ~20s to download and index on first use; warm it shortly after boot in production.
  if (process.env.NODE_ENV === 'production') setTimeout(() => { import('../services/museum/ngaIndex').then(m => m.searchNga('warm', 1)).catch(() => {}); }, 30_000).unref?.();
  router.get('/api/museum/artifacts', opts.limiter ?? ((_q, _r, n) => n()), async (req, res) => {
    const q = String(req.query.q ?? '').slice(0, 200);
    const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 24));
    const sources = String(req.query.sources ?? '').split(',').filter((s): s is ArtifactSource => (ALLOWED as string[]).includes(s));
    const only3d = req.query.only3d === '1';
    const region = String(req.query.region ?? '') in REGIONS ? (String(req.query.region) as MuseumRegion) : undefined;
    const key = `${q}|${limit}|${sources.join(',')}|${only3d}|${region ?? ''}|${Number(req.query.metDept) || ''}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return res.json({ artifacts: hit.artifacts });
    const artifacts = only3d
      ? await fetchArtifacts3D(q, { limit })
      : await searchArtifacts(q, { limit, sources: sources.length ? sources : undefined, region, metDepartmentId: Number(req.query.metDept) || undefined });
    if (artifacts.length) cache.set(key, { at: Date.now(), artifacts });
    res.set('Cache-Control', 'public, max-age=300').json({ artifacts });
  });
  // NASA's report server does not let browsers ask it directly, so its searches come through here.
  // Only reports it marks public, free to use and outside export control are passed on.
  const reports = new Map<string, { at: number; found: Found }>();
  router.get('/api/museum/reports', opts.limiter ?? ((_q, _r, n) => n()), async (req, res) => {
    const q = String(req.query.q ?? '').trim().slice(0, 120), page = Math.min(40, Math.max(1, Number(req.query.page) || 1)), key = `${page}|${q.toLowerCase()}`;
    if (!q) return res.json({ drawings: [], total: 0, more: false });
    const hit = reports.get(key); if (hit && Date.now() - hit.at < 6 * TTL_MS) return res.json(hit.found);
    try {
      const r = await fetch(`https://ntrs.nasa.gov/api/citations/search?${new URLSearchParams({ q, 'page.size': '25', 'page.from': String((page - 1) * 25) })}`, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(String(r.status));
      const d: any = await r.json(), total = Number(d.stats?.total) || 0, found: Found = { drawings: (d.results ?? []).map(fromNasa).filter(Boolean), total, more: page * 25 < total && page < 40 };
      if (reports.size > 500) reports.delete(reports.keys().next().value!);
      reports.set(key, { at: Date.now(), found }); res.set('Cache-Control', 'public, max-age=300').json(found);
    } catch { res.status(502).json({ error: 'NASA is not answering right now.' }); }
  });
  return router;
}
