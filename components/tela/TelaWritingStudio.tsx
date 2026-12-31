import React, { useState } from 'react';
import { PenLine, BookOpen, X, Film, BookMarked, Sparkles, Headphones } from 'lucide-react';
import { TelaAudiobookStudio } from './TelaAudiobookStudio';
import type { TelaWriterDevice } from '../../types';
import { loreaScriptWriter } from '../../services/telaDomainAdapters';
import ScriptShelf from '../lorea/ScriptShelf';
import WritersDesk from '../lorea/WritersDesk';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export interface TelaWritingStudioProps {
  isOpen: boolean;
  onClose: () => void;
  user?: any;
  /** A Writer bound to the Lorea script (services/script/screenplay.ts) — not a copy. */
  onInsertScriptToCanvas: (script: { title: string; scriptId: string; device: TelaWriterDevice }) => void;
  /** The script this Tela doc already holds, so the screenwriter reopens it instead of starting a new one. */
  scriptId?: string;
  initialTab?: 'SCRIPT' | 'DESK' | 'AUDIOBOOK';
}

/**
 * TelaWritingStudio — Merges Lorea's literary writing suite (The Writer's Desk)
 * and Plajah's Screenplay Studio directly into the Tela Studio canvas.
 */
export const TelaWritingStudio: React.FC<TelaWritingStudioProps> = ({
  isOpen,
  onClose,
  user,
  onInsertScriptToCanvas,
  scriptId,
  initialTab = 'SCRIPT',
}) => {
  const [tab, setTab] = useState<'SCRIPT' | 'DESK' | 'AUDIOBOOK'>(initialTab);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[280] flex flex-col bg-[#0b0910] text-white"
      style={{
        boxShadow: '0 32px 100px rgba(0,0,0,0.85)',
      }}
    >
      {/* Studio Header & Switcher */}
      <header
        className="shrink-0 flex items-center justify-between px-6 py-3 border-b border-white/10"
        style={{
          background: 'linear-gradient(180deg, #161222 0%, #0d0a16 100%)',
        }}
      >
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span
              className="grid place-items-center w-8 h-8 rounded-xl text-white shadow-md"
              style={{
                background: 'linear-gradient(135deg, #6B0099 0%, #D40055 100%)',
              }}
            >
              <PenLine size={16} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display italic text-white text-base font-bold">
                  {CANVAS_BRAND} Writing Studio
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  Lorea + Screenplay
                </span>
              </div>
              <p className="text-[10px] text-white/45 hidden sm:block">
                Professional screenwriting and authoring desk merged seamlessly into your canvas.
              </p>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center p-1 rounded-xl bg-white/[0.06] border border-white/10 ml-4">
            <button
              onClick={() => setTab('SCRIPT')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                tab === 'SCRIPT'
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow'
                  : 'text-white/50 hover:text-white hover:bg-white/5'
              }`}
            >
              <Film size={13} />
              <span>Screenplays</span>
            </button>
            <button
              onClick={() => setTab('DESK')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                tab === 'DESK'
                  ? 'bg-gradient-to-r from-purple-600 to-cyan-500 text-white shadow'
                  : 'text-white/50 hover:text-white hover:bg-white/5'
              }`}
            >
              <BookMarked size={13} />
              <span>The Writer&apos;s Desk (Lorea)</span>
            </button>
            <button
              onClick={() => setTab('AUDIOBOOK')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                tab === 'AUDIOBOOK'
                  ? 'bg-gradient-to-r from-purple-600 to-amber-500 text-white shadow'
                  : 'text-white/50 hover:text-white hover:bg-white/5'
              }`}
            >
              <Headphones size={13} />
              <span>Audiobook Studio</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="grid place-items-center w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 hover:text-white transition-colors"
            title="Close Writing Studio"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Main Studio Viewport */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {tab === 'SCRIPT' ? (
          // Screenplays are written in Tela's script mode; this is Lorea's shelf to start or pick one up.
          <ScriptShelf
            onClose={onClose}
            onAddToCanvas={script => onInsertScriptToCanvas({ title: script.titlePage?.title || 'Screenplay', scriptId: script.id, device: loreaScriptWriter(script) })}
          />
        ) : tab === 'DESK' ? (
          <WritersDesk
            currentUser={user}
            onBackToLibrary={onClose}
          />
        ) : (
          <TelaAudiobookStudio onClose={onClose} />
        )}
      </div>
    </div>
  );
};

export default TelaWritingStudio;
