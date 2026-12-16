// Who may make what in Plajah Game Studio (memory game_studio_suite_direction, Kenne 2026-11-28):
//   • Every first-party game (Vesselbound, Lexicon, Era Clash, Apex, Ravencrest, Firstlight, the rest of Kith) is locked
//     to Plajah's own development. Their code and bundles change only through a push to master; the Studio's server
//     routes are platform-admin only; nothing a user saves can reach them.
//   • ONE template is open to users: one Kith Kart race course. A user opening it gets their OWN copy (a new project id,
//     saved to their account like any creative project), free to learn on and break.
//   • Publishing that copy makes a user-made course under the user's account (routes/userCourses.ts). It never
//     replaces or edits the template course.
//
// Pure functions, shared by the Studio (client) and the server, so both apply the same checks.

import type { GameProject, Instance } from './schema';
import { auditBehaviorCode } from './behaviorSandbox';
import { validateProject } from './validate';
import { isLibraryPrefab } from './libraryPieces';

export interface UserTemplate {
  /** Template id (also the catalog game the courses/maps show up under). */
  id: string;
  /** Catalog game id the published maps/courses belong to (data/plajahGamesCatalog.ts). */
  gameId: string;
  /** The Studio runtime that plays it (services/gamestudio/runtime.ts RUNTIMES). */
  runtime: string;
  /** The base module users may copy. Module ids look like "<runtime>.<level>". */
  courseModule: string;
  /** Human label used in publish validation messages. */
  moduleLabel: string;
  /** ID prefix for user-copied projects. */
  idPrefix: string;
  name: string;
  copyName: string;
}

/**
 * Kith Kart user template (Crestfall Gardens).
 */
export const KITH_KART_TEMPLATE: UserTemplate = {
  id: 'kith-kart',
  gameId: 'kith-circuit',
  runtime: 'kith-circuit',
  courseModule: 'kith-circuit.crestfall',
  moduleLabel: 'Kith Kart course',
  idPrefix: 'kk',
  name: 'Kith Kart — practice course',
  copyName: 'My Kith Kart course',
};

/**
 * Rift Realm Community Multiplayer Arena template (player-created MP maps & Vibe co-build rooms).
 * First-party Vesselbound / Rift Realm campaign & official maps (`runtime: 'rift-realm'`) stay locked to Plajah.
 */
export const RIFT_MP_ARENA_TEMPLATE: UserTemplate = {
  id: 'rift-mp-arena',
  gameId: 'rift-realm-mp',
  runtime: 'rift-mp-arena',
  courseModule: 'rift-realm.shrine',
  moduleLabel: 'Rift Realm multiplayer arena',
  idPrefix: 'rra',
  name: 'Rift Realm — multiplayer arena forge',
  copyName: 'My Rift Multiplayer Arena',
};

export const USER_TEMPLATES: readonly UserTemplate[] = [KITH_KART_TEMPLATE, RIFT_MP_ARENA_TEMPLATE];

/** Biggest course a user may publish (the project JSON). Firestore docs cap at 1 MiB. */
export const MAX_COURSE_BYTES = 400_000;
export const MAX_COURSE_PIECES = 2000;

export const userTemplateFor = (runtime: string | undefined | null): UserTemplate | undefined =>
  USER_TEMPLATES.find(t => t.runtime === runtime);

/** True when a project runs on a first-party game (anything that is not a user template). */
export const isFirstPartyProject = (p: Pick<GameProject, 'runtime'> | null | undefined): boolean =>
  !userTemplateFor(p?.runtime?.game);

/**
 * The user's own copy of a template project: a deep copy with a fresh id and name, marked with the template it came
 * from. Only the template's course is kept, so a copy never carries other first-party levels along.
 */
export function copyUserTemplate(template: GameProject, opts: { now?: number; rand?: () => string; name?: string } = {}): GameProject {
  const t = userTemplateFor(template.runtime?.game);
  if (!t) throw new Error('Only creator map/course templates can be copied. First-party games stay with Plajah.');
  const level = template.levels.find(l => l.module?.id === t.courseModule);
  if (!level) throw new Error(`The template has no ${t.courseModule} level.`);
  const now = opts.now ?? Date.now();
  const rand = opts.rand ?? (() => Math.random().toString(36).slice(2, 8));
  const copy: GameProject = JSON.parse(JSON.stringify(template));
  copy.id = `${t.idPrefix}_${now.toString(36)}_${rand()}`;
  copy.name = opts.name ?? t.copyName;
  copy.levels = [JSON.parse(JSON.stringify(level))];
  copy.startLevel = level.id;
  copy.fromTemplate = t.id;
  copy.createdAt = now;
  copy.updatedAt = now;
  return copy;
}

export interface PublishCheck { ok: boolean; errors: string[]; template?: UserTemplate }

/**
 * May this project be published as a user-made course? Only a copy of a user template, one course on the template's
 * module, built from that game's own pieces (no Studio library pieces: those are Plajah's working files).
 */
export function checkPublishable(p: unknown): PublishCheck {
  const errors: string[] = [];
  const v = validateProject(p);
  if (!v.ok) return { ok: false, errors: v.errors.slice(0, 10).map(i => `${i.path || 'project'}: ${i.message}`) };
  const project = p as GameProject;
  const t = userTemplateFor(project.runtime.game);
  if (!t) return { ok: false, errors: ['Only Kith Kart courses and Rift Realm multiplayer arenas can be published. First-party games stay with Plajah.'] };
  if (project.levels.length !== 1) errors.push('A published map or course is one level.');
  for (const l of project.levels) {
    if (l.module.id !== t.courseModule) errors.push(`"${l.name}" is not built on the ${t.moduleLabel}.`);
    if (l.instances.length > MAX_COURSE_PIECES) errors.push(`"${l.name}" has more than ${MAX_COURSE_PIECES} pieces.`);
    const lib = l.instances.filter((i: Instance) => isLibraryPrefab(i.prefab));
    if (lib.length) errors.push(`"${l.name}" uses ${lib.length} Studio library piece(s); those are Plajah's working files. Use the template's pieces.`);
    for (const b of l.behaviors ?? []) {
      const audit = auditBehaviorCode(b.code);
      if (!audit.ok) errors.push(`Behavior "${b.name}" failed security audit (${audit.blocked.join(', ')}).`);
    }
  }
  if (project.assets.length) errors.push('Courses cannot bring their own asset files yet.');
  const bytes = JSON.stringify(project).length;
  if (bytes > MAX_COURSE_BYTES) errors.push(`The course is too big to publish (${Math.round(bytes / 1000)} KB, limit ${MAX_COURSE_BYTES / 1000} KB).`);
  return { ok: errors.length === 0, errors, template: t };
}

export interface UserCourse {
  id: string;
  gameId: string;
  templateId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  /** Always true: the course is user-made and shown that way, never as a Plajah course. */
  userMade: true;
  status: 'published' | 'unpublished';
  projectId: string;
  project: GameProject;
  createdAt: number;
  updatedAt: number;
  publishedAt: number;
}

/** One course per (owner, project): publishing the same copy again updates it. Doc ids are path-safe. */
export const userCourseId = (ownerId: string, projectId: string): string =>
  `${ownerId}__${projectId}`.replace(/[^\w-]/g, '_').slice(0, 300);

const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** The record stored for a published course. Owner comes from the verified token, never from the request body. */
export function toUserCourse(project: GameProject, owner: { uid: string; name?: string }, opts: { title?: unknown; description?: unknown; now?: number; prev?: UserCourse | null } = {}): UserCourse {
  const t = userTemplateFor(project.runtime.game);
  if (!t) throw new Error('Not a user template project.');
  const now = opts.now ?? Date.now();
  const title = clip(opts.title, 80) || clip(project.name, 80) || t.copyName;
  return {
    id: userCourseId(owner.uid, project.id),
    gameId: t.gameId,
    templateId: t.id,
    ownerId: owner.uid,
    ownerName: clip(owner.name, 80) || 'Player',
    title,
    description: clip(opts.description, 500),
    userMade: true,
    status: 'published',
    projectId: project.id,
    project: { ...project, name: title, fromTemplate: t.id },
    createdAt: opts.prev?.createdAt ?? now,
    updatedAt: now,
    publishedAt: now,
  };
}

/** What a shelf of user-made courses shows (no project body). */
export function courseCard(c: UserCourse) {
  return { id: c.id, gameId: c.gameId, title: c.title, description: c.description, by: c.ownerName, ownerId: c.ownerId, userMade: true as const, updatedAt: c.updatedAt, publishedAt: c.publishedAt };
}
