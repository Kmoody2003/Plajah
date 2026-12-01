// components/make/engine.tsx — what the Make UI runs on. The app uses the real engine (desktop GPU +
// Plajah Cloud); the lab passes fakes through <MakeEngineProvider>.
import React, { createContext, useContext, useMemo } from 'react';
import type { Executors } from '../../services/make/runner';
import type { MakeHistory } from '../../services/make/history';
import type { PlannerLane } from '../../services/make/planner';
import type { LocalCaps } from '../../services/make/types';

export interface MakeEngine {
  caps(): Promise<LocalCaps>;
  planner(): Promise<{ fn: PlannerLane; kind: 'device' | 'cloud' } | undefined>;
  executors: Executors;
  history: MakeHistory;
  /** Available cloud credits, or null when signed out / service off. */
  balance(): Promise<number | null>;
  newId(): string;
  /** Speech-to-text runs on this PC (true) or in the browser (false). */
  deviceVoice?: boolean;
}

const Ctx = createContext<MakeEngine | null>(null);

export function MakeEngineProvider({ engine, children }: { engine: MakeEngine; children: React.ReactNode }) {
  return <Ctx.Provider value={engine}>{children}</Ctx.Provider>;
}

export function useMakeEngine(): MakeEngine {
  const e = useContext(Ctx);
  if (!e) throw new Error('Wrap Make in <MakeEngineProvider> (App uses realMakeEngine()).');
  return e;
}

/** Stable engine object for a provider value. */
export function useEngineMemo(make: () => MakeEngine): MakeEngine {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(make, []);
}
