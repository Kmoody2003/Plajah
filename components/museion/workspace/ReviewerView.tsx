// What a journal's reviewer sees through a private link. Read-only, and no account needed.
import React, { useEffect, useState } from 'react';
import { AI_DID, AI_END } from '../../../services/museion/aiwork';
import { ExternalLink } from 'lucide-react';
import { Button } from '../../ui';
import { museionApi } from '../../../services/museion/client';
import { readingsCsv, type ReviewView } from '../../../services/museion/lab';
import { LINKS, SMOOTH, type LinkKind, type Reading } from '../../../services/museion/project';
import { FIELD } from '../../../data/museion/fields';
import { Badge, Page, Problem, safeUrl, when, whenExact } from '../research/parts';
import { Chart, num } from './Chart';
import { saveFile } from './saveFile';
import '../home/museion.css';

export const ReviewerView: React.FC<{ token: string; onBack: () => void }> = ({ token, onBack }) => {
  const [r, setR] = useState<ReviewView | null>(null), [err, setErr] = useState(''), [say, setSay] = useState('');
  useEffect(() => { museionApi.reviewing(token).then(x => setR(x.review), e => setErr(e.message)); }, [token]);
  if (!r) return <Page title="For a reviewer" lead={err ? '' : 'Loading…'} onBack={onBack}><Problem>{err}</Problem></Page>;
  const get = async (n: number) => { setErr(''); try { let all: Reading[] = [], from: number | null = 1; while (from) { const x: { readings: Reading[]; next: number | null } = await museionApi.reviewReadings(token, n, from); all = all.concat(x.readings); from = x.next; setSay(`${all.length.toLocaleString()} of ${r.sources[n].count.toLocaleString()} readings…`); } saveFile(`readings-${n + 1}.csv`, readingsCsv(all), 'text/csv'); setSay('Saved.'); } catch (e: any) { setErr(e.message); setSay(''); } };
  const gap = { marginTop: 40 };
  return <div className="mu mu-wide"><Page title={r.title} lead={r.question} onBack={onBack}>
    <div className="mu-row" style={{ marginBottom: 20 }}><Badge>{FIELD[r.discipline]?.label ?? 'Other'}</Badge><Badge tone="info">{r.named ? r.people.join(', ') : 'Names hidden for review'}</Badge><Badge>Open until {when(r.until)}</Badge></div>
    <h2>Research plan</h2>{!r.plans.length && <p className="mu-dim">No plan was fixed.</p>}
    {[...r.plans].reverse().map(x => <div key={x.v} className="mu-box" style={{ marginTop: 12 }}><div className="mu-row"><b>Version {x.v}, {whenExact(x.at)}</b><Badge tone={x.beforeData ? 'good' : 'warn'}>{x.beforeData ? 'Fixed before any data arrived' : 'Fixed after data had arrived'}</Badge></div><dl style={{ margin: '12px 0 0', display: 'grid', gap: 10 }}>{([['Expected', x.expected], ['Wrong if', x.wrongIf], ['Method', x.method], ['Why it changed', x.why]] as const).filter(y => y[1]).map(([k, v]) => <div key={k}><dt style={{ fontWeight: 700 }}>{k}</dt><dd style={{ margin: 0, whiteSpace: 'pre-wrap', maxWidth: '72ch' }}>{v}</dd></div>)}</dl></div>)}
    {r.protocols.length > 0 && <><h2 style={gap}>Protocols</h2>{r.protocols.map((x, i) => <details key={i} className="mu-line" style={{ display: 'block' }}><summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>{x.title}, version {x.v}</summary><ol style={{ listStyle: 'decimal', paddingLeft: 24 }}>{x.steps.map((s, j) => <li key={j}>{s}</li>)}</ol></details>)}</>}
    <h2 style={gap}>Readings</h2>{!r.sources.length && <p className="mu-dim">None yet.</p>}{r.sources.map((s, i) => <div key={i} className="mu-line"><div><b>{s.name}</b><p className="mu-dim">{s.count.toLocaleString()} readings{s.unit ? ` in ${s.unit}` : ''}, {s.kind === 'HAND' ? 'typed in' : s.kind === 'FEED' ? 'from a public feed' : 'sent by an instrument'}{s.late ? `, ${s.late.toLocaleString()} arrived more than an hour late` : ''}</p></div>{s.count > 0 && <Button onClick={() => get(i)}>Download</Button>}</div>)}<p role="status" className="mu-dim">{say}</p><Problem>{err}</Problem>
    <h2 style={gap}>Figures</h2>{!r.figures.length && <p className="mu-dim">None yet.</p>}{r.figures.map(f => <div key={f.id} className="mu-box" style={{ marginTop: 12 }}><h3>{f.title}</h3><Chart points={f.result.points} unit={f.unit} label={f.title} /><p className="mu-dim">Average {num(f.result.mean)} {f.unit}, SD {num(f.result.sd)}, {f.result.used.toLocaleString()} readings used, {f.result.dropped} left out. {SMOOTH[f.recipe.smooth]}.</p>{f.note && <p>{f.note}</p>}</div>)}
    {r.ai.length > 0 && <><h2 style={gap}>AI used in this work</h2>{r.ai.map((w, i) => <div key={i} className="mu-line"><div><b>{w.tool}</b><p className="mu-dim">{w.did.map(d => AI_DID[d][0]).join(', ')}{w.where ? ` · ${w.where}` : ''}</p><p className="mu-dim">{w.end ? `Checked by a person: ${AI_END[w.end][0].toLowerCase()}. ${w.how}` : 'Not checked by a person yet'}</p></div></div>)}</>}
    {r.notes.length > 0 && <><h2 style={gap}>Decisions along the way</h2>{r.notes.map((n, i) => <div key={i} className="mu-line"><div><p style={{ whiteSpace: 'pre-wrap' }}>{n.text}</p><p className="mu-dim">{whenExact(n.at)}</p></div></div>)}</>}
    {r.links.length > 0 && <><h2 style={gap}>Links</h2>{r.links.map((l, i) => <div key={i} className="mu-line"><div><b>{l.label}</b><p className="mu-dim">{LINKS[l.kind as LinkKind]}</p></div><Button as="a" variant="ghost" href={safeUrl(l.url)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>Open</Button></div>)}</>}
    <p className="mu-dim" style={{ ...gap, maxWidth: '66ch' }}>Dates come from Plajah’s sealed record, which has {r.entries} {r.entries === 1 ? 'entry' : 'entries'} for this project. The team can’t backdate or change them.</p>
  </Page></div>;
};
export default ReviewerView;
