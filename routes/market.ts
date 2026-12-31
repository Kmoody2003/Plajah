// Plajah Local Market server routes.
// Asset-light facilitator: directory of farms, butchers, dairies, fresh fisheries, plant nurseries & pantry makers,
// plus an ExchangeRoom-style wholesale/org harvest request (RFQ) board.
// Plajah never holds payments or food; orders go directly to the producer's Plajah Store or own pre-order link.
//
// Mounted in server.ts at /api/market:
//   GET    /producers                 public directory (?category=&mode=&city=&q=&ebt=1)
//   GET    /producers/me              caller's own producer listing + missing checklist
//   PUT    /producers/me              save/publish caller's listing (requires safetyAck to appear publicly)
//   DELETE /producers/me              remove caller's listing
//   GET    /requests                  public open restaurant / church / org harvest requests
//   POST   /requests                  post a wholesale or group harvest request (signed in)
//   POST   /requests/:id/close        close caller's request
//   POST   /requests/:id/quotes       listed producer submits a direct quote (signed in)
//   GET    /requests/:id/quotes       requester reads all quotes; quoting producer reads their own

import { Router, type Request, type Response } from 'express';
import {
  MARKET_TERMS_VERSION,
  cleanLine,
  missingForRequest,
  missingToListProducer,
  parseMarketQuote,
  parseMarketRequest,
  parseProducerDraft,
  toPublicProducer,
  type MarketProducer,
  type MarketQuote,
  type MarketRequest,
  type PublicMarketRequest,
} from '../services/market/types';
import { matchProducersForIngredients } from '../services/market/ingredientMatch';

export interface MarketStore {
  listProducers(): Promise<MarketProducer[]>;
  getProducer(uid: string): Promise<MarketProducer | null>;
  saveProducer(uid: string, data: MarketProducer): Promise<boolean>;
  deleteProducer(uid: string): Promise<boolean>;
  listRequests(): Promise<MarketRequest[]>;
  getRequest(id: string): Promise<MarketRequest | null>;
  createRequest(data: Omit<MarketRequest, 'id'>): Promise<string | null>;
  updateRequest(id: string, data: MarketRequest): Promise<boolean>;
  listQuotes(requestId: string): Promise<MarketQuote[]>;
  createQuote(requestId: string, data: Omit<MarketQuote, 'id'>): Promise<string | null>;
}

export interface MarketRouterDeps {
  enabled?: () => boolean;
  store: MarketStore;
  /** Resolve the verified signed-in user id from the request (null if signed out / anonymous). */
  uidOf: (req: Request) => Promise<string | null>;
  now?: () => number;
}

const safeId = (v: unknown) => cleanLine(v, 80).replace(/[^A-Za-z0-9_-]/g, '');

export function createMarketRouter(deps: MarketRouterDeps): Router {
  const r = Router();
  const enabled = deps.enabled ?? (() => process.env.MARKET_ENABLED !== '0');
  const now = deps.now ?? (() => Date.now());

  r.use((_req, res, next) => (enabled() ? next() : void res.status(404).json({ error: 'Not found' })));

  const guard = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    fn(req, res).catch((e: any) => {
      console.error('[market]', e?.message || e);
      if (!res.headersSent) res.status(503).json({ error: 'Could not reach Plajah Market. Try again.' });
    });
  };

  const requireUid = async (req: Request, res: Response): Promise<string | null> => {
    const uid = await deps.uidOf(req);
    if (!uid) {
      res.status(401).json({ error: 'Sign in with your Plajah account first.' });
      return null;
    }
    return uid;
  };

  // ── Producers directory ──────────────────────────────────────────────────

  r.get('/producers', guard(async (req, res) => {
    const category = cleanLine(req.query.category, 30);
    const mode = cleanLine(req.query.mode, 30);
    const city = cleanLine(req.query.city, 60).toLowerCase();
    const q = cleanLine(req.query.q, 120);
    const ebt = req.query.ebt === '1' || req.query.ebt === 'true';

    const all = (await deps.store.listProducers())
      .map(toPublicProducer)
      .filter((p): p is NonNullable<typeof p> => p !== null);

    let filtered = all.filter(p => {
      if (category && !p.categories.includes(category as any)) return false;
      if (mode && !p.modes.includes(mode as any)) return false;
      if (city && !`${p.city} ${p.region}`.toLowerCase().includes(city)) return false;
      if (ebt && !p.acceptsEbt) return false;
      return true;
    });

    if (q) {
      const qLow = q.toLowerCase();
      const matched = matchProducersForIngredients(filtered, q.split(/[,;]+/), { includeCategoryFallback: false });
      const byId = new Map(matched.map(m => [m.producer.id, m.score]));
      filtered = filtered
        .filter(p => {
          if (byId.has(p.id)) return true;
          const hay = `${p.name} ${p.tagline} ${p.about} ${p.city} ${p.region} ${p.offerings.join(' ')} ${p.pickupSheds.map(s => `${s.name} ${s.area}`).join(' ')}`.toLowerCase();
          return hay.includes(qLow);
        })
        .sort((a, b) => (byId.get(b.id) ?? 0) - (byId.get(a.id) ?? 0) || b.updatedAt - a.updatedAt);
    } else {
      filtered.sort((a, b) => b.updatedAt - a.updatedAt);
    }

    res.json({ producers: filtered });
  }));

  r.get('/producers/me', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const found = await deps.store.getProducer(uid);
    if (!found) return res.json({ producer: null, missing: [], listed: false });
    const missing = missingToListProducer(found);
    res.json({ producer: found, missing, listed: found.listed && missing.length === 0 });
  }));

  r.put('/producers/me', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const existing = await deps.store.getProducer(uid);
    const parsed = parseProducerDraft(req.body?.draft ?? req.body);
    const at = now();
    const record: MarketProducer = {
      ...parsed,
      uid,
      termsVersion: parsed.safetyAck ? MARKET_TERMS_VERSION : existing?.termsVersion,
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
    };
    const missing = missingToListProducer(record);
    // Keep draft saved even if incomplete, but never mark publicly listed until complete + safetyAck.
    if (missing.length > 0 && record.listed) {
      record.listed = false;
    }
    const ok = await deps.store.saveProducer(uid, record);
    if (!ok) return res.status(502).json({ error: 'Could not save your listing. Try again.' });
    res.json({ producer: record, missing, listed: record.listed && missing.length === 0 });
  }));

  r.delete('/producers/me', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    await deps.store.deleteProducer(uid);
    res.json({ ok: true });
  }));

  // ── Wholesale / Restaurant / Org Harvest Requests (RFQ) ──────────────────

  r.get('/requests', guard(async (req, res) => {
    const category = cleanLine(req.query.category, 30);
    const city = cleanLine(req.query.city, 60).toLowerCase();
    const callerUid = await deps.uidOf(req).catch(() => null);

    const rows = await deps.store.listRequests();
    const open: PublicMarketRequest[] = rows
      .filter(x => x.status === 'open')
      .filter(x => !category || x.categories.includes(category as any))
      .filter(x => !city || `${x.city} ${x.region}`.toLowerCase().includes(city))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 120)
      .map(({ ownerUid, ...rest }) => ({
        ...rest,
        ...(callerUid && ownerUid === callerUid ? { isMine: true } : {}),
      }));

    res.json({ requests: open });
  }));

  r.post('/requests', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const draft = parseMarketRequest(req.body?.draft ?? req.body);
    const missing = missingForRequest(draft);
    if (missing.length > 0) return res.status(400).json({ error: missing[0], missing });
    const at = now();
    const id = await deps.store.createRequest({
      ...draft,
      ownerUid: uid,
      status: 'open',
      quoteCount: 0,
      createdAt: at,
      updatedAt: at,
    });
    if (!id) return res.status(502).json({ error: 'Could not post request. Try again.' });
    res.status(201).json({ ok: true, id });
  }));

  r.post('/requests/:id/close', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const id = safeId(req.params.id);
    const existing = id ? await deps.store.getRequest(id) : null;
    if (!existing) return res.status(404).json({ error: 'Request not found.' });
    if (existing.ownerUid !== uid) return res.status(403).json({ error: 'Only the person who posted this request can close it.' });
    const ok = await deps.store.updateRequest(id, { ...existing, status: 'closed', updatedAt: now() });
    if (!ok) return res.status(502).json({ error: 'Could not close request.' });
    res.json({ ok: true });
  }));

  r.post('/requests/:id/quotes', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const producer = await deps.store.getProducer(uid);
    const publicProducer = producer ? toPublicProducer(producer) : null;
    if (!publicProducer) {
      return res.status(403).json({ error: 'Publish your farm, butcher, dairy, fishery, or nursery listing first before sending quotes.' });
    }
    const id = safeId(req.params.id);
    const existing = id ? await deps.store.getRequest(id) : null;
    if (!existing || existing.status !== 'open') return res.status(404).json({ error: 'Request not found or already closed.' });

    const draft = parseMarketQuote(req.body?.draft ?? req.body);
    if (!draft.priceNote) return res.status(400).json({ error: 'Include your price or rate (for example, "$2.75/lb · 20 lb case").' });
    const contact = draft.contact || publicProducer.contact;
    const payLink = draft.payLink || publicProducer.orderUrl || publicProducer.website;
    if (!contact && !payLink && !publicProducer.usePlajahStore) {
      return res.status(400).json({ error: 'Include a direct contact or order link so the buyer can follow up.' });
    }

    const qid = await deps.store.createQuote(id, {
      ...draft,
      contact,
      payLink,
      requestId: id,
      producerUid: uid,
      producerName: publicProducer.name,
      producerCategories: publicProducer.categories,
      usePlajahStore: publicProducer.usePlajahStore,
      createdAt: now(),
    });
    if (!qid) return res.status(502).json({ error: 'Could not send quote. Try again.' });

    await deps.store.updateRequest(id, {
      ...existing,
      quoteCount: (existing.quoteCount ?? 0) + 1,
      updatedAt: now(),
    }).catch(() => {});

    res.status(201).json({ ok: true, id: qid });
  }));

  r.get('/requests/:id/quotes', guard(async (req, res) => {
    const uid = await requireUid(req, res);
    if (!uid) return;
    const id = safeId(req.params.id);
    const existing = id ? await deps.store.getRequest(id) : null;
    if (!existing) return res.status(404).json({ error: 'Request not found.' });

    const quotes = await deps.store.listQuotes(id);
    if (existing.ownerUid === uid) {
      return res.json({ quotes: quotes.sort((a, b) => b.createdAt - a.createdAt) });
    }
    const mine = quotes.filter(q => q.producerUid === uid).sort((a, b) => b.createdAt - a.createdAt);
    if (!mine.length) return res.status(403).json({ error: 'Only the buyer who posted this request can read all quotes.' });
    res.json({ quotes: mine });
  }));

  return r;
}
