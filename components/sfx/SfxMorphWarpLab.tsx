/**
 * components/sfx/SfxMorphWarpLab.tsx — Plajah Sound Studio: Morph & Warp 3D.
 *
 * Native 3D Immersive Spatial Sound Warping, Real-Time Hold-to-Evolve Performance,
 * Natural-Language Mutation Prompting, Music Theory Gravity (OBEY ↔ BEND ↔ DISOBEY),
 * Open-Source Wave Manipulation & Neural Morph Engines, and Zero-Setup Auto-Mapped
 * Hardware MIDI Control.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Dices,
  Lock,
  Radio,
  Sparkles,
  Unlock,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import { NOTE_NAMES_SHARP, SCALES } from '../../services/melos/theory';
import {
  MORPH_NEURAL_MODELS,
  MORPH_SPARK_PRESETS,
  compileMorphMutationPrompt,
  createDefaultMorphConfig,
  generateAlwaysGoodWildcard,
  getScaleDef,
  getTheoryGravityZone,
  renderMorphedAudio,
  type MorphEngineAlgorithm,
  type MorphRoomPreset,
  type MorphWarpConfig,
  type NeuralMorphModelId,
  type SpatialBehaviorMode,
} from '../../services/sfx/morphWarpEngine';
import {
  RealtimeMorphAudioEngine,
  type RealtimeMorphTelemetry,
} from '../../services/sfx/realtimeMorphAudio';
import {
  MORPH_MIDI_KNOBS,
  applyMorphKnobValue,
  armMorphKnobLearn,
  cancelMorphMidiLearn,
  ensureMidi,
  getLearningMorphKnobIndex,
  getMorphMidiHardwareSummary,
  readMorphKnobValue,
  subscribeMorphMidi,
} from '../../services/sfx/midiMorphBridge';

export interface ActiveStudioClip {
  name: string;
  channels: [Float32Array, Float32Array];
  sampleRate: number;
}

export interface SfxMorphWarpLabProps {
  sourceClip: ActiveStudioClip | null;
  onBounceMorphedClip: (clip: ActiveStudioClip, label: string) => void;
  onSendToEdit: (clip: ActiveStudioClip) => void;
  onNotify?: (msg: string) => void;
}

const QWERTY_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'] as const;

const SPATIAL_MODES: Array<{ id: SpatialBehaviorMode; icon: string; label: string }> = [
  { id: 'orbit', icon: '🌀', label: 'Orbit' },
  { id: 'swarm', icon: '🐝', label: '3D Swarm' },
  { id: 'doppler', icon: '☄️', label: 'Doppler Whip' },
  { id: 'breathe', icon: '🫧', label: 'Breathe 360°' },
  { id: 'pinball', icon: '🎱', label: 'Room Bounce' },
  { id: 'manual', icon: '✋', label: 'Throw / Drag' },
];

const ENGINE_CARDS: Array<{ id: MorphEngineAlgorithm; icon: string; name: string; sub: string }> = [
  { id: 'spectral_ot', icon: '🌈', name: 'Spectral OT', sub: 'Optimal-Transport Morph' },
  { id: 'modal_resonator', icon: '🔔', name: 'Modal Resonator', sub: 'Physical Harmonic Body' },
  { id: 'granular_3d', icon: '✨', name: '3D Granular', sub: 'Spatial Cloud & Shimmer' },
  { id: 'wavefold_formant', icon: '🌊', name: 'West Wavefold', sub: 'Phase-Warp & Formant' },
];

const CURATED_SCALES = [
  'dorian', 'minor-pent', 'lydian', 'harmonic-minor', 'phrygian',
  'major-pent', 'mixolydian', 'hirajoshi', 'arabic-hijaz', 'altered',
  'whole-tone', 'diminished', 'hungarian-minor', 'chromatic',
];

export const SfxMorphWarpLab: React.FC<SfxMorphWarpLabProps> = ({
  sourceClip,
  onBounceMorphedClip,
  onSendToEdit,
  onNotify,
}) => {
  const [config, setConfig] = useState<MorphWarpConfig>(() => createDefaultMorphConfig());
  const [promptInput, setPromptInput] = useState(config.prompt);
  const [telemetry, setTelemetry] = useState<RealtimeMorphTelemetry>({
    activeNotes: [],
    evolveProgress: 0,
    azDeg: 0,
    elDeg: 18,
    distM: 1.8,
    immersivePath: 'hoa3-cpu',
  });
  const [heldKeyIndices, setHeldKeyIndices] = useState<Set<number>>(() => new Set());
  const [midiDevices, setMidiDevices] = useState<string[]>([]);
  const [midiFlash, setMidiFlash] = useState(false);
  const [learningKnob, setLearningKnob] = useState<number | null>(null);
  const [bouncing, setBouncing] = useState(false);
  const [statusLine, setStatusLine] = useState(
    'Native 3D Immersive ON · Quality Guardrail Active · Hold any key, orb, or MIDI note to evolve live',
  );

  const engineRef = useRef<RealtimeMorphAudioEngine | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  const spatialCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingSpatialRef = useRef(false);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Boot real-time ImmersiveBus engine
  useEffect(() => {
    const eng = new RealtimeMorphAudioEngine(configRef.current, (t) => {
      setTelemetry(t);
    });
    engineRef.current = eng;
    return () => {
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  // Push config updates into realtime audio engine
  useEffect(() => {
    engineRef.current?.updateConfig(config);
  }, [config]);

  // Load active studio clip into the realtime morph engine whenever it changes
  useEffect(() => {
    if (sourceClip && engineRef.current) {
      try {
        engineRef.current.setSourceClip(sourceClip.channels, sourceClip.sampleRate);
      } catch {
        // AudioContext may wait for user gesture; will load on first note
      }
    }
  }, [sourceClip]);

  const pulseMidi = useCallback(() => {
    setMidiFlash(true);
    window.setTimeout(() => setMidiFlash(false), 260);
  }, []);

  // Subscribe to Plajah zero-setup auto-mapped WebMIDI hardware
  useEffect(() => {
    ensureMidi();
    const refreshDevices = () => {
      const sum = getMorphMidiHardwareSummary();
      setMidiDevices(sum.connected.map((c) => `${c.name} (${c.label})`));
    };
    refreshDevices();
    const poll = window.setInterval(refreshDevices, 2500);

    const unsub = subscribeMorphMidi((cmd) => {
      if (!cmd) return;
      pulseMidi();
      if (cmd.kind === 'learned') {
        setLearningKnob(null);
        setStatusLine(`MIDI Learned on ${cmd.deviceName}! Twist your knob to morph live.`);
        return;
      }
      if (cmd.kind === 'noteOn') {
        if (sourceClip && engineRef.current) {
          try { engineRef.current.setSourceClip(sourceClip.channels, sourceClip.sampleRate); } catch {}
        }
        engineRef.current?.noteOn(`midi-${cmd.note}`, cmd.note, cmd.velocity);
      } else if (cmd.kind === 'noteOff') {
        engineRef.current?.noteOff(`midi-${cmd.note}`);
      } else if (cmd.kind === 'knob') {
        setConfig((prev) => applyMorphKnobValue(prev, cmd.index, cmd.value));
      } else if (cmd.kind === 'expressionSurge') {
        engineRef.current?.setExpressionSurge(cmd.value);
        setConfig((prev) => ({ ...prev, evolution: { ...prev.evolution, expressionSurge: cmd.value } }));
      } else if (cmd.kind === 'pitchBend') {
        engineRef.current?.setPitchBend(cmd.value);
      } else if (cmd.kind === 'latch') {
        setConfig((prev) => ({ ...prev, evolution: { ...prev.evolution, latch: cmd.on } }));
        if (!cmd.on) engineRef.current?.releaseAll();
      }
    });

    return () => {
      window.clearInterval(poll);
      unsub();
    };
  }, [pulseMidi, sourceClip]);

  // Scale-adaptive playable keys (8 notes starting from selected root in octave 3)
  const playableKeys = useMemo(() => {
    const scale = getScaleDef(config.theory.scaleId);
    const ivs = scale.intervals;
    const baseMidi = 48 + config.theory.keyPc;
    return QWERTY_KEYS.map((keyChar, i) => {
      const oct = Math.floor(i / ivs.length);
      const midi = baseMidi + ivs[i % ivs.length] + oct * 12;
      return {
        index: i,
        keyChar,
        midi,
        label: NOTE_NAMES_SHARP[((midi % 12) + 12) % 12],
      };
    });
  }, [config.theory.keyPc, config.theory.scaleId]);

  const triggerNoteDown = useCallback((voiceId: string, midi: number, uiIdx?: number) => {
    if (sourceClip && engineRef.current) {
      try { engineRef.current.setSourceClip(sourceClip.channels, sourceClip.sampleRate); } catch {}
    }
    engineRef.current?.noteOn(voiceId, midi, 0.9);
    if (uiIdx !== undefined) {
      setHeldKeyIndices((prev) => new Set(prev).add(uiIdx));
    }
  }, [sourceClip]);

  const triggerNoteUp = useCallback((voiceId: string, uiIdx?: number) => {
    engineRef.current?.noteOff(voiceId);
    if (uiIdx !== undefined) {
      setHeldKeyIndices((prev) => {
        const next = new Set(prev);
        next.delete(uiIdx);
        return next;
      });
    }
  }, []);

  // QWERTY realtime Hold-to-Evolve keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const idx = QWERTY_KEYS.indexOf(e.key.toLowerCase() as (typeof QWERTY_KEYS)[number]);
      if (idx >= 0 && playableKeys[idx]) {
        triggerNoteDown(`kbd-${idx}`, playableKeys[idx].midi, idx);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const idx = QWERTY_KEYS.indexOf(e.key.toLowerCase() as (typeof QWERTY_KEYS)[number]);
      if (idx >= 0) triggerNoteUp(`kbd-${idx}`, idx);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [playableKeys, triggerNoteDown, triggerNoteUp]);

  // 60fps Canvas loop for 3D Spatial Dome & Live Evolving Waveform Ribbons
  useEffect(() => {
    let raf = 0;
    const renderCanvases = (nowMs: number) => {
      const t = nowMs * 0.001;
      const cfg = configRef.current;
      const tel = telemetryRef.current;
      const evo = tel.evolveProgress;

      // 1. 3D Spatial Dome Canvas
      const sc = spatialCanvasRef.current;
      if (sc && sc.offsetWidth > 0) {
        const dpr = window.devicePixelRatio || 1;
        const w = sc.offsetWidth;
        const h = sc.offsetHeight;
        if (sc.width !== Math.round(w * dpr) || sc.height !== Math.round(h * dpr)) {
          sc.width = Math.round(w * dpr);
          sc.height = Math.round(h * dpr);
        }
        const ctx = sc.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const cx = w / 2;
          const cy = h / 2;
          const maxR = Math.min(w, h) * 0.42;

          for (let ring = 1; ring <= 3; ring++) {
            ctx.beginPath();
            ctx.arc(cx, cy, (maxR * ring) / 3, 0, Math.PI * 2);
            ctx.strokeStyle = ring === 3 ? 'rgba(0,218,243,0.34)' : 'rgba(255,255,255,0.12)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.moveTo(cx - maxR, cy); ctx.lineTo(cx + maxR, cy);
          ctx.moveTo(cx, cy - maxR); ctx.lineTo(cx, cy + maxR);
          ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          ctx.stroke();

          // Listener head
          ctx.beginPath();
          ctx.arc(cx, cy, 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,218,243,0.14)';
          ctx.fill();
          ctx.strokeStyle = '#00DAF3';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 4, cy - 10); ctx.lineTo(cx, cy - 15); ctx.lineTo(cx + 4, cy - 10);
          ctx.stroke();

          // Swarm grain satellites
          if (cfg.spatial.mode === 'swarm' || cfg.engines.granular_3d > 0.35) {
            for (let p = 0; p < 12; p++) {
              const ang = (p / 12) * Math.PI * 2 + t * (p % 2 === 0 ? 1 : -1) * (0.5 + cfg.spatial.speed * 1.8 + evo * 2);
              const pr = maxR * (0.34 + (p % 4) * 0.14 + evo * 0.16);
              ctx.beginPath();
              ctx.arc(cx + Math.sin(ang) * pr, cy - Math.cos(ang) * pr, 2.2 + evo * 2.2, 0, Math.PI * 2);
              ctx.fillStyle = cfg.theory.disobey > 0.66 ? 'rgba(212,0,85,0.78)' : 'rgba(0,218,243,0.72)';
              ctx.fill();
            }
          }

          // Primary 3D Source Puck
          const rad = (tel.azDeg * Math.PI) / 180;
          const distNorm = Math.min(1, Math.max(0.18, tel.distM / 3.8));
          const sx = cx + Math.sin(rad) * maxR * distNorm;
          const sy = cy - Math.cos(rad) * maxR * distNorm;

          ctx.beginPath();
          ctx.arc(cx, cy, maxR * distNorm, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,140,0,0.22)';
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);

          const auraR = 24 + evo * 22 + Math.max(0, tel.elDeg) * 0.2;
          const grad = ctx.createRadialGradient(sx, sy, 3, sx, sy, auraR);
          grad.addColorStop(0, 'rgba(255,140,0,0.92)');
          grad.addColorStop(0.5, cfg.theory.disobey > 0.66 ? 'rgba(212,0,85,0.45)' : 'rgba(0,218,243,0.42)');
          grad.addColorStop(1, 'transparent');
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.arc(sx, sy, auraR, 0, Math.PI * 2); ctx.fill();

          ctx.beginPath();
          ctx.arc(sx, sy, 7 + evo * 4, 0, Math.PI * 2);
          ctx.fillStyle = '#FF8C00';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
        }
      }

      // 2. Evolving Morph Waveform Canvas
      const wc = waveCanvasRef.current;
      if (wc && wc.offsetWidth > 0) {
        const dpr = window.devicePixelRatio || 1;
        const w = wc.offsetWidth;
        const h = wc.offsetHeight;
        if (wc.width !== Math.round(w * dpr) || wc.height !== Math.round(h * dpr)) {
          wc.width = Math.round(w * dpr);
          wc.height = Math.round(h * dpr);
        }
        const ctx = wc.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const cy = h / 2;
          const colors = ['#00DAF3', '#FF8C00', '#D40055'];
          for (let layer = 0; layer < 3; layer++) {
            ctx.beginPath();
            for (let x = 0; x <= w; x += 4) {
              const u = x / w;
              const env = Math.sin(u * Math.PI);
              const freq = (2.4 + layer * 1.7) * (1 + evo * 2.5);
              const harm = Math.sin(u * Math.PI * 2 * freq + t * (2.2 + layer) + layer);
              const inharm = Math.sin(u * 43 * (1 + cfg.theory.disobey) - t * 8.5) * cfg.theory.disobey * (0.22 + evo * 0.9);
              const val = cfg.engines.wavefold_formant > 0.45
                ? Math.sin((harm + inharm) * (1.7 + evo * 2.2))
                : (harm + inharm);
              const amp = (11 + evo * 44 * cfg.evolution.morphDepth) * env * (layer === 1 ? 1.15 : 0.72);
              const y = cy + val * amp;
              if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = colors[layer];
            ctx.lineWidth = layer === 1 ? 2.5 : 1.4;
            ctx.globalAlpha = layer === 1 ? 0.95 : 0.55;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }

      raf = requestAnimationFrame(renderCanvases);
    };
    raf = requestAnimationFrame(renderCanvases);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleSpatialPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - r.left) - r.width / 2;
    const dy = (e.clientY - r.top) - r.height / 2;
    const maxR = Math.min(r.width, r.height) * 0.42;
    const azDeg = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
    const distM = Number(Math.max(0.55, Math.min(3.8, (Math.hypot(dx, dy) / maxR) * 3.8)).toFixed(2));
    setConfig((prev) => ({
      ...prev,
      spatial: { ...prev.spatial, mode: 'manual', azDeg, distM },
    }));
  }, []);

  const handleCompilePrompt = useCallback(() => {
    setConfig((prev) => compileMorphMutationPrompt(promptInput, prev));
    const msg = 'Mutation prompt compiled → 3D trajectory, engines & harmonic gravity updated!';
    setStatusLine(msg);
    onNotify?.(msg);
  }, [promptInput, onNotify]);

  const handleApplySpark = useCallback((sparkId: string) => {
    const sp = MORPH_SPARK_PRESETS.find((s) => s.id === sparkId);
    if (!sp) return;
    setPromptInput(sp.prompt);
    setConfig((prev) => ({
      ...prev,
      prompt: sp.prompt,
      spatial: { ...prev.spatial, ...(sp.config.spatial ?? {}) },
      theory: { ...prev.theory, ...(sp.config.theory ?? {}) },
      evolution: { ...prev.evolution, ...(sp.config.evolution ?? {}) },
      engines: { ...prev.engines, ...(sp.config.engines ?? {}) },
    }));
    setStatusLine(`Loaded "${sp.label}" mutation — hold any note or orb to evolve in 3D!`);
  }, []);

  const handleWildcard = useCallback(() => {
    const next = generateAlwaysGoodWildcard(Date.now() & 0x7fffffff);
    setConfig(next);
    setPromptInput(next.prompt);
    setStatusLine('Always-Good Wildcard generated! Hold a key or press Bounce 3D Morph.');
  }, []);

  const bounceHighRes = useCallback((target: 'host' | 'edit') => {
    setBouncing(true);
    try {
      const sr = sourceClip?.sampleRate ?? 48000;
      const srcChannels: [Float32Array, Float32Array] = sourceClip
        ? sourceClip.channels
        : (() => {
            // Synthesize rich percussive-harmonic seed impulse if no source clip loaded yet
            const len = sr * 3;
            const l = new Float32Array(len);
            const r = new Float32Array(len);
            for (let i = 0; i < len; i++) {
              const t = i / sr;
              const env = Math.exp(-t * 1.35) + 0.18 * Math.sin(t * 2.5);
              l[i] = Math.sin(2 * Math.PI * 146.83 * t) * 0.45 * env + Math.sin(2 * Math.PI * 293.66 * t) * 0.25 * env;
              r[i] = Math.sin(2 * Math.PI * 146.83 * t + 0.2) * 0.45 * env + Math.sin(2 * Math.PI * 220 * t) * 0.25 * env;
            }
            return [l, r];
          })();

      const rendered = renderMorphedAudio({
        source: srcChannels,
        sampleRate: sr,
        config,
        midiNote: 48 + config.theory.keyPc,
        durationSec: Math.max(2.5, Math.min(8, srcChannels[0].length / sr)),
      });
      const outClip: ActiveStudioClip = {
        name: `${(sourceClip?.name || 'Morph_3D').replace(/\.wav$/i, '')}_Morphed3D.wav`,
        channels: rendered.channels,
        sampleRate: rendered.sampleRate,
      };
      if (target === 'edit') {
        onSendToEdit(outClip);
      } else {
        onBounceMorphedClip(outClip, `Morphed 3D (${rendered.theoryZone.toUpperCase()} · ${rendered.lufs.toFixed(1)} LUFS)`);
      }
      setStatusLine(`Bounced 3D Morph (${rendered.lufs.toFixed(1)} LUFS · ${rendered.peakDb.toFixed(1)} dBTP · ${rendered.spatialMode})`);
    } finally {
      setBouncing(false);
    }
  }, [sourceClip, config, onBounceMorphedClip, onSendToEdit]);

  const theoryZone = getTheoryGravityZone(config.theory.disobey);
  const theoryPct = Math.round(config.theory.disobey * 100);
  const scaleObj = getScaleDef(config.theory.scaleId);
  const keyName = NOTE_NAMES_SHARP[config.theory.keyPc];
  const evolvePct = Math.round(telemetry.evolveProgress * 100);

  return (
    <div className="space-y-4">
      {/* ── ROW A: SOURCE CLIP + DESCRIBE YOUR MUTATION BAR ── */}
      <div
        className="rounded-[24px] p-3.5 border space-y-3"
        style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Loaded Source Badge */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs shrink-0"
            style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.06))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
          >
            <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--pj-cyan, #00DAF3)' }} />
            <span className="opacity-65 font-semibold">Mutating:</span>
            <span className="font-extrabold max-w-[160px] truncate">{sourceClip?.name || 'Active Studio Render'}</span>
          </div>

          {/* Prompt-to-Mutate Input */}
          <div
            className="flex-1 min-w-[240px] flex items-center gap-2 px-3.5 py-1.5 rounded-full border"
            style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.06))', borderColor: 'var(--pj-border-strong, rgba(255,255,255,0.18))' }}
          >
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--pj-orange, #FF8C00)' }} />
            <input
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCompilePrompt(); }}
              placeholder="Describe how to mutate & evolve your sound as you hold..."
              className="flex-1 bg-transparent text-xs sm:text-sm font-medium outline-none"
            />
            <button
              type="button"
              onClick={handleCompilePrompt}
              className="h-7 px-3.5 rounded-full text-[11px] font-extrabold transition-all hover:brightness-110 shrink-0"
              style={{ background: 'var(--pj-orange, #FF8C00)', color: '#140804', boxShadow: 'var(--pj-glow-orange, 0 6px 20px rgba(255,140,0,0.3))' }}
            >
              Mutate Sound
            </button>
          </div>

          <button
            type="button"
            onClick={handleWildcard}
            className="h-9 px-3.5 rounded-full text-xs font-extrabold border flex items-center gap-1.5 transition-all hover:brightness-110 shrink-0"
            style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.06))', borderColor: 'var(--pj-border, rgba(255,255,255,0.14))' }}
          >
            <Dices className="w-3.5 h-3.5" style={{ color: 'var(--pj-magenta, #D40055)' }} />
            Wildcard
          </button>
        </div>

        {/* Instant Mutation Sparks */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold opacity-65 mr-1">Instant Sparks:</span>
            {MORPH_SPARK_PRESETS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleApplySpark(sp.id)}
                className="px-2.5 py-1 rounded-full font-bold border transition-all hover:scale-[1.02]"
                style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.14))', background: 'var(--pj-glass-1, rgba(255,255,255,0.03))' }}
              >
                {sp.emoji} {sp.label}
              </button>
            ))}
          </div>
          <span className="font-semibold opacity-70">{statusLine}</span>
        </div>
      </div>

      {/* ── ROW B: 3-COLUMN WORKBENCH (3D SPACE | HOLD-TO-EVOLVE | THEORY + ENGINES) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* COL 1: NATIVE 3D SPATIAL BEHAVIOR STAGE */}
        <div
          className="lg:col-span-4 rounded-[24px] p-4 border flex flex-col gap-3"
          style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: 'var(--pj-cyan, #00DAF3)' }}>
                Native 3D Immersive Default
              </div>
              <div className="text-sm font-black">How Sound Behaves in Space</div>
            </div>
            <button
              type="button"
              onClick={() => setConfig((p) => ({ ...p, spatial: { ...p.spatial, immersiveDefault: !p.spatial.immersiveDefault } }))}
              className="h-7 px-2.5 rounded-full text-[10px] font-extrabold border"
              style={{
                borderColor: config.spatial.immersiveDefault ? 'var(--pj-cyan, #00DAF3)' : 'var(--pj-border, rgba(255,255,255,0.16))',
                background: config.spatial.immersiveDefault ? 'var(--pj-cyan-soft, rgba(0,218,243,0.14))' : 'transparent',
                color: config.spatial.immersiveDefault ? 'var(--pj-cyan, #00DAF3)' : 'inherit',
              }}
            >
              {config.spatial.immersiveDefault ? '3D HOA-3 ON' : 'Stereo'}
            </button>
          </div>

          {/* Interactive 3D Dome Canvas */}
          <div
            onPointerDown={(e) => { draggingSpatialRef.current = true; handleSpatialPointer(e); }}
            onPointerMove={(e) => { if (draggingSpatialRef.current) handleSpatialPointer(e); }}
            onPointerUp={() => { draggingSpatialRef.current = false; }}
            onPointerLeave={() => { draggingSpatialRef.current = false; }}
            className="relative h-[215px] rounded-[20px] border overflow-hidden cursor-grab active:cursor-grabbing select-none"
            style={{
              borderColor: 'var(--pj-border, rgba(255,255,255,0.14))',
              background: 'radial-gradient(circle at 50% 50%, rgba(0,218,243,0.14) 0%, rgba(107,0,153,0.18) 54%, rgba(7,7,14,0.88) 100%)',
            }}
          >
            <canvas ref={spatialCanvasRef} className="w-full h-full block" />
            <div className="pointer-events-none absolute top-2.5 left-3 px-2 py-0.5 rounded-full text-[10px] font-bold bg-black/55 text-[#00DAF3]">
              FRONT · {telemetry.immersivePath.toUpperCase()}
            </div>
            <div className="pointer-events-none absolute bottom-2.5 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-black/60 text-white/90">
              AZ {Math.round(telemetry.azDeg)}° · EL {telemetry.elDeg >= 0 ? '+' : ''}{Math.round(telemetry.elDeg)}° · {telemetry.distM.toFixed(1)}m
            </div>
          </div>

          {/* 6 Spatial Physics Behavior Pills */}
          <div className="grid grid-cols-3 gap-1.5">
            {SPATIAL_MODES.map((m) => {
              const on = config.spatial.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, spatial: { ...p.spatial, mode: m.id } }))}
                  className="py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all"
                  style={{
                    borderColor: on ? 'var(--pj-cyan, #00DAF3)' : 'var(--pj-border, rgba(255,255,255,0.12))',
                    background: on ? 'var(--pj-cyan-soft, rgba(0,218,243,0.16))' : 'transparent',
                    color: on ? 'var(--pj-cyan, #00DAF3)' : 'inherit',
                  }}
                >
                  {m.icon} {m.label}
                </button>
              );
            })}
          </div>

          {/* 3D Room + Elevation + Speed */}
          <div className="grid grid-cols-3 gap-2 pt-0.5 text-[10px]">
            <label className="space-y-1">
              <span className="font-bold opacity-70 block">3D Room</span>
              <select
                value={config.spatial.room}
                onChange={(e) => setConfig((p) => ({ ...p, spatial: { ...p.spatial, room: e.target.value as MorphRoomPreset } }))}
                className="w-full h-7 px-2 rounded-lg text-[11px] font-bold border outline-none"
                style={{ background: 'var(--bg-color, #110E1B)', borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}
              >
                <option value="cathedral">Cathedral</option>
                <option value="scoring">Scoring Stage</option>
                <option value="hall">Concert Hall</option>
                <option value="studio">Tight Studio</option>
                <option value="off">Dry Void</option>
              </select>
            </label>
            <label className="space-y-1">
              <div className="flex justify-between font-bold opacity-70">
                <span>Height</span><span>{config.spatial.elDeg >= 0 ? '+' : ''}{config.spatial.elDeg}°</span>
              </div>
              <input
                type="range" min={-60} max={90} value={config.spatial.elDeg}
                onChange={(e) => setConfig((p) => ({ ...p, spatial: { ...p.spatial, elDeg: Number(e.target.value) } }))}
                className="w-full accent-[#00DAF3]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between font-bold opacity-70">
                <span>Speed</span><span>{Math.round(config.spatial.speed * 100)}%</span>
              </div>
              <input
                type="range" min={0} max={100} value={Math.round(config.spatial.speed * 100)}
                onChange={(e) => setConfig((p) => ({ ...p, spatial: { ...p.spatial, speed: Number(e.target.value) / 100 } }))}
                className="w-full accent-[#00DAF3]"
              />
            </label>
          </div>
        </div>

        {/* COL 2: REAL-TIME HOLD-TO-EVOLVE CORE & PLAYABLE KEYS */}
        <div
          className="lg:col-span-4 rounded-[24px] p-4 border flex flex-col justify-between gap-3"
          style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: 'var(--pj-orange, #FF8C00)' }}>
                Real-Time Evolution Core
              </div>
              <div className="text-sm font-black">Hold Any Note to Mutate &amp; Evolve</div>
            </div>
            <button
              type="button"
              onClick={() => {
                const nextLatch = !config.evolution.latch;
                setConfig((p) => ({ ...p, evolution: { ...p.evolution, latch: nextLatch } }));
                if (!nextLatch) engineRef.current?.releaseAll();
              }}
              className="h-7 px-3 rounded-full text-[11px] font-extrabold border flex items-center gap-1"
              style={{
                borderColor: config.evolution.latch ? 'var(--pj-orange, #FF8C00)' : 'var(--pj-border, rgba(255,255,255,0.16))',
                color: config.evolution.latch ? 'var(--pj-orange, #FF8C00)' : 'inherit',
                background: config.evolution.latch ? 'var(--pj-orange-soft, rgba(255,140,0,0.14))' : 'transparent',
              }}
            >
              {config.evolution.latch ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              {config.evolution.latch ? 'Latch ON' : 'Latch'}
            </button>
          </div>

          {/* Click-and-Hold Evolution Visualizer Orb */}
          <div
            onPointerDown={() => {
              const root = 48 + config.theory.keyPc;
              triggerNoteDown('orb-1', root);
              triggerNoteDown('orb-2', root + 7);
            }}
            onPointerUp={() => { triggerNoteUp('orb-1'); triggerNoteUp('orb-2'); }}
            onPointerLeave={() => { triggerNoteUp('orb-1'); triggerNoteUp('orb-2'); }}
            className="relative h-[180px] rounded-[20px] border overflow-hidden cursor-pointer select-none"
            style={{
              borderColor: 'var(--pj-border, rgba(255,255,255,0.14))',
              background: 'radial-gradient(circle at 50% 45%, rgba(255,140,0,0.22), rgba(212,0,85,0.18) 48%, rgba(11,8,18,0.92) 100%)',
            }}
          >
            <canvas ref={waveCanvasRef} className="w-full h-full block" />
            <div className="pointer-events-none absolute top-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-bold">
              <span className="px-2.5 py-0.5 rounded-full bg-black/60 text-[#FF8C00]">
                {telemetry.activeNotes.length === 0
                  ? 'HOLD ORB, KEYS OR MIDI TO EVOLVE'
                  : evolvePct < 35
                    ? 'STAGE 1 · SOURCE LOCK'
                    : evolvePct < 72
                      ? 'STAGE 2 · SPECTRAL BLOOM'
                      : 'STAGE 3 · TRANSCEND / MUTATE'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-black/60 font-mono text-white">
                {evolvePct}%
              </span>
            </div>
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-1.5 bg-white/10">
              <div
                className="h-full transition-all duration-75"
                style={{ width: `${evolvePct}%`, background: 'linear-gradient(90deg, #06D6A0, #FF8C00, #D40055)' }}
              />
            </div>
          </div>

          {/* Interactive Playable Keys (Touch / Mouse / QWERTY A-K / MIDI) */}
          <div>
            <div className="flex items-center justify-between text-[10px] font-bold opacity-70 mb-1.5">
              <span>Hold Keys · QWERTY A–K · Auto-Mapped MIDI</span>
              <span style={{ color: 'var(--pj-orange, #FF8C00)' }}>
                {telemetry.activeNotes.length > 0 ? `${telemetry.activeNotes.length} active` : 'Ready'}
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {playableKeys.map((k) => {
                const held = heldKeyIndices.has(k.index);
                return (
                  <button
                    key={k.index}
                    type="button"
                    onPointerDown={(e) => { e.preventDefault(); triggerNoteDown(`ui-${k.index}`, k.midi, k.index); }}
                    onPointerUp={() => triggerNoteUp(`ui-${k.index}`, k.index)}
                    onPointerLeave={() => triggerNoteUp(`ui-${k.index}`, k.index)}
                    className="h-13 py-1.5 rounded-xl border flex flex-col items-center justify-between transition-all select-none"
                    style={{
                      borderColor: held ? 'var(--pj-orange, #FF8C00)' : 'var(--pj-border, rgba(255,255,255,0.14))',
                      background: held ? 'var(--pj-orange-soft, rgba(255,140,0,0.24))' : 'var(--pj-glass-2, rgba(255,255,255,0.05))',
                      boxShadow: held ? '0 0 18px rgba(255,140,0,0.45)' : 'none',
                    }}
                  >
                    <span className="text-[9px] font-mono uppercase opacity-60">{k.keyChar}</span>
                    <span className="text-xs font-black">{k.label}</span>
                    <span
                      className="w-4 h-1 rounded-full"
                      style={{ background: theoryZone === 'disobey' ? '#D40055' : theoryZone === 'bend' ? '#FF8C00' : '#06D6A0' }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Morph Depth + Hold Speed + Bounce Buttons */}
          <div className="grid grid-cols-2 gap-3 text-[10px]">
            <label className="space-y-1">
              <div className="flex justify-between font-bold opacity-70">
                <span>Morph Depth</span><span>{Math.round(config.evolution.morphDepth * 100)}%</span>
              </div>
              <input
                type="range" min={0} max={100} value={Math.round(config.evolution.morphDepth * 100)}
                onChange={(e) => setConfig((p) => ({ ...p, evolution: { ...p.evolution, morphDepth: Number(e.target.value) / 100 } }))}
                className="w-full accent-[#FF8C00]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between font-bold opacity-70">
                <span>Hold Speed</span><span>{Math.round(config.evolution.evolveRate * 100)}%</span>
              </div>
              <input
                type="range" min={10} max={100} value={Math.round(config.evolution.evolveRate * 100)}
                onChange={(e) => setConfig((p) => ({ ...p, evolution: { ...p.evolution, evolveRate: Number(e.target.value) / 100 } }))}
                className="w-full accent-[#FF8C00]"
              />
            </label>
          </div>
        </div>

        {/* COL 3: MUSIC THEORY OBEY ↔ DISOBEY + OPEN-SOURCE MORPH ENGINES */}
        <div
          className="lg:col-span-4 rounded-[24px] p-4 border flex flex-col gap-3"
          style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
        >
          {/* Music Theory Gravity Dial */}
          <div
            className="rounded-[18px] p-3.5 border space-y-2.5"
            style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-[0.2em]" style={{ color: 'var(--pj-lilac, #D0BCFF)' }}>
                  Harmonic Gravity · Theory.ts
                </div>
                <div
                  className="text-xs sm:text-sm font-black"
                  style={{ color: theoryZone === 'obey' ? '#06D6A0' : theoryZone === 'bend' ? '#FF8C00' : '#D40055' }}
                >
                  {theoryZone === 'obey'
                    ? 'OBEY — Scale-Locked Harmonic Bliss'
                    : theoryZone === 'bend'
                      ? 'BEND — Modal Drift & Jazz Tension'
                      : 'DISOBEY — Alien Inharmonic Chaos'}
                </div>
              </div>
              <span className="text-xs font-mono font-black px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}>
                {theoryPct}%
              </span>
            </div>

            <input
              type="range" min={0} max={100} value={theoryPct}
              onChange={(e) => setConfig((p) => ({ ...p, theory: { ...p.theory, disobey: Number(e.target.value) / 100 } }))}
              className="w-full h-2.5 rounded-full appearance-none cursor-pointer"
              style={{ background: 'linear-gradient(90deg, #06D6A0 0%, #00DAF3 34%, #FF8C00 66%, #D40055 100%)' }}
            />
            <div className="flex justify-between text-[9px] font-extrabold tracking-wider">
              <span style={{ color: '#06D6A0' }}>OBEY THEORY</span>
              <span style={{ color: '#FF8C00' }}>BEND / JAZZ</span>
              <span style={{ color: '#D40055' }}>DISOBEY / INSANE</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <select
                value={config.theory.keyPc}
                onChange={(e) => setConfig((p) => ({ ...p, theory: { ...p.theory, keyPc: Number(e.target.value) } }))}
                className="h-8 px-2.5 rounded-xl text-xs font-bold border outline-none"
                style={{ background: 'var(--bg-color, #110E1B)', borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}
              >
                {NOTE_NAMES_SHARP.map((n, pc) => (
                  <option key={n} value={pc}>Key: {n}</option>
                ))}
              </select>
              <select
                value={config.theory.scaleId}
                onChange={(e) => setConfig((p) => ({ ...p, theory: { ...p.theory, scaleId: e.target.value } }))}
                className="h-8 px-2.5 rounded-xl text-xs font-bold border outline-none"
                style={{ background: 'var(--bg-color, #110E1B)', borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}
              >
                {SCALES.filter((s) => CURATED_SCALES.includes(s.id)).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="text-[10px] opacity-70 leading-snug">
              {theoryZone === 'obey'
                ? `Resonators, shimmer grains & notes snap strictly to ${keyName} ${scaleObj.name}. Zero bad notes.`
                : theoryZone === 'bend'
                  ? `Adds #11/♭9 modal tensions & expressive micro-glide around ${keyName} ${scaleObj.name}.`
                  : 'Shatters 12-TET: Bessel metallic ratios, xenharmonic stretch & Shepard drift (LUFS-safe).'}
            </div>
          </div>

          {/* 4 Open-Source Wave Manipulation Algorithms */}
          <div
            className="rounded-[18px] p-3.5 border space-y-2 flex-1"
            style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.05))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
          >
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-extrabold uppercase tracking-[0.18em] opacity-70">Open-Source Morph Engines</span>
              <span className="font-bold" style={{ color: '#06D6A0' }}>Realtime DSP + Neural</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {ENGINE_CARDS.map((eng) => {
                const active = config.engines[eng.id] > 0.1;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setConfig((p) => ({
                      ...p,
                      engines: { ...p.engines, [eng.id]: p.engines[eng.id] > 0.1 ? 0 : 0.85 },
                    }))}
                    className="p-2 rounded-xl border text-left transition-all"
                    style={{
                      borderColor: active ? 'var(--pj-magenta, #D40055)' : 'var(--pj-border, rgba(255,255,255,0.12))',
                      background: active ? 'var(--pj-purple-soft, rgba(107,0,153,0.2))' : 'transparent',
                    }}
                  >
                    <div className="text-[11px] font-extrabold">{eng.icon} {eng.name}</div>
                    <div className="text-[9px] opacity-65">{eng.sub}</div>
                  </button>
                );
              })}
            </div>

            <div className="pt-1.5 border-t flex items-center justify-between gap-2 text-[10px]" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}>
              <span className="font-bold opacity-70 shrink-0">Neural Timbre:</span>
              <select
                value={config.neuralModel}
                onChange={(e) => setConfig((p) => ({ ...p, neuralModel: e.target.value as NeuralMorphModelId }))}
                className="flex-1 h-7 px-2 rounded-full text-[10px] font-bold border outline-none"
                style={{ background: 'var(--bg-color, #110E1B)', borderColor: 'var(--pj-border, rgba(255,255,255,0.16))' }}
              >
                {MORPH_NEURAL_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>{m.label} ({m.license})</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* ── ROW C: AUTO-MAPPED MIDI HARDWARE STRIP + BOUNCE ACTIONS ── */}
      <div
        className="rounded-[24px] p-4 border space-y-3"
        style={{ background: 'var(--pj-glass-1, rgba(255,255,255,0.04))', borderColor: 'var(--pj-border, rgba(255,255,255,0.12))' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5"
              style={{ background: 'var(--pj-success-soft, rgba(6,214,160,0.14))', color: '#06D6A0' }}
            >
              <span
                className="w-2 h-2 rounded-full transition-transform"
                style={{ background: '#06D6A0', transform: midiFlash ? 'scale(1.45)' : 'scale(1)', boxShadow: '0 0 8px #06D6A0' }}
              />
              MIDI Hardware Auto-Map
            </span>
            <span className="text-xs font-bold opacity-85">
              {midiDevices.length > 0
                ? `Connected: ${midiDevices.join(' · ')}`
                : 'Plug in Maschine, Komplete Kontrol, Launchkey, Akai MPK, Arturia KeyLab or any USB-MIDI controller'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (learningKnob !== null) {
                  cancelMorphMidiLearn();
                  setLearningKnob(null);
                } else {
                  armMorphKnobLearn(0);
                  setLearningKnob(0);
                }
              }}
              className="h-7 px-3 rounded-full text-[11px] font-extrabold border flex items-center gap-1"
              style={{
                borderColor: learningKnob !== null ? '#D40055' : 'var(--pj-border, rgba(255,255,255,0.16))',
                background: learningKnob !== null ? 'var(--pj-magenta-soft, rgba(212,0,85,0.2))' : 'transparent',
                color: learningKnob !== null ? '#D40055' : 'inherit',
              }}
            >
              <Zap className="w-3 h-3" />
              {learningKnob !== null ? `Wiggle HW Knob for #${learningKnob + 1}` : 'MIDI Learn'}
            </button>

            <button
              type="button"
              disabled={bouncing}
              onClick={() => bounceHighRes('edit')}
              className="h-7 px-3 rounded-full text-[11px] font-extrabold border flex items-center gap-1"
              style={{ borderColor: 'var(--pj-cyan, #00DAF3)', color: 'var(--pj-cyan, #00DAF3)' }}
            >
              <Wand2 className="w-3 h-3" />
              Bounce to Edit &amp; Repair
            </button>

            <button
              type="button"
              disabled={bouncing}
              onClick={() => bounceHighRes('host')}
              className="h-7 px-3.5 rounded-full text-[11px] font-extrabold text-white flex items-center gap-1 hover:brightness-110"
              style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }}
            >
              <Disc3 className="w-3 h-3" />
              {bouncing ? 'Rendering 3D…' : 'Bounce 3D Morph Clip'}
            </button>
          </div>
        </div>

        {/* 8 Live Auto-Mapped Hardware Encoders */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {MORPH_MIDI_KNOBS.map((k) => {
            const val01 = readMorphKnobValue(config, k.index);
            const pct = Math.round(val01 * 100);
            const deg = -135 + val01 * 270;
            const armed = getLearningMorphKnobIndex() === k.index || learningKnob === k.index;
            return (
              <div
                key={k.id}
                onClick={() => {
                  if (learningKnob !== null) {
                    armMorphKnobLearn(k.index);
                    setLearningKnob(k.index);
                  }
                }}
                className="rounded-2xl p-2 border text-center space-y-1 transition-all"
                style={{
                  background: 'var(--pj-glass-2, rgba(255,255,255,0.05))',
                  borderColor: armed ? '#D40055' : 'var(--pj-border, rgba(255,255,255,0.12))',
                }}
              >
                <div className="text-[9px] font-mono font-bold opacity-65">
                  {armed ? 'WIGGLE CC…' : k.defaultCcLabel}
                </div>
                <div
                  className="mx-auto w-9 h-9 rounded-full border-2 flex items-center justify-center relative"
                  style={{ borderColor: k.accent }}
                >
                  <div
                    className="w-1 h-3.5 rounded-full origin-bottom absolute bottom-1/2"
                    style={{ background: k.accent, transform: `rotate(${deg}deg)` }}
                  />
                  <span className="text-[10px] font-mono font-black">{pct}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pct}
                  onChange={(e) => setConfig((prev) => applyMorphKnobValue(prev, k.index, Number(e.target.value) / 100))}
                  className="w-full h-1 accent-[#FF8C00] cursor-pointer"
                />
                <div className="text-[10px] font-extrabold truncate">{k.label}</div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] opacity-65 flex-wrap gap-2">
          <span className="flex items-center gap-1.5">
            <Radio className="w-3 h-3" style={{ color: '#00DAF3' }} />
            <strong>Auto-Bound Expression:</strong> Keys/Pads → Hold-to-Evolve · Mod/Aftertouch → Evolution Surge · Pitch Bend → Glide/Doppler · Sustain → Latch
          </span>
        </div>
      </div>
    </div>
  );
};

export default SfxMorphWarpLab;
