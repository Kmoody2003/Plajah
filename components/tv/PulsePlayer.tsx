// Channel 8.3, on screen. Like Endless Hour there is no url and no file: the set is made here.
// Playout lives in services/fast/pulseBroadcast.ts; the picture is the Pulse lab's shader, behind
// the same flash governor.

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
  return Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

export const PulsePlayer: React.FC<{ muted?: boolean }> = ({ muted = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stationRef = useRef<PulseBroadcast | null>(null);
  const mutedRef = useRef(muted);
  const headRef = useRef<HTMLDivElement>(null);
  const [song, setSong] = useState<PulseTrack | null>(null);
  const [yours, setYours] = useState(false);
  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [now, setNow] = useState<{ title: string; line: string } | null>(null);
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
    station.onTrack = (track, set) => {
      palette = paletteFor(track);
      setSong(track);
      setRemix({ ticket: station.remixTicket(), title: track.title });
      setNow({ title: `${track.title} · ${track.style.name}`, line: `${set.title} · ${set.daypart.hosts}` });
    };
    station.onError = (m) => setFailed(m);
    station.setMuted(mutedRef.current);
    void audio.resume().catch(() => {});
    void station.start().catch((e) => { if (alive) setFailed(String((e as Error)?.message ?? e)); });

    const governor = new FlashGovernor({ calm: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false });
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    const U = gl ? createProgram(gl) : null;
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

      if (!gl || !U) return;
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
