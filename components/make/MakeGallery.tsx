// components/make/MakeGallery.tsx — Design C: Photos › Made. Every run, grouped, with where it ran and
// what it cost. Pick a result to refine it or start a project from it. The gallery lives only in Photos.
import React, { useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { useMakeEngine } from './engine';
import { useMakeSession } from './useMakeSession';
import { MicButton, OutputTile, PlanCard, modeHint } from './parts';
import { fromLabel } from '../../services/make/history';
import { creditsLine } from '../../services/make/money';
import { getEngine } from '../../services/genCloud/catalog';
import type { MakeContext, MakeOutput, MakeRun } from '../../services/make/types';
import type { ShelfSource } from '../../services/make/partShelf';
import PartsShelf from '../parts/PartsShelf';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

type Filter = 'all' | 'images' | 'motion' | 'starred' | 'rooms' | 'parts';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All runs' }, { id: 'images', label: 'Images' }, { id: 'motion', label: 'Motion' }, { id: 'starred', label: 'Starred' }, { id: 'rooms', label: 'From other apps' },
];
export type ProjectTarget = 'tela' | 'fabula' | 'chora' | 'merch';
const TARGETS: { id: ProjectTarget; label: (o: MakeOutput) => string }[] = [
  { id: 'tela', label: () => `Design in ${CANVAS_BRAND}` },
  { id: 'fabula', label: o => (o.mime.startsWith('video') ? 'Cut it in Fabula' : 'Video project in Fabula') },
  { id: 'merch', label: () => 'Product in Merch' },
];

const engineLabel = (id?: string) => (id ? getEngine(id)?.name ?? id : undefined);

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const whereOf = (r: MakeRun) => {
  const w = new Set(r.outputs.map(o => o.where));
  return w.has('cloud') && w.has('local') ? 'this PC + cloud' : w.has('cloud') ? 'cloud' : 'this PC';
};

export default function MakeGallery({ onStartProject, targets, partsSource }: {
  onStartProject?: (target: ProjectTarget, o: MakeOutput, run: MakeRun) => void; targets?: ProjectTarget[];
  /** Where saved game parts live; when given, a "3D parts" tab shows them on their own organised shelf. */
  partsSource?: ShelfSource;
}) {
  const engine = useMakeEngine();
  const [runs, setRuns] = useState<MakeRun[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<{ runId: string; url: string } | null>(null);
  const [text, setText] = useState('');
  useEffect(() => engine.history.subscribe(setRuns), [engine]);

  const selRun = sel ? runs.find(r => r.id === sel.runId) : undefined;
  const selOut = selRun?.outputs.find(o => o.url === sel!.url);
  const ctx: MakeContext = { source: 'photos', aspect: '4:5', refImageUrl: selOut && !selOut.mime.startsWith('video') ? selOut.url : undefined, refLabel: selRun ? `“${selRun.title}”` : undefined };
  const s = useMakeSession(ctx);
  const live = s.activeId ? s.runs[s.activeId] : undefined;
  const liveRunning = live && Object.values(live.status).some(x => x !== 'done');

  // Photos is the image + motion HQ: music and voice stay in Chora / Fabula.
  const visual = (o: MakeOutput) => o.where !== 'room' && (o.mime.startsWith('image') || o.mime.startsWith('video'));
  const shown = useMemo(() => runs.filter(r => r.outputs.some(visual)).filter(r =>
    filter === 'images' ? r.outputs.some(o => o.mime.startsWith('image'))
      : filter === 'motion' ? r.outputs.some(o => o.mime.startsWith('video'))
      : filter === 'starred' ? r.starred
      : filter === 'rooms' ? r.source !== 'photos'
      : true), [runs, filter]);

  const star = (r: MakeRun) => engine.history.put({ ...r, starred: !r.starred });
  const refine = (label: string, ask: string) => selRun && s.send(ask, undefined, { title: `${selRun.title} · ${label.toLowerCase()}`, parentRunId: selRun.id });
  const send = (t = text, by?: 'device' | 'browser') => { if (!t.trim()) return; s.send(t, by); setText(''); };

  return (
    <div className={`h-full w-full bg-[#020202] text-[#F5F3F7] grid grid-cols-1 ${filter === 'parts' && partsSource ? '' : 'lg:grid-cols-[minmax(0,1fr)_340px]'}`} style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <main className="flex flex-col min-w-0 min-h-0">
        <div className="px-5 lg:px-7 pt-5 pb-4 flex flex-col gap-3 border-b border-white/[0.08]">
          <form onSubmit={e => { e.preventDefault(); send(); }} className="min-h-[60px] rounded-[18px] bg-white/[0.05] border border-white/[0.12] flex items-center gap-2.5 pl-[18px] pr-2 py-2 flex-wrap">
            <label htmlFor="gallery-make" className="sr-only">Describe what to make</label>
            <input id="gallery-make" value={text} onChange={e => setText(e.target.value)} autoComplete="off"
              placeholder={selOut ? `Change “${selRun?.title}”… or describe something new` : 'Describe it, or talk — Aria plans the rest'}
              className="flex-1 min-w-[200px] bg-transparent outline-none text-[15px] placeholder:text-[#8E879A]" />
            <select aria-label="Where it runs" value={s.mode} onChange={e => s.setMode(e.target.value as any)} title={modeHint(s.mode)}
              className="h-8 rounded-2xl bg-white/[0.07] px-3 text-[13px] text-[#D6D1DD] outline-none">
              <option value="auto">Auto · free on this PC when it can</option><option value="local">This PC only</option><option value="cloud">Cloud</option>
            </select>
            <MicButton deviceVoice={s.deviceVoice} onPartial={setText} onText={(t, by) => send(t, by)} />
            <button type="submit" className="h-11 px-5 rounded-xl bg-[#8B5CF6] text-white text-sm font-semibold">Make</button>
          </form>
          <div role="group" aria-label="Filter" className="flex gap-2 flex-wrap">
            {[...FILTERS, ...(partsSource ? [{ id: 'parts' as Filter, label: '3D parts' }] : [])].map(f => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
                className={`h-8 px-3.5 rounded-2xl text-[13px] ${filter === f.id ? 'bg-[#F5F3F7] text-black' : 'border border-white/[0.14] text-[#D6D1DD] hover:bg-white/5'}`}>{f.label}</button>
            ))}
          </div>
        </div>

        {filter === 'parts' && partsSource ? (
          <div className="flex-1 min-h-0"><PartsShelf source={partsSource} reloadKey={runs.length} /></div>
        ) : (
        <div className="flex-1 overflow-auto px-5 lg:px-7 py-5 flex flex-col gap-7">
          {live && (liveRunning || s.busy) && (
            <section className="flex flex-col gap-2.5" aria-label="Making now">
              <div className="text-sm text-[#E7E3EC]">{[...s.messages].reverse().find(m => m.role === 'aria')?.text}</div>
              <PlanCard compact run={live} onRun={() => s.approve(live.id)} onContinue={() => s.continueRun(live.id)} onPick={(st, i) => s.pick(live.id, st, i)} />
            </section>
          )}
          {s.busy === 'planning' && <div className="text-sm text-[#A9A3B3]">Aria is planning…</div>}
          {shown.length === 0 && !live && <div className="m-auto text-center text-[#A9A3B3] max-w-sm">Everything you make in any Plajah app lands here, grouped by run. Describe something above to start.</div>}
          {shown.map(r => {
            const outs = r.outputs.filter(visual);
            const engineName = engineLabel(r.plan.steps.filter(st => st.engine).map(st => st.engine).at(-1));
            return (
              <section key={r.id} className="flex flex-col gap-3">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <h2 className="m-0 text-base font-medium">{r.title}</h2>
                  <span className="text-[13px] text-[#A9A3B3]">
                    {[r.parentRunId ? `From “${runs.find(x => x.id === r.parentRunId)?.title ?? 'an earlier run'}”` : '', fromLabel(r), `${outs.length} ${outs.length === 1 ? 'result' : 'results'}`, engineName, whereOf(r), r.creditsSpent ? creditsLine(r.creditsSpent) : 'free', ago(r.createdAt)].filter(Boolean).join(' · ')}
                  </span>
                  <button type="button" aria-pressed={!!r.starred} aria-label={r.starred ? 'Unstar run' : 'Star run'} onClick={() => star(r)} className="ml-auto w-9 h-9 rounded-lg flex items-center justify-center text-[#A9A3B3] hover:text-white">
                    <Star size={16} fill={r.starred ? '#C4B5FD' : 'none'} color={r.starred ? '#C4B5FD' : 'currentColor'} />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
                  {outs.map((o, k) => (
                    <OutputTile key={o.url + k} o={o} label={`${r.title}, result ${k + 1}`} aspect={r.plan.steps.find(st => st.id === o.stepId)?.aspect ?? '4:5'}
                      selected={sel?.url === o.url} onSelect={() => setSel({ runId: r.id, url: o.url })} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        )}
      </main>

      <aside aria-label="Selected result" className={`hidden ${filter === 'parts' && partsSource ? '' : 'lg:flex'} flex-col gap-4 border-l border-white/[0.08] px-5 py-5 overflow-auto`}>
        {!selOut || !selRun ? (
          <div className="m-auto text-center text-sm text-[#A9A3B3] max-w-[240px]">Pick a result to refine it or start a project from it.</div>
        ) : (
          <>
            <OutputTile o={selOut} label={selRun.title} aspect={selRun.plan.steps.find(st => st.id === selOut.stepId)?.aspect ?? '4:5'} />
            <div className="flex flex-col gap-1">
              <div className="text-[15px] font-medium">{selRun.title}</div>
              <div className="text-[13px] text-[#A9A3B3]">
                {[engineLabel(selRun.plan.steps.find(st => st.id === selOut.stepId)?.engine), selOut.where === 'local' ? 'This PC · free' : 'Plajah Cloud', ago(selRun.createdAt)].filter(Boolean).join(' · ')}
              </div>
              <div className="text-[13px] text-[#8E879A] line-clamp-3">“{selRun.request}”</div>
            </div>
            {!selOut.mime.startsWith('video') && (
              <div className="grid grid-cols-2 gap-2">
                {[['Variations', 'variations of this image'], ['Upscale 4×', 'upscale this image'], ['Expand', 'expand this image'], ['Animate', 'animate this image, 6 seconds, slow push in']].map(([label, ask]) => (
                  <button key={label} type="button" onClick={() => refine(label, ask)} className="h-11 rounded-xl border border-white/[0.12] bg-white/[0.04] text-sm hover:bg-white/[0.08]">{label}</button>
                ))}
              </div>
            )}
            <div className="h-px bg-white/[0.08]" />
            <div className="flex flex-col gap-2">
              <div className="text-xs text-[#A9A3B3] uppercase tracking-[0.08em]">Start a project from this</div>
              {TARGETS.filter(t => !targets || targets.includes(t.id)).map((t, i) => (
                <button key={t.id} type="button" onClick={() => onStartProject?.(t.id, selOut, selRun)}
                  className={`h-12 rounded-xl px-3.5 text-left text-sm ${i === 0 ? 'bg-[#8B5CF6]/[0.16] border border-[#8B5CF6]/40' : 'bg-white/[0.04] border border-white/[0.12]'} hover:bg-white/[0.08]`}>{t.label(selOut)}</button>
              ))}
            </div>
            <div className="mt-auto text-xs text-[#A9A3B3] leading-relaxed">Every run keeps its request, settings and where it ran, so any result can be remade or branched later.</div>
          </>
        )}
      </aside>
    </div>
  );
}
