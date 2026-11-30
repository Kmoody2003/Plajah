// Plajah Plan — task details: title, notes, date/time, status, priority, project, people, checklist,
// and (when the task is linked to other Plajah work) where that work is right now.
import React, { useEffect, useRef, useState } from 'react';
import { X, Trash2, Plus, Link2 } from 'lucide-react';
import {
  newPlanId, toYmd, PLAN_STATUSES, PLAN_STATUS_LABEL, type PlanPerson, type PlanPriority, type PlanProject, type PlanTask,
} from '../../services/plan/model';
import { PIPELINES, STAGE_LABEL } from '../../services/plan/signals';
import { PersonAvatar } from './PersonAvatar';

const CHECK = <svg viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>;
const PRIORITY_LABEL: Record<PlanPriority, string> = { none: 'Normal', low: 'Low', high: 'High', urgent: 'Urgent' };

export interface TaskDrawerProps {
  task: PlanTask;
  projects: PlanProject[];
  onChange: (patch: Partial<PlanTask>) => void;
  onFinish: () => void;
  onDelete: () => void;
  onClose: () => void;
  /** Assigned but not in the Space: only progress (status, checklist) can change. */
  limited?: boolean;
  /** Where the task lives ("Great Faith · Youth"). */
  spaceName?: string;
  /** Comments + cheer (components/plan/Collab.tsx). */
  talk?: React.ReactNode;
}

export function TaskDrawer({ task, projects, onChange, onFinish, onDelete, onClose, limited, spaceName, talk }: TaskDrawerProps) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [newItem, setNewItem] = useState('');
  const [newPerson, setNewPerson] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => { setTitle(task.title); setNotes(task.notes); setConfirmDelete(false); }, [task.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    panel.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const saveTitle = () => { const t = title.trim(); if (t && t !== task.title) onChange({ title: t }); else setTitle(task.title); };
  const saveNotes = () => { if (notes !== task.notes) onChange({ notes }); };
  const items = task.checklist;
  const doneItems = items.filter(i => i.done).length;
  const pipe = task.progress ? Object.values(PIPELINES).find(p => p.includes(task.progress!.stage)) : null;

  return (
    <>
      <div className="pl-scrim" onClick={onClose} />
      <div className="pl-drawer" role="dialog" aria-modal="true" aria-label="Task details" ref={panel} tabIndex={-1}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" className={`pl-check pc-${projects.find(p => p.id === task.projectId)?.color ?? 'magenta'}${task.status === 'done' ? ' on' : ''}`} aria-label={task.status === 'done' ? 'Mark not done' : 'Finish task'}
            onClick={() => (task.status === 'done' ? onChange({ status: 'next', doneAt: null }) : onFinish())}>{CHECK}</button>
          <span className="pl-eyebrow">{task.status === 'done' ? 'Finished' : PLAN_STATUS_LABEL[task.status]}</span>
          {spaceName && <span className="pl-pill" style={{ marginLeft: 4 }}>{spaceName}</span>}
          <button type="button" className="pl-iconbtn" style={{ marginLeft: 'auto' }} aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>

        {limited && <p className="pl-hint" style={{ margin: 0 }}>You’re on this task, so you can update its progress and checklist and talk about it.</p>}
        <textarea className="ttl" id="plan-task-title" rows={2} value={title} aria-label="Title" readOnly={limited}
          onChange={e => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />

        {task.source && (
          <div className="pl-progress">
            <Link2 size={16} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div><b>{task.source.label}</b>{task.progress ? <> · {task.progress.label}</> : null}</div>
              {pipe && (
                <>
                  <div className="pl-steps" aria-hidden="true">{pipe.map(s => <i key={s} className={pipe.indexOf(s) <= pipe.indexOf(task.progress!.stage) ? 'on' : ''} />)}</div>
                  <div style={{ fontSize: 12, color: 'var(--pl-sub)', marginTop: 4 }}>
                    {STAGE_LABEL[task.progress!.stage] ?? task.progress!.stage}
                    {task.doneWhen ? ` · finishes itself when ${(STAGE_LABEL[task.doneWhen] ?? task.doneWhen).toLowerCase()}` : ''}
                  </div>
                </>
              )}
            </div>
            {(task.progress?.proofUrl || task.source.url) && <a className="pl-ghost" style={{ display: 'inline-flex', alignItems: 'center' }} href={task.progress?.proofUrl || task.source.url} target="_blank" rel="noreferrer">Open</a>}
          </div>
        )}

        <div className="pl-field-row">
          <div className="pl-field">
            <label htmlFor="plan-task-date">Due</label>
            <input type="date" id="plan-task-date" disabled={limited} value={task.dueDate ?? ''} onChange={e => onChange({ dueDate: e.target.value || null })} />
          </div>
          <div className="pl-field">
            <label htmlFor="plan-task-time">Time</label>
            <input type="time" id="plan-task-time" disabled={limited} value={task.dueTime ?? ''} onChange={e => onChange({ dueTime: e.target.value || null, ...(e.target.value && !task.dueDate ? { dueDate: toYmd(new Date()) } : {}) })} />
          </div>
        </div>

        <div className="pl-field">
          <label>Status</label>
          <div className="pl-seg">
            {PLAN_STATUSES.map(s => (
              <button type="button" key={s} aria-pressed={task.status === s}
                onClick={() => (s === 'done' ? onFinish() : onChange({ status: s, doneAt: null }))}>{PLAN_STATUS_LABEL[s]}</button>
            ))}
          </div>
        </div>

        <div className="pl-field-row">
          <div className="pl-field">
            <label htmlFor="plan-task-project">Project</label>
            <select id="plan-task-project" disabled={limited} value={task.projectId ?? ''} onChange={e => onChange({ projectId: e.target.value || null })}>
              <option value="">No project</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="pl-field">
            <label htmlFor="plan-task-priority">Priority</label>
            <select id="plan-task-priority" disabled={limited} value={task.priority} onChange={e => onChange({ priority: e.target.value as PlanPriority })}>
              {(['none', 'low', 'high', 'urgent'] as PlanPriority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </div>
        </div>

        <div className="pl-field">
          <label>People</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {task.people.map(p => (
              <span key={p.uid || p.name} className="pl-chip" style={{ paddingLeft: 3 }}>
                <PersonAvatar person={p} size={22} /> {p.name}
                {!limited && <button type="button" aria-label={`Remove ${p.name}`} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, display: 'grid' }}
                  onClick={() => onChange({ people: task.people.filter(x => x !== p) })}><X size={12} /></button>}
              </span>
            ))}
            {!limited && <form onSubmit={e => { e.preventDefault(); const n = newPerson.trim().replace(/^@/, ''); if (n) { onChange({ people: [...task.people, { name: n } as PlanPerson] }); setNewPerson(''); } }} style={{ flex: 1, minWidth: 140 }}>
              <input type="text" id="plan-task-person" placeholder="Add a name" value={newPerson} onChange={e => setNewPerson(e.target.value)} />
            </form>}
          </div>
        </div>

        <div className="pl-field">
          <label>Checklist {items.length ? `· ${doneItems}/${items.length}` : ''}</label>
          <div className="pl-checklist">
            {items.map(it => (
              <div key={it.id} className={`pl-ci${it.done ? ' done' : ''}`}>
                <button type="button" className={`pl-check${it.done ? ' on' : ''}`} aria-label={it.done ? `Uncheck ${it.text}` : `Check ${it.text}`}
                  onClick={() => onChange({ checklist: items.map(x => (x.id === it.id ? { ...x, done: !x.done } : x)) })}>{CHECK}</button>
                <span>{it.text}</span>
                <button type="button" className="pl-ghost" aria-label={`Remove ${it.text}`} onClick={() => onChange({ checklist: items.filter(x => x.id !== it.id) })}><X size={12} /></button>
              </div>
            ))}
            <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); const t = newItem.trim(); if (t) { onChange({ checklist: [...items, { id: newPlanId('c'), text: t, done: false }] }); setNewItem(''); } }}>
              <input type="text" id="plan-task-check" placeholder="Add a step" value={newItem} onChange={e => setNewItem(e.target.value)} />
              <button type="submit" className="pl-iconbtn" aria-label="Add step"><Plus size={16} /></button>
            </form>
          </div>
        </div>

        <div className="pl-field">
          <label htmlFor="plan-task-notes">Notes</label>
          <textarea id="plan-task-notes" rows={5} readOnly={limited} value={notes} placeholder="Anything worth remembering" onChange={e => setNotes(e.target.value)} onBlur={saveNotes} />
        </div>

        {talk}

        {!limited && <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 8 }}>
          {!confirmDelete
            ? <button type="button" className="pl-ghost pl-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={13} style={{ verticalAlign: -2, marginRight: 6 }} />Delete task</button>
            : <>
                <span style={{ alignSelf: 'center', fontSize: 13, color: 'var(--pl-sub)' }}>Delete this task from every device?</span>
                <button type="button" className="pl-ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
                <button type="button" className="pl-secondary pl-danger" onClick={onDelete}>Delete</button>
              </>}
        </div>}
      </div>
    </>
  );
}
