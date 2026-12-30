// Who did what, for good. Credit stays when someone leaves, everyone can take their own copy, and nobody can delete a line.
import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Textarea } from '../../ui';
import { museionApi, type Project } from '../../../services/museion/client';
import { PARTS, didText, type Claim, type Part } from '../../../services/museion/credit';
import { ROLES, type Batch } from '../../../services/museion/project';
import type { PublicProof } from '../../../services/ledger/publicProof';
import { Badge, Problem, Select, when } from '../research/parts';
import { OsfPeople } from './ImportOsf';

type P = Project['project'];
const save = (name: string, bytes: Uint8Array) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); };
/** A button that works for a while, says what it is doing, and reports trouble beside itself. */
const Work: React.FC<{ label: string; go: (say: (s: string) => void) => Promise<void>; primary?: boolean }> = ({ label, go, primary }) => {
  const [say, setSay] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <div><Button icon={<Download />} variant={primary ? 'primary' : 'secondary'} loading={busy} onClick={async () => { setErr(''); setBusy(true); try { await go(setSay); } catch (e: any) { setErr(e?.message || 'That did not work. Try again.'); setSay(''); } setBusy(false); }}>{label}</Button><p role="status" className="mu-dim" style={{ marginTop: say ? 8 : 0 }}>{say}</p><Problem>{err}</Problem></div>;
};
export const MyRecordButton: React.FC<{ id: string; label?: string }> = ({ id, label = 'Get my credit record' }) => <Work label={label} go={async say => {
  say('Gathering your work…'); const { record } = await museionApi.mine(id), { creditPack } = await import('../../../services/museion/pack'), f = await creditPack(record, museionApi.epoch); save(f.name, f.bytes);
  const dated = record.work.filter(w => w.proof?.state === 'CONFIRMED').length; say(`Saved. ${record.work.length} pieces of work, ${dated} dated in Bitcoin so far.${dated < record.work.length ? ' Get a fresh copy tomorrow for the rest.' : ''}`);
}} />;
/** Everything in the project as one file, for a download or an archive. */
export async function gatherPack(p: P, say: (s: string) => void, licence?: string): Promise<{ name: string; bytes: Uint8Array }> {
  const sources: Array<{ source: P['sources'][number]; batches: Batch[] }> = []; let n = 0;
  for (const s of p.sources) { const all: Batch[] = []; for (let before: number | undefined = undefined; ;) { const got = await museionApi.batches(p.id, s.id, { before }); all.unshift(...got.batches); if (!got.batches.length || got.batches[0].seq <= 1) break; before = got.batches[0].seq; say(`Gathering readings from ${s.name}, ${all.length.toLocaleString()} of ${s.batches.toLocaleString()} sets…`); } sources.push({ source: s, batches: all }); }
  const proofs: PublicProof[] = []; for (let i = 0; i < p.ledger.length; i += 8) { say(`Gathering proofs, ${i} of ${p.ledger.length}…`); for (const r of await Promise.all(p.ledger.slice(i, i + 8).map(e => museionApi.proof(e.hash)))) if (r.proof) proofs.push(r.proof); }
  let osf: string | undefined; if (p.origin && p.role) { say('Gathering what came from OSF…'); const got: string[] = []; for (let i = 0; i < p.origin.pieces.length; i++) { const { text } = await museionApi.piece(p.id, i); if (text !== null) got.push(text); } if (got.length === p.origin.pieces.length) osf = got.join(''); }
  const { projectPack } = await import('../../../services/museion/pack'), f = await projectPack({ project: p, sources, proofs, at: Date.now(), osf, licence }, async k => { say(`Gathering timestamps, ${++n}…`); return museionApi.epoch(k); }); return f;
}
export const ProjectExport: React.FC<{ p: P }> = ({ p }) => <Work label="Download the project" go={async say => { const f = await gatherPack(p, say); save(f.name, f.bytes); say('Saved. Open record.html inside it first.'); }} />;

const ClaimLine: React.FC<{ c: Claim; mine: boolean; can: boolean; go: (agree: boolean, why?: string) => Promise<unknown>; me?: string }> = ({ c, mine, can, go, me }) => {
  const [no, setNo] = useState(false), [err, setErr] = useState(''), latest = new Map(c.says.map(s => [s.who, s])), run = (a: boolean, why?: string) => { setErr(''); go(a, why).then(() => setNo(false), e => setErr(e.message)); }, said = me ? latest.get(me)?.agree : undefined;
  return <div style={{ margin: '10px 0 0', paddingLeft: 14, borderLeft: '2px solid var(--pj-border)' }}><b>{PARTS[c.part][0]}</b><p style={{ margin: '2px 0' }}>{c.note}</p>
    {[...latest.values()].map(s => <p key={s.who} className="mu-dim" style={{ fontSize: 14 }}>{s.name} {s.agree ? 'agrees' : `disagrees: ${s.why}`}</p>)}
    {can && !mine && !no && <div className="mu-row" style={{ marginTop: 6 }}>{said !== true && <Button variant="ghost" onClick={() => run(true)} aria-label={`Agree with ${c.name} about ${PARTS[c.part][0]}`}>I agree</Button>}{said !== false && <Button variant="ghost" onClick={() => setNo(true)}>I disagree</Button>}</div>}
    {no && <form className="mu-form" onSubmit={e => { e.preventDefault(); run(false, String(new FormData(e.currentTarget).get('why'))); }}><Textarea name="why" label="Why?" hint="Their words stay on the record, and so do yours." rows={2} required minLength={5} maxLength={500} /><div className="mu-row"><Button type="submit">Add this</Button><Button variant="ghost" onClick={() => setNo(false)}>Cancel</Button></div></form>}<Problem>{err}</Problem></div>;
};
export const Contributors: React.FC<{ p: P; onChange: (p: P) => void }> = ({ p, onChange }) => {
  const me = p.members.find(m => m.me)?.who, [part, setPart] = useState<string>(''), [err, setErr] = useState(''), used = new Set(p.claims?.filter(c => c.who === me).map(c => c.part)), left = Object.fromEntries((Object.keys(PARTS) as Part[]).filter(k => !used.has(k)).map(k => [k, `${PARTS[k][0]}: ${PARTS[k][1].toLowerCase()}`]));
  return <section style={{ marginTop: 44 }}><h2>Everyone who worked on this</h2><p className="mu-dim" style={{ margin: '10px 0', maxWidth: '66ch' }}>Credit stays here for good. Leaving or being removed ends access to the project, never the credit, and no lead or institution can delete it.</p>
    {p.people.map(c => <div key={c.who} style={{ borderTop: '1px solid var(--pj-border)', padding: '16px 0' }}><div className="mu-row" style={{ justifyContent: 'space-between' }}><h3>{c.name}{c.who === me ? ' (you)' : ''}</h3>{!c.here && <Badge>Left {when(c.to!)}</Badge>}</div>
      <p className="mu-dim">{ROLES[c.role]}, from {when(c.from)}{c.at ? `, at ${c.at.join(' and ')}` : ''}{c.orcid && <>. ORCID <a href={`https://orcid.org/${c.orcid}`} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{c.orcid}</a></>}</p>{c.did.length > 0 && <p style={{ marginTop: 4 }}>{didText(c.did).replace(/^./, x => x.toUpperCase())}</p>}
      {c.claims.map(k => <ClaimLine key={k.id} c={k} me={me} mine={k.who === me} can={!!me} go={(agree, why) => museionApi.sayOnClaim(p.id, k.id, { agree, why }).then(r => onChange(r.project))} />)}</div>)}
    {p.origin && <OsfPeople p={p} />}
    {me && <div className="mu-split" style={{ marginTop: 24 }}><section style={{ flex: '3 1 360px', minWidth: 0 }}><h3>Say what you did</h3><p className="mu-dim" style={{ margin: '6px 0 12px' }}>These are the roles most journals ask for. Your team can agree or answer.</p>
      <form className="mu-form" onSubmit={async e => { e.preventDefault(); const f = e.currentTarget, note = String(new FormData(f).get('note')); setErr(''); if (!part) return setErr('Choose your part first.'); try { const r = await museionApi.claim(p.id, { part, note }); f.reset(); setPart(''); if (r.project) onChange(r.project); } catch (x: any) { setErr(x.message); } }}><Select label="Your part" value={part} onChange={setPart} options={left} placeholder="Choose one" /><Textarea name="note" label="What you did, in your words" rows={2} required minLength={3} maxLength={500} /><Problem>{err}</Problem><div><Button type="submit">Add it</Button></div></form></section>
      <section style={{ flex: '2 1 260px', minWidth: 0 }}><h3>Your own copy</h3><p className="mu-dim" style={{ margin: '6px 0 12px' }}>Everything you did here, with proof that works without Plajah. You can still get it after you leave.</p><MyRecordButton id={p.id} /></section></div>}
  </section>;
};
export const PastProjects: React.FC = () => {
  const [list, setList] = useState<{ id: string; title: string; until: number }[]>([]); useEffect(() => { let on = true; museionApi.pastProjects().then(r => on && setList(r.projects), () => {}); return () => { on = false; }; }, []);
  return list.length ? <section style={{ marginTop: 40 }}><h2>Projects you left</h2><p className="mu-dim" style={{ margin: '8px 0' }}>What you did there is still yours.</p>{list.map(x => <PastLine key={x.id} x={x} />)}</section> : null;
};
const PastLine: React.FC<{ x: { id: string; title: string; until: number } }> = ({ x }) => {
  const [part, setPart] = useState(''), [open, setOpen] = useState(false), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  return <div style={{ borderTop: '1px solid var(--pj-border)', padding: '14px 0' }}><div className="mu-line" style={{ border: 0, padding: 0 }}><div><h3>{x.title}</h3><p className="mu-dim">You left {when(x.until)}</p></div><div className="mu-row"><MyRecordButton id={x.id} />{!open && <Button variant="ghost" onClick={() => setOpen(true)}>Say what you did</Button>}</div></div>
    {open && <form className="mu-form" style={{ marginTop: 12, maxWidth: 560 }} onSubmit={async e => { e.preventDefault(); const f = e.currentTarget, note = String(new FormData(f).get('note')); setErr(''); setMsg(''); if (!part) return setErr('Choose your part first.'); try { await museionApi.claim(x.id, { part, note }); f.reset(); setPart(''); setMsg('Added to the project’s record.'); } catch (z: any) { setErr(z.message); } }}><Select label="Your part" value={part} onChange={setPart} options={Object.fromEntries(Object.entries(PARTS).map(([k, v]) => [k, v[0]]))} placeholder="Choose one" /><Textarea name="note" label="What you did, in your words" rows={2} required minLength={3} maxLength={500} /><Problem>{err}</Problem><div className="mu-row"><Button type="submit">Add it</Button><span role="status">{msg}</span></div></form>}</div>;
};
