// components/make/SparkBar.tsx — Design B: a bar over the room you're in. It reads the room (key, tempo,
// selection, frame) so there is nothing to set; results come up in a tray and drag straight into the room.
import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Maximize2, X } from 'lucide-react';
import { useMakeSession } from './useMakeSession';
import { MicButton, ModeSwitch, PlanCard } from './parts';
import type { MakeContext, MakeOutput } from '../../services/make/types';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export const MAKE_DRAG_TYPE = 'application/x-plajah-make-output';

export default function SparkBar({ ctx, onUse, useLabel, onClose, onExpand }: {
  ctx: MakeContext; onUse?: (o: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  useLabel?: string; onClose: () => void; onExpand?: (text: string) => void;
}) {
  const s = useMakeSession(ctx, { onUse });
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const run = s.activeId ? s.runs[s.activeId] : undefined;
  const lastAria = [...s.messages].reverse().find(m => m.role === 'aria');
  const send = (t = text, by?: 'device' | 'browser') => { if (!t.trim()) return; s.send(t, by); setText(''); };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[10060] flex flex-col items-center gap-3 px-3 pb-6 sm:pb-12 pointer-events-none" style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      {(run || s.busy === 'planning') && (
        <section aria-label="What Spark made" className="pointer-events-auto w-full max-w-[860px] max-h-[60vh] overflow-auto rounded-[20px] bg-[#120E18]/[0.92] backdrop-blur-xl border border-white/[0.12] p-4 sm:p-5 flex flex-col gap-3.5 shadow-[0_30px_80px_rgba(0,0,0,0.6)] text-[#F5F3F7]">
          <div className="flex items-start justify-between gap-3">
            <div className="text-[15px] font-medium">{s.busy === 'planning' ? 'Planning…' : lastAria?.text}</div>
            {onExpand && <button type="button" aria-label="Open as a full conversation" onClick={() => onExpand(run?.request ?? '')} className="w-9 h-9 shrink-0 rounded-lg border border-white/[0.12] flex items-center justify-center hover:bg-white/5"><Maximize2 size={15} /></button>}
          </div>
          {run && (
            <div onDragStart={e => {
              const img = (e.target as HTMLElement).closest('button')?.querySelector('img,video,audio') as HTMLImageElement | null;
              if (img?.src) { e.dataTransfer.setData(MAKE_DRAG_TYPE, JSON.stringify({ url: img.src })); e.dataTransfer.setData('text/uri-list', img.src); }
            }}>
              <PlanCard compact run={run} useLabel={useLabel}
                onRun={() => s.approve(run.id)} onContinue={() => s.continueRun(run.id)}
                onPick={(st, i) => s.pick(run.id, st, i)} onUse={onUse ? o => s.use(run.id, o) : undefined} />
            </div>
          )}
          <div className="text-[13px] text-[#A9A3B3]">Drag a result into the {ctx.source === 'chora' ? 'track' : ctx.source === 'fabula' ? 'timeline' : 'page'}, or say what to change.</div>
        </section>
      )}

      <form onSubmit={e => { e.preventDefault(); send(); }}
        className="pointer-events-auto w-full max-w-[860px] h-[68px] rounded-[34px] bg-[#181220]/[0.95] backdrop-blur-xl border border-[#C4B5FD]/40 flex items-center gap-2 sm:gap-3 pl-5 pr-2.5 shadow-[0_20px_60px_rgba(139,92,246,0.25)] text-[#F5F3F7]">
        <Sparkles size={20} className="text-[#E040FB] shrink-0" aria-hidden="true" />
        <label htmlFor="spark-input" className="sr-only">Ask Spark</label>
        <input id="spark-input" ref={input} value={text} onChange={e => setText(e.target.value)} autoComplete="off"
          placeholder={ctx.source === 'chora' ? 'Add a soft pad under the intro…' : ctx.source === 'fabula' ? 'An opening shot for this cut…' : 'What should we make?'}
          className="flex-1 min-w-0 bg-transparent outline-none text-base placeholder:text-[#8E879A]" />
        <div className="hidden sm:block"><ModeSwitch compact mode={s.mode} onChange={s.setMode} /></div>
        <MicButton size={48} deviceVoice={s.deviceVoice} onPartial={setText} onText={(t, by) => send(t, by)} />
        <button type="button" aria-label="Close Spark" onClick={onClose} className="w-10 h-10 rounded-full flex items-center justify-center text-[#A9A3B3] hover:text-white"><X size={16} /></button>
      </form>
      <div className="pointer-events-none text-xs text-[#A9A3B3] text-center">Alt + Space anywhere · the same bar in Photos, Fabula, Chora, {CANVAS_BRAND} and Aria</div>
    </div>
  );
}
