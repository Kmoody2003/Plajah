// services/gamestudio/communityMapsClient.ts
//
// Typed client for Plajah Community Maps & Courses (/api/games/user-courses, routes/userCourses.ts).
// Supports BOTH player-created Rift Realm Multiplayer Arenas (`rift-realm-mp`) and Kith Kart courses
// (`kith-circuit`), while enforcing checkPublishable() so first-party games stay locked.

import type { GameProject } from './schema';
import { checkPublishable } from './userTemplates';

export type CommunityGameId = 'rift-realm-mp' | 'kith-circuit';

export interface CommunityMapCard {
  id: string;
  gameId: string;
  templateId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  userMade: true;
  publishedAt: number;
  updatedAt: number;
  status?: 'published' | 'unpublished';
  projectId?: string;
}

export interface CommunityMapFull extends CommunityMapCard {
  project: GameProject | null;
}

export interface CommunityClientOpts {
  apiBase?: string;
  fetchImpl?: typeof fetch;
}

const BASE = '/api/games/user-courses';

export function buildPublishedMapShareUrl(mapId: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'https://plajah.com/');
  const u = new URL(base);
  u.searchParams.set('mapId', mapId);
  return u.toString();
}

export async function listCommunityMaps(
  gameId: CommunityGameId,
  opts: CommunityClientOpts = {},
): Promise<CommunityMapCard[]> {
  const f = opts.fetchImpl ?? fetch;
  const r = await f(`${opts.apiBase ?? ''}${BASE}?game=${encodeURIComponent(gameId)}`);
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(j?.error || `Could not load community maps (HTTP ${r.status}).`);
  return Array.isArray(j?.courses) ? j.courses : [];
}

export async function listMyCommunityMaps(
  getToken: () => Promise<string | null>,
  opts: CommunityClientOpts = {},
): Promise<CommunityMapCard[]> {
  const token = await getToken();
  if (!token) return [];
  const f = opts.fetchImpl ?? fetch;
  const r = await f(`${opts.apiBase ?? ''}${BASE}/mine`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(j?.error || `Could not load your published maps (HTTP ${r.status}).`);
  return Array.isArray(j?.courses) ? j.courses : [];
}

export async function fetchCommunityMap(
  id: string,
  getToken?: () => Promise<string | null>,
  opts: CommunityClientOpts = {},
): Promise<CommunityMapFull> {
  const token = getToken ? await getToken().catch(() => null) : null;
  const f = opts.fetchImpl ?? fetch;
  const r = await f(`${opts.apiBase ?? ''}${BASE}/${encodeURIComponent(id)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok || !j?.course) throw new Error(j?.error || `Map not found (HTTP ${r.status}).`);
  return j.course as CommunityMapFull;
}

export async function publishCommunityMap(
  getToken: () => Promise<string | null>,
  project: GameProject,
  meta: { title?: string; description?: string } = {},
  opts: CommunityClientOpts = {},
): Promise<{ course: CommunityMapCard; updated: boolean; shareUrl: string }> {
  const check = checkPublishable(project);
  if (!check.ok) {
    throw new Error(check.errors[0] || 'This project cannot be published.');
  }
  const token = await getToken();
  if (!token) throw new Error('Sign in with a Plajah account to publish.');
  const f = opts.fetchImpl ?? fetch;
  const r = await f(`${opts.apiBase ?? ''}${BASE}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ project, title: meta.title, description: meta.description }),
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok || !j?.course) {
    const detail = Array.isArray(j?.errors) && j.errors.length ? j.errors[0] : j?.error;
    throw new Error(detail || `Publish failed (HTTP ${r.status}).`);
  }
  const course = j.course as CommunityMapCard;
  return { course, updated: Boolean(j.updated), shareUrl: buildPublishedMapShareUrl(course.id) };
}

export async function unpublishCommunityMap(
  getToken: () => Promise<string | null>,
  id: string,
  opts: CommunityClientOpts = {},
): Promise<void> {
  const token = await getToken();
  if (!token) throw new Error('Sign in to manage your published maps.');
  const f = opts.fetchImpl ?? fetch;
  const r = await f(`${opts.apiBase ?? ''}${BASE}/${encodeURIComponent(id)}/unpublish`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new Error(j?.error || `Could not unpublish (HTTP ${r.status}).`);
}
