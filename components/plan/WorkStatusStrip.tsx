// Living status for a piece of work (a Tela doc first): where it is in its pipeline, the tasks that follow
// it, a stage menu, and "+ Plan". Printing from Tela, a print partner, or anyone moving the stage updates
// it, and linked tasks move with it (services/plan/signals.ts).
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import './plan.css';
import { PIPELINES, STAGE_LABEL, PLAN_SIGNAL_EVENT, type PlanSignal } from '../../services/plan/signals';
import type { PlanTask } from '../../services/plan/model';
import { AddToPlanButton } from './AddToPlanButton';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export interface WorkStatusApi {
  work(kind: string, id: string): Promise<{ stage: string | null; label: string | null; at: number | null; tasks: PlanTask[] }>;
  report(sig: PlanSignal): Promise<void>;
  add?: (input: any) => Promise<unknown>;
}

export function WorkStatusStrip({ kind, id, title, pipeline = 'print', api, app = 'Tela', verb = 'Print' }: {
  /** The app's name on the task, and what the suggested task says to do. */
  app?: string; verb?: string;
  kind: string; id: string; title: string; pipeline?: keyof typeof PIPELINES; api: WorkStatusApi | null;
}) {
  const [stage, setStage] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [menu, setMenu] = useState(false);
  const [up, setUp] = useState(false);
  const steps = PIPELINES[pipeline];

  const load = useCallback(() => {
    if (!api) return;
    api.work(kind, id).then(w => { setStage(w?.stage ?? null); setLabel(w?.label ?? null); setTasks(Array.isArray(w?.tasks) ? w.tasks : []); }).catch(() => {});
  }, [api, kind, id]);
  useEffect(() => { load(); }, [load]);
  // signals from this device (e.g. a print just finished) update the strip at once
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<PlanSignal>).detail; if (d?.sourceKind === kind && d.sourceId === id) { setStage(d.stage); setLabel(d.label); setTimeout(load, 800); } };
    window.addEventListener(PLAN_SIGNAL_EVENT, on); return () => window.removeEventListener(PLAN_SIGNAL_EVENT, on);
  }, [kind, id, load]);

  if (!api) return null;
  const at = stage ? steps.indexOf(stage) : -1;
  const open = tasks.filter(t => t.status !== 'done').length;
  const move = (s: string) => { setMenu(false); void api.report({ sourceKind: kind, sourceId: id, stage: s, label: STAGE_LABEL[s] ?? s }); };

  return (
    <div className="pjplan pl-strip" style={{ background: 'none', minHeight: 0 }} aria-label="Where this is at">
      <div style={{ position: 'relative' }}>
        <button type="button" className="pl-strip-stage" aria-haspopup="menu" aria-expanded={menu} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setUp(window.innerHeight - r.bottom < 300 && r.top > 300); setMenu(m => !m); }} title={label ?? undefined}>
          <span className="pl-strip-dots" aria-hidden="true">{steps.map((s, i) => <i key={s} className={i <= at ? 'on' : ''} />)}</span>
          {stage ? (STAGE_LABEL[stage] ?? stage) : 'Set stage'} <ChevronDown size={12} />
        </button>
        {menu && (
          <div className={`pl-strip-menu${up ? ' up' : ''}`} role="menu">
            {steps.map((s, i) => (
              <button type="button" role="menuitemradio" aria-checked={s === stage} key={s} onClick={() => move(s)}>
                <i className={i <= at ? 'on' : ''} />{STAGE_LABEL[s] ?? s}
              </button>
            ))}
          </div>
        )}
      </div>
      {tasks.length > 0 && <span className="pl-pill" title={tasks.map(t => t.title).join('\n')}>{open ? `${open} task${open === 1 ? '' : 's'} following` : 'Tasks done ✓'}</span>}
      <AddToPlanButton compact title={`${verb} ${title}`} add={api.add}
        input={{ source: { kind, id, label: `${app} · ${title}` }, doneWhen: pipeline === 'print' ? 'delivered' : steps[steps.length - 1] }}
        label="Add a task that follows this doc" />
    </div>
  );
}
