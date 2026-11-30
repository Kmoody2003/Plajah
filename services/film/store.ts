// Film Production Books — Firestore IO (plajah-ops database; rules in firestore.ops.rules, NOT deployed yet).
//
//   filmProductions/{id}               the production: owner (a person or a business), members + roles, budget,
//                                      transfers, ETC, and its ledger meta (chart, closes, seal-chain head)
//   filmProductions/{id}/entries/{e}   sealed journal entries (Tela Books format), append-only
//   filmProductions/{id}/pos/{p}       purchase orders (commitments; never ledger entries)
//   filmProductions/{id}/snapshots/{w} frozen weekly cost reports, id = week-ending date
//
// No Elevate org is involved. Two entry points open the same books: the Plajah Film workspace
// (components/film/FilmWorkspace.tsx) and a Tela Grid linked to the production (filmBooksSource.ts).
// Plajah records money; it never holds or moves it.

import { collection, doc, getDoc, getDocs, query, runTransaction, setDoc, updateDoc, where, limit as fbLimit } from 'firebase/firestore';
import { opsDb, auth } from '../firebase';
import type { JournalEntry } from '../books/model';
import { canonicalJson, sha256Hex } from '../books/sha256';
import type { BudgetTransfer, BudgetVersion, Production } from './model';
import { PLAJAH_FEATURE_CHART } from './chart';
import { booksOf, filmReversal, newFilmLedger, sealFilmEntry, type FilmCommitment, type FilmCosting, type FilmLedgerMeta } from './posting';
import type { CostReport } from './costReport';

const strip = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const uidOrThrow = () => { const u = auth.currentUser?.uid; if (!u) throw new Error('Sign in required.'); return u; };
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ── Ownership and roles ────────────────────────────────────────────────────────
export type FilmRole = 'OWNER' | 'PRODUCER' | 'LINE_PRODUCER' | 'ACCOUNTANT' | 'DEPT_HEAD' | 'VIEWER';
export const FILM_ROLE_LABEL: Record<FilmRole, string> = {
  OWNER: 'Owner', PRODUCER: 'Producer', LINE_PRODUCER: 'Line producer / UPM', ACCOUNTANT: 'Production accountant', DEPT_HEAD: 'Department head', VIEWER: 'View only',
};
/** Budget, ETC, transfers, POs, freezing weeks. (Rules mirror these lists.) */
export const canEditFilm = (r?: FilmRole | '') => r === 'OWNER' || r === 'PRODUCER' || r === 'LINE_PRODUCER' || r === 'ACCOUNTANT';
/** Posting to the ledger and closing periods. */
export const canPostFilm = canEditFilm;
export const canManageMembers = (r?: FilmRole | '') => r === 'OWNER';

/** Who owns the production's books: a person, or a business (a business id is its owner's uid). */
export interface FilmOwner { kind: 'USER' | 'BUSINESS'; id: string; name: string }

export interface FilmProductionDoc {
  id: string; title: string; format: Production['format']; state?: string;
  costing: FilmCosting; status: 'ACTIVE' | 'WRAPPED';
  owner: FilmOwner;
  roles: Record<string, FilmRole>; memberUids: string[]; memberNames?: Record<string, string>;
  budget: BudgetVersion; transfers: BudgetTransfer[]; etc: Record<string, number>;
  ledger: FilmLedgerMeta;
  chart?: Production['chart'];
  createdBy: string; createdAt: number; updatedAt: number;
}
export const roleOf = (d: Pick<FilmProductionDoc, 'roles'>, uid = auth.currentUser?.uid || ''): FilmRole | '' => (uid && d.roles?.[uid]) || '';
export const toProduction = (d: FilmProductionDoc): Production =>
  ({ id: d.id, title: d.title, format: d.format, state: d.state, currency: 'USD', chart: d.chart?.length ? d.chart : PLAJAH_FEATURE_CHART, budget: d.budget });

const prodRef = (id: string) => doc(opsDb, 'filmProductions', id);
const sub = (id: string, name: 'entries' | 'pos' | 'snapshots') => collection(opsDb, 'filmProductions', id, name);

export async function listMyProductions(uid = uidOrThrow()): Promise<FilmProductionDoc[]> {
  const snap = await getDocs(query(collection(opsDb, 'filmProductions'), where('memberUids', 'array-contains', uid), fbLimit(200)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as FilmProductionDoc)).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function loadProduction(id: string): Promise<FilmProductionDoc | null> {
  const s = await getDoc(prodRef(id));
  return s.exists() ? ({ id: s.id, ...s.data() } as FilmProductionDoc) : null;
}

export async function createProduction(i: { title: string; format: Production['format']; state?: string; costing: FilmCosting; budget: BudgetVersion; owner: FilmOwner; myName?: string }): Promise<FilmProductionDoc> {
  const uid = uidOrThrow();
  if (i.owner.id !== uid) throw new Error('Only the person or business owner can start a production they own.');
  const title = i.title.trim() || 'Untitled production';
  const d: FilmProductionDoc = {
    id: rid('fp_'), title, format: i.format, state: i.state, costing: i.costing, status: 'ACTIVE', owner: i.owner,
    roles: { [uid]: 'OWNER' }, memberUids: [uid], memberNames: { [uid]: i.myName || 'Owner' },
    budget: i.budget, transfers: [], etc: {}, ledger: newFilmLedger(title), createdBy: uid, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await setDoc(prodRef(d.id), strip(d));
  return d;
}

/** Budget edits, contingency transfers, ETC, status. Owner/createdBy never change (rules check it too). */
export async function saveProduction(d: FilmProductionDoc, patch: Partial<Pick<FilmProductionDoc, 'title' | 'state' | 'costing' | 'status' | 'budget' | 'transfers' | 'etc'>>): Promise<FilmProductionDoc> {
  const next = { ...d, ...patch, updatedAt: Date.now() };
  await updateDoc(prodRef(d.id), strip({ ...patch, updatedAt: next.updatedAt }) as any);
  return next;
}

/** Owner only: add or change a member (uid from a people search), or remove them (role null). */
export async function setMember(d: FilmProductionDoc, uid: string, role: FilmRole | null, name?: string): Promise<FilmProductionDoc> {
  if (uid === d.owner.id && role !== 'OWNER') throw new Error('The owner stays the owner.');
  const roles = { ...d.roles }, names = { ...(d.memberNames || {}) };
  if (role) { roles[uid] = role; if (name) names[uid] = name; } else { delete roles[uid]; delete names[uid]; }
  const memberUids = Object.keys(roles);
  await updateDoc(prodRef(d.id), { roles, memberUids, memberNames: names, updatedAt: Date.now() });
  return { ...d, roles, memberUids, memberNames: names };
}

// ── Ledger ─────────────────────────────────────────────────────────────────────
export async function loadEntries(productionId: string): Promise<JournalEntry[]> {
  const snap = await getDocs(query(sub(productionId, 'entries'), fbLimit(50000)));
  return snap.docs.map(d => d.data() as JournalEntry).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}
/** The production's books in Tela Books form (for statements, verifyChain and Tela Grid links). */
export async function loadFilmBooks(productionId: string) {
  const [d, entries] = await Promise.all([loadProduction(productionId), loadEntries(productionId)]);
  if (!d) throw new Error('That production couldn’t be found, or you aren’t on it.');
  const books = booksOf(d.title, d.ledger, entries);
  const fingerprint = (await sha256Hex(canonicalJson(entries.map(e => e.hash || '')))).slice(0, 16);
  return { doc: d, entries, books: { ...books, source: { kind: 'film' as const, productionId: d.id, title: d.title, loadedAt: Date.now(), journals: entries.length, fingerprint } } };
}

/** Seal and post a draft entry. One transaction reads the chain head, writes the entry and advances the head,
 *  so two people posting at once can't fork the chain; closed periods and balance are checked first. */
export async function postFilmEntry(productionId: string, draft: JournalEntry): Promise<{ id: string; created: boolean }> {
  const uid = uidOrThrow();
  return runTransaction(opsDb, async tx => {
    const ps = await tx.get(prodRef(productionId));
    if (!ps.exists()) throw new Error('Production not found.');
    const d = ps.data() as FilmProductionDoc;
    if (!canPostFilm(d.roles?.[uid])) throw new Error('Only the owner, producers, the line producer or the accountant can post to these books.');
    const er = doc(sub(productionId, 'entries'), draft.id);
    if ((await tx.get(er)).exists()) return { id: draft.id, created: false };
    const r = sealFilmEntry(d.ledger, draft, uid);
    if (!r.ok) throw new Error(r.error);
    tx.set(er, strip(r.value.entry));
    tx.update(prodRef(productionId), { 'ledger.head': r.value.head, updatedAt: Date.now() });
    return { id: draft.id, created: true };
  });
}
export async function reverseFilmEntry(productionId: string, e: JournalEntry, date: string) {
  return postFilmEntry(productionId, filmReversal(e, date, auth.currentUser?.uid));
}
export async function closeFilmPeriod(d: FilmProductionDoc, through: string): Promise<FilmProductionDoc> {
  const cur = d.ledger.closes.reduce<string>((m, c) => (c.through > m ? c.through : m), '');
  if (through <= cur) throw new Error(`Already closed through ${cur}.`);
  const closes = [...d.ledger.closes, { id: rid('close'), through, at: Date.now(), by: uidOrThrow() }];
  await updateDoc(prodRef(d.id), { 'ledger.closes': closes, updatedAt: Date.now() });
  return { ...d, ledger: { ...d.ledger, closes } };
}

// ── Purchase orders ────────────────────────────────────────────────────────────
export async function listCommitments(productionId: string): Promise<FilmCommitment[]> {
  const snap = await getDocs(query(sub(productionId, 'pos'), fbLimit(5000)));
  return snap.docs.map(x => ({ id: x.id, ...x.data() } as FilmCommitment));
}
export async function addCommitment(productionId: string, c: Omit<FilmCommitment, 'id' | 'createdBy' | 'createdAt' | 'status'>): Promise<FilmCommitment> {
  const d: FilmCommitment = { ...c, id: rid('po_'), status: 'OPEN', createdBy: uidOrThrow(), createdAt: Date.now() };
  await setDoc(doc(sub(productionId, 'pos'), d.id), strip(d));
  return d;
}
export async function closeCommitment(productionId: string, c: FilmCommitment): Promise<void> {
  await updateDoc(doc(sub(productionId, 'pos'), c.id), { status: 'CLOSED', closedAt: Date.now() });
}

// ── Frozen weeks ───────────────────────────────────────────────────────────────
export interface FilmSnapshot {
  id: string; weekEnding: string;
  rows: { acct: string; revised: number; costToDate: number; efc: number; variance: number }[];
  totals: { revised: number; costToDate: number; efc: number; variance: number };
  createdBy: string; createdAt: number;
}
export function snapshotOf(weekEnding: string, rep: CostReport, uid: string): FilmSnapshot {
  const n = rep.negativeCost;
  return {
    id: weekEnding, weekEnding, rows: rep.rows.map(r => ({ acct: r.acct, revised: r.revised, costToDate: r.costToDate, efc: r.efc, variance: r.variance })),
    totals: { revised: n.revised, costToDate: n.costToDate, efc: n.efc, variance: n.variance }, createdBy: uid, createdAt: Date.now(),
  };
}
export async function saveSnapshot(productionId: string, weekEnding: string, rep: CostReport): Promise<FilmSnapshot> {
  const s = snapshotOf(weekEnding, rep, uidOrThrow());
  await setDoc(doc(sub(productionId, 'snapshots'), s.id), strip(s));
  return s;
}
export async function listSnapshots(productionId: string): Promise<FilmSnapshot[]> {
  const snap = await getDocs(query(sub(productionId, 'snapshots'), fbLimit(2000)));
  return snap.docs.map(x => x.data() as FilmSnapshot).sort((a, b) => a.weekEnding.localeCompare(b.weekEnding));
}
