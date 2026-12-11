// GRAVIS electric bass lab: the GravisPanel on a one-track groove (no sign-in), so the panel can
// be driven in a browser and every preset auditioned on the fretboard.
//   npx vite --config gravis-lab.vite.config.mjs  ->  http://127.0.0.1:3362/gravis-lab.html
import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { newGrooveDoc, type GrooveDoc } from './services/melos/beats/grooveDoc';
import { makeInstrumentTrack } from './services/melos/beats/instrumentFactory';
import { BeatsEngine } from './services/melos/beats/engine/BeatsEngine';
import { GravisPanel } from './components/melos/beats/instrument/GravisPanel';

function Lab() {
  const [doc, setDoc] = useState<GrooveDoc>(() => {
    const d = newGrooveDoc('lab', 'GRAVIS lab');
    d.arrangement.push(makeInstrumentTrack('gravis', 0));
    return d;
  });
  useEffect(() => { BeatsEngine.get().loadDoc(doc); (window as unknown as { gravisLab: unknown }).gravisLab = { doc, engine: BeatsEngine.get() }; }, [doc]);
  const mutate = useCallback((fn: (d: GrooveDoc) => void) => {
    setDoc((prev) => { const next = structuredClone(prev); fn(next); return next; });
  }, []);
  const track = doc.arrangement.find((t) => t.instrument?.type === 'gravis')!;
  return (
    <div style={{ maxWidth: 760, margin: '0 auto', height: '100vh' }}>
      <GravisPanel doc={doc} track={track} onMutate={mutate} onClose={() => {}} embedded />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
