// Lorea screenplays in Firestore scripts/{id} (owner only — firestore.rules). The same record Lorea's
// screenwriter edits; Tela's script Writers read and write it through services/telaDomainAdapters.ts.
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { ScriptData, ScriptElement } from '../../types';

const ref = (id: string) => doc(db, 'scripts', id);
const millis = (v: unknown): number => (typeof v === 'number' ? v : (v as { toMillis?: () => number })?.toMillis?.() ?? 0);

export async function fetchScript(id: string): Promise<ScriptData | null> {
  try {
    const snap = await getDoc(ref(id));
    if (!snap.exists()) return null;
    const d = snap.data() as ScriptData;
    return { ...d, id, createdAt: millis(d.createdAt), updatedAt: millis(d.updatedAt) };
  } catch (e) {
    console.warn('[script] load', id, e);
    return null;
  }
}

/** Save a new script (or overwrite one) as the signed-in person. */
export async function createScript(script: ScriptData): Promise<ScriptData> {
  const uid = auth.currentUser?.uid;
  if (!uid || auth.currentUser?.isAnonymous) throw new Error('Sign in to save a screenplay.');
  const data = JSON.parse(JSON.stringify({ ...script, ownerId: uid }));   // Firestore rejects undefined
  await setDoc(ref(script.id), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return { ...script, ownerId: uid };
}

/** Write the screenplay's lines (from a Tela script Writer). */
export async function saveScriptElements(id: string, elements: ScriptElement[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  await setDoc(ref(id), { id, ownerId: uid, elements: JSON.parse(JSON.stringify(elements)), updatedAt: serverTimestamp() }, { merge: true });
}

/** Change a script's details (title page, format, logline, synopsis, beats, world, revision colour). */
export async function patchScript(id: string, patch: Partial<Omit<ScriptData, 'id' | 'elements' | 'ownerId' | 'createdAt' | 'updatedAt'>>): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  await setDoc(ref(id), { ...JSON.parse(JSON.stringify(patch)), id, ownerId: uid, updatedAt: serverTimestamp() }, { merge: true });
}

/** The signed-in person's screenplays, newest first (Lorea's script shelf). */
export async function listMyScripts(max = 30): Promise<ScriptData[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const { collection, getDocs, query, where, limit } = await import('firebase/firestore');
  try {
    const snap = await getDocs(query(collection(db, 'scripts'), where('ownerId', '==', uid), limit(max)));
    return snap.docs.map(d => { const x = d.data() as ScriptData; return { ...x, id: d.id, createdAt: millis(x.createdAt), updatedAt: millis(x.updatedAt) }; })
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  } catch (e) {
    console.warn('[script] list', e);
    return [];
  }
}
