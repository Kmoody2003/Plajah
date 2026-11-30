// services/tela/share/docLinksClient.ts — the browser side of /api/doc-links ("anyone with the link").

import { auth } from '../../firebase';
import { cloudProjectId, flushCreativeSyncs, getCloudHead } from '../../creativeCloud/cloudStore';
import type { DocLinkAccess, DocLinkInfo, DocLinkOpen } from './docLinks';

async function call<T>(path: string, init: RequestInit = {}, needAuth = true): Promise<T> {
  const u = auth.currentUser;
  if (needAuth && !u) throw new Error('Sign in first.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> || {}) };
  if (u) headers.Authorization = `Bearer ${await u.getIdToken()}`;
  const res = await fetch(`/api/doc-links/${path}`, { ...init, headers });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw Object.assign(new Error(json.error || 'That did not go through. Try again.'), { status: res.status });
  return json as T;
}

/** The document must be in the cloud before it can have a link: push any save still waiting, then check. */
export async function ensureInCloud(kind: string, localId: string): Promise<void> {
  if (!(await getCloudHead(kind, localId))) {
    flushCreativeSyncs();
    for (let i = 0; i < 12 && !(await getCloudHead(kind, localId)); i++) await new Promise((r) => setTimeout(r, 500));
  }
}

const mine = (kind: string, localId: string) => `mine/${encodeURIComponent(cloudProjectId(kind, localId))}`;

export const getDocLink = (kind: string, localId: string) => call<{ link: DocLinkInfo | null }>(mine(kind, localId)).then((r) => r.link);

export async function setDocLink(kind: string, localId: string, access: DocLinkAccess, renew = false): Promise<DocLinkInfo> {
  await ensureInCloud(kind, localId);
  return (await call<{ link: DocLinkInfo }>(mine(kind, localId), { method: 'POST', body: JSON.stringify({ access, renew }) })).link;
}

export const removeDocLink = (kind: string, localId: string) => call<{ ok: true }>(mine(kind, localId), { method: 'DELETE' });

/** Opens a link's document. Works signed out; signed in, it also says whether you're already on the document. */
export const openDocLink = (token: string) => call<DocLinkOpen>(`open/${encodeURIComponent(token)}`, {}, false);

export const joinDocLink = (token: string) =>
  call<{ ok: true; pid: string; role: string }>(`open/${encodeURIComponent(token)}/join`, { method: 'POST', body: '{}' });
