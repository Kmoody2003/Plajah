// Plajah Plan — the companion card (no Firebase: the host in PlanCompanion.tsx supplies data and actions,
// the Plan lab renders it with example data). See PlanCompanion.tsx for what it is for.
import React, { useState } from 'react';
import { CheckCircle2, Circle, ChevronDown, ChevronUp, ExternalLink, Sparkles, X } from 'lucide-react';
import { compareTasks, dueLabel, type PlanLink, type PlanProject, type PlanTask } from '../../services/plan/model';
import { WORK_APP_LABEL, type WorkApp } from '../../services/plan/intent';
import './companion.css';

export function CompanionCard({ project, tasks, app, open, setOpen, onClose, onToggle, onOpenLink, onOpenPlan }: {
  project: PlanProject; tasks: PlanTask[]; app: string; open: boolean; setOpen: (b: boolean) => void; onClose: () => void;
  onToggle: (t: PlanTask) => Promise<void>; onOpenLink: (l: PlanLink) => void; onOpenPlan: (projectId: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const today = new Date();
  const sorted = [...tasks].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || compareTasks(a, b));
  const done = tasks.filter(t => t.status === 'done').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const here = sorted.filter(t => t.status !== 'done' && (taskApp(t, project) === app));
  const next = here[0] ?? sorted.find(t => t.status !== 'done');
  const others = (project.links ?? []).filter(l => l.app !== app);
  const mine = (project.links ?? []).filter(l => l.app === app);

  const toggle = async (t: PlanTask) => { setBusy(t.id); try { await onToggle(t); } finally { setBusy(null); } };

  return (
    <div className={`pjc${open ? ' is-open' : ''}`} role="complementary" aria-label={`Plan: ${project.name}`}>
      <button type="button" className="pjc-pill" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="pjc-ring" style={{ ['--p' as string]: `${pct}%` }}><span>{pct}</span></span>
        <span className="pjc-pill-text">
          <span className="pjc-eyebrow">Plan</span>
          <span className="pjc-name">{project.name}</span>
          {!open && next && <span className="pjc-next">Next: {next.title}</span>}
        </span>
        {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
      </button>
      {open && (
        <div className="pjc-body">
          <div className="pjc-bar"><span style={{ width: `${pct}%` }} /></div>
          <p className="pjc-meta">{done} of {tasks.length} done{project.dueDate ? ` · due ${dueLabel(project.dueDate, today)}` : ''}{project.source?.label ? ` · from “${project.source.label}”` : ''}</p>
          <ul className="pjc-tasks">
            {sorted.map(t => (
              <li key={t.id} className={t.status === 'done' ? 'is-done' : ''}>
                <button type="button" className="pjc-check" disabled={busy === t.id} onClick={() => void toggle(t)} aria-label={t.status === 'done' ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`}>
                  {t.status === 'done' ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                </button>
                <span className="pjc-title">{t.title}</span>
                {taskApp(t, project) && taskApp(t, project) !== app && <span className="pjc-app">{WORK_APP_LABEL[taskApp(t, project) as WorkApp] ?? taskApp(t, project)}</span>}
                {t.dueDate && t.status !== 'done' && <span className="pjc-due">{dueLabel(t.dueDate, today)}</span>}
                {t.checklist.length > 0 && t.status !== 'done' && <span className="pjc-due">{t.checklist.filter(c => c.done).length}/{t.checklist.length}</span>}
              </li>
            ))}
          </ul>
          {(others.length > 0 || mine.length > 1) && (
            <>
              <p className="pjc-eyebrow" style={{ marginTop: 12 }}>This project’s work</p>
              <div className="pjc-links">
                {[...mine, ...others].map(l => <LinkChip key={`${l.app}:${l.id}`} l={l} current={l.app === app} onOpen={onOpenLink} />)}
              </div>
            </>
          )}
          <div className="pjc-foot">
            <button type="button" className="pjc-cta" onClick={() => onOpenPlan(project.id)}><Sparkles size={14} /> Open in Plan</button>
            <button type="button" className="pjc-ghost" onClick={onClose} aria-label="Hide for now"><X size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function LinkChip({ l, current, onOpen }: { l: PlanLink; current: boolean; onOpen: (l: PlanLink) => void }) {
  return (
    <button type="button" className={`pjc-link${current ? ' is-here' : ''}`} onClick={() => onOpen(l)} title={`Open in ${WORK_APP_LABEL[l.app as WorkApp] ?? l.app}`}>
      <span className="pjc-app">{WORK_APP_LABEL[l.app as WorkApp] ?? l.app}</span> {l.label} <ExternalLink size={12} />
    </button>
  );
}

/** Which app a task belongs to: kit tasks carry it at the end of their source id ('<project>:<n>:<app>'). */
function taskApp(t: PlanTask, p: PlanProject): string | null {
  if (t.source?.kind === 'kit' && t.source.id) { const app = t.source.id.split(':')[2]; if (app) return app; }
  return p.links?.length === 1 ? p.links[0].app : null;
}
