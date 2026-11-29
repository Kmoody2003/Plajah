// Browser side of the asset library and Character Forge (admin tools; see routes/gamestudioJobs.ts).

import type { Asset, AssetKind } from './schema';
import type { ForgeCharacterState, NewForgeCharacter } from '../forge/state';
import type { GetToken } from '../jobs/client';

async function call<T>(getToken: GetToken, url: string, init: RequestInit = {}): Promise<T> {
  const token = await getToken();
  if (!token) throw new Error('Sign in to use the Studio tools.');
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? (Array.isArray(j.errors) ? j.errors.join(' ') : `Request failed (${r.status})`)), { errors: j.errors as string[] | undefined, status: r.status });
  return j as T;
}

export const listAssets = (t: GetToken, q: { kind?: AssetKind; text?: string } = {}) =>
  call<{ assets: Asset[]; root: string }>(t, `/api/gamestudio/library?${new URLSearchParams({ ...(q.kind ? { kind: q.kind } : {}), ...(q.text ? { q: q.text } : {}) })}`);
export const removeAsset = (t: GetToken, id: string) => call<{ ok: true }>(t, `/api/gamestudio/library/${id}`, { method: 'DELETE' });

/** Fetch a file with the sign-in token and hand back an object URL (three.js and <img> can't send headers). */
export async function authedObjectUrl(t: GetToken, url: string): Promise<string> {
  const token = await t();
  if (!token) throw new Error('Sign in to see this file.');
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Couldn't load it (${r.status}).`);
  return URL.createObjectURL(await r.blob());
}
export const assetFileUrl = (id: string, v?: number) => `/api/gamestudio/library/${id}/file${v ? `?v=${v}` : ''}`;

export const listForge = (t: GetToken) => call<{ characters: ForgeCharacterState[] }>(t, '/api/gamestudio/forge').then(r => r.characters);
export const forgeCharacter = (t: GetToken, id: string) => call<{ character: ForgeCharacterState }>(t, `/api/gamestudio/forge/${id}`).then(r => r.character);
export const forgeKits = (t: GetToken) => call<{ kits: string[] }>(t, '/api/gamestudio/forge/kits').then(r => r.kits);
export const createForge = (t: GetToken, x: NewForgeCharacter) => call<{ character: ForgeCharacterState }>(t, '/api/gamestudio/forge', { method: 'POST', body: JSON.stringify(x) }).then(r => r.character);
export const forgeArtUrl = (id: string, which: 'portrait' | 'turnaround' | 'flatLay') => `/api/gamestudio/forge/${id}/art/${which}`;

/** Read a picked file as a data URL (for new-character art). */
export const fileToDataUrl = (f: File) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(f); });
