// services/tela/share/responsesClient.ts — the browser side of /api/coedit/projects/:pid/responses.

import { auth } from '../../firebase';
import type { TelaResponseSheet, TelaShareResponse } from './shareModes';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const u = auth.currentUser;
  if (!u) throw new Error('Sign in first.');
  const res = await fetch(`/api/coedit/projects/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await u.getIdToken()}`, ...(init.headers || {}) },
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new Error(json.error || 'That did not go through. Try again.');
  return json as T;
}

export const listResponses = (pid: string) =>
  call<{ role: string; sheets: TelaResponseSheet[] }>(`${encodeURIComponent(pid)}/responses`);

export const sendResponse = (pid: string, response: Omit<TelaShareResponse, 'submittedAt'> & { submittedAt?: number }) =>
  call<{ ok: true; sheet: TelaResponseSheet }>(`${encodeURIComponent(pid)}/responses`, { method: 'POST', body: JSON.stringify({ response }) });

export const markResponsesFolded = (pid: string, items: Array<{ uid: string; ids: string[] }>) =>
  call<{ ok: true; folded: number }>(`${encodeURIComponent(pid)}/responses/fold`, { method: 'POST', body: JSON.stringify({ items }) });
