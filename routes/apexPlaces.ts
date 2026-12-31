// Real businesses in Apex: claiming a storefront, approving it, and what a player's game may load.
// Rules: services/apexPlaces/core.ts. Plan: docs/APEX_REAL_BUSINESSES_PLAN.md. Off unless APEX_PLACES=on.
//
//   GET  /api/apex/places               the game: approved storefronts, for known adults only; an empty list for everybody else
//   GET  /api/apex/places/mine          signed in: which storefronts are free, and the caller's own
//   POST /api/apex/places/claim         signed in: { do: 'hold' | 'submit' | 'release', slot, owner: { kind, id }, look? }
//   GET  /api/admin/apex/places         admins: everything
//   POST /api/admin/apex/places/:slot   admins: { do: 'approve' | 'decline' | 'takedown', reason?, checks?, look? }
//   POST /api/admin/apex/places-lift    admins: { owner }: a page that was taken down may ask again
//
// Storage: apexPlaces/{street}, one JSON text, server only (default deny, so no Firestore rule). Every change is a compare-and-set
// on the whole street, so two people can't take one storefront. No route here touches money.
import express from 'express';
import { fsCommit, fsGet, fsGetUser, fsGetVersioned, verifyIdToken } from '../services/firebaseAdminRest';
import { recordAdminAudit } from './adminPlatform';
import {
  approve, audienceOf, current, decline, hold, lift, lookKey, parseStreet, publicPlace, readLook, readOwner, readProductIds, release, runsPage, SLOTS, STREET, submit, takedown,
  emptyStreet, type Owner, type PublicPlace, type Result, type Street,
} from '../services/apexPlaces/core';

export interface ApexPlacesDeps {
  authMiddleware: express.RequestHandler;
  requireAdmin: express.RequestHandler;
  limiter?: express.RequestHandler;
  enabled?: () => boolean;
  /** The caller of the public list, or null. A bad or missing token is null, never an error. */
  uidOf?: (req: express.Request) => Promise<string | null>;
  user?: (uid: string) => Promise<Record<string, unknown> | null>;
  get?: (path: string) => Promise<Record<string, unknown> | null>;
  load?: () => Promise<{ street: Street; version: string }>;
  /** false = somebody else changed it first */
  save?: (street: Street, version: string) => Promise<boolean>;
  audit?: typeof recordAdminAudit;
  now?: () => number;
  cacheMs?: number;
}

const DOC = `apexPlaces/${STREET}`;
async function loadStreet(): Promise<{ street: Street; version: string }> {
  const d = await fsGetVersioned(DOC);
  return d ? { street: parseStreet(d.data.json), version: d.updateTime } : { street: emptyStreet(), version: '' };
}
async function saveStreet(street: Street, version: string): Promise<boolean> {
  const r = await fsCommit([{ path: DOC, data: { json: JSON.stringify(street) }, ...(version ? { updateTime: version } : { mustNotExist: true }) }]);
  if (!r.ok && !r.conflict) throw new Error('could not save the street');
  return r.ok;
}
const bearer = async (req: express.Request): Promise<string | null> => {
  const m = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''));
  return m ? verifyIdToken(m[1]).catch(() => null) : null;
};

export function createApexPlacesRouter(deps: ApexPlacesDeps): express.Router {
  const r = express.Router();
  const now = deps.now ?? Date.now, get = deps.get ?? fsGet, user = deps.user ?? fsGetUser, uidOf = deps.uidOf ?? bearer;
  const load = deps.load ?? loadStreet, save = deps.save ?? saveStreet, audit = deps.audit ?? recordAdminAudit;
  const enabled = deps.enabled ?? (() => process.env.APEX_PLACES === 'on');
  const limit = deps.limiter ?? ((_q, _s, n) => n()) as express.RequestHandler;
  const json = express.json({ limit: '8kb' });
  const mine = [limit, deps.authMiddleware], admin = [limit, deps.authMiddleware, deps.requireAdmin];
  const pageOf = (o: Owner) => get(`${o.kind === 'business' ? 'businessPages' : 'organizations'}/${o.id}`);

  type Handler = (req: express.Request & { uid?: string }, res: express.Response) => Promise<unknown>;
  const run = (h: Handler): express.RequestHandler => (req, res) => {
    h(req, res).catch((e) => { console.error('[apexPlaces]', e?.message || e); if (!res.headersSent) res.status(503).json({ error: 'Try again in a moment.' }); });
  };
  const on: express.RequestHandler = (_req, res, next) => { if (enabled()) next(); else res.status(404).json({ error: 'Not open yet.' }); };

  // What players get, kept for a few seconds so a busy evening doesn't read every page on every load. A take-down clears it here at
  // once and on the other servers when it runs out.
  let shown: { at: number; list: PublicPlace[] } | null = null;
  const list = async (): Promise<PublicPlace[]> => {
    if (shown && now() - shown.at < (deps.cacheMs ?? 30_000)) return shown.list;
    const { street } = await load();
    const live = Object.values(current(street, now()).places).filter((p) => p.status === 'live');
    const out = (await Promise.all(live.map(async (p) => publicPlace(p, await pageOf(p.owner))))).filter((p): p is PublicPlace => !!p);
    shown = { at: now(), list: out };
    return out;
  };

  /** Load, change, save; again when somebody else got there first. */
  const change = async (step: (s: Street) => Result<Street>): Promise<Result<Street>> => {
    for (let i = 0; i < 4; i++) {
      const { street, version } = await load();
      const next = step(street);
      if (next.ok === false) return next;
      if (await save(next.value, version)) { shown = null; return next; }
    }
    return { ok: false, status: 409, error: 'The street is busy. Try again.' };
  };

  r.get('/api/apex/places', limit, run(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const none = () => res.json({ places: [] });
    if (!enabled()) return none();
    const uid = await uidOf(req);
    if (!uid || audienceOf(await user(uid), now()) !== 'adult') return none();     // the reason is not said: the game treats every empty list alike
    return res.json({ places: await list() });
  }));

  r.get('/api/apex/places/mine', on, ...mine, run(async (req, res) => {
    const s = current((await load()).street, now());
    res.set('Cache-Control', 'private, no-store');
    res.json({ slots: SLOTS.map((slot) => ({ slot, free: !s.places[slot] })), places: Object.values(s.places).filter((p) => p.uid === req.uid).map(({ decision, ...p }) => ({ ...p, decision: decision && { do: decision.do, at: decision.at, reason: decision.reason } })) });
  }));

  r.post('/api/apex/places/claim', on, ...mine, json, run(async (req, res) => {
    const uid = String(req.uid ?? ''), b = req.body ?? {}, slot = String(b.slot ?? ''), owner = readOwner(b.owner), at = now();
    if (!owner) return res.status(400).json({ error: 'Which page is this for?' });
    const page = await pageOf(owner);
    if (!runsPage(owner.kind, page, uid)) return res.status(403).json({ error: 'You do not run that page.' });
    let done: Result<Street>;
    if (b.do === 'hold') done = await change((s) => hold(s, { slot, owner, uid, now: at }));
    else if (b.do === 'release') done = await change((s) => release(s, { slot, owner, now: at }));
    else if (b.do === 'submit') {
      const ids = readProductIds(b.look?.productIds) ?? [];
      const products = (await Promise.all(ids.map(async (id) => ({ id, doc: await get(`storeProducts/${id}`) })))).filter((x) => x.doc).map((x) => ({ id: x.id, sellerId: x.doc!.sellerId, ageRestricted: x.doc!.ageRestricted }));
      const look = readLook(b.look, owner.kind, page!, products);
      if (look.ok === false) return res.status(look.status).json({ error: look.error });
      done = await change((s) => submit(s, { slot, owner, look: look.value, now: at }));
    } else return res.status(400).json({ error: 'do is hold, submit or release' });
    if (done.ok === false) return res.status(done.status).json({ error: done.error });
    return res.json({ place: done.value.places[slot] ?? null });
  }));

  r.get('/api/admin/apex/places', on, ...admin, run(async (_req, res) => {
    const s = current((await load()).street, now());
    res.json({ places: Object.values(s.places).map((p) => ({ ...p, askedKey: p.asked ? lookKey(p.asked) : null })), barred: s.barred });
  }));

  r.post('/api/admin/apex/places/:slot', on, ...admin, json, run(async (req, res) => {
    const by = String(req.uid ?? ''), slot = String(req.params.slot), b = req.body ?? {}, reason = String(b.reason ?? ''), at = now();
    let done: Result<Street>;
    if (b.do === 'approve') {
      const waiting = (await load()).street.places[slot];
      const page = waiting ? await pageOf(waiting.owner) : null;
      done = await change((s) => (waiting && s.places[slot]?.owner.id !== waiting.owner.id
        ? { ok: false, status: 409, error: 'The storefront changed while you were looking. Check it again.' }
        : approve(s, { slot, by, page, look: String(b.look ?? ''), checks: b.checks ?? {}, now: at })));
    } else if (b.do === 'decline') done = await change((s) => decline(s, { slot, by, reason, now: at }));
    else if (b.do === 'takedown') done = await change((s) => takedown(s, { slot, by, reason, now: at }));
    else return res.status(400).json({ error: 'do is approve, decline or takedown' });
    if (done.ok === false) return res.status(done.status).json({ error: done.error });
    await audit(by, `apexPlaces.${b.do}`, slot, { reason });
    return res.json({ place: done.value.places[slot] ?? null });
  }));

  r.post('/api/admin/apex/places-lift', on, ...admin, json, run(async (req, res) => {
    const owner = readOwner(req.body?.owner);
    if (!owner) return res.status(400).json({ error: 'Which page?' });
    const done = await change((s) => lift(s, owner));
    if (done.ok === false) return res.status(done.status).json({ error: done.error });
    await audit(String(req.uid ?? ''), 'apexPlaces.lift', `${owner.kind}:${owner.id}`, {});
    return res.json({ ok: true });
  }));
  return r;
}
