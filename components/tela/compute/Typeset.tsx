// Sets the maths that Compute's algebra writes, using the browser's own MathML, so it needs no download and works offline.
import React from 'react';

type Node = React.ReactNode;
const el = (tag: string, props: Record<string, unknown> | null, ...kids: Node[]): Node => React.createElement(tag as any, props, ...kids);
const SIGN: Record<string, string> = { cdot: '·', approx: '≈', pm: '±', ne: '≠', to: '→', infty: '∞', int: '∫', sum: '∑', times: '×', le: '≤', ge: '≥', cup: '∪', in: '∈' };
const GREEK = Object.fromEntries([...'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΣΦΨΩ'].map((c, i) => ['alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Sigma Phi Psi Omega'.split(' ')[i], c]));
const SPACE: Record<string, string> = { quad: '1em', ',': '.17em', ';': '.28em', ' ': '.25em' };
function read(src: string): Node {
  const T = src.match(/\\[a-zA-Z]+|\\.|\d+(?:\.\d+)?|[^\s]/g) ?? []; let i = 0, id = 0; const k = () => ({ key: id++ });
  const text = (): string => { const at = src.indexOf('{', from()), end = src.indexOf('}', at), s = src.slice(at + 1, end); while (T[i] !== '}') i++; i++; return s; };
  // Where the token now being read sits in the source, for \text, whose spaces matter.
  const spots: number[] = []; { let p = 0; for (const t of T) { p = src.indexOf(t, p); spots.push(p); p += t.length; } } const from = () => spots[i];
  const group = (): Node => { if (T[i] !== '{') return atom(null)!; i++; const o = row(t => t === '}'); i++; return o; };
  const row = (stop: (t: string) => boolean): Node => { const o: Node[] = []; let last: string | null = null; while (i < T.length && !stop(T[i])) { const t = T[i]; let a = atom(last); last = t; const tall = t === '\\sum' || t === '\\lim'; let lo: Node = null, hi: Node = null; while (T[i] === '_' || T[i] === '^') { const s = T[i++]; if (s === '_') lo = group(); else hi = group(); last = '}'; }
    if (lo && hi) a = el(tall ? 'munderover' : 'msubsup', k(), a, lo, hi); else if (lo) a = el(tall ? 'munder' : 'msub', k(), a, lo); else if (hi) a = el('msup', k(), a, hi); if (a) o.push(a); } return el('mrow', k(), ...o); };
  const atom = (last: string | null): Node => { const t = T[i++]; if (t === undefined) return null; if (t === '{') { i--; return group(); }
    if (/^\d/.test(t)) return el('mn', k(), t); if (/^[a-zA-Z]$/.test(t)) return el('mi', k(), t);
    if (t[0] === '\\') { const n = t.slice(1); if (n in SPACE) return el('mspace', { ...k(), width: SPACE[n] }); if (n === 'frac') { const a = group(), b = group(); return el('mfrac', k(), a, b); }
      if (n === 'sqrt') { let r: Node = null; if (T[i] === '[') { i++; r = row(x => x === ']'); i++; } const b = group(); return r ? el('mroot', k(), b, r) : el('msqrt', k(), b); } if (n === 'text') return el('mtext', k(), text());
      if (n === 'left') { const a = T[i++], b = row(x => x === '\\right'); i++; const z = T[i++]; const f = { fence: 'true', lspace: '0', rspace: '0' }; return el('mrow', k(), el('mo', { ...k(), ...f, form: 'prefix' }, a), b, el('mo', { ...k(), ...f, form: 'postfix' }, z)); }
      if (n in GREEK) return el('mi', k(), GREEK[n]); if (n in SIGN) return el('mo', k(), SIGN[n]); return last !== null && (/^[\w}\])]$/.test(last) || last === '\\left' || last.slice(1) in GREEK) ? el('mrow', k(), el('mspace', { ...k(), width: '.17em' }), el('mi', k(), n)) : el('mi', k(), n); }
    if (t === '-') return el('mo', { ...k(), form: last === null || /^([=,+\-([]|\\(approx|to|pm|ne|cdot|text|quad|;|,))$/.test(last) ? 'prefix' : 'infix' }, '−'); return el('mo', k(), t); };
  return row(() => false);
}
/** Maths on the page. `label` is what a screen reader says. */
export const Typeset: React.FC<{ latex: string; label?: string }> = ({ latex, label }) => { let m: Node; try { m = read(latex); } catch { return <code>{label ?? latex}</code>; } return <div className="cx-tex" role={label ? 'img' : undefined} aria-label={label} tabIndex={-1}>{el('math', { displaystyle: 'true' }, m)}</div>; };
export default Typeset;
