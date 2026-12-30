// Opens work from other tools as a Compute document: Jupyter notebooks (.ipynb) and MATLAB or Octave files (.m).
// Matlab-style code, Python and R run here. Other languages are kept word for word as text beside their results, and we say so.
import type { TelaComputeCell } from '../../types';
import { codeCell, noteCell } from './block';
import { PICTURE, fitPictures, langOf, type Lang } from './langs';
import { parse } from './parse';
import type { Output } from './run';

export interface Imported { title: string; cells: TelaComputeCell[]; runs: number; kept: number; language: string; pictures: number; notes: string[] }
const MAX = 400, LONG = 20_000;
const text = (v: unknown) => (Array.isArray(v) ? v.map(String).join('') : typeof v === 'string' ? v : '');
const fits = (s: string) => { try { parse(s); return true; } catch { return false; } };
const cut = (s: string, notes: Set<string>) => { if (s.length <= LONG) return s; notes.add('Very long cells were cut short.'); return `${s.slice(0, LONG)}\n…`; };

export function importNotebook(name: string, body: string): Imported {
  const title = name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Notebook', notes = new Set<string>();
  if (/\.m$/i.test(name)) {
    const cells: TelaComputeCell[] = []; let runs = 0, kept = 0;
    for (const part of body.replace(/\r\n?/g, '\n').split(/^(?=%%)/m)) { // "%%" starts a section in Matlab
      const head = part.match(/^%%[ \t]*(.*)\n?/), rest = (head ? part.slice(head[0].length) : part).replace(/^\n+|\s+$/g, ''), lines = rest.split('\n'); let n = 0; while (n < lines.length && /^%/.test(lines[n])) n++;
      const words = [head?.[1], ...lines.slice(0, n).map(l => l.replace(/^%[ \t]?/, ''))].filter(x => x !== undefined && x !== '').join('\n'), code = lines.slice(n).join('\n').trim();
      if (words) cells.push(noteCell(cut(words, notes))); if (code) { const ok = fits(code); if (ok) { cells.push(codeCell(code)); runs++; } else { cells.push(noteCell(cut(code, notes))); kept++; } }
    }
    if (!cells.length) throw new Error('This file is empty.'); if (kept) notes.add(`${kept} ${kept === 1 ? 'section uses' : 'sections use'} commands Compute doesn’t have, so ${kept === 1 ? 'it is' : 'they are'} kept as text.`);
    return { title, cells: cells.slice(0, MAX), runs, kept, language: 'Matlab', pictures: 0, notes: [...notes] };
  }
  let nb: any; try { nb = JSON.parse(body); } catch { throw new Error('This notebook could not be read. It may be damaged or only partly downloaded.'); }
  const source: any[] = Array.isArray(nb?.cells) ? nb.cells : Array.isArray(nb?.worksheets) ? nb.worksheets.flatMap((w: any) => w?.cells ?? []) : [];
  if (!source.length) throw new Error('No cells were found. Choose a Jupyter notebook (.ipynb) or a Matlab file (.m).');
  const language = String(nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || nb.metadata?.kernelspec?.name || 'python').toLowerCase(), matlab = /matlab|octave/.test(language), nice = matlab ? 'Matlab' : ({ python: 'Python', python3: 'Python', r: 'R', ir: 'R', julia: 'Julia' } as Record<string, string>)[language] ?? language.replace(/^./, c => c.toUpperCase());
  const lang: Lang | undefined = nice === 'Python' ? 'python' : nice === 'R' ? 'r' : undefined;
  let cells: TelaComputeCell[] = [], runs = 0, kept = 0, pictures = 0;
  for (const c of source.slice(0, MAX)) {
    const body = text(c?.source ?? c?.input).replace(/\s+$/, '');
    if (c?.cell_type !== 'code') { if (body.trim()) cells.push(noteCell(cut(body, notes))); continue; }
    if (!body.trim()) continue; if (matlab && fits(body)) { cells.push(codeCell(body)); runs++; continue; }
    // Python and R: the code can run again here, and what it gave before stays under it until then.
    if (lang) { const cell = codeCell(cut(body, notes), lang), got = before(c.outputs); pictures += got.lost; if (got.out.length) cell.out = got.out; cells.push(cell); runs++; continue; }
    const out: string[] = []; for (const o of Array.isArray(c.outputs) ? c.outputs : []) { const d = o?.data ?? o; if (d?.['image/png'] || d?.['image/jpeg'] || d?.['image/svg+xml'] || d?.png) { pictures++; out.push('[A picture was here. It is in the original file.]'); continue; } const t = o?.output_type === 'error' ? `${o.ename ?? 'Error'}: ${o.evalue ?? ''}` : text(o?.text) || text(d?.['text/plain']); if (t.trim()) out.push(t.trimEnd()); }
    cells.push(noteCell(cut(`${nice} code\n\n${body}${out.length ? `\n\nIts result\n\n${out.join('\n')}` : ''}`, notes))); kept++;
  }
  cells = fitPictures(cells); if (lang && runs) notes.add('Its earlier results are shown until you run it again.'); if (lang && /\b(read_csv|read_excel|read_table|open|read\.csv|readRDS|load)\s*\(/.test(cells.map(c => c.text).join('\n'))) notes.add('It opens files. Add them in Compute before you run it.');
  if (source.length > MAX) notes.add(`Only the first ${MAX} cells were opened.`);
  if (kept) notes.add(matlab ? `${kept} cells use commands Compute doesn’t have, so they are kept as text.` : `Compute doesn’t run ${nice}, so its code and results are kept as text.`); if (pictures) notes.add(`${pictures} ${pictures === 1 ? 'picture stays' : 'pictures stay'} in the original file.`);
  return { title, cells, runs, kept, language: nice, pictures, notes: [...notes] };
}
/** What a notebook cell gave when it was last run. */
function before(outputs: unknown): { out: Output[]; lost: number } {
  const out: Output[] = []; let lost = 0;
  for (const o of (Array.isArray(outputs) ? outputs : []).slice(0, 60) as any[]) {
    const d = o?.data ?? o; for (const k of ['png', 'jpeg']) { const b = text(d?.[`image/${k}`]).replace(/\s/g, ''); if (!b) continue; const src = `data:image/${k};base64,${b}`; if (PICTURE.test(src) && src.length < 3_000_000) out.push({ kind: 'picture', src, alt: 'Picture from the notebook' }); else lost++; }
    if (d?.['image/png'] || d?.['image/jpeg']) continue; if (d?.['image/svg+xml']) { lost++; continue; }
    // Colour codes from a terminal mean nothing here.
    const t = (o?.output_type === 'error' ? `${o.ename ?? 'Error'}: ${o.evalue ?? ''}` : text(o?.text) || text(d?.['text/plain'])).replace(/\u001b\[[\d;]*m/g, '').trimEnd(); if (t.trim()) out.push({ kind: 'text', text: t.slice(0, LONG) });
  } return { out, lost };
}
/** The other way round: a Compute document as a Jupyter notebook, in the language most of its cells use. Cells in another language become text. */
export function toJupyter(title: string, cells: TelaComputeCell[]): string {
  const lines = (s: string) => s.split(/(?<=\n)/);
  const count = (l: string) => cells.filter(c => c.kind === 'CODE' && langOf(c) === l).length, main = (['maths', 'python', 'r'] as const).reduce((a, b) => (count(b) > count(a) ? b : a));
  const kernel = { maths: { kernelspec: { name: 'octave', display_name: 'Octave', language: 'octave' }, language_info: { name: 'octave', file_extension: '.m' } }, python: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python', file_extension: '.py' } }, r: { kernelspec: { name: 'ir', display_name: 'R', language: 'R' }, language_info: { name: 'R', file_extension: '.r' } } }[main];
  const all = cells.map(c => (c.kind === 'CODE' && langOf(c) !== main ? { ...c, kind: 'NOTE' as const, text: `\`\`\`${langOf(c) === 'maths' ? 'matlab' : langOf(c)}\n${c.text}\n\`\`\`` } : c));
  return JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { title, ...kernel }, cells: all.map(c => (c.kind === 'CODE' ? { cell_type: 'code', id: c.id.replace(/[^\w-]/g, '').slice(0, 64) || 'cell', metadata: {}, execution_count: null, outputs: [], source: lines(c.text) } : { cell_type: 'markdown', id: c.id.replace(/[^\w-]/g, '').slice(0, 64) || 'cell', metadata: {}, source: lines(c.text) })) }, null, 1);
}
