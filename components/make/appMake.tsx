// components/make/appMake.tsx — Plajah Forge inside the app: one shared engine (desktop GPU first, Plajah Cloud for
// the rest), the dock that rooms open with openMake(), and the Photos › Made (Plajah Forge) workspace. One engine = one history,
// so a clip made from Fabula or a panel made in Lorea shows up in Photos › Made.
import React from 'react';
import { MakeEngineProvider, type MakeEngine } from './engine';
import { realMakeEngine } from './realEngine';
import MakeDock from './MakeDock';
import PlajahForgeWorkspace from '../forge/PlajahForgeWorkspace';
import { outputToFile } from '../../services/genCloud/client';
import type { MakeOutput } from '../../services/make/types';
import { cloudShelf } from '../../services/make/partStore';

let shared: MakeEngine | null = null;
export const appMakeEngine = (): MakeEngine => (shared ??= realMakeEngine());

/** Mounted once in App. */
export default function AppMakeDock() {
  return <MakeEngineProvider engine={appMakeEngine()}><MakeDock /></MakeEngineProvider>;
}

/** Photos › Made (Plajah Forge dedicated workspace). */
export function PhotosMade() {
  return (
    <MakeEngineProvider engine={appMakeEngine()}>
      <PlajahForgeWorkspace partsSource={cloudShelf} />
    </MakeEngineProvider>
  );
}

/** Make results → Files, for rooms that insert local files (Tela). */
export function makeOutputsToFiles(outs: MakeOutput[], prefix = 'plajah-make'): Promise<File[]> {
  return Promise.all(outs.map((o, i) => outputToFile(o, `${prefix}-${Date.now()}-${i}`)));
}
