// Chora Modular lab (http://127.0.0.1:3209/modular-lab.html).
//   Instrument — the real ModularCanvas on a real plajah-audio instrument worklet: the ensemble
//     compiles to one Rust graph (pa_modular_load); knob moves go across as single param writes.
//   Effect — the same canvas on a real Modular FX insert (Pressing kind 60) in an FxChainHost,
//     processing a looping synthesized groove; Bypass A/Bs it.
// window.modLab exposes the state for driving from devtools.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/index.css';
import { Instrument } from '../../services/melos/beats/engine/InstrumentHost';
import { FxChainHost, newInstance, type FxInstance } from '../../services/melos/beats/fx/devices';
import { FX_ENSEMBLES, FX_GROUPS, FX_MACROS, INSTRUMENT_ENSEMBLES, INSTRUMENT_GROUPS } from '../../services/melos/instruments/modular/ensembles';
import { applyModularPatch } from '../../services/melos/instruments/modular/host';
import { fxEnsembleFor } from '../../services/melos/instruments/modular/fxDevice';
import { newEnsemble, type Ensemble } from '../../services/melos/instruments/modular/patch';
import { ModularCanvas } from '../../components/melos/beats/instrument/ModularCanvas';
import { applyFxEnsembleEdit } from '../../components/melos/beats/project/ModularFxEditor';

const SR = 48000;
const BPM = 120;

// a 2-bar groove: kick, hats, a bass note and a saw chord stab — something for the effects to chew
function makeGroove(): AudioBuffer {
  const bars = 2, beats = bars * 4, len = Math.round(SR * beats * 60 / BPM);
  const L = new Float32Array(len), R = new Float32Array(len);
  const beat = Math.round(SR * 60 / BPM);
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let b = 0; b < beats; b++) {
    const t0 = b * beat;
    for (let i = 0; i < SR * 0.35 && t0 + i < len; i++) { // kick
      const t = i / SR; const f = 45 + 120 * Math.exp(-t * 30);
      const v = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 7) * 0.8; L[t0 + i] += v; R[t0 + i] += v;
    }
    for (const off of [0.5]) { // off-beat hat
      const h0 = t0 + Math.round(beat * off);
      for (let i = 0; i < SR * 0.05 && h0 + i < len; i++) { const v = rnd() * Math.exp(-i / SR * 90) * 0.18; L[h0 + i] += v; R[h0 + i] += v * 0.8; }
    }
  }
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  for (let c = 0; c < 4; c++) {
    const s0 = c * beat * 2 + Math.round(beat * 0.5), dur = Math.round(beat * 1.2);
    for (const n of chords[c]) {
      const f = 440 * Math.pow(2, (n - 69) / 12);
      for (let i = 0; i < dur && s0 + i < len; i++) {
        const ph = (i * f / SR) % 1; const env = Math.min(1, i / 200) * Math.exp(-i / SR * 2.5);
        const v = (2 * ph - 1) * env * 0.08; L[s0 + i] += v; R[s0 + i] += v;
      }
    }
    const bf = 440 * Math.pow(2, (chords[c][0] - 24 - 69) / 12);
    for (let i = 0; i < beat * 2 && c * beat * 2 + i < len; i++) {
      const v = Math.sin(2 * Math.PI * bf * i / SR) * Math.exp(-i / SR * 1.5) * 0.3;
      L[c * beat * 2 + i] += v; R[c * beat * 2 + i] += v;
    }
  }
  const buf = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SR });
  buf.copyToChannel(L, 0); buf.copyToChannel(R, 1);
  return buf;
}

function Scope({ analyser }: { analyser: AnalyserNode | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!analyser) return;
    const data = new Float32Array(analyser.fftSize);
    let raf = 0;
    const draw = () => {
      const c = ref.current; if (!c) return;
      const g = c.getContext('2d')!;
      analyser.getFloatTimeDomainData(data);
      g.clearRect(0, 0, c.width, c.height);
      g.strokeStyle = '#2DD4BF'; g.lineWidth = 1.5; g.beginPath();
      for (let i = 0; i < data.length; i++) { const x = i / data.length * c.width, y = c.height / 2 - data[i] * c.height * 0.45; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);
  return <canvas ref={ref} width={520} height={56} className="rounded-lg bg-black/40 border border-white/10" />;
}

interface Audio {
  ctx: AudioContext;
  inst: Instrument;
  chain: FxChainHost;
  src: AudioBufferSourceNode | null;
  groove: AudioBuffer;
  analyser: AnalyserNode;
}

function App() {
  const [tab, setTab] = useState<'instrument' | 'fx'>('instrument');
  const [ens, setEns] = useState<Ensemble>(() => JSON.parse(JSON.stringify(INSTRUMENT_ENSEMBLES[0])));
  const [fx, setFx] = useState<FxInstance>(() => newInstance('modular')!);
  const [audio, setAudio] = useState<Audio | null>(null);
  const [looping, setLooping] = useState(false);
  const [status, setStatus] = useState('');
  const voices = useRef(new Map<number, number>());

  const start = useCallback(async () => {
    const ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' });
    const analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
    analyser.connect(ctx.destination);
    const inst = await Instrument.create(ctx);
    inst.output.connect(analyser);
    inst.setTempo(BPM / 60);
    const chain = new FxChainHost(ctx);
    chain.setTempo(BPM);
    chain.output.connect(analyser);
    const a: Audio = { ctx, inst, chain, src: null, groove: makeGroove(), analyser };
    setAudio(a);
    setStatus(`audio on · ${ctx.sampleRate} Hz · instrument ${applyModularPatch(inst, { ensemble: ens })}`);
  }, [ens]);

  // instrument edits → the running graph
  useEffect(() => { if (audio) applyModularPatch(audio.inst, { ensemble: ens }); }, [audio, ens]);
  // fx edits → the chain
  useEffect(() => { if (audio) audio.chain.setChain([fx]); }, [audio, fx]);

  const toggleLoop = () => {
    if (!audio) return;
    if (audio.src) { try { audio.src.stop(); } catch { /* */ } audio.src = null; setLooping(false); return; }
    const s = audio.ctx.createBufferSource();
    s.buffer = audio.groove; s.loop = true; s.connect(audio.chain.input); s.start();
    audio.src = s; setLooping(true);
  };

  const noteOn = (n: number, v: number) => { if (!audio) return; void audio.ctx.resume(); voices.current.set(n, audio.inst.noteOn(n, v / 127)); };
  const noteOff = (n: number) => { if (!audio) return; audio.inst.noteOff(n); voices.current.delete(n); };

  // a short phrase, scheduled sample-accurately (the same path a clip uses)
  const phrase = () => {
    if (!audio) return;
    const { ctx, inst } = audio;
    void ctx.resume();
    const t0 = ctx.currentTime + 0.1, step = 60 / BPM / 2;
    const notes = ens.voices > 1 ? [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]] : [[33], [33], [45], [36], [31], [43], [38], [40]];
    notes.forEach((chord, i) => {
      const at = t0 + i * step * (ens.voices > 1 ? 4 : 1);
      for (const n of chord) {
        const id = inst.noteOn(n, 0.8, at, ctx.currentTime, ctx.sampleRate);
        inst.noteOffAt(id, at + step * (ens.voices > 1 ? 3.5 : 0.8));
      }
    });
  };

  const fxEnsemble = fxEnsembleFor(fx.params, fx.data);
  (window as unknown as { modLab: unknown }).modLab = { ens, fx, audio, setEns, setFx, setTab };

  return (
    <div className="min-h-screen text-white p-4 flex flex-col gap-3" style={{ background: 'radial-gradient(1200px 600px at 20% -10%, #0f2a2a 0%, #07090d 55%)' }}>
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <div className="text-[11px] font-bold tracking-[0.25em] text-teal-300">CHORA MODULAR</div>
          <div className="text-[18px] font-semibold">Build your own instrument — or effect</div>
        </div>
        <div className="flex-1" />
        <div className="flex rounded-lg border border-white/10 overflow-hidden text-[12px]">
          {(['instrument', 'fx'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`px-3 py-1.5 ${tab === t ? 'bg-teal-500 text-black font-semibold' : 'text-white/70 hover:bg-white/5'}`}>
              {t === 'instrument' ? 'Instrument' : 'Effect insert'}
            </button>
          ))}
        </div>
        {!audio ? (
          <button type="button" onClick={() => void start()} className="h-8 px-3 rounded-lg bg-white text-black text-[12px] font-semibold">Start audio</button>
        ) : tab === 'instrument' ? (
          <button type="button" onClick={phrase} className="h-8 px-3 rounded-lg bg-white text-black text-[12px] font-semibold">Play a phrase</button>
        ) : (
          <>
            <button type="button" onClick={toggleLoop} className="h-8 px-3 rounded-lg bg-white text-black text-[12px] font-semibold">{looping ? 'Stop groove' : 'Play groove'}</button>
            <button type="button" onClick={() => setFx((x) => ({ ...x, on: !x.on }))}
              className={`h-8 px-3 rounded-lg border text-[12px] ${fx.on ? 'border-teal-400 text-teal-200' : 'border-white/20 text-white/60'}`}>
              {fx.on ? 'FX on' : 'Bypassed'}
            </button>
          </>
        )}
        <Scope analyser={audio?.analyser ?? null} />
      </div>
      {status && <div className="text-[11px] text-white/45">{status}</div>}
      {tab === 'instrument' ? (
        <ModularCanvas
          ensemble={ens}
          onChange={(next) => setEns(next)}
          starters={INSTRUMENT_ENSEMBLES}
          groups={INSTRUMENT_GROUPS}
          onNew={() => newEnsemble('instrument')}
          onNoteOn={noteOn}
          onNoteOff={noteOff}
          height={520}
        />
      ) : (
        <ModularCanvas
          ensemble={fxEnsemble}
          onChange={(next, what) => setFx((x) => applyFxEnsembleEdit(x, next, what))}
          starters={FX_ENSEMBLES}
          groups={FX_GROUPS}
          onNew={() => newEnsemble('fx')}
          maxMacros={FX_MACROS}
          macroValues={Array.from({ length: FX_MACROS }, (_, i) => fx.params[`m${i + 1}`] ?? 0.5)}
          onMacro={(i, v) => setFx((x) => ({ ...x, params: { ...x.params, [`m${i + 1}`]: v } }))}
          height={520}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
