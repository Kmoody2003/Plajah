// Channel 8.3, on screen. Like Endless Hour there is no url and no file: the set is made here.
// Playout lives in services/fast/pulseBroadcast.ts; the picture is the Pulse lab's shader, behind
// the same flash governor. The VJ council (services/pulse/vjCouncil.ts) designs a show per song:
// each section plays either NoteField, drawn from the song's own notes, or one of the lab's
// scenes, and arrives with a cut on the downbeat or a fade.

import React, { useEffect, useRef, useState } from 'react';
import { PulseBroadcast } from '../../services/fast/pulseBroadcast';
import { recordCredit } from '../../services/pulse/repertoire';
import { FlashGovernor, buildPulsePalette, type PulsePalette } from '../../services/pulse/flashGovernor';
import { kickEnvAt, riserAt, sectionAt, type PulseTrack } from '../../services/pulse/trackGenerator';
import { buildDevicePulseImprint } from '../../services/pulse/uniqueMoment';
import type { PulseSceneId } from '../../services/pulse/styles';
import { FRAG_SRC, SCENE_INDEX, VERT_SRC } from '../../labs/pulse/shaders';
import { useResumeAudio } from './useResumeAudio';
import { PulseRemixCard, type PulseRemixSong } from './PulseRemixCard';
import { PulseVoteBar } from './PulseVoteBar';
import { PulseFileDeck, type ActiveFileDeckInfo } from './PulseFileDeck';
import { primePulseTaste } from '../../services/pulse/tasteClient';
import { cueAt, designShow, type VjCue, type VjShow } from '../../services/pulse/vjCouncil';
import { NoteFieldRenderer } from '../../services/visual/notefield/renderer';
import { packFrame, type NoteFieldFrame } from '../../services/visual/notefield/score';
import { noteFieldFromPulse } from '../../services/visual/notefield/fromPulse';
import { LibraryRenderer, loadLibrary, workFor, type LibraryWork } from '../../services/visual/notefield/library';
import { scoreSpectrum, type ScoreSpectrum } from '../../services/visual/notefield/scoreSpectrum';
import { PulseMusicReader } from '../../services/pulse/musicFeatures';
import { PulseGlow } from '../../services/visual/pulseGlow';

/** The lab's colours for the song structure bar; gold marks the section made for this screen. */
const SEG: Record<string, string> = {
  drop: 'rgba(255,43,214,0.32)',
  build: 'linear-gradient(90deg, rgba(255,255,255,0.06), rgba(255,43,214,0.26))',
  breakdown: 'rgba(60,231,255,0.22)',
};
const SEG_YOURS = 'linear-gradient(90deg, rgba(255,209,102,0.34), rgba(60,231,255,0.28))';

const UNIFORMS = [
  'res', 'time', 'beat', 'energy', 'kickM', 'kickL', 'drop', 'riser', 'uniqueAmt', 'variant', 'sceneA', 'sceneB', 'sceneMix', 'colA', 'colB', 'colDeep', 'colU',
  // music layers (services/pulse/musicFeatures.ts)
  'bassE', 'leadE', 'leadY', 'snareAge', 'snareVel', 'hatsE', 'build', 'impactAge', 'calm', 'density', 'hq', 'colC', 'psy',
] as const;

type Vec3 = [number, number, number];

/** The chord's colour: the song palette turned a little around the hue wheel by the chord's place on
 *  the circle of fifths, so harmony changes read as light changes without leaving the palette. */
function chordColour(a: readonly number[], b: readonly number[], hue: number): Vec3 {
  const t = 0.5 + 0.5 * Math.sin(hue * Math.PI * 2);
  const base: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // Rotate hue in YIQ by up to ±50°.
  const ang = (hue - 0.5) * 1.75;
  const [r, g, bl] = base;
  const y = 0.299 * r + 0.587 * g + 0.114 * bl;
  const i = 0.596 * r - 0.274 * g - 0.322 * bl;
  const q = 0.211 * r - 0.523 * g + 0.312 * bl;
  const c = Math.cos(ang), sn = Math.sin(ang);
  const i2 = i * c - q * sn, q2 = i * sn + q * c;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return [clamp(y + 0.956 * i2 + 0.621 * q2), clamp(y - 0.272 * i2 - 0.647 * q2), clamp(y - 1.106 * i2 + 1.703 * q2)];
}

function createProgram(gl: WebGLRenderingContext) {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('[pulse] shader:', gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const buf = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer;
  const U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  /** Make this program current again after another one (NoteField) drew. */
  const bind = () => {
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  };
  return { U, bind };
}

export const PulsePlayer: React.FC<{ muted?: boolean }> = ({ muted = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stationRef = useRef<PulseBroadcast | null>(null);
  const mutedRef = useRef(muted);
  const headRef = useRef<HTMLDivElement>(null);
  const [song, setSong] = useState<PulseTrack | null>(null);
  const [yours, setYours] = useState(false);
  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [liveStationState, setLiveStationState] = useState<PulseBroadcast | null>(null);
  const [fileDeckInfo, setFileDeckInfo] = useState<ActiveFileDeckInfo | null>(null);
  const fileDeckRef = useRef<ActiveFileDeckInfo | null>(null);
  fileDeckRef.current = fileDeckInfo;
  const [now, setNow] = useState<{ title: string; line: string; liner?: string; show?: string } | null>(null);
  const [caption, setCaption] = useState<{ who: string; text: string } | null>(null);
  /** A record on air (a real song between generative songs): its credit replaces the song card. */
  const [record, setRecord] = useState<{ title: string; byline: string; badge: string | null } | null>(null);
  /** The host's line about a record ("a Plajah Chora exclusive …"), shown for a few seconds. */
  const [hostLine, setHostLine] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [remix, setRemix] = useState<PulseRemixSong | null>(null);
  const needsGesture = useResumeAudio(ctx);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let alive = true;
    let raf = 0;
    let liveAudio: AudioContext | undefined;
    let liveStation: PulseBroadcast | undefined;
    // Every screen composes with the same day's listener taste, so fetch it before the first song.
    const boot = async () => {
    await primePulseTaste();
    if (!alive) return;
    let audio: AudioContext;
    let station: PulseBroadcast;
    try {
      audio = new AudioContext({ latencyHint: 'playback' });
      station = new PulseBroadcast(audio);
    } catch (e) {
      setFailed(String((e as Error)?.message ?? e));
      return;
    }
    liveAudio = audio;
    liveStation = station;
    stationRef.current = station;
    setLiveStationState(station);
    setCtx(audio);

    const imprint = buildDevicePulseImprint(station.seed);
    const paletteFor = (t: PulseTrack): PulsePalette =>
      buildPulsePalette(station.seed, t.seed, { keyPc: t.keyPc, isVyra: t.isVyraSet, styleHueBias: t.style.hueBias });
    let palette = paletteFor(station.track);

    const calmMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const governor = new FlashGovernor({ calm: calmMotion });
    // What the music is doing (bass, lead, harmony, snare, hats, build, impact), read from each song's score.
    const readers = new WeakMap<PulseTrack, PulseMusicReader>();
    const readerFor = (t: PulseTrack) => { let r = readers.get(t); if (!r) { r = new PulseMusicReader(t); readers.set(t, r); } return r; };
    // Smoothed music state. Attack fast, release slower: the light follows the notes without flicker.
    const sm = { bass: 0, lead: 0, leadY: 0.5, hats: 0, build: 0, calm: 0, density: 0, glow: 0.5, fringe: 0, col: [0.5, 0.5, 0.5] as Vec3 };
    let lastMs = 0;
    // Initialize WebGL before wiring `showFor` / `station.start()` — `station.start()` fires
    // `onTrack` synchronously, which reads `gl2` inside `showFor`. Declaring `gl2` below
    // `station.start()` threw a TDZ ReferenceError ("Cannot access 'Z' before initialization").
    const glOpts = { antialias: false, alpha: false, powerPreference: 'low-power' as const };
    const gl2 = station.audioTier === 'tv-fast' ? null : (canvas.getContext('webgl2', glOpts) as WebGL2RenderingContext | null);
    // WebGL2 runs every WebGL1 call, so the scenes and NoteField treat either as WebGL1.
    const gl = (gl2 ?? canvas.getContext('webgl', glOpts)) as WebGLRenderingContext | null;
    const pulseProg = gl ? createProgram(gl) : null;
    // The glow pass (real bloom + filmic finish) over every source. Not on the low-power picture.
    let glow: PulseGlow | null = null;
    try { glow = gl && station.audioTier !== 'tv-fast' ? new PulseGlow(gl) : null; } catch (e) { console.warn('[pulse] glow unavailable here:', e); }
    const U = pulseProg?.U ?? null;
    let field: NoteFieldRenderer | null = null;
    try { field = gl ? new NoteFieldRenderer(gl) : null; } catch (e) { console.warn('[pulse] NoteField unavailable here:', e); }
    let nfFrame: NoteFieldFrame | undefined;
    // The visualizer library, loaded in the background the first time a WebGL2 screen starts.
    let lib: { renderer: LibraryRenderer; bySet: Map<string, LibraryWork[]> } | null = null;
    let spec: ScoreSpectrum | undefined;
    if (gl2) void loadLibrary().then((l) => { if (alive) lib = { renderer: new LibraryRenderer(gl2, l.kit), bySet: l.bySet }; }).catch((e) => console.warn('[pulse] library unavailable:', e));

    // The VJ council's show for each song. A low-power screen gets the all-NoteField version.
    const shows = new WeakMap<PulseTrack, VjShow>();
    const showFor = (t: PulseTrack): VjShow => {
      let sh = shows.get(t);
      if (!sh) { sh = designShow(t, { role: station.role, liveLight: !calmMotion && !!pulseProg, lowPower: station.audioTier === 'tv-fast', taste: station.tasteFor(t), library: !!gl2 }); shows.set(t, sh); }
      return sh;
    };
    station.onTrack = (track, set) => {
      palette = paletteFor(track);
      setSong(track);
      setRemix({ ticket: station.remixTicket(), title: track.title });
      const show = showFor(track);
      setNow({
        title: `${track.title} · ${track.style.name}`,
        line: `${set.title} · ${set.daypart.hosts}${set.booth ? ` · DJ ${set.booth.lead.name}` : ''}`,
        liner: set.booth ? `${set.tracks.find((p) => p.seed === track.seed)?.chapter ?? set.booth.chapters[0].name} · ${set.booth.liner}` : undefined,
        show: `Visuals: ${show.vj.name} with ${show.artist.name}`,
      });
    };
    let hostTimer = 0;
    station.onRecord = (rec) => {
      if (rec) {
        setRecord(recordCredit(rec));
        setSong(null);
        setRemix(null);
        setNow(null);
      } else {
        setRecord(null);
      }
    };
    station.onHostLine = (line) => {
      setHostLine(line);
      window.clearTimeout(hostTimer);
      hostTimer = window.setTimeout(() => setHostLine(null), 9000);
    };
    station.onError = (m) => setFailed(m);
    station.setMuted(mutedRef.current);
    void audio.resume().catch(() => {});
    void station.start().catch((e) => { if (alive) setFailed(String((e as Error)?.message ?? e)); });
    let cueNow: VjCue | null = null;
    let cuePrev: VjCue | null = null;
    let cueMix = 1;
    let sceneA: PulseSceneId = station.track.style.scene;
    let sceneB: PulseSceneId = sceneA;
    let blend = 1;
    let drawnAt = 0;
    let captionBeat = -1;
    let inYours = false;

    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (ms - drawnAt < 1000 / station.targetFps - 1.5) return;
      drawnAt = ms;
      const clock = station.clock();
      const track = station.track;
      const beat = Math.max(0, clock.beat);
      const { span, energy: liveEnergy } = sectionAt(track, beat);
      const fileDeck = fileDeckRef.current;
      // A record on air drives the picture from the audio, as the file deck does.
      const fileActive = Boolean(fileDeck?.active) || station.currentRecord !== null;
      const bands = fileActive ? station.audioMixer.readAnalyserBands() : null;
      const energy = bands ? Math.max(0.18, bands.energy) : liveEnergy;

      const cap = fileActive ? undefined : track.captions.find((c) => beat >= c.beat && beat < c.beat + c.len);
      if ((cap?.beat ?? -1) !== captionBeat) {
        captionBeat = cap?.beat ?? -1;
        setCaption(cap ? { who: cap.who, text: cap.text } : null);
      }

      if (headRef.current) {
        const pct = fileDeck?.active && fileDeck.duration > 0
          ? (fileDeck.currentTime / fileDeck.duration) * 100
          : (beat / 4 / Math.max(1, track.bars)) * 100;
        headRef.current.style.left = `${Math.min(100, Math.max(0, pct))}%`;
      }
      const unique = !fileActive && !!span.isUnique && !clock.inMix;
      if (unique !== inYours) { inYours = unique; setYours(unique); }

      if (!gl || !U || !pulseProg) return;
      const kickDrive = bands
        ? Math.min(1, Math.pow(bands.bass, 1.35) * 1.15)
        : (audio.state === 'running' ? kickEnvAt(track, beat) : 0);
      const safe = governor.step({
        timeSec: ms / 1000,
        bpm: clock.bpm,
        beat,
        energy,
        kickEnv: kickDrive,
        dropAmt: bands ? (bands.energy > 0.55 ? 1 : 0.35) : (span.section === 'drop' ? 1 : 0),
        riser: bands ? bands.high * 0.45 : riserAt(track, beat),
        uniqueAmt: unique ? 1 : 0,
      });
      // Music → light. dt-based smoothing so it behaves the same at 30 and 60 fps.
      const dt = Math.min(0.1, lastMs ? (ms - lastMs) / 1000 : 1 / 60);
      lastMs = ms;
      const m = readerFor(track).at(beat);
      const follow = (cur: number, target: number, atk: number, rel: number) =>
        cur + (target - cur) * (1 - Math.exp(-dt / (target > cur ? atk : rel)));
      sm.bass = follow(sm.bass, bands ? bands.bass : m.bass, 0.03, 0.25);
      sm.lead = follow(sm.lead, bands ? bands.mid : m.lead, 0.04, 0.4);
      sm.leadY = follow(sm.leadY, bands ? 0.35 + bands.high * 0.5 : m.leadPitch, 0.12, 0.12);
      sm.hats = follow(sm.hats, bands ? bands.high : m.hats, 0.15, 0.4);
      sm.build = follow(sm.build, bands ? bands.high * 0.5 : m.build, 0.2, 0.35);
      sm.calm = follow(sm.calm, bands ? Math.max(0, 1 - bands.energy * 1.4) : m.calm, 1.2, 0.8);
      sm.density = follow(sm.density, bands ? bands.energy : m.density, 0.5, 1.0);
      const chord = chordColour(palette.primary, palette.secondary, m.chordHue);
      for (let i = 0; i < 3; i++) sm.col[i] = follow(sm.col[i], chord[i], 0.35, 0.35);
      const impactEnv = Number.isFinite(m.impactAge) ? Math.exp(-m.impactAge * 0.22) : 0;
      // Glow never follows the kick: it swells with energy, builds and drops over half a second or more.
      const glowTarget = (0.42 + 0.32 * energy + 0.32 * sm.build + 0.5 * impactEnv + 0.14 * sm.lead) * (1 - 0.3 * sm.calm) * (calmMotion ? 0.6 : 1);
      sm.glow = follow(sm.glow, glowTarget, 0.5, 1.2);
      sm.fringe = follow(sm.fringe, calmMotion ? 0 : impactEnv, 0.25, 0.8);

      if (span.scene !== sceneB) { sceneA = sceneB; sceneB = span.scene; blend = 0; }
      blend = Math.min(1, blend + 0.032);

      const scale = Math.min(1.25, window.devicePixelRatio || 1) * station.gpuScale;
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      // Draw the show off screen when the glow pass runs, straight to the screen otherwise.
      // `window.__pulseGlow = false` in devtools compares with the glow pass off.
      const glowOn = glow && (window as unknown as { __pulseGlow?: boolean }).__pulseGlow !== false;
      if (glowOn) glow!.begin(w, h);
      else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); }

      // The show: which source this section plays, and how it arrives.
      const cue = clock.inMix ? cueNow : cueAt(showFor(track), beat);
      if (cue && cue !== cueNow) {
        cuePrev = cueNow;
        cueNow = cue;
        cueMix = cue.arrive === 'cut' || !cuePrev ? 1 : 0;
      }
      const fadeBeats = cueNow?.light || cuePrev?.light ? 4 : 1.5;
      cueMix = Math.min(1, cueMix + dt * clock.bpm / (60 * fadeBeats));

      const drawPulse = (c?: VjCue) => {
        const live = !calmMotion && c?.light ? {bloom: 8, tide: 9, eclipse: 10}[c.light] : 0;
        pulseProg.bind();
        gl.uniform2f(U.res, w, h);
        gl.uniform1f(U.time, ms / 1000);
        gl.uniform1f(U.beat, safe.beatVis);
        gl.uniform1f(U.energy, safe.energy);
        gl.uniform1f(U.kickM, safe.kickMotion);
        gl.uniform1f(U.kickL, safe.kickLuma);
        gl.uniform1f(U.drop, safe.drop);
        gl.uniform1f(U.riser, safe.riser);
        gl.uniform1f(U.uniqueAmt, safe.uniqueAura);
        gl.uniform1f(U.variant, live ? (imprint.prismVariant + (track.seed >>> 0) / 4294967296) % 1 : imprint.prismVariant);
        gl.uniform1f(U.sceneA, live || SCENE_INDEX[sceneA]);
        gl.uniform1f(U.sceneB, SCENE_INDEX[sceneB]);
        gl.uniform1f(U.sceneMix, live && station.audioTier === 'tv-fast' ? -1 : blend);
        gl.uniform3fv(U.colA, palette.primary);
        gl.uniform3fv(U.colB, palette.secondary);
        gl.uniform3fv(U.colDeep, palette.deep);
        gl.uniform3fv(U.colU, palette.uniqueAccent);
        gl.uniform1f(U.bassE, sm.bass);
        gl.uniform1f(U.leadE, sm.lead);
        gl.uniform1f(U.leadY, sm.leadY);
        gl.uniform1f(U.snareAge, calmMotion ? 99 : m.snareAge);
        gl.uniform1f(U.snareVel, m.snareVel);
        gl.uniform1f(U.hatsE, sm.hats);
        gl.uniform1f(U.build, sm.build);
        gl.uniform1f(U.impactAge, Number.isFinite(m.impactAge) ? m.impactAge : 1e4);
        gl.uniform1f(U.calm, sm.calm);
        gl.uniform1f(U.density, sm.density);
        gl.uniform1f(U.hq, calmMotion ? 0.5 : 1);
        gl.uniform3fv(U.colC, sm.col);
        // Psychedelic warp + sacred-geometry overlay: always a little, deep in breakdowns and the listener's own section.
        gl.uniform1f(U.psy, (calmMotion ? 0.35 : 1) * Math.min(1, 0.4 + 0.45 * sm.calm + 0.3 * safe.uniqueAura + 0.15 * sm.build));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const drawField = (c: VjCue) => {
        if (!field) return drawPulse();
        nfFrame = packFrame(noteFieldFromPulse(track), beat, station.audioTier === 'tv-fast' ? 'low' : station.audioTier === 'tv-hybrid' ? 'medium' : 'high', nfFrame);
        // Drum light goes through the flash governor like everything else on 8.3.
        nfFrame.kick = safe.kickMotion;
        field.draw(nfFrame, {
          width: w, height: h, timeSec: ms / 1000, beat,
          colA: palette.primary, colB: palette.secondary, colDeep: palette.deep, colU: palette.uniqueAccent,
          lumaCap: calmMotion ? 0.35 : 0.7, unique: safe.uniqueAura, fade: 1, look: c.look,
        });
      };
      const drawLibrary = (c: VjCue) => {
        const work = lib && c.library ? workFor(lib.bySet, c.library.set, c.library.pick) : null;
        if (!lib || !work) return drawField(c); // not loaded yet, or no such set: NoteField stands in
        spec = scoreSpectrum(noteFieldFromPulse(track), beat, spec);
        if (!lib.renderer.draw(work, spec, { width: w, height: h, timeSec: ms / 1000, fade: 1 })) drawField(c);
      };
      const drawCue = (c: VjCue | null) => (!c ? drawPulse() : c.source === 'notefield' ? drawField(c) : c.source === 'library' ? drawLibrary(c) : drawPulse(c));

      if (cueMix >= 1 || !cuePrev || (cueNow?.light && cueNow.light === cuePrev.light)) {
        gl.disable(gl.BLEND);
        drawCue(cueNow);
      } else {
        // Cross-fade any two sources: the old one scaled down, the new one added on top.
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ZERO);
        gl.blendColor(0, 0, 0, 1 - cueMix);
        drawCue(cuePrev);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE);
        gl.blendColor(0, 0, 0, cueMix);
        drawCue(cueNow);
        gl.disable(gl.BLEND);
      }
      if (glowOn) glow!.end({ strength: sm.glow, fringe: sm.fringe, tint: sm.col, timeSec: ms / 1000, lumaCap: calmMotion ? 0.7 : 0.88 });
    };
    raf = requestAnimationFrame(frame);
    };
    void boot();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      liveStation?.stop();
      stationRef.current = null;
      setLiveStationState(null);
      void liveAudio?.close();
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    stationRef.current?.setMuted(muted);
  }, [muted]);

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: '#05030b' }}>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
      <div className="absolute bottom-6 left-6 right-6 pointer-events-none select-none">
        <div className="text-[10px] tracking-[0.18em] text-white/40 uppercase">
          {fileDeckInfo?.active ? `8.3 · Pulse · File Deck (${fileDeckInfo.mode})` : '8.3 · Pulse'}
        </div>
        {fileDeckInfo?.active ? (
          <>
            <div className="text-[15px] text-cyan-200 mt-0.5">{fileDeckInfo.title}</div>
            <div className="text-[11px] text-white/50 mt-0.5">
              {fileDeckInfo.folderName ? `Folder: ${fileDeckInfo.folderName} · ` : ''}Local Audio Rotation Deck · Reactive Pulse Visuals
            </div>
          </>
        ) : record ? (
          <>
            {record.badge && (
              <div className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-[0.14em]"
                style={{ color: '#ffd166', border: '1px solid rgba(255,209,102,0.45)', background: 'rgba(255,209,102,0.08)' }}>
                {record.badge}
              </div>
            )}
            <div className="text-[15px] text-white/80 mt-1">{record.title}</div>
            <div className="text-[11px] text-white/40 mt-0.5">{record.byline}</div>
          </>
        ) : (
          <>
            {now && <div className="text-[15px] text-white/80 mt-0.5">{now.title}</div>}
            {now && <div className="text-[11px] text-white/40 mt-0.5">{now.line}</div>}
            {now?.liner && <div className="text-[11px] italic text-white/35 mt-0.5 max-w-[640px]">{now.liner}</div>}
            {now?.show && <div className="text-[10px] text-white/30 mt-0.5">{now.show}</div>}
          </>
        )}
        {song && (
          <div className="relative flex gap-[3px] mt-2.5 h-[22px]" aria-hidden="true">
            {song.sections.map((s, i) => (
              <div key={i} className="min-w-0 overflow-hidden rounded-[5px] flex items-center pl-[7px] text-[9px] font-semibold uppercase tracking-[0.11em] whitespace-nowrap text-white/70"
                style={{
                  flex: `${s.bars} 1 0%`,
                  background: s.isUnique ? SEG_YOURS : SEG[s.section] ?? 'rgba(255,255,255,0.08)',
                  border: s.isUnique ? '1px solid rgba(255,209,102,0.45)' : undefined,
                }}>
                {s.isUnique ? '✨ ' : ''}{s.label}
              </div>
            ))}
            <div ref={headRef} className="absolute -top-1 -bottom-1 w-0.5 bg-white" style={{ left: 0, boxShadow: '0 0 10px #fff' }} />
          </div>
        )}
      </div>
      {yours && song?.uniqueMoment && (
        <div className="absolute inset-x-0 top-16 text-center px-8 pointer-events-none" role="status">
          <p className="text-[18px] font-light text-white/90">{song.uniqueMoment.openLine}</p>
          <p className="text-[11px] uppercase tracking-[0.14em] mt-1" style={{ color: 'rgba(255,209,102,0.8)' }}>{song.uniqueMoment.subLine}</p>
        </div>
      )}
      {hostLine && !caption && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center px-8 pointer-events-none" role="status">
          <p className="text-[14px] text-white/80 text-center max-w-[720px]">{hostLine}</p>
        </div>
      )}
      {caption && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center px-8 pointer-events-none">
          <p className="text-[14px] text-white/80 text-center"><b className="mr-2 text-white">{caption.who}</b>{caption.text}</p>
        </div>
      )}
      <PulseFileDeck station={liveStationState} onActiveChange={setFileDeckInfo} />
      <PulseRemixCard current={remix} />
      {!fileDeckInfo?.active && <PulseVoteBar key={remix ? [remix.ticket.hourMs, remix.ticket.index].join('-') : 'idle'}
        current={remix} onDown={(ticket) => stationRef.current?.changeComposition(ticket.hourMs, ticket.index) ?? false} />}
      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-1/2 text-center pointer-events-none" role="status">
          <p className="text-[13px] text-white/60">{failed ? `Pulse could not start — ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default PulsePlayer;
