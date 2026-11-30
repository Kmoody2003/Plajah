// Screenplay lab: one Lorea script shown in the real Tela Writer. Left: Tela (type, press Enter, change lines).
// Right: the lines Lorea's screenwriter receives (blocksToScriptElements), and a type picker per line that acts
// like an edit made in Lorea (the Writer reconciles and restyles). Example data only.
//   npx vite --config screenplay-lab.vite.config.mjs  ->  http://127.0.0.1:3258/
// window.__script exposes { device(), elements(), setType(i, type) } for checks.
import React, { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import TelaWriter from '../../components/tela/TelaWriter';
import TelaScriptMode from '../../components/tela/script/TelaScriptMode';
import type { TelaDoc } from '../../types';
import type { ScriptWriter } from '../../services/script/screenplay';
import { applyWriterEdit } from '../../components/tela/writer/writerModel';
import { blocksToScriptElements, SCRIPT_TYPES, scriptToTelaWriter, starterScript } from '../../services/script/screenplay';
import type { ScriptElement, ScriptElementType, TelaWriterDevice } from '../../types';

const script = starterScript({ id: 'scr_lab', title: 'Night Harbor', characters: ['Mara', 'Eli'], notes: 'Set up by Plajah Plan from “Write the screenplay Night Harbor”.', now: Date.UTC(2026, 11, 1) });

function Lab() {
  const [device, setDevice] = useState<TelaWriterDevice>(() => scriptToTelaWriter(script, undefined, 'dev_lab'));
  const prior = useRef<ScriptElement[]>(script.elements);
  const elements = useMemo(() => { const e = blocksToScriptElements(device.blocks, prior.current); prior.current = e; return e; }, [device.blocks]);
  const setType = (i: number, type: ScriptElementType) => {
    const next = elements.map((e, j) => (j === i ? { ...e, type } : e));
    setDevice(d => scriptToTelaWriter({ ...script, elements: next }, d));   // as if Lorea changed it and Tela re-opened
  };
  (window as any).__script = { device: () => device, elements: () => elements, setType };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 380px', height: '100dvh', color: '#fff', font: '14px Outfit, system-ui, sans-serif' }}>
      <div style={{ overflow: 'auto', padding: 24, background: '#16131d' }}>
        <p style={{ font: '800 10px Outfit', letterSpacing: '.26em', textTransform: 'uppercase', color: '#FF8C00', margin: '0 0 10px' }}>Tela · bound to Lorea script {script.id}</p>
        <div id="lab-page" style={{ zoom: 0.55, width: 816, minHeight: 1056, margin: '0 auto', background: '#fff', color: '#111', boxShadow: '0 10px 28px rgba(0,0,0,.45)' }}>
          <TelaWriter device={device}
            onChangeBlocks={blocks => setDevice(d => ({ ...d, blocks }))}
            onWriterEdit={ops => setDevice(d => applyWriterEdit(d, ops))} />
        </div>
      </div>
      <aside style={{ overflow: 'auto', padding: 18, borderLeft: '1px solid rgba(255,255,255,.1)', background: '#020202' }}>
        <p style={{ font: '800 10px Outfit', letterSpacing: '.26em', textTransform: 'uppercase', color: '#FF8C00', margin: 0 }}>Lorea receives</p>
        <p style={{ color: 'rgba(255,255,255,.6)', fontSize: 12 }}>{elements.length} lines · change a type here = an edit in Lorea</p>
        <ol id="lab-elements" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {elements.map((e, i) => (
            <li key={e.id} data-type={e.type} style={{ padding: '8px 10px', borderRadius: 12, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.08)' }}>
              <select value={e.type} onChange={ev => setType(i, ev.target.value as ScriptElementType)} aria-label={`Type of line ${i + 1}`}
                style={{ background: '#1d1828', color: '#D0BCFF', border: 0, borderRadius: 6, font: '700 10px Outfit', letterSpacing: '.06em', padding: '2px 4px' }}>
                {SCRIPT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <span style={{ marginLeft: 8, fontFamily: 'Courier Prime, monospace', fontSize: 12.5 }}>{e.text || '—'}</span>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,.35)', marginTop: 2 }}>{e.id}</div>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

// ?mode=tela → the real Tela script mode (Lorea panels around the page), as TelaView shows it.
function ScriptModeLab() {
  const [device, setDevice] = useState<TelaWriterDevice>(() => scriptToTelaWriter(script, undefined, 'dev_lab'));
  const [title, setTitle] = useState('Night Harbor');
  const doc = { id: 'tela_script_scr_lab', ownerId: 'lab', title, frames: [], devices: { [device.id]: device }, bindings: [], createdAt: 0, updatedAt: 0 } as unknown as TelaDoc;
  (window as any).__script = { device: () => device, elements: () => blocksToScriptElements(device.blocks, script.elements) };
  return <TelaScriptMode doc={doc} writer={device as ScriptWriter} saveLabel="Saved" canUndo={false} canRedo={false} onUndo={() => {}} onRedo={() => {}}
    onTitle={setTitle} onWriterEdit={ops => setDevice(d => applyWriterEdit(d, ops))} onChangeBlocks={blocks => setDevice(d => ({ ...d, blocks }))}
    onBack={() => {}} backLabel="Lorea" onAllTools={() => alert('Opens the full Tela canvas')} />;
}

createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).get('mode') === 'tela' ? <ScriptModeLab /> : <Lab />);
