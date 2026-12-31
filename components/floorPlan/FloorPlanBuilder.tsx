/**
 * Floor Plan Builder — to-scale event floor plans for planners, from a template, photos, a walkthrough video or a
 * traced venue diagram; 2D editing, 3D walkthrough, live fire/ADA/service checks, a materials list and budget
 * generated from the layout, guest seating on the same plan, conversational edits and grounded decor renders
 * across Plajah's model stack, and client review (thread, meeting, files, versions, approvals) on Plajah chat.
 */
import { ComingSoonNote } from '../ui/ComingSoonNote';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Undo2, Redo2, Box, Square, Eye, MousePointer2, Ruler, MessageSquarePlus, Layers, Printer, Download, FileText, Sparkles, Lock, Unlock, Trash2, RotateCw, Wand2, ShieldCheck, Receipt, Users, MessagesSquare, Camera, LayoutGrid, Library, Palette, Radio, Truck } from 'lucide-react';
import PlanCanvas2D, { type Tool } from './PlanCanvas2D';
import BriefPanel from './BriefPanel';
import CapturePanel from './CapturePanel';
import { LibraryPanel, CheckPanel, MaterialsPanel, SeatingPanel } from './InsightPanels';
import { AssistantPanel, DecoratePanel } from './AssistantPanel';
import ReviewPanel from './ReviewPanel';
import { LivePanel, VendorsPanel } from './OpsPanels';
import { solveSeating } from '../../services/floorPlan/seating';
import { Btn, download, usd } from './ui';
import { autoLayout } from '../../services/floorPlan/layout';
import { checkPlan, type Issue } from '../../services/floorPlan/validate';
import { buildBom, bomCsv } from '../../services/floorPlan/materials';
import { planToSvg, planToTelaDoc, printableHtml } from '../../services/floorPlan/export';
import { fixture } from '../../services/floorPlan/fixtures';
import { History, listPlans, savePlan, starterPlan } from '../../services/floorPlan/store';
import { normalizePlan, planFingerprintOf, reconcile } from '../../services/floorPlan/integrity';
import { planToDxf } from '../../services/floorPlan/cad';
import type { EventBrief, FloorPlan, Pt } from '../../services/floorPlan/model';
import type { Guest, SeatingResult } from '../../services/floorPlan/seating';
import type { ReviewEntry, PlanAttachment } from '../../services/floorPlan/review';
import type { Render } from '../../services/floorPlan/client';
import type { Snapshot } from './PlanView3D';
import { useCallOptional } from '../../contexts/CallContext';

const PlanView3D = lazy(() => import('./PlanView3D'));

type LeftTab = 'EVENT' | 'LIBRARY' | 'CAPTURE';
type RightTab = 'CHECK' | 'LIVE' | 'MATERIALS' | 'VENDORS' | 'SEATING' | 'ASSISTANT' | 'DECORATE' | 'REVIEW';
type ViewMode = '2D' | '3D' | 'EYE';

export interface FloorPlanBuilderProps {
  onBack?: () => void;
  /** Seed a new plan from an event (title, guest count, type…). */
  initialBrief?: Partial<EventBrief>;
  templateKey?: string;
  initialPlan?: FloorPlan;
  /** Opens a specific panel first (e.g. 'CAPTURE' from "build from photos"). */
  startLeft?: LeftTab;
  startRight?: RightTab;
  /**
   * Workspace mode: the plan belongs to an Event Workspace and autosaves there (Firestore, revision-guarded) instead
   * of only this browser. `revision` is the saved revision the plan was loaded at (0 for a new plan).
   */
  workspace?: { id: string; revision: number; onSaved?: (plan: FloorPlan, revision: number) => void };
}

export default function FloorPlanBuilder({ onBack, initialBrief, templateKey, initialPlan, startLeft = 'EVENT', startRight = 'CHECK', workspace }: FloorPlanBuilderProps) {
  // Every plan that enters — saved, passed in, or freshly generated — goes through the same integrity guard.
  const [plan, setPlan] = useState<FloorPlan>(() => normalizePlan(initialPlan || (initialBrief ? null : listPlans()[0]) || starterPlan(templateKey, initialBrief)).plan);
  const [integrity, setIntegrity] = useState<{ repairs: string[]; errors: string[] }>({ repairs: [], errors: [] });
  const hist = useRef(new History());
  const [, force] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('SELECT');
  const [view, setView] = useState<ViewMode>('2D');
  const [zones, setZones] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [left, setLeft] = useState<LeftTab>(startLeft);
  const [right, setRight] = useState<RightTab>(startRight);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [seating, setSeating] = useState<SeatingResult | null>(null);
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [pin, setPin] = useState<{ at: Pt; itemId?: string } | null>(null);
  const [decorAsk, setDecorAsk] = useState<string>('');
  const [toast, setToast] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const snap = useRef<Snapshot | null>(null);
  const glb = useRef<(() => Promise<Blob>) | null>(null);
  const call = useCallOptional();

  useEffect(() => {
    let unsub: (() => void) | undefined;
    import('../../services/firebase').then(({ auth }) => { unsub = auth.onAuthStateChanged(u => setSignedIn(!!u && !u.isAnonymous)); }).catch(() => setSignedIn(false));
    return () => unsub?.();
  }, []);

  // Autosave (debounced) so the planner can close the tab on site and pick up later, even offline.
  useEffect(() => { const t = setTimeout(() => savePlan(plan), 400); return () => clearTimeout(t); }, [plan]);
  // Workspace mode: save to the event in the cloud (every device, every planner), refusing to overwrite newer saves.
  const wsRev = useRef(workspace?.revision ?? 0);
  const [cloud, setCloud] = useState<'saved' | 'saving' | 'stale' | 'error' | null>(workspace ? 'saved' : null);
  const firstSave = useRef(true);
  useEffect(() => {
    if (!workspace) return;
    if (firstSave.current && workspace.revision > 0) { firstSave.current = false; return; }
    firstSave.current = false;
    setCloud('saving');
    const t = setTimeout(async () => {
      try {
        const { saveWorkspacePlan, StaleWriteError } = await import('../../services/eventWorkspace/store');
        try { wsRev.current = await saveWorkspacePlan(workspace.id, plan, wsRev.current); setCloud('saved'); workspace.onSaved?.(plan, wsRev.current); }
        catch (e) { setCloud(e instanceof StaleWriteError ? 'stale' : 'error'); }
      } catch { setCloud('error'); }
    }, 1500);
    return () => clearTimeout(t);
  }, [plan, workspace?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t); } }, [toast]);

  const onChange = useCallback((p: FloorPlan, _label?: string) => {
    // Single source of truth: edits from the canvas, the assistant (any model), capture, CAD import and restored
    // versions are all validated + repaired here before they become the plan.
    const n = normalizePlan(p);
    setIntegrity({ repairs: n.repairs, errors: n.errors });
    setPlan(cur => { hist.current.push(cur); return { ...n.plan, updatedAt: Date.now() }; });
    force(n => n + 1);
  }, []);
  const undo = () => { const p = hist.current.undo(plan); if (p) { setPlan(p); force(n => n + 1); } };
  const redo = () => { const p = hist.current.redo(plan); if (p) { setPlan(p); force(n => n + 1); } };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } if (e.key === 'Escape') { setArmed(null); setTool('SELECT'); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  const relayout = () => { const r = autoLayout(plan); onChange(r.plan, 'Re-layout'); setToast(r.capacityShortfall ? r.notes[0] : `Laid out ${r.seated} seats with pro clearances.`); };

  const report = useMemo(() => checkPlan(plan), [plan]);
  const fingerprint = useMemo(() => planFingerprintOf(plan), [plan]);
  // Cross-artifact reconciliation is heavier (re-derives sheet, BOM, Tela) — only while the Check panel is open.
  const total = useMemo(() => buildBom(plan).total, [plan]);
  const guestNames = useMemo(() => { const m: Record<string, string[]> = {}; if (seating) for (const g of guests) { const t = seating.assign[g.id]; if (t) (m[t] ||= []).push(g.name); } return m; }, [guests, seating]);
  const errors = report.issues.filter(i => i.severity === 'ERROR').length, warns = report.issues.filter(i => i.severity === 'WARN').length;

  const focusIssue = (i: Issue) => { if (i.itemIds?.length) { setSelected(i.itemIds); setView('2D'); } };
  const exportsFor = () => [
    { name: `${slug(plan)}_crew_sheet.svg`, blob: new Blob([planToSvg(plan, { width: 2000 })], { type: 'image/svg+xml' }), kind: 'EXPORT' as PlanAttachment['kind'] },
    { name: `${slug(plan)}_materials.csv`, blob: new Blob([bomCsv(plan)], { type: 'text/csv' }), kind: 'EXPORT' as PlanAttachment['kind'] },
  ];
  const openInTela = async () => {
    try {
      const { auth } = await import('../../services/firebase');
      const { saveTelaDoc } = await import('../../services/telaStore');
      const doc = planToTelaDoc(plan, auth.currentUser?.uid || 'local');
      await saveTelaDoc(doc);
      window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { docId: doc.id } }));
      setToast('Opened in Tela: plan, materials and setup brief.');
    } catch (e: any) { setToast(e?.message || 'Could not open Tela.'); }
  };
  const printPacket = () => { const w = window.open('', '_blank'); if (!w) { setToast('Allow pop-ups to print the setup packet.'); return; } w.document.write(printableHtml(plan)); w.document.close(); };
  const startMeeting = async (roomId: string) => {
    if (!call) throw new Error('Open the planner inside Plajah to start a video meeting.');
    const { reviewRoom } = await import('../../services/floorPlan/reviewService');
    await call.placeCall(await reviewRoom(roomId) as any, 'VIDEO');
  };
  const saveRender = async (r: Render, share: boolean) => {
    try {
      const blob = r.img ? await (await fetch(`data:${r.img.mimeType};base64,${r.img.data}`)).blob() : await (await fetch(r.url!)).blob();
      const s = await import('../../services/floorPlan/reviewService');
      const att = await s.uploadPlanFile(plan.id, blob, `render_${Date.now()}.${blob.type.includes('png') ? 'png' : 'jpg'}`, 'RENDER');
      onChange({ ...plan, attachments: [...(plan.attachments || []), att] }, 'Save render');
      if (share) { if (!plan.reviewRoomId) { setRight('REVIEW'); setToast('Create the review thread first.'); return; } await s.sendFileToThread(plan.reviewRoomId, att, `Render — ${r.ask.slice(0, 80)}`); }
      setToast(share ? 'Render sent to the review thread.' : 'Render saved to plan files.');
    } catch (e: any) { setToast(e?.message || 'Could not save the render.'); }
  };
  const attachLocal = (file: File, kind: 'PHOTO' | 'VIDEO' | 'VENUE_DIAGRAM') => {
    if (!signedIn) return;
    import('../../services/floorPlan/reviewService').then(s => s.uploadPlanFile(plan.id, file, file.name, kind)).then(att => setPlan(p => ({ ...p, attachments: [...(p.attachments || []), att] }))).catch(() => { /* capture still works without upload */ });
  };

  const sel = plan.items.filter(i => selected.includes(i.id));
  const one = sel.length === 1 ? sel[0] : null;

  const LEFT: { key: LeftTab; label: string; icon: React.ReactNode }[] = [{ key: 'EVENT', label: 'Event', icon: <LayoutGrid size={13} /> }, { key: 'LIBRARY', label: 'Library', icon: <Library size={13} /> }, { key: 'CAPTURE', label: 'Capture', icon: <Camera size={13} /> }];
  const RIGHT: { key: RightTab; label: string; icon: React.ReactNode; badge?: string }[] = [
    { key: 'CHECK', label: 'Check', icon: <ShieldCheck size={13} />, badge: errors ? String(errors) : undefined },
    { key: 'LIVE', label: 'Live', icon: <Radio size={13} />, badge: plan.links?.eviteId || plan.links?.eventId ? '•' : undefined },
    { key: 'MATERIALS', label: 'Materials', icon: <Receipt size={13} /> },
    { key: 'VENDORS', label: 'Vendors', icon: <Truck size={13} /> },
    { key: 'SEATING', label: 'Seating', icon: <Users size={13} /> },
    { key: 'ASSISTANT', label: 'Assistant', icon: <Sparkles size={13} /> },
    { key: 'DECORATE', label: 'Decorate', icon: <Palette size={13} /> },
    { key: 'REVIEW', label: 'Review', icon: <MessagesSquare size={13} /> },
  ];

  return (
    <div className="flex h-full min-h-[640px] flex-col bg-[#08080d] text-white">
      <ComingSoonNote className="px-3 pt-2 text-white/70">Check measurements and fire exits with your venue before you rely on a plan.</ComingSoonNote>
      {/* Toolbar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-[#0c0c14]/95 px-3 py-2">
        {onBack && <button type="button" onClick={onBack} aria-label="Back" className="p-1 text-white/50 hover:text-white"><ArrowLeft size={16} /></button>}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[13px] font-black tracking-wide">{plan.brief.title}</h1>
          <p className="truncate text-[10px] text-white/45">{plan.brief.guestCount} guests · {report.stats.seats} seats · {plan.rooms.map(r => r.name).join(' + ')} · est. {usd(total)}</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
          {(['2D', '3D', 'EYE'] as ViewMode[]).map(v => <button key={v} type="button" onClick={() => setView(v)} className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${view === v ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}>{v === '2D' ? <Square size={11} /> : v === '3D' ? <Box size={11} /> : <Eye size={11} />}{v === 'EYE' ? 'Eye level' : v}</button>)}
        </div>
        {view === '2D' && <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
          {([['SELECT', <MousePointer2 key="s" size={12} />, 'Select & move (R rotate, L lock, Del delete)'], ['MEASURE', <Ruler key="m" size={12} />, 'Measure'], ['COMMENT', <MessageSquarePlus key="c" size={12} />, 'Pin a comment']] as [Tool, React.ReactNode, string][]).map(([t, ic, title]) => <button key={t} type="button" title={title} aria-label={title} onClick={() => { setTool(t); if (t === 'COMMENT') setRight('REVIEW'); }} className={`rounded-md p-1.5 ${tool === t ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}>{ic}</button>)}
          <button type="button" title="Show use zones & door keep-outs" aria-label="Toggle zones" onClick={() => setZones(z => !z)} className={`rounded-md p-1.5 ${zones ? 'bg-[#7c5cff] text-white' : 'text-white/55 hover:text-white'}`}><Layers size={12} /></button>
        </div>}
        <div className="flex items-center gap-1">
          <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!hist.current.canUndo} onClick={undo} className="rounded-md p-1.5 text-white/60 hover:text-white disabled:opacity-30"><Undo2 size={14} /></button>
          <button type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!hist.current.canRedo} onClick={redo} className="rounded-md p-1.5 text-white/60 hover:text-white disabled:opacity-30"><Redo2 size={14} /></button>
        </div>
        <Btn onClick={relayout} title="Rebuild the layout with pro planning rules"><Wand2 size={12} /> Auto-layout</Btn>
        <Btn onClick={printPacket} title="Crew diagram, materials list and rule check"><Printer size={12} /> Print packet</Btn>
        <Btn onClick={() => download(`${slug(plan)}.svg`, planToSvg(plan, { width: 2000 }), 'image/svg+xml')} title="To-scale diagram"><Download size={12} /> SVG</Btn>
        <Btn onClick={() => download(`${slug(plan)}.dxf`, planToDxf(plan), 'application/dxf')} title="CAD drawing (DXF, feet, AIA layers) for AutoCAD / Vectorworks / Vivien"><Download size={12} /> DXF</Btn>
        {view !== '2D' && <Btn onClick={async () => { try { if (glb.current) download(`${slug(plan)}.glb`, await glb.current(), 'model/gltf-binary'); } catch (e: any) { setToast(e?.message || 'GLB export failed.'); } }} title="3D model (glTF binary) for Blender, Unreal, Vectorworks, AR"><Download size={12} /> GLB</Btn>}
        <Btn onClick={openInTela} title="Open as a Tutto document"><FileText size={12} /> Tutto</Btn>
        <button type="button" onClick={() => setRight('CHECK')} className={`rounded-full px-2.5 py-1 text-[10px] font-black ${errors ? 'bg-red-500/20 text-red-300' : warns ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`}>{errors ? `${errors} issue${errors > 1 ? 's' : ''}` : warns ? `${warns} warning${warns > 1 ? 's' : ''}` : 'All checks pass'}</button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left */}
        <aside className="order-2 flex max-h-[50vh] w-full flex-col border-white/[0.07] lg:order-1 lg:max-h-none lg:w-[300px] lg:border-r">
          <nav className="flex gap-1 border-b border-white/[0.07] p-1.5">{LEFT.map(t => <button key={t.key} type="button" onClick={() => setLeft(t.key)} className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-[10px] font-bold ${left === t.key ? 'bg-white/10 text-white' : 'text-white/45 hover:text-white'}`}>{t.icon}{t.label}</button>)}</nav>
          <div className="flex-1 overflow-y-auto p-3">
            {left === 'EVENT' && <BriefPanel plan={plan} onChange={onChange} onRelayout={relayout} />}
            {left === 'LIBRARY' && <LibraryPanel armed={armed} onArm={id => { setArmed(id); setTool('SELECT'); setView('2D'); }} />}
            {left === 'CAPTURE' && <CapturePanel plan={plan} onChange={(p, l) => { onChange(p, l); if (!p.items.length) setTimeout(() => setPlan(cur => autoLayout(cur).plan), 0); }} onAttach={attachLocal} />}
          </div>
        </aside>

        {/* Canvas */}
        <main className="relative order-1 min-h-[420px] flex-1 lg:order-2">
          {view === '2D'
            ? <PlanCanvas2D plan={plan} onChange={onChange} selected={[...selected, ...highlight]} onSelect={setSelected} issues={report.issues} comments={entries.filter((e): e is any => e.kind === 'COMMENT') as any} tool={tool} onComment={(at, itemId) => { setPin({ at, itemId }); setRight('REVIEW'); }} showZones={zones} dropFixture={armed} onDropped={() => setArmed(null)} guestNames={guestNames} />
            : <Suspense fallback={<div className="grid h-full place-items-center text-[12px] text-white/50">Loading 3D…</div>}><PlanView3D plan={plan} eyeLevel={view === 'EYE'} onReady={(s, g) => { snap.current = s; glb.current = g; }} /></Suspense>}
          {armed && <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-[#FF8C00] px-3 py-1 text-[11px] font-bold text-black">Click the plan to place {fixture(armed).name} · Esc to cancel</div>}
          {pin && <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-black">Pin placed — write the comment in Review</div>}
          {one && view === '2D' && (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#11111a]/95 px-3 py-2 shadow-2xl backdrop-blur">
              <span className="text-[11px] font-bold">{one.label || fixture(one.fixtureId).name}{one.tableNumber ? ` · Table ${one.tableNumber}` : ''}</span>
              {fixture(one.fixtureId).category === 'TABLE' && <label className="flex items-center gap-1 text-[10px] text-white/55">Seats<input type="number" min={0} max={fixture(one.fixtureId).maxSeats ?? 12} value={one.seats ?? 0} onChange={e => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, seats: Math.max(0, Math.min(fixture(one.fixtureId).maxSeats ?? 12, Number(e.target.value) || 0)) } : i)) }, 'Seats')} className="w-12 rounded bg-white/10 px-1 py-0.5 text-white" /></label>}
              {fixture(one.fixtureId).category === 'TABLE' && <input type="color" aria-label="Linen colour for this table" value={one.linen?.color || plan.brief.linenColor} onChange={e => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, linen: { ...(i.linen || {}), color: e.target.value } } : i)) }, 'Linen')} className="h-6 w-7 bg-transparent" />}
              {(fixture(one.fixtureId).pricePerSqFt || fixture(one.fixtureId).category === 'DANCE') && <label className="flex items-center gap-1 text-[10px] text-white/55">W<input type="number" value={one.w ?? fixture(one.fixtureId).w} onChange={e => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, w: Math.max(3, Number(e.target.value) || 3) } : i)) }, 'Resize')} className="w-12 rounded bg-white/10 px-1 py-0.5 text-white" />D<input type="number" value={one.d ?? fixture(one.fixtureId).d} onChange={e => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, d: Math.max(3, Number(e.target.value) || 3) } : i)) }, 'Resize')} className="w-12 rounded bg-white/10 px-1 py-0.5 text-white" /></label>}
              <button type="button" title="Rotate 15°" aria-label="Rotate" onClick={() => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, rot: (i.rot + 15) % 360 } : i)) }, 'Rotate')} className="p-1 text-white/60 hover:text-white"><RotateCw size={13} /></button>
              <button type="button" title={one.locked ? 'Unlock' : 'Lock (auto-layout keeps it)'} aria-label="Lock" onClick={() => onChange({ ...plan, items: plan.items.map(i => (i.id === one.id ? { ...i, locked: !i.locked } : i)) }, 'Lock')} className="p-1 text-white/60 hover:text-white">{one.locked ? <Lock size={13} /> : <Unlock size={13} />}</button>
              <button type="button" title="Delete" aria-label="Delete" onClick={() => { onChange({ ...plan, items: plan.items.filter(i => i.id !== one.id) }, 'Delete'); setSelected([]); }} className="p-1 text-white/60 hover:text-red-300"><Trash2 size={13} /></button>
            </div>
          )}
          {cloud && cloud !== 'saved' && <div role="status" className={`absolute left-3 top-3 rounded-full px-3 py-1 text-[11px] font-bold ${cloud === 'saving' ? 'bg-white/10 text-white/70' : 'bg-amber-400 text-black'}`}>
            {cloud === 'saving' ? 'Saving to the event…' : cloud === 'stale' ? <>Another planner saved this plan. <button type="button" className="underline" onClick={async () => { const { loadWorkspacePlan } = await import('../../services/eventWorkspace/store'); const r = workspace && await loadWorkspacePlan(workspace.id, plan.id); if (r) { wsRev.current = r.revision; firstSave.current = true; setPlan(r.plan); setCloud('saved'); } }}>Load their version</button></> : 'Not saved to the event — check your connection (kept on this device).'}
          </div>}
          {toast && <div role="status" className="absolute bottom-3 right-3 max-w-xs rounded-xl bg-white px-3 py-2 text-[11px] font-semibold text-black shadow-2xl">{toast}</div>}
        </main>

        {/* Right */}
        <aside className="order-3 flex max-h-[60vh] w-full flex-col border-white/[0.07] lg:max-h-none lg:w-[360px] lg:border-l">
          <nav className="grid grid-cols-4 gap-0.5 border-b border-white/[0.07] p-1.5">{RIGHT.map(t => <button key={t.key} type="button" onClick={() => setRight(t.key)} title={t.label} className={`relative flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[9px] font-bold ${right === t.key ? 'bg-white/10 text-white' : 'text-white/45 hover:text-white'}`}>{t.icon}{t.label}{t.badge && <span className="absolute right-1 top-0.5 rounded-full bg-red-500 px-1 text-[8px] text-white">{t.badge}</span>}</button>)}</nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {right === 'CHECK' && <CheckPanel report={report} onFocus={focusIssue} consistency={{ fingerprint, mismatches: reconcile(plan), repairs: integrity.repairs, errors: integrity.errors }} />}
            {right === 'LIVE' && <LivePanel plan={plan} onChange={onChange} signedIn={signedIn} onGuests={g => { setGuests(g); setSeating(g.length ? solveSeating(plan, g) : null); setRight('SEATING'); }} />}
            {right === 'VENDORS' && <VendorsPanel plan={plan} onChange={onChange} signedIn={signedIn} />}
            {right === 'MATERIALS' && <MaterialsPanel plan={plan} onChange={onChange} onHighlight={setHighlight} />}
            {right === 'SEATING' && <SeatingPanel plan={plan} guests={guests} setGuests={setGuests} result={seating} setResult={setSeating} />}
            {right === 'ASSISTANT' && <AssistantPanel plan={plan} onChange={onChange} onDecorate={ask => { setDecorAsk(ask); setRight('DECORATE'); if (view === '2D') setView('EYE'); }} />}
            {right === 'DECORATE' && <DecoratePanel plan={plan} fingerprint={fingerprint} initialAsk={decorAsk} snapshot={view !== '2D' ? () => snap.current?.(1280) || null : null} need3D={() => setView('EYE')} onSaveRender={signedIn ? r => void saveRender(r, false) : undefined} onShareRender={signedIn ? r => void saveRender(r, true) : undefined} />}
            {right === 'REVIEW' && <ReviewPanel plan={plan} onChange={onChange} signedIn={signedIn} onStartMeeting={startMeeting} pendingPin={pin} clearPin={() => { setPin(null); setTool('SELECT'); }} entries={entries} setEntries={setEntries} exportsFor={exportsFor} />}
          </div>
        </aside>
      </div>
    </div>
  );
}

const slug = (p: FloorPlan) => p.brief.title.replace(/[^\w-]+/g, '_').slice(0, 60) || 'floor_plan';
