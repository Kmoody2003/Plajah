// components/make/realEngine.ts — the production engine: desktop GPU first, Plajah Cloud for the rest.
import { genCloud, failed } from '../../services/genCloud/client';
import { cloudExecutor, desktopExecutor, detectCaps, devicePlanner, uploadForCloud } from '../../services/make/executors';
import { cloudHistory } from '../../services/make/cloudHistory';
import { withParts } from '../../services/make/parts';
import { savePart } from '../../services/make/partStore';
import type { MakeEngine } from './engine';

export function realMakeEngine(): MakeEngine {
  return {
    caps: detectCaps,
    planner: devicePlanner,
    // code-built parts build here and save to the account; everything else as before
    executors: { local: withParts(desktopExecutor, m => savePart(m).then(() => undefined)), cloud: cloudExecutor, upload: uploadForCloud },
    history: cloudHistory(), // saved to the account; this device only when signed out
    balance: async () => { const r = await genCloud.balance(); return failed(r) ? null : r.available; },
    newId: () => `mk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
  };
}
