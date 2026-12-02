// faithService — Firestore side of the faith tools: tradition + public settings on the org doc, the yahrzeit list
// and membership dues (both in the plajah-ops database). Pure math lives in hebrewCalendar / prayerTimes / zakatCore / duesCore.
import { collection, doc, getDocs, query, where, setDoc, updateDoc, deleteDoc, limit as fbLimit } from 'firebase/firestore';
import { auth, opsDb } from './firebase';
import { updateOrganization } from './organizationService';
import type { Organization } from '../types';
import type { FaithSettings } from './faithTraditions';
import type { DuesAssignment, DuesPlan } from './duesCore';

const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const clean = <T extends Record<string, any>>(o: T): T => JSON.parse(JSON.stringify(o));

export async function saveFaithSettings(org: Organization, patch: Partial<FaithSettings>): Promise<Organization> {
  const faithSettings: FaithSettings = clean({ ...(org.faithSettings || {}), ...patch, updatedAt: Date.now() });
  await updateOrganization(org.id, { faithSettings });
  return { ...org, faithSettings };
}

// ── Yahrzeit list ────────────────────────────────────────────────────────────────
export interface YahrzeitRecord {
  id: string; orgId: string;
  deceasedName: string; hebrewName?: string;
  deathDate: string;          // Gregorian YYYY-MM-DD
  afterSunset?: boolean;      // died after sundown → the next Hebrew day
  adarCustom?: 'adar1' | 'adar2';
  relation?: string;          // "Father of Rachel Cohen"
  mournerPersonIds?: string[]; mournerNames?: string;
  /** Show on the public memorial board / read at services. */
  public?: boolean;
  plaque?: boolean;           // has a memorial plaque in the sanctuary
  createdAt: number; updatedAt: number; createdBy?: string;
}

export async function listYahrzeits(orgId: string): Promise<YahrzeitRecord[]> {
  const s = await getDocs(query(collection(opsDb, 'orgYahrzeits'), where('orgId', '==', orgId), fbLimit(5000)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as YahrzeitRecord));
}
export async function listPublicYahrzeits(orgId: string): Promise<YahrzeitRecord[]> {
  const s = await getDocs(query(collection(opsDb, 'orgYahrzeits'), where('orgId', '==', orgId), where('public', '==', true), fbLimit(2000)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as YahrzeitRecord));
}
export async function saveYahrzeit(r: Omit<YahrzeitRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }): Promise<YahrzeitRecord> {
  const now = Date.now();
  const rec: YahrzeitRecord = clean({ ...r, id: r.id || newId('yz'), createdAt: r.createdAt || now, updatedAt: now, createdBy: r.createdBy || auth.currentUser?.uid });
  await setDoc(doc(opsDb, 'orgYahrzeits', rec.id), rec);
  return rec;
}
export const deleteYahrzeit = (id: string) => deleteDoc(doc(opsDb, 'orgYahrzeits', id));

/** Parse a CSV export (ShulCloud / Chaverim / spreadsheet): name, date of death, optional hebrew name, relation, mourners. */
export function parseYahrzeitCsv(text: string): { rows: Omit<YahrzeitRecord, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>[]; skipped: number } {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return { rows: [], skipped: 0 };
  const split = (l: string) => { const out: string[] = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };
  const head = split(lines[0]).map(h => h.toLowerCase());
  const col = (...names: RegExp[]) => head.findIndex(h => names.some(n => n.test(h)));
  const iName = col(/deceased|^name$|full name|niftar/), iDate = col(/date of death|death date|died|^date$|yahrzeit.*english|english date/), iHeb = col(/hebrew name/), iRel = col(/relation/), iMourn = col(/mourner|observer|contact/);
  const rows: Omit<YahrzeitRecord, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>[] = [];
  let skipped = 0;
  for (const l of lines.slice(1)) {
    const c = split(l);
    const name = c[iName] || '';
    const iso = toIso(c[iDate] || '');
    if (!name || !iso) { skipped++; continue; }
    rows.push({ deceasedName: name, deathDate: iso, hebrewName: iHeb >= 0 ? c[iHeb] || undefined : undefined, relation: iRel >= 0 ? c[iRel] || undefined : undefined, mournerNames: iMourn >= 0 ? c[iMourn] || undefined : undefined, public: false });
  }
  return { rows, skipped };
}
function toIso(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(t);
  if (m) { const y = m[3].length === 2 ? (Number(m[3]) > 40 ? '19' : '20') + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  return null;
}

// ── Dues ─────────────────────────────────────────────────────────────────────────
export async function saveDuesPlan(org: Organization, plan: DuesPlan): Promise<Organization> {
  const financeSettings = { ...(org.financeSettings || {}), duesPlan: clean(plan) };
  await updateOrganization(org.id, { financeSettings });
  return { ...org, financeSettings };
}
export async function listDues(orgId: string, duesYear?: number): Promise<DuesAssignment[]> {
  const cs = [where('orgId', '==', orgId)];
  if (duesYear) cs.push(where('duesYear', '==', duesYear));
  const s = await getDocs(query(collection(opsDb, 'chmsDues'), ...cs, fbLimit(10000)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as DuesAssignment));
}
export async function listMyDues(uid: string): Promise<DuesAssignment[]> {
  const s = await getDocs(query(collection(opsDb, 'chmsDues'), where('linkedUids', 'array-contains', uid), fbLimit(50)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as DuesAssignment));
}
export async function saveDues(a: Omit<DuesAssignment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }): Promise<DuesAssignment> {
  const now = Date.now();
  const rec: DuesAssignment = clean({ ...a, id: a.id || `dues_${a.orgId.slice(0, 8)}_${a.duesYear}_${(a.householdId || a.personId || newId('x')).slice(0, 24)}`, createdAt: a.createdAt || now, updatedAt: now, updatedBy: auth.currentUser?.uid });
  await setDoc(doc(opsDb, 'chmsDues', rec.id), rec);
  return rec;
}
export const setDuesStatus = (id: string, status: DuesAssignment['status']) => updateDoc(doc(opsDb, 'chmsDues', id), { status, updatedAt: Date.now(), updatedBy: auth.currentUser?.uid || '' });
