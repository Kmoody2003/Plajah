// components/make/appMake.tsx — Plajah Make inside the app: one shared engine (desktop GPU first, Plajah Cloud for
// the rest), the dock that rooms open with openMake(), and the Photos › Made gallery. One engine = one history,
// so a clip made from Fabula shows up in Photos › Made.
import React from 'react';
import { MakeEngineProvider, type MakeEngine } from './engine';
import { realMakeEngine } from './realEngine';
import MakeDock from './MakeDock';
import MakeGallery from './MakeGallery';
import { startFabulaProject, startTelaProject } from '../../services/make/handoff';
import { outputToFile } from '../../services/genCloud/client';
import type { MakeOutput } from '../../services/make/types';
import { cloudShelf } from '../../services/make/partStore';

let shared: MakeEngine | null = null;
export const appMakeEngine = (): MakeEngine => (shared ??= realMakeEngine());

/** Mounted once in App. */
export default function AppMakeDock() {
  return <MakeEngineProvider engine={appMakeEngine()}><MakeDock /></MakeEngineProvider>;
}

/** Photos › Made. */
export function PhotosMade() {
  return (
    <MakeEngineProvider engine={appMakeEngine()}>
      <div className="h-[calc(100vh-8rem)] min-h-[560px] rounded-2xl overflow-hidden border border-white/[0.08]">
        <MakeGallery
          targets={['tela', 'fabula']}
          partsSource={cloudShelf}
          onStartProject={(target, o, run) => {
            if (target === 'tela') startTelaProject(o, run.title);
            else if (target === 'fabula') void startFabulaProject(o, run.title).catch(() => alert('Could not open this in Fabula. Try again.'));
          }} />
      </div>
    </MakeEngineProvider>
  );
}

/** Make results → Files, for rooms that insert local files (Tela). */
export function makeOutputsToFiles(outs: MakeOutput[], prefix = 'plajah-make'): Promise<File[]> {
  return Promise.all(outs.map((o, i) => outputToFile(o, `${prefix}-${Date.now()}-${i}`)));
}
