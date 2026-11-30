// Start a project from a template: pick one, pick the big day, every task lands on its date.
import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { PLAN_TEMPLATES, TEMPLATE_GROUPS, type PlanTemplate } from '../../services/plan/templates';
import { addDays, fromYmd, toYmd } from '../../services/plan/model';

const fmt = (ymd: string) => fromYmd(ymd).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export function TemplatesDialog({ onCreate, onClose, spaceName }: {
  onCreate: (tpl: PlanTemplate, anchorYmd: string) => void; onClose: () => void; spaceName: string;
}) {
  const today = new Date();
  const [pick, setPick] = useState<PlanTemplate>(PLAN_TEMPLATES[0]);
  const [anchor, setAnchor] = useState(() => toYmd(PLAN_TEMPLATES[0].suggest(today)));
  useEffect(() => { setAnchor(toYmd(pick.suggest(new Date()))); }, [pick]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const first = useMemo(() => Math.min(...pick.tasks.map(t => t.offset)), [pick]);
  const startsIn = Math.round((addDays(fromYmd(anchor), first).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);

  return (
    <>
      <div className="pl-scrim" onClick={onClose} />
      <div className="pl-dialog wide" role="dialog" aria-modal="true" aria-label="Start from a template">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div><p className="pl-eyebrow">Start from a template</p><h2 style={{ margin: '4px 0 0', font: '700 22px var(--pl-display)' }}>Pick a plan, pick the big day</h2></div>
          <button type="button" className="pl-iconbtn" style={{ marginLeft: 'auto' }} aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>
        {TEMPLATE_GROUPS.map(g => (
          <div key={g} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p className="pl-eyebrow" style={{ color: 'var(--pl-sub)' }}>{g}</p>
            <div className="pl-tpl-grid">
              {PLAN_TEMPLATES.filter(t => t.group === g).map(t => (
                <button type="button" key={t.id} className={`pl-tpl pc-${t.color}`} aria-pressed={pick.id === t.id} onClick={() => setPick(t)}>
                  <b>{t.name}</b><span>{t.blurb}</span><small>{t.tasks.length} tasks</small>
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="pl-glass" style={{ borderRadius: 20, padding: 14, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <label htmlFor="plan-tpl-anchor" style={{ fontWeight: 700 }}>{pick.anchor}</label>
          <input type="date" id="plan-tpl-anchor" value={anchor} onChange={e => e.target.value && setAnchor(e.target.value)} />
          <span className="pl-hint">{fmt(anchor)} · first task {startsIn <= 0 ? <b style={{ color: 'var(--pl-warn)' }}>is already due</b> : `in ${startsIn} day${startsIn === 1 ? '' : 's'}`} · goes in {spaceName}</span>
          <button type="button" className="pl-primary" style={{ marginLeft: 'auto' }} id="plan-tpl-create" onClick={() => { onCreate(pick, anchor); onClose(); }}>Create {pick.tasks.length} tasks</button>
        </div>
      </div>
    </>
  );
}

export function ReuseDialog({ name, onReuse, onClose }: { name: string; onReuse: (anchorYmd: string) => void; onClose: () => void }) {
  const [anchor, setAnchor] = useState(() => toYmd(addDays(new Date(), 60)));
  return (
    <>
      <div className="pl-scrim" onClick={onClose} />
      <div className="pl-dialog" role="dialog" aria-modal="true" aria-label={`Run ${name} again`}>
        <p className="pl-eyebrow">Run it again</p>
        <h2 style={{ margin: 0, font: '700 22px var(--pl-display)' }}>{name}</h2>
        <p className="pl-hint" style={{ margin: 0 }}>Same tasks and spacing, fresh checklists, dated from the new big day.</p>
        <input type="date" id="plan-reuse-anchor" value={anchor} onChange={e => e.target.value && setAnchor(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="pl-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="pl-primary" onClick={() => { onReuse(anchor); onClose(); }}>Copy project</button>
        </div>
      </div>
    </>
  );
}
