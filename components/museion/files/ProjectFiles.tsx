// A project's files. Choosing one shows it first; keeping it saves it in your Drive and lists it here.
import React, { useMemo, useRef, useState } from 'react';
import { ExternalLink, FolderOpen } from 'lucide-react';
import { Button } from '../../ui';
import type { Project } from '../../../services/museion/client';
import { LINKS } from '../../../services/museion/project';
import { Problem, safeUrl, when } from '../research/parts';
import { FileWindow, type Looking } from './FileView';

type P = Project['project'];
const sent = (url: string) => { try { const u = new URL(url), m = /^\/d\/([\w-]{8,})$/.exec(u.pathname); return m && (u.origin === location.origin || /(^|\.)plajah\.com$/.test(u.hostname)) ? m[1] : null; } catch { return null; } };
/** A Drive link's own file. A folder, or a link with a password, opens in Drive instead. */
async function fromDrive(token: string): Promise<Blob> {
  const ask = async (path: string) => { const r = await fetch(`/api/drive/public/${encodeURIComponent(token)}${path}`), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.code === 'password_required' ? 'This link has a password. Use Open to go to it.' : j.error || 'This file could not be opened.'); return j; };
  const { root } = await ask(''); if (root.kind !== 'file') throw new Error('This link is a folder. Use Open to go to it.'); if (root.size > 60_000_000) throw new Error('This file is over 60 MB. Use Open to go to it.'); const { url } = await ask(`/files/${root.id}/download?inline=1`), r = await fetch(url); if (!r.ok) throw new Error('This file could not be opened.'); return new Blob([await r.arrayBuffer()], { type: root.mime || '' });
}
export const LinkLine: React.FC<{ l: P['links'][number] }> = ({ l }) => {
  const [look, setLook] = useState<Looking | null>(null), token = sent(l.url);
  return <div className="mu-line"><div style={{ minWidth: 0 }}><b style={{ overflowWrap: 'anywhere' }}>{l.label}</b><p className="mu-dim">{LINKS[l.kind]} · {l.by}, {when(l.at)}</p></div><div className="mu-row">{token && <Button onClick={() => setLook({ name: l.label, get: () => fromDrive(token) })} aria-label={`Look at ${l.label}`}>Look</Button>}<Button as="a" variant="ghost" href={safeUrl(l.url)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />} aria-label={`Open ${l.label}`}>Open</Button></div>{look && <FileWindow file={look} onClose={() => setLook(null)} />}</div>;
};
export const AddFile: React.FC<{ p: P; act: (what: string, b: object) => Promise<unknown> }> = ({ p, act }) => {
  const pick = useRef<HTMLInputElement>(null), [file, setFile] = useState<File | null>(null), [err, setErr] = useState(''), [say, setSay] = useState(''), [over, setOver] = useState(false), stop = useRef<AbortController | null>(null), look = useMemo<Looking | null>(() => file && { name: file.name, get: async () => file }, [file]);
  const close = () => { stop.current?.abort(); stop.current = null; setFile(null); setSay(''); setErr(''); };
  const keep = async () => { if (!file) return; const c = (stop.current = new AbortController()); setErr(''); setSay('Saving…');
    try { const [{ createDriveApi, shareLinkUrl }, { auth }] = await Promise.all([import('../../../services/drive/client'), import('../../../services/backendService')]), d = createDriveApi({ getToken: async () => (await auth?.currentUser?.getIdToken()) ?? null }), item = await d.upload({ kind: 'u' }, file, null, n => setSay(`Saving, ${Math.round((n / Math.max(1, file.size)) * 100)}%`), c.signal), link = (await d.share!(undefined, item.id, { type: 'link' })).find(s => s.type === 'link'); if (!link) throw new Error('It is in your Drive, but no link could be made. Share it from Drive and link it here.'); await act('links', { kind: 'DATA', label: file.name.length < 2 ? `File ${file.name}` : file.name.slice(0, 200), url: shareLinkUrl(link.id) }); close(); }
    catch (e: any) { if (!c.signal.aborted) { setErr(e.message); setSay(''); } } };
  return <div className="mu-box" style={{ margin: '14px 0', outline: over ? '2px dashed var(--pj-cyan)' : undefined }} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); setErr(''); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); }}>
    <div className="mu-row" style={{ justifyContent: 'space-between' }}><div style={{ flex: '1 1 240px' }}><b>Files</b><p className="mu-dim">Drop one here to look inside: PDF, spreadsheet, picture, notebook, 3D model, DNA and more.</p></div><input ref={pick} type="file" hidden onChange={e => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} /><Button icon={<FolderOpen />} onClick={() => pick.current?.click()}>Choose a file</Button></div>
    {look && <FileWindow file={look} onClose={close}><Button variant="primary" loading={!!say} onClick={() => void keep()}>Keep it in this project</Button><span className="mu-dim" role="status" style={{ flex: '1 1 260px' }}>{say || `It is saved in your Drive. ${p.visibility === 'PUBLIC' ? 'This project is public, so anyone can open it.' : 'Anyone with its link can open it.'}`}</span><Problem>{err}</Problem></FileWindow>}
  </div>;
};
