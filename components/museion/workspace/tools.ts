// Museion's doors into the rest of Plajah: Tutto documents, Plan and the notebook. Nothing is copied into a Museion-only format.
import type { TelaBlock, TelaComputeCell, TelaDoc } from '../../../types';
import { museionApi, type Project } from '../../../services/museion/client';
import { computeDoc } from '../../../services/compute/block';
import { pageWords, type DocKind } from '../../../services/museion/lab';
import { sha256Hex } from '../../../services/museion/ledger';
import { f as num } from '../../../services/stats/guide';
import { fullRef, type Ref } from '../../../services/museion/refs';
import { notebookKey, readCachedNotebook, saveEntry } from '../../../services/notebookService';

type P = Project['project'];
const back = { label: 'Museion', view: 'PLAJAH_LABS' };
export const openDoc = (docId: string) => window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { docId, returnTo: back } }));

/** Saves a Compute document in Tutto and opens it. With a project, its live readings are available by name. */
export async function openCompute(uid: string, title: string, cells?: TelaComputeCell[], project?: { id: string; title: string }): Promise<void> {
  const { saveTelaDoc } = await import('../../../services/telaStore'), doc = computeDoc(uid, title, cells, project);
  if (!(await saveTelaDoc(doc)).ok) throw new Error('This device could not save the document. Free some space and try again.');
  openDoc(doc.id);
}
/** Your Compute documents for one project, newest first. */
export async function computeDocsOf(projectId: string): Promise<{ id: string; title: string; updatedAt: number }[]> {
  const { listTelaDocs } = await import('../../../services/telaStore'), { COMPUTE_DOC } = await import('../../../services/compute/block');
  return (await listTelaDocs()).filter(d => d.id.startsWith(`${COMPUTE_DOC}${projectId}_`)).sort((a, b) => b.updatedAt - a.updatedAt);
}

const MADE: Partial<Record<DocKind, string>> = { PAPER: 'tela_paper_', PAGE: 'tela_page_', BOARD: 'tela_board_', COMPUTE: 'tela_compute_' };
/** Your papers, pages, boards and Compute documents for one project, newest first. */
/** The project's reference list, ready to trim. A very long list stays in the project, where it can be copied from. */
async function listed(id: string, safe: (s: string) => string) {
  try { const refs = JSON.parse((await museionApi.refs(id)).text) as Ref[]; if (refs.length && refs.length <= 300) return refs.map(r => `<p>${safe(fullRef(r))}</p>`).join(''); } catch { /* the paper still opens; the list is one tab away */ }
  return '<p></p>';
}
export async function writtenFor(projectId: string): Promise<{ id: string; title: string; updatedAt: number; kind: DocKind }[]> {
  const { listTelaDocs } = await import('../../../services/telaStore');
  return (await listTelaDocs()).flatMap(d => { const k = (Object.keys(MADE) as DocKind[]).find(x => d.id.startsWith(`${MADE[x]}${projectId}_`)); return k ? [{ id: d.id, title: d.title, updatedAt: d.updatedAt, kind: k }] : []; }).sort((a, b) => b.updatedAt - a.updatedAt);
}
const safe = (s: string) => s.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);
/** Starts a page, paper or board for the project, saved in Tutto. It is not opened yet. */
export async function startDoc(p: P, uid: string, kind: 'PAGE' | 'PAPER' | 'BOARD', title: string, look = ''): Promise<string> {
  const { saveTelaDoc } = await import('../../../services/telaStore'); let doc: TelaDoc;
  if (kind === 'BOARD') {
    const now = Date.now(), k = `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`, { storyFromBlocks } = await import('../../../services/text/document/blocks'), blocks: TelaBlock[] = [{ id: `b1_${k}`, kind: 'h2', text: title }, { id: `b2_${k}`, kind: 'p', text: p.question }];
    doc = { id: `${MADE.BOARD}${p.id}_${k}`, ownerId: uid, title, frames: [{ id: `frame_${k}`, kind: 'BOARD', preset: 'FREE', x: 0, y: 0, w: 1600, h: 1000, deviceIds: [`dev_${k}`], label: 'Board' }], devices: { [`dev_${k}`]: { id: `dev_${k}`, type: 'WRITER', blocks, story: storyFromBlocks(blocks) } }, bindings: [], createdAt: now, updatedAt: now } as TelaDoc;
  } else {
    const { paperDoc } = await import('./paperDoc'), plan = p.plans.at(-1), names = p.members.filter(m => m.role !== 'OBSERVER').map(m => m.name).join(', '), para = (s?: string) => (s ? s.split(/\n+/).map(x => `<p>${safe(x)}</p>`).join('') : '<p></p>');
    const html = kind === 'PAGE' ? `<h1>${safe(title)}</h1><p>${safe(p.title)}. ${new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}. ${safe(p.members.find(m => m.me)?.name ?? '')}</p><h2>Aim</h2><p></p><h2>What I did</h2><p></p><h2>What I saw</h2><p></p><h2>What it means, and what next</h2><p></p>`
      : `<h1>${safe(title)}</h1><p>${safe(names)}</p><h2>Summary</h2><p></p><h2>Introduction</h2>${para(p.question)}<h2>Methods</h2>${para(plan?.method)}<h2>Results</h2>${p.figures.map(f => `<p>${safe(f.title)}: average ${num(f.result.mean, 4)} ${safe(p.sources.find(s => s.id === f.sourceId)?.unit ?? '')} (SD ${num(f.result.sd)}) from ${f.result.used} readings${f.result.dropped ? `, with ${f.result.dropped} far-off readings left out` : ''}.</p>`).join('') || '<p></p>'}<h2>Discussion</h2><p></p><h2>References</h2>${await listed(p.id, safe)}`;
    doc = await paperDoc(html, title, uid, p.id, MADE[kind]);
    if (look) { // one of Tutto's page designs, over the same words
      const [{ themeById }, { themeOp }, { applyTelaOp }] = await Promise.all([import('../../../services/tela/docTemplates/library'), import('../../../services/tela/docTemplates/apply'), import('../../tela/telaOps')]), op = themeOp(doc, themeById(look) ?? null, Object.keys(doc.devices)); if (op) doc = applyTelaOp(doc, op);
    }
  }
  if (!(await saveTelaDoc(doc)).ok) throw new Error('This device could not save the document. Free some space and try again.');
  return doc.id;
}
/** Puts a document on the project's list and lets everyone in the project open it, now and later. */
export async function shareDoc(p: P, act: (what: string, b: object) => Promise<P>, d: { id: string; title: string; kind: DocKind }): Promise<void> {
  const { auth } = await import('../../../services/firebase');
  if (auth?.currentUser) { const { ensureInCloud } = await import('../../../services/tela/share/docLinksClient'), { ensureCoProject } = await import('../../../services/coedit/project'); await ensureInCloud('tela', d.id).catch(() => {}); await ensureCoProject({ kind: 'tela', localId: d.id, title: d.title }); }
  await act('docs', d); await museionApi.docsOpen(p.id);
}
/** The page as it reads now, and its fingerprint. */
export async function readPage(id: string): Promise<{ text: string; sha256: string }> {
  const [{ loadTelaDocFreshest }, { loadSharedDoc }, { coProjectId }, { auth }] = await Promise.all([import('../../../services/telaStore'), import('../../../services/coedit/session'), import('../../../services/coedit/project'), import('../../../services/firebase')]);
  const doc = (auth?.currentUser ? await loadSharedDoc<TelaDoc>(coProjectId('tela', id)) : null) ?? await loadTelaDocFreshest(id);
  if (!doc) throw new Error('This page has not reached you yet. Ask whoever shared it to open it once in Tutto.');
  const text = pageWords(doc); if (!text.trim()) throw new Error('This page is empty.'); if (text.length > 30_000) throw new Error('This page is too long to sign as one. Split it into shorter pages.');
  return { text, sha256: await sha256Hex(text) };
}

export const openPlan = (projectId: string) => window.dispatchEvent(new CustomEvent('plajah:openPlan', { detail: { projectId } }));
/** The plan's own Tutto document: its brief, and its tasks as a live table. */
export async function openPlanDocument(planId: string): Promise<void> {
  const { openPlanProjectInTela, planStoreForTela } = await import('../../plan/planTela'), store = planStoreForTela();
  if (store && !store.state.projects[planId]) await store.pull(); // the project may be new since this device last looked
  if (!store || !(await openPlanProjectInTela(planId, store))) throw new Error('The project document could not be opened. Check your connection and try again.');
}

// ── Notebook ──
const BUCKET = 'labsNotebook';
export interface Note { id: string; title: string; content: string; type: string; updatedAt: number }
/** Your notes, without the ones that came from this project's log. */
export const myNotes = (uid: string, p: P): Note[] => (readCachedNotebook(notebookKey(BUCKET, uid)) as unknown as Note[]).filter(n => (n.content || n.title) && !String(n.id).startsWith(`museion:${p.id}:`)).slice(0, 40);
export const noteText = (n: Note) => [n.title, n.content].filter(Boolean).join('\n\n').slice(0, 4000);
/** Keeps your own copy of a log entry. The team's entry stays as it was sealed, whatever you do with the copy. */
export function keepInNotebook(uid: string, p: P): void {
  const e = [...p.logs].reverse().find(l => l.by === p.members.find(m => m.me)?.name);
  if (e) saveEntry(notebookKey(BUCKET, uid), { id: `museion:${p.id}:${e.id}`, type: e.kind === 'NOTE' ? 'NOTE' : 'OBSERVATION', title: `${p.title}: ${e.text.split('\n')[0].slice(0, 80)}`, content: e.text, tags: ['museion', p.title], discipline: p.discipline, createdAt: e.at });
}
