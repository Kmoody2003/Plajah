// "How many do I need?" Plan the size of a study in your own units, before it starts. The sums are in services/stats/power.ts.
import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import { Button, Input } from '../../ui';
import { toNumber } from '../../../services/stats/guide';
import { DESIGNS, plan, type Design, type Find, type Plan, type Planned } from '../../../services/stats/power';
import { Select } from '../research/parts';
import { Figure, saveFigure } from './Figure';
import '../home/museion.css';
import '../../tela/compute/compute.css';

const FINDS: Record<Find, string> = { n: 'How many I need', power: 'What chance a number gives me', gap: 'The smallest difference I could find' };
const FIRST = { power: '80', alpha: '5', n: '20', ratio: '1', drop: '0', gap: '5', sd: '8', effect: '0.5', k: '3', means: '20, 24, 28', p1: '30', p2: '50', r: '0.3', hr: '0.6', seen: '60' };
type Box = keyof typeof FIRST;
const read = (s: string) => { const x = s.trim().replace(/%$/, ''); return toNumber(x, /^-?\d+,\d+$/.test(x)); };
/** "20, 24, 28", or "20,5; 24" where commas mark decimals. */
const several = (s: string) => s.split(s.includes(';') ? ';' : /[,\s]+/).filter(x => x.trim()).map(read);

/** `inside` leaves out the outer frame, for a screen that already has one. */
const SampleSize: React.FC<{ onLog?: (text: string) => Promise<unknown>; inside?: boolean }> = ({ onLog, inside }) => {
  const [design, setDesign] = useState<Design>('two'), [find, setFind] = useState<Find>('n'), [v, setV] = useState(FIRST), [cohen, setCohen] = useState(false), [known, setKnown] = useState(false), [down, setDown] = useState(true), [note, setNote] = useState(''), svg = useRef<SVGSVGElement>(null);
  const real = ['two', 'one', 'many'].includes(design), sizes = ['two', 'share', 'life'].includes(design), D = DESIGNS.find(d => d.id === design)!, ef = real && cohen, gap = find === 'gap';
  /** Every box on screen, in order: name, label, help. */
  const top: [Box, string, string?][] = [...(find !== 'n' ? [['n', sizes ? 'How many start in the first group' : design === 'many' ? 'How many start in each group' : design === 'one' && !known ? 'How many pairs start' : 'How many start'] as [Box, string]] : [])];
  const mid: [Box, string, string?][] = [];
  if (design === 'many' && (gap || ef)) mid.push(['k', 'How many groups']);
  if (real && !ef && !gap) mid.push(design === 'many' ? ['means', 'The average you expect in each group', 'With commas between them. What matters is how far apart they are'] : ['gap', 'Smallest difference worth finding', 'In your own units. Use what would matter, not what you hope for']);
  if (real && !ef) mid.push(['sd', design === 'one' && !known ? 'How much the changes vary (SD)' : 'How much subjects vary (SD)', 'The standard deviation, from a pilot or an earlier paper']);
  if (ef && !gap) mid.push(['effect', design === 'many' ? 'Effect size (Cohen’s f)' : 'Effect size (Cohen’s d)', design === 'many' ? 'How far the averages spread, in SDs. 0.1 is small, 0.25 medium, 0.4 large' : 'The difference divided by the SD. 0.2 is small, 0.5 medium, 0.8 large']);
  if (design === 'share') { mid.push(['p1', 'First group: how many in 100 say yes']); if (!gap) mid.push(['p2', 'Second group: how many in 100 say yes']); }
  if (design === 'link' && !gap) mid.push(['r', 'Weakest correlation worth finding', '0 is no link and 1 a perfect one. 0.1 is weak, 0.3 medium, 0.5 strong']);
  if (design === 'life') { mid.push(['seen', 'First group: in how many of 100 will it happen?', 'By the end of the study']); if (!gap) mid.push(['hr', 'Second group’s rate against the first', 'The hazard ratio. 0.5 is half as fast, 2 is twice as fast']); }
  const end: [Box, string, string?][] = [...(find !== 'power' ? [['power', 'Chance of finding it if it’s there (%)', 'Called power. 80 or 90 is usual'] as [Box, string, string]] : []), ['drop', 'How many will drop out (%)']], rest: [Box, string, string?][] = [['alpha', 'Chance of a false alarm (%)', 'Called the significance level. 5 is usual'], ...(sizes ? [['ratio', 'Second group’s size against the first', '1 is equal groups, 2 is twice as many'] as [Box, string, string]] : [])];
  const used = [...top, ...mid, ...end, ...rest].map(b => b[0]), bad = (b: Box) => (b === 'means' ? several(v.means).some(Number.isNaN) || several(v.means).length < 3 : Number.isNaN(read(v[b])));
  const now = useMemo<{ p: Plan; ok: boolean }>(() => {
    const n = (b: Box) => read(v[b]), list = several(v.means), p: Plan = { design, find, alpha: n('alpha') / 100, power: find === 'power' ? 0.8 : n('power') / 100, n: n('n'), ratio: sizes ? n('ratio') : 1, drop: n('drop') / 100, ...(ef ? { effect: gap ? 1 : n('effect') } : { sd: n('sd'), gap: n('gap') }), k: gap || ef ? n('k') : list.length, means: ef || gap ? undefined : list, paired: !known, p1: n(design === 'life' ? 'seen' : 'p1') / 100, p2: n('p2') / 100, r: n('r'), hr: n('hr'), down };
    return { p, ok: !used.some(bad) };
  }, [design, find, v, cohen, known, down]), later = useDeferredValue(now); // eslint-disable-line react-hooks/exhaustive-deps
  const [res, err] = useMemo<[Planned | null, string]>(() => { if (!later.ok) return [null, 'Fill in every box with a number to see the answer.']; try { return [plan(later.p), '']; } catch (e: any) { return [null, e.message]; } }, [later]);
  const box = ([b, label, hint]: [Box, string, string?]) => <Input key={b} style={{ minHeight: 44 }} label={label} hint={hint} error={v[b].trim() && bad(b) ? (b === 'means' ? 'Enter at least three numbers, with commas between them' : 'This needs a number') : undefined} value={v[b]} inputMode={b === 'means' ? 'text' : 'decimal'} autoComplete="off" onChange={e => { setNote(''); setV({ ...v, [b]: e.target.value }); }} />;
  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); setNote('Copied.'); } catch { setNote('Your browser did not allow copying. Select the text instead.'); } };
  const body = <div className="st-body">
    <div className="st-side mu-form">
      <Select label="What will you compare?" value={design} onChange={x => { setNote(''); setDesign(x as Design); }} options={Object.fromEntries(DESIGNS.map(d => [d.id, d.title]))} /><p className="mu-dim" style={{ fontSize: 14, marginTop: -6 }}>{D.line}</p>
      <Select label="What do you want to know?" value={find} onChange={x => { setNote(''); setFind(x as Find); }} options={FINDS} />
      {design === 'one' && <Select label="How is it set up?" value={known ? 'known' : 'pairs'} onChange={x => setKnown(x === 'known')} options={{ pairs: 'Each subject twice, or matched pairs', known: 'One group against a known value' }} />}
      {top.map(box)}{mid.map(box)}
      {real && <label className="st-tick"><input type="checkbox" checked={cohen} onChange={e => setCohen(e.target.checked)} />Use an effect size instead of units</label>}
      {gap && (design === 'share' || design === 'life') && <Select label="The second group will be" value={down ? 'down' : 'up'} onChange={x => setDown(x === 'down')} options={design === 'share' ? { down: 'Lower', up: 'Higher' } : { down: 'Slower to reach it', up: 'Faster to reach it' }} />}
      {end.map(box)}
      <details><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>More choices</summary><div className="mu-form">{rest.map(box)}</div></details>
    </div>
    <div className="st-main">
      {!res && <div className="st-empty"><p role="status">{err}</p></div>}
      {res && <>
        <h3 className="st-answer" role="status">{res.answer}</h3><div style={{ height: 18 }} />
        <Figure fig={res.fig} title={`Chance of finding it by study size, ${D.title}`} svg={svg} />
        <div className="mu-row" style={{ margin: '4px 0 20px' }}><Button style={{ minHeight: 44 }} variant="ghost" onClick={() => svg.current && void saveFigure(svg.current, 'study size', 'png').catch(e => setNote(e.message))}>Save as picture</Button><Button style={{ minHeight: 44 }} variant="ghost" onClick={() => svg.current && void saveFigure(svg.current, 'study size', 'svg')}>Save for print (SVG)</Button></div>
        {res.notes.length > 0 && <><h4>Good to know</h4>{res.notes.map(n => <p key={n} style={{ margin: '0 0 8px', maxWidth: '70ch' }}>{n}</p>)}</>}
        <h4>For your methods section</h4><p className="st-methods">{res.methods}</p>
        <div className="mu-row" style={{ marginTop: 12 }}><Button style={{ minHeight: 44 }} onClick={() => void copy(res.methods)}>Copy the sentence</Button>{onLog && <Button style={{ minHeight: 44 }} onClick={() => { setNote(''); void onLog(`${res.answer}\n\n${res.methods}`).then(() => setNote('Added to the project’s log.'), e => setNote(e.message)); }}>Add to the project’s log</Button>}<span role="status">{note}</span></div>
        <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>The same sum in R</summary><pre className="cx-text st-r" tabIndex={0}>{res.r}</pre><Button style={{ minHeight: 44 }} variant="ghost" onClick={() => void copy(res.r)}>Copy the code</Button></details>
      </>}
    </div>
  </div>;
  return inside ? body : <div className="cx cx-host st">{body}</div>;
};
export default SampleSize;
