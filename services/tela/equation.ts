// An equation in a sentence: the words shown for it, and the LaTeX it came from riding along.
import { mathText } from '../museion/tex';
import { htmlToParagraphs } from '../text/convert';
import { normalizeRuns, paragraphIndex, type CharAttrs, type Paragraph, type Position, type Run, type TextStory } from '../text/model';

const ital = (h: string) => h.replace(/(<[^>]+>|&\w+;)|([A-Za-z]+|[α-ωϵϑϕ]+)/g, (_, t, w) => t ?? (w.length === 1 || /[α-ωϵϑϕ]/.test(w) ? `<em>${w}</em>` : w));
export const strip = (s: string) => s.trim().replace(/^\$\$?|\$\$?$|^\\[[(]|\\[\])]$/g, '').trim();
const LSEP = '\u2028', CLOSE: Record<string, [string, string]> = { matrix: ['[', ']'], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], smallmatrix: ['[', ']'] };
const cells = (s: string) => s.split(/\\\\(?:\[[^\]]*\])?/).map(r => r.split(/(?<!\\)&/).map(c => c.trim())).filter(r => r.some(Boolean));
/** `flat` marks an equation written out along the line because it is taller than one: a matrix as [a, b; c, d]. */
export function equationHtml(src: string): { html: string; flat: boolean } | null {
  let s = strip(src), flat = false, lost = false; if (!s) return null; let d = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') { i++; continue; } if (s[i] === '{') d++; if (s[i] === '}' && --d < 0) return null; } if (d) return null;
  s = s.replace(/\\(?:vec|boldsymbol|bm)\s*(\{[^{}]*\}|[A-Za-z])/g, (_, x) => `\\mathbf${x.startsWith('{') ? x : `{${x}}`}`); const kept: string[] = [], keep = (h: string) => `\uE100${String.fromCharCode(0xE200 + kept.push(h) - 1)}`, one = (t: string): string => { const h = mathText(t); if (h === null) lost = true; return h ?? ''; };
  for (let k = 0; k < 40; k++) { const m = /\\begin\{([A-Za-z]+)\*?\}(?:\{[^}]*\})?((?:(?!\\begin\{)[\s\S])*?)\\end\{\1\*?\}/.exec(s); if (!m) break; flat = true; const rows = cells(m[2]); let h: string; if (CLOSE[m[1]] || m[1] === 'array') { const [o, c] = CLOSE[m[1]] ?? ['', '']; h = `${o}${rows.map(r => r.map(one).join(', ')).join('; ')}${c}`; } else if (m[1] === 'cases') h = `{ ${rows.map(r => r.map(one).join(' ')).join('; ')}`; else if (/^(align|aligned|gather|gathered|split|equation|eqnarray|multline)$/.test(m[1])) h = rows.map(r => r.map(one).join(' ').replace(/\s+/g, ' ').trim()).join(LSEP); else return null; s = s.slice(0, m.index) + keep(h) + s.slice(m.index + m[0].length); }
  const t = mathText(s); if (!t || lost) return null; let out = t; for (let k = 0; k < 5 && /\uE100/.test(out); k++) out = out.replace(/\uE100([\uE200-\uE2ff])/g, (_, c) => kept[c.charCodeAt(0) - 0xE200]); return { html: ital(out), flat };
}
export function equationRuns(src: string): Run[] | null { const h = equationHtml(src); if (!h) return null; const runs = normalizeRuns(h.html.split(LSEP).flatMap((x, i) => [...(i ? [{ text: LSEP }] : []), ...htmlToParagraphs(`<p>${x}</p>`).flatMap(p => p.runs)])), text = runs.map(r => r.text).join(''); return text.trim() ? runs.map(r => ({ text: r.text, attrs: { ...(r.attrs ?? {}), tex: { src: strip(src), text } } as CharAttrs })) : null; }
/** The equation the caret is in or touching, so it can be opened and changed. */
export function equationAt(s: TextStory, at?: Position): { src: string; from: number; to: number } | null { const p = at && s.paragraphs.find(x => x.id === at.paragraphId); if (!p || p.table) return null; let n = 0; for (let i = 0; i < p.runs.length;) { const m = p.runs[i].attrs?.tex, from = n; if (!m) { n += p.runs[i++].text.length; continue; } let t = ''; while (i < p.runs.length && p.runs[i].attrs?.tex?.src === m.src && t.length < m.text.length) { t += p.runs[i].text; n += p.runs[i++].text.length; } if (t === m.text && at!.offset > from && at!.offset <= n) return { src: m.src, from, to: n }; } return null; }
export function putRuns(s: TextStory, at: Position, runs: Run[], over?: { from: number; to: number }): { story: TextStory; caret: Position } {
  const i = paragraphIndex(s, at.paragraphId), p: Paragraph = s.paragraphs[i], from = over?.from ?? at.offset, to = over?.to ?? at.offset, a: Run[] = [], b: Run[] = []; let n = 0;
  for (const r of p.runs) { const x = n, y = n + r.text.length; n = y; if (x < from) a.push({ ...r, text: r.text.slice(0, from - x) }); if (y > to) b.push({ ...r, text: r.text.slice(Math.max(0, to - x)) }); }
  return { story: { ...s, paragraphs: s.paragraphs.map((q, k) => (k === i ? { ...p, runs: normalizeRuns([...a, ...runs, ...b]) } : q)) }, caret: { paragraphId: p.id, offset: from + runs.reduce((z, r) => z + r.text.length, 0) } };
}
