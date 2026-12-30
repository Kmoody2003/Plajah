// The two larger jobs that open over the drafting table: putting drawings on sheets, and cutting a plan from a scan.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Plus, Trash2, X } from 'lucide-react';
import { MM_PER_UNIT, type CadModel, type CadUnit } from '../../services/cad/model';
import { bestScale, drawSheets, PAPERS, pagesToPdf, pageToSvg, scaleLabel, scalesFor, type PaperId, type SheetInfo } from '../../services/cad/sheets';
import type { CloudInfo } from '../../services/cad/cloud';
import { field, Say } from './panels';

export const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; host: Element | DocumentFragment; testid?: string }> = ({ title, onClose, children, host, testid }) => {
  const box = useRef<HTMLDivElement>(null), shut = useRef(onClose); shut.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null; box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.dv')) return; // a drawing is open on top
      if (e.key === 'Escape') { e.stopPropagation(); shut.current(); }
      if (e.key === 'Tab') { const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea')], i = all.indexOf(document.activeElement as HTMLElement); if (all.length && (e.shiftKey ? i <= 0 : i === all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); } }
    };
    window.addEventListener('keydown', key, true); return () => { window.removeEventListener('keydown', key, true); back?.focus?.(); };
  }, []);
  return createPortal(<div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-testid={testid} className="fixed inset-0 z-[220] flex flex-col outline-none" style={{ background: '#0d0c12', color: 'rgba(255,255,255,.86)', fontFamily: 'Inter, system-ui, sans-serif', colorScheme: 'dark' }}>
    <header className="flex items-center gap-3 px-4 h-14 shrink-0" style={{ background: '#15131d', borderBottom: '1px solid rgba(255,255,255,.08)' }}><h2 className="flex-1 text-[17px] font-bold text-white" style={{ fontFamily: 'Outfit, sans-serif' }}>{title}</h2><button className="cad-btn" onClick={onClose} aria-label="Close"><X size={16}/></button></header>
    {children}
  </div>, host);
};
const L: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => <label className="block mb-3 text-[12px]"><span className="block mb-1">{name}</span>{children}</label>;

export const SheetsDialog: React.FC<{ model: CadModel; imperial: boolean; saved?: string; onSave: (s: string) => void; onClose: () => void; host: Element | DocumentFragment; onFile: (name: string, data: BlobPart, type: string) => void }> = ({ model, imperial, saved, onSave, onClose, host, onFile }) => {
  const [info, setInfo] = useState<SheetInfo>(() => {
    const paper: PaperId = imperial ? 'archD' : 'a3', plain: SheetInfo = { paper, ratio: bestScale(model, paper), project: model.name.replace(/\.[^.]+$/, ''), address: '', title: 'Plan', drawnBy: (() => { try { return localStorage.getItem('plajah.cad.author') ?? ''; } catch { return ''; } })(), date: new Date().toLocaleDateString('en-CA'), number: 'A-101', north: 0, revisions: [] };
    try { const s = JSON.parse(saved ?? ''); if (PAPERS.some(p => p.id === s.paper) && s.ratio > 0 && Array.isArray(s.revisions)) return { ...plain, ...s }; } catch { /* nothing saved yet */ } return plain;
  });
  const [at, setAt] = useState(0), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), set = (x: Partial<SheetInfo>) => setInfo(i => ({ ...i, ...x }));
  const pages = useMemo(() => drawSheets(model, info), [model, info]), page = pages[Math.min(at, pages.length - 1)], big = pages.some(p => !p.fits), url = useMemo(() => URL.createObjectURL(new Blob([pageToSvg(page)], { type: 'image/svg+xml' })), [page]); useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const metric = !PAPERS.find(p => p.id === info.paper)!.imperial, scales = scalesFor(!metric), name = `${(info.project || 'Drawing').replace(/[^\w -]+/g, '').trim() || 'Drawing'} ${info.number}`.trim();
  const close = () => { onSave(JSON.stringify(info)); try { if (info.drawnBy) localStorage.setItem('plajah.cad.author', info.drawnBy); } catch { /* storage blocked */ } onClose(); };
  const pdf = async () => { setBusy(true); setProblem(''); try { onFile(`${name}.pdf`, await pagesToPdf(pages, info.project) as BlobPart, 'application/pdf'); } catch (e) { setProblem(e instanceof Error ? e.message : 'The PDF could not be made.'); } finally { setBusy(false); } };
  return <Dialog title="Sheets" onClose={close} host={host} testid="cad-sheets"><div className="flex-1 min-h-0 flex flex-col-reverse md:flex-row">
    <form className="md:w-80 shrink-0 overflow-auto p-4 max-h-[52vh] md:max-h-none" style={{ background: '#15131d' }} onSubmit={e => e.preventDefault()}>
      <L name="Paper"><select className={`${field} w-full`} data-testid="cad-sheet-paper" value={info.paper} onChange={e => { const paper = e.target.value as PaperId; set({ paper, ratio: bestScale(model, paper) }); }}>{PAPERS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></L>
      <L name="Scale"><select className={`${field} w-full`} data-testid="cad-sheet-ratio" value={info.ratio} onChange={e => set({ ratio: +e.target.value })}>{!scales.some(s => s.ratio === info.ratio) && <option value={info.ratio}>{scaleLabel(info.ratio, !metric)}</option>}{scales.map(s => <option key={s.label} value={s.ratio}>{s.label}</option>)}</select></L>
      {big && <div className="mb-3"><Say warn>The drawing is larger than this paper at that scale.</Say><button type="button" className="cad-btn" onClick={() => set({ ratio: page.suggest })}>Use {scaleLabel(page.suggest, !metric)}</button></div>}
      <L name="Building or project"><input className={`${field} w-full`} value={info.project} maxLength={120} onChange={e => set({ project: e.target.value })}/></L>
      <L name="Address"><input className={`${field} w-full`} value={info.address} maxLength={200} onChange={e => set({ address: e.target.value })}/></L>
      <L name="Drawing title"><input className={`${field} w-full`} value={info.title} maxLength={80} onChange={e => set({ title: e.target.value })}/></L>
      <div className="grid grid-cols-2 gap-2"><L name="Drawn by"><input className={`${field} w-full`} value={info.drawnBy} maxLength={80} onChange={e => set({ drawnBy: e.target.value })}/></L><L name="Date"><input type="date" className={`${field} w-full`} value={info.date} onChange={e => set({ date: e.target.value })}/></L>
        <L name="First sheet number"><input className={`${field} w-full`} value={info.number} maxLength={16} onChange={e => set({ number: e.target.value })}/></L><L name="North, degrees from up"><input type="number" className={`${field} w-full`} value={info.north} onChange={e => set({ north: +e.target.value || 0 })}/></L></div>
      <fieldset className="mb-3"><legend className="text-[12px] mb-1">Revisions</legend>{info.revisions.map((r, i) => <div key={i} className="flex gap-1 mb-1"><span className="w-6 grid place-items-center text-[12px]">{r.mark}</span><input className={`${field} flex-1`} aria-label={`What changed in revision ${r.mark}`} value={r.note} maxLength={120} onChange={e => set({ revisions: info.revisions.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })}/><button type="button" className="cad-mini" aria-label={`Remove revision ${r.mark}`} onClick={() => set({ revisions: info.revisions.filter((_, j) => j !== i) })}><Trash2 size={15}/></button></div>)}
        <button type="button" className="cad-btn" onClick={() => set({ revisions: [...info.revisions, { mark: String.fromCharCode(65 + info.revisions.length % 26), date: new Date().toLocaleDateString('en-CA'), note: '' }] })}><Plus size={14}/>Add a revision</button></fieldset>
      <button type="button" className="cad-btn cad-primary w-full justify-center" style={{ height: 40 }} disabled={busy} onClick={() => void pdf()} data-testid="cad-sheets-pdf"><Download size={15}/>{busy ? 'Making the PDF…' : pages.length > 1 ? `Download ${pages.length} sheets as PDF` : 'Download PDF'}</button>
      <button type="button" className="cad-btn w-full justify-center mt-2" onClick={() => onFile(`${name}${pages.length > 1 ? ` ${at + 1}` : ''}.svg`, pageToSvg(page), 'image/svg+xml')}><Download size={14}/>This sheet as SVG</button>
      {problem && <Say warn>{problem}</Say>}
      <Say>Print at 100%, not “fit to page”. The scale bars stay true if the paper is shrunk. Drawings given to the Historic American Buildings Survey must use the survey’s own title block.</Say>
    </form>
    <div className="flex-1 min-w-0 min-h-0 flex flex-col p-4 gap-3" style={{ background: '#2b2933' }}>
      <div className="flex-1 min-h-0 grid place-items-center"><img src={url} alt={`${page.name}, on ${PAPERS.find(p => p.id === info.paper)!.label}`} className="max-w-full max-h-full" style={{ width: '100%', height: '100%', objectFit: 'contain' }} data-testid="cad-sheet-preview"/></div>
      {pages.length > 1 && <div className="flex items-center justify-center gap-2 text-[13px]"><button className="cad-btn" disabled={at <= 0} onClick={() => setAt(at - 1)} aria-label="Previous sheet"><ChevronLeft size={16}/></button><span>{page.name}, {Math.min(at, pages.length - 1) + 1} of {pages.length}</span><button className="cad-btn" disabled={at >= pages.length - 1} onClick={() => setAt(at + 1)} aria-label="Next sheet"><ChevronRight size={16}/></button></div>}
    </div></div>
  </Dialog>;
};

/** Pick the height to cut a scan at, then place the slice under the drawing at true size. */
export const ScanDialog: React.FC<{ file: File; units: CadUnit; onClose: () => void; host: Element | DocumentFragment; onPlace: (s: { url: string; w: number; h: number; perPx: number; note: string }) => void }> = ({ file, units, onClose, host, onPlace }) => {
  const worker = useRef<Worker | null>(null), [info, setInfo] = useState<CloudInfo | null>(null), [busy, setBusy] = useState<number | null>(0), [problem, setProblem] = useState(''), [unit, setUnit] = useState<'m' | 'ft' | 'mm' | 'in'>('m'), [up, setUp] = useState(1.2), [thick, setThick] = useState(0.1), [pic, setPic] = useState<{ url: string; w: number; h: number; per: number; used: number } | null>(null), kept = useRef('');
  // Heights are set in metres and turned into the scan's own unit.
  const k = 1000 / MM_PER_UNIT[unit], cut = (i: CloudInfo) => { setBusy(0); setProblem(''); worker.current?.postMessage({ slice: { z: i.floor + up * k, thick: thick * k } }); };
  useEffect(() => {
    const w = worker.current = new Worker(new URL('../../services/cad/cloudWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = e => { const d = e.data; if (d.progress != null) setBusy(d.progress); if (d.failed) { setProblem(d.failed); setBusy(null); } if (d.info) { setInfo(d.info); setBusy(null); } if (d.picture) { if (kept.current) URL.revokeObjectURL(kept.current); const url = kept.current = URL.createObjectURL(d.picture); setPic({ url, w: d.w, h: d.h, per: d.per, used: d.used }); setBusy(null); } };
    w.onerror = () => { setProblem('The scan could not be read.'); setBusy(null); }; w.postMessage({ file });
    return () => { w.terminate(); if (kept.current) URL.revokeObjectURL(kept.current); };
  }, [file]);
  useEffect(() => { if (!info) return; const t = setTimeout(() => cut(info), 350); return () => clearTimeout(t); }, [info, up, thick, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = info ? [0, 1, 2].map(i => ((info.max[i] - info.min[i]) / k).toFixed(1)) : [], most = info ? Math.max(...info.heights) : 1, tall = info ? (info.max[2] - info.min[2]) / k : 3, low = info ? (info.floor - info.min[2]) / k : 0;
  return <Dialog title="Cut a plan from a scan" onClose={onClose} host={host} testid="cad-scan-dialog"><div className="flex-1 min-h-0 flex flex-col-reverse md:flex-row">
    <div className="md:w-80 shrink-0 overflow-auto p-4" style={{ background: '#15131d' }}>
      {info && <><Say>{info.points.toLocaleString()} points, {size[0]} by {size[1]} by {size[2]} m.</Say>
        <L name="The scan is measured in"><select className={`${field} w-full`} value={unit} onChange={e => setUnit(e.target.value as typeof unit)}><option value="m">Metres</option><option value="ft">Feet</option><option value="mm">Millimetres</option><option value="in">Inches</option></select></L>
        <L name={`Cut ${up.toFixed(2)} m above the floor`}><input type="range" className="w-full accent-sky-400" min={+(-low).toFixed(2)} max={+Math.max(0.1, tall - low).toFixed(2)} step={0.05} value={up} onChange={e => setUp(+e.target.value)} data-testid="cad-scan-height"/></L>
        <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="w-full h-10 mb-3" aria-label="How many points lie at each height, lowest on the left" role="img">{info.heights.map((n, i) => <rect key={i} x={i} width={0.8} y={40 - n / most * 40} height={n / most * 40} fill="#7dd3fc" opacity={0.6}/>)}<rect x={Math.max(0, Math.min(199, (low + up) / tall * 200))} width={1.4} height={40} fill="#ffb020"/></svg>
        <L name={`Slice ${Math.round(thick * 1000)} mm thick`}><input type="range" className="w-full accent-sky-400" min={0.02} max={0.5} step={0.01} value={thick} onChange={e => setThick(+e.target.value)}/></L></>}
      {problem && <Say warn>{problem}</Say>}
      <button className="cad-btn cad-primary w-full justify-center" style={{ height: 40 }} disabled={!pic || busy !== null || !!problem} data-testid="cad-scan-place" onClick={() => { if (!pic) return; kept.current = ''; onPlace({ url: pic.url, w: pic.w, h: pic.h, perPx: pic.per * MM_PER_UNIT[unit] / MM_PER_UNIT[units], note: `${up.toFixed(2)} m above the floor` }); }}>Trace this slice</button>
      <Say>The scan stays on your device.</Say>
    </div>
    <div className="flex-1 min-w-0 min-h-0 relative p-4" style={{ background: '#fbf9f4' }}>{pic && <img src={pic.url} alt="The slice of the scan, seen from above" className="w-full h-full object-contain"/>}{busy !== null && <p role="status" className="absolute left-4 top-4 rounded-lg px-3 py-2 text-[13px]" style={{ background: '#0d0c12' }}>Reading the scan{busy > 0 ? `, ${Math.round(busy * 100)}%` : '…'}</p>}</div>
  </div></Dialog>;
};
