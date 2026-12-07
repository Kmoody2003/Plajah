// /api/games/user-courses — user-made courses built from the one user template (a Kith Kart course).
// Rules: services/gamestudio/userTemplates.ts. A user edits their OWN copy of the template (saved to their account);
// publishing it lands here as a course owned by them and shown as user-made. First-party games can't be published.
//
//   GET  /?game=kith-circuit        published user-made courses (cards, newest first). Public.
//   GET  /mine                      my courses, published or not.                      Signed in.
//   GET  /:id                       one published course with its project (to play). Public; owner/admin see unpublished.
//   POST /                          { project, title?, description? } publish or update my course.  Registered account.
//   POST /:id/unpublish             take a course down. Owner, or a platform admin (moderation).
//
// Writes go through the service account (deps.store) into userGameCourses/{ownerUid__projectId}; no client rule
// allows that collection, so nobody can write a course except through these checks.

import { Router, type RequestHandler } from 'express';
import { checkPublishable, courseCard, toUserCourse, userCourseId, type UserCourse } from '../services/gamestudio/userTemplates';

export const USER_COURSES_COL = 'userGameCourses';

export interface UserCourseStore {
  get(id: string): Promise<UserCourse | null>;
  set(id: string, data: UserCourse): Promise<void>;
  patch(id: string, data: Partial<UserCourse>): Promise<void>;
  /** Courses where field == value, newest first, at most `limit`. */
  query(field: 'gameId' | 'ownerId', value: string, limit: number): Promise<UserCourse[]>;
}

export interface UserCoursesDeps {
  store: UserCourseStore;
  /** Verifies the token and sets req.uid / req.isAnonymous (server.ts authMiddleware). */
  auth: RequestHandler;
  /** Optional auth: sets req.uid when a valid token is sent, never rejects. */
  optionalAuth?: RequestHandler;
  isAdmin: (req: any) => Promise<boolean>;
  /** Display name for a uid (users/{uid}.displayName). */
  ownerName?: (uid: string) => Promise<string | undefined>;
  now?: () => number;
}

/**
 * A UserCourseStore over the service-account REST helpers. The course doc holds the card fields only, so a shelf
 * query stays small; the project lives at userGameCourses/{id}/body/project as a JSON string (Firestore can't hold
 * arrays inside arrays, and course paths are lists of points).
 */
export function restCourseStore(h: {
  get: (path: string) => Promise<Record<string, any> | null>;
  set: (path: string, data: Record<string, unknown>) => Promise<boolean>;
  patch: (path: string, data: Record<string, unknown>) => Promise<boolean>;
  query: (col: string, filters: { field: string; value: string }[], limit: number) => Promise<{ id: string; data: Record<string, any> }[]>;
}): UserCourseStore {
  const head = (id: string) => `${USER_COURSES_COL}/${id}`;
  const body = (id: string) => `${USER_COURSES_COL}/${id}/body/project`;
  return {
    get: async id => {
      const d = await h.get(head(id));
      if (!d) return null;
      const b = await h.get(body(id));
      let project: any = null;
      try { project = typeof b?.json === 'string' ? JSON.parse(b.json) : null; } catch { /* unreadable: leave null */ }
      return { ...d, project } as UserCourse;
    },
    set: async (id, c) => {
      const { project, ...card } = c;
      // body first, so a course head never points at a missing project
      if (!(await h.set(body(id), { json: JSON.stringify(project), ownerId: c.ownerId, updatedAt: c.updatedAt }))) throw new Error('Saving the course failed.');
      if (!(await h.set(head(id), card as Record<string, unknown>))) throw new Error('Saving the course failed.');
    },
    patch: async (id, data) => { if (!(await h.patch(head(id), data as Record<string, unknown>))) throw new Error('Updating the course failed.'); },
    // shelf rows: card fields only (project stays null; GET /:id reads the body)
    query: async (field, value, limit) => (await h.query(USER_COURSES_COL, [{ field, value }], limit)).map(d => ({ ...d.data, id: d.data.id ?? d.id, project: null }) as unknown as UserCourse),
  };
}

const ID_RE = /^[\w-]{1,300}$/;
const GAME_RE = /^[\w-]{1,64}$/;

export function createUserCoursesRouter(deps: UserCoursesDeps): Router {
  const { store, auth } = deps;
  const now = deps.now ?? Date.now;
  const optional: RequestHandler = deps.optionalAuth ?? ((_req, _res, next) => next());
  const r = Router();

  r.get('/', async (req, res) => {
    const game = typeof req.query.game === 'string' && GAME_RE.test(req.query.game) ? req.query.game : 'kith-circuit';
    try {
      const all = await store.query('gameId', game, 200);
      res.json({ courses: all.filter(c => c.status === 'published' && c.userMade === true).sort((a, b) => b.publishedAt - a.publishedAt).map(courseCard) });
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  r.get('/mine', auth, async (req: any, res) => {
    try {
      const mine = await store.query('ownerId', req.uid, 200);
      res.json({ courses: mine.filter(c => c.ownerId === req.uid).sort((a, b) => b.updatedAt - a.updatedAt).map(c => ({ ...courseCard(c), status: c.status, projectId: c.projectId })) });
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  r.get('/:id', optional, async (req: any, res) => {
    const id = String(req.params.id);
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad course id.' });
    const c = await store.get(id).catch(() => null);
    const mayView = c && (c.status === 'published' || (req.uid && (req.uid === c.ownerId || await deps.isAdmin(req))));
    if (!c || !mayView) return res.status(404).json({ error: 'No such course.' });
    res.json({ course: { ...courseCard(c), status: c.status, project: c.project } });
  });

  r.post('/', auth, async (req: any, res) => {
    if (req.isAnonymous) return res.status(403).json({ error: 'Sign in with an account to publish a course.', code: 'ANONYMOUS_NOT_ALLOWED' });
    const project = req.body?.project;
    const check = checkPublishable(project);
    if (!check.ok) return res.status(400).json({ error: 'This course can’t be published yet.', errors: check.errors });
    const id = userCourseId(req.uid, project.id);
    try {
      const prev = await store.get(id);
      // The id carries the owner, so this can't match another person's course; checked anyway.
      if (prev && prev.ownerId !== req.uid) return res.status(403).json({ error: 'That course belongs to someone else.' });
      const name = deps.ownerName ? await deps.ownerName(req.uid).catch(() => undefined) : undefined;
      const course = toUserCourse(project, { uid: req.uid, name }, { title: req.body?.title, description: req.body?.description, now: now(), prev });
      await store.set(id, course);
      res.json({ course: courseCard(course), updated: !!prev });
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  r.post('/:id/unpublish', auth, async (req: any, res) => {
    const id = String(req.params.id);
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad course id.' });
    const c = await store.get(id).catch(() => null);
    if (!c) return res.status(404).json({ error: 'No such course.' });
    if (c.ownerId !== req.uid && !(await deps.isAdmin(req))) return res.status(403).json({ error: 'Only the course’s maker can take it down.' });
    await store.patch(id, { status: 'unpublished', updatedAt: now() });
    res.json({ ok: true });
  });

  return r;
}
