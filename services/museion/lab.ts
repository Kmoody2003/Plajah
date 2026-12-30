// The working side of a project: shared documents, signed pages, protocols, samples, and what a reviewer may see. Pure.
import type { Figure, Plan, Project, Reading, Source } from './project';
import type { AiDid, AiEnd } from './aiwork';

export const DOCS = { BOARD: 'Board', PAGE: 'Notebook page', PAPER: 'Paper', COMPUTE: 'Compute', DOC: 'Document' } as const;
export type DocKind = keyof typeof DOCS;
export interface SharedDoc { id: string; title: string; kind: DocKind; uid: string; by: string; at: number }
export interface Sign { doc: string; /** fingerprint of the page as it read when signed */ sha256: string; as: 'AUTHOR' | 'WITNESS'; who: string; by: string; at: number }
export interface ProtocolVersion { v: number; at: number; by: string; steps: string[]; why?: string }
export interface Protocol { id: string; title: string; versions: ProtocolVersion[] }
export interface Sample { code: string; name: string; kind?: string; /** code of the sample it was taken from */ from?: string; place?: string; /** which box it is in, and which cell, counted along the rows from 0 */ box?: string; cell?: number; at: number; by: string; ended?: { at: number; by: string; end: string } }
/** A freezer box, rack, plate or drawer with numbered places. */
export interface Box { id: string; name: string; /** where the box itself is */ place?: string; rows: number; cols: number; at: number; by: string }
export const BOX_SIZES = { '9x9': 'Freezer box, 81 places', '10x10': 'Freezer box, 100 places', '8x12': 'Plate, 96 places', '4x6': 'Plate, 24 places', '1x10': 'Row of 10' } as const;
/** Rows are letters and columns are numbers, as on a plate: B4. */
export const cellName = (b: Pick<Box, 'cols'>, i: number) => `${String.fromCharCode(65 + Math.floor(i / b.cols))}${(i % b.cols) + 1}`;
export const inBox = (samples: Sample[], id: string) => new Map(samples.filter(s => s.box === id && !s.ended && s.cell !== undefined).map(s => [s.cell!, s]));
/** Where a sample is, in words. */
export const whereIs = (s: Sample, boxes: Box[] = []): string | undefined => { const b = s.box && boxes.find(x => x.id === s.box); return b && s.cell !== undefined ? [b.name, cellName(b, s.cell), b.place].filter(Boolean).join(', ') : s.place; };

/** Only the fingerprint of the secret is kept, so the link can't be read back out of the project. */
export interface ReviewerLink { hash: string; at: number; by: string; until: number; names: boolean; links: string[]; hide: string[] }

/** The project's room in Plajah Chat. */
export const roomOf = (projectId: string) => `museion_${projectId}`;

// ── What a reviewer sees ──
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Everyone's full name and surname, longest first, so "Ada Lovelace" goes before "Lovelace". */
export function namesIn(p: Pick<Project, 'members' | 'past' | 'origin' | 'campuses'>): string[] {
  const full = [...p.members.map(m => m.name), ...(p.past ?? []).map(m => m.name), ...(p.origin?.people ?? []).map(m => m.name), ...(p.campuses ?? []).map(c => c.name)];
  const last = full.slice(0, full.length - (p.campuses?.length ?? 0)).map(n => n.trim().split(/\s+/).at(-1)!);
  return [...new Set([...full, ...last].map(x => x.trim()).filter(x => x.length > 2))].sort((a, b) => b.length - a.length);
}
export function hider(names: string[]): (s: string) => string {
  const list = [...new Set(names)].sort((a, b) => b.length - a.length), rx = list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  return s => (rx ? s.replace(rx, '[hidden]') : s).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[hidden]').replace(/\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/g, '[hidden]');
}
export interface ReviewView {
  title: string; question: string; discipline: string; until: number; named: boolean; people: string[];
  plans: Omit<Plan, 'by'>[]; protocols: { title: string; v: number; steps: string[] }[]; notes: { at: number; text: string }[];
  sources: { name: string; unit: string; kind: Source['kind']; count: number; late: number; proven: boolean }[];
  figures: (Pick<Figure, 'id' | 'at' | 'title' | 'note' | 'recipe' | 'result'> & { unit: string })[]; links: { kind: string; label: string; url: string }[]; /** what AI did, and whether a person checked it */ ai: { tool: string; did: AiDid[]; where?: string; end?: AiEnd; how?: string }[]; /** entries in the sealed record */ entries: number;
}
export function blindView(p: Project, sources: Source[], now: number): ReviewView {
  const l = p.reviewer!, h = l.names ? (s: string) => s : hider([...namesIn(p), ...l.hide]); void now;
  return {
    title: h(p.title), question: h(p.question), discipline: p.discipline, until: l.until, named: l.names, people: l.names ? p.members.map(m => m.name) : [],
    plans: p.plans.map(({ by: _b, ...x }) => ({ ...x, expected: h(x.expected), wrongIf: h(x.wrongIf), method: h(x.method), why: x.why && h(x.why) })),
    protocols: (p.protocols ?? []).map(x => ({ title: h(x.title), v: x.versions.at(-1)!.v, steps: x.versions.at(-1)!.steps.map(h) })), notes: p.logs.filter(x => x.kind === 'DECISION').map(x => ({ at: x.at, text: h(x.text) })),
    sources: sources.map(s => ({ name: h(s.name), unit: s.unit, kind: s.kind, count: s.count, late: s.late, proven: !!s.provenAt })),
    figures: p.figures.map(f => ({ id: f.id, at: f.at, title: h(f.title), note: f.note && h(f.note), recipe: f.recipe, result: f.result, unit: sources.find(s => s.id === f.sourceId)?.unit ?? '' })),
    links: p.links.filter(x => l.links.includes(x.id)).map(x => ({ kind: x.kind, label: h(x.label), url: x.url })), ai: (p.ai ?? []).map(x => ({ tool: x.tool, did: x.did, where: x.where && h(x.where), end: x.check?.end, how: x.check && h(x.check.how) })), entries: p.ledger.length,
  };
}
export const readingsCsv = (r: Reading[]) => `time,value\r\n${r.map(x => `${new Date(x.t).toISOString()},${x.v}`).join('\r\n')}\r\n`;

/** The words of a Tutto page in reading order. Only what it says counts: moving a box a little does not undo a signature. */
export function pageWords(doc: { title?: string; frames?: { y?: number; x?: number; deviceIds?: string[] }[]; devices?: Record<string, any> }): string {
  const out: string[] = [doc.title ?? ''], frames = [...(doc.frames ?? [])].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));
  const skip = /^(id|fontFamily|font|color|fill|align|type|version|updatedAt|createdAt|ownerId|style|kind|schema|lang|key|hash|src|blocksHash)$/;
  const walk = (v: any, k = '', deep = 0) => { if (deep > 24 || v == null) return; if (typeof v === 'string') { if ((k === 'text' || k === 'content' || k === 'value' || k === 'latex' || k === 'code' || k === 'title' || k === 'label') && v.trim()) out.push(v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); return; } if (typeof v === 'object') for (const [n, x] of Array.isArray(v) ? v.map(y => [k, y] as const) : Object.entries(v)) if (!skip.test(n)) walk(x, n, deep + 1); };
  for (const f of frames) for (const id of f.deviceIds ?? []) { const d = doc.devices?.[id]; if (!d) continue; const { blocks, story, ...rest } = d; walk(story ?? blocks ?? null, 'text'); if (!story && !blocks) walk(rest); }
  return out.filter(Boolean).join('\n');
}
