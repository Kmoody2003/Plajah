// Museion peer review. Every write goes through here: the browser cannot touch these collections, because no
// Firestore rule grants them. That is what makes a review count, a replication or a timestamp worth trusting.
//
// GET  /api/museion/papers?discipline=&kind=&queue=1      newest first; queue=1 = still needs reviewers
// POST /api/museion/papers                                submit
// GET  /api/museion/papers/:id                            the paper as this reader may see it
// POST /api/museion/papers/:id/versions                   author: a new version (old ones stay)
// POST /api/museion/papers/:id/reviews                    one per reviewer per version
// POST /api/museion/papers/:id/replications
// POST /api/museion/papers/:id/concerns                   author sees it first and has 7 days to answer
// POST /api/museion/papers/:id/concerns/:cid/resolve      the person who asked marks it settled
// POST /api/museion/papers/:id/reply {on, itemId, text}   author's answer to a review, replication or concern
// POST /api/museion/papers/:id/withdraw {reason}          stays readable, marked withdrawn
// POST /api/museion/papers/:id/moderate                   admin: hide or restore an item, with a reason
// GET  /api/museion/people/:uid                           what someone has actually done
// POST /api/museion/seals {sha256,label,kind,bytes}       timestamp a file's fingerprint (never the file)
// Projects, live data, people and public proof: routes/museionProjects.ts
// GET  /api/museion/seals  ·  GET /api/museion/seals/verify/:sha256
import { createShelf } from '../services/museion/styleShelf';
import express from 'express';
import { fsCommit, fsGet, fsGetVersioned, fsQueryStrict, fsQueryRange, verifyIdTokenDetailed, type CommitWrite } from '../services/firebaseAdminRest';
import { append, digestOf } from '../services/museion/ledger';
import { createProofs, type Calendars } from '../services/ledger/publicProof';
import { Refused, drop, link, newId, okId, param, pick, text } from './museionKit';
import { addProjects, type FeedFetch } from './museionProjects';
import type { LabKit } from './museionLab';
import type { OsfHead } from '../services/museion/osf';
import { addOsf, type RawFetch } from './museionOsf';
import { addCampus, type CampusKit, type Token } from './museionCampus';
import { livePlanNotify } from '../services/plan/liveDeps';
import { notifyAssigned } from '../services/plan/notifyServer';
import type { PlanKit } from '../services/museion/planLink';
import { fitPaper, type Profile, type ReviewAsk, type Reviewer } from '../services/museion/project';
import {
  CONCERNS, CRITERIA, DISCIPLINES, KINDS, OUTCOMES, VERDICTS, cardFor, concernIsPublic, viewFor,
  type Concern, type ContributorRecord, type Criterion, type Mark, type Paper, type PaperCard, type Replication, type Review, type Version,
} from '../services/museion/review';

export interface MuseionStore {
  /** Must throw when the read fails: "couldn't read" is not "doesn't exist". */
  get: (path: string) => Promise<{ data: Record<string, any>; updateTime: string } | null>;
  commit: (writes: CommitWrite[]) => Promise<{ ok: boolean; conflict: boolean }>;
  find: (collection: string, field: string, value: string) => Promise<{ id: string; data: Record<string, any> }[]>;
  latest: (collection: string, field: string, limit: number) => Promise<{ id: string; data: Record<string, any> }[]>;
}
export interface MuseionDeps {
  osfFetch?: RawFetch; osf?: (id: string) => Promise<OsfHead | null>;
  limiter?: express.RequestHandler;
  /** Where journal citation styles come from. */
  shelf?: ReturnType<typeof createShelf>;
  verify?: (token: string) => Promise<Token | null>;
  nameOf?: (uid: string) => Promise<string | null>;
  admin?: express.RequestHandler[];
  store?: MuseionStore;
  /** Child accounts can read and learn here, but not publish, join teams or be contacted by strangers. */
  isChild?: (uid: string) => Promise<boolean>;
  calendars?: Calendars;
  feed?: FeedFetch;
  plan?: PlanKit;
  /** look up a domain's text records */ txt?: CampusKit['txt'];
  /** read a public ORCID record */ orcid?: CampusKit['orcid'];
  now?: () => number;
  /** takes someone off a shared document */ revoke?: LabKit['revoke'];
}
const firestoreStore: MuseionStore = {
  get: fsGetVersioned, commit: fsCommit,
  find: (c, field, value) => fsQueryStrict(c, [{ field, value }], 500),
  latest: (c, field, limit) => fsQueryRange(c, [], limit, { field, direction: 'DESCENDING' }),
};

const PAPERS = 'museionPapers', CARDS = 'museionCards', CREDITS = 'museionCredits', ASKS = 'museionReviewAsks', SEALS = 'museionSeals';
const MAX_DOC = 900_000; // Firestore's hard cap is 1 MiB per document
const DAILY: Record<string, number> = { papers: 10, reviews: 20, replications: 20, concerns: 5, asks: 15, seals: 200, projects: 10, imports: 20, pieces: 800, osf: 4000, requests: 10, joins: 20, project: 1500, campusWork: 500, campus: 5, orcid: 60, other: 60 };

function readVersion(b: any, n: number, at: number): Version {
  const seals = Array.isArray(b?.seals) ? b.seals.map(String) : [];
  if (seals.length > 20 || seals.some((s: string) => !/^[0-9a-f]{64}$/.test(s))) throw new Refused(400, 'A seal must be a SHA-256 fingerprint.');
  return drop({
    n, at, title: text(b?.title, 'A title', 300, 5), abstract: text(b?.abstract, 'A summary', 8000, 100),
    paperUrl: link(b?.paperUrl, 'The paper link'), dataUrl: link(b?.dataUrl, 'The data link'), codeUrl: link(b?.codeUrl, 'The code link'),
    seals: seals.length ? seals : undefined,
    aiUse: text(b?.aiUse, 'How AI was used (write "None" if it was not)', 1500, 2), conflicts: text(b?.conflicts, 'Conflicts of interest (write "None" if there are none)', 1500, 2),
    changes: n > 1 ? text(b?.changes, 'What changed', 3000, 10) : undefined,
  });
}

export function createMuseionRouter(deps: MuseionDeps = {}) {
  const store = deps.store ?? firestoreStore, now = deps.now ?? Date.now, verify = deps.verify ?? verifyIdTokenDetailed;
  const nameOf = deps.nameOf ?? (async (uid: string) => { const u = await fsGet(`users/${uid}`); return u?.displayName || u?.name || null; });
  const isChild = deps.isChild ?? (async (uid: string) => { const u = await fsGet(`users/${uid}`); return !!(u?.isChild || u?.accountType === 'CHILD'); });
  const proofs = createProofs({ store, now, calendars: deps.calendars });
  const router = express.Router(), shelf = deps.shelf ?? createShelf();
  const r = express.Router();
  if (deps.limiter) r.use(deps.limiter);
  // An OSF project arrives in larger pieces than anything else here.
  r.use(/^\/(api\/museion\/)?projects\/(import|[\w-]+\/(import\/\d+|refs|sign))$/, express.json({ limit: '1mb' }));
  r.use(express.json({ limit: '64kb' }));
  r.use((_req, _res, next) => { void proofs.tick(); next(); });

  const used = new Map<string, number>();
  const spend = (uid: string, what: string) => {
    const day = Math.floor(now() / 86_400_000), key = `${day}:${what}:${uid}`;
    if (used.size > 20_000) for (const k of used.keys()) if (!k.startsWith(`${day}:`)) used.delete(k);
    const n = (used.get(key) || 0) + 1;
    if (n > (DAILY[what] ?? DAILY.other)) throw new Refused(429, 'You have reached today\'s limit for this. Try again tomorrow.');
    used.set(key, n);
  };
  const reader = async (req: express.Request) => {
    const h = String(req.headers.authorization || '');
    return h.startsWith('Bearer ') ? await verify(h.slice(7)) : null;
  };
  const member = async (req: express.Request) => {
    const u = await reader(req);
    if (!u) throw new Refused(401, 'Sign in first.');
    if (u.isAnonymous) throw new Refused(403, 'This needs a full Plajah account.');
    if (await isChild(u.uid)) throw new Refused(403, 'This part of Museion is for teen and adult accounts. The fields, simulators and museum are open to you.');
    const name = await nameOf(u.uid);
    if (!name) throw new Refused(403, 'Add your name to your profile first.');
    return { uid: u.uid, name: name.slice(0, 120) };
  };
  const handle = (f: (req: express.Request) => Promise<unknown>): express.RequestHandler => async (req, res) => {
    try { res.json(await f(req)); } catch (e: any) {
      if (e instanceof Refused) return void res.status(e.status).json({ error: e.message });
      console.warn('[museion]', e?.message || e);
      res.status(503).json({ error: 'Museion could not reach its records. Nothing was changed. Try again shortly.' });
    }
  };

  /** Questions whose reply window has run out become part of the history the next time the paper is written. */
  const logDue = async (p: Paper, t: number) => {
    for (const c of p.concerns) if (!c.logged && !c.hidden && concernIsPublic(c, t)) {
      p.ledger = await append(p.ledger, { at: t, kind: 'QUESTION', by: c.signed ? c.name : 'A reader', content: { id: c.id, kind: c.kind, text: c.text, version: c.version } });
      c.logged = true;
    }
  };
  const writesFor = (p: Paper, t: number, updateTime?: string): CommitWrite[] => {
    if (JSON.stringify(p).length > MAX_DOC) throw new Refused(413, 'This paper\'s record is full. Ask Plajah support to open a continuation.');
    const { mine, ...card } = cardFor(p, null, t);
    return [
      { path: `${PAPERS}/${p.id}`, data: p as any, ...(updateTime ? { updateTime } : { mustNotExist: true }) },
      { path: `${CARDS}/${p.id}`, data: { ...card, authorId: p.uid, hidden: p.hidden || null } },
    ];
  };
  /** Read, change and write back; retried when someone else wrote in between, so no review is ever lost. */
  const change = async (id: string, f: (p: Paper, t: number) => Promise<CommitWrite[] | void>): Promise<Paper> => {
    if (!okId(id)) throw new Refused(404, 'That paper does not exist.');
    for (let i = 0; i < 5; i++) {
      const cur = await store.get(`${PAPERS}/${id}`);
      if (!cur) throw new Refused(404, 'That paper does not exist.');
      const p = structuredClone(cur.data) as Paper, t = now(), before = p.ledger.length;
      const extra = await f(p, t);
      p.updatedAt = t;
      await logDue(p, t);
      const done = await store.commit([...writesFor(p, t, cur.updateTime), ...(extra || []), ...(p.ledger.length > before ? [proofs.queue(p.ledger[p.ledger.length - 1].hash)] : [])]);
      if (done.ok) return p;
      if (!done.conflict) throw new Error('commit failed');
      await new Promise(z => setTimeout(z, 30 + Math.random() * 120));
    }
    throw new Refused(409, 'Someone else is updating this paper. Try again.');
  };
  const credit = (id: string, data: Record<string, unknown>): CommitWrite => ({ path: `${CREDITS}/${id}`, data });
  const open = (p: Paper) => { if (p.hidden) throw new Refused(404, 'That paper does not exist.'); if (p.withdrawn) throw new Refused(409, 'This paper was withdrawn by its author.'); };
  const outsider = (p: Paper, uid: string, act: string) => { open(p); if (p.uid === uid) throw new Refused(403, `You can't ${act} your own paper.`); };
  const titleOf = (p: Paper) => p.versions[p.versions.length - 1].title;

  // ── Papers ──
  r.get('/papers', handle(async req => {
    const u = await reader(req), q = req.query;
    const rows = await store.latest(CARDS, 'updatedAt', 300);
    const cards = rows.map(x => x.data).filter(c => !c.hidden
      && (!q.discipline || c.discipline === q.discipline) && (!q.kind || c.kind === q.kind)
      && (!q.queue || (['AWAITING', 'IN_REVIEW'].includes(c.standing?.stage) && c.authorId !== u?.uid)));
    if (q.queue) cards.sort((a, b) => a.standing.reviews - b.standing.reviews || a.updatedAt - b.updatedAt);
    return { papers: cards.slice(0, 100).map(({ authorId, hidden, ...c }) => ({ ...c, mine: !!u && authorId === u.uid } as PaperCard)) };
  }));
  r.post('/papers', handle(async req => {
    const me = await member(req), b = req.body || {}, t = now();
    const v = readVersion(b, 1, t);
    const coauthors = (Array.isArray(b.coauthors) ? b.coauthors : []).slice(0, 50).map((x: unknown) => text(x, 'A co-author name', 120)).filter(Boolean);
    const p: Paper = {
      id: newId(), uid: me.uid, authorName: me.name, coauthors, kind: pick(b.kind, KINDS, 'what kind of work this is'), discipline: pick(b.discipline, DISCIPLINES, 'a field'),
      createdAt: t, updatedAt: t, versions: [v], reviews: [], replications: [], concerns: [], ledger: [],
    };
    p.ledger = await append([], { at: t, kind: 'SUBMITTED', by: me.name, content: v });
    spend(me.uid, 'papers');
    const done = await store.commit([...writesFor(p, t), credit(`paper_${p.id}`, { uid: me.uid, name: me.name, what: 'paper', paperId: p.id, title: v.title, at: t }), proofs.queue(p.ledger[0].hash)]);
    if (!done.ok) throw new Error('commit failed');
    return { paper: viewFor(p, me.uid, t) };
  }));
  r.get('/papers/:id', handle(async req => {
    const u = await reader(req);
    const cur = okId(param(req, 'id')) ? await store.get(`${PAPERS}/${param(req, 'id')}`) : null;
    if (!cur || cur.data.hidden) throw new Refused(404, 'That paper does not exist.');
    return { paper: viewFor(cur.data as Paper, u?.uid ?? null, now()) };
  }));
  r.post('/papers/:id/versions', handle(async req => {
    const me = await member(req);
    spend(me.uid, 'papers');
    const p = await change(param(req, 'id'), async (p, t) => {
      open(p);
      if (p.uid !== me.uid) throw new Refused(403, 'Only the author can add a version.');
      const v = readVersion(req.body, p.versions.length + 1, t);
      p.versions.push(v);
      p.ledger = await append(p.ledger, { at: t, kind: 'NEW_VERSION', by: me.name, content: v });
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  r.post('/papers/:id/withdraw', handle(async req => {
    const me = await member(req), reason = text(req.body?.reason, 'A reason', 3000, 10);
    const p = await change(param(req, 'id'), async (p, t) => {
      open(p);
      if (p.uid !== me.uid) throw new Refused(403, 'Only the author can withdraw a paper.');
      p.withdrawn = { at: t, reason };
      p.ledger = await append(p.ledger, { at: t, kind: 'WITHDRAWN', by: me.name, content: { reason } });
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));

  // ── Reviews, replications, questions ──
  r.post('/papers/:id/reviews', handle(async req => {
    const me = await member(req), b = req.body || {};
    const marks = Object.fromEntries((Object.keys(CRITERIA) as Criterion[]).map(k => [k, pick(b.marks?.[k], { YES: 1, PARTLY: 1, NO: 1, NOT_CHECKED: 1 }, `an answer for "${CRITERIA[k]}"`)])) as Record<Criterion, Mark>;
    if (Object.values(marks).every(m => m === 'NOT_CHECKED')) throw new Refused(400, 'Check at least one of the five points before reviewing.');
    const body = {
      marks, verdict: pick(b.verdict, VERDICTS, 'an overall view'), signed: b.signed !== false,
      strengths: text(b.strengths, 'What holds up', 6000, 40), problems: text(b.problems, 'What needs work', 10_000, 40),
      conflicts: text(b.conflicts, 'Your conflicts of interest (write "None" if there are none)', 1500, 2), aiUse: text(b.aiUse, 'How you used AI for this review (write "None" if you did not)', 1500, 2),
    };
    spend(me.uid, 'reviews');
    const p = await change(param(req, 'id'), async (p, t) => {
      outsider(p, me.uid, 'review');
      const version = p.versions.length;
      if (Number(b.version) !== version) throw new Refused(409, 'The author posted a new version while you were writing. Read it, then send your review.');
      if (p.reviews.some(x => x.uid === me.uid && x.version === version)) throw new Refused(409, 'You already reviewed this version.');
      // Once unsigned on a paper, always unsigned there: a later signed review would unmask the earlier one.
      const unsignedBefore = p.reviews.some(x => x.uid === me.uid && !x.signed);
      const rv: Review = { id: newId(), uid: me.uid, name: me.name, version, at: t, ...body, signed: body.signed && !unsignedBefore };
      p.reviews.push(rv);
      const { uid, name, ...content } = rv;
      p.ledger = await append(p.ledger, { at: t, kind: 'REVIEW', by: rv.signed ? me.name : viewFor(p, null, t).reviews.find(x => x.id === rv.id)!.name, content });
      return [credit(`review_${p.id}_${version}_${me.uid}`, { uid: me.uid, name: me.name, what: 'review', signed: rv.signed, paperId: p.id, title: titleOf(p), at: t })];
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  r.post('/papers/:id/replications', handle(async req => {
    const me = await member(req), b = req.body || {};
    const body = drop({ outcome: pick(b.outcome, OUTCOMES, 'what you found'), method: text(b.method, 'What you did', 8000, 60), result: text(b.result, 'What you got', 8000, 40), evidenceUrl: link(b.evidenceUrl, 'The evidence link'), conflicts: text(b.conflicts, 'Your conflicts of interest (write "None" if there are none)', 1500, 2) });
    spend(me.uid, 'replications');
    const p = await change(param(req, 'id'), async (p, t) => {
      outsider(p, me.uid, 'replicate');
      if (p.replications.some(x => x.uid === me.uid && x.version === p.versions.length)) throw new Refused(409, 'You already reported a replication of this version.');
      const rp: Replication = { id: newId(), uid: me.uid, name: me.name, version: p.versions.length, at: t, ...body };
      p.replications.push(rp);
      const { uid, ...content } = rp;
      p.ledger = await append(p.ledger, { at: t, kind: 'REPLICATION', by: me.name, content });
      return [credit(`replication_${p.id}_${rp.version}_${me.uid}`, { uid: me.uid, name: me.name, what: 'replication', outcome: rp.outcome, paperId: p.id, title: titleOf(p), at: t })];
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  r.post('/papers/:id/concerns', handle(async req => {
    const me = await member(req), b = req.body || {};
    const body = drop({ kind: pick(b.kind, CONCERNS, 'what the question is about'), text: text(b.text, 'Your question, with the exact table, figure or line,', 6000, 80), evidenceUrl: link(b.evidenceUrl, 'The evidence link'), signed: b.signed !== false });
    spend(me.uid, 'concerns');
    const p = await change(param(req, 'id'), async (p, t) => {
      outsider(p, me.uid, 'question');
      if (p.concerns.filter(c => c.uid === me.uid && !c.resolvedAt && !c.hidden).length >= 3) throw new Refused(409, 'You already have three open questions here. Let the author answer first.');
      p.concerns.push({ id: newId(), uid: me.uid, name: me.name, version: p.versions.length, at: t, ...body } as Concern);
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  r.post('/papers/:id/concerns/:cid/resolve', handle(async req => {
    const me = await member(req);
    const p = await change(param(req, 'id'), async (p, t) => {
      const c = p.concerns.find(x => x.id === param(req, 'cid') && !x.hidden);
      if (!c || c.uid !== me.uid) throw new Refused(404, 'That question is not yours to settle.');
      if (c.resolvedAt) return;
      if (!c.logged && !concernIsPublic(c, t)) { p.concerns = p.concerns.filter(x => x !== c); return; } // settled in private: nothing to publish
      c.resolvedAt = t;
      await logDue(p, t);
      p.ledger = await append(p.ledger, { at: t, kind: 'QUESTION_SETTLED', by: c.signed ? c.name : 'A reader', content: { id: c.id } });
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  r.post('/papers/:id/reply', handle(async req => {
    const me = await member(req), body = text(req.body?.text, 'Your answer', 6000, 10);
    const on = pick(req.body?.on, { reviews: 1, replications: 1, concerns: 1 }, 'what you are answering');
    spend(me.uid, 'other');
    const p = await change(param(req, 'id'), async (p, t) => {
      if (p.hidden) throw new Refused(404, 'That paper does not exist.');
      if (p.uid !== me.uid) throw new Refused(403, 'Only the author can answer here.');
      const item = (p[on] as (Review | Replication | Concern)[]).find(x => x.id === req.body?.itemId && !x.hidden);
      if (!item) throw new Refused(404, 'That is no longer here.');
      if (item.reply) throw new Refused(409, 'You already answered this. Post a new version to add more.');
      item.reply = { at: t, text: body };
      await logDue(p, t); // an answered question is public, so it is logged ahead of its answer
      p.ledger = await append(p.ledger, { at: t, kind: 'AUTHOR_REPLY', by: me.name, content: { on, id: item.id, text: body } });
    });
    return { paper: viewFor(p, me.uid, now()) };
  }));
  if (deps.admin) r.post('/papers/:id/moderate', ...deps.admin, handle(async req => {
    const reason = text(req.body?.reason, 'A reason', 1000, 5), hide = req.body?.hide !== false;
    const on = pick(req.body?.on, { paper: 1, reviews: 1, replications: 1, concerns: 1 }, 'what to hide');
    await change(param(req, 'id'), async (p, t) => {
      const item: { hidden?: string } | undefined = on === 'paper' ? p : (p[on] as any[]).find(x => x.id === req.body?.itemId);
      if (!item) throw new Refused(404, 'That is no longer here.');
      if (hide) item.hidden = reason; else delete item.hidden;
      p.ledger = await append(p.ledger, { at: t, kind: hide ? 'HIDDEN_BY_PLAJAH' : 'RESTORED_BY_PLAJAH', by: 'Plajah', content: { on, id: req.body?.itemId || p.id, reason } });
    });
    return { ok: true };
  }));

  // ── Finding a reviewer. Only people who said they will review are shown, never the author's own colleagues, and the
  //    reasons are words: nobody is scored. An ask is between the author and that person. ──
  const mine = async (id: string, uid: string) => { const cur = okId(id) ? await store.get(`${PAPERS}/${id}`) : null, p = cur?.data as Paper | undefined; if (!p || p.hidden || p.uid !== uid) throw new Refused(404, 'That paper is not yours.'); if (p.withdrawn) throw new Refused(409, 'This paper is withdrawn.'); return p; };
  const reviewersFor = async (p: Paper): Promise<Reviewer[]> => {
    const plain = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\s]/gu, '').toLowerCase().replace(/^(dr|prof|professor|mr|mrs|ms)\s+/, '').trim(), v = p.versions.at(-1)!, authors = new Set([p.authorName, ...p.coauthors].map(plain));
    const own = (await store.find('museionTeam', 'uid', p.uid)).slice(0, 60).map(x => String(x.data.id)), close = new Set((await Promise.all(own.map(id => store.find('museionTeam', 'id', id)))).flat().map(x => x.data.uid)), done = new Set(p.reviews.filter(x => x.signed).map(x => x.uid));
    const fits = (await store.find('museionProfiles', 'open', 'YES')).map(x => x.data as Profile).filter(x => x.uid !== p.uid && !close.has(x.uid) && !done.has(x.uid) && !authors.has(plain(x.name))).flatMap(x => { const f = fitPaper(x, { discipline: p.discipline, text: `${v.title} ${v.abstract}` }); return f ? [{ x, f }] : []; }).sort((a, b) => b.f.points - a.f.points || a.x.name.localeCompare(b.x.name)).slice(0, 20);
    const asks = new Map((await store.find(ASKS, 'paperId', p.id)).map(a => [a.data.to, a.data as ReviewAsk]));
    return Promise.all(fits.map(async ({ x, f }) => { const n = (await store.find(CREDITS, 'uid', x.uid)).filter(c => c.data.what === 'review' && c.data.signed).length, a = asks.get(x.uid); return drop({ uid: x.uid, name: x.name, headline: x.headline, place: x.place, reasons: [...f.reasons, ...(n ? [`${n} signed ${n === 1 ? 'review' : 'reviews'} here`] : [])], asked: a && drop({ at: a.at, said: a.said }) }); }));
  };
  r.get('/papers/:id/reviewers', handle(async req => { const me = await member(req); return { people: await reviewersFor(await mine(param(req, 'id'), me.uid)) }; }));
  r.post('/papers/:id/reviewers', handle(async req => {
    const me = await member(req), p = await mine(param(req, 'id'), me.uid), to = String(req.body?.uid ?? ''), who = (await reviewersFor(p)).find(x => x.uid === to); if (!who) throw new Refused(404, 'That person is no longer taking requests.'); if (who.asked) throw new Refused(409, 'You have already asked them.');
    if ((await store.find(ASKS, 'paperId', p.id)).filter(x => x.data.said !== 'NO').length >= 8) throw new Refused(409, 'You have asked eight people. Wait for an answer first.'); spend(me.uid, 'asks');
    const ask: ReviewAsk = { paperId: p.id, title: titleOf(p), from: me.name, by: me.uid, to, toName: who.name, at: now() }; if (!(await store.commit([{ path: `${ASKS}/${p.id}_${to}`, data: ask as any, mustNotExist: true }])).ok) throw new Refused(409, 'You have already asked them.'); return { people: await reviewersFor(p) };
  }));
  r.get('/asks', handle(async req => {
    const me = await member(req), rows = (await store.find(ASKS, 'to', me.uid)).map(x => x.data as ReviewAsk).filter(x => x.said !== 'NO'), open = await Promise.all(rows.map(async a => { const p = (await store.get(`${PAPERS}/${a.paperId}`))?.data as Paper | undefined; return p && !p.hidden && !p.withdrawn && !p.reviews.some(x => x.uid === me.uid) ? [{ paperId: a.paperId, title: titleOf(p), from: a.from, at: a.at }] : []; })); return { asks: open.flat().sort((a, b) => b.at - a.at) };
  }));
  r.post('/asks/:id/no', handle(async req => { const me = await member(req), path = `${ASKS}/${param(req, 'id')}_${me.uid}`, cur = okId(param(req, 'id')) ? await store.get(path) : null; if (!cur) throw new Refused(404, 'That request is gone.'); await store.commit([{ path, data: { ...cur.data, said: 'NO' } }]); return { ok: true }; }));

  // ── What someone has done ──
  r.get('/people/:uid', handle(async req => {
    if (!/^[\w-]{1,128}$/.test(param(req, 'uid'))) throw new Refused(404, 'No such person.');
    const rows = (await store.find(CREDITS, 'uid', param(req, 'uid'))).map(x => x.data).sort((a, b) => b.at - a.at);
    const rec: ContributorRecord = {
      uid: param(req, 'uid'), name: rows[0]?.name || '', papers: rows.filter(x => x.what === 'paper').length,
      signedReviews: rows.filter(x => x.what === 'review' && x.signed).map(({ paperId, title, at }) => ({ paperId, title, at })),
      unsignedReviews: rows.filter(x => x.what === 'review' && !x.signed).length, // a count only: a title would unmask them
      replications: rows.filter(x => x.what === 'replication').map(({ paperId, title, at, outcome }) => ({ paperId, title, at, outcome })),
    };
    return { person: rec };
  }));

  // ── Seals ──
  r.post('/seals', handle(async req => {
    const me = await member(req), b = req.body || {}, sha256 = String(b.sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Refused(400, 'That is not a SHA-256 fingerprint.');
    const id = `${sha256}_${me.uid}`, had = await store.get(`${SEALS}/${id}`);
    if (had) return { seal: { ...had.data, already: true } }; // the first timestamp is the one that counts
    spend(me.uid, 'seals');
    const seal = { sha256, uid: me.uid, name: me.name, label: text(b.label, 'A label', 200, 1), kind: pick(b.kind, { DATA: 1, PLAN: 1, CODE: 1, PAPER: 1 }, 'what the file is'), bytes: Math.max(0, Math.floor(Number(b.bytes) || 0)), at: now() };
    const done = await store.commit([{ path: `${SEALS}/${id}`, data: seal, mustNotExist: true }, proofs.queue(await digestOf(seal))]);
    if (!done.ok && !done.conflict) throw new Error('commit failed');
    return { seal: done.ok ? seal : { ...(await store.get(`${SEALS}/${id}`))!.data, already: true } };
  }));
  // Journal citation styles: open to anyone, since they are published files and nothing about the reader is sent on.
  r.get('/styles', async (req, res) => { try { res.set('Cache-Control', 'public, max-age=3600').json({ styles: await shelf.find(String(req.query.q ?? '')) }); } catch (e) { res.status(502).json({ error: (e as Error).message }); } });
  r.get('/styles/:id', async (req, res) => { try { const f = await shelf.file(String(req.params.id)); if (f) res.set('Cache-Control', 'public, max-age=86400').json(f); else res.status(404).json({ error: 'That style is no longer in the library. Choose another.' }); } catch (e) { res.status(502).json({ error: (e as Error).message }); } });
  r.get('/seals', handle(async req => {
    const me = await member(req);
    return { seals: (await store.find(SEALS, 'uid', me.uid)).map(x => x.data).sort((a, b) => b.at - a.at) };
  }));
  r.get('/seals/verify/:sha256', handle(async req => {
    const h = param(req, 'sha256').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(h)) throw new Refused(400, 'That is not a SHA-256 fingerprint.');
    // You need the file itself to know its fingerprint, so naming who sealed it is safe. Labels stay private.
    return { seals: (await store.find(SEALS, 'sha256', h)).map(x => ({ at: x.data.at, name: x.data.name, kind: x.data.kind })).sort((a, b) => a.at - b.at) };
  }));

  const projects = addProjects(r, { store, now, member, reader, handle, spend, proofs, revoke: deps.revoke, admin: deps.admin, feed: deps.feed, osf: deps.osf, plan: deps.plan ?? { store: livePlanNotify.store, orgs: livePlanNotify.orgs, tell: (a, by) => notifyAssigned(a, by, livePlanNotify) } });
  addOsf(r, { member, spend, now, fetch: deps.osfFetch });
  addCampus(r, { store, now, member, reader, handle, spend, proofs, admin: deps.admin, txt: deps.txt, orcid: deps.orcid, ...projects });

  router.use('/api/museion', r);
  return router;
}
