// Ask a question, paste a table, get an answer you can defend: the test, why it was picked, the chart, and the sentence for the paper.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Button, Textarea } from '../../ui';
import { ASKS, describe, guess, readTable, type Ask, type Choice, type Report, type Roles, type Table } from '../../../services/stats/guide';
import { MODELS, USES } from '../../../services/stats/models';
import { SAMPLES } from '../../../services/stats/samples';
import { codeCell, noteCell } from '../../../services/compute/block';
import { Badge, Problem, Select } from '../research/parts';
import { openCompute } from '../workspace/tools';
import { Figure, saveFigure } from './Figure';
import '../home/museion.css';
import '../../tela/compute/compute.css';

const NONE = '';
/** The first sheet of a workbook, or a text table. */
async function readFile(file: File): Promise<string> {
  if (file.size > 20_000_000) throw new Error('This file is over 20 MB. Use Python or R in a document for tables this size.');
  if (!/\.(xlsx|xlsm)$/i.test(file.name)) { if (/\.(xls|ods|numbers|sav|dta|rds|pzfx|prism)$/i.test(file.name)) throw new Error('Save this one as CSV or Excel (.xlsx) first, then add it here.'); return file.text(); }
  const { importXlsx, forEachCell } = await import('../../../services/tela/sheet'), { workbook } = importXlsx(await file.arrayBuffer()), sheet = workbook.sheets[0], rows: string[][] = []; let wide = 0;
  if (sheet) forEachCell(sheet.cells, (r, c, x) => { if (r > 50_001 || c > 200) return; const v = x.f ? x.c : x.v; if (v === undefined || v === null || v === '') return; (rows[r] ??= [])[c] = String(v); wide = Math.max(wide, c + 1); });
  for (let i = 0; i < rows.length; i++) rows[i] = Array.from({ length: wide }, (_, c) => rows[i]?.[c] ?? '');
  return rows.filter(r => r.some(Boolean)).map(r => r.slice(0, wide).map(v => v.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}
const Pick: React.FC<{ label: string; t: Table; value?: number; none?: string; only?: number[]; onChange: (v?: number) => void }> = ({ label, t, value, none, only, onChange }) => <Select label={label} value={value === undefined ? NONE : String(value)} onChange={v => onChange(v === NONE ? undefined : Number(v))} options={{ ...(none ? { [NONE]: none } : {}), ...Object.fromEntries(t.head.map((h, i) => [String(i), h] as const).filter(([i]) => !only || only.includes(Number(i)))) }} placeholder={none ? undefined : 'Choose a column'} />;

const StatsDesk: React.FC<{ uid?: string; start?: string; first?: File; project?: { id: string; title: string }; onLog?: (text: string) => Promise<unknown> }> = ({ uid, start, first, project, onLog }) => {
  const [text, setText] = useState(start ?? ''), [from, setFrom] = useState(''), [table, setTable] = useState<Table | null>(null), [ask, setAsk] = useState<Ask>('groups'), [roles, setRoles] = useState<Record<Ask, Roles> | null>(null), [choice, setChoice] = useState<Choice>({}), [res, setRes] = useState<Report | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [drag, setDrag] = useState(false), [note, setNote] = useState(''), [r, setR] = useState<{ say: string; out?: string } | null>(null);
  const svg = useRef<SVGSVGElement>(null), pick = useRef<HTMLInputElement>(null), stopR = useRef<() => void>(undefined), cols = useMemo(() => (table ? describe(table) : []), [table]), role = roles?.[ask];
  const load = (s: string, a?: Ask, src = '') => { stopR.current?.(); setText(s); setFrom(src); setErr(''); setNote(''); setRes(null); setR(null); if (!s.trim()) { setTable(null); return; } try { const t = readTable(s), g = guess(t); setTable(t); setRoles(g.roles); setAsk(a ?? g.ask); setChoice({}); } catch (e: any) { setTable(null); setErr(e.message); } };
  useEffect(() => { if (start) load(start); return () => stopR.current?.(); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const file = async (f?: File) => { if (!f) return; try { load(await readFile(f), undefined, f.name); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { if (first) void file(first); }, [first]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (p: Partial<Roles>) => { if (roles) setRoles({ ...roles, [ask]: { ...roles[ask], ...p } }); };
  useEffect(() => {
    stopR.current?.(); setR(null); setNote(''); if (!table || !role) return; let w: Worker | null = null; const wait = setTimeout(() => { setBusy(true); w = new Worker(new URL('../../../services/stats/worker.ts', import.meta.url), { type: 'module' }); const late = setTimeout(() => { w?.terminate(); setBusy(false); setRes(null); setErr('This took too long. Try a simpler curve or fewer rows.'); }, 45_000); w.onmessage = e => { clearTimeout(late); setBusy(false); setErr(e.data.err ?? ''); setRes(e.data.ok ?? null); w?.terminate(); }; w.onerror = () => { clearTimeout(late); setBusy(false); setErr('The numbers could not be worked out here. Reload the page and try again.'); }; w.postMessage({ ask, table, roles: role, choice }); }, 180);
    return () => { clearTimeout(wait); w?.terminate(); setBusy(false); };
  }, [table, role, ask, choice]);
  const checkR = async () => { if (!res) return; stopR.current?.(); setR({ say: 'Opening R…' }); const { runInBox } = await import('../../../services/compute/box'); const out: string[] = []; stopR.current = runInBox('r', [{ id: 'r', text: res.r }], { data: {}, sheets: {} } as any, [], { status: s => setR(v => (v?.out ? v : { say: s })), cell: (_, o) => { for (const x of o) if ('text' in x) out.push(x.text); }, done: d => { stopR.current = undefined; setR({ say: d.why ?? '', out: out.join('\n').trim() || undefined }); } }); };
  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); setNote('Copied.'); } catch { setNote('Your browser did not allow copying. Select the text instead.'); } };
  const keep = async () => { if (!res) return; setNote(''); try { await openCompute(uid ?? '', `${res.title}${from ? `, ${from}` : ''}`, [noteCell(`${res.answer}\n\n${res.why}`), noteCell(`Methods: ${res.methods}`), codeCell(res.r, 'r')], project); } catch (e: any) { setNote(e.message || 'That did not open. Try again.'); } };
  const nums = cols.flatMap((c, i) => (c.numeric ? [i] : [])), wide = ask === 'groups' && !!role?.wide, model = choice.model ? MODELS.find(m => m.id === choice.model) : undefined;
  return <div className="cx cx-host st" onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); void file(e.dataTransfer.files[0]); }}>
    <div className="st-asks" role="group" aria-label="What do you want to find out?">{ASKS.map(a => <button key={a.id} aria-pressed={ask === a.id} onClick={() => { const s = SAMPLES.find(x => x.ask === a.id)!; if (!table || SAMPLES.some(x => x.text === text)) load(s.text, a.id, s.title); else setAsk(a.id); }}><b>{a.title}</b><span>{a.line}</span></button>)}</div>
    <div className="st-body">
      <div className="st-side">
        <Textarea label="Your numbers" hint={drag ? 'Let go to add it' : 'Copy from a spreadsheet and paste, with names on the first row'} rows={table ? 6 : 9} value={text} onChange={e => load(e.target.value)} spellCheck={false} style={{ fontFamily: 'ui-monospace, Consolas, monospace', whiteSpace: 'pre', fontSize: 14 }} />
        <div className="mu-row" style={{ marginTop: 10 }}><input ref={pick} type="file" hidden accept=".csv,.tsv,.txt,.xlsx,.xlsm" onChange={e => { void file(e.target.files?.[0]); e.target.value = ''; }} /><Button icon={<Upload />} onClick={() => pick.current?.click()}>Choose a file</Button>{text && <Button variant="ghost" onClick={() => load('')}>Clear</Button>}</div>
        <p className="mu-dim" style={{ marginTop: 8, fontSize: 14 }}>{SAMPLES.some(s => s.text === text) ? <>A real example: {from}. Source: {SAMPLES.find(s => s.text === text)!.from}.</> : table ? `${from ? `${from}. ` : ''}${table.rows.length.toLocaleString()} rows and ${table.head.length} columns. They stay on this device.` : 'Your numbers stay on this device.'}</p>
        {table && role && <div className="mu-form" style={{ marginTop: 18 }}>
          {ask === 'groups' && <>
            <Select label="How is it laid out?" value={wide ? 'wide' : 'long'} onChange={v => change(v === 'wide' ? { wide: nums, paired: false } : { wide: undefined })} options={{ long: 'One column says which group', wide: 'Each group has its own column' }} />
            {wide ? <><fieldset className="st-set"><legend>Groups to compare</legend>{nums.map(i => <label key={i}><input type="checkbox" checked={role.wide!.includes(i)} onChange={() => change({ wide: role.wide!.includes(i) ? role.wide!.filter(x => x !== i) : [...role.wide!, i].sort((a, b) => a - b) })} />{table.head[i]}</label>)}</fieldset><label className="st-tick"><input type="checkbox" checked={!!role.paired} onChange={e => change({ paired: e.target.checked })} />Each row is one subject, measured every time</label></>
              : <><Pick label="Measurements" t={table} value={role.value} only={nums} onChange={value => change({ value })} /><Pick label="Which group" t={table} value={role.group} onChange={group => change({ group })} /><Pick label="A second factor (optional)" t={table} value={role.group2} none="None" onChange={group2 => change({ group2, subject: undefined })} />{role.group2 === undefined && <Pick label="Same subject measured each time? (optional)" t={table} value={role.subject} none="No, they are separate" onChange={subject => change({ subject })} />}</>}
            {role.group2 === undefined && <Select label="Compare by" value={choice.way ?? 'auto'} onChange={v => setChoice({ ...choice, way: v as Choice['way'] })} options={{ auto: 'Whatever suits the data', means: 'Means', ranks: 'Ranks, for lopsided data' }} />}
            {role.group2 === undefined && role.subject === undefined && !role.paired && choice.way !== 'ranks' && <label className="st-tick"><input type="checkbox" checked={!!choice.equal} onChange={e => setChoice({ ...choice, equal: e.target.checked })} />My plan assumed groups spread equally</label>}</>}
          {ask === 'curve' && <><Pick label="Across (X)" t={table} value={role.x} only={nums} onChange={x => change({ x })} /><Pick label="Up (Y)" t={table} value={role.y} only={nums} onChange={y => change({ y })} /><Pick label="A separate curve for each (optional)" t={table} value={role.set} none="One curve for everything" onChange={set => change({ set })} />
            <label className="block"><span style={{ display: 'block', marginBottom: 6, fontWeight: 600 }}>Curve</span><select className="pj-input st-pick" value={choice.model ?? ''} onChange={e => setChoice({ ...choice, model: e.target.value || undefined, fix: undefined })}><option value="">The one that fits best</option>{Object.entries(USES).map(([k, t]) => <optgroup key={k} label={t}>{MODELS.filter(m => m.use === k).map(m => <option key={m.id} value={m.id}>{m.title}</option>)}</optgroup>)}</select></label>
            <Select label="Trust" value={choice.weigh ?? 'none'} onChange={v => setChoice({ ...choice, weigh: v as Choice['weigh'] })} options={{ none: 'Every point the same', y: 'Small values more (1/Y)', y2: 'Small values much more (1/Y²)' }} />
            {model && <details><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>Hold a number still</summary><div className="mu-form">{model.parts.map(p => <label key={`${model.id}${p.name}`}>{p.name}<input className="cx-field cx-long" inputMode="decimal" placeholder="Let the data decide" onBlur={e => { const v = e.target.value.trim(), n = Number(v), fix = { ...choice.fix }; if (v && Number.isFinite(n)) fix[p.name] = n; else delete fix[p.name]; setChoice({ ...choice, fix: Object.keys(fix).length ? fix : undefined }); }} /></label>)}</div></details>}</>}
          {ask === 'survival' && <><Pick label="Time" t={table} value={role.time} only={nums} onChange={time => change({ time })} /><Pick label="Did it happen?" t={table} value={role.event} onChange={event => change({ event, happened: undefined })} />{role.event !== undefined && <Select label="It happened when this says" value={role.happened ?? ''} onChange={happened => change({ happened })} options={Object.fromEntries(cols[role.event].kinds.slice(0, 12).map(k => [k, k]))} placeholder="Choose" />}<Pick label="Compare groups (optional)" t={table} value={role.group} none="Everyone together" onChange={group => change({ group })} />
            <fieldset className="st-set"><legend>What might change the rate? (optional)</legend>{table.head.map((h, i) => (i === role.time || i === role.event || (!cols[i].numeric && cols[i].kinds.length > 12) ? null : <label key={i}><input type="checkbox" checked={!!role.factors?.includes(i)} onChange={() => change({ factors: role.factors?.includes(i) ? role.factors.filter(x => x !== i) : [...(role.factors ?? []), i] })} />{h}</label>))}</fieldset></>}
          {ask === 'together' && <><Pick label="First measurement" t={table} value={role.x} only={nums} onChange={x => change({ x })} /><Pick label="Second measurement" t={table} value={role.y} only={nums} onChange={y => change({ y })} /><Select label="Compare by" value={choice.way === 'ranks' ? 'ranks' : 'means'} onChange={v => setChoice({ ...choice, way: v as Choice['way'] })} options={{ means: 'A straight line', ranks: 'Ranks' }} /></>}
          {ask === 'counts' && <><Pick label="Groups" t={table} value={role.a} onChange={a => change({ a })} /><Pick label="Answers" t={table} value={role.b} onChange={b => change({ b })} /></>}
        </div>}
      </div>
      <div className="st-main" aria-busy={busy}>
        <Problem>{err}</Problem>
        {!res && !err && <div className="st-empty"><p>{busy ? 'Working it out…' : 'Pick a question above to see a real example, or paste your own numbers. The answer shows up here.'}</p></div>}
        {res && !err && <div style={{ opacity: busy ? 0.55 : 1, transition: 'opacity .15s' }}>
          <h3 className="st-answer" role="status">{res.answer}</h3><p style={{ margin: '8px 0 18px', maxWidth: '70ch' }}>{res.why}</p>
          <Figure fig={res.fig} title={res.title} svg={svg} />
          <div className="mu-row" style={{ margin: '4px 0 20px' }}><Button variant="ghost" onClick={() => svg.current && void saveFigure(svg.current, res.title, 'png').catch(e => setNote(e.message))}>Save as picture</Button><Button variant="ghost" onClick={() => svg.current && void saveFigure(svg.current, res.title, 'svg')}>Save for print (SVG)</Button></div>
          {[...res.more, ...res.left].map(m => <p key={m} style={{ margin: '0 0 8px', maxWidth: '70ch' }}>{m}</p>)}
          <h4>Does the test suit these data?</h4><ul className="mu-list">{res.checks.map(c => <li key={c.what} className="st-check"><Badge tone={c.ok ? 'good' : 'warn'}>{c.ok ? 'Fine' : 'Look'}</Badge><span><b>{c.what}.</b> {c.says}</span></li>)}</ul>
          {res.tables.map(t => <div key={t.title}><h4>{t.title}</h4><div className="cx-tab" tabIndex={0} role="group" aria-label={t.title}><table><thead><tr>{t.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{t.rows.map((row, i) => <tr key={i}>{row.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody></table></div>{t.note && <p className="mu-dim" style={{ fontSize: 14, marginTop: 6 }}>{t.note}</p>}</div>)}
          <h4>For your methods section</h4><p className="st-methods">{res.methods}</p>
          <div className="mu-row" style={{ marginTop: 12 }}><Button onClick={() => void copy(res.methods)}>Copy the sentence</Button>{uid && <Button variant="primary" onClick={() => void keep()}>Keep it in Tutto</Button>}{onLog && <Button onClick={() => { setNote(''); void onLog(`${res.answer}\n\n${res.methods}`).then(() => setNote('Added to the project’s log.'), e => setNote(e.message)); }}>Add to the project’s log</Button>}<Button loading={!!r && !r.out && !!stopR.current} onClick={() => void checkR()}>Check it in R</Button><span role="status">{note}</span></div>
          {r && <div style={{ marginTop: 14 }}>{r.say && <p role="status" className="mu-dim">{r.say}</p>}{r.out && <><p style={{ marginBottom: 8 }}>R worked from the same numbers, separately from Plajah. This is its own answer:</p><pre className="cx-text st-r" tabIndex={0}>{r.out}</pre></>}</div>}
          <details style={{ marginTop: 12 }}><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>The same analysis in R</summary><pre className="cx-text st-r" tabIndex={0}>{res.r}</pre><Button variant="ghost" onClick={() => void copy(res.r)}>Copy the code</Button></details>
        </div>}
      </div>
    </div>
  </div>;
};
export default StatsDesk;
