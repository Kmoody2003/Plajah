// Looks inside a file without downloading an app: pictures, PDFs, Word, spreadsheets, text and code, sound, video,
// notebooks, 3D models and DNA. The bytes are read in the browser.
import React, { useEffect, useState } from 'react';
import { Button } from '../../ui';
import { FilePreviewBody, previewKind } from '../../files/TransferFilePreview';
import { ToolWindow } from '../../tela/tools/ToolWindow';
import { SEQUENCE_FILE } from '../../../services/museion/sequence';
import { MODEL_FILE } from './ModelView';
import { saveFile } from '../workspace/saveFile';
import './files.css';

const ModelView = React.lazy(() => import('./ModelView')), Sequences = React.lazy(() => import('./SequenceView').then(m => ({ default: m.SequenceView }))), Compute = React.lazy(() => import('../../tela/compute/TelaCompute'));
const BOOK = /\.(ipynb|m)$/i, WORDS = /\.(r|rmd|qmd|jl|tex|bib|ris|do|sas|sps|dat|asc|nb|toml|f90|f|go|rs|stan|cls|sty|fountain|geojson|pdb|cif|mol|sdf|gcode|scad|kml|gpx)$/i;
export const LOOK_MOST = 60_000_000;
/** Whether there is anything to show. A name is all it needs, so a list can hide the button. */
export const canLook = (name: string, mime = '') => SEQUENCE_FILE.test(name) || MODEL_FILE.test(name) || BOOK.test(name) || WORDS.test(name) || previewKind(name, mime) !== 'none';

export const FileView: React.FC<{ name: string; blob: Blob }> = ({ name, blob }) => {
  const [url, setUrl] = useState(''), [err, setErr] = useState(''), [seqs, setSeqs] = useState<import('../../../services/museion/sequence').Sequence[] | null>(null), [book, setBook] = useState<import('../../../types').TelaComputeDevice | null>(null), dna = SEQUENCE_FILE.test(name), nb = BOOK.test(name), model = MODEL_FILE.test(name);
  useEffect(() => { let on = true; setErr(''); if (dna) void import('../../../services/museion/sequence').then(m => m.readSequences({ name, size: blob.size, arrayBuffer: () => blob.arrayBuffer() })).then(s => on && setSeqs(s), e => on && setErr(e.message)); else if (nb) void Promise.all([import('../../../services/compute/importNotebook'), import('../../../services/compute/block'), blob.text()]).then(([a, b, t]) => { const i = a.importNotebook(name, t); if (on) setBook(b.makeCompute('look', i.cells, i.title)); }).catch(e => on && setErr(e.message));
    else if (!model) { const u = URL.createObjectURL(blob); setUrl(u); return () => { on = false; URL.revokeObjectURL(u); }; } return () => { on = false; }; }, [name, blob, dna, nb, model]);
  if (err) return <p className="bad" role="alert">{err}</p>;
  if (dna) return seqs ? <div className="mu"><Sequences list={seqs} name={name} /></div> : <p>Opening…</p>;
  if (nb) return book ? <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden' }}><Compute device={book} readOnly bare onChange={() => {}} /></div> : <p>Opening…</p>;
  if (model) return <ModelView name={name} blob={blob} />;
  // The shared reader goes by the ending, so code and data files it has no name for are shown as text.
  return url ? <FilePreviewBody file={{ fileId: name, name: WORDS.test(name) ? `${name}.txt` : name, size: blob.size, mime: WORDS.test(name) ? 'text/plain' : blob.type }} url={url} /> : null;
};
export interface Looking { name: string; get: () => Promise<Blob> }
export const FileWindow: React.FC<{ file: Looking; onClose: () => void; children?: React.ReactNode }> = ({ file, onClose, children }) => {
  const [blob, setBlob] = useState<Blob | null>(null), [err, setErr] = useState('');
  useEffect(() => { let on = true; setBlob(null); setErr(''); file.get().then(b => { if (!on) return; if (b.size > LOOK_MOST && !/^(video|audio)\//.test(b.type)) setErr('This file is over 60 MB, which is too large to show here.'); setBlob(b); }, e => on && setErr(e?.message || 'This file could not be opened.')); return () => { on = false; }; }, [file]);
  return <ToolWindow title={file.name} wide onClose={onClose}><div className="fv"><div className="mu mu-row" style={{ marginBottom: 12 }}>{blob && <Button variant="ghost" onClick={() => saveFile(file.name.split('/').pop()!, blob, blob.type)}>Download</Button>}{children}</div><div className="fv-in">{err ? <p className="bad" role="alert">{err}</p> : blob ? <FileView name={file.name} blob={blob} /> : <p role="status">Opening…</p>}</div></div></ToolWindow>;
};
