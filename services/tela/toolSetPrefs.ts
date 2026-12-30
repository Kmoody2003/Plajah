// Remembers which tools someone wants beside each document, on their account as well as this device. Same record as the Simple / All tools choice.
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { readPrefs, type ToolPrefs } from './toolSets';

const KEY = 'tela.toolsets', at = (uid: string) => doc(db, 'users', uid, 'prefs', 'tela');
export const localPrefs = (): ToolPrefs => { try { return readPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return readPrefs(null); } };
export const keepLocal = (p: ToolPrefs) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private window: lasts this visit */ } };
export async function accountPrefs(uid: string): Promise<ToolPrefs | null> { try { const v = (await getDoc(at(uid))).data()?.toolSets; return v ? readPrefs(v) : null; } catch { return null; } }
/** A merge alone would keep choices that were trimmed away, so the old map is cleared first. */
export async function saveAccount(uid: string, p: ToolPrefs) { try { await updateDoc(at(uid), { toolSets: deleteField() }).catch(() => undefined); await setDoc(at(uid), { toolSets: p, updatedAt: Date.now() }, { merge: true }); } catch { /* offline: this device still has it */ } }
/** Both places win something: this device's choices are newer for the documents it holds. */
export const joinPrefs = (account: ToolPrefs, here: ToolPrefs): ToolPrefs => readPrefs({ docs: { ...account.docs, ...here.docs }, used: [...here.used, ...account.used] });
