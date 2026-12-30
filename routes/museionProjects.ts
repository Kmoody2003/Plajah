// Museion research projects, live data, finding people, and public proof. Mounted by routes/museion.ts under /api/museion.
// Like peer review, every write goes through here; no Firestore rule grants these collections to a browser.
//
// Projects   GET|POST /projects · GET /projects/public · POST /projects/join {code} · GET /projects/:id
//            POST /projects/import, then /projects/:id/import/:n for each piece · GET /projects/:id/import/:n (team only)
//            POST /projects/:id/{plan,tasks,logs,links,figures,visibility,members,invite,approvals,campus}
// Credit     GET /past-projects · GET /projects/:id/mine · POST /projects/:id/claims · POST /projects/:id/claims/:cid/says
//            There is no way to delete credit, here or anywhere, for a lead, a campus or Plajah.
// Live data  POST /projects/:id/sources · POST /projects/:id/sources/:sid/{readings,pull,key,stop}
//            GET  /projects/:id/sources/:sid/batches?before=
//            POST /ingest/:sid   from an instrument, with its key in the X-Museion-Key header
// People     GET|POST /profile · GET|POST /requests · POST /requests/:id/{answers,close,moderate} · GET /requests/:id/matches
// Proof      GET /proof/:hash · GET /epochs/:n/file · GET /epochs/:n/ots
import { randomBytes } from 'node:crypto';
import type express from 'express';
import { append, sha256Hex, type LedgerEntry } from '../services/museion/ledger';
import { PARTS, whoOf, type Claim, type CreditRecord, type Work } from '../services/museion/credit';
import { DISCIPLINES } from '../services/museion/review';
import {
  FEEDS, HELP, LINKS, LOGS, ROLES, SMOOTH, batchHash, figureDigest, fit, projectView, requestView, runRecipe, stageOf,
  type Batch, type Figure, type HelpRequest, type Profile, type Project, type ProjectCard, type Reading, type Role, type Source,
} from '../services/museion/project';
import type { CommitWrite } from '../services/firebaseAdminRest';
import type { Proofs } from '../services/ledger/publicProof';
import type { MuseionStore } from './museion';
import { APPROVALS, LEVELS, type Person } from '../services/museion/campus';
import { checkOsf, osfId, type Origin, type OsfHead, type OsfPerson } from '../services/museion/osf';
import { isOfficer } from './museionCampus';
import { addLab, roomWrite, type LabKit } from './museionLab';
import { planLink, type PlanKit } from '../services/museion/planLink';
import { Refused, drop, link, newId, okId, param, pick, text } from './museionKit';

type Who = { uid: string; name: string };
export type FeedFetch = (feed: NonNullable<Source['feed']>) => Promise<{ readings: Reading[]; unit: string }>;
export interface ProjectKit {
  revoke?: LabKit['revoke']; store: MuseionStore; now: () => number; proofs: Proofs; admin?: express.RequestHandler[]; feed?: FeedFetch; osf?: (id: string) => Promise<OsfHead | null>; plan: PlanKit;
  member: (req: express.Request) => Promise<Who>; reader: (req: express.Request) => Promise<{ uid: string } | null>;
  handle: (f: (req: express.Request) => Promise<unknown>) => express.RequestHandler; spend: (uid: string, what: string) => void;
}
const WORK = 'museionWork', SHELF = 400; // a query returns at most 500, so one person's work is shelved by 400s
const PROJECTS = 'museionProjects', TEAM = 'museionTeam', SOURCES = 'museionSources', BATCHES = 'museionBatches', REQUESTS = 'museionRequests', PROFILES = 'museionProfiles', IMPORTS = 'museionImports';
const HOUR = 3_600_000, WINDOW = 200, PAGE = 60;
const batchPath = (sid: string, n: number) => `${BATCHES}/${sid}_${String(n).padStart(8, '0')}`;
const list = (v: unknown, what: string, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map(x => text(x, what, 60)).filter(Boolean);

/** Free public feeds from US government science agencies. Only fixed hosts, with checked parameters. */
export const publicFeed: FeedFetch = async f => {
  const get = async (u: string) => { const r = await fetch(u, { signal: AbortSignal.timeout(12_000) }).catch(() => null); if (!r?.ok) throw new Refused(502, 'That station is not answering right now. Try again later.'); return await r.json() as any; };
  if (f.id === 'USGS') {
    const s = (await get(`https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${f.site}&parameterCd=${f.measure}&period=PT12H`))?.value?.timeSeries?.[0];
    const none = Number(s?.variable?.noDataValue ?? -999999);
    return { unit: String(s?.variable?.unit?.unitCode || ''), readings: (s?.values?.[0]?.value ?? []).map((x: any) => ({ t: Date.parse(x.dateTime), v: Number(x.value) })).filter((x: Reading) => Number.isFinite(x.t) && Number.isFinite(x.v) && x.v !== none) };
  }
  const d = await get(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?date=latest&range=12&station=${f.site}&product=${f.measure}&units=metric&time_zone=gmt&application=museion&format=json`.replace('date=latest&', ''));
  return { unit: f.measure === 'air_pressure' ? 'hPa' : '°C', readings: (d?.data ?? []).map((x: any) => ({ t: Date.parse(`${String(x.t).replace(' ', 'T')}Z`), v: x.v === '' ? NaN : Number(x.v) })).filter((x: Reading) => Number.isFinite(x.t) && Number.isFinite(x.v)) };
};

export function addProjects(r: express.Router, kit: ProjectKit) {
  const { store, now, member, reader, handle, spend, proofs } = kit, feed = kit.feed ?? publicFeed, plan = planLink(kit.plan);
  /** The project must keep working when Plan can't be reached. */
  const quiet = <T,>(p: Promise<T>) => p.catch(e => { console.warn('[museion] plan', e?.message || e); return null; });

  // ── Loading and changing ──
  const load = async (id: string) => { const cur = okId(id) ? await store.get(`${PROJECTS}/${id}`) : null; if (!cur) throw new Refused(404, 'That project does not exist.'); return { p: cur.data as Project, updateTime: cur.updateTime }; };
  /** A private project looks the same as a missing one to anyone outside it. */
  const mayRead = (p: Project, uid?: string | null) => { if (p.visibility !== 'PUBLIC' && !p.members.some(m => m.uid === uid)) throw new Refused(404, 'That project does not exist.'); };
  /** A research office may read a project whose lead shared all of it with that office. */
  const mayLook = async (p: Project, uid?: string | null) => { try { mayRead(p, uid); } catch (e) { if (uid) for (const c of p.campuses ?? []) if (!c.to && c.level === 'FULL' && (await isOfficer(store, c.id, uid))) return; throw e; } };
  /** ORCID iDs and campuses of everyone who worked on it. They change rarely, so they are kept for a minute. */
  const people = new Map<string, { at: number; p: Person | null }>();
  const about = async (p: Project) => { const t = Date.now(), ids = [...new Set([...p.members.map(m => m.who), ...(p.past ?? []).map(x => x.who)].filter((x): x is string => !!x))].slice(0, 200); if (people.size > 5000) people.clear(); await Promise.all(ids.filter(w => t - (people.get(w)?.at ?? 0) > 60_000).map(async w => { const d = await quiet(store.get(`museionPeople/${w}`)); people.set(w, { at: t, p: (d?.data as Person) ?? null }); })); return new Map(ids.flatMap(w => { const x = people.get(w)?.p; return x ? [[w, x] as const] : []; })); };
  const mayWrite = (p: Project, uid: string, role?: Role) => {
    const m = p.members.find(x => x.uid === uid);
    if (!m) throw new Refused(404, 'That project does not exist.');
    if (m.role === 'OBSERVER') throw new Refused(403, 'You can look at this project, but not change it.');
    if (role && m.role !== role) throw new Refused(403, 'Only a project lead can do this.');
  };
  const sourcesOf = async (p: Project) => (await Promise.all(p.sourceIds.map(id => store.get(`${SOURCES}/${id}`)))).flatMap(x => (x ? [x.data as Source] : []));
  const cardOf = (p: Project) => ({ id: p.id, title: p.title, question: p.question, discipline: p.discipline, updatedAt: p.updatedAt, lead: p.members.find(m => m.role === 'LEAD')?.name ?? '', people: p.members.length, visibility: p.visibility });
  /** Locks something into the record and puts a copy in the person's own hands, in the same save. */
  const copies = new WeakMap<Project, CommitWrite[]>();
  const log = async (p: Project, at: number, kind: string, me: Who, content: unknown) => {
    const who = await whoOf(me.uid); p.ledger = await append(p.ledger, { at, kind, by: me.name, who, content });
    const entry = p.ledger[p.ledger.length - 1], w: Work = { uid: me.uid, page: `${me.uid}_${p.id}_${Math.floor(entry.seq / SHELF)}`, who, projectId: p.id, projectTitle: p.title, at, kind, content, entry, hash: entry.hash };
    copies.set(p, [...(copies.get(p) ?? []), { path: `${WORK}/${entry.hash}`, data: drop(w) as any }]);
  };
  const named = async (p: Project) => { for (const m of p.members) m.who ??= await whoOf(m.uid); };
  /** Read, change and write back, retried when someone else wrote in between. */
  const change = async (id: string, f: (p: Project, t: number) => Promise<CommitWrite[] | void>) => {
    for (let i = 0; i < 6; i++) {
      const cur = await load(id), p = structuredClone(cur.p), t = now(), before = p.ledger.length, team = p.members.map(m => m.uid).join();
      const extra = (await f(p, t)) || [];
      await named(p);
      p.updatedAt = t;
      const last = p.ledger[p.ledger.length - 1]?.kind ?? '', closing = p.ledger.length > before && /^(LEFT|REMOVED|CREDIT_)/.test(last); // a full record must still let people leave and be credited
      if (JSON.stringify(p).length > (closing ? 990_000 : 900_000)) throw new Refused(413, 'This project\'s record is full. Start a follow-up project and link the two.');
      const done = await store.commit([
        { path: `${PROJECTS}/${id}`, data: p as any, updateTime: cur.updateTime },
        ...p.members.map(m => ({ path: `${TEAM}/${id}_${m.uid}`, data: { ...cardOf(p), uid: m.uid, role: m.role, stage: stageOf(p, p.sourceIds.length) } })),
        ...(p.campuses ?? []).map(c => ({ path: `museionCampusProjects/${c.id}_${id}`, data: c.to ? { campus: c.id, id, title: p.title, level: c.level, to: c.to, updatedAt: c.to } : { ...cardOf(p), campus: c.id, level: c.level, stage: stageOf(p, p.sourceIds.length), approvals: p.approvals ?? [] } })),
        ...p.ledger.slice(before).map((e: LedgerEntry) => proofs.queue(e.hash)), ...(copies.get(p) ?? []), ...extra, ...(p.room && cur.p.room && team !== p.members.map(m => m.uid).join() ? [roomWrite(p, t)] : []),
      ]);
      if (done.ok) return p;
      if (!done.conflict) throw new Error('commit failed');
      await new Promise(z => setTimeout(z, 25 + Math.random() * 100));
    }
    throw new Refused(409, 'Someone else is updating this project. Try again.');
  };
  const answer = async (p: Project, uid: string | null) => { const [s, tasks, who] = await Promise.all([sourcesOf(p), p.members.some(m => m.uid === uid) ? quiet(plan.tasks(p.id)) : [], about(p)]); return { project: { ...projectView(p, s, uid, tasks, who), stage: stageOf(p, s.reduce((n, x) => n + x.count, 0)) } }; };
  /** For anything a team member changes: sign-in, daily allowance, permission, then the change. */
  const act = (path: string, f: (p: Project, t: number, me: Who, b: any) => Promise<CommitWrite[] | void>, role?: Role) => r.post(`/projects/:id/${path}`, handle(async req => {
    const me = await member(req);
    spend(me.uid, 'project');
    return answer(await change(param(req, 'id'), async (p, t) => { mayWrite(p, me.uid, role); return f(p, t, me, req.body || {}); }), me.uid);
  }));

  const lab = addLab(r, { store, now, member, spend, handle, load, change, mayWrite, whoOf, log, act, sourcesOf, revoke: kit.revoke });

  // ── Projects ──
  r.get('/projects', handle(async req => {
    const me = await member(req);
    return { projects: (await store.find(TEAM, 'uid', me.uid)).map(x => x.data as ProjectCard & { gone?: string }).filter(x => !x.gone).sort((a, b) => b.updatedAt - a.updatedAt) };
  }));
  r.get('/projects/public', handle(async req => {
    const rows = (await store.find(TEAM, 'visibility', 'PUBLIC')).map(x => x.data).filter(x => x.role === 'LEAD' && !x.gone && (!req.query.discipline || x.discipline === req.query.discipline));
    const seen = new Set<string>();
    return { projects: rows.filter(x => !seen.has(x.id) && seen.add(x.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 60).map(({ uid: _u, role: _r, ...x }) => x) };
  }));
  const begin = async (me: Who, b: any, t: number, origin?: Origin) => {
    const id = newId(), p: Project = {
      id, title: text(b.title, 'A title', 200, 4), question: text(b.question, 'Your question', 600, 10), discipline: pick(b.discipline, DISCIPLINES, 'a field'), createdAt: t, updatedAt: t, visibility: 'PRIVATE',
      inviteCode: newId(), members: [{ ...me, who: await whoOf(me.uid), role: 'LEAD', at: t }], plans: [], logs: [], links: [], figures: [], sourceIds: [], ledger: [],
    };
    await log(p, t, 'STARTED', me, { title: p.title, question: p.question, discipline: p.discipline });
    if (origin) { p.origin = origin; await log(p, t, 'BROUGHT_IN', me, origin); }
    spend(me.uid, 'projects');
    const done = await store.commit([{ path: `${PROJECTS}/${id}`, data: p as any, mustNotExist: true }, { path: `${TEAM}/${id}_${me.uid}`, data: { ...cardOf(p), uid: me.uid, role: 'LEAD', stage: 'PLAN' } }, ...p.ledger.map(e => proofs.queue(e.hash)), ...copies.get(p)!]);
    if (!done.ok) throw new Error('commit failed');
    await quiet(plan.ensure(p, t));
    return answer(p, me.uid);
  };
  r.post('/projects', handle(async req => begin(await member(req), req.body || {}, now())));
  // A project from OSF. The browser reads it, so a private key never comes here. For a public one we ask OSF ourselves who is on it.
  r.post('/projects/import', handle(async req => {
    const me = await member(req), b = req.body || {}, o = b.origin || {}, t = now(), id = osfId(String(o.id ?? '')); if (!id) throw new Refused(400, 'That is not an OSF project.');
    const when = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= t ? Math.round(n) : 0; }, num = (v: unknown) => Math.max(0, Math.min(1e15, Math.floor(Number(v) || 0))), rows = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n), opt = (v: unknown, n: number) => (v ? text(v, 'A detail from OSF', n) || undefined : undefined);
    const doi = (v: unknown) => { const s = opt(v, 120); return s && /^10\.\d{4,}\/\S+$/.test(s) ? s : undefined; };
    const pieces = rows(o.pieces, 80).map(String); if (!pieces.length || (Array.isArray(o.pieces) && o.pieces.length > 80) || pieces.some(x => !/^[0-9a-f]{64}$/.test(x))) throw new Refused(400, 'This project is too large to bring in whole. Bring in its components one at a time.');
    const said = rows(o.people, 1500).map((x: any): OsfPerson => drop({ id: /^[a-z0-9]{5}$/i.test(x?.id) ? x.id : undefined, name: text(x?.name, 'A name', 120, 1), orcid: /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(x?.orcid) ? x.orcid : undefined, cited: !!x?.cited, role: ['admin', 'write'].includes(x?.role) ? x.role : 'read' }));
    spend(me.uid, 'imports'); const seen = await quiet((kit.osf ?? (x => checkOsf(x, undefined, process.env.OSF_TOKEN)))(id));
    // OSF's own list wins. People listed only on a component are added from what the browser read.
    const same = (a: OsfPerson, c: OsfPerson) => (a.id && c.id ? a.id === c.id : a.name === c.name), people = seen ? [...seen.people, ...said.filter(x => !seen.people.some(y => same(x, y)))] : said;
    const origin: Origin = drop({ from: 'OSF' as const, id, url: `https://osf.io/${id}/`, at: t, by: me.name, title: seen?.title ?? text(o.title, 'A title', 200, 1), doi: seen ? seen.doi : doi(o.doi), license: seen ? seen.license : opt(o.license, 120), public: seen ? true : !!o.public, created: seen?.created ?? when(o.created), modified: seen?.modified ?? when(o.modified), people,
      plans: rows(o.plans, 100).flatMap((x: any) => (/^[a-z0-9]{5}$/i.test(x?.id) ? [drop({ id: String(x.id), title: text(x.title, 'A title', 200), at: when(x.at), doi: doi(x.doi) })] : [])), count: { parts: num(o.count?.parts), files: num(o.count?.files), bytes: num(o.count?.bytes), wikis: num(o.count?.wikis), events: num(o.count?.events) },
      notes: rows(o.notes, 40).map(x => text(x, 'A note', 400)), pieces, checked: seen ? t : undefined });
    if (JSON.stringify(origin).length > 300_000) throw new Refused(413, 'This project lists too many people to bring in at once. Bring in its components one at a time.');
    return begin(me, b, t, origin);
  }));
  r.post('/projects/:id/import/:n', handle(async req => {
    const me = await member(req), n = Number(param(req, 'n')), s = String(req.body?.text ?? ''), { p } = await load(param(req, 'id')); spend(me.uid, 'pieces'); mayWrite(p, me.uid);
    if (!p.origin?.pieces[n] || (await sha256Hex(s)) !== p.origin.pieces[n]) throw new Refused(400, 'This piece does not match the project’s record.');
    await store.commit([{ path: `${IMPORTS}/${p.id}_${n}`, data: { projectId: p.id, n, text: s } }]); return { ok: true };
  }));
  r.get('/projects/:id/import/:n', handle(async req => { const u = await reader(req), { p } = await load(param(req, 'id')), n = Number(param(req, 'n')); if (!p.members.some(m => m.uid === u?.uid)) throw new Refused(404, 'That project does not exist.'); if (!p.origin?.pieces[n]) throw new Refused(404, 'There is no such piece.'); return { text: ((await store.get(`${IMPORTS}/${p.id}_${n}`))?.data.text as string) ?? null }; }));
  act('copied', async (p, t, me, b) => { if (!p.origin) throw new Refused(409, 'This project did not come from OSF.'); const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0)); p.origin.copied = { at: t, by: me.name, files: n(b.files), bytes: n(b.bytes), missed: n(b.missed) }; await log(p, t, 'FILES_COPIED', me, p.origin.copied); });
  r.post('/projects/join', handle(async req => {
    const me = await member(req), code = text(req.body?.code, 'An invite code', 40, 8);
    spend(me.uid, 'joins');
    const hit = (await store.find(PROJECTS, 'inviteCode', code))[0];
    if (!hit) throw new Refused(404, 'That invite code does not work. Ask the project lead for a new one.');
    const joined = await change(hit.id, async (p, t) => {
      if (p.inviteCode !== code) throw new Refused(404, 'That invite code does not work. Ask the project lead for a new one.');
      if (p.members.some(m => m.uid === me.uid)) return;
      if (p.members.length >= 60) throw new Refused(409, 'This project already has 60 people.');
      p.members.push({ ...me, role: 'MEMBER', at: t });
      await log(p, t, 'JOINED', me, { role: 'MEMBER' });
    });
    await quiet(plan.ensure(joined, now())); await quiet(lab.syncDocs(joined));
    return answer(joined, me.uid);
  }));
  r.get('/projects/:id', handle(async req => { const u = await reader(req), { p } = await load(param(req, 'id')); await mayLook(p, u?.uid); if (p.members.some(m => m.uid === u?.uid)) await quiet(plan.ensure(p, now())); return answer(p, u?.uid ?? null); }));

  act('plan', async (p, t, me, b) => {
    const v = p.plans.length + 1, readings = (await sourcesOf(p)).reduce((n, s) => n + s.count, 0);
    const plan = drop({ v, at: t, by: me.name, expected: text(b.expected, 'What you expect to find', 3000, 10), wrongIf: text(b.wrongIf, 'What would show you are wrong', 3000, 10), method: text(b.method, 'How you will do it', 12_000, 40), why: v > 1 ? text(b.why, 'Why the plan changed', 2000, 10) : undefined, beforeData: readings === 0 });
    p.plans.push(plan);
    await log(p, t, v === 1 ? 'PLAN_FIXED' : 'PLAN_CHANGED', me, plan);
  });
  r.post('/projects/:id/tasks', handle(async req => {
    const me = await member(req), b = req.body || {}, t = now();
    spend(me.uid, 'project');
    const { p } = await load(param(req, 'id'));
    mayWrite(p, me.uid);
    const lost = (): never => { throw new Refused(503, 'Plan is not answering right now. Try again in a moment.'); };
    if (b.id) {
      const was = b.done && !b.remove ? (await quiet(plan.tasks(p.id)))?.find(x => x.id === b.id) : undefined;
      const ok = await quiet(plan.set(p, me.uid, String(b.id), b.remove ? { remove: true } : { done: !!b.done }, t));
      if (ok === null) lost();
      if (!ok) throw new Refused(404, 'That task is gone.');
      if (was && !was.done) return answer(await change(p.id, async (q, t2) => { await log(q, t2, 'TASK_DONE', me, { id: was.id, text: was.text }); }), me.uid);
    } else {
      const due = b.due ? String(b.due) : undefined;
      if (due && !/^\d{4}-\d\d-\d\d$/.test(due)) throw new Refused(400, 'Choose a due date from the calendar.');
      const task = { text: text(b.text, 'A task', 300, 2), who: b.who ? text(b.who, 'A name', 80) : undefined, due };
      if ((await quiet(plan.add(p, me, task, t).then(() => true))) === null) lost();
    }
    return answer(p, me.uid);
  }));
  act('logs', async (p, t, me, b) => {
    const e = { id: newId(), at: t, by: me.name, kind: pick(b.kind, LOGS, 'what kind of entry this is'), text: text(b.text, 'An entry', 4000, 3) };
    p.logs.push(e);
    await log(p, t, e.kind, me, e);
  });
  act('links', async (p, t, me, b) => {
    const l = { id: newId(), at: t, by: me.name, kind: pick(b.kind, LINKS, 'what you are linking'), label: text(b.label, 'A name', 200, 2), url: link(text(b.url, 'A web address', 600, 8), 'The web address')! };
    p.links.push(l);
    await log(p, t, 'LINKED', me, l);
  });
  act('imports', async (p, t, me, b) => { if (!/^[0-9a-f]{64}$/.test(String(b.sha256))) throw new Refused(400, 'The file could not be read.'); await log(p, t, 'IMPORTED', me, { name: text(b.name, 'A file name', 200), sha256: b.sha256 }); });
  act('approvals', async (p, t, me, b) => {
    if (b.end) { const a = p.approvals?.find(x => x.id === b.end); if (!a || a.ended) throw new Refused(404, 'That approval is not in force.'); a.ended = { at: t, by: me.name, why: text(b.why, 'Why it ended', 500, 3) }; return log(p, t, 'APPROVAL_ENDED', me, { id: a.id, why: a.ended.why }); }
    const day = (v: unknown, what: string) => { const s = String(v ?? ''); if (!/^\d{4}-\d\d-\d\d$/.test(s) || !Number.isFinite(Date.parse(s))) throw new Refused(400, `Choose ${what}.`); return s; }, from = day(b.from, 'the day it starts'), until = b.until ? day(b.until, 'the day it ends') : undefined;
    if (until && until < from) throw new Refused(400, 'It ends before it starts. Check the two dates.'); if ((p.approvals?.length ?? 0) >= 100) throw new Refused(409, 'This project has 100 approvals already.');
    const a = drop({ id: newId(), at: t, by: me.name, kind: pick(b.kind, APPROVALS, 'what kind of approval this is'), ref: text(b.ref, 'The approval number', 120, 2), from, until }); (p.approvals ??= []).push(a); await log(p, t, 'APPROVAL_ADDED', me, a);
  });
  act('campus', async (p, t, me, b) => {
    const cid = String(b.campus ?? ''), old = p.campuses?.find(c => c.id === cid);
    if (b.stop) { if (!old || old.to) return; old.to = t; return log(p, t, 'CAMPUS_STOPPED', me, { campus: old.id, name: old.name }); }
    const c = okId(cid) ? await store.get(`museionCampuses/${cid}`) : null; if (!c?.data.domains.some((d: any) => d.provenAt)) throw new Refused(404, 'That campus is not on Museion.'); const level = pick(b.level, LEVELS, 'how much they can see');
    if (old && !old.to && old.level === level) return; if (!old && (p.campuses?.length ?? 0) >= 20) throw new Refused(409, 'A project can be shared with 20 campuses.');
    const share = { id: cid, name: String(c.data.name), level, at: t, by: me.name }; p.campuses = old ? p.campuses!.map(x => (x === old ? share : x)) : [...(p.campuses ?? []), share]; await log(p, t, 'CAMPUS_SHARED', me, { campus: cid, name: share.name, level });
  }, 'LEAD');
  act('visibility', async (p, t, me, b) => {
    const next = b.public ? 'PUBLIC' : 'PRIVATE';
    if (p.visibility === next) return;
    p.visibility = next;
    await log(p, t, next === 'PUBLIC' ? 'MADE_PUBLIC' : 'MADE_PRIVATE', me, { visibility: next });
  }, 'LEAD');
  act('invite', async p => { p.inviteCode = newId(); }, 'LEAD');
  r.post('/projects/:id/members', handle(async req => {
    const me = await member(req), b = req.body || {};
    spend(me.uid, 'project');
    const p = await change(param(req, 'id'), async (p, t) => {
      const leaving = b.remove && b.uid === me.uid; // anyone may leave; only a lead may remove someone else
      if (!leaving) mayWrite(p, me.uid, 'LEAD');
      const m = p.members.find(x => x.uid === b.uid);
      if (!m) throw new Refused(404, 'That person is not in this project.');
      if (m.role === 'LEAD' && p.members.filter(x => x.role === 'LEAD').length === 1) throw new Refused(409, 'A project needs at least one lead. Make someone else a lead first.');
      if (b.remove) {
        p.members = p.members.filter(x => x !== m);
        p.inviteCode = newId(); // or the old code would let them straight back in
        const who = m.who ?? await whoOf(m.uid);
        (p.past ??= []).push({ who, name: m.name, role: m.role, from: m.at, to: t }); // access ends; what they did does not
        await log(p, t, leaving ? 'LEFT' : 'REMOVED', me, { name: m.name, who });
        return [{ path: `${TEAM}/${p.id}_${m.uid}`, data: { id: p.id, uid: m.uid, gone: 'YES', visibility: 'GONE', title: p.title, discipline: p.discipline, until: t } }];
      }
      m.role = pick(b.role, ROLES, 'a role');
      await log(p, t, 'ROLE', me, { name: m.name, who: m.who, role: m.role });
    });
    if ((await quiet(lab.syncDocs(p).then(() => true))) === null && b.remove) throw new Refused(503, 'They were removed from the project, but may still be able to open its shared documents. Open one of the documents from the project again in a moment to finish it.');
    // Their access to the tasks has to change too, so say so if it could not.
    if ((await quiet(plan.ensure(p, now()))) === null) throw new Refused(503, b.remove ? 'They were removed from the project, but Plan is not answering, so they may still see its tasks. Open the project again in a moment.' : 'The role changed here, but Plan is not answering. Open the project again in a moment.');
    return p.members.some(m => m.uid === me.uid) ? answer(p, me.uid) : { left: true };
  }));

  // ── Credit ──
  /** People who left can still speak for their own part. */
  const wasHere = async (p: Project, uid: string) => { const now = p.members.find(m => m.uid === uid), who = await whoOf(uid); if (!now && !p.past?.some(x => x.who === who)) throw new Refused(404, 'That project does not exist.'); return { who, now }; };
  r.get('/past-projects', handle(async req => { const me = await member(req); return { projects: (await store.find(TEAM, 'uid', me.uid)).map(x => x.data).filter(x => x.gone).map(x => ({ id: x.id, title: x.title ?? 'A project', until: x.until ?? 0 })) }; }));
  r.get('/projects/:id/mine', handle(async req => {
    const me = await member(req), { p } = await load(param(req, 'id')), { who, now: m } = await wasHere(p, me.uid);
    const shelves = [...Array.from({ length: Math.ceil(p.ledger.length / SHELF) }, (_, i) => `${me.uid}_${p.id}_${i}`), ...(await sourcesOf(p)).filter(s => s.kind === 'HAND').flatMap(s => Array.from({ length: Math.floor(s.batches / SHELF) + 1 }, (_, i) => `${me.uid}_${s.id}_${i}`))];
    const mine = (await Promise.all(shelves.map(x => store.find(WORK, 'page', x)))).flat().map(x => x.data as Work).sort((a, b) => a.at - b.at || (a.entry?.seq ?? 0) - (b.entry?.seq ?? 0));
    const record: CreditRecord = {
      what: 'plajah-credit-record', v: 1, at: now(), person: await (async () => { const i = (await about(p)).get(who); return drop({ who, name: me.name, orcid: i?.orcid, campuses: i?.campuses }); })(), project: { id: p.id, title: p.title, discipline: p.discipline }, here: !!m, claims: (p.claims ?? []).filter(c => c.who === who),
      times: [...(p.past ?? []).filter(x => x.who === who).map(({ role, from, to }) => ({ role, from, to })), ...(m ? [{ role: m.role, from: m.at }] : [])],
      work: await Promise.all(mine.map(async ({ uid: _u, page: _p, ...w }) => ({ ...w, proof: await proofs.proofOf(w.hash).catch(() => null) }))),
    };
    return { record };
  }));
  r.post('/projects/:id/claims', handle(async req => {
    const me = await member(req), b = req.body || {}; spend(me.uid, 'project');
    const p = await change(param(req, 'id'), async (p, t) => {
      const { who } = await wasHere(p, me.uid), part = pick(b.part, PARTS, 'what you did'), old = p.claims ?? [];
      if (old.some(c => c.who === who && c.part === part)) throw new Refused(409, 'You have already said this.');
      const c: Claim = { id: newId(), at: t, who, name: me.name, part, note: text(b.note, 'What you did', 500, 3), says: [] };
      p.claims = [...old, c]; await log(p, t, 'CREDIT_CLAIMED', me, { id: c.id, part, note: c.note });
    });
    return p.members.some(m => m.uid === me.uid) ? answer(p, me.uid) : { claimed: true };
  }));
  r.post('/projects/:id/claims/:cid/says', handle(async req => {
    const me = await member(req), b = req.body || {}, agree = !!b.agree; spend(me.uid, 'project');
    return answer(await change(param(req, 'id'), async (p, t) => {
      if (!p.members.some(m => m.uid === me.uid)) throw new Refused(404, 'That project does not exist.');
      const c = p.claims?.find(x => x.id === param(req, 'cid')), who = await whoOf(me.uid);
      if (!c) throw new Refused(404, 'That is not in this project.');
      if (c.who === who) throw new Refused(403, 'Someone else has to answer this one.');
      const last = c.says.filter(s => s.who === who).pop(); if (last?.agree === agree) throw new Refused(409, 'You have already said that.'); if (c.says.length >= 120) throw new Refused(409, 'This has enough answers.');
      const say = drop({ at: t, who, name: me.name, agree, why: agree ? undefined : text(b.why, 'Why you disagree', 500, 5) });
      c.says.push(say); await log(p, t, agree ? 'CREDIT_AGREED' : 'CREDIT_QUESTIONED', me, { claim: c.id, ...say });
    }), me.uid);
  }));

  // ── Live data ──
  const clean = (v: unknown, t: number): Reading[] => {
    const rows = Array.isArray(v) ? v : [];
    if (!rows.length || rows.length > 500) throw new Refused(400, 'Send between 1 and 500 readings at a time.');
    return rows.map((x: any) => {
      const at = x?.t === undefined ? t : typeof x.t === 'string' ? Date.parse(x.t) : Number(x.t), n = typeof x?.v === 'number' ? x.v : NaN;
      if (!Number.isFinite(n) || !Number.isFinite(at)) throw new Refused(400, 'Each reading needs a number "v", and a time "t" if it was not taken just now.');
      if (at > t + 300_000 || at < 0) throw new Refused(400, 'A reading has a time in the future. Check the instrument\'s clock.');
      return { t: Math.round(at), v: n };
    });
  };
  /** Chains a batch to the one before it. The time it arrived is ours, so readings can't be slipped in as if they were older. */
  const seal = async (sid: string, make: (s: Source, t: number) => Reading[], check?: (s: Source) => void, hand?: { me: Who; title: string }) => {
    for (let i = 0; i < 6; i++) {
      const cur = okId(sid) ? await store.get(`${SOURCES}/${sid}`) : null;
      if (!cur) throw new Refused(404, 'That instrument is not connected.');
      const s = cur.data as Source, t = now();
      check?.(s);
      if (s.stopped) throw new Refused(409, 'This source was stopped. Connect it again to add readings.');
      const readings = make(s, t);
      if (!readings.length) return { source: s, added: 0 };
      const body = { sourceId: sid, projectId: s.projectId, seq: s.batches + 1, receivedAt: t, ...(hand ? { who: await whoOf(hand.me.uid), by: hand.me.name } : {}), readings, prev: s.head }, batch: Batch = { ...body, hash: await batchHash(body) };
      const newest = readings.reduce((a, b) => (b.t >= a.t ? b : a)), prove = !s.provenAt || t - s.provenAt >= HOUR; // the newest hash covers every batch before it
      const next: Source = { ...s, batches: batch.seq, count: s.count + readings.length, late: s.late + readings.filter(x => t - x.t > HOUR).length, head: batch.hash, lastAt: t, ...(prove ? { provenAt: t } : {}), ...((s.lastT ?? 0) <= newest.t ? { last: newest.v, lastT: newest.t } : {}) };
      const done = await store.commit([{ path: `${SOURCES}/${sid}`, data: next as any, updateTime: cur.updateTime }, { path: batchPath(sid, batch.seq), data: batch as any, mustNotExist: true }, ...(prove || hand ? [proofs.queue(batch.hash)] : []),
        ...(hand ? [{ path: `${WORK}/${batch.hash}`, data: { uid: hand.me.uid, page: `${hand.me.uid}_${sid}_${Math.floor(batch.seq / SHELF)}`, who: batch.who!, projectId: s.projectId, projectTitle: hand.title, at: t, kind: 'READINGS', content: batch, hash: batch.hash } satisfies Work as any }] : [])]);
      if (done.ok) return { source: next, added: readings.length };
      if (!done.conflict) throw new Error('commit failed');
      await new Promise(z => setTimeout(z, 25 + Math.random() * 100));
    }
    throw new Refused(409, 'This instrument is sending faster than readings can be sealed. Send bigger batches, less often.');
  };
  const unseen = (got: Reading[], s: Source) => got.filter(x => x.t > (s.lastT ?? 0)).sort((a, b) => a.t - b.t).slice(-500);
  const newKey = async () => { const key = `msk_${randomBytes(24).toString('base64url')}`; return { key, keyHash: await sha256Hex(key) }; };

  r.post('/projects/:id/sources', handle(async req => {
    const me = await member(req), b = req.body || {}, t = now(), id = newId(), kind = pick(b.kind, { DEVICE: 1, FEED: 1, HAND: 1 }, 'where the readings come from');
    spend(me.uid, 'project');
    const s: Source = { id, projectId: param(req, 'id'), name: text(b.name, 'A name', 120, 2), unit: text(b.unit ?? '', 'A unit', 30), kind, by: me.name, createdAt: t, batches: 0, count: 0, late: 0, head: '' };
    let key: string | undefined, first: Reading[] = [];
    if (kind === 'FEED') {
      const f = pick(b.feed, FEEDS, 'a public feed'), site = String(b.site ?? '').trim();
      if (!/^\d{5,15}$/.test(site)) throw new Refused(400, 'A station number has only digits.');
      s.feed = { id: f, site, measure: pick(b.measure, FEEDS[f].measures, 'what to measure') };
      const got = await feed(s.feed);
      s.unit = got.unit || s.unit; first = got.readings;
    }
    if (kind === 'DEVICE') { const k = await newKey(); key = k.key; s.keyHash = k.keyHash; }
    const p = await change(s.projectId, async (p, t2) => {
      mayWrite(p, me.uid);
      if (p.sourceIds.length >= 40) throw new Refused(409, 'A project can have 40 sources.');
      p.sourceIds.push(id);
      await log(p, t2, 'SOURCE_CONNECTED', me, { id, name: s.name, kind, feed: s.feed ?? null });
      return [{ path: `${SOURCES}/${id}`, data: drop(s) as any, mustNotExist: true }];
    });
    if (first.length) await seal(id, cur => unseen(first, cur)).catch(() => null); // these services are slow, so keep what we already fetched; if that fails, "Get new readings" still works
    return { ...(await answer(p, me.uid)), sourceId: id, key }; // the key is shown once and never stored
  }));
  /** The project and source together, checked to belong to each other. */
  const at = async (req: express.Request) => {
    const { p } = await load(param(req, 'id')), sid = param(req, 'sid');
    if (!p.sourceIds.includes(sid)) throw new Refused(404, 'That source is not in this project.');
    return { p, sid };
  };
  r.post('/projects/:id/sources/:sid/readings', handle(async req => {
    const me = await member(req), { p, sid } = await at(req);
    mayWrite(p, me.uid); spend(me.uid, 'project');
    const { added } = await seal(sid, (s, t) => { if (s.kind !== 'HAND') throw new Refused(409, 'Only the instrument itself can add readings here.'); return clean(req.body?.readings, t); }, undefined, { me, title: p.title });
    const next = await change(p.id, async q => { const who = await whoOf(me.uid); q.hand = { ...q.hand, [who]: (q.hand?.[who] ?? 0) + 1 }; });
    return { ...(await answer(next, me.uid)), added };
  }));
  r.post('/projects/:id/sources/:sid/pull', handle(async req => {
    const me = await member(req), { p, sid } = await at(req);
    mayWrite(p, me.uid); spend(me.uid, 'project');
    const s = (await store.get(`${SOURCES}/${sid}`))?.data as Source | undefined;
    if (!s?.feed) throw new Refused(409, 'This source is not a public feed.');
    if (s.lastAt && now() - s.lastAt < 60_000) return { ...(await answer(p, me.uid)), added: 0 };
    const got = (await feed(s.feed)).readings, { added } = await seal(sid, cur => unseen(got, cur));
    return { ...(await answer(p, me.uid)), added };
  }));
  for (const what of ['key', 'stop'] as const) r.post(`/projects/:id/sources/:sid/${what}`, handle(async req => {
    const me = await member(req), { sid } = await at(req);
    let key: string | undefined;
    const p = await change(param(req, 'id'), async p => {
      mayWrite(p, me.uid, 'LEAD');
      const cur = (await store.get(`${SOURCES}/${sid}`))!, s = cur.data as Source;
      if (what === 'key') { if (s.kind !== 'DEVICE') throw new Refused(409, 'Only instruments have keys.'); const k = await newKey(); key = k.key; s.keyHash = k.keyHash; } else s.stopped = !s.stopped;
      await log(p, now(), what === 'key' ? 'KEY_REPLACED' : s.stopped ? 'SOURCE_STOPPED' : 'SOURCE_RESTARTED', me, { id: sid, name: s.name });
      return [{ path: `${SOURCES}/${sid}`, data: s as any, updateTime: cur.updateTime }];
    });
    return { ...(await answer(p, me.uid)), key };
  }));
  const batches = async (sid: string, from: number, to: number) => {
    const got = await Promise.all(Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => store.get(batchPath(sid, from + i))));
    if (got.some(x => !x)) throw new Error('a batch is missing');
    return got.map(x => x!.data as Batch);
  };
  r.get('/projects/:id/sources/:sid/batches', handle(async req => {
    const u = await reader(req), { p, sid } = await at(req);
    await mayLook(p, u?.uid);
    const s = (await store.get(`${SOURCES}/${sid}`))!.data as Source, before = Math.floor(Number(req.query.before)) || Infinity, to = Math.min(s.batches, before - 1), after = Math.max(0, Math.floor(Number(req.query.after)) || 0);
    const { keyHash: _k, ...view } = s;
    return { source: view, batches: await batches(sid, Math.max(1, after + 1, to - PAGE + 1), to) };
  }));

  const beats = new Map<string, number[]>();
  r.post('/ingest/:sid', handle(async req => {
    const sid = param(req, 'sid'), key = String(req.headers['x-museion-key'] || ''), t = now();
    const recent = (beats.get(sid) ?? []).filter(x => t - x < 60_000);
    if (recent.length >= 30) throw new Refused(429, 'At most 30 batches a minute. Put more readings in each one.');
    if (beats.size > 5000) beats.clear();
    beats.set(sid, [...recent, t]);
    const h = await sha256Hex(key);
    const { source, added } = await seal(sid, (_s, at) => clean(req.body?.readings, at), s => { if (!s.keyHash || s.keyHash !== h) throw new Refused(401, 'That instrument key is not right.'); });
    return { ok: true, added, batch: source.batches, sealed: source.head };
  }));

  act('figures', async (p, t, me, b) => {
    if (!p.sourceIds.includes(b.sourceId)) throw new Refused(400, 'Choose which readings to use.');
    if (p.figures.length >= 60) throw new Refused(409, 'A project can hold 60 figures.');
    const s = (await store.get(`${SOURCES}/${b.sourceId}`))!.data as Source;
    if (!s.batches) throw new Refused(409, 'There are no readings yet.');
    const from = Math.max(1, s.batches - WINDOW + 1), used = await batches(s.id, from, s.batches);
    const recipe = { drop: pick(b.drop ?? 'NONE', { NONE: 1, OUTLIERS: 1 }, 'what to leave out'), smooth: Number(pick(String(b.smooth ?? 1), SMOOTH, 'how to average')) };
    const core = { sourceId: s.id, from, upTo: s.batches, head: s.head, recipe, result: runRecipe(used.flatMap(x => x.readings), recipe) };
    const f: Figure = drop({ id: newId(), at: t, by: me.name, title: text(b.title, 'A title', 200, 3), note: b.note ? text(b.note, 'A note', 1500) : undefined, ...core, digest: await figureDigest(core) });
    p.figures.push(f);
    await log(p, t, 'FIGURE_MADE', me, { id: f.id, title: f.title, digest: f.digest });
  });

  // ── People ──
  r.get('/profile', handle(async req => { const me = await member(req); return { profile: (await store.get(`${PROFILES}/${me.uid}`))?.data ?? null, name: me.name }; }));
  r.post('/profile', handle(async req => {
    const me = await member(req), b = req.body || {};
    spend(me.uid, 'other');
    const profile: Profile = {
      ...me, at: now(), open: b.open ? 'YES' : 'NO', headline: text(b.headline, 'One line about your work', 160, 3), place: text(b.place ?? '', 'Where you work', 120),
      disciplines: [...new Set(list(b.disciplines, 'A field', 6))].filter(d => Object.prototype.hasOwnProperty.call(DISCIPLINES, d)), skills: list(b.skills, 'A skill', 15), helps: list(b.helps, 'A way to help', 7).filter(k => Object.prototype.hasOwnProperty.call(HELP, k)) as Profile['helps'],
    };
    if (!profile.disciplines.length) throw new Refused(400, 'Choose at least one field.');
    if (!(await store.commit([{ path: `${PROFILES}/${me.uid}`, data: profile as any }])).ok) throw new Error('commit failed');
    return { profile, name: me.name };
  }));
  r.get('/requests', handle(async req => {
    const u = await reader(req), q = req.query;
    const rows = (await store.latest(REQUESTS, 'at', 300)).map(x => x.data as HelpRequest);
    return { requests: rows.filter(x => !x.hidden && (x.state === 'OPEN' || x.uid === u?.uid) && (!q.kind || x.kind === q.kind) && (!q.discipline || x.discipline === q.discipline)).slice(0, 100).map(x => requestView(x, u?.uid ?? null)) };
  }));
  r.post('/requests', handle(async req => {
    const me = await member(req), b = req.body || {}, kind = pick(b.kind, HELP, 'what you need');
    const q: HelpRequest = { id: newId(), ...me, at: now(), kind, discipline: pick(b.discipline, DISCIPLINES, 'a field'), title: text(b.title, 'A short title', 160, 6), detail: text(b.detail, 'A few details', 3000, 20), skills: list(b.skills, 'A skill', 10), state: 'OPEN', answers: [] };
    if (b.projectId) { const { p } = await load(String(b.projectId)); mayWrite(p, me.uid); q.projectId = p.id; if (p.visibility === 'PUBLIC') q.projectTitle = p.title; }
    spend(me.uid, 'requests');
    if (!(await store.commit([{ path: `${REQUESTS}/${q.id}`, data: q as any, mustNotExist: true }])).ok) throw new Error('commit failed');
    return { request: requestView(q, me.uid) };
  }));
  const onRequest = async (id: string, f: (q: HelpRequest) => void) => {
    for (let i = 0; i < 5; i++) {
      const cur = okId(id) ? await store.get(`${REQUESTS}/${id}`) : null;
      if (!cur || cur.data.hidden) throw new Refused(404, 'That request is gone.');
      const q = structuredClone(cur.data) as HelpRequest;
      f(q);
      const done = await store.commit([{ path: `${REQUESTS}/${id}`, data: q as any, updateTime: cur.updateTime }]);
      if (done.ok) return q;
      if (!done.conflict) throw new Error('commit failed');
    }
    throw new Refused(409, 'Someone else answered at the same moment. Try again.');
  };
  r.post('/requests/:id/answers', handle(async req => {
    const me = await member(req), body = text(req.body?.text, 'Your answer', 4000, 10);
    spend(me.uid, 'other');
    return { request: requestView(await onRequest(param(req, 'id'), q => {
      if (q.state !== 'OPEN') throw new Refused(409, 'This request is closed.');
      if (q.uid === me.uid) throw new Refused(403, 'This is your own request.');
      if (q.answers.length >= 100 || q.answers.filter(a => a.uid === me.uid).length >= 3) throw new Refused(409, 'You have already answered this.');
      q.answers.push({ id: newId(), ...me, at: now(), text: body });
    }), me.uid) };
  }));
  r.post('/requests/:id/close', handle(async req => { const me = await member(req); return { request: requestView(await onRequest(param(req, 'id'), q => { if (q.uid !== me.uid) throw new Refused(404, 'That request is not yours.'); q.state = 'CLOSED'; }), me.uid) }; }));
  if (kit.admin) r.post('/requests/:id/moderate', ...kit.admin, handle(async req => {
    const reason = text(req.body?.reason, 'A reason', 1000, 5);
    await onRequest(param(req, 'id'), q => { const x: { hidden?: string } | undefined = req.body?.answerId ? q.answers.find(a => a.id === req.body.answerId) : q; if (!x) throw new Refused(404, 'That is no longer here.'); x.hidden = reason; });
    return { ok: true };
  }));
  r.get('/requests/:id/matches', handle(async req => {
    const me = await member(req), cur = okId(param(req, 'id')) ? await store.get(`${REQUESTS}/${param(req, 'id')}`) : null, q = cur?.data as HelpRequest | undefined;
    if (!q || q.uid !== me.uid) throw new Refused(404, 'That request is not yours.');
    const team = q.projectId ? (await load(q.projectId)).p.members.map(m => m.uid) : []; // a teammate can't be an independent reviewer
    const people = (await store.find(PROFILES, 'open', 'YES')).map(x => x.data as Profile).filter(p => p.uid !== me.uid && !team.includes(p.uid));
    return { people: people.flatMap(p => { const f = fit(p, q); return f ? [{ uid: p.uid, name: p.name, headline: p.headline, place: p.place, reasons: f.reasons, points: f.points }] : []; }).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)).slice(0, 20).map(({ points: _p, ...x }) => x) };
  }));

  // ── Public proof ──
  r.get('/proof/:hash', handle(async req => ({ proof: await proofs.proofOf(param(req, 'hash')) })));
  for (const part of ['file', 'ots'] as const) r.get(`/epochs/:n/${part}`, async (req, res) => {
    try {
      const e = await proofs.ots(Number(req.params.n));
      if (!e) return void res.status(404).json({ error: 'No such proof.' });
      const name = `plajah-proof-${Number(req.params.n)}.json`, ots = part === 'ots';
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${name}${ots ? '.ots' : ''}"`);
      res.end(ots ? Buffer.from(e.ots) : e.file);
    } catch { res.status(503).json({ error: 'The proof could not be read. Try again shortly.' }); }
  });
  return { changeProject: change, logProject: log, forget: (who: string) => { people.delete(who); } };
}
