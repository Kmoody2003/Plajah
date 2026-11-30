// services/creativeCloud/projectIndexClient.ts — the live list of a person's creative projects, and opening,
// renaming and sharing them from Drive or Content HQ. The list itself: services/creativeCloud/projectIndex.ts.

import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { db } from '../firebase';
import { cloudProjectId, loadCloudProject, syncCreativeProject } from './cloudStore';
import {
  appFor, entryFromFabula, entryFromHead, entryFromScript, mergeEntries, renamedJson,
  type CreativeProjectEntry,
} from './projectIndex';

export type { CreativeProjectEntry } from './projectIndex';

/** Every project the person owns, live: a Tela doc saved a moment ago appears within seconds. */
export function subscribeCreativeProjects(uid: string, onList: (list: CreativeProjectEntry[], ready: boolean) => void): () => void {
  const parts: Record<'cloud' | 'fabula' | 'script', CreativeProjectEntry[] | null> = { cloud: null, fabula: null, script: null };
  const emit = () => onList(mergeEntries(parts.cloud || [], parts.fabula || [], parts.script || []), parts.cloud !== null);
  const watch = (name: keyof typeof parts, col: string, field: string, map: (id: string, d: Record<string, any>) => CreativeProjectEntry | null) =>
    onSnapshot(
      query(collection(db, col), where(field, '==', uid)),
      (snap) => { parts[name] = snap.docs.map((d) => map(d.id, d.data())).filter((e): e is CreativeProjectEntry => !!e); emit(); },
      (err) => { console.warn(`[projects] ${col} list failed`, err?.code || err); parts[name] = parts[name] || []; emit(); },
    );
  const offs = [
    watch('cloud', 'creativeProjects', 'ownerId', (_id, d) => entryFromHead(d)),
    watch('fabula', 'fabula_projects', 'ownerId', (_id, d) => entryFromFabula(d)),
    watch('script', 'scripts', 'ownerId', (id, d) => entryFromScript(id, d)),
  ];
  return () => offs.forEach((off) => off());
}

/** Opens the project in its app. False when the app can't be opened by id from here. */
export async function openCreativeProject(e: CreativeProjectEntry): Promise<boolean> {
  const open = appFor(e.kind).open;
  if (!open) return false;
  if ('fabula' in open) {
    const { studioKey } = await import('../fabula/fabulaSync');
    await idbSet(studioKey('studio:handoff'), { prodId: e.localId });
    window.dispatchEvent(new Event('OPEN_FABULA'));
    return true;
  }
  if ('event' in open) {
    window.dispatchEvent(new CustomEvent(open.event, { detail: open.detail(e.localId) }));
    return true;
  }
  window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: open.view, params: open.params?.(e.localId) } }));
  return true;
}

/** Renames the project where its app keeps the name, so the app shows the new name too. */
export async function renameCreativeProject(e: CreativeProjectEntry, title: string): Promise<void> {
  const name = title.trim().slice(0, 200);
  if (!name || name === e.title) return;
  if (e.kind === 'tela') {
    const t = await import('../telaStore');
    const d = await t.loadTelaDoc(e.localId);
    if (!d) throw new Error('This document couldn’t be opened to rename it.');
    await t.saveTelaDoc({ ...d, title: name, updatedAt: Date.now() });
    await updateDoc(doc(db, 'creativeProjects', cloudProjectId('tela', e.localId)), { title: name }).catch(() => {});
    return;
  }
  if (e.source === 'fabula') {
    const [{ loadProjectCloud, saveProjectCloud }, { studioKey }] = await Promise.all([import('../fabulaProjects'), import('../fabula/fabulaSync')]);
    const local = await idbGet(studioKey(`studio:prod:${e.localId}`)).catch(() => null);
    const p = local || (await loadProjectCloud(e.localId));
    if (!p) throw new Error('This project couldn’t be opened to rename it.');
    const next = { ...p, title: name, updatedAt: Date.now() };
    if (local) await idbSet(studioKey(`studio:prod:${e.localId}`), next);
    const idx = await idbGet(studioKey('studio:index')).catch(() => null) as { list?: Array<{ id: string; title?: string }> } | null;
    if (idx?.list?.some((x) => x.id === e.localId)) await idbSet(studioKey('studio:index'), { ...idx, list: idx.list.map((x) => (x.id === e.localId ? { ...x, title: name } : x)) });
    const r = await saveProjectCloud(next);
    if (!r?.ok) throw new Error('Couldn’t save the new name. Try again.');
    return;
  }
  if (e.source === 'script') {
    await updateDoc(doc(db, 'scripts', e.localId), { title: name, updatedAt: Date.now() });
    return;
  }
  // Any other creative-cloud project: a new revision with the name inside it, and the head's title.
  const cur = await loadCloudProject(e.kind, e.localId);
  const json = cur ? renamedJson(cur.json, name) : null;
  if (cur && json) {
    const r = await syncCreativeProject({ kind: e.kind, localId: e.localId, title: name, json });
    if (r.state === 'synced') return;
  }
  await updateDoc(doc(db, 'creativeProjects', cloudProjectId(e.kind, e.localId)), { title: name });
}
