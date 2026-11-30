// Film Production Books — Firestore IO (plajah-ops database, rules in firestore.ops.rules).
//   filmProductions/{id}   production + locked budget + transfers + ETC (acctRead / acctWrite of the org)
//   filmCommitments/{id}   purchase orders (commitments; never ledger entries)
//   filmSnapshots/{id}     frozen weekly cost reports, id = <productionId>_<weekEnding>
// Spend itself is posted to the org's Elevate Books (acctJournals) through acctService.postJournal, so it
// honours period locks and idempotent ids like every other posting. Plajah never holds the money.

import { collection, doc, getDocs, query, setDoc, updateDoc, where, limit as fbLimit } from 'firebase/firestore';
import { opsDb, auth } from '../firebase';
import { logOrgAction } from '../orgAudit';
import { ensureChart, postJournal, type PostResult } from '../acctService';
import { accountDocId } from '../acctPosting';
import type { AcctAccount } from '../../types';
import type { BudgetTransfer, BudgetVersion, Production } from './model';
import { PLAJAH_FEATURE_CHART } from './chart';
import { FILM_GL_CHART, filmSpendEntry, type FilmCommitment, type FilmCosting, type FilmSpendInput } from './posting';
import type { CostReport } from './costReport';

const strip = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const uidOrThrow = () => { const u = auth.currentUser?.uid; if (!u) throw new Error('Sign in required.'); return u; };
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** What is stored. The chart is the Plajah Feature Chart unless a production carries its own. */
export interface FilmProductionDoc {
  id: string; orgId: string; title: string; format: Production['format']; state?: string;
  costing: FilmCosting; status: 'ACTIVE' | 'WRAPPED';
  budget: BudgetVersion; transfers: BudgetTransfer[]; etc: Record<string, number>;
  chart?: Production['chart'];
  createdBy: string; createdAt: number; updatedAt: number;
}
export const toProduction = (d: FilmProductionDoc): Production =>
  ({ id: d.id, title: d.title, format: d.format, state: d.state, currency: 'USD', chart: d.chart?.length ? d.chart : PLAJAH_FEATURE_CHART, budget: d.budget });

async function listBy<T>(col: string, field: string, value: string, max = 2000): Promise<T[]> {
  const snap = await getDocs(query(collection(opsDb, col), where(field, '==', value), fbLimit(max)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as unknown as T));
}

export const listProductions = (orgId: string) => listBy<FilmProductionDoc>('filmProductions', 'orgId', orgId, 200)
  .then(r => r.sort((a, b) => b.updatedAt - a.updatedAt));
/** POs are read per org (rules key on orgId) and filtered to the production here. */
export const listCommitments = (orgId: string, productionId: string) => listBy<FilmCommitment>('filmCommitments', 'orgId', orgId, 5000)
  .then(r => r.filter(c => c.productionId === productionId));

export async function createProduction(orgId: string, i: { title: string; format: Production['format']; state?: string; costing: FilmCosting; budget: BudgetVersion }): Promise<FilmProductionDoc> {
  const uid = uidOrThrow();
  const d: FilmProductionDoc = { id: rid('fp_'), orgId, title: i.title.trim() || 'Untitled production', format: i.format, state: i.state, costing: i.costing, status: 'ACTIVE', budget: i.budget, transfers: [], etc: {}, createdBy: uid, createdAt: Date.now(), updatedAt: Date.now() };
  await ensureFilmChart(orgId);
  await setDoc(doc(opsDb, 'filmProductions', d.id), strip(d));
  logOrgAction(orgId, 'ACCT_SETUP', { targetId: d.id, targetName: `Production: ${d.title}` }).catch(() => {});
  return d;
}

/** Budget edits, contingency transfers and ETC. orgId/createdBy never change (rules check it too). */
export async function saveProduction(d: FilmProductionDoc, patch: Partial<Pick<FilmProductionDoc, 'title' | 'state' | 'costing' | 'status' | 'budget' | 'transfers' | 'etc'>>): Promise<FilmProductionDoc> {
  const next = { ...d, ...patch, updatedAt: Date.now() };
  await updateDoc(doc(opsDb, 'filmProductions', d.id), strip({ ...patch, updatedAt: next.updatedAt }) as any);
  if (patch.transfers && patch.transfers.length > d.transfers.length) {
    const t = patch.transfers[patch.transfers.length - 1];
    logOrgAction(d.orgId, 'ACCT_BUDGET', { targetId: d.id, targetName: `${d.title}: ${t.from} → ${t.to}`, meta: { amountCents: t.amountCents } }).catch(() => {});
  }
  return next;
}

/** Seed the film GL accounts next to the org's chart. Idempotent; never touches an account the org edited. */
export async function ensureFilmChart(orgId: string): Promise<AcctAccount[]> {
  const { accounts } = await ensureChart(orgId);
  const codes = new Set(accounts.map(a => a.code)), ids = new Set(accounts.map(a => a.id));
  const add: AcctAccount[] = [];
  for (const s of FILM_GL_CHART) {
    const id = accountDocId(orgId, s.code);
    if (codes.has(s.code) || ids.has(id)) continue;
    add.push({ ...s, id, orgId, createdAt: Date.now() } as AcctAccount);
  }
  await Promise.all(add.map(a => setDoc(doc(opsDb, 'acctAccounts', a.id), strip(a))));
  if (add.length) logOrgAction(orgId, 'ACCT_SETUP', { targetName: 'film accounts added', meta: { accounts: add.length } }).catch(() => {});
  return [...accounts, ...add];
}

/** Post production spend to the org's books (period locks + idempotency from postJournal). */
export async function postFilmSpend(i: Omit<FilmSpendInput, 'id'> & { id?: string }): Promise<PostResult> {
  const uid = uidOrThrow();
  const draft = filmSpendEntry({ ...i, id: i.id || rid('s') });
  const r = await postJournal(i.orgId, draft, uid);
  logOrgAction(i.orgId, 'ACCT_POST', { targetId: r.id, targetName: draft.memo, meta: { productionId: i.productionId, amountCents: i.amountCents } }).catch(() => {});
  return r;
}

export async function addCommitment(c: Omit<FilmCommitment, 'id' | 'createdBy' | 'createdAt' | 'status'>): Promise<FilmCommitment> {
  const d: FilmCommitment = { ...c, id: rid('po_'), status: 'OPEN', createdBy: uidOrThrow(), createdAt: Date.now() };
  await setDoc(doc(opsDb, 'filmCommitments', d.id), strip(d));
  logOrgAction(c.orgId, 'ACCT_BUDGET', { targetId: d.id, targetName: `PO ${d.number} ${d.vendor}`, meta: { amountCents: d.amountCents, productionId: d.productionId } }).catch(() => {});
  return d;
}
export async function closeCommitment(c: FilmCommitment): Promise<void> {
  await updateDoc(doc(opsDb, 'filmCommitments', c.id), { status: 'CLOSED', closedAt: Date.now() });
}

/** Freeze the week's cost report so "this week vs last week" stays exact after later corrections. */
export interface FilmSnapshot {
  id: string; orgId: string; productionId: string; weekEnding: string;
  rows: { acct: string; revised: number; costToDate: number; efc: number; variance: number }[];
  totals: { revised: number; costToDate: number; efc: number; variance: number };
  createdBy: string; createdAt: number;
}
export function snapshotOf(orgId: string, productionId: string, weekEnding: string, rep: CostReport, uid: string): FilmSnapshot {
  const n = rep.negativeCost;
  return {
    id: `${productionId}_${weekEnding}`, orgId, productionId, weekEnding,
    rows: rep.rows.map(r => ({ acct: r.acct, revised: r.revised, costToDate: r.costToDate, efc: r.efc, variance: r.variance })),
    totals: { revised: n.revised, costToDate: n.costToDate, efc: n.efc, variance: n.variance }, createdBy: uid, createdAt: Date.now(),
  };
}
export async function saveSnapshot(orgId: string, productionId: string, weekEnding: string, rep: CostReport): Promise<FilmSnapshot> {
  const s = snapshotOf(orgId, productionId, weekEnding, rep, uidOrThrow());
  await setDoc(doc(opsDb, 'filmSnapshots', s.id), strip(s));
  return s;
}
export const listSnapshots = (orgId: string, productionId: string) => listBy<FilmSnapshot>('filmSnapshots', 'orgId', orgId, 2000)
  .then(r => r.filter(s => s.productionId === productionId).sort((a, b) => a.weekEnding.localeCompare(b.weekEnding)));
