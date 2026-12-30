// Getting the work out: a private link for a reviewer, a DOI from Zenodo, and telling people about it on Plajah.
import React, { useState } from 'react';
import { BookOpen, Clapperboard, ExternalLink, Mail, Mic, Newspaper, PenLine } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import { museionApi, type Project } from '../../../services/museion/client';
import { sha256Hex } from '../../../services/museion/ledger';
import { f as num } from '../../../services/stats/guide';
import { LICENCES, sendToZenodo, type Draft } from '../../../services/museion/zenodo';
import { LINKS } from '../../../services/museion/project';
import { Problem, Select, safeUrl, when } from '../research/parts';
import { gatherPack } from './Credit';

type P = Project['project']; type Act = (what: string, b: object) => Promise<P>;
const fire = (name: string, detail?: object) => window.dispatchEvent(new CustomEvent(name, { detail }));
export interface Told { title: string; question: string; lines?: string[] }
const block = (type: 'TEXT' | 'HEADING', content: string, i: number) => ({ id: `mu${Date.now().toString(36)}${i}`, type, content });
/** Every way to tell people about research on Plajah. With a project, its title and findings go along. */
export const TELL: { id: string; title: string; line: string; Icon: typeof Mail; go: (t?: Told) => void }[] = [
  { id: 'article', title: 'Write an article', line: 'For the Newsstand and your followers', Icon: PenLine, go: t => fire('plajah:openArticleEditor', { article: t ? { title: t.title, subtitle: t.question, tags: ['research'], blocks: [block('TEXT', t.question, 0), ...(t.lines?.length ? [block('HEADING', 'What we found', 1), ...t.lines.map((l, i) => block('TEXT', l, i + 2))] : [])] } : null }) },
  { id: 'newsletter', title: 'Start a newsletter', line: 'A regular letter to people who follow your work', Icon: Mail, go: t => fire('plajah:openPublicationStudio', { tier: 'pro', start: { kind: 'newsletter', name: t?.title ?? '' } }) },
  { id: 'magazine', title: 'Make a magazine', line: 'Numbered issues, on screen and in print', Icon: Newspaper, go: t => fire('plajah:openPublicationStudio', { tier: 'pro', start: { kind: 'magazine', name: t?.title ?? '' } }) },
  { id: 'journal', title: 'Run a journal', line: 'Volumes, issues, editors and a masthead', Icon: BookOpen, go: t => fire('plajah:openPublicationStudio', { tier: 'pro', start: { kind: 'journal', name: t?.title ?? '' } }) },
  { id: 'podcast', title: 'Record a podcast', line: 'Talk about your research, alone or with guests', Icon: Mic, go: t => fire('plajah:open-podcast-studio', { title: t?.title }) },
  { id: 'video', title: 'Edit a video', line: 'Cut a talk, an experiment or an explainer', Icon: Clapperboard, go: () => fire('plajah:open-experience', { slug: 'fabula' }) },
];
export const TellPeople: React.FC<{ told?: Told }> = ({ told }) => <div className="mu-doors">{TELL.map(({ id, title, line, Icon, go }) => <button key={id} className="mu-box" onClick={() => go(told)}><Icon aria-hidden size={20} /><b>{title}</b><span className="mu-dim">{line}</span></button>)}</div>;

const Reviewer: React.FC<{ p: P; act: Act }> = ({ p, act }) => {
  const [url, setUrl] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [names, setNames] = useState(false), [links, setLinks] = useState<string[]>([]), [note, setNote] = useState(''), live = p.reviewer;
  const make = async (f: any) => { setErr(''); setBusy(true); try { const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/[+/=]/g, 'x'); await act('reviewer', { hash: await sha256Hex(secret), names, links, days: f.days, hide: String(f.hide ?? '').split(',').map(x => x.trim()).filter(Boolean) }); setUrl(`${location.origin}/?view=museion#review=${p.id}.${secret}`); } catch (e: any) { setErr(e.message); } setBusy(false); };
  return <section><h2>A link for a reviewer</h2><p className="mu-dim" style={{ margin: '8px 0 14px', maxWidth: '66ch' }}>Give a journal one private link to your plan, protocols, readings and figures. Reviewers can look and download, but not change anything. By default it hides your team’s names.</p>
    {live && !url && <div className="mu-line"><div><b>A link is open until {when(live.until)}</b><p className="mu-dim">{live.names ? 'It shows your names.' : 'It hides your names.'} It can’t be shown again. Making a new one ends the old one.</p></div><Button onClick={() => act('reviewer', { stop: true }).catch(e => setErr(e.message))}>End it</Button></div>}
    {url ? <div className="mu-box mu-form"><b>Copy this now. It is shown once.</b><code className="mu-code">{url}</code><div className="mu-row"><Button variant="primary" onClick={() => navigator.clipboard?.writeText(url).then(() => setNote('Copied.'), () => setNote('Select the link and copy it.'))}>Copy the link</Button><Button as="a" variant="ghost" href={url} target="_blank" rel="noopener">See what they see</Button><Button variant="ghost" onClick={() => setUrl('')}>Done</Button><span role="status">{note}</span></div>{!live?.names && <p className="mu-dim">Look through it once yourself. It hides names we know, email addresses and ORCID iDs, but a place or a grant number in your own words can still give you away.{p.visibility === 'PUBLIC' ? ' This project is also public with your names on it, so a reviewer who searches could find it.' : ''}</p>}</div>
      : <form className="mu-form" style={{ maxWidth: 640 }} onSubmit={e => { e.preventDefault(); void make(Object.fromEntries(new FormData(e.currentTarget))); }}>
        <label className="mu-tick"><input type="checkbox" checked={!names} onChange={e => setNames(!e.target.checked)} />Hide who we are</label>
        {!names && <Input name="hide" label="Other words to hide (optional)" hint="Your university, town or grant, separated by commas" />}
        {p.links.length > 0 && <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ fontWeight: 600 }}>Include these links</legend>{p.links.map(l => <label key={l.id} className="mu-tick"><input type="checkbox" checked={links.includes(l.id)} onChange={() => setLinks(links.includes(l.id) ? links.filter(x => x !== l.id) : [...links, l.id])} />{l.label} ({LINKS[l.kind].toLowerCase()})</label>)}</fieldset>}
        <Input name="days" label="Days it stays open" type="number" min={1} max={365} defaultValue={90} /><Problem>{err}</Problem><div><Button type="submit" loading={busy}>{live ? 'Make a new link' : 'Make the link'}</Button></div></form>}
  </section>;
};
const Doi: React.FC<{ p: P; act: Act }> = ({ p, act }) => {
  const [open, setOpen] = useState(false), [say, setSay] = useState(''), [err, setErr] = useState(''), [got, setGot] = useState<(Draft & { practice: boolean }) | null>(null), [licence, setLicence] = useState('cc-by-4.0'), [practice, setPractice] = useState(false), [listed, setListed] = useState(false);
  const send = async (f: any) => { setErr(''); try { const file = await gatherPack(p, setSay, LICENCES[licence]), people = p.people.map(c => ({ name: c.name, orcid: c.orcid, at: c.at?.join('; ') })); setGot({ ...(await sendToZenodo({ title: p.title, about: String(f.about), people, keywords: [p.discipline, 'research data'], licence, file }, String(f.key), { practice, say: setSay })), practice }); } catch (e: any) { setErr(e.message); } setSay(''); };
  return <section style={{ marginTop: 44 }}><h2>A DOI from Zenodo</h2><p className="mu-dim" style={{ margin: '8px 0 14px', maxWidth: '66ch' }}>Zenodo is a free, public archive run by CERN. This sends it the whole project as one file and sets a DOI aside, so other papers can cite your data. It stays a draft until you publish it on Zenodo.</p>
    {got ? <div className="mu-box mu-form"><b>Draft ready: {got.doi}</b><p>Check it on Zenodo and press Publish there. After that it can’t be taken back, and the DOI starts working.</p><div className="mu-row"><Button as="a" variant="primary" href={safeUrl(got.page)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>Open the draft</Button>{!got.practice && !listed && <Button onClick={() => act('links', { kind: 'DATA', label: `${p.title}, on Zenodo`, url: `https://doi.org/${got.doi}` }).then(() => setListed(true), e => setErr(e.message))}>Add the DOI to this project</Button>}{listed && <span role="status">Added.</span>}</div><Problem>{err}</Problem></div>
      : !open ? <Button onClick={() => setOpen(true)}>Get a DOI</Button>
      : <form className="mu-form" style={{ maxWidth: 640 }} onSubmit={e => { e.preventDefault(); void send(Object.fromEntries(new FormData(e.currentTarget))); }}>
        <p>Everything in “Download the project” goes to Zenodo: the plan, lab log, tasks, samples, readings, figures, and the names of everyone who worked on it. Once published, anyone can read it.</p>
        <Textarea name="about" label="What is it?" rows={4} required defaultValue={p.question} /><Select label="How may people reuse it?" value={licence} onChange={setLicence} options={LICENCES} />
        <Input name="key" label="Your Zenodo key" type="password" autoComplete="off" required hint="On Zenodo: Settings, Applications, New token, with “deposit:write”. It is used once and not kept." />
        <label className="mu-tick"><input type="checkbox" checked={practice} onChange={e => setPractice(e.target.checked)} />Practise first on Zenodo’s test site (needs a key from sandbox.zenodo.org)</label>
        <p role="status" className="mu-dim">{say}</p><Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={!!say}>Send the draft</Button><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div></form>}
  </section>;
};
export const Share: React.FC<{ p: P; can: boolean; act: Act; children?: React.ReactNode }> = ({ p, can, act, children }) => {
  const told: Told = { title: p.title, question: p.question, lines: p.figures.map(f => `${f.title}: ${num(f.result.mean, 4)} ${p.sources.find(s => s.id === f.sourceId)?.unit ?? ''} on average, from ${f.result.used.toLocaleString()} readings.`) };
  return <>{can && <section style={{ marginBottom: 44 }}><h2>Tell people about it</h2><p className="mu-dim" style={{ margin: '8px 0 14px', maxWidth: '66ch' }}>Each one opens with this project’s name filled in. Nothing is published until you say so there.</p><TellPeople told={told} /></section>}{p.role === 'LEAD' && <Reviewer p={p} act={act} />}{can && <Doi p={p} act={act} />}{children}</>;
};
