// The languages a Compute cell can be written in. No screen code, no engines.
import type { TelaComputeCell } from '../../types';
export type Lang = 'python' | 'r';
/** What cells pass to each other across languages: numbers by column, or text. */
export type Shelf = Record<string, string | { r: number; c: number; d: number[] }>;
export const langOf = (c: Pick<TelaComputeCell, 'lang'>): Lang | 'maths' => (c.lang === 'python' || c.lang === 'r' ? c.lang : 'maths');
export const LANG_NAME: Record<Lang | 'maths', string> = { maths: 'Compute', python: 'Python', r: 'R' };

/** Names a cell asks for, so they can be fetched before it runs. */
export function asks(c: Pick<TelaComputeCell, 'lang' | 'text'>): { readings: string[]; sheets: string[] } {
  const l = langOf(c), src = c.text.replace(l === 'maths' ? /%.*$/gm : /#.*$/gm, ''), get = (f: string) => [...new Set([...src.matchAll(new RegExp(`\\b${f}\\(\\s*(["'])(.+?)\\1`, 'g'))].map(m => m[2]))];
  const wired = l === 'maths' && /\bdiagram\(/.test(src) ? [...src.matchAll(/:\s*feed\s+from\s+((?:[^'\n]|'')+?)\s*(?:<-[^'\n]*)?(?:@\s*-?[\d.]+\s+-?[\d.]+\s*)?'(?!')/g)].map(m => m[1].replace(/''/g, "'")) : []; return { readings: [...new Set([...get(l === 'maths' ? 'data' : 'readings'), ...wired])], sheets: get('sheet') };
}
/** Only a picture carried inside the document itself, never one fetched from somewhere else. */
export const PICTURE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;
/** Pictures are the heavy part of a saved page. Past the limit, later ones wait for the next run. */
export const PICTURES = 4_000_000;
export function fitPictures(cells: TelaComputeCell[], limit = PICTURES): TelaComputeCell[] {
  let used = 0; return cells.map(c => (c.out?.some(o => o.kind === 'picture') ? { ...c, out: c.out.map(o => { if (o.kind !== 'picture') return o; used += o.src.length; return used > limit ? { kind: 'text' as const, text: 'This page has too many pictures to keep this one. Run the cell to see it.' } : o; }) } : c));
}
export const WORDS: Record<Lang, RegExp> = {
  python: /(#.*$)|((?:\b[rbfu]{1,2})?(?:"""|'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'))|\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield|True|False|None)\b|\b(\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?)\b/g,
  r: /(#.*$)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(if|else|for|while|repeat|break|next|function|return|in|TRUE|FALSE|NULL|NA|Inf|NaN|library|require)\b|\b(\d+\.?\d*(?:[eE][+-]?\d+)?L?)\b/g,
};
