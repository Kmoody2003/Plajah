// A narrow relay for reading public OSF projects. OSF lets a web page read it only with a key, so people without one come through here.
// It fetches a short list of read-only OSF addresses and nothing else, never sees anyone's key, and keeps nothing beyond a few minutes.
// OSF_TOKEN is optional: a key from an OSF account that owns nothing, which raises OSF's hourly limit for everybody.
import type express from 'express';
import { Refused } from './museionKit';

const API = /^\/v2\/(nodes|wikis)\/(?:[a-z0-9]{5}\/(?:(?:files\/osfstorage\/(?:[a-z0-9]+\/)?|wikis\/|logs\/|registrations\/|contributors\/|bibliographic_contributors\/|content\/|children\/)?)?)?$/i;
const FILE = /^\/v1\/resources\/[a-z0-9]{5}\/providers\/osfstorage\/[a-z0-9]{10,40}$/i;
const STORE = /^[\w.-]+\.(oraclecloud\.com|googleapis\.com|amazonaws\.com)$/i, MAX = 12_000_000, KEEP = 10 * 60_000, ROOM = 60_000_000;
export type RawFetch = (url: string, init: RequestInit) => Promise<Response>;

export function osfAddress(v: unknown, kind: 'api' | 'file'): URL {
  let u: URL; try { u = new URL(String(v ?? '')); } catch { throw new Refused(400, 'That is not an OSF address.'); }
  const ok = u.protocol === 'https:' && !u.port && !u.username && !u.password && (kind === 'api' ? u.hostname === 'api.osf.io' && API.test(u.pathname) : u.hostname === 'files.osf.io' && FILE.test(u.pathname));
  if (!ok) throw new Refused(400, 'That is not an OSF address.');
  u.hash = ''; if (kind === 'file') u.search = ''; u.searchParams.delete('view_only'); return u;
}
async function bounded(r: Response): Promise<Buffer> {
  const out: Uint8Array[] = []; let n = 0; const rd = r.body?.getReader(); if (!rd) return Buffer.alloc(0);
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > MAX) { void rd.cancel(); throw new Refused(413, 'OSF sent a page that is too large to bring in.'); } out.push(value); } return Buffer.concat(out);
}

export function addOsf(r: express.Router, { member, spend, now, fetch: f = fetch, token = process.env.OSF_TOKEN }: { member: (req: express.Request) => Promise<{ uid: string }>; spend: (uid: string, what: string) => void; now: () => number; fetch?: RawFetch; token?: string }) {
  const kept = new Map<string, { at: number; status: number; type: string; body: Buffer }>(); let held = 0, busy = 0;
  const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const route = (go: (req: express.Request, res: express.Response) => Promise<void>): express.RequestHandler => async (req, res) => { let mine = false; try {
    const me = await member(req); spend(me.uid, 'osf'); if (busy >= 24) throw new Refused(503, 'Many people are bringing projects in right now. Try again in a minute.'); busy++; mine = true; await go(req, res);
  } catch (e: any) { if (!res.headersSent) res.status(e instanceof Refused ? e.status : 502).json({ error: e instanceof Refused ? e.message : 'Could not reach OSF. Try again shortly.' }); } finally { if (mine) busy--; } };
  r.get('/osf/read', route(async (req, res) => {
    const u = osfAddress(req.query.u, 'api').toString(), t = now(); let x = kept.get(u);
    if (!x || t - x.at > KEEP) {
      const got = await f(u, { headers: { Accept: u.includes('/content/') ? '*/*' : 'application/vnd.api+json', ...auth }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
      const old = x; x = { at: t, status: got.status, type: got.headers.get('content-type')?.includes('json') ? 'application/json' : 'text/plain', body: await bounded(got) };
      if (old && kept.delete(u)) held -= old.body.length;
      if (got.ok) { kept.set(u, x); held += x.body.length; for (const [k, v] of kept) { if (held <= ROOM) break; kept.delete(k); held -= v.body.length; } }
    }
    res.status(x.status).set({ 'Content-Type': `${x.type}; charset=utf-8`, 'X-From-Osf': '1', ...(token ? { 'X-Osf-Room': '1' } : {}), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).send(x.body);
  }));
  // Where a public file really is. The browser then downloads it from OSF's storage, so no file passes through Plajah's server.
  r.get('/osf/file', route(async (req, res) => {
    const got = await f(osfAddress(req.query.u, 'file').toString(), { headers: auth, redirect: 'manual', signal: AbortSignal.timeout(20_000) }), to = got.headers.get('location'); void got.body?.cancel().catch(() => {});
    if (got.status === 302 && to) { const u = new URL(to); if (u.protocol === 'https:' && STORE.test(u.hostname)) return void res.json({ url: to }); }
    throw new Refused(got.status === 404 || got.status === 410 ? 404 : 502, got.status === 429 ? 'OSF says it has had too many requests' : 'OSF would not hand this file over');
  }));
}
