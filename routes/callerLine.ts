// routes/callerLine.ts — call into a live production (Stage or the video switcher) from a person's, organization's or club's page.
//
//   GET  /mine                     lines I may run (me, my organizations, my clubs)
//   GET  /:kind/:id                is this line open? (public: what the "Call in" button on a page asks)
//   POST /:kind/:id/open {title}   production team: open the line; also the heartbeat that keeps it open
//   POST /:kind/:id/close
//   POST /:kind/:id/desk           production team: LiveKit token as a producer (works before the line is open)
//   POST /:kind/:id/call           a caller: LiveKit token, only while the line is open
//   POST /:kind/:id/remove {identity}   take a caller off and keep them off this line today
//
// Who is a producer is written by this server into the signed token (metadata.role); clients trust only that.
// callerLines/{kind_id} is written here only. A line nobody keeps alive closes by itself.
import express, { Router, type Request, type Response } from 'express';
import { mintJoinToken, type LiveKitConfig } from '../services/meetings/livekitServer';

export type LineKind = 'user' | 'org' | 'club';
export interface CallerLineDeps {
  verify(token: string): Promise<string | null>;
  get(path: string): Promise<Record<string, any> | null>;
  patch(path: string, data: Record<string, unknown>): Promise<boolean>;
  user(uid: string): Promise<{ name: string; photo?: string; isChild?: boolean } | null>;
  canRun(uid: string, kind: LineKind, id: string): Promise<boolean>;
  mine(uid: string): Promise<Array<{ kind: LineKind; id: string; name: string }>>;
  blockedFor(uid: string): Promise<Set<string>>;
  livekit(): LiveKitConfig | null;
  removeFromRoom(room: string, identity: string): Promise<void>;
  now?(): number;
}
export const LINE_ALIVE_MS = 90_000, BAN_MS = 24 * 3600_000, MAX_REMOVED = 200;
const KINDS: LineKind[] = ['user', 'org', 'club'];
export const lineRoom = (kind: string, id: string) => `callin-${kind}-${id}`;

export function createCallerLineRouter(d: CallerLineDeps): Router {
  const r = Router(), now = () => d.now?.() ?? Date.now();
  r.use(express.json({ limit: '4kb' }));
  const uidOf = async (req: Request) => { const h = String(req.headers.authorization || ''); return h.startsWith('Bearer ') ? d.verify(h.slice(7)) : null; };
  const line = (req: Request) => { const kind = String(req.params.kind ?? '') as LineKind, id = String(req.params.id ?? ''); return KINDS.includes(kind) && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? { kind, id, path: `callerLines/${kind}_${id}` } : null; };
  const isOpen = (x: Record<string, any> | null) => !!x?.open && now() - Number(x.aliveAt || 0) < LINE_ALIVE_MS;
  const wrap = (f: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => { f(req, res).catch(e => { console.error('[callers]', e?.message || e); if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Try again.' }); }); };
  /** The signed-in member of the production team, or null after answering. */
  const team = async (req: Request, res: Response) => {
    const l = line(req), uid = await uidOf(req);
    if (!l) { res.status(400).json({ error: 'Unknown line' }); return null; }
    if (!uid) { res.status(401).json({ error: 'Sign in first' }); return null; }
    if (!await d.canRun(uid, l.kind, l.id)) { res.status(403).json({ error: 'Only the production team can do that' }); return null; }
    return { ...l, uid };
  };
  const token = (cfg: LiveKitConfig, room: string, identity: string, name: string, role: 'producer' | 'caller', uid: string) =>
    ({ url: cfg.url, token: mintJoinToken(cfg, { room, identity, name, metadata: JSON.stringify({ role, uid }), ttlSeconds: 6 * 3600 }, now()), identity });

  r.get('/mine', wrap(async (req, res) => { const uid = await uidOf(req); if (!uid) return res.status(401).json({ error: 'Sign in first' }); res.json({ lines: await d.mine(uid) }); }));
  r.get('/:kind/:id', wrap(async (req, res) => { const l = line(req); if (!l) return res.status(400).json({ error: 'Unknown line' }); const x = await d.get(l.path), open = isOpen(x); res.json({ open, title: open ? String(x!.title || '') : '' }); }));
  r.post('/:kind/:id/open', wrap(async (req, res) => {
    const t = await team(req, res); if (!t) return; if (!d.livekit()) return res.status(503).json({ error: 'Live calls are off right now' });
    const x = await d.get(t.path), fresh = !isOpen(x), title = String(req.body?.title ?? '').trim().slice(0, 90);
    if (!await d.patch(t.path, { open: true, title, aliveAt: now(), openedBy: t.uid, ...(fresh ? { openedAt: now() } : {}) })) return res.status(503).json({ error: 'The line could not be opened. Try again.' });
    res.json({ open: true });
  }));
  r.post('/:kind/:id/close', wrap(async (req, res) => { const t = await team(req, res); if (!t) return; if (!await d.patch(t.path, { open: false })) return res.status(503).json({ error: 'The line could not be closed. Try again.' }); res.json({ open: false }); }));
  r.post('/:kind/:id/desk', wrap(async (req, res) => {
    const t = await team(req, res); if (!t) return; const cfg = d.livekit(); if (!cfg) return res.status(503).json({ error: 'Live calls are off right now' });
    const me = await d.user(t.uid); res.json(token(cfg, lineRoom(t.kind, t.id), `p:${t.uid}:${Math.random().toString(36).slice(2, 8)}`, me?.name || 'Production', 'producer', t.uid));
  }));
  r.post('/:kind/:id/call', wrap(async (req, res) => {
    const l = line(req), uid = await uidOf(req); if (!l) return res.status(400).json({ error: 'Unknown line' }); if (!uid) return res.status(401).json({ error: 'Sign in to call in' });
    const cfg = d.livekit(); if (!cfg) return res.status(503).json({ error: 'Live calls are off right now' });
    const x = await d.get(l.path); if (!isOpen(x)) return res.status(409).json({ error: 'The line is closed right now' });
    const me = await d.user(uid); if (!me) return res.status(403).json({ error: 'Finish setting up your account first' });
    if (me.isChild) return res.status(403).json({ error: 'Calling in is not available on child accounts' });
    const gone = (Array.isArray(x!.removed) ? x!.removed : []) as Array<{ uid: string; at: number }>;
    if (gone.some(g => g.uid === uid && now() - g.at < BAN_MS)) return res.status(403).json({ error: 'You can’t call this line right now' });
    const owner = l.kind === 'user' ? l.id : String(x!.openedBy || ''); if ((await d.blockedFor(uid)).has(owner)) return res.status(403).json({ error: 'You can’t call this line right now' });
    res.json(token(cfg, lineRoom(l.kind, l.id), `c:${uid}`, me.name, 'caller', uid));
  }));
  r.post('/:kind/:id/remove', wrap(async (req, res) => {
    const t = await team(req, res); if (!t) return; const who = String(req.body?.identity ?? ''); if (!/^c:[A-Za-z0-9_-]{1,128}$/.test(who)) return res.status(400).json({ error: 'Only callers can be removed' });
    const x = await d.get(t.path), kept = ((Array.isArray(x?.removed) ? x!.removed : []) as Array<{ uid: string; at: number }>).filter(g => now() - g.at < BAN_MS && g.uid !== who.slice(2)).slice(-MAX_REMOVED + 1);
    const kept2 = await d.patch(t.path, { removed: [...kept, { uid: who.slice(2), at: now() }] }); await d.removeFromRoom(lineRoom(t.kind, t.id), who); res.json({ ok: kept2 });
  }));
  return r;
}
