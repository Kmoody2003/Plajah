// One look, drawn the same way everywhere: Preview, Live and the second screen all use this, so what you check in
// Preview is what the room sees. Changing the look on Live keeps the old one running on top while it fades away.
import React, { useEffect, useReducer, useRef } from 'react';
import AudioVisualizer from '../components/AudioVisualizer';
import StudioStage from '../components/StudioStage';
import FluxStage from '../components/FluxStage';
import ShaderLayer from '../components/ShaderLayer';
import ButterchurnLayer from '../components/ButterchurnLayer';
import MidiNotesScene from '../components/MidiNotesScene';
import ThreeScene, { type Three3DConfig } from '../components/ThreeScene';
import TextOverlay from '../components/TextOverlay';
import { useReactingAnalyser } from '../engine/reactingAnalyser';
import { isFluxMode, isStudioMode, type VisualizationConfig, type VisualizerMode } from '../types';

export interface LookState {
  config: VisualizationConfig;
  /** A shader's code, or null when the look is something else. */
  src: string | null; start: number; params: number[];
  mode: VisualizerMode | null;
  milk: boolean; milkIdx: number; milkBlend: string; milkOpacity: number;
  notes: boolean; three: Three3DConfig | null;
}

export const TUNE = { tuneIntensity: 80, tuneColour: 0, tuneSpeed: 50, tuneMusic: 50 } as const;
export const speedOf = (c: VisualizationConfig) => { const v = c.tuneSpeed ?? 50; return v <= 50 ? v / 50 : 1 + (v - 50) / 25; };

/** Intensity, Colour and the final grade, as one filter the graphics chip applies while it shows the picture. */
export function lookFilter(c: VisualizationConfig): string | undefined {
  const b = (.25 + (c.tuneIntensity ?? 80) * .009375) * (c.gradeBrightness ?? 1), h = Math.round((c.tuneColour ?? 0) * 3.6) % 360, k = c.gradeContrast ?? 1, s = c.gradeSaturation ?? 1, f: string[] = [];
  if (Math.abs(b - 1) > .004) f.push(`brightness(${b.toFixed(3)})`);
  if (k !== 1) f.push(`contrast(${k})`); if (s !== 1) f.push(`saturate(${s})`); if (h) f.push(`hue-rotate(${h}deg)`);
  return f.length ? f.join(' ') : undefined;
}

export const hasLook = (l: LookState) => !!(l.src || l.mode || l.milk || l.notes || l.three);

const fill: React.CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden' };

interface SourceProps {
  look: LookState; analyser: AnalyserNode; isPlaying: boolean; albumUrl?: string;
  onError?: (e: string | null) => void; onMilkMeta?: (m: { count: number; name: string }) => void; onMilkThumb?: (name: string, url: string) => void;
}
export const LookSource: React.FC<SourceProps> = ({ look, analyser, isPlaying, albumUrl, onError, onMilkMeta, onMilkThumb }) => {
  const c = look.config, heard = useReactingAnalyser(analyser, c.tuneMusic), speed = speedOf(c);
  const scene = look.mode ? { ...c, mode: look.mode, speed: c.speed * speed } : c;
  return (
    <div style={{ ...fill, filter: lookFilter(c) }}>
      {look.three ? <ThreeScene analyser={heard} config={look.three} albumUrl={albumUrl} palette={c.colorPalette} /> : <>
        {look.src && <ShaderLayer analyser={heard} source={look.src} startTimeMs={look.start} params={look.params} speed={speed} onError={onError} />}
        {!look.src && look.mode && (isFluxMode(look.mode) ? <FluxStage analyser={heard} config={{ ...c, mode: look.mode }} isPlaying={isPlaying} />
          : isStudioMode(look.mode) ? <StudioStage analyser={heard} config={scene} isPlaying={isPlaying} />
            : <AudioVisualizer analyser={heard} config={scene} isPlaying={isPlaying} hasBackground={false} />)}
        {look.notes && <MidiNotesScene palette={c.colorPalette} />}
        {look.milk && <ButterchurnLayer analyser={heard} presetIndex={look.milkIdx} blendMode={look.milkBlend} layerOpacity={look.milkOpacity} onMeta={onMilkMeta} onThumbnail={onMilkThumb} />}
      </>}
    </div>
  );
};

/** What the words say: your own, the song's title, or the line being sung. */
export function withWords(c: VisualizationConfig, title: string, line: string): VisualizationConfig {
  if (c.textFrom === 'title' && title) return c.textContent === title ? c : { ...c, textContent: title };
  if (c.textFrom === 'lyrics') return { ...c, textContent: line || ' ', enableCaptions: false };
  return c;
}

interface Deck { id: number; look: LookState; out?: number; in?: number }
const READY = 160;      // ms the new look gets to draw before the old one starts to go

/** The look that is on, and for a moment the one it replaced. The change happens when `key` does. */
export function useDecks(look: LookState, key: string, fadeMs: number): Deck[] {
  const [, redraw] = useReducer((n: number) => n + 1, 0), now = useRef<{ id: number; key: string; look: LookState; in?: number; old: Deck | null }>({ id: 1, key, look, old: null }), n = now.current;
  if (n.key !== key) { n.old = { id: n.id, look: n.look, out: fadeMs }; n.in = hasLook(n.look) ? undefined : fadeMs; n.id++; n.key = key; }
  n.look = look;
  useEffect(() => { if (!n.old) return; const t = setTimeout(() => { n.old = null; redraw(); }, READY + fadeMs + 60); return () => clearTimeout(t); }, [n.id]);  // eslint-disable-line react-hooks/exhaustive-deps
  const on = { id: n.id, look, in: n.in };
  return n.old ? [on, n.old] : [on];
}
const leaving = (d: Deck): React.CSSProperties => d.in !== undefined && d.out === undefined ? { ...fill, animation: `px-in ${Math.max(1, d.in)}ms linear ${READY}ms both` } : d.out === undefined ? fill : { ...fill, animation: `px-out ${Math.max(1, d.out)}ms linear ${READY}ms both` };

export const LookDecks: React.FC<{ decks: Deck[] } & Omit<SourceProps, 'look'>> = ({ decks, ...p }) => <>
  {decks.map(d => <div key={d.id} style={leaving(d)}><LookSource {...p} look={d.look} /></div>)}
</>;
export const WordDecks: React.FC<{ decks: Deck[]; analyser: AnalyserNode | null; isPlaying: boolean; title: string; line: string }> = ({ decks, analyser, isPlaying, title, line }) => <>
  {decks.map(d => <div key={d.id} style={leaving(d)}><TextOverlay config={withWords(d.look.config, title, line)} analyser={analyser} isPlaying={isPlaying} /></div>)}
</>;
