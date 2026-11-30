// "+ Plan" — turn whatever you're looking at into a task, from any Plajah tool.
// The title is editable and reads dates, @people and !priority like Plan's quick add.
import React, { useEffect, useRef, useState } from 'react';
import { ListChecks, Check } from 'lucide-react';
import './plan.css';
import type { AddToPlanInput } from '../../services/plan/addToPlan';
import { parseQuickAdd } from '../../services/plan/quickAdd';
import { dueLabel } from '../../services/plan/model';

export interface AddToPlanButtonProps {
  /** Suggested title (editable). */
  title: string;
  input?: Omit<AddToPlanInput, 'title'>;
  /** Saves the task; defaults to the signed-in app client. Injected in labs and tests. */
  add?: (input: AddToPlanInput) => Promise<unknown>;
  onOpenPlan?: () => void;
  label?: string;
  className?: string;
  compact?: boolean;
}

export function AddToPlanButton({ title, input, add, onOpenPlan, label = 'Add to Plan', className, compact }: AddToPlanButtonProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(title);
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const box = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!open) return;
    setText(title); setState('idle');
    const r = box.current?.getBoundingClientRect();
    setUp(!!r && window.innerHeight - r.bottom < 280 && r.top > 280);   // open upward near the bottom edge
  }, [open, title]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); window.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); window.removeEventListener('keydown', key); };
  }, [open]);

  const parsed = parseQuickAdd(text, new Date());
  async function save() {
    if (!text.trim()) return;
    setState('saving');
    try {
      const doAdd = add ?? (async (i: AddToPlanInput) => (await import('./planClient')).addTaskToPlan(i));
      await doAdd({ ...input, title: text, parse: true });
      setState('done');
      setTimeout(() => setOpen(false), 1600);
    } catch { setState('error'); }
  }
  const openPlan = onOpenPlan ?? (() => window.dispatchEvent(new CustomEvent('plajah:openPlan')));

  return (
    <span className={`pjplan pl-add2plan ${className ?? ''}`} ref={box} style={{ background: 'none', minHeight: 0 }}>
      <button type="button" className={compact ? 'pl-iconbtn' : 'pl-secondary'} aria-haspopup="dialog" aria-expanded={open} title={label}
        onClick={() => setOpen(o => !o)}>
        <ListChecks size={compact ? 15 : 12} style={compact ? undefined : { verticalAlign: -1, marginRight: 6 }} />{compact ? null : label}
      </button>
      {open && (
        <div className={`pl-a2p-pop${up ? ' up' : ''}`} role="dialog" aria-label={label}>
          {state === 'done' ? (
            <div className="pl-a2p-done"><span className="pl-check on pc-green" style={{ width: 24, height: 24 }}><Check size={13} color="#fff" /></span>
              <span>Added to your plan.</span>
              <button type="button" className="pl-ghost" onClick={() => { setOpen(false); openPlan(); }}>Open Plan</button></div>
          ) : (
            <form onSubmit={e => { e.preventDefault(); void save(); }} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p className="pl-eyebrow">Add to Plan</p>
              <input type="text" id="plan-a2p-title" autoFocus value={text} onChange={e => setText(e.target.value)} aria-label="Task" />
              <div className="pl-chips">
                <span className={`pl-chip${parsed.dueDate ? ' on' : ''}`}>📅 {parsed.dueDate ? dueLabel(parsed.dueDate, new Date(), parsed.dueTime) : 'No date'}</span>
                {parsed.people.length > 0 && <span className="pl-chip on">👤 {parsed.people.map(p => p.name).join(', ')}</span>}
                {input?.source && <span className="pl-chip">🔗 {input.source.label}</span>}
              </div>
              {state === 'error' && <p className="pl-hint" role="alert" style={{ color: 'var(--pj-danger, #EF4444)', margin: 0 }}>That didn’t save. Try again.</p>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="pl-ghost" onClick={() => setOpen(false)}>Cancel</button>
                <button type="submit" className="pl-primary" style={{ height: 36 }} disabled={state === 'saving' || !text.trim()}>{state === 'saving' ? 'Adding…' : 'Add'}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </span>
  );
}
