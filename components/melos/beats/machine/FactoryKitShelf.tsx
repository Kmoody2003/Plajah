// MEKA's own kits: recorded acoustic drums with velocity layers and round robins, built from
// open-licensed libraries (services/melos/beats/kits/factoryKits.ts). Needs no folder access, so
// it shows in every browser. A kit loads in two passes. First come the pads' main takes, and the
// Group switches as soon as they arrive. Then the softer and harder layers and alternate takes
// stream in behind it; until a take arrives, the pad plays its main sample.

import React, { useCallback, useEffect, useState } from 'react';
import { Drum, ChevronDown, ChevronRight } from 'lucide-react';
import type { GrooveDoc, SampleRef } from '../../../../services/melos/beats/grooveDoc';
import { BANK_LETTERS } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { hydrateSample } from '../../../../services/melos/beats/sampleStore';
import { applyUserKit, groupLabel } from '../../../../services/melos/beats/kits/applyKit';
import { factoryKitRefs, factoryKitToUserKit, type FactoryKit } from '../../../../services/melos/beats/kits/factoryKits';
import { PLAYHEAD } from '../theme';

interface Props {
  doc: GrooveDoc;
  bank: number;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  onSelectPad: (i: number) => void;
}

/** Fetch samples into the engine a few at a time (also used by the drummer library's recorded kits). */
export async function hydrateAll(refs: SampleRef[], onEach?: () => void): Promise<number> {
  const engine = BeatsEngine.get();
  const ctx = engine.getContext();
  if (!ctx) return 0;
  let ok = 0;
  let next = 0;
  // A few at a time: a kit is ~100–200 small files, and a flood of parallel fetches starves the
  // main takes the pads are waiting on.
  const worker = async () => {
    while (next < refs.length) {
      const r = refs[next++];
      if (!engine.hasSampleBuffer(r.key)) {
        const b = await hydrateSample(r, ctx);
        if (b) { engine.setSampleBuffer(r.key, b); ok++; }
      } else ok++;
      onEach?.();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return ok;
}

export const FactoryKitShelf: React.FC<Props> = ({ doc, bank, onMutate, onSelectPad }) => {
  const [kits, setKits] = useState<FactoryKit[] | null>(null);
  const [token, setToken] = useState('');
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void import('../../../../services/melos/beats/kits/factoryKitData').then((m) => {
      if (live) { setKits(m.FACTORY_KITS); setToken(m.FACTORY_KIT_TOKEN); }
    });
    return () => { live = false; };
  }, []);

  const load = useCallback(async (fk: FactoryKit, targetBank: number) => {
    const engine = BeatsEngine.get();
    await engine.init();
    const kit = factoryKitToUserKit(fk, token);
    const mains = kit.pads.flatMap((p) => (p?.sample ? [p.sample] : []));
    setStatus(null);
    setBusy(`Loading ${fk.name}…`);
    const got = await hydrateAll(mains);
    if (!got) { setBusy(null); setStatus(`Couldn't reach the ${fk.name} samples. Check the connection and try again.`); return; }
    onMutate((d) => applyUserKit(d, targetBank, kit));
    engine.syncInstruments();
    onSelectPad(targetBank * 16);
    const rest = factoryKitRefs(kit).filter((r) => !mains.some((m) => m.key === r.key));
    let done = 0;
    setBusy(`${fk.name} → Group ${BANK_LETTERS[targetBank]} · layers 0/${rest.length}`);
    await hydrateAll(rest, () => { done++; if (done % 8 === 0) setBusy(`${fk.name} → Group ${BANK_LETTERS[targetBank]} · layers ${done}/${rest.length}`); });
    setBusy(null);
    setStatus(`${fk.name} → Group ${BANK_LETTERS[targetBank]}`);
  }, [token, onMutate, onSelectPad]);

  if (!kits?.length) return null;

  return (
    <div className="flex flex-col gap-1 flex-none">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-white/45 hover:text-white">
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <Drum size={11} /> Plajah kits <span className="text-white/25 normal-case tracking-normal">· recorded drums</span>
      </button>
      {open && (
        <>
          <div className="flex flex-col gap-0.5">
            {kits.map((k) => (
              <button
                key={k.id}
                disabled={!!busy}
                onClick={() => void load(k, bank)}
                title={`Load into ${groupLabel(doc, bank)}`}
                className="flex items-start gap-1.5 px-2 py-1 rounded-lg hover:bg-white/5 text-left disabled:opacity-50"
              >
                <span className="w-1.5 h-1.5 rounded-full flex-none mt-1.5" style={{ background: k.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-white/80 truncate">{k.name}</span>
                  <span className="block text-[9.5px] text-white/35 leading-snug">{k.blurb}</span>
                  <span className="block text-[8.5px] text-white/25 truncate">{k.credit}</span>
                </span>
                <span className="text-[8.5px] text-white/25 flex-none mt-0.5">{k.pads.filter(Boolean).length}</span>
              </button>
            ))}
          </div>
          {busy && <p className="text-[10px] truncate" style={{ color: PLAYHEAD }}>{busy}</p>}
          {status && !busy && <p className="text-[10px] text-white/55 leading-snug">{status}</p>}
        </>
      )}
    </div>
  );
};
