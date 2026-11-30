// giverCareService — the Firestore side of Giver Care: attendance for the engine, and moves → care tasks.
// A move sent to the care team becomes a chmsCareFlags doc with amount-free text (rules refuse an `amount` key),
// so pastors see who and why, never how much. A completed move quiets that giver for 60 days (touchesFromFlags).
import { collection, doc, getDocs, query, where, setDoc, updateDoc, limit as fbLimit } from 'firebase/firestore';
import { auth, opsDb } from './firebase';
import type { Organization, ChmsAttendance } from '../types';
import type { CareFlag } from './chmsFinance';
import type { Move, RecentTouches, RetentionAttendance } from './donorRetentionCore';

/** Attendance for the last ~120 days (people staff can read it; finance-only users get none and the engine still works). */
export async function fetchRecentAttendance(orgId: string, sinceIso: string): Promise<RetentionAttendance[]> {
  try {
    const s = await getDocs(query(collection(opsDb, 'chmsAttendance'), where('orgId', '==', orgId), where('date', '>=', sinceIso), fbLimit(50000)));
    return s.docs.map(d => d.data() as ChmsAttendance).filter(a => a.personId).map(a => ({ personId: a.personId, householdId: a.householdId, date: a.date }));
  } catch { return []; }
}

const flagId = (m: Move, month: string) => `${m.kind}_${m.personId}_${month}`;

/** Hand a move to the pastoral care queue (amount-free). */
export async function sendMoveToCare(org: Pick<Organization, 'id'>, m: Move): Promise<void> {
  if (!m.personId) throw new Error('Link this giver to a person record first.');
  const month = new Date().toISOString().slice(0, 7);
  const f: CareFlag = { id: flagId(m, month), orgId: org.id, personId: m.personId, personName: m.name, kind: m.kind, status: 'OPEN', month, createdAt: Date.now(), title: m.title.replace(/\$[\d,.]+/g, '').trim(), how: m.how, source: 'retention' };
  await setDoc(doc(opsDb, 'chmsCareFlags', f.id), f);
}

/** Record a move as done (creates the flag if it was never sent). */
export async function markMoveDone(org: Pick<Organization, 'id'>, m: Move, existing: CareFlag[]): Promise<CareFlag | null> {
  if (!m.personId) return null;
  const month = new Date().toISOString().slice(0, 7);
  const id = flagId(m, month);
  const uid = auth.currentUser?.uid || '';
  const now = Date.now();
  if (existing.some(f => f.id === id)) { await updateDoc(doc(opsDb, 'chmsCareFlags', id), { status: 'DONE', resolvedBy: uid, resolvedAt: now }); }
  else await setDoc(doc(opsDb, 'chmsCareFlags', id), { id, orgId: org.id, personId: m.personId, personName: m.name, kind: m.kind, status: 'DONE', month, createdAt: now, resolvedBy: uid, resolvedAt: now, title: m.title.replace(/\$[\d,.]+/g, '').trim(), source: 'retention' } as CareFlag);
  return { id, orgId: org.id, personId: m.personId, personName: m.name, kind: m.kind, status: 'DONE', month, createdAt: now, resolvedBy: uid, resolvedAt: now };
}

/** Done flags → the engine's "recent touches", keyed `${kind}:p:${personId}`. Legacy LAPSED/FIRST_TIME map to their moves. */
export function touchesFromFlags(flags: CareFlag[]): RecentTouches {
  const out: RecentTouches = {};
  const alias: Record<string, string> = { LAPSED: 'WIN_BACK', FIRST_TIME: 'THANK_FIRST' };
  for (const f of flags) {
    if (f.status !== 'DONE' || !f.resolvedAt) continue;
    const k = `${alias[f.kind] || f.kind}:p:${f.personId}`;
    out[k] = Math.max(out[k] || 0, f.resolvedAt);
  }
  return out;
}

/** Open moves already sitting with the care team, so the button says "With care team". */
export const openCareIds = (flags: CareFlag[]): Set<string> => new Set(flags.filter(f => f.status === 'OPEN').map(f => `${f.kind}:p:${f.personId}`));
