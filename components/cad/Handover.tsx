// The handover workbook: what the owner of a building gets so they can run it.
import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import type { CadModel } from '../../services/cad/model';
import { cobieSheets, gather, missing, readHandover, type Handover as Info, type TypeInfo } from '../../services/cad/cobie';
import { writeXlsx } from '../../services/cad/xlsx';
import { Dialog } from './Dialogs';
import { field, Say } from './panels';

const Row: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => <label className="block mb-3 text-[12px]"><span className="block mb-1">{name}</span>{children}</label>;
export default function Handover({ model, host, onClose, onSave, onFile }: { model: CadModel; host: Element | DocumentFragment; onClose: () => void; onSave: (s: string) => void; onFile: (name: string, data: BlobPart, type: string) => void }) {
  const [h, setH] = useState<Info>(() => { const s = readHandover(model); try { const me = JSON.parse(localStorage.getItem('plajah.cad.handover') ?? '{}'); for (const k of ['email', 'company', 'phone', 'given', 'family'] as const) if (!s[k] && typeof me[k] === 'string') s[k] = me[k]; } catch { /* storage blocked */ } return s; });
  const g = useMemo(() => gather(model), [model]), gaps = useMemo(() => missing(model, h, g), [model, h, g]), set = (x: Partial<Info>) => setH(o => ({ ...o, ...x })), type = (k: string, x: TypeInfo) => setH(o => ({ ...o, types: { ...o.types, [k]: { ...o.types[k], ...x } } }));
  const close = () => { onSave(JSON.stringify(h)); try { localStorage.setItem('plajah.cad.handover', JSON.stringify({ email: h.email, company: h.company, phone: h.phone, given: h.given, family: h.family })); } catch { /* storage blocked */ } onClose(); };
  const text = (k: 'facility' | 'use' | 'site' | 'phase' | 'currency' | 'email' | 'company' | 'phone' | 'given' | 'family', name: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Row name={name}><input className={`${field} w-full`} maxLength={160} value={h[k]} onChange={e => set({ [k]: e.target.value })} data-testid={`cad-cobie-${k}`} {...more}/></Row>;
  return <Dialog title="Handover workbook" onClose={close} host={host} testid="cad-cobie"><div className="flex-1 min-h-0 overflow-auto md:overflow-hidden flex flex-col md:flex-row">
    <form className="md:w-80 shrink-0 md:overflow-auto p-4" style={{ background: '#15131d' }} onSubmit={e => e.preventDefault()}>
      <Say>A COBie 2.4 workbook lists every room, door, window and fitting, so the owner’s maintenance system can load them.</Say>
      {text('facility', 'Building')}{text('use', 'What it is used for', { placeholder: 'School, clinic, home' })}<div className="grid grid-cols-2 gap-2">{text('site', 'Site')}{text('phase', 'Stage', { placeholder: 'Handover' })}</div>
      {text('email', 'Your email', { type: 'email', autoComplete: 'email' })}{text('company', 'Company or institution', { autoComplete: 'organization' })}<div className="grid grid-cols-2 gap-2">{text('given', 'First name', { autoComplete: 'given-name' })}{text('family', 'Last name', { autoComplete: 'family-name' })}{text('phone', 'Phone', { type: 'tel', autoComplete: 'tel' })}{text('currency', 'Currency', { maxLength: 3 })}</div>
      <button type="button" className="cad-btn cad-primary w-full justify-center" style={{ height: 40 }} data-testid="cad-cobie-save" onClick={() => onFile(`${h.facility.replace(/[^\w -]+/g, '').trim() || 'Building'} COBie.xlsx`, writeXlsx(cobieSheets(model, h)) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}><Download size={15}/>Download the workbook</button>
    </form>
    <div className="flex-1 min-w-0 md:overflow-auto p-4" style={{ background: '#1d1a26' }}>
      <p className="text-[14px] mb-3" data-testid="cad-cobie-count">{g.floors.length} floor{g.floors.length === 1 ? '' : 's'}, {g.spaces.length} room{g.spaces.length === 1 ? '' : 's'}, {g.items.length} item{g.items.length === 1 ? '' : 's'} of {g.types.length} kind{g.types.length === 1 ? '' : 's'}</p>
      {gaps.length ? <div className="mb-4" role="status"><h3 className="text-[13px] font-semibold mb-1">Still blank</h3><ul className="list-disc pl-5 text-[13px]" style={{ color: '#fcd34d' }}>{gaps.map(x => <li key={x}>{x}</li>)}</ul><Say>You can download it now. Blanks are marked “n/a”, never guessed.</Say></div> : <p role="status" className="mb-4 flex items-center gap-2 text-[13px]" style={{ color: '#6ee7b7' }}><CheckCircle2 size={15}/>Nothing an owner usually asks for is blank.</p>}
      {g.types.map(t => { const i = h.types[t.key] ?? {}, num = (k: 'warranty' | 'life' | 'cost', name: string) => <label className="text-[11px]">{name}<input type="number" min={0} className={`${field} w-full mt-0.5`} value={i[k] ?? ''} onChange={e => type(t.key, { [k]: e.target.value === '' ? undefined : Math.max(0, +e.target.value) })}/></label>; return <fieldset key={t.key} className="mb-3 rounded-lg p-3" style={{ background: 'rgba(255,255,255,.04)' }}><legend className="text-[13px] font-semibold float-left w-full mb-2">{t.name} <span className="font-normal" style={{ color: 'rgba(255,255,255,.62)' }}>× {t.count}</span></legend>
        <div className="clear-both grid grid-cols-2 lg:grid-cols-5 gap-2"><label className="text-[11px]">Maker<input className={`${field} w-full mt-0.5`} maxLength={120} value={i.maker ?? ''} onChange={e => type(t.key, { maker: e.target.value })}/></label><label className="text-[11px]">Model<input className={`${field} w-full mt-0.5`} maxLength={120} value={i.model ?? ''} onChange={e => type(t.key, { model: e.target.value })}/></label>{num('warranty', 'Warranty, years')}{num('life', 'Lasts, years')}{num('cost', `Cost to replace, ${h.currency || 'USD'}`)}</div></fieldset>; })}
      {!g.types.length && <Say>No doors, windows or fittings yet. Place them from the library and they will be listed here.</Say>}
    </div></div></Dialog>;
}
