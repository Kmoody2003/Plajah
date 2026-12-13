// MODULAR — the instrument panel for a Chora Modular track (docs/chora-modular-spec.md §5).
// The ensemble lives in track.instrument.patch (serializeModularPatch). Every edit goes through
// onMutate (so it saves, syncs and undoes like any patch) and straight to the running instrument
// via applyModularPatch, which sends knob moves as single parameter writes and recompiles only
// when the wiring changes.

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { INSTRUMENT_ENSEMBLES, INSTRUMENT_GROUPS } from '../../../../services/melos/instruments/modular/ensembles';
import {
  applyModularPatch, deserializeModularPatch, newModularPatch, serializeModularPatch, type ModularPatch,
} from '../../../../services/melos/instruments/modular/host';
import { newEnsemble, type Ensemble } from '../../../../services/melos/instruments/modular/patch';
import { ModularCanvas, type EnsembleChange } from './ModularCanvas';

interface Props {
  doc: GrooveDoc;
  track: ArrangeTrack;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  onClose: () => void;
  embedded?: boolean;
}

export const ModularPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const patch = useMemo<ModularPatch>(() => deserializeModularPatch(track.instrument?.patch) ?? newModularPatch(), [track.instrument?.patch]);
  const trackRef = useRef(track);
  trackRef.current = track;

  const push = useCallback((next: ModularPatch) => {
    const engine = BeatsEngine.get();
    const inst = engine.getInstrument(trackRef.current.id);
    if (inst) { applyModularPatch(inst, next); return; }
    void engine.ensureInstrument(trackRef.current).then((loaded) => { if (loaded) applyModularPatch(loaded, next); });
  }, []);

  useEffect(() => { push(patch); }, [track.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const onChange = useCallback((ensemble: Ensemble, what: EnsembleChange) => {
    const next: ModularPatch = { ensemble };
    onMutate((d) => {
      const t = d.arrangement.find((x) => x.id === trackRef.current.id);
      if (!t?.instrument) return;
      t.instrument.patch = serializeModularPatch(next);
      t.instrument.presetName = ensemble.name;
    });
    if (what !== 'move') push(next);
  }, [onMutate, push]);

  const noteOn = useCallback((n: number, v: number) => BeatsEngine.get().instrumentNoteOn(trackRef.current, n, v), []);
  const noteOff = useCallback((n: number) => BeatsEngine.get().instrumentNoteOff(trackRef.current, n), []);

  const body = (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <div className="text-[11px] font-bold tracking-[0.2em] text-teal-300">MODULAR</div>
        <div className="text-[11px] text-white/45">Build your own instrument — modules, cables, macros.</div>
        <div className="flex-1" />
        {!embedded && (
          <button type="button" onClick={onClose} aria-label="Close" className="w-7 h-7 grid place-items-center rounded-lg border border-white/10 text-white/45 hover:text-white">
            <X size={14} />
          </button>
        )}
      </div>
      <ModularCanvas
        ensemble={patch.ensemble}
        onChange={onChange}
        starters={INSTRUMENT_ENSEMBLES}
        groups={INSTRUMENT_GROUPS}
        onNew={() => newEnsemble('instrument')}
        onNoteOn={noteOn}
        onNoteOff={noteOff}
      />
    </div>
  );

  if (embedded) return body;
  return (
    <div className="fixed inset-y-0 right-0 z-[1200] w-full max-w-[1180px] flex flex-col bg-[#0b0e14] border-l border-white/10 shadow-2xl overflow-auto">
      {body}
    </div>
  );
};
