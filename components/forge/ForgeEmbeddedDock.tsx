/**
 * ForgeEmbeddedDock — Modal / inline Plajah Forge drawer opened from any creative room
 * (Lorea Comics, Tutto/Tela, Fabula, Chora, Aria) via openMake() or Alt+Space.
 * Keeps the user's current room context, passes generated assets straight back via `onUse`,
 * and offers both "Forge Studio (Models)" and "Aria Thread" modes seamlessly.
 */
import React, { useState } from 'react';
import { Sparkles, MessageSquare, X } from 'lucide-react';
import type { MakeContext, MakeOutput } from '../../services/make/types';
import PlajahForgeWorkspace from './PlajahForgeWorkspace';
import MakeThread from '../make/MakeThread';

interface ForgeEmbeddedDockProps {
  ctx: MakeContext;
  onUse?: (outputs: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  useLabel?: string;
  initialText?: string;
  onClose: () => void;
}

const ForgeEmbeddedDock: React.FC<ForgeEmbeddedDockProps> = ({
  ctx,
  onUse,
  useLabel,
  initialText,
  onClose,
}) => {
  const [mode, setMode] = useState<'forge' | 'aria'>('forge');

  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden"
      style={{ background: 'var(--bg-color, #07060b)', color: 'var(--pj-text)' }}
    >
      {/* Top dock switcher */}
      <header
        className="h-14 shrink-0 px-4 border-b flex items-center justify-between gap-3"
        style={{ borderColor: 'var(--pj-border)', background: 'var(--pj-glass-1)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-extrabold" style={{ background: 'var(--pj-grad-warm)' }}>
            F
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-bold leading-tight truncate" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              Plajah Forge {ctx.label ? `· ${ctx.label}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-full border" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
          <button
            type="button"
            onClick={() => setMode('forge')}
            className="h-8 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5"
            style={{
              background: mode === 'forge' ? 'var(--pj-grad-brand)' : 'transparent',
              color: mode === 'forge' ? '#fff' : 'var(--pj-text-2)',
            }}
          >
            <Sparkles size={13} /> Forge Workspace
          </button>
          <button
            type="button"
            onClick={() => setMode('aria')}
            className="h-8 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5"
            style={{
              background: mode === 'aria' ? 'var(--pj-glass-4)' : 'transparent',
              color: mode === 'aria' ? 'var(--pj-text)' : 'var(--pj-text-2)',
            }}
          >
            <MessageSquare size={13} /> Aria Thread
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Plajah Forge"
          className="w-9 h-9 rounded-full border flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
          style={{ borderColor: 'var(--pj-border-strong)' }}
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 min-h-0">
        {mode === 'forge' ? (
          <PlajahForgeWorkspace
            context={ctx}
            onUseOutput={async (outs, meta) => {
              if (onUse) {
                await onUse(outs, meta);
                onClose();
              }
            }}
            useLabel={useLabel || (ctx.label ? `Use in ${ctx.label}` : 'Use')}
            initialPrompt={initialText}
            compact
          />
        ) : (
          <MakeThread ctx={ctx} onUse={onUse} useLabel={useLabel} onClose={onClose} initialText={initialText} />
        )}
      </div>
    </div>
  );
};

export default ForgeEmbeddedDock;
