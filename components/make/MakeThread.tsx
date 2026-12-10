// components/make/MakeThread.tsx — Design A: the full conversation. Aria turns what you say into a plan,
// you change it or press Run it, results appear under the step that made them.
import React, { useEffect, useRef, useState } from 'react';
import { Mic, X, Sparkles } from 'lucide-react';
import { useMakeSession } from './useMakeSession';
import { Composer, PlanCard, brandGrad } from './parts';
import { useMakeEngine } from './engine';
import { whatItMakes } from '../../services/make/money';
import type { MakeContext, MakeOutput, MakeRun } from '../../services/make/types';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

const ROOM_NAME: Record<string, string> = { photos: 'Photos', fabula: 'Fabula', chora: 'Chora', tela: CANVAS_BRAND, aria: 'Aria', app: 'Plajah' };

export default function MakeThread({ ctx, onUse, useLabel, onClose, initialText }: {
  ctx: MakeContext; onUse?: (o: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  useLabel?: string; onClose?: () => void; initialText?: string;
}) {
  const s = useMakeSession(ctx, { onUse });
  const engine = useMakeEngine();
  const [recent, setRecent] = useState<MakeRun[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => engine.history.subscribe(r => setRecent(r.slice(0, 6))), [engine]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [s.messages.length, s.runs]);
  const sentInitial = useRef(false);
  useEffect(() => { if (initialText && !sentInitial.current) { sentInitial.current = true; s.send(initialText); } }, [initialText]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = s.activeId ? s.runs[s.activeId] : undefined;
  const title = active?.title ?? 'New make';
  const lane = s.caps.planner ? 'Gemma · this PC' : 'Plajah planner';

  return (
    <div className="h-full w-full bg-[#020202] text-[#F5F3F7] grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)_320px]" style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      {/* left */}
      <aside className="hidden lg:flex flex-col gap-6 border-r border-white/[0.08] px-5 py-6 min-h-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[10px] flex items-center justify-center" style={{ background: brandGrad }}><Sparkles size={16} /></div>
          <div className="font-semibold text-lg tracking-tight">Make</div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="text-xs text-[#A9A3B3] uppercase tracking-[0.08em]">Opened from</div>
          <div className="px-3 py-2.5 rounded-xl bg-white/[0.05] border border-white/[0.08]">
            <div className="text-sm font-medium">{ctx.label ?? ROOM_NAME[ctx.source]}</div>
            {ctx.placeTarget && <div className="text-xs text-[#A9A3B3]">Results go to {ctx.placeTarget}</div>}
          </div>
        </div>
        <div className="flex flex-col gap-1 min-h-0 overflow-auto">
          <div className="text-xs text-[#A9A3B3] uppercase tracking-[0.08em] mb-1.5">Recent makes</div>
          {recent.length === 0 && <div className="text-sm text-[#8E879A] px-3">Nothing yet.</div>}
          {recent.map(r => (
            <div key={r.id} className={`px-3 py-2.5 rounded-[10px] text-sm truncate ${r.id === s.activeId ? 'bg-[#8B5CF6]/[0.14] text-white' : 'text-[#D6D1DD]'}`}>{r.title}</div>
          ))}
        </div>
        <div className="mt-auto p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex flex-col gap-1.5">
          <div className="text-[13px] text-[#A9A3B3]">Cloud credits</div>
          <div className="text-[22px] font-semibold" id="make-balance">{s.balance === null ? '—' : s.balance.toLocaleString('en-US')}</div>
          <div className="text-xs text-[#A9A3B3] leading-snug">{s.balance === null ? 'Sign in to use Plajah Cloud.' : whatItMakes(s.balance)} Local is free and unlimited.</div>
        </div>
      </aside>

      {/* thread */}
      <main className="flex flex-col min-w-0 min-h-0">
        <header className="h-16 px-6 lg:px-8 flex items-center justify-between border-b border-white/[0.08] shrink-0">
          <div className="text-base font-medium truncate">{title}</div>
          <div className="flex items-center gap-3">
            <span className="text-[13px] text-[#A9A3B3] hidden sm:inline">Aria · agent mode</span>
            {onClose && <button type="button" aria-label="Close Make" onClick={onClose} className="w-10 h-10 rounded-[10px] border border-white/[0.12] flex items-center justify-center hover:bg-white/5"><X size={16} /></button>}
          </div>
        </header>
        <div className="flex-1 overflow-auto px-5 lg:px-12 py-7 flex flex-col gap-5" aria-live="polite">
          {s.messages.length === 0 && (
            <div className="m-auto max-w-md text-center flex flex-col gap-3 items-center">
              <div className="w-12 h-12 rounded-full" style={{ background: brandGrad }} />
              <div className="text-xl font-medium">What should we make?</div>
              <div className="text-sm text-[#A9A3B3]">Say it the way you'd tell a person. I'll show you the plan and what it costs before anything runs.</div>
            </div>
          )}
          {s.messages.map(m => m.role === 'user' ? (
            <div key={m.id} className="self-end max-w-[560px] flex flex-col gap-2 items-end">
              {m.voice && <div className="flex items-center gap-1.5 text-xs text-[#A9A3B3]"><Mic size={13} />Voice · transcribed {m.voice === 'device' ? 'on this PC' : 'by your browser'}</div>}
              <div className="px-[18px] py-3.5 rounded-[18px_18px_4px_18px] bg-[#8B5CF6]/[0.18] border border-[#8B5CF6]/[0.35] text-[15px] leading-relaxed">{m.text}</div>
            </div>
          ) : (
            <div key={m.id} className="max-w-[760px] w-full flex flex-col gap-3">
              <div className="flex items-center gap-2.5"><div className="w-7 h-7 rounded-full" style={{ background: brandGrad }} /><span className="text-sm font-medium">Aria</span></div>
              <div className="text-[15px] leading-relaxed text-[#E7E3EC]">{m.text}</div>
              {m.runId && s.runs[m.runId] && (
                <PlanCard run={s.runs[m.runId]} useLabel={useLabel}
                  onRun={() => s.approve(m.runId!)} onContinue={() => s.continueRun(m.runId!)}
                  onPick={(st, i) => s.pick(m.runId!, st, i)} onUse={onUse ? o => s.use(m.runId!, o) : undefined} />
              )}
            </div>
          ))}
          {s.busy === 'planning' && <div className="text-sm text-[#A9A3B3]">Aria is planning…</div>}
          <div ref={end} />
        </div>
        <div className="px-5 lg:px-12 pt-4 pb-6 shrink-0">
          <Composer onSend={s.send} mode={s.mode} onMode={s.setMode} busy={s.busy === 'planning'} deviceVoice={s.deviceVoice} />
        </div>
      </main>

      {/* context */}
      <aside className="hidden xl:flex flex-col gap-5 border-l border-white/[0.08] px-5 py-6">
        <div className="text-xs text-[#A9A3B3] uppercase tracking-[0.08em]">What Aria is using</div>
        {ctx.refImageUrl && (
          <div className="flex flex-col gap-2.5">
            <img src={ctx.refImageUrl} alt={ctx.refLabel ?? 'Selected frame'} className="w-full rounded-xl object-cover" style={{ aspectRatio: (ctx.aspect ?? '16:9').replace(':', ' / ') }} />
            <div className="text-sm">{ctx.refLabel ?? 'Your selection'}</div>
          </div>
        )}
        <dl className="flex flex-col gap-2 text-sm">
          {ctx.aspect && <div className="flex justify-between"><dt className="text-[#A9A3B3]">Frame</dt><dd>{ctx.aspect}</dd></div>}
          {ctx.key && <div className="flex justify-between"><dt className="text-[#A9A3B3]">Key</dt><dd>{ctx.key}{ctx.bpm ? ` · ${ctx.bpm} BPM` : ''}</dd></div>}
          <div className="flex justify-between"><dt className="text-[#A9A3B3]">Voice + plan</dt><dd>{lane}</dd></div>
          <div className="flex justify-between"><dt className="text-[#A9A3B3]">This PC can make</dt><dd className="text-right">{(['image', 'edit', 'video', 'music'] as const).filter(k => s.caps[k]).join(', ') || 'nothing yet'}</dd></div>
          {active && active.plan.steps.filter(st => st.where && st.where !== 'room').map(st => (
            <div key={st.id} className="flex justify-between gap-3"><dt className="text-[#A9A3B3] truncate">{st.kind[0].toUpperCase() + st.kind.slice(1)}</dt><dd>{st.where === 'local' ? 'This PC' : 'Plajah Cloud'}</dd></div>
          ))}
        </dl>
        <div className="mt-auto text-xs text-[#A9A3B3] leading-relaxed">The same thread opens from Photos, Fabula, Chora, {CANVAS_BRAND} or by asking Aria. Everything you make is saved to Made in Photos.</div>
      </aside>
    </div>
  );
}
