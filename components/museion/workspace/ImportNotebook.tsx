// Bring a Jupyter or Matlab notebook into the project as a Compute document.
import React, { useRef, useState } from 'react';
import { Button } from '../../ui';
import type { Project } from '../../../services/museion/client';
import { sha256Hex } from '../../../services/museion/ledger';
import { Problem } from '../research/parts';
import { openCompute } from './tools';

export const ImportNotebook: React.FC<{ p: Project['project']; uid: string; act: (what: string, b: object) => Promise<unknown> }> = ({ p, uid, act }) => {
  const pick = useRef<HTMLInputElement>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [got, setGot] = useState<{ made: import('../../../services/compute/importNotebook').Imported; sha: string; name: string } | null>(null);
  const read = async (f?: File) => { if (!f) return; setErr(''); setGot(null); setBusy(true); try { if (f.size > 40_000_000) throw new Error('This file is over 40 MB. Clear its saved results in Jupyter, then try again.'); const { importNotebook } = await import('../../../services/compute/importNotebook'); setGot({ made: importNotebook(f.name, await f.text()), sha: await sha256Hex(await f.arrayBuffer()), name: f.name }); } catch (e: any) { setErr(e.message); } setBusy(false); };
  const open = async () => { if (!got) return; setBusy(true); setErr(''); try { await act('imports', { name: got.name, sha256: got.sha }); await openCompute(uid, got.made.title, got.made.cells, { id: p.id, title: p.title }); setGot(null); } catch (e: any) { setErr(e.message); } setBusy(false); };
  return <div className="mu-line" style={{ flexWrap: 'wrap' }}><div style={{ minWidth: 0 }}><b>Bring in a notebook</b><p className="mu-dim">From Jupyter (.ipynb) or Matlab (.m), as a Compute document.</p></div><Button loading={busy && !got} onClick={() => pick.current?.click()}>Choose a file</Button><input ref={pick} type="file" accept=".ipynb,.m" hidden aria-label="Notebook file" onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }} />
    {got && <div className="mu-box" style={{ flexBasis: '100%', marginTop: 12 }}><b>{got.made.title}</b><p>{got.made.cells.length} cells. {got.made.runs ? `${got.made.runs} will run here.` : ''}</p>{got.made.notes.map(n => <p key={n} className="mu-dim">{n}</p>)}<p className="mu-dim">Keep your original file. Its fingerprint goes on the project’s record, not the file.</p><div className="mu-row" style={{ marginTop: 10 }}><Button variant="primary" loading={busy} onClick={open}>Open it</Button><Button variant="ghost" onClick={() => setGot(null)}>Cancel</Button></div></div>}<Problem>{err}</Problem></div>;
};
