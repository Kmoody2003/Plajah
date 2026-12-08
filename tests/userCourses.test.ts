// User templates and user-made courses: first-party games stay locked; the one Kith Kart course is copied per user and
// published under that user's account as a user-made course (services/gamestudio/userTemplates.ts, routes/userCourses.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { KITH_KART_TEMPLATE, checkPublishable, copyUserTemplate, isFirstPartyProject, toUserCourse, userCourseId, type UserCourse } from '../services/gamestudio/userTemplates';
import { createUserCoursesRouter, restCourseStore, type UserCourseStore } from '../routes/userCourses';
import { validateProject } from '../services/gamestudio/validate';
import { lexiconProject } from '../services/gamestudio/projects/lexicon';
import { newProjectFor } from '../services/gamestudio/runtime';
import type { GameProject } from '../services/gamestudio/schema';

const T = KITH_KART_TEMPLATE;
const level = (id: string, module: string) => ({ id, name: id, module: { id: module, params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [],
  paths: [{ id: 'track-1', kind: 'track', points: [[0, 0, 0], [40, 0, 0], [40, 0, 40]], width: 9, closed: true }] });
/** The shipped template: the user course plus another first-party course that must never be copied out. */
const template = (): GameProject => ({ kind: 'plajah.game', version: 1, id: 'kith-kart-template', name: 'Kith Kart', template: 'racer', runtime: { game: T.runtime },
  startLevel: 'crestfall', levels: [level('crestfall', T.courseModule), level('other', `${T.runtime}.other`)], assets: [], rules: [], createdAt: 1, updatedAt: 1 } as unknown as GameProject);

test('first-party projects are locked; only the Kith Kart runtime is a user template', () => {
  assert.equal(isFirstPartyProject(newProjectFor('rift-realm')), true);
  assert.equal(isFirstPartyProject(lexiconProject()), true);
  assert.equal(isFirstPartyProject(template()), false);
  assert.throws(() => copyUserTemplate(lexiconProject()), /First-party games stay with Plajah/);
  for (const p of [newProjectFor('rift-realm'), lexiconProject()]) {
    const c = checkPublishable(p);
    assert.equal(c.ok, false);
    assert.match(c.errors.join(' '), /First-party games stay with Plajah|Only Kith Kart/);
  }
});

test('opening the template gives the user their own copy of the one course', () => {
  const src = template();
  const copy = copyUserTemplate(src, { now: 1_000_000, rand: () => 'abc123' });
  assert.notEqual(copy.id, src.id);
  assert.equal(copy.id, `kk_${(1_000_000).toString(36)}_abc123`);
  assert.equal(copy.fromTemplate, 'kith-kart');
  assert.deepEqual(copy.levels.map(l => l.module.id), [T.courseModule], 'only the template course comes along');
  assert.equal(copy.startLevel, 'crestfall');
  assert.equal(validateProject(copy).ok, true);
  // a deep copy: editing it leaves the template alone
  copy.levels[0].paths![0].points[0][0] = 999;
  copy.levels[0].instances.push({ id: 'x', prefab: 'cone', pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] });
  assert.equal(src.levels[0].paths![0].points[0][0], 0);
  assert.equal(src.levels[0].instances.length, 0);
  assert.equal(checkPublishable(copy).ok, true);
});

test('publishing checks: one course, the template module, no Studio library pieces, no own assets, size cap', () => {
  const copy = copyUserTemplate(template());
  const twoLevels = { ...copy, levels: [...copy.levels, { ...copy.levels[0], id: 'b' }] };
  assert.match(checkPublishable(twoLevels).errors.join(' '), /one level/);
  const otherModule = { ...copy, levels: [{ ...copy.levels[0], module: { id: `${T.runtime}.other`, params: {} } }] };
  assert.match(checkPublishable(otherModule).errors.join(' '), /not built on the Kith Kart course/);
  const lib = JSON.parse(JSON.stringify(copy)); lib.levels[0].instances.push({ id: 'l', prefab: 'library:abc', pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] });
  assert.match(checkPublishable(lib).errors.join(' '), /library piece/);
  const assets = { ...copy, assets: [{ id: 'a', url: 'https://x/y.glb', license: 'cc0' }] };
  assert.match(checkPublishable(assets).errors.join(' '), /asset files/);
  const huge = JSON.parse(JSON.stringify(copy)); huge.levels[0].look = { note: 'x'.repeat(450_000) };
  assert.match(checkPublishable(huge).errors.join(' '), /too big/);
  assert.equal(checkPublishable({ nope: true }).ok, false);
});

test('a published course belongs to the publisher and is marked user-made', () => {
  const copy = copyUserTemplate(template());
  const c = toUserCourse(copy, { uid: 'u1', name: '  Ada  ' }, { title: '  Ada’s   loop ', now: 5 });
  assert.equal(c.ownerId, 'u1');
  assert.equal(c.ownerName, 'Ada');
  assert.equal(c.userMade, true);
  assert.equal(c.gameId, 'kith-circuit');
  assert.equal(c.title, 'Ada’s loop');
  assert.equal(c.id, userCourseId('u1', copy.id));
  const again = toUserCourse(copy, { uid: 'u1' }, { now: 9, prev: c });
  assert.equal(again.createdAt, 5, 're-publishing keeps the first publish time');
  assert.equal(again.updatedAt, 9);
});

// ── routes ──────────────────────────────────────────────────────────────────

function memStore(): UserCourseStore & { docs: Map<string, UserCourse> } {
  const docs = new Map<string, UserCourse>();
  return {
    docs,
    async get(id) { const d = docs.get(id); return d ? structuredClone(d) : null; },
    async set(id, d) { docs.set(id, structuredClone(d)); },
    async patch(id, d) { docs.set(id, { ...docs.get(id)!, ...d }); },
    async query(field, value, limit) { return [...docs.values()].filter(d => d[field] === value).slice(0, limit).map(d => structuredClone(d)); },
  };
}

async function server(store: UserCourseStore, admins: string[] = []) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  // test tokens: "Bearer uid" signs in as uid; "Bearer anon:uid" as an anonymous guest
  const who = (req: any) => { const h = req.headers.authorization as string | undefined; if (!h?.startsWith('Bearer ')) return null; const t = h.slice(7); return t.startsWith('anon:') ? { uid: t.slice(5), anon: true } : { uid: t, anon: false }; };
  const auth = (req: any, res: any, next: any) => { const w = who(req); if (!w) return res.status(401).json({ error: 'Unauthorized' }); req.uid = w.uid; req.isAnonymous = w.anon; next(); };
  const optionalAuth = (req: any, _res: any, next: any) => { const w = who(req); if (w) { req.uid = w.uid; req.isAnonymous = w.anon; } next(); };
  app.use('/c', createUserCoursesRouter({ store, auth, optionalAuth, isAdmin: async (req: any) => admins.includes(req.uid), ownerName: async uid => `Name of ${uid}`, now: () => 42 }));
  const s = app.listen(0);
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/c`;
  const call = async (method: string, path: string, uid?: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(uid ? { authorization: `Bearer ${uid}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  return { call, close: () => s.close() };
}

test('routes: publish lands under my account as user-made; others and first-party projects are refused', async () => {
  const store = memStore();
  const { call, close } = await server(store, ['admin1']);
  try {
    const copy = copyUserTemplate(template());
    assert.equal((await call('POST', '/', undefined, { project: copy })).status, 401, 'signed out');
    assert.equal((await call('POST', '/', 'anon:g1', { project: copy })).status, 403, 'guest accounts cannot publish');
    const fp = await call('POST', '/', 'u1', { project: newProjectFor('rift-realm') });
    assert.equal(fp.status, 400, 'first-party project refused');
    assert.match(fp.json.errors.join(' '), /First-party games stay with Plajah/);

    // the body cannot pick the owner
    const pub = await call('POST', '/', 'u1', { project: copy, title: 'Ada loop', ownerId: 'someone-else' });
    assert.equal(pub.status, 200);
    assert.equal(pub.json.course.ownerId, 'u1');
    assert.equal(pub.json.course.by, 'Name of u1');
    assert.equal(pub.json.course.userMade, true);
    assert.equal(pub.json.updated, false);
    const id = pub.json.course.id;

    const shelf = await call('GET', '/?game=kith-circuit');
    assert.deepEqual(shelf.json.courses.map((c: any) => [c.id, c.userMade, c.by]), [[id, true, 'Name of u1']]);
    assert.equal(shelf.json.courses[0].project, undefined, 'shelf rows carry no project body');
    assert.equal((await call('GET', `/${id}`)).json.course.project.id, copy.id, 'anyone can play a published course');
    assert.equal((await call('GET', '/mine', 'u1')).json.courses.length, 1);
    assert.equal((await call('GET', '/mine', 'u2')).json.courses.length, 0);

    // republishing the same copy updates my course; another user publishing the same project gets their own
    assert.equal((await call('POST', '/', 'u1', { project: { ...copy, name: 'v2' } })).json.updated, true);
    const theirs = await call('POST', '/', 'u2', { project: copy });
    assert.notEqual(theirs.json.course.id, id);
    assert.equal(store.docs.get(id)!.ownerId, 'u1', 'u1’s course untouched');

    // only the maker (or a platform admin) takes it down
    assert.equal((await call('POST', `/${id}/unpublish`, 'u2')).status, 403);
    assert.equal((await call('POST', `/${id}/unpublish`, 'u1')).status, 200);
    assert.equal((await call('GET', `/${id}`)).status, 404, 'unpublished is hidden from others');
    assert.equal((await call('GET', `/${id}`, 'u1')).status, 200, 'the maker still sees it');
    assert.equal((await call('POST', `/${theirs.json.course.id}/unpublish`, 'admin1')).status, 200, 'admin moderation');
    assert.equal((await call('GET', '/?game=kith-circuit')).json.courses.length, 0);
  } finally { close(); }
});

test('rest store: card in the course doc, project body in a sub-doc, round-trips nested points', async () => {
  const docs = new Map<string, Record<string, any>>();
  const s = restCourseStore({
    get: async p => docs.get(p) ?? null,
    set: async (p, d) => { docs.set(p, structuredClone(d) as any); return true; },
    patch: async (p, d) => { docs.set(p, { ...docs.get(p), ...d }); return true; },
    query: async (col, f) => [...docs].filter(([p, d]) => p.split('/').length === 2 && p.startsWith(col + '/') && d[f[0].field] === f[0].value).map(([p, d]) => ({ id: p.split('/')[1], data: d })),
  });
  const c = toUserCourse(copyUserTemplate(template()), { uid: 'u1' }, { now: 1 });
  await s.set(c.id, c);
  assert.equal(docs.get(`userGameCourses/${c.id}`)!.project, undefined, 'head doc has no project');
  assert.equal(typeof docs.get(`userGameCourses/${c.id}/body/project`)!.json, 'string');
  assert.deepEqual((await s.get(c.id))!.project.levels[0].paths![0].points, [[0, 0, 0], [40, 0, 0], [40, 0, 40]]);
  const rows = await s.query('ownerId', 'u1', 10);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].project, null);
});
