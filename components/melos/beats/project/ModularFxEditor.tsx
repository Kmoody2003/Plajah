// The Modular FX device's editor in the rack: an "Open patch" button that opens the ensemble
// canvas over the room. A starter stays a reference (params.ensemble); any edit stores the
// whole ensemble on the instance (FxInstance.data.ensemble). Macros stay device params m1..m8,
// so they automate and MIDI-learn like every other knob (docs/chora-modular-spec.md §3–4).

import React, { useState } from 'react';
import { Waypoints, X } from 'lucide-react';
import type { FxInstance } from '../../../../services/melos/beats/fx/devices';
import { FX_ENSEMBLES, FX_GROUPS, FX_MACROS, macroParams } from '../../../../services/melos/instruments/modular/ensembles';
import { fxEnsembleFor } from '../../../../services/melos/instruments/modular/fxDevice';
import { newEnsemble, serializeEnsemble, type Ensemble } from '../../../../services/melos/instruments/modular/patch';
import { ModularCanvas, type EnsembleChange } from '../instrument/ModularCanvas';

/** The instance after a canvas edit — exported for tests and the lab. */
export function applyFxEnsembleEdit(inst: FxInstance, next: Ensemble, what: EnsembleChange): FxInstance {
  const starter = FX_ENSEMBLES.findIndex((s) => s.id === next.id);
  if (what === 'replace' && starter >= 0) {
    // back to a pristine starter: a reference, with its macro defaults
    const { ensemble: _drop, ...rest } = (inst.data ?? {}) as Record<string, unknown>;
    return { ...inst, params: { ...inst.params, ensemble: starter, ...macroParams(next) }, data: Object.keys(rest).length ? rest : undefined };
  }
  const params = what === 'replace' ? { ...inst.params, ...macroParams(next) } : inst.params;
  return { ...inst, params, data: { ...(inst.data ?? {}), ensemble: serializeEnsemble(next) } };
}

export const ModularFxEditor: React.FC<{
  inst: FxInstance;
  color: string;
  onChange: (next: FxInstance) => void;
}> = ({ inst, color, onChange }) => {
  const [open, setOpen] = useState(false);
  const e = fxEnsembleFor(inst.params, inst.data);
  const edited = !!(inst.data as { ensemble?: unknown } | undefined)?.ensemble;
  return (
    <>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-7 px-2.5 rounded-lg text-black text-[11px] font-semibold flex items-center gap-1.5"
          style={{ background: color }}
        >
          <Waypoints size={12} /> Open patch
        </button>
        <span className="text-[10px] text-white/45 truncate">{e.name}{edited ? ' · edited' : ''} · {e.modules.length} modules</span>
      </div>
      {open && (
        <div className="fixed inset-0 z-[1400] bg-black/70 flex items-center justify-center p-4" onPointerDown={(ev) => { if (ev.target === ev.currentTarget) setOpen(false); }}>
          <div className="w-full max-w-[1180px] max-h-full overflow-auto rounded-2xl border border-white/10 bg-[#0b0e14] p-3 shadow-2xl">
            <div className="flex items-center gap-2 mb-2">
              <div className="text-[11px] font-bold tracking-[0.2em]" style={{ color }}>MODULAR FX</div>
              <div className="text-[11px] text-white/45">Audio In is this device's input; whatever reaches Out is the wet signal.</div>
              <div className="flex-1" />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close patch" className="w-7 h-7 grid place-items-center rounded-lg border border-white/10 text-white/45 hover:text-white">
                <X size={14} />
              </button>
            </div>
            <ModularCanvas
              ensemble={e}
              starters={FX_ENSEMBLES}
              groups={FX_GROUPS}
              onNew={() => newEnsemble('fx')}
              onChange={(next, what) => onChange(applyFxEnsembleEdit(inst, next, what))}
              maxMacros={FX_MACROS}
              macroValues={Array.from({ length: FX_MACROS }, (_, i) => inst.params[`m${i + 1}`] ?? 0.5)}
              onMacro={(i, v) => onChange({ ...inst, params: { ...inst.params, [`m${i + 1}`]: v } })}
            />
          </div>
        </div>
      )}
    </>
  );
};
