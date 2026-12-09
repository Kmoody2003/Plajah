// Channel 8.3, on screen. Like Endless Hour there is no url and no file: the set is made here.
// Playout lives in services/fast/pulseBroadcast.ts; the picture is the Pulse lab's shader, behind
// the same flash governor. The VJ council (services/pulse/vjCouncil.ts) designs a show per song:
// each section plays either NoteField, drawn from the song's own notes, or one of the lab's
// scenes, and arrives with a cut on the downbeat or a fade.

import React, { useEffect, useRef, useState } from 'react';
import { PulseBroadcast } from '../../services/fast/pulseBroadcast';
import { FlashGovernor, buildPulsePalette, type PulsePalette } from '../../services/pulse/flashGovernor';
import { kickEnvAt, riserAt, sectionAt, type PulseTrack } from '../../services/pulse/trackGenerator';
import { buildDevicePulseImprint } from '../../services/pulse/uniqueMoment';
import type { PulseSceneId } from '../../services/pulse/styles';
import { FRAG_SRC, SCENE_INDEX, VERT_SRC } from '../../labs/pulse/shaders';
import { useResumeAudio } from './useResumeAudio';
import { PulseRemixCard, type PulseRemixSong } from './PulseRemixCard';
import { PulseVoteBar } from './PulseVoteBar';
import { primePulseTaste } from '../../services/pulse/tasteClient';
import { cueAt, designShow, type VjCue, type VjShow } from '../../services/pulse/vjCouncil';
import { NoteFieldRenderer } from '../../services/visual/notefield/renderer';
import { packFrame, type NoteFieldFrame } from '../../services/visual/notefield/score';
import { noteFieldFromPulse } from '../../services/visual/notefield/fromPulse';
import { LibraryRenderer, loadLibrary, workFor, type LibraryWork } from '../../services/visual/notefield/library';
import { scoreSpectrum, type ScoreSpectrum } from '../../services/visual/notefield/scoreSpectrum';

/** The lab's colours for the song structure bar; gold marks the section made for this screen. */
const SEG: Record<string, string> = {
  drop: 'rgba(255,43,214,0.32)',
  build: 'linear-gradient(90deg, rgba(255,255,255,0.06), rgba(255,43,214,0.26))',
  breakdown: 'rgba(60,231,255,0.22)',
};
const SEG_YOURS = 'linear-gradient(90deg, rgba(255,209,102,0.34), rgba(60,231,255,0.28))';

const UNIFORMS = ['res', 'time', 'beat', 'energy', 'kickM', 'kickL', 'drop', 'riser', 'uniqueAmt', 'variant', 'sceneA', 'sceneB', 'sceneMix', 'colA', 'colB', 'colDeep', 'colU'] as const;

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
  const [now, setNow] = useState<{ title: string; line: string; liner?: string; show?: string } | null>(null);
  const [caption, setCaption] = useState<{ who: string; text: string } | null>(null);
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
    setCtx(audio);

    const imprint = buildDevicePulseImprint(station.seed);
    const paletteFor = (t: PulseTrack): PulsePalette =>
      buildPulsePalette(station.seed, t.seed, { keyPc: t.keyPc, isVyra: t.isVyraSet, styleHueBias: t.style.hueBias });
    let palette = paletteFor(station.track);

    const calmMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const governor = new FlashGovernor({ calm: calmMotion });
    // Initialize WebGL before wiring `showFor` / `station.start()` — `station.start()` fires
    // `onTrack` synchronously, which reads `gl2` inside `showFor`. Declaring `gl2` below
    // `station.start()` threw a TDZ ReferenceError ("Cannot access 'Z' before initialization").
    const glOpts = { antialias: false, alpha: false, powerPreference: 'low-power' as const };
    const gl2 = station.audioTier === 'tv-fast' ? null : (canvas.getContext('webgl2', glOpts) as WebGL2RenderingContext | null);
    // WebGL2 runs every WebGL1 call, so the scenes and NoteField treat either as WebGL1.
    const gl = (gl2 ?? canvas.getContext('webgl', glOpts)) as WebGLRenderingContext | null;
    const pulseProg = gl ? createProgram(gl) : null;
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
      if (!sh) { sh = designShow(t, { role: station.role, lowPower: station.audioTier === 'tv-fast', taste: station.tasteFor(t), library: !!gl2 }); shows.set(t, sh); }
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
      const { span, energy } = sectionAt(track, beat);

      const cap = track.captions.find((c) => beat >= c.beat && beat < c.beat + c.len);
      if ((cap?.beat ?? -1) !== captionBeat) {
        captionBeat = cap?.beat ?? -1;
        setCaption(cap ? { who: cap.who, text: cap.text } : null);
      }

      if (headRef.current) headRef.current.style.left = `${Math.min(100, (beat / 4 / Math.max(1, track.bars)) * 100)}%`;
      const unique = !!span.isUnique && !clock.inMix;
      if (unique !== inYours) { inYours = unique; setYours(unique); }

      if (!gl || !U || !pulseProg) return;
      const safe = governor.step({
        timeSec: ms / 1000,
        bpm: clock.bpm,
        beat,
        energy,
        kickEnv: audio.state === 'running' ? kickEnvAt(track, beat) : 0,
        dropAmt: span.section === 'drop' ? 1 : 0,
        riser: riserAt(track, beat),
        uniqueAmt: unique ? 1 : 0,
      });
      if (span.scene !== sceneB) { sceneA = sceneB; sceneB = span.scene; blend = 0; }
      blend = Math.min(1, blend + 0.032);

      const scale = Math.min(1.25, window.devicePixelRatio || 1) * station.gpuScale;
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }

      // The show: which source this section plays, and how it arrives.
      const cue = clock.inMix ? cueNow : cueAt(showFor(track), beat);
      if (cue && cue !== cueNow) {
        cuePrev = cueNow;
        cueNow = cue;
        cueMix = cue.arrive === 'cut' || !cuePrev ? 1 : 0;
      }
      cueMix = Math.min(1, cueMix + (clock.bpm / 60) / (station.targetFps * 1.5)); // a fade lasts 1.5 beats

      const drawPulse = () => {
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
        gl.uniform1f(U.variant, imprint.prismVariant);
        gl.uniform1f(U.sceneA, SCENE_INDEX[sceneA]);
        gl.uniform1f(U.sceneB, SCENE_INDEX[sceneB]);
        gl.uniform1f(U.sceneMix, blend);
        gl.uniform3fv(U.colA, palette.primary);
        gl.uniform3fv(U.colB, palette.secondary);
        gl.uniform3fv(U.colDeep, palette.deep);
        gl.uniform3fv(U.colU, palette.uniqueAccent);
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
      const drawCue = (c: VjCue | null) => (!c ? drawPulse() : c.source === 'notefield' ? drawField(c) : c.source === 'library' ? drawLibrary(c) : drawPulse());

      if (cueMix >= 1 || !cuePrev) {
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
    };
    raf = requestAnimationFrame(frame);
    };
    void boot();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      liveStation?.stop();
      stationRef.current = null;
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
        <div className="text-[10px] tracking-[0.18em] text-white/40 uppercase">8.3 · Pulse</div>
        {now && <div className="text-[15px] text-white/80 mt-0.5">{now.title}</div>}
        {now && <div className="text-[11px] text-white/40 mt-0.5">{now.line}</div>}
        {now?.liner && <div className="text-[11px] italic text-white/35 mt-0.5 max-w-[640px]">{now.liner}</div>}
        {now?.show && <div className="text-[10px] text-white/30 mt-0.5">{now.show}</div>}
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
      {caption && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center px-8 pointer-events-none">
          <p className="text-[14px] text-white/80 text-center"><b className="mr-2 text-white">{caption.who}</b>{caption.text}</p>
        </div>
      )}
      <PulseRemixCard current={remix} />
      <PulseVoteBar current={remix} />
      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-1/2 text-center pointer-events-none" role="status">
          <p className="text-[13px] text-white/60">{failed ? `Pulse could not start — ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default PulsePlayer;
