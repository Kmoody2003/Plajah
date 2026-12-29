// Museion's doors into the rest of Plajah: Tutto documents, Plan and the notebook. Nothing is copied into a Museion-only format.
import type { TelaComputeCell } from '../../../types';
import type { Project } from '../../../services/museion/client';
import { computeDoc } from '../../../services/compute/block';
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
