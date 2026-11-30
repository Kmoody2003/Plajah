// Plajah Plan — the companion panel. Lives on top of every creative/productivity app (Tela, Fabula, Chora,
// Build, Academia, Business…). It knows which Plan project the open work belongs to, shows that project's
// tasks (tick them off here), how far along it is, and the sibling work in the other apps — so a story's
// Tela script, Fabula board and character bible are one click apart, and Plan stays the centre.
//
// Mounted once in App.tsx (<PlanCompanionHost view={view} />). Apps can narrow it to the exact piece of work
// with announceWork('tela', docId); without that it shows the most recent project that has work in this app.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { planApi } from './planClient';
import { openPlanLink, PLAN_CHANGED_EVENT, WORK_CONTEXT_EVENT } from './workLauncher';
import type { PlanProject, PlanTask } from '../../services/plan/model';
import { appForView } from './workAdapters';
import { CompanionCard } from './PlanCompanionCard';

interface Ctx { app: string; id: string | null }

export function PlanCompanionHost({ view }: { view: string }) {
  const viewApp = appForView(view);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [projects, setProjects] = useState<PlanProject[]>([]);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<string | null>(null);   // project id the person closed this visit

  // the open app tells us exactly which piece of work this is
  useEffect(() => {
    const h = (e: Event) => setCtx((e as CustomEvent<Ctx>).detail ?? null);
    window.addEventListener(WORK_CONTEXT_EVENT, h);
    return () => window.removeEventListener(WORK_CONTEXT_EVENT, h);
  }, []);
  useEffect(() => { setCtx(c => (c && c.app === viewApp ? c : null)); }, [viewApp]);

  const load = useCallback(() => {
    const api = planApi();
    if (!api || !viewApp) return;
    void api.state().then(st => { setProjects(st.projects.filter(p => !p.deleted && !p.archived)); setTasks(st.tasks.filter(t => !t.deleted)); }).catch(() => {});
  }, [viewApp]);
  useEffect(() => {
    load();
    if (!viewApp) return;
    const t = window.setInterval(load, 45_000);
    window.addEventListener(PLAN_CHANGED_EVENT, load);
    return () => { window.clearInterval(t); window.removeEventListener(PLAN_CHANGED_EVENT, load); };
  }, [load, viewApp]);

  const project = useMemo(() => {
    if (!viewApp) return null;
    const withApp = projects.filter(p => (p.links ?? []).some(l => l.app === viewApp));
    if (ctx?.id) { const exact = withApp.find(p => p.links!.some(l => l.id === ctx.id || Object.values(l.params ?? {}).includes(ctx.id!))); if (exact) return exact; }
    return withApp.sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
  }, [projects, viewApp, ctx]);

  if (!viewApp || !project || hidden === project.id) return null;
  const toggle = async (t: PlanTask) => {
    const api = planApi(); if (!api) return;
    const now = Date.now();
    const status = t.status === 'done' ? 'next' : 'done';
    await api.sync([{ kind: 'task', doc: { ...t, status, doneAt: status === 'done' ? now : null, updatedAt: now } }]);
    window.dispatchEvent(new CustomEvent(PLAN_CHANGED_EVENT));
  };
  return <CompanionCard project={project} tasks={tasks.filter(t => t.projectId === project.id)} app={viewApp} open={open} setOpen={setOpen}
    onClose={() => setHidden(project.id)} onToggle={toggle} onOpenLink={openPlanLink}
    onOpenPlan={id => window.dispatchEvent(new CustomEvent('plajah:openPlan', { detail: { projectId: id } }))} />;
}


