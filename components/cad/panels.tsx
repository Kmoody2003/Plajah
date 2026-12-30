// Left-panel pieces for buildings: the sheets being traced, floors and roof. Plain controls in the room's style.
import React, { useRef, useState } from 'react';
import { Box, Eye, EyeOff, ExternalLink, ImagePlus, Landmark, Plus, ScanLine, Trash2 } from 'lucide-react';
import type { CadModel, CadUnit } from '../../services/cad/model';
import { MM_PER_UNIT } from '../../services/cad/model';
import { parseLength, ratioOf, SCALES, setScale, underlayBounds, type Underlay } from '../../services/cad/underlay';
import { addLevel, levelsOf, removeLevel, setLevel, storeyHeight } from '../../services/cad/levels';
import type { DraftTool } from '../../services/cad/draft';

export const Head: React.FC<{ children: React.ReactNode }> = ({ children }) => <h3 className="text-[13px] font-bold mt-4 mb-1.5 px-1 text-white">{children}</h3>;
export const Say: React.FC<{ children: React.ReactNode; warn?: boolean }> = ({ children, warn }) => <p className="px-1 py-1 text-[12px] leading-snug" style={{ color: warn ? '#fcd34d' : 'rgba(255,255,255,.62)' }}>{children}</p>;
export const field = 'min-w-0 h-8 rounded-md bg-white/5 border border-white/10 px-2 text-[12px] text-white';
/** A length box that takes 13'-6", 4.2 m or a plain number, and puts back what was there if it cannot be read. */
export const LengthBox: React.FC<{ value: number; units: CadUnit; fmt: (d: number) => string; label: string; zero?: boolean; onSet: (v: number) => void }> = ({ value, units, fmt, label, zero, onSet }) => {
  const [text, setText] = useState<string | null>(null);
  const done = () => { if (text === null) return; const v = zero && /^0+(\.0*)?\s*\D*$/.test(text.trim()) ? 0 : parseLength(text, units); if (v !== null) onSet(v); setText(null); };
  return <input className={`${field} w-24 text-right`} aria-label={label} value={text ?? fmt(value)} onFocus={e => { setText(fmt(value)); const el = e.currentTarget; setTimeout(() => el.select(), 0); }} onChange={e => setText(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(null); } }}/>;
};

export const UnderlayPanel: React.FC<{ model: CadModel; active?: string; onActive: (id: string) => void; onChange: (list: Underlay[], undoable?: boolean) => void; onTool: (t: DraftTool) => void; onFind: () => void; onPicture: (f: File) => void; onScan: (f: File) => void; onSee: () => void; onBuild: (id: string) => void }> = ({ model, active, onActive, onChange, onTool, onFind, onPicture, onScan, onSee, onBuild }) => {
  const list = model.underlays ?? [], pic = useRef<HTMLInputElement>(null), scan = useRef<HTMLInputElement>(null);
  const put = (u: Underlay, undoable = true) => onChange(list.map(x => (x.id === u.id ? u : x)), undoable);
  return <section data-testid="cad-underlays">
    <Head>Drawings underneath</Head>
    {!list.length && <Say>Put a historic drawing, a photo of a plan or a laser scan under your own lines and trace it to scale.</Say>}
    {list.map(u => {
      const on = u.id === active || list.length === 1, ratio = ratioOf(u, model.units), known = SCALES.find(s => ratio && Math.abs(s.ratio / ratio - 1) < 0.002), lost = !u.full && !u.image;
      return <div key={u.id} className="rounded-lg p-2 mb-1.5" style={{ background: 'rgba(255,255,255,.04)' }}>
        <div className="flex items-center gap-1.5"><button className="flex-1 min-w-0 text-left text-[12px] font-semibold text-white truncate" onClick={() => onActive(u.id)} title={u.name} aria-pressed={on}>{u.name}</button>
          <button className="cad-mini" onClick={() => put({ ...u, visible: !u.visible })} aria-label={u.visible ? `Hide ${u.name}` : `Show ${u.name}`}>{u.visible ? <Eye size={15}/> : <EyeOff size={15}/>}</button>
          <button className="cad-mini" onClick={() => onChange(list.filter(x => x.id !== u.id))} aria-label={`Remove ${u.name}`}><Trash2 size={15}/></button></div>
        {lost && <Say warn>{u.own ? 'Your own pictures are not saved inside the drawing. Add it again to keep tracing.' : 'This sheet has no picture we can open.'}</Say>}
        {on && !lost && <>
          {!u.scaled && <Say warn>Not to scale yet. {u.dpi ? 'Pick the scale printed on the sheet, or set it from a length written on it.' : 'Set it from a length written on it.'}</Say>}
          {u.dpi && <label className="flex items-center gap-2 mt-1 text-[12px]"><span className="w-16 shrink-0">Scale</span><select className={`${field} flex-1`} data-testid="cad-sheet-scale" value={u.scaled && known ? known.label : ''} onChange={e => { const s = SCALES.find(x => x.label === e.target.value); if (s) { put(setScale(u, s.ratio, model.units, s.label)); onSee(); } }}>
            <option value="" disabled>{u.scaled ? u.scaleNote ?? 'Set' : 'Choose'}</option>{(['Architect', 'Engineer', 'Metric'] as const).map(k => <optgroup key={k} label={k}>{SCALES.filter(s => s.kind === k).map(s => <option key={s.label} value={s.label}>{s.label}</option>)}</optgroup>)}</select></label>}
          <button className="cad-btn cad-primary w-full justify-center mt-2" style={{ height: 36 }} onClick={() => { onActive(u.id); onBuild(u.id); }} data-testid="cad-build-open"><Box size={15}/>Build it in 3D</button>
          <label className="flex items-center gap-2 mt-2 text-[12px]"><span className="w-16 shrink-0">Strength</span><input type="range" min={0.05} max={1} step={0.05} value={u.opacity} onChange={e => put({ ...u, opacity: +e.target.value }, false)} className="flex-1 accent-sky-400"/></label>
          <div className="flex flex-wrap gap-1.5 mt-2">
            <button className="cad-btn" onClick={() => { onActive(u.id); onTool('calibrate'); }} data-testid="cad-calibrate">Set from a length</button>
            <button className="cad-btn" onClick={() => { onActive(u.id); onTool('straighten'); }}>Straighten</button>
            <button className="cad-btn" onClick={() => { const b = underlayBounds(u); put({ ...u, at: [u.at[0] - b.min[0], u.at[1] - b.min[1]] }); onSee(); }}>Move to 0,0</button>
          </div>
          <p className="text-[11px] mt-2 leading-snug" style={{ color: 'rgba(255,255,255,.55)' }}>{[u.credit, u.rights].filter(Boolean).join('. ')} {u.pageUrl && <a href={u.pageUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: '#7dd3fc' }}>Source <ExternalLink size={10} className="inline"/></a>}</p>
        </>}
      </div>;
    })}
    <div className="flex flex-wrap gap-1.5 px-1 mt-1">
      <button className="cad-btn" onClick={onFind} data-testid="cad-find-drawing"><Landmark size={14}/>Find a drawing</button>
      <button className="cad-btn" onClick={() => pic.current?.click()}><ImagePlus size={14}/>Your picture</button>
      <button className="cad-btn" onClick={() => scan.current?.click()} data-testid="cad-scan"><ScanLine size={14}/>Laser scan</button>
    </div>
    <input ref={pic} type="file" accept="image/png,image/jpeg,image/webp,.tif,.tiff" className="hidden" data-testid="cad-picture-input" onChange={e => { const f = e.target.files?.[0]; if (f) onPicture(f); e.target.value = ''; }}/>
    <input ref={scan} type="file" accept=".las,.laz,.e57,.ply,.xyz,.pts,.txt,.csv,.asc" className="hidden" data-testid="cad-scan-input" onChange={e => { const f = e.target.files?.[0]; if (f) onScan(f); e.target.value = ''; }}/>
  </section>;
};

export const LevelsPanel: React.FC<{ whole: CadModel; at: string; onAt: (id: string) => void; onChange: (m: CadModel) => void; fmt: (d: number) => string }> = ({ whole, at, onAt, onChange, fmt }) => {
  const all = levelsOf(whole), roof = whole.roof, k = 1 / MM_PER_UNIT[whole.units], top = all[all.length - 1];
  const deg = roof ? Math.round(Math.atan(roof.pitch) * 180 / Math.PI) : 30;
  return <section data-testid="cad-levels">
    <Head>Floors</Head>
    {[...all].reverse().map(l => <div key={l.id} className="flex items-center gap-1.5 rounded-md px-1 py-0.5" style={{ background: l.id === at ? 'rgba(125,211,252,.14)' : undefined }}>
      {l.id === at ? <input className={`${field} flex-1`} aria-label="Floor name" value={l.name} maxLength={40} onChange={e => onChange(setLevel(whole, l.id, { name: e.target.value }))}/> : <button className="flex-1 min-w-0 truncate text-left h-8 px-2 text-[12px]" onClick={() => onAt(l.id)} data-testid={`cad-level-${l.id}`}>{l.name}</button>}
      {all.length > 1 && <LengthBox value={l.elevation} units={whole.units} fmt={fmt} zero label={`Height of ${l.name} above the ground floor`} onSet={v => onChange(setLevel(whole, l.id, { elevation: v }))}/>}
      {all.length > 1 && <button className="cad-mini" aria-label={`Remove ${l.name}`} onClick={() => { onChange(removeLevel(whole, l.id)); if (l.id === at) onAt(all.find(x => x.id !== l.id)!.id); }}><Trash2 size={15}/></button>}
    </div>)}
    <div className="flex flex-wrap gap-1.5 px-1 mt-1.5">
      <button className="cad-btn" onClick={() => { const r = addLevel(whole, true); onChange(r.model); onAt(r.id); }} data-testid="cad-level-add"><Plus size={14}/>Floor with these walls</button>
      <button className="cad-btn" onClick={() => { const r = addLevel(whole, false); onChange(r.model); onAt(r.id); }}><Plus size={14}/>Empty floor</button>
    </div>
    <Head>Roof</Head>
    <div className="flex gap-1 px-1" role="group" aria-label="Roof shape">{([['', 'None'], ['flat', 'Flat'], ['gable', 'Gable'], ['hip', 'Hip']] as const).map(([v, name]) => <button key={v} className={`cad-btn${(roof?.kind ?? '') === v ? ' cad-on' : ''}`} style={{ flex: 1, justifyContent: 'center' }} aria-pressed={(roof?.kind ?? '') === v} data-testid={`cad-roof-${v || 'none'}`} onClick={() => onChange({ ...whole, roof: v ? { kind: v, pitch: roof?.pitch ?? Math.tan(Math.PI / 6), overhang: roof?.overhang ?? 450 * k } : undefined })}>{name}</button>)}</div>
    {roof && roof.kind !== 'flat' && <label className="flex items-center gap-2 mt-2 px-1 text-[12px]"><span className="w-16 shrink-0">Pitch</span><input type="range" min={5} max={60} value={deg} onChange={e => onChange({ ...whole, roof: { ...roof, pitch: Math.tan(+e.target.value * Math.PI / 180) } })} className="flex-1 min-w-0 accent-sky-400"/><span className="w-20 text-right">{deg}°, {+(roof.pitch * 12).toFixed(1)}:12</span></label>}
    {roof && <label className="flex items-center gap-2 mt-1.5 px-1 text-[12px]"><span className="flex-1">Overhang past the walls</span><LengthBox value={roof.overhang} units={whole.units} fmt={fmt} zero label="Roof overhang" onSet={v => onChange({ ...whole, roof: { ...roof, overhang: v } })}/></label>}
    {roof && <Say>Sits on the walls of {top.name}, {fmt(top.elevation + storeyHeight(whole, top.id))} up. Works on any outline, with valleys where wings meet.</Say>}
  </section>;
};
