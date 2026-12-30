// Moving a project here from the Open Science Framework, and what came with it.
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import { museionApi, osfFetch, type Project } from '../../../services/museion/client';
import { copyFiles, eventText, fromPieces, osfId, readOsf, sizeText, toPieces, type OsfCopy, type OsfPerson } from '../../../services/museion/osf';
import { sha256Hex } from '../../../services/museion/ledger';
import { FIELDS } from '../../../data/museion/fields';
import { Badge, Problem, Select, Tabs, safeUrl, when } from '../research/parts';
import { FileWindow, LOOK_MOST, canLook, type Looking } from '../files/FileView';

type P = Project['project'];
const NAMES = Object.fromEntries(FIELDS.map(f => [f.id, f.label])) as Record<string, string>;
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
const KeyField: React.FC<{ value: string; onChange: (v: string) => void; why: string }> = ({ value, onChange, why }) => <div><Input label="OSF key" hint={why} type="password" autoComplete="off" spellCheck={false} value={value} onChange={e => onChange(e.target.value)} />
  <p className="mu-dim" style={{ marginTop: 6 }}>Make one at <a href="https://osf.io/settings/tokens" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>osf.io/settings/tokens</a> with “osf.full_read” only. It goes from this browser to OSF, never to Plajah, and is forgotten when you leave this page.</p></div>;

export const ImportOsf: React.FC<{ onMade: (p: Project) => void; onClose: () => void }> = ({ onMade, onClose }) => {
  const [link, setLink] = useState(''), [key, setKey] = useState(''), [askKey, setAskKey] = useState(false), [err, setErr] = useState(''), [say, setSay] = useState(''), [got, setGot] = useState<OsfCopy | null>(null), [field, setField] = useState(''), [saving, setSaving] = useState(false), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const read = async () => {
    const id = osfId(link); setErr(''); if (!id) return setErr('Paste the address of an OSF project, such as osf.io/ezcuj.');
    const c = (stop.current = new AbortController()); setSay('Opening the project…');
    try { setGot(await readOsf(id, { key, fetch: key.trim() ? undefined : osfFetch, signal: c.signal, say: setSay })); } catch (e: any) { if (!c.signal.aborted) { setErr(e.message); if (e.needsKey) setAskKey(true); } } setSay('');
  };
  const bring = async (f: { title?: unknown; question?: unknown }) => {
    if (!got) return; setErr(''); if (!field) return setErr('Choose a field.'); setSaving(true);
    try {
      const pieces = toPieces(got), { parts, files, wikis, events, notes, about: _a, tags: _t, ...head } = got; setSay('Making its fingerprint…'); const prints = await Promise.all(pieces.map(x => sha256Hex(x)));
      const made = await museionApi.bringIn({ title: f.title, question: f.question, discipline: field, origin: { ...head, notes: notes.slice(0, 40).map(n => n.slice(0, 400)), pieces: prints, count: { parts: parts.length, files: files.length, bytes: files.reduce((n, x) => n + x.size, 0), wikis: wikis.length, events: events.length } } });
      let missed = 0; for (const [n, text] of pieces.entries()) { setSay(`Saving ${n + 1} of ${pieces.length}…`); for (let i = 0; ; i++) { try { await museionApi.sendPiece(made.project.id, n, text); break; } catch { if (i === 3) { missed++; break; } await new Promise(z => setTimeout(z, 700 * (i + 1))); } } }
      if (missed) { setErr('The project and its people are saved, but some pages and lists are not. Open it from your projects, and bring it in again if you need them.'); setSay(''); setSaving(false); return; }
      onMade(made);
    } catch (e: any) { setErr(e.message); setSay(''); setSaving(false); }
  };
  if (!got) return <form className="mu-box mu-form" style={{ marginBottom: 20 }} onSubmit={e => { e.preventDefault(); void read(); }}>
    <div><h3>Bring in a project from OSF</h3><p className="mu-dim" style={{ marginTop: 6 }}>Its people, wiki, file list, history and registered plans come with it. Nothing on OSF changes.</p></div>
    <Input label="OSF address" placeholder="osf.io/ezcuj" value={link} onChange={e => setLink(e.target.value)} required autoFocus />
    {askKey ? <KeyField value={key} onChange={setKey} why="OSF asks for one to read private or large projects" /> : <div><Button variant="ghost" onClick={() => setAskKey(true)}>It’s private or large</Button></div>}
    <p role="status" className="mu-dim">{say}</p><Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={!!say}>Look at it</Button><Button variant="ghost" onClick={() => { if (say) { stop.current?.abort(); setSay(''); } else onClose(); }}>{say ? 'Stop' : 'Cancel'}</Button></div></form>;
  const cited = got.people.filter(p => p.cited), bytes = got.files.reduce((n, x) => n + x.size, 0), about = got.about.replace(/\s+/g, ' ').trim(), short = about.slice(0, 600), end = Math.max(short.lastIndexOf('. '), short.lastIndexOf('? ')), first = about.length <= 600 ? about : end > 80 ? short.slice(0, end + 1) : short.slice(0, short.lastIndexOf(' '));
  return <form className="mu-box mu-form" style={{ marginBottom: 20 }} onSubmit={e => { e.preventDefault(); void bring(Object.fromEntries(new FormData(e.currentTarget))); }}>
    <div><h3>{got.title}</h3><p style={{ marginTop: 6 }}>{[many(got.people.length, 'person', 'people'), got.parts.length > 1 && many(got.parts.length - 1, 'component'), `${many(got.files.length, 'file')}${bytes ? ` (${sizeText(bytes)})` : ''}`, got.wikis.length > 0 && many(got.wikis.length, 'wiki page'), many(got.events.length, 'history entry', 'history entries'), got.plans.length > 0 && many(got.plans.length, 'registered plan')].filter(Boolean).join(', ')}.</p>
      <p className="mu-dim" style={{ marginTop: 6 }}>{cited.slice(0, 8).map(p => p.name).join(', ')}{cited.length > 8 ? ` and ${cited.length - 8} more` : ''}</p></div>
    {got.notes.length > 0 && <div><b>What could not come</b>{got.notes.slice(0, 6).map(n => <p key={n} className="mu-dim">{n}</p>)}{got.notes.length > 6 && <p className="mu-dim">And {got.notes.length - 6} more, listed in the project.</p>}</div>}
    <Input name="title" label="Name" defaultValue={got.title} required minLength={4} maxLength={200} /><Textarea name="question" label="What do you want to find out?" defaultValue={first} hint="From the OSF description, which comes in full" rows={3} required minLength={10} maxLength={600} /><Select label="Field" value={field} onChange={setField} options={NAMES} placeholder="Choose a field" />
    <p className="mu-dim">It starts private, even if it was public on OSF. Files stay on OSF until you copy them, which you can do next.</p>
    <p role="status" className="mu-dim">{say}</p><Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={saving}>Bring it in</Button>{!saving && <Button variant="ghost" onClick={() => setGot(null)}>Back</Button>}</div></form>;
};

const Copying: React.FC<{ p: P; copy: OsfCopy; act: (what: string, b: object) => Promise<unknown> }> = ({ p, copy, act }) => {
  const o = p.origin!, [key, setKey] = useState(''), [say, setSay] = useState(''), [err, setErr] = useState(''), [missed, setMissed] = useState<{ path: string; why: string }[]>([]), stop = useRef<AbortController | null>(null), total = copy.files.reduce((n, x) => n + x.size, 0);
  useEffect(() => () => stop.current?.abort(), []); if (!copy.files.length) return null;
  const go = async () => {
    setErr(''); setMissed([]); if (!o.public && !key.trim()) return setErr('This project is private on OSF, so its files need your OSF key.'); const c = (stop.current = new AbortController()); setSay('Checking your Drive…');
    try {
      const [{ createDriveApi }, { auth }] = await Promise.all([import('../../../services/drive/client'), import('../../../services/backendService')]), d = createDriveApi({ getToken: async () => (await auth?.currentUser?.getIdToken()) ?? null });
      const r = await copyFiles(copy, { room: async () => { const u = await d.usage(); return u.allowance - u.liveBytes - u.trashBytes - u.reservedBytes; }, folder: async (n, parent) => (await d.createFolder(undefined, n, parent)).id, put: (f, parent, s) => d.upload({ kind: 'u' }, f, parent, () => {}, s) }, { key: key.trim() || undefined, fetch: key.trim() ? undefined : osfFetch, signal: c.signal, say: setSay, hash: b => sha256Hex(b) });
      setMissed(r.missed); await act('copied', { files: r.files, bytes: r.bytes, missed: r.missed.length }); setSay(`${many(r.files, 'file')} copied and matched to OSF’s fingerprints.`);
    } catch (e: any) { setSay(c.signal.aborted ? 'Stopped. Files already copied are in your Drive.' : ''); if (!c.signal.aborted) setErr(e.message); } stop.current = null;
  };
  return <div style={{ margin: '16px 0' }}>{o.copied && <p style={{ marginBottom: 8 }}>{o.copied.by} copied {many(o.copied.files, 'file')} on {when(o.copied.at)}{o.copied.missed ? `. ${many(o.copied.missed, 'file')} could not be copied` : ''}.</p>}
    {!o.public && <div className="mu-form" style={{ marginBottom: 12 }}><KeyField value={key} onChange={setKey} why="Needed because the project is private on OSF" /></div>}
    <div className="mu-row"><Button variant={o.copied ? 'ghost' : 'secondary'} loading={!!stop.current && !!say} onClick={() => void go()}>{o.copied ? 'Copy them again' : `Copy the files to my Drive (${sizeText(total)})`}</Button>{stop.current && say && <Button variant="ghost" onClick={() => stop.current?.abort()}>Stop</Button>}</div>
    <p role="status" className="mu-dim" style={{ marginTop: 8 }}>{say}</p><Problem>{err}</Problem>{missed.length > 0 && <><b>Not copied</b>{missed.slice(0, 50).map(m => <p key={m.path} className="mu-dim" style={{ overflowWrap: 'anywhere' }}>{m.path}: {m.why}</p>)}</>}</div>;
};
type View = 'files' | 'wiki' | 'history';
/** Everything that came with the project. The team reads the full copy; others see only where it is from. */
export const FromOsf: React.FC<{ p: P; can: boolean; act: (what: string, b: object) => Promise<unknown> }> = ({ p, can, act }) => {
  const o = p.origin!, [copy, setCopy] = useState<OsfCopy | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [view, setView] = useState<View>('files'), [find, setFind] = useState(''), [max, setMax] = useState(50), [look, setLook] = useState<Looking | null>(null);
  const open = async () => { setBusy(true); setErr(''); try { const got: string[] = []; for (let i = 0; i < o.pieces.length; i += 4) got.push(...await Promise.all(o.pieces.slice(i, i + 4).map(async (h, k) => { const { text } = await museionApi.piece(p.id, i + k); if (text === null) throw new Error('Part of this copy was never saved. Bring the project in again to get all of it.'); if ((await sha256Hex(text)) !== h) throw new Error('This copy no longer matches its fingerprint.'); return text; }))); setCopy(fromPieces(got)); } catch (e: any) { setErr(e.message); } setBusy(false); };
  const names = new Map(copy?.parts.map(x => [x.id, x.title])), q = find.trim().toLowerCase(), has = (...s: (string | undefined)[]) => !q || s.some(x => x?.toLowerCase().includes(q)), files = copy?.files.filter(f => has(f.path, names.get(f.part))) ?? [], events = [...(copy?.events ?? [])].reverse().filter(e => has(e.who, eventText(e), names.get(e.part))), wikis = copy?.wikis.filter(w => has(w.name, w.text)) ?? [], length = { files: files.length, wiki: wikis.length, history: events.length }[view], from = (id: string) => (copy && copy.parts.length > 1 ? `${names.get(id) ?? 'A component'} · ` : '');
  return <section style={{ margin: '40px 0 0' }}>{look && <FileWindow file={look} onClose={() => setLook(null)} />}<h2>From OSF</h2><p style={{ margin: '10px 0' }}>Brought in by {o.by} on {when(o.at)}. On OSF since {when(o.created)}{o.license ? `, licence ${o.license}` : ''}.</p>
    <div className="mu-row">{o.checked ? <Badge tone="good">People and title checked with OSF</Badge> : <Badge>As read by {o.by}</Badge>}<Button as="a" variant="ghost" href={safeUrl(o.url)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>See it on OSF</Button></div>
    {o.plans.length > 0 && <><h3 style={{ marginTop: 18 }}>Plans registered on OSF</h3>{o.plans.map(x => <div className="mu-line" key={x.id}><div><b>{x.title}</b><p className="mu-dim">Registered {when(x.at)}, as OSF records it</p></div><Button as="a" variant="ghost" href={`https://osf.io/${x.id}/`} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />} aria-label={`Open ${x.title} on OSF`}>Open</Button></div>)}</>}
    {can && !copy && <Button style={{ marginTop: 12 }} loading={busy} onClick={() => void open()}>Show files, wiki and history</Button>}<Problem>{err}</Problem>
    {copy && <>{copy.about && <p style={{ margin: '14px 0', whiteSpace: 'pre-wrap', maxWidth: '68ch' }}>{copy.about}</p>}{can && <Copying p={p} copy={copy} act={act} />}<div style={{ marginTop: 16 }}><Tabs<View> label="From OSF" items={[['files', `Files (${copy.files.length.toLocaleString()})`], ['wiki', `Wiki (${copy.wikis.length})`], ['history', `History (${copy.events.length.toLocaleString()})`]] as const} value={view} onChange={v => { setView(v); setMax(50); }} /></div>
      <Input label="Find" type="search" value={find} onChange={e => { setFind(e.target.value); setMax(50); }} />
      <div role="tabpanel" style={{ marginTop: 8 }}>{length === 0 && <p className="mu-dim" style={{ marginTop: 12 }}>{q ? 'Nothing matches.' : 'There were none.'}</p>}
        {view === 'files' && files.slice(0, max).map((f, i) => <div className="mu-line" key={i}><div style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{f.path}</b><p className="mu-dim">{from(f.part)}{sizeText(f.size)}, {when(f.at)}</p></div><div className="mu-row">{o.public && f.get && canLook(f.path) && f.size < LOOK_MOST && <Button aria-label={`Look at ${f.path}`} onClick={() => setLook({ name: f.path, get: async () => { const r = await osfFetch(f.get!); if (!r.ok) throw new Error('OSF did not send this file. Try again in a minute.'); return r.blob(); } })}>Look</Button>}{safeUrl(f.page) && <Button as="a" variant="ghost" href={safeUrl(f.page)} target="_blank" rel="noopener noreferrer" aria-label={`Open ${f.path} on OSF`}>Open</Button>}</div></div>)}
        {view === 'wiki' && wikis.slice(0, max).map((w, i) => <details key={i} style={{ borderTop: '1px solid var(--pj-border)', padding: '12px 0' }}><summary style={{ cursor: 'pointer', minHeight: 32 }}><b>{w.name}</b> <span className="mu-dim">{from(w.part)}{when(w.at)}</span></summary><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 10, maxWidth: '68ch' }}>{w.text}</p></details>)}
        {view === 'history' && events.slice(0, max).map((e, i) => <div className="mu-line" key={i}><div style={{ minWidth: 0 }}><span style={{ overflowWrap: 'anywhere' }}><b>{e.who}</b> {eventText(e)}</span><p className="mu-dim">{from(e.part)}{when(e.at)}, as OSF records it</p></div></div>)}
        {length > max && <Button style={{ marginTop: 12 }} variant="ghost" onClick={() => setMax(max + 200)}>Show more</Button>}</div></>}
  </section>;
};
/** People OSF listed. Someone with the same proven ORCID iD here is joined up with their earlier credit. */
export const OsfPeople: React.FC<{ p: P }> = ({ p }) => {
  const o = p.origin!, [all, setAll] = useState(false), here = (x: OsfPerson) => (x.orcid ? p.people.find(c => c.orcid === x.orcid) : undefined), list = all ? o.people : o.people.slice(0, 30);
  return <div style={{ marginTop: 32 }}><h3>Credited on OSF</h3><p className="mu-dim" style={{ margin: '8px 0', maxWidth: '66ch' }}>{o.checked ? 'OSF listed these people when the project moved here.' : `These are the people ${o.by} read from OSF.`} They stay on this project for good. Anyone who joins and proves the same ORCID iD is matched to their name.</p>
    {list.map((x, i) => { const c = here(x); return <div className="mu-line" key={x.id ?? i}><div><b>{x.name}</b><p className="mu-dim">{x.cited ? 'In the citation' : 'Contributor'}{x.orcid && <>. ORCID <a href={`https://orcid.org/${x.orcid}`} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{x.orcid}</a></>}</p></div>{c && <Badge tone="good">Here as {c.name}</Badge>}</div>; })}
    {!all && o.people.length > 30 && <Button variant="ghost" style={{ marginTop: 10 }} onClick={() => setAll(true)}>Show all {o.people.length}</Button>}</div>;
};
