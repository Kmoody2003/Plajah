// Project Firstlight (Plajah Sports) launched from the Games page and the TV hub: the game itself is
// components/sports/firstlight/FirstlightGame.tsx (also embedded on the Sports page); this only gives it a
// full-screen stage and a way back.

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2 } from 'lucide-react';
import { isGameFullscreen, onGameFullscreenChange, toggleGameFullscreen } from '../../playkit/platform/mobileStandard';

const FirstlightGame = React.lazy(() => import('../sports/firstlight/FirstlightGame'));

/** `backButton={false}` when the host already draws its own exit (the TV hub does). */
export default function FirstlightFrame({ onExit, backButton = true }: { onExit: () => void; backButton?: boolean }) {
  const [fsActive, setFsActive] = useState<boolean>(() => isGameFullscreen());
  useEffect(() => onGameFullscreenChange(setFsActive), []);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden" style={{ background: '#020617' }}>
      <div className="w-full">
        <React.Suspense fallback={<p role="status" className="p-8 text-center text-white/70">Preparing the field…</p>}>
          <FirstlightGame />
        </React.Suspense>
      </div>
      {backButton && <div
        className="absolute z-[70] flex items-center gap-2"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 6px)', left: 'calc(env(safe-area-inset-left, 0px) + 6px)' }}
      >
        <button
          type="button"
          onClick={onExit}
          aria-label="Back to Games"
          title="Back to Games"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-slate-950/85 text-white hover:bg-slate-900 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
        >
          <ArrowLeft size={18} />
        </button>
        <button
          type="button"
          onClick={() => void toggleGameFullscreen({ lockLandscape: true })}
          aria-label={fsActive ? 'Exit Full Screen' : 'Full Screen'}
          title={fsActive ? 'Exit Full Screen' : 'Full Screen'}
          className="flex h-11 px-3 items-center justify-center gap-1.5 rounded-full border border-cyan-400/30 bg-slate-950/85 text-[11px] font-semibold tracking-wider uppercase text-cyan-100 hover:bg-slate-900 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
        >
          {fsActive ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          <span className="hidden sm:inline">{fsActive ? 'Window' : 'Full Screen'}</span>
        </button>
      </div>}
    </div>
  );
}
