// Campuses, research offices and ORCID iDs. Mounted by routes/museion.ts under /api/museion.
//
// You        GET /me · POST /orcid {id} · POST /orcid/check · POST /orcid/remove · GET /orcid/works
//            GET /orcid/start · GET /orcid/done · POST /orcid/finish {code,state}   (only once ORCID sign-in is registered)
// Campus     POST /campuses {name,domain} · GET /campuses/mine · GET /campuses/find?domain= · GET /campuses/:id
//            POST /campuses/:id/{domains,prove,officers,code} · POST /campuses/office {code}
//            POST /campuses/join · POST /campuses/:id/leave
// Office     GET /campuses/:id/projects · POST /campuses/:id/projects/:pid/confirm {approval}
// Admin      POST /campuses/:id/provider {provider}
// Nothing here can remove a person from a project, or change or delete work or credit.
import { resolveTxt } from 'node:dns/promises';
import type express from 'express';
import { append } from '../services/museion/ledger';
import { whoOf } from '../services/museion/credit';
import { cleanDomain, domainsAbove, orcidOf, readOrcid, type Affiliation, type Campus, type CampusView, type Person } from '../services/museion/campus';
import type { Project } from '../services/museion/project';
import type { CommitWrite } from '../services/firebaseAdminRest';
import type { Proofs } from '../services/ledger/publicProof';
import type { MuseionStore } from './museion';
import { Refused, drop, newId, okId, param, text } from './museionKit';

type Who = { uid: string; name: string };
export type Token = { uid: string; isAnonymous: boolean; email?: string; emailVerified?: boolean; provider?: string };
export interface CampusKit {
  store: MuseionStore; now: () => number; proofs: Proofs; admin?: express.RequestHandler[];
  member: (req: express.Request) => Promise<Who>; reader: (req: express.Request) => Promise<Token | null>;
  handle: (f: (req: express.Request) => Promise<unknown>) => express.RequestHandler; spend: (uid: string, what: string) => void;
  txt?: (host: string) => Promise<string[]>; orcid?: (id: string) => Promise<any>;
  /** from museionProjects.ts */ changeProject: (id: string, f: (p: Project, t: number) => Promise<CommitWrite[] | void>) => Promise<Project>; logProject: (p: Project, t: number, kind: string, me: Who, content: unknown) => Promise<void>; forget: (who: string) => void;
}
const CAMPUS = 'museionCampuses', DOMAINS = 'museionDomains', OFFICERS = 'museionOfficers', SHARED = 'museionCampusProjects', PEOPLE = 'museionPeople', ORCIDS = 'museionOrcids', STATES = 'museionOrcidStates';
const siteUrl = () => (process.env.VITE_APP_URL || 'https://plajah.com').replace(/\/$/, '');
const lookTxt = async (host: string) => { try { return (await resolveTxt(host)).map(x => x.join('')); } catch (e: any) { if (['ENOTFOUND', 'ENODATA'].includes(e?.code)) return []; throw new Refused(502, 'The domain’s records could not be looked up. Try again in a few minutes.'); } };
const lookOrcid = async (id: string) => {
  const r = await fetch(`https://pub.orcid.org/v3.0/${id}/record`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (r?.status === 404) throw new Refused(404, 'ORCID has no record with that iD.'); if (!r?.ok) throw new Refused(502, 'ORCID is not answering right now. Try again later.');
  return r.json();
};
export const isOfficer = async (store: MuseionStore, campus: string, uid: string) => (await store.get(`${OFFICERS}/${campus}_${uid}`))?.data.on === 'YES';

export function addCampus(r: express.Router, kit: CampusKit) {
  const { store, now, member, reader, handle, spend, proofs } = kit, txt = kit.txt ?? lookTxt, orcid = kit.orcid ?? lookOrcid;

  // ── Changing one stored thing safely ──
  async function change<T>(path: string, make: (cur: T | null, t: number) => Promise<{ next: T; also?: CommitWrite[] }>): Promise<T> {
    for (let i = 0; i < 6; i++) {
      const cur = await store.get(path), t = now(), { next, also } = await make(cur ? structuredClone(cur.data) as T : null, t);
      const done = await store.commit([{ path, data: drop(next as any), ...(cur ? { updateTime: cur.updateTime } : { mustNotExist: true }) }, ...(also ?? [])]);
      if (done.ok) return next; if (!done.conflict) throw new Error('commit failed');
      await new Promise(z => setTimeout(z, 25 + Math.random() * 100));
    }
    throw new Refused(409, 'Someone else is changing this. Try again.');
  }
  const changePerson = async (uid: string, f: (p: Person, t: number) => CommitWrite[] | void) => { const who = await whoOf(uid), done = await change<Person>(`${PEOPLE}/${who}`, async (cur, t) => { const p = cur ?? { who }, also = f(p, t) || []; return { next: drop(p), also }; }); kit.forget(who); return done; };
  const changeCampus = (id: string, f: (c: Campus, t: number) => Promise<CommitWrite[] | void>) => {
    if (!okId(id)) throw new Refused(404, 'That campus does not exist.');
    return change<Campus>(`${CAMPUS}/${id}`, async (c, t) => { if (!c) throw new Refused(404, 'That campus does not exist.'); const n = c.ledger.length, also = (await f(c, t)) || []; c.updatedAt = t; if (JSON.stringify(c).length > 900_000) throw new Refused(413, 'This campus’s record is full. Ask Plajah support.'); return { next: c, also: [...also, ...c.ledger.slice(n).map(e => proofs.queue(e.hash))] }; });
  };
  const note = async (c: Campus, t: number, kind: string, me: Who, content: unknown) => { c.ledger = await append(c.ledger, { at: t, kind, by: me.name, who: await whoOf(me.uid), content }); };
  const load = async (id: string) => { const c = okId(id) ? await store.get(`${CAMPUS}/${id}`) : null; if (!c) throw new Refused(404, 'That campus does not exist.'); return c.data as Campus; };
  const mustBeOffice = (c: Campus, uid: string) => { if (!c.officers.some(o => o.uid === uid)) throw new Refused(403, 'Only the research office can do this.'); };
  const proven = (c: Campus) => c.domains.some(d => d.provenAt);
  const view = (c: Campus, uid: string | null): CampusView => {
    const office = c.officers.some(o => o.uid === uid);
    return { id: c.id, name: c.name, proven: proven(c), office, ...(c.provider ? { provider: c.provider } : {}), domains: c.domains.filter(d => office || d.provenAt).map(d => ({ name: d.name, proven: !!d.provenAt, ...(office ? { code: d.code } : {}) })), ...(office ? { officeCode: c.officeCode, officers: c.officers.map(o => ({ name: o.name, at: o.at, me: o.uid === uid })), record: c.ledger.slice(-100).map(({ at, by, kind }) => ({ at, by, kind })).reverse() } : {}) };
  };
  /** The campus that has proved it owns this email's domain. */
  const campusFor = async (domain: string) => { for (const d of domainsAbove(domain)) { const hit = await store.get(`${DOMAINS}/${d}`); if (hit) return { campus: await load(hit.data.campus), domain: d }; } return null; };
  /** An address counts when it was checked by email, or came through that campus's own sign-in. */
  const addressOf = (u: Token | null) => (u?.email && (u.emailVerified || /^(saml|oidc)\./.test(u.provider ?? '')) ? cleanDomain(u.email) : '');

  // ── You ──
  const me = async (req: express.Request) => {
    const m = await member(req), who = await whoOf(m.uid), u = await reader(req), domain = addressOf(u), hit = domain ? await campusFor(domain) : null, p = ((await store.get(`${PEOPLE}/${who}`))?.data ?? { who }) as Person & { asked?: string };
    const offices = (await store.find(OFFICERS, 'uid', m.uid)).filter(x => x.data.on === 'YES').map(x => ({ id: x.data.campus, name: x.data.name }));
    return { who, name: m.name, orcid: p.orcid ?? null, orcidName: p.orcidName ?? null, asked: p.asked ?? null, link: `${siteUrl()}/?researcher=${who}`, orcidSignIn: !!(process.env.ORCID_CLIENT_ID && process.env.ORCID_CLIENT_SECRET), campuses: p.campuses ?? [], offices, offer: hit && !p.campuses?.some(c => c.id === hit.campus.id && !c.to) ? { id: hit.campus.id, name: hit.campus.name, domain: hit.domain } : null };
  };
  r.get('/me', handle(me));
  const keepOrcid = async (uid: string, id: string, name: string) => {
    const owner = await store.get(`${ORCIDS}/${id}`), who = await whoOf(uid); if (owner?.data.who && owner.data.who !== who) throw new Refused(409, 'That ORCID iD is already connected to another Plajah account.');
    await changePerson(uid, (p, t) => { const old = p.orcid; p.orcid = id; p.orcidName = name; p.orcidAt = t; delete (p as any).asked; return [{ path: `${ORCIDS}/${id}`, data: { who }, ...(owner ? { updateTime: owner.updateTime } : { mustNotExist: true }) }, ...(old && old !== id ? [{ path: `${ORCIDS}/${old}`, data: { who: '' } }] : [])]; });
  };
  r.post('/orcid', handle(async req => {
    const m = await member(req), id = orcidOf(String(req.body?.id ?? '')); if (!id) throw new Refused(400, 'That is not an ORCID iD. It has 16 characters, like 0000-0002-1825-0097.');
    spend(m.uid, 'orcid'); await orcid(id); await changePerson(m.uid, p => { (p as any).asked = id; }); return me(req);
  }));
  r.post('/orcid/check', handle(async req => {
    const m = await member(req), who = await whoOf(m.uid), id = (await store.get(`${PEOPLE}/${who}`))?.data.asked; if (!id) throw new Refused(400, 'Type your ORCID iD first.');
    spend(m.uid, 'orcid'); const rec = readOrcid(await orcid(id)), found = rec.links.some(x => { try { const u = new URL(x); return u.host.replace(/^www\./, '') === new URL(siteUrl()).host.replace(/^www\./, '') && u.searchParams.get('researcher') === who; } catch { return false; } });
    if (!found) throw new Refused(409, 'Your Plajah link is not on that ORCID record yet. Check that it is saved, and that “Everyone” can see it.');
    await keepOrcid(m.uid, id, rec.name); return me(req);
  }));
  r.post('/orcid/remove', handle(async req => { const m = await member(req); await changePerson(m.uid, p => { const old = p.orcid; delete p.orcid; delete p.orcidName; delete p.orcidAt; delete (p as any).asked; return old ? [{ path: `${ORCIDS}/${old}`, data: { who: '' } }] : []; }); return me(req); }));
  r.get('/orcid/works', handle(async req => { const m = await member(req), id = (await store.get(`${PEOPLE}/${await whoOf(m.uid)}`))?.data.orcid; if (!id) throw new Refused(400, 'Connect your ORCID iD first.'); spend(m.uid, 'orcid'); return { works: readOrcid(await orcid(id)).works.slice(0, 200) }; }));
  // Signing in at ORCID itself. The code comes back to the browser that asked, and only the same signed-in person can use it.
  const back = () => `${siteUrl()}/api/museion/orcid/done`;
  r.get('/orcid/start', handle(async req => {
    const m = await member(req), cid = process.env.ORCID_CLIENT_ID; if (!cid || !process.env.ORCID_CLIENT_SECRET) throw new Refused(404, 'Signing in at ORCID is not set up yet. Add your Plajah link to your record instead.');
    spend(m.uid, 'orcid'); const state = `${newId()}${newId()}`; await store.commit([{ path: `${STATES}/${state}`, data: { uid: m.uid, at: now() }, mustNotExist: true }]);
    return { url: `https://orcid.org/oauth/authorize?${new URLSearchParams({ client_id: cid, response_type: 'code', scope: '/authenticate', redirect_uri: back(), state })}` };
  }));
  r.get('/orcid/done', (_req, res) => { res.type('html').send('<!doctype html><title>ORCID</title><p>You can close this window.</p><script>var q=new URLSearchParams(location.search);new BroadcastChannel("plajah-orcid").postMessage({code:q.get("code"),state:q.get("state")});history.replaceState(null,"",location.pathname);setTimeout(close,300)</script>'); });
  r.post('/orcid/finish', handle(async req => {
    const m = await member(req), code = text(req.body?.code, 'A code from ORCID', 200, 4), state = String(req.body?.state ?? ''), s = okId(state) ? await store.get(`${STATES}/${state}`) : null;
    if (!s || s.data.uid !== m.uid || s.data.used || now() - s.data.at > 900_000) throw new Refused(400, 'That ORCID sign-in ran out. Start again.');
    if (!(await store.commit([{ path: `${STATES}/${state}`, data: { ...s.data, used: 'YES' }, updateTime: s.updateTime }])).ok) throw new Refused(409, 'That ORCID sign-in was already used. Start again.');
    const q = await fetch('https://orcid.org/oauth/token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: process.env.ORCID_CLIENT_ID ?? '', client_secret: process.env.ORCID_CLIENT_SECRET ?? '', grant_type: 'authorization_code', code, redirect_uri: back() }), signal: AbortSignal.timeout(12_000) }).catch(() => null), j: any = q?.ok ? await q.json() : null, id = orcidOf(String(j?.orcid ?? ''));
    if (!id) throw new Refused(502, 'ORCID did not confirm the sign-in. Start again.'); await keepOrcid(m.uid, id, String(j.name ?? '').slice(0, 200)); return me(req);
  }));

  // ── Campuses ──
  const newDomain = (v: unknown, t: number) => { const name = cleanDomain(String(v ?? '')); if (!name) throw new Refused(400, 'Type your web domain, like example.edu.'); return { name, code: `plajah-campus=${newId()}${newId()}`, at: t }; };
  r.post('/campuses', handle(async req => {
    const m = await member(req), t = now(), d = newDomain(req.body?.domain, t), id = newId(), who = await whoOf(m.uid); spend(m.uid, 'campus');
    if (await store.get(`${DOMAINS}/${d.name}`)) throw new Refused(409, 'That domain already has a research office here. Ask it for an office code.');
    const c: Campus = { id, name: text(req.body?.name, 'A name', 160, 3), createdAt: t, updatedAt: t, domains: [d], officers: [{ ...m, who, at: t }], officeCode: `${newId()}${newId()}`, ledger: [] };
    await note(c, t, 'CAMPUS_STARTED', m, { name: c.name, domain: d.name });
    if (!(await store.commit([{ path: `${CAMPUS}/${id}`, data: c as any, mustNotExist: true }, { path: `${OFFICERS}/${id}_${m.uid}`, data: { campus: id, uid: m.uid, name: c.name, on: 'YES' } }, proofs.queue(c.ledger[0].hash)])).ok) throw new Error('commit failed');
    return { campus: view(c, m.uid) };
  }));
  r.get('/campuses/mine', handle(async req => { const m = await member(req), mine = (await store.find(OFFICERS, 'uid', m.uid)).filter(x => x.data.on === 'YES'); return { campuses: await Promise.all(mine.map(async x => view(await load(x.data.campus), m.uid))) }; }));
  /** Before sign-in: which campus sign-in goes with this address. Only the domain is sent. */
  r.get('/campuses/find', handle(async req => { const d = cleanDomain(String(req.query.domain ?? '')), hit = d ? await campusFor(d) : null; return { campus: hit ? { id: hit.campus.id, name: hit.campus.name, proven: true, provider: hit.campus.provider ?? null } : null }; }));
  r.post('/campuses/office', handle(async req => {
    const m = await member(req), code = text(req.body?.code, 'An office code', 60, 16); spend(m.uid, 'joins');
    const hit = (await store.find(CAMPUS, 'officeCode', code))[0]; if (!hit) throw new Refused(404, 'That office code does not work. Ask your research office for a new one.');
    const c = await changeCampus(hit.id, async (c, t) => { if (c.officeCode !== code) throw new Refused(404, 'That office code does not work. Ask your research office for a new one.'); if (c.officers.some(o => o.uid === m.uid)) return; if (c.officers.length >= 50) throw new Refused(409, 'This office already has 50 people.'); c.officers.push({ ...m, who: await whoOf(m.uid), at: t }); c.officeCode = `${newId()}${newId()}`; await note(c, t, 'OFFICER_JOINED', m, {}); return [{ path: `${OFFICERS}/${c.id}_${m.uid}`, data: { campus: c.id, uid: m.uid, name: c.name, on: 'YES' } }]; });
    return { campus: view(c, m.uid) };
  }));
  r.post('/campuses/join', handle(async req => {
    const m = await member(req), u = await reader(req), domain = addressOf(u), hit = domain ? await campusFor(domain) : null; spend(m.uid, 'joins');
    if (!hit) throw new Refused(403, 'Your account’s email is not from a campus on Museion. Verify a campus email on your account first.');
    if (/^(saml|oidc)\./.test(u?.provider ?? '') && u?.provider !== hit.campus.provider) throw new Refused(403, 'That sign-in belongs to another campus.');
    await changePerson(m.uid, (p, t) => { if (!p.campuses?.some(c => c.id === hit.campus.id && !c.to)) p.campuses = [...(p.campuses ?? []), { id: hit.campus.id, name: hit.campus.name, domain: hit.domain, from: t } satisfies Affiliation]; });
    return me(req);
  }));
  r.get('/campuses/:id', handle(async req => view(await load(param(req, 'id')), (await reader(req))?.uid ?? null)));
  r.post('/campuses/:id/leave', handle(async req => { const m = await member(req); await changePerson(m.uid, (p, t) => { for (const c of p.campuses ?? []) if (c.id === param(req, 'id') && !c.to) c.to = t; }); return me(req); }));
  const office = (path: string, f: (c: Campus, t: number, m: Who, b: any) => Promise<CommitWrite[] | void>) => r.post(`/campuses/:id/${path}`, handle(async req => { const m = await member(req); spend(m.uid, 'campusWork'); return { campus: view(await changeCampus(param(req, 'id'), async (c, t) => { mustBeOffice(c, m.uid); return f(c, t, m, req.body || {}); }), m.uid) }; }));
  office('domains', async (c, t, m, b) => { const d = newDomain(b.domain, t); if (c.domains.some(x => x.name === d.name)) throw new Refused(409, 'You have already added that domain.'); if (c.domains.length >= 10) throw new Refused(409, 'A campus can have 10 domains.'); c.domains.push(d); await note(c, t, 'DOMAIN_ADDED', m, { domain: d.name }); });
  office('prove', async (c, t, m, b) => {
    const d = c.domains.find(x => x.name === b.domain); if (!d) throw new Refused(404, 'That domain is not on this campus.'); if (d.provenAt) return;
    if (!(await txt(`_plajah.${d.name}`)).some(x => x.trim() === d.code)) throw new Refused(409, `The record is not on _plajah.${d.name} yet. New records can take an hour to appear.`);
    if (await store.get(`${DOMAINS}/${d.name}`)) throw new Refused(409, 'Another campus has already proved that domain. Contact Plajah support.');
    d.provenAt = t; await note(c, t, 'DOMAIN_PROVEN', m, { domain: d.name }); return [{ path: `${DOMAINS}/${d.name}`, data: { campus: c.id, at: t }, mustNotExist: true }];
  });
  office('code', async (c, t, m) => { c.officeCode = `${newId()}${newId()}`; await note(c, t, 'CODE_CHANGED', m, {}); });
  office('officers', async (c, t, m, b) => { // someone leaves the office, by name and the moment they joined
    const o = c.officers.find(x => x.at === b.at && x.name === b.name); if (!o) throw new Refused(404, 'That person is not in this office.'); if (c.officers.length === 1) throw new Refused(409, 'An office needs at least one person.');
    c.officers = c.officers.filter(x => x !== o); c.officeCode = `${newId()}${newId()}`; await note(c, t, 'OFFICER_LEFT', m, { name: o.name, who: o.who }); return [{ path: `${OFFICERS}/${c.id}_${o.uid}`, data: { campus: c.id, uid: o.uid, name: c.name, on: 'NO' } }];
  });

  // ── The research office ──
  r.get('/campuses/:id/projects', handle(async req => {
    const m = await member(req), c = await load(param(req, 'id')); mustBeOffice(c, m.uid);
    const rows = (await store.find(SHARED, 'campus', c.id)).map(x => { const { campus: _c, ...d } = x.data; return d; }).sort((a, b) => b.updatedAt - a.updatedAt); return { projects: rows, more: rows.length >= 500 };
  }));
  r.post('/campuses/:id/projects/:pid/confirm', handle(async req => {
    const m = await member(req), c = await load(param(req, 'id')); mustBeOffice(c, m.uid); if (!proven(c)) throw new Refused(403, 'Prove your domain first. A confirmation has to come from a real campus.'); spend(m.uid, 'campusWork');
    await kit.changeProject(param(req, 'pid'), async (p, t) => {
      if (!p.campuses?.some(x => x.id === c.id && !x.to)) throw new Refused(404, 'That project is not shared with this campus.');
      const a = p.approvals?.find(x => x.id === req.body?.approval); if (!a || a.ended) throw new Refused(404, 'That approval is not in force.'); if (a.confirmed) return;
      a.confirmed = { at: t, by: m.name, campus: c.name }; await kit.logProject(p, t, 'APPROVAL_CONFIRMED', m, { id: a.id, campus: c.id, name: c.name });
    });
    return { ok: true };
  }));
  r.post('/campuses/:id/provider', ...(kit.admin ?? [(_q, s) => void s.status(403).json({ error: 'Not available.' })]), handle(async req => {
    const v = String(req.body?.provider ?? ''); if (v && !/^(saml|oidc)\.[a-z0-9.-]{2,60}$/.test(v)) throw new Refused(400, 'Use the provider ID from Firebase, like saml.example.');
    return { campus: view(await changeCampus(param(req, 'id'), async (c, t) => { if (!proven(c)) throw new Refused(409, 'This campus has not proved its domain.'); if (v) c.provider = v; else delete c.provider; await note(c, t, 'SIGN_IN_SET', { uid: 'plajah', name: 'Plajah' }, { provider: v }); }), null) };
  }));
}
