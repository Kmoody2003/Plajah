// Integrity Desk: four checks a researcher, reviewer or reader can run in a minute. References are looked up in
// public registries; statistics, data and file fingerprints are worked out in this browser and never uploaded.
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileUp, Play, Search, ShieldCheck } from 'lucide-react';
import { Button, Input, Surface, Textarea } from '../../ui';
import { checkReferences, splitReferences, type RefResult, type RefStatus } from '../../../services/museion/refCheck';
import { checkStatistics, grim, type StatResult } from '../../../services/museion/statCheck';
import { parseTable, tableFromRows, type Column, type DataReport } from '../../../services/museion/dataCheck';
import { sha256Hex } from '../../../services/museion/ledger';
import { museionApi, type Seal } from '../../../services/museion/client';
import { Badge, muted, Page, Problem, Select, Tabs, when, whenExact, type Tone } from './parts';

export type DeskTab = 'references' | 'statistics' | 'data' | 'seal';
const TABS: readonly (readonly [DeskTab, string])[] = [['references', 'References'], ['statistics', 'Statistics'], ['data', 'Raw data'], ['seal', 'Seal a file']];

/** Text of a paper (PDF, Word, plain text), read in the browser. */
async function readPaper(file: File): Promise<string> {
  if (/\.(bib|txt|md|ris)$/i.test(file.name)) return file.text();
  const { extractDocument } = await import('../../../services/documentImport');
  return (await extractDocument(file)).plainText;
}
const FilePick: React.FC<{ accept?: string; onFile: (f: File) => void; children: React.ReactNode; loading?: boolean; disabled?: boolean }> = ({ accept, onFile, children, loading, disabled }) => {
  const ref = useRef<HTMLInputElement>(null);
  return <>
    <input ref={ref} type="file" accept={accept} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    <Button icon={<FileUp />} loading={loading} disabled={disabled} onClick={() => ref.current?.click()}>{children}</Button>
  </>;
};
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' };
const list: React.CSSProperties = { listStyle: 'none', margin: '20px 0 0', padding: 0, display: 'grid', gap: 10 };

// ── References ───────────────────────────────────────────────────────────────
const REF: Record<RefStatus, [string, Tone]> = {
  found: ['Found', 'good'], 'details-differ': ['Details differ', 'warn'], 'wrong-paper': ['DOI is for another work', 'bad'],
  'doi-unregistered': ['DOI not registered', 'bad'], 'not-found': ['Not found', 'warn'], unchecked: ['Not checked', 'quiet'],
};
const NOTICE = { retraction: 'Retracted', withdrawal: 'Withdrawn', concern: 'Expression of concern', correction: 'Corrected' } as const;
const needsLook = (r: RefResult) => r.status !== 'found' || r.notices.some(n => n.kind !== 'correction');

const References: React.FC<{ initial?: string }> = ({ initial = '' }) => {
  const [text, setText] = useState(initial), [results, setResults] = useState<(RefResult | null)[]>([]), [running, setRunning] = useState(false);
  const [reading, setReading] = useState(false), [err, setErr] = useState(''), [all, setAll] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const run = async (from = text) => {
    const refs = splitReferences(from).slice(0, 300);
    if (!refs.length) return setErr('Paste at least one reference first.');
    stop.current?.abort();
    const ctl = (stop.current = new AbortController());
    setErr(''); setRunning(true); setResults(refs.map(() => null));
    try { await checkReferences(refs, (i, r) => setResults(p => p.map((x, k) => (k === i ? r : x))), { signal: ctl.signal }); }
    catch { if (!ctl.signal.aborted) setErr('The check stopped early. Try again.'); }
    if (stop.current === ctl) setRunning(false);
  };
  const open = async (f: File) => {
    setReading(true); setErr('');
    try { const t = splitReferences(await readPaper(f)).join('\n\n'); setText(t); if (!t) setErr('No reference list was found in that file. Paste it instead.'); } catch (e: any) { setErr(e?.message || 'That file could not be read.'); }
    setReading(false);
  };
  const done = results.filter((r): r is RefResult => !!r), look = done.filter(needsLook);
  const retracted = done.filter(r => r.notices.some(n => n.kind === 'retraction' || n.kind === 'withdrawal')).length;
  return <Surface>
    <Textarea label="Reference list" rows={8} value={text} onChange={e => setText(e.target.value)} placeholder="Paste references, one per line, numbered, or as BibTeX" hint="Each reference is looked up in Crossref and DataCite, including Retraction Watch records." />
    <div style={{ ...row, marginTop: 14 }}>
      <Button variant="primary" icon={<Search />} loading={running} onClick={() => run()}>Check references</Button>
      <FilePick accept=".pdf,.docx,.txt,.bib,.md" onFile={open} loading={reading}>Read from a paper</FilePick>
    </div>
    <Problem>{err}</Problem>
    {!!results.length && <>
      <div aria-live="polite" style={{ ...row, marginTop: 24, justifyContent: 'space-between' }}>
        <p className="type-title-md" style={{ margin: 0 }}>{running ? `Checked ${done.length} of ${results.length}` : look.length ? `${look.length} of ${done.length} need a look${retracted ? `, ${retracted} retracted` : ''}` : `All ${done.length} found, none retracted`}</p>
        {done.length > look.length && !!look.length && <Button size="sm" variant="ghost" onClick={() => setAll(a => !a)}>{all ? 'Show only those' : 'Show every reference'}</Button>}
      </div>
      <ol style={list}>{results.map((r, i) => r && (all || needsLook(r) || !look.length) && (
        <li key={i}><Surface level={2} padded={false} style={{ padding: 16 }}>
          <div style={{ ...row, marginBottom: 8 }}>
            <span className="type-label-md" style={muted}>{i + 1}</span>
            <Badge tone={REF[r.status][1]}>{REF[r.status][0]}</Badge>
            {r.notices.filter((n, k, a) => a.findIndex(x => x.kind === n.kind) === k).map(n => <Badge key={n.kind} tone={n.kind === 'correction' ? 'info' : 'bad'}>{NOTICE[n.kind]}{n.date ? ` ${n.date.slice(0, 4)}` : ''}</Badge>)}
          </div>
          <p className="type-body-md" style={{ margin: 0, overflowWrap: 'anywhere' }}>{r.raw}</p>
          {r.status !== 'found' && <p className="type-body-sm" style={{ ...muted, margin: '6px 0 0' }}>{r.note}</p>}
          {r.record && <a className="type-body-sm" href={`https://doi.org/${r.record.doi}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--text-primary)', display: 'inline-block', marginTop: 8, overflowWrap: 'anywhere' }}>{r.record.title}{r.record.year ? ` (${r.record.year})` : ''} <ExternalLink size={12} style={{ display: 'inline' }} /></a>}
          {r.record?.abstract && <details className="type-body-sm" style={{ ...muted, marginTop: 6 }}><summary style={{ cursor: 'pointer' }}>Abstract, to check it says what is claimed</summary><p style={{ margin: '6px 0 0' }}>{r.record.abstract}</p></details>}
        </Surface></li>
      ))}</ol>
    </>}
  </Surface>;
};

// ── Statistics ───────────────────────────────────────────────────────────────
const STAT: Record<StatResult['verdict'], [string, Tone]> = { consistent: ['Adds up', 'good'], 'one-tailed': ['Adds up if one-tailed', 'info'], inconsistent: ['Does not add up', 'warn'], 'changes-conclusion': ['Does not add up, and crosses .05', 'bad'] };
const showP = (p: number) => (p < 0.0001 ? p.toExponential(1) : p.toFixed(4));
const Statistics: React.FC = () => {
  const [text, setText] = useState(''), [res, setRes] = useState<StatResult[] | null>(null), [err, setErr] = useState(''), [reading, setReading] = useState(false);
  const [mean, setMean] = useState(''), [n, setN] = useState(''), [items, setItems] = useState('1');
  const ready = /^\d*\.\d+$/.test(mean) && Number(n) > 0 && Number(items) > 0, g = ready ? grim(mean, Number(n), Number(items)) : null;
  const bad = res?.filter(r => r.verdict === 'inconsistent' || r.verdict === 'changes-conclusion').length ?? 0;
  return <div style={{ display: 'grid', gap: 16 }}>
    <Surface>
      <Textarea label="Results section" rows={7} value={text} onChange={e => setText(e.target.value)} placeholder="t(28) = 2.20, p = .036" hint="Recalculates every p-value written with its test (t, F, r, z or χ²) and degrees of freedom." />
      <div style={{ ...row, marginTop: 14 }}>
        <Button variant="primary" icon={<Play />} onClick={() => { setErr(''); setRes(checkStatistics(text)); }}>Check statistics</Button>
        <FilePick accept=".pdf,.docx,.txt,.md" loading={reading} onFile={async f => { setReading(true); setErr(''); try { const t = await readPaper(f); setText(t); setRes(checkStatistics(t)); } catch (e: any) { setErr(e?.message || 'That file could not be read.'); } setReading(false); }}>Read from a paper</FilePick>
      </div>
      <Problem>{err}</Problem>
      {res && <div aria-live="polite">
        <p className="type-title-md" style={{ margin: '24px 0 0' }}>{!res.length ? 'No complete test results found' : bad ? `${bad} of ${res.length} do not add up` : `All ${res.length} add up`}</p>
        {!res.length && <p className="type-body-md" style={muted}>A result needs its test value, degrees of freedom and p-value together, like F(2, 45) = 4.00, p = .025.</p>}
        <ul style={list}>{res.map((r, i) => <li key={i}><Surface level={2} padded={false} style={{ padding: 16, display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
          <span className="type-body-md" style={{ overflowWrap: 'anywhere' }}>{r.raw}{r.verdict !== 'consistent' && <span className="type-body-sm" style={{ ...muted, display: 'block' }}>Recalculated: p = {showP(r.computed)}</span>}</span>
          <Badge tone={STAT[r.verdict][1]}>{STAT[r.verdict][0]}</Badge>
        </Surface></li>)}</ul>
        {!!bad && <p className="type-body-sm" style={{ ...muted, marginTop: 14 }}>Most mismatches are typing or rounding slips. Corrected degrees of freedom and adjusted p-values can also cause one.</p>}
      </div>}
    </Surface>
    <Surface>
      <h2 className="type-title-md" style={{ margin: 0 }}>Is this average possible?</h2>
      <p className="type-body-md" style={{ ...muted, margin: '6px 0 16px' }}>For whole-number answers, such as a 1 to 7 scale, only some averages can happen.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <Input label="Reported mean" inputMode="decimal" placeholder="5.19" value={mean} onChange={e => setMean(e.target.value.trim())} />
        <Input label="People" inputMode="numeric" placeholder="28" value={n} onChange={e => setN(e.target.value)} />
        <Input label="Questions averaged" inputMode="numeric" value={items} onChange={e => setItems(e.target.value)} />
      </div>
      {g && <p aria-live="polite" className="type-body-md" style={{ margin: '16px 0 0' }}>{!g.testable ? 'With this many people, every average at this precision is possible, so this can\'t tell you anything.' : g.possible ? 'Yes, this average is possible.' : `No. The closest possible averages are ${g.nearest[0].toFixed(3)} and ${g.nearest[1].toFixed(3)}.`}</p>}
    </Surface>
  </div>;
};

// ── Raw data ─────────────────────────────────────────────────────────────────
const RawData: React.FC = () => {
  const [text, setText] = useState(''), [cols, setCols] = useState<Column[] | null>(null), [name, setName] = useState('');
  const [progress, setProgress] = useState<number | null>(null), [report, setReport] = useState<DataReport | null>(null), [err, setErr] = useState('');
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  const reset = () => { worker.current?.terminate(); worker.current = null; setProgress(null); setReport(null); setErr(''); };
  const open = async (f: File) => {
    reset(); setText(''); setCols(null); setName(f.name);
    try {
      let c: Column[];
      if (/\.(xlsx|xls|ods)$/i.test(f.name)) {
        const X = await import('xlsx');
        const wb = X.read(await f.arrayBuffer(), { type: 'array' });
        c = tableFromRows((X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }) as unknown[][]).map(r => r.map(v => String(v ?? ''))));
      } else c = parseTable(await f.text());
      if (!c.length) setErr('No number columns were found. The first sheet needs one measurement per row.');
      else setCols(c);
    } catch { setErr('That file could not be read. Save it as CSV and try again.'); }
  };
  const run = () => {
    const c = cols ?? parseTable(text);
    if (!c.length) { reset(); return setErr('Paste a table or choose a file first.'); }
    reset(); setProgress(0);
    const w = (worker.current = new Worker(new URL('../../../services/museion/dataCheck.worker.ts', import.meta.url), { type: 'module' }));
    w.onmessage = e => {
      if (e.data.progress !== undefined) return setProgress(e.data.progress);
      if (e.data.report) setReport(e.data.report); else setErr('The check failed on this table. Try fewer columns.');
      setProgress(null); w.terminate();
    };
    w.onerror = () => { setErr('The check could not start in this browser.'); setProgress(null); w.terminate(); };
    w.postMessage({ cols: c.slice(0, 40).map(x => ({ ...x, values: x.values.slice(0, 20_000), rows: x.rows.slice(0, 20_000) })) });
  };
  return <Surface>
    <Textarea label="Data table" rows={8} value={text} onChange={e => { setText(e.target.value); setCols(null); setName(''); }} placeholder={'subject,control,treated\n1,52.41,61.20'} hint="Paste from a spreadsheet or choose a file. It is checked in this browser and never uploaded." />
    <div style={{ ...row, marginTop: 14 }}>
      <Button variant="primary" icon={<Play />} loading={progress !== null} onClick={run}>Check data</Button>
      <FilePick accept=".csv,.tsv,.txt,.xlsx,.xls,.ods" onFile={open}>Choose a file</FilePick>
      {name && <span className="type-body-sm" style={muted}>{name}{cols ? `, ${cols.length} number columns` : ''}</span>}
    </div>
    <Problem>{err}</Problem>
    {progress !== null && <div role="progressbar" aria-label="Checking" aria-valuenow={Math.round(progress * 100)} style={{ height: 6, borderRadius: 9, background: 'var(--pj-glass-3)', marginTop: 18, overflow: 'hidden' }}><div style={{ height: '100%', width: `${progress * 100}%`, background: 'var(--pj-grad-brand)' }} /></div>}
    {report && <div aria-live="polite">
      <p className="type-title-md" style={{ margin: '24px 0 4px' }}>{report.findings.length ? `${report.findings.length} pattern${report.findings.length > 1 ? 's' : ''} to ask about` : 'None of these patterns were found'}</p>
      <p className="type-body-md" style={{ ...muted, margin: 0 }}>{report.findings.length ? 'A pattern is a question for the author, not proof of anything. Each one lists ordinary reasons it can happen.' : 'That does not prove the data is genuine. Data that was sorted, filtered or adjusted can hide a pattern.'}</p>
      <ul style={list}>{report.findings.map((f, i) => <li key={i}><Surface level={2} padded={false} style={{ padding: 18 }}>
        <Badge tone={f.strength === 'strong' ? 'bad' : 'warn'}>{f.strength === 'strong' ? 'Very unlikely by chance' : 'Worth a look'}</Badge>
        <h3 className="type-title-md" style={{ margin: '10px 0 4px' }}>{f.title}</h3>
        <p className="type-body-md" style={{ margin: 0 }}>{f.detail}{f.rows ? ` Data rows ${f.rows[0]} to ${f.rows[1]}.` : ''}</p>
        <p className="type-body-sm" style={{ ...muted, margin: '10px 0 0' }}>Ordinary reasons: {f.innocent}</p>
      </Surface></li>)}</ul>
      <details className="type-body-sm" style={{ ...muted, marginTop: 16 }}><summary style={{ cursor: 'pointer' }}>What was checked</summary>
        <p style={{ margin: '8px 0' }}>{report.seedsTried.toLocaleString()} common starting numbers in {report.generators.length} random generators from Python and R, copied columns, repeated blocks, and last digits.</p>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{report.columns.map((c, i) => <li key={i}>{c.name}, {c.n} values: {c.note}</li>)}</ul>
      </details>
    </div>}
  </Surface>;
};

// ── Seals ────────────────────────────────────────────────────────────────────
const SEAL_KINDS = { DATA: 'Raw data', PLAN: 'Study plan', CODE: 'Code', PAPER: 'Manuscript' };
const SealFile: React.FC<{ signedIn: boolean }> = ({ signedIn }) => {
  const [file, setFile] = useState<{ name: string; size: number; hash: string } | null>(null), [kind, setKind] = useState('DATA'), [label, setLabel] = useState('');
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [found, setFound] = useState<Pick<Seal, 'at' | 'name' | 'kind'>[] | null>(null), [mine, setMine] = useState<Seal[]>([]), [saved, setSaved] = useState<Seal | null>(null);
  useEffect(() => { if (signedIn) museionApi.seals().then(r => setMine(r.seals)).catch(() => setErr('Your earlier seals could not be loaded.')); }, [signedIn]);
  const open = async (f: File) => {
    setErr(''); setSaved(null); setFound(null); setFile(null);
    if (f.size > 1.5e9) return setErr('Files over 1.5 GB are too large to fingerprint here. Zip a smaller part.');
    setBusy('read');
    try {
      const hash = await sha256Hex(await f.arrayBuffer());
      setFile({ name: f.name, size: f.size, hash }); setLabel(f.name);
      setFound((await museionApi.verifySeal(hash)).seals);
    } catch (e: any) { setErr(e?.message || 'That file could not be read.'); }
    setBusy('');
  };
  const seal = async () => {
    if (!file) return;
    setBusy('seal'); setErr('');
    try { const { seal: s } = await museionApi.seal({ sha256: file.hash, bytes: file.size, label: label || file.name, kind: kind as Seal['kind'] }); setSaved(s); setMine(m => [s, ...m.filter(x => x.sha256 !== s.sha256)]); setFound([s]); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  return <div style={{ display: 'grid', gap: 16 }}>
    <Surface>
      <h2 className="type-title-md" style={{ margin: 0 }}>Show that a file existed, unchanged, on a date</h2>
      <p className="type-body-md" style={{ ...muted, margin: '6px 0 16px', maxWidth: 620 }}>Seal raw data the day you collect it, or a study plan before you start. The file stays on your computer. Museion keeps only its fingerprint and the time. If anyone questions your work later, choose the same file here to show the date.</p>
      <FilePick onFile={open} loading={busy === 'read'}>Choose a file</FilePick>
      {file && <div style={{ marginTop: 18, display: 'grid', gap: 14 }}>
        <p className="type-body-md" style={{ margin: 0 }}>{file.name}<code className="type-body-sm" style={{ ...muted, display: 'block', overflowWrap: 'anywhere' }}>{file.hash}</code></p>
        {found && (found.length ? found.map((s, i) => <p key={i} style={{ margin: 0 }}><Badge tone="good">Sealed {whenExact(s.at)} by {s.name}</Badge></p>) : <p className="type-body-md" style={{ ...muted, margin: 0 }}>This exact file has not been sealed. Even one changed character gives a different fingerprint.</p>)}
        {!saved && !mine.some(m => m.sha256 === file.hash) && (signedIn ? <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <Input label="Your private label" value={label} maxLength={200} onChange={e => setLabel(e.target.value)} />
            <Select label="What it is" value={kind} onChange={setKind} options={SEAL_KINDS} />
          </div>
          <div><Button variant="primary" icon={<ShieldCheck />} loading={busy === 'seal'} onClick={seal}>Seal it</Button></div>
        </> : <p className="type-body-md" style={{ margin: 0 }}>Sign in to seal this file.</p>)}
      </div>}
      <Problem>{err}</Problem>
    </Surface>
    {!!mine.length && <Surface>
      <h2 className="type-title-md" style={{ margin: 0 }}>Your seals</h2>
      <ul style={list}>{mine.map(s => <li key={s.sha256} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}><span className="type-body-md" style={{ overflowWrap: 'anywhere' }}>{s.label}<span className="type-body-sm" style={{ ...muted, display: 'block' }}>{SEAL_KINDS[s.kind]}, {when(s.at)}</span></span><Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(s.sha256)}>Copy fingerprint</Button></li>)}</ul>
    </Surface>}
  </div>;
};

const IntegrityDesk: React.FC<{ onBack: () => void; signedIn: boolean; initialTab?: DeskTab; initialReferences?: string }> = ({ onBack, signedIn, initialTab = 'references', initialReferences }) => {
  const [tab, setTab] = useState<DeskTab>(initialTab);
  return <Page title="Integrity Desk" lead="Check a paper before you publish it, review it or rely on it." onBack={onBack}>
    <Tabs<DeskTab> items={TABS} value={tab} onChange={setTab} label="Checks" />
    {/* Kept mounted so switching tabs never loses a running check. */}
    <div hidden={tab !== 'references'}><References initial={initialReferences} /></div>
    <div hidden={tab !== 'statistics'}><Statistics /></div>
    <div hidden={tab !== 'data'}><RawData /></div>
    <div hidden={tab !== 'seal'}><SealFile signedIn={signedIn} /></div>
  </Page>;
};
export default IntegrityDesk;
