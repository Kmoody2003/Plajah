// Exact algebra on one screen: type maths as you would write it by hand, pick what to do, and read the answer with its working.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { preview } from '../../../services/compute/algebra';
import { runBlock } from '../../../services/compute/block';
import type { Output, Worked } from '../../../services/compute/run';
import { Typeset } from './Typeset';
import { Working } from './Working';
import './compute.css';

const DO = [['solve', 'Solve'], ['simplify', 'Simplify'], ['expand', 'Expand'], ['factor', 'Factor'], ['diff', 'Slope'], ['integrate', 'Area'], ['limit', 'Limit'], ['taylor', 'Series']] as const;
type Do = typeof DO[number][0];
const ABOUT: Record<Do, string> = { solve: 'Finds the values that make it true.', simplify: 'Writes it in its shortest form.', expand: 'Multiplies out the brackets.', factor: 'Splits it into parts that multiply together.', diff: 'How fast it changes. Also called the derivative.', integrate: 'The area under it, or the formula for that area. Also called the integral.', limit: 'What it heads towards as the letter nears a value.', taylor: 'Powers added together that come close to it. Also called a Taylor series.' };
const CAN_I: Do[] = ['solve', 'simplify', 'expand'];
const TRY: [string, Do][] = [['x^2 - 5x + 6 = 0', 'solve'], ['x^2 < 4', 'solve'], ['x + y = 10, x - y = 4', 'solve'], ['(x + 2)^3', 'expand'], ['x^2 sin x', 'diff'], ['x e^x', 'integrate'], ['sin(3x)/x', 'limit']];
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
interface Set { x: string; from: string; to: string; at: string; side: '' | 'left' | 'right'; times: string; terms: string }
/** The line of Compute code that gives this answer. */
function codeFor(op: Do, src: string, v: Set, x: string, i = false): string {
  const a = [quote(src.trim())], put = (s: string) => a.push(/^-?\d+(\.\d+)?$/.test(s.trim()) ? s.trim() : quote(s.trim())); if (x && ['solve', 'diff', 'integrate', 'limit', 'taylor'].includes(op)) a.push(quote(x)); if (i && CAN_I.includes(op)) a.push(quote('complex'));
  if (op === 'diff' && /^[2-9]$/.test(v.times)) a.push(v.times); if (op === 'integrate' && v.from.trim() && v.to.trim()) { put(v.from); put(v.to); } if (op === 'limit') { put(v.at || '0'); if (v.side) a.push(quote(v.side)); } if (op === 'taylor') { put(v.at || '0'); a.push(/^\d+$/.test(v.terms) ? v.terms : '5'); } return `${op}(${a.join(', ')})`;
}
export interface AlgebraDeskProps { start?: string; onInsert?: (r: { text: string; latex: string }) => void; onKeep?: (code: string) => void }
export const AlgebraDesk: React.FC<AlgebraDeskProps> = ({ start = '', onInsert, onKeep }) => {
  const id = useId(), [src, setSrc] = useState(start), [op, setOp] = useState<Do>(/[=<>≤≥≠]/.test(start) ? 'solve' : 'simplify'), [v, setV] = useState<Set>({ x: '', from: '', to: '', at: '0', side: '', times: '1', terms: '5' });
  const [ans, setAns] = useState<{ text: string; worked: Worked; code: string } | null>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), [cx, setCx] = useState(false), stop = useRef<(() => void) | null>(null), chose = useRef(!!start);
  const seen = useMemo(() => { if (!src.trim()) return null; try { const p = preview(src); return { ...p, vars: cx ? p.vars.filter(n => n !== 'i') : p.vars, bad: '' }; } catch (e: any) { return { latex: '', equation: false, vars: [] as string[], bad: String(e?.message ?? 'This could not be read.') }; } }, [src, cx]);
  const vars = seen?.vars ?? [], x = vars.includes(v.x) ? v.x : '', half = op === 'integrate' && !!v.from.trim() !== !!v.to.trim(), code = seen && !seen.bad && !half ? codeFor(op, src, v, x, cx && !/[<>≤≥≠]/.test(src)) : '';
  useEffect(() => { if (seen?.equation && !chose.current) setOp('solve'); }, [seen?.equation]);
  useEffect(() => {
    stop.current?.(); stop.current = null; setBad(''); if (!code) { setAns(null); setBusy(false); return; } let gone = false; setBusy(true);
    const t = setTimeout(() => { stop.current = runBlock([{ id: 'a', text: code }], { data: {}, sheets: {} }, { cell: (_, out: Output[]) => { if (gone) return; const o = out.at(-1); if (o?.kind === 'value') setAns({ text: o.text, worked: o.worked ?? { latex: '' }, code }); else { setAns(null); if (o?.kind === 'error') setBad(o.text); } }, done: why => { if (gone) return; stop.current = null; setBusy(false); if (why) { setAns(null); setBad(why); } } }, 20_000); }, 350);
    return () => { gone = true; clearTimeout(t); stop.current?.(); stop.current = null; };
  }, [code]);
  const field = (k: keyof Set, label: string, hint?: string) => <div className="cx-input"><label htmlFor={`${id}${k}`}>{label}</label><input id={`${id}${k}`} className="cx-field" value={v[k]} placeholder={hint} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={e => setV({ ...v, [k]: e.target.value })} /></div>;
  const more = <>{vars.length > 1 && op !== 'simplify' && op !== 'expand' && op !== 'factor' && !(op === 'solve' && /,|;|\n/.test(src)) && <div className="cx-input"><label htmlFor={`${id}x`}>{op === 'solve' ? 'Solve for' : 'Letter that changes'}</label><select id={`${id}x`} className="cx-field" value={x || (vars.includes('x') ? 'x' : vars[0])} onChange={e => setV({ ...v, x: e.target.value })}>{vars.map(n => <option key={n}>{n}</option>)}</select></div>}
    {op === 'diff' && field('times', 'How many times')}{op === 'integrate' && <>{field('from', 'From', 'optional')}{field('to', 'To', 'optional')}</>}{op === 'limit' && <>{field('at', 'Nears', '0 or inf')}<div className="cx-input"><label htmlFor={`${id}side`}>Coming from</label><select id={`${id}side`} className="cx-field cx-mid" value={v.side} onChange={e => setV({ ...v, side: e.target.value as Set['side'] })}><option value="">both sides</option><option value="left">below</option><option value="right">above</option></select></div></>}{op === 'taylor' && <>{field('at', 'Around')}{field('terms', 'Highest power')}</>}</>;
  return <div className="cx al" onPointerDown={e => e.stopPropagation()}>
    <label className="al-ask" htmlFor={`${id}src`}>Type your maths</label>
    <input id={`${id}src`} className="cx-field cx-long al-src" value={src} placeholder="x^2 - 5x + 6 = 0" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} aria-describedby={`${id}see`} onChange={e => setSrc(e.target.value)} />
    <div id={`${id}see`} className="al-see">{!seen ? <span className="cx-near">Write it as you would by hand: 2x, x^2, sqrt(x), sin 2x. For at most and at least, type &lt;= and &gt;=. Use commas between equations.</span> : seen.bad ? <span className="cx-near">{seen.bad}</span> : <Typeset latex={seen.latex} />}</div>
    {!seen && <div className="al-row" role="group" aria-label="Try one">{TRY.map(([s, o]) => <button type="button" key={s} className="cx-btn al-try" onClick={() => { chose.current = true; setSrc(s); setOp(o); }}>{s}</button>)}</div>}
    <div className="al-row" role="group" aria-label="What to do">{DO.map(([k, n]) => <button type="button" key={k} className="cx-btn al-do" aria-pressed={op === k} onClick={() => { chose.current = true; setOp(k); }}>{n}</button>)}</div>
    <p className="cx-near">{ABOUT[op]}</p>
    {CAN_I.includes(op) && !/[<>≤≥≠]/.test(src) && <div className="al-row al-kind" role="group" aria-label="Kind of answer"><button type="button" className="cx-btn al-do" aria-pressed={!cx} onClick={() => setCx(false)}>Real only</button><button type="button" className="cx-btn al-do" aria-pressed={cx} onClick={() => setCx(true)}>Complex</button>{cx && <span className="cx-near">Here i is the square root of −1.</span>}</div>}
    <div className="al-more">{more}</div>
    <div aria-live="polite" aria-busy={busy} className="al-out">{half && <p className="cx-near">Fill in both ends, or leave both empty.</p>}{bad && <p className="cx-bad">{bad}</p>}{busy && !ans && !bad && <p className="cx-near">Working…</p>}
      {ans && <div style={{ opacity: busy ? 0.5 : 1 }}><h4 className="cx-h">Answer</h4><div className="al-ans">{ans.worked.latex ? <Typeset latex={ans.worked.latex} label={ans.text} /> : ans.text}</div><Working w={ans.worked} open />
        <div className="al-row">{onInsert && <button type="button" className="cx-btn cx-main" disabled={busy} onClick={() => onInsert({ text: ans.text, latex: ans.worked.latex || ans.text })}>Insert the answer</button>}{onKeep && <button type="button" className={onInsert ? 'cx-btn' : 'cx-btn cx-main'} disabled={busy} onClick={() => onKeep(ans.code)}>Keep in Compute</button>}</div></div>}</div>
  </div>;
};
export default AlgebraDesk;
