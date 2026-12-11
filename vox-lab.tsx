// VOX voice lab: the VoxPanel on a one-track groove (no sign-in), plus the instrument picker, so the
// panel can be driven in a browser and every preset auditioned.
//   npx vite --config vox-lab.vite.config.mjs  ->  http://127.0.0.1:3291/vox-lab.html
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { newGrooveDoc, type GrooveDoc } from './services/melos/beats/grooveDoc';
import { makeInstrumentTrack } from './services/melos/beats/instrumentFactory';
import { BeatsEngine } from './services/melos/beats/engine/BeatsEngine';
import { VoxPanel } from './components/melos/beats/instrument/VoxPanel';
import { InstrumentPicker } from './components/melos/beats/instrument/InstrumentPicker';

function Lab() {
  const [doc, setDoc] = useState<GrooveDoc>(() => {
    const d = newGrooveDoc('lab', 'VOX lab');
    d.arrangement.push(makeInstrumentTrack('vox', 0));
    return d;
  });
  const [picker, setPicker] = useState(false);
  useEffect(() => { BeatsEngine.get().loadDoc(doc); (window as unknown as { voxLab: unknown }).voxLab = { doc }; }, [doc]);
  const mutate = useCallback((fn: (d: GrooveDoc) => void) => {
    setDoc((prev) => { const next = structuredClone(prev); fn(next); return next; });
  }, []);
  const track = doc.arrangement.find((t) => t.instrument?.type === 'vox')!;
  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', height: '100vh', position: 'relative' }}>
      <button className="pj-btn pj-btn--ghost pj-btn--xs" style={{ position: 'absolute', right: 8, bottom: 8, zIndex: 5 }} onClick={() => setPicker(true)}>Instrument picker</button>
      <VoxPanel doc={doc} track={track} onMutate={mutate} onClose={() => {}} embedded />
      {picker && <InstrumentPicker onPick={() => {}} onClose={() => setPicker(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
