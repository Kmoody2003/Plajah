// The parts of the Play screen: the song, the two pictures' controls, the words, and the wall of looks.
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Radio, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import { fluxStrip, setPicture, shippedModeStill, shippedShaderStill } from './vizStills';
import { ShaderPreviewTile, GeneratorPreviewTile } from '../components/ShaderPreviewTile';
import { TEXT_FONTS } from '../components/TextOverlay';
import { beatClock } from '../engine/core/beatClock';
import { MODE_TO_FLUX_SCENE, type VisualizationConfig } from '../types';
import { KINDS, LOOKS, milkItem, type Kind, type LookItem } from './looks';
import { TUNE } from './LookPicture';
import { PRESET_PALETTES } from './PixelsInspector';

type Tune = (patch: Partial<VisualizationConfig>) => void;

/** 1:05 */
export const clock = (s: number) => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

/** The line being sung at a moment, from timed (LRC) lyrics. */
export function lineAt(lrc: string, t: number): string {
  let line = '';
  for (const m of lrc.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]([^\[\n]*)/g)) { if (+m[1] * 60 + +m[2] > t + .05) break; line = m[3].trim(); }
  return line;
}

/** The song's loudness along its length, for the waveform. Read once per song, off to the side. */
export function useWaveform(url: string | undefined): number[] | null {
  const [p, set] = useState<number[] | null>(null);
  useEffect(() => {
    set(null); if (!url) return; let off = false;
    (async () => {
      const d = await new OfflineAudioContext(1, 8, 8000).decodeAudioData(await (await fetch(url)).arrayBuffer()), c = d.getChannelData(0), n = 120, step = Math.max(1, Math.floor(c.length / n)), out: number[] = [];
      for (let i = 0; i < n; i++) { let m = 0; for (let j = i * step; j < (i + 1) * step; j += 7) m = Math.max(m, Math.abs(c[j] || 0)); out.push(m); }
      const top = Math.max(...out, .01); if (!off) set(out.map(v => v / top));
    })().catch(() => { /* no waveform for this file; the bar still works */ });
    return () => { off = true; };
  }, [url]);
  return p;
}

export type Listen = 'file' | 'platform' | 'mic';
export interface SongBarProps {
  title: string; playing: boolean; at: number; length: number; volume: number; peaks: number[] | null; listen: Listen; hasSong: boolean; note: string;
  tracks: { id: string; title: string; artist?: string }[]; trackId: string | null; onTrack: (id: string) => void;
  onLoad: (f: File) => void; onToggle: () => void; onSeek: (t: number) => void; onVolume: (v: number) => void; onListen: (l: Listen) => void; onPrev?: () => void; onNext?: () => void;
  recording: boolean; onRecord: () => void;
}
export const SongBar: React.FC<SongBarProps> = s => {
  const [open, setOpen] = useState(false), at = s.length > 0 ? s.at / s.length : 0, bars = s.peaks ?? FLAT;
  return (
    <section aria-label="Song" className="px-panel px-row">
      <label className="px-b white">{s.hasSong && s.listen === 'file' ? 'Change song' : 'Load a song'}<input type="file" accept="audio/*" onChange={e => { const f = e.target.files?.[0]; if (f) s.onLoad(f); e.target.value = ''; }} /></label>
      <div className="px-row" style={{ gap: 6 }}>
        <button className="px-b round" aria-label={s.onPrev ? 'Previous song' : 'Back to the start'} onClick={s.onPrev ?? (() => s.onSeek(0))}><SkipBack size={18} /></button>
        <button className="px-b round" aria-label={s.playing ? 'Pause' : 'Play'} disabled={!s.hasSong || s.listen === 'mic'} onClick={s.onToggle}>{s.playing ? <Pause size={18} /> : <Play size={18} />}</button>
        {s.onNext && <button className="px-b round" aria-label="Next song" onClick={s.onNext}><SkipForward size={18} /></button>}
      </div>
      <div className="px-song">
        <span><b>{s.title || 'No song yet'}</b><span className="px-quiet" style={{ fontVariantNumeric: 'tabular-nums' }}>{s.listen === 'mic' ? 'Listening' : `${clock(s.at)} / ${clock(s.length)}`}</span></span>
        <div className="px-wave"><div aria-hidden>{bars.map((v, i) => <i key={i} style={{ height: `${Math.max(8, v * 100)}%`, background: i / bars.length < at ? '#FF8C00' : 'rgba(255,255,255,.28)' }} />)}</div>
          <input type="range" aria-label="Place in the song" min={0} max={s.length || 1} step={.1} value={s.at} disabled={!s.hasSong || s.listen === 'mic'} onChange={e => s.onSeek(+e.target.value)} /></div>
      </div>
      <label className="px-row px-only-wide" style={{ gap: 6 }}><Volume2 size={18} aria-hidden /><input type="range" aria-label="Volume" min={0} max={1} step={.01} value={s.volume} onChange={e => s.onVolume(+e.target.value)} style={{ width: 84, accentColor: '#D0BCFF' }} /></label>
      <button className="px-b" aria-pressed={s.listen === 'platform'} aria-expanded={open} onClick={() => { if (s.tracks.length) s.onListen('platform'); setOpen(v => !v); }}>Plajah playlist</button>
      <button className="px-b" aria-pressed={s.listen === 'mic'} onClick={() => s.onListen(s.listen === 'mic' ? (s.tracks.length ? 'platform' : 'file') : 'mic')}><Radio size={16} />Live input</button>
      <button className={'px-b' + (s.recording ? ' hot' : '')} aria-pressed={s.recording} onClick={s.onRecord}><i aria-hidden style={{ width: 12, height: 12, borderRadius: '50%', background: s.recording ? '#fff' : '#FF5A5A' }} />{s.recording ? 'Stop recording' : 'Record'}</button>
      {open && (s.tracks.length
        ? <div className="px-tracks">{s.tracks.map(t => <button key={t.id} aria-current={t.id === s.trackId} onClick={() => { s.onListen('platform'); s.onTrack(t.id); }}>{t.title}{t.artist ? ` · ${t.artist}` : ''}</button>)}</div>
        : <p className="px-quiet" style={{ flex: '1 1 100%', margin: 0 }}>To play your Plajah music here, open an album or playlist in Chora and choose Pixels.</p>)}
      {s.note && <p role="status" className="px-quiet" style={{ flex: '1 1 100%', margin: 0 }}>{s.note}</p>}
    </section>
  );
};
const FLAT = Array.from({ length: 120 }, () => .3);

/** Tempo, with a light that blinks on the beat. Tap it to set it by hand. */
export const Tempo: React.FC = () => {
  const [bpm, set] = useState(Math.round(beatClock.bpm));
  useEffect(() => { const t = setInterval(() => set(Math.round(beatClock.bpm)), 500); return () => clearInterval(t); }, []);
  const tap = () => { beatClock.tap(performance.now()); set(Math.round(beatClock.bpm)); };
  return <button className="px-b" aria-label={`Tap the tempo, ${bpm} beats a minute`} title="Follows the music. Tap in time to set it yourself." onPointerDown={tap} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') tap(); }}><i aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', background: '#00DAF3', animation: `px-beat ${(60 / bpm).toFixed(3)}s linear infinite` }} />Tap {bpm} BPM</button>;
};

export const Slide: React.FC<{ label: string; say?: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void }> = ({ label, say, value, min = 0, max = 100, step = 1, onChange }) => (
  <label className="px-s"><span>{label}{say !== undefined && <small>{say}</small>}</span><input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} /></label>
);

export const LookSliders: React.FC<{ config: VisualizationConfig; tune: Tune; names?: { name: string }[]; params: number[]; onParam: (i: number, v: number) => void; usesPalette: boolean }> = ({ config: c, tune, names, params, onParam, usesPalette }) => {
  const [more, setMore] = useState(false), v = { i: c.tuneIntensity ?? TUNE.tuneIntensity, h: c.tuneColour ?? 0, s: c.tuneSpeed ?? 50, m: c.tuneMusic ?? 50 }, own = names?.slice(0, 4) ?? [];
  const times = (n: number, top: number) => n === 0 ? '' : n === 50 ? 'As made' : `${(n <= 50 ? n / 50 : 1 + (n - 50) / 50 * (top - 1)).toFixed(1)}x`;
  return <>
    <div className="sliders">
      <Slide label="Intensity" say={v.i === 80 ? 'As made' : `${v.i}%`} value={v.i} onChange={n => tune({ tuneIntensity: n })} />
      <Slide label="Colour" say={v.h % 100 ? `Turned ${v.h}%` : 'As made'} value={v.h} onChange={n => tune({ tuneColour: n })} />
      <Slide label="Speed" say={times(v.s, 3) || 'Still'} value={v.s} onChange={n => tune({ tuneSpeed: n })} />
      <Slide label="Reacts to music" say={times(v.m, 2) || 'Not at all'} value={v.m} onChange={n => tune({ tuneMusic: n })} />
    </div>
    {(own.length > 0 || usesPalette) && <div className="px-row">
      <button className="px-b" aria-expanded={more} onClick={() => setMore(x => !x)}>{more ? 'Less' : 'More for this look'}</button>
      <button className="px-b" onClick={() => tune({ ...TUNE })}>Back to as made</button>
    </div>}
    {more && <div className="sliders">
      {own.map((p, i) => <Slide key={p.name} label={p.name.replace(/^./, x => x.toUpperCase())} say={`${Math.round((params[i] ?? .5) * 100)}%`} value={Math.round((params[i] ?? .5) * 100)} onChange={n => onParam(i, n / 100)} />)}
      {usesPalette && <div role="group" aria-label="Palette" className="px-dots">{PRESET_PALETTES.map(p => <button key={p.name} aria-label={p.name} title={p.name} aria-pressed={p.colors.join() === c.colorPalette.join()} onClick={() => tune({ colorPalette: p.colors })} style={{ background: `conic-gradient(${p.colors.map((x, i) => `${x} ${i / p.colors.length * 360}deg ${(i + 1) / p.colors.length * 360}deg`).join(',')})` }} />)}</div>}
    </div>}
  </>;
};

const FILLS: [string, string, string][] = [['White', '#FFFFFF', ''], ['Magenta to orange', '#FF2BD6', '#FF8C00'], ['Cyan to lilac', '#00DAF3', '#D0BCFF'], ['Gold', '#FFE9A8', '#FF9E1B'], ['Black', '#0A0A0A', '']];
const Pick: React.FC<{ label: string; value: string; opts: [string, string][]; onChange: (v: string) => void }> = ({ label, value, opts, onChange }) => <label className="px-l">{label}<select className="px-field" value={value} onChange={e => onChange(e.target.value)}>{opts.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;

export const WordsPanel: React.FC<{ config: VisualizationConfig; tune: Tune; songTitle: string; hasLyrics: boolean }> = ({ config: c, tune, songTitle, hasLyrics }) => {
  const from = c.textFrom ?? 'own', on = (b: boolean) => ({ 'aria-pressed': b });
  return (
    <div className="px-row" style={{ gap: '14px 24px', alignItems: 'flex-start' }}>
      <div style={{ flex: '2 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="px-row" style={{ justifyContent: 'space-between' }}><label htmlFor="px-words" className="px-head" style={{ fontWeight: 700, fontSize: 16 }}>Words on screen</label><button className="px-b" {...on(!!c.enableText)} onClick={() => tune({ enableText: !c.enableText })}>{c.enableText ? 'On' : 'Off'}</button></div>
        <textarea id="px-words" className="px-field" rows={2} value={from === 'title' && songTitle ? songTitle : from === 'lyrics' ? '' : c.textContent} placeholder={from === 'lyrics' ? 'Each line shows as it is sung' : 'Type your words'} onChange={e => tune({ textContent: e.target.value, textFrom: 'own', enableText: true })} />
        <div role="group" aria-label="Where the words come from" className="px-row" style={{ gap: 8 }}>
          {([['own', 'My words'], ['title', 'Song title'], ['lyrics', 'Lyrics']] as const).map(([k, n]) => <button key={k} className="px-b" {...on(from === k)} onClick={() => tune({ textFrom: k, enableText: true })}>{n}</button>)}
        </div>
        {from === 'title' && !songTitle && <p className="px-quiet" style={{ margin: 0 }}>Load a song and its title appears here.</p>}
        {from === 'lyrics' && !hasLyrics && <p className="px-quiet" style={{ margin: 0 }}>This song has no timed lyrics. Paste some under Perform, Words, Sync Lyrics &amp; Captions.</p>}
      </div>
      <div className="px-row" style={{ flex: '3 1 420px', minWidth: 0, gap: '12px 16px', alignItems: 'flex-end' }}>
        <Pick label="Font" value={c.textFont || 'Inter'} opts={TEXT_FONTS.map(f => [f.name, f.name])} onChange={v => tune({ textFont: v })} />
        <Pick label="Movement" value={c.textPhysics || 'none'} opts={[['none', 'Still'], ['float', 'Float'], ['wave', 'Wave'], ['bounce', 'Bounce'], ['scatter', 'Scatter'], ['elastic', 'Elastic']]} onChange={v => tune({ textPhysics: v as VisualizationConfig['textPhysics'] })} />
        <Pick label="Vowels react by" value={c.textVowelReactor ? c.textVowelEffect || 'glow' : ''} opts={[['', 'Nothing'], ['scale', 'Growing'], ['glow', 'Glowing'], ['color', 'Changing colour'], ['float', 'Floating']]} onChange={v => tune(v ? { textVowelReactor: true, textVowelEffect: v as VisualizationConfig['textVowelEffect'] } : { textVowelReactor: false })} />
        <Pick label="Consonants react by" value={c.textConsonantReactor ? c.textConsonantEffect || 'shake' : ''} opts={[['', 'Nothing'], ['shake', 'Shaking'], ['blur', 'Blurring'], ['scatter', 'Scattering'], ['glitch', 'Glitching']]} onChange={v => tune(v ? { textConsonantReactor: true, textConsonantEffect: v as VisualizationConfig['textConsonantEffect'] } : { textConsonantReactor: false })} />
        <Slide label="Size" value={c.textSize || 120} min={24} max={400} onChange={v => tune({ textSize: v })} />
        <div role="group" aria-label="Fill" className="px-dots">{FILLS.map(([n, a, b]) => <button key={n} aria-label={n} title={n} aria-pressed={b ? !!c.textGradient && c.textGradientColors?.[0] === a : !c.textGradient && c.textColor?.toUpperCase() === a} onClick={() => tune(b ? { textGradient: true, textGradientColors: [a, b] } : { textGradient: false, textColor: a })} style={{ background: b ? `linear-gradient(100deg, ${a}, ${b})` : a }} />)}</div>
        <div className="px-row" style={{ gap: 8 }}><button className="px-b" {...on(!!c.textOutline)} onClick={() => tune({ textOutline: !c.textOutline })}>Outline</button><button className="px-b" {...on(!!c.textShatter)} onClick={() => tune({ textShatter: !c.textShatter })}>Shatter on the beat</button></div>
      </div>
    </div>
  );
};

/** A look's picture. It ships with the app, so it is there at once; pointing at it brings it to life. */
export const LookPic: React.FC<{ item: { source: LookItem['source']; name: string; id: string }; live?: boolean; thumb?: string }> = memo(({ item, live, thumb }) => {
  const ref = useRef<HTMLSpanElement>(null), s = item.source;
  const pic = useMemo(() => s.kind === 'shader' ? shippedShaderStill(s.src) : s.kind === 'generator' ? shippedModeStill(s.mode) ?? fluxStrip(s.mode) : null, [s]);
  useEffect(() => { if (ref.current && pic) setPicture(ref.current, pic); }, [pic]);
  const run = live || !pic;
  return <span ref={ref} className="px-pic" style={!pic ? { background: thumb ? `center / cover url(${thumb})` : `radial-gradient(90% 90% at 40% 35%, hsl(${hue(item.id)} 65% 42%), #100c18 75%)` } : undefined}>
    {run && s.kind === 'shader' && <ShaderPreviewTile id={item.name} src={s.src} />}
    {run && s.kind === 'generator' && <GeneratorPreviewTile mode={s.mode} hue={hue(item.id)} />}
  </span>;
});
const hue = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };

const Tile: React.FC<{ item: LookItem; on: '' | 'pv' | 'live'; thumb?: string; onPick: (l: LookItem) => void; onGo: (l: LookItem) => void }> = memo(({ item, on, thumb, onPick, onGo }) => {
  const [hot, setHot] = useState(false);
  return <button className="px-look" data-on={on} aria-label={`${item.name}${on === 'live' ? ', live now' : on === 'pv' ? ', in Preview' : ''}`} title="Click to see it in Preview. Double-click to put it on Live." onClick={() => onPick(item)} onDoubleClick={() => onGo(item)} onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)}>
    <LookPic item={item} live={hot} thumb={thumb} /><span><b>{item.name}</b><em>{on === 'live' ? 'Live' : on === 'pv' ? 'Preview' : ''}</em></span>
  </button>;
});

export const LookWall: React.FC<{ pv: string; live: string; milkThumbs: Record<string, string>; onPick: (l: LookItem) => void; onGo: (l: LookItem) => void; onOwn?: () => void; scroller: React.RefObject<HTMLElement | null> }> = ({ pv, live, milkThumbs, onPick, onGo, onOwn, scroller }) => {
  const [q, setQ] = useState(''), [kind, setKind] = useState<Kind | 'All'>('All'), [n, setN] = useState(60), [milk, setMilk] = useState<LookItem[]>([]), end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (kind !== 'Milkdrop' || milk.length) return;
    import('butterchurn-presets').then(m => { const a: any = (m as any).default || m; setMilk(Object.keys(a.getPresets?.() ?? a).sort().map(milkItem)); }).catch(() => { /* offline: the shelf stays empty and says so */ });
  }, [kind, milk.length]);
  const list = useMemo(() => { const words = q.toLowerCase().split(/\s+/).filter(Boolean); return (kind === 'Milkdrop' ? milk : LOOKS).filter(l => (kind === 'All' || l.kind === kind) && words.every(w => l.find.includes(w))); }, [q, kind, milk]);
  useEffect(() => setN(60), [q, kind]);
  useEffect(() => { const e = end.current; if (!e) return; const io = new IntersectionObserver(x => { if (x.some(i => i.isIntersecting)) setN(v => v + 60); }, { root: scroller.current, rootMargin: '900px' }); io.observe(e); return () => io.disconnect(); }, [list, n, scroller]);
  return (
    <section aria-label="Looks" className="px-wallbox">
      <div className="px-row">
        <h2 style={{ fontSize: 22 }}>Looks</h2>
        <input className="px-field" type="search" aria-label="Search looks" placeholder="Search: lake, laser, aurora" value={q} onChange={e => setQ(e.target.value)} style={{ flex: '1 1 240px', maxWidth: 380, width: 'auto' }} />
        <div role="group" aria-label="Kinds of look" className="px-row px-kinds" style={{ gap: 8 }}>{(['All', ...KINDS] as const).map(k => <button key={k} className="px-b" aria-pressed={k === kind} onClick={() => setKind(k)}>{k}</button>)}</div>
        {onOwn && <button className="px-b" style={{ marginLeft: 'auto' }} onClick={onOwn}>Add your own</button>}
      </div>
      <div className="px-wall">{list.slice(0, n).map(l => <Tile key={l.id} item={l} on={l.id === live ? 'live' : l.id === pv ? 'pv' : ''} thumb={l.kind === 'Milkdrop' ? milkThumbs[l.name] : undefined} onPick={onPick} onGo={onGo} />)}</div>
      {n < list.length && <div ref={end} style={{ height: 1 }} />}
      {!list.length && <p className="px-quiet" style={{ fontSize: 16 }}>{kind === 'Milkdrop' && !q ? 'Loading the Milkdrop presets.' : 'No look matches that. Try a colour, a place or a kind of light.'}</p>}
    </section>
  );
};
/** Looks drawn with the palette (the rest carry their own colours). */
export const paletteLook = (mode: string | null) => !!mode && !(MODE_TO_FLUX_SCENE as Record<string, string>)[mode];
