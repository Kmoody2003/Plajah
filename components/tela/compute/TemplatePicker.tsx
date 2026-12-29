// Finds a ready-made formula by field or by name. The same list serves Tutto documents and Museion.
import React, { useEffect, useMemo, useState } from 'react';
import { FIELD, FIELDS } from '../../../data/museion/fields';
import type { Template } from '../../../data/museion/templates';

/** The templates load only when a list is opened. */
export function useTemplates(): Template[] | null | undefined { const [t, setT] = useState<Template[] | null | undefined>(undefined); useEffect(() => { let on = true; import('../../../data/museion/templates').then(m => on && setT(m.TEMPLATES), () => on && setT(null)); return () => { on = false; }; }, []); return t; }
export const TemplatePicker: React.FC<{ field?: string; chosen?: string; /** keep to this field, with no menu */ fixed?: boolean; onPick: (t: Template) => void }> = ({ field = '', chosen, fixed, onPick }) => {
  const all = useTemplates(), [f, setF] = useState(field), [q, setQ] = useState(''); useEffect(() => { setF(field); }, [field]);
  const groups = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (all ?? []).filter(t => (!f || t.fields.includes(f)) && words.every(w => `${t.title} ${t.line} ${t.fields.map(x => FIELD[x].label).join(' ')} ${t.dating ? 'dating date age' : ''} ${t.level}`.toLowerCase().includes(w)));
    if (f) hit.sort((a, b) => a.fields.indexOf(f) - b.fields.indexOf(f)); const age = f && !['archaeology', 'history', 'earth'].includes(f) ? [] : hit.filter(t => t.dating), rest = hit.filter(t => !age.includes(t));
    const old: [string, Template[]] = ['How old is it?', age];
    return ([...(f ? [old] : []), ['Common', rest.filter(t => t.level === 'common')], ['Advanced', rest.filter(t => t.level === 'advanced')], ...(f ? [] : [old])] as [string, Template[]][]).filter(g => g[1].length);
  }, [all, f, q]);
  return <div className="cx-find">
    <div className="cx-find-top"><input className="cx-field cx-long" type="search" aria-label="Find a formula" placeholder="Find a formula" value={q} onChange={e => setQ(e.target.value)} />
      {!fixed && <select className="cx-field cx-long" aria-label="Field" value={f} onChange={e => setF(e.target.value)}><option value="">All fields</option>{FIELDS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}</div>
    <div className="cx-list" tabIndex={-1}>
      {all === undefined && <p>Loading the formulas…</p>}{all === null && <p className="cx-bad">The formulas could not be loaded. Check your connection and open this again.</p>}
      {all && !groups.length && <p>Nothing matches. Try another word{f && !fixed ? ' or another field' : ''}.</p>}
      {groups.map(([name, list]) => <section key={name} aria-label={name}><h4>{name}</h4>{list.map(t => <button type="button" key={t.id} aria-current={t.id === chosen || undefined} onClick={() => onPick(t)}><b>{t.title}</b><span>{t.line}</span></button>)}</section>)}
    </div>
  </div>;
};
