// Channel 8.1, on screen.
//
// There is no video element here and no url, because there is no file. The picture is a Pixels
// shader and the sound is the Vela ensemble, both reading the same emotional state — which is
// what keeps them in step without either one analysing the other.
//
// THE NOTICE
//
// When a burst begins, the viewer is told once, quietly, forty seconds in — never before it has
// begun, because announcing a moment before it exists is advertising. It fades in over four
// seconds, holds for six, fades out over six, and retires permanently after the third time. A
// notice that keeps explaining is a notice nobody reads.
//
// The copy deliberately does not dwell on the loss. An early draft leaned on "this will never
// exist again", which tested as activating rather than settling — the wrong nervous system
// response for the one channel whose entire job is the other one.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import ShaderLayer from '../plajahPixels/components/ShaderLayer';
import { STILLNESS_SHADERS, type StillnessShader } from '../plajahPixels/engine/presets/stillnessShaders';
import guideMd from '../../docs/endless-hour/guided-breathing.md?raw';
import { parseGuide } from '../../services/ora/stillness/guidedBreath';
import BreathGuide, { type BreathSource } from './BreathGuide';
import MantraColumn from './MantraColumn';
import { guideContextFor } from '../../services/ora/stillness/guideContext';

import { channelFieldFor, sceneCycleSlot, type SceneIntention } from '../plajahPixels/engine/presets/scenescapes';
import { visualSignature } from '../../services/fast/deviceSignature';
import { getPerfTier } from '../../services/tvPerformance';
import { companionUrl, openCompanionRoom, pollCompanion, type CompanionRoom } from '../../services/fast/endlessHourCompanion';
import { EndlessHour } from '../../services/fast/endlessHour';
import { getTuning, loadTuning, tuningVersion } from '../../services/ora/stillness/soundTuning';
import { SOLA_COPY, NOTICE_TIMING } from '../../services/fast/sola';
import type { GenerativeProgramme } from '../../services/fast/generativeChannel';
import type { SolaMode } from '../../services/fast/solaController';

/** The register the channel speaks in. `default` was chosen over `plainest` because spelling out
 *  that nobody else is hearing it invites the viewer to think about the ending. */
const COPY = SOLA_COPY.default;

/** How long one shader dissolves into the next. Long, like everything else here — the field
 *  should morph, never cut. */
/** The guided-breathing script, written as a doc (editable in Tela). */
const GUIDE = parseGuide(guideMd);
const CROSSFADE_MS = 4500;
/** The slow cycle between scenes dissolves far longer: one place becoming another, not a cut. */
const CYCLE_FADE_MS = 15000;

interface Props {
  muted?: boolean;
  /** Notices are a courtesy, not the product — off is a supported way to watch. */
  noticesEnabled?: boolean;
  /** Guided-breathing words on screen, following the music's breath. */
  guide?: boolean;
  onProgramme?: (p: GenerativeProgramme) => void;
  /** Show the "tune it to you" code a phone can scan. On by default; embeds can turn it off. */
  companion?: boolean;
}

/** How often the screen asks whether a phone has checked in. */
const COMPANION_POLL_MS = 4000;

export const EndlessHourPlayer: React.FC<Props> = ({ muted = false, noticesEnabled = true, onProgramme, companion = true, guide = true }) => {
  // This screen's own window onto the shared hour: palette, light, composition and detail budget,
  // hashed from the device (services/fast/deviceSignature.ts — never leaves the device).
  const detail = useMemo<0 | 1 | 2>(() => {
    try { const t = getPerfTier(); return t === 'high' ? 2 : t === 'medium' ? 1 : 0; } catch { return 1; }
  }, []);
  const sig = useMemo(() => visualSignature(detail), [detail]);
  /** What a viewer on a second screen said would help, while their private session runs. */
  const intentionRef = useRef<SceneIntention | null>(null);
  const [room, setRoom] = useState<CompanionRoom | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [tunedAt, setTunedAt] = useState<number | null>(null);
  const channel = useRef<EndlessHour | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const mutedRef = useRef(muted);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  /**
   * The shaders currently on screen. Normally one; during a phase change, two — the outgoing field
   * held beneath while the incoming one dissolves in over CROSSFADE_MS. Swapping the field used to
   * be a hard cut: a new program compiled and the picture jumped, which on a channel whose whole
   * premise is that nothing arrives suddenly was the visual equivalent of the audio jump-scares.
   * Now the fields morph into one another.
   */
  const [layers, setLayers] = useState<Array<{ shader: StillnessShader; startMs: number; key: number; on: boolean; fadeMs: number }>>([]);
  const sceneIdRef = useRef<string | null>(null);
  const sceneStartRef = useRef(0);
  const cycleSlotRef = useRef<number>(sceneCycleSlot());
  const layerKey = useRef(0);
  // Errors are tracked PER LAYER, not globally. During a crossfade two ShaderLayers are mounted; a
  // single global flag let one layer's failure blank the whole stack (and it only cleared on the
  // next successful compile — minutes later), which showed as the field intermittently "not
  // rendering". Per-layer, a failed layer is simply skipped while the good one keeps drawing, and
  // the 2D fallback appears only if EVERY layer fails (a true WebGL failure).
  const [errored, setErrored] = useState<Record<number, boolean>>({});
  const [programme, setProgramme] = useState<GenerativeProgramme | null>(null);
  const [mode, setMode] = useState<SolaMode>('stream');
  const [notice, setNotice] = useState<{ which: 'open' | 'close'; at: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const phaseRef = useRef('');
  const breathSrc = useRef<BreathSource | null>(null);
  const settlingAt = useRef<number | undefined>(undefined);
  const shaderSeed = useRef(0);
  /** Four uniforms as ONE array, mutated in place — ShaderLayer's loop closes over it, so a new
   *  array every frame would never reach the GPU. */
  const uniforms = useRef<number[]>([0.5, 0, 1, 0]);

  // NOTE: the meditation shaders are deliberately NOT gated on prefers-reduced-motion. They are
  // built to the photosensitivity spec (see stillnessShaders.ts) — no strobing, no zoom, motion
  // that slows to ~0.05 screen-widths/sec at depth — and they ARE the channel. Suppressing them to
  // a bare glow when a viewer has reduce-motion on made the whole visual disappear (which is what
  // happened on every machine with the OS flag set). The WebGL-failure fallback below still stands.
  const useShader = !!analyser && layers.some((l) => !errored[l.key]);

  /** Per-layer shader outcome. ShaderLayer calls this with a message on compile failure and with
   *  null on success, so a layer that recovers clears itself. Failures are logged so a real GLSL
   *  problem is diagnosable rather than silent. */
  const onLayerError = useCallback((key: number, m: string | null) => {
    setErrored((e) => {
      if (m) {
        if (e[key]) return e;
        console.warn('[endless-hour] shader layer failed:', m);
        return { ...e, [key]: true };
      }
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  }, []);

  /**
   * Bring a new shader on screen by dissolving it over whatever is already there.
   *
   * The newcomer mounts at opacity 0 on top, then flips on next frame so the CSS transition
   * actually animates; the outgoing field stays beneath at full opacity until the dissolve is done
   * and is then dropped, so the stack never holds more than two.
   */
  const pushShaderLayer = useCallback((s: StillnessShader, fadeMs: number = CROSSFADE_MS) => {
    // Same place already on screen (the night cycle holds through phase changes): leave it be.
    if (s.id === sceneIdRef.current) return;
    sceneIdRef.current = s.id;
    const startMs = performance.now();
    sceneStartRef.current = startMs;
    const key = ++layerKey.current;
    setLayers((prev) => [...prev, { shader: s, startMs, key, on: prev.length === 0, fadeMs }].slice(-2));
    requestAnimationFrame(() =>
      setLayers((prev) => prev.map((l) => (l.key === key ? { ...l, on: true } : l))),
    );
    window.setTimeout(
      () => setLayers((prev) => (prev.length > 1 ? prev.slice(-1) : prev)),
      fadeMs + 200,
    );
  }, []);

  // (Whale song removed: its gliding sine moans read as a ghostly "wheeew" over the music.)

  // ── The channel ────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    let raf = 0;

    (async () => {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        // 'playback', not the default 'interactive' — this is a passive channel, so latency is
        // irrelevant and a LARGE output buffer is exactly what we want. The generative engine runs
        // ~6 modal-resonator worklets, and at each arc handoff the outgoing session's voices ring on
        // briefly, so load spikes; a big buffer absorbs those spikes instead of underrunning
        // (the "dropouts / stutters"). The default small interactive buffer had no headroom.
        // Keep the DSP budget predictable. A device configured at 96 kHz otherwise doubles every
        // WASM instrument's real-time work for no useful bandwidth on this intentionally dark mix.
        let ctx: AudioContext;
        try { ctx = new AC({ latencyHint: 'playback', sampleRate: 48000 }); }
        catch { ctx = new AC({ latencyHint: 'playback' }); } // older WebViews may reject sampleRate
        await ctx.resume();
        if (!alive) { void ctx.close(); return; }
        ctxRef.current = ctx;

        const master = ctx.createGain();
        // Start silent and swell in, always — a channel that begins at full level begins with an
        // entrance, which is the one thing this channel is not allowed to do.
        master.gain.value = 0;
        if (!muted) master.gain.setTargetAtTime(1, ctx.currentTime, 1.4);
        masterRef.current = master;

        // A gentle master limiter is the hard backstop behind every "nothing arrives loud" rule.
        // All instruments, AetherHall concert reverb, silk tape echo, and bus tone shaping run
        // inside the ScoreStreamEngine Web Worker — leaving the real-time AudioContext thread
        // running ONLY feather-light AudioBufferSourceNodes + this safety limiter (0% dropouts!).
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 10;
        limiter.attack.value = 0.005;
        limiter.release.value = 0.25;
        master.connect(limiter);
        limiter.connect(ctx.destination);

        // ShaderLayer reads gently smoothed bands for subtle shimmer only — layout comes from state.
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        an.smoothingTimeConstant = 0.92;
        an.connect(master);
        setAnalyser(an);

        // Load the Inflection Points config (song pool + policy) so real songs can crossfade in on
        // the channel. Lazily imported to keep backendService out of this component's static graph;
        // a failure (or no config) just leaves the channel purely generative.
        const config = await import('../../services/backendService')
          .then((m) => m.fetchEndlessHourConfig())
          .catch(() => undefined);
        if (!alive) { void ctx.close(); return; }
        // Apply the saved sound tuning (warmth, reverb, delay, synth voice, arp) before playback.
        loadTuning(config?.sound ?? null);

        const eh = new EndlessHour({
          ctx,
          destination: an,
          noticesEnabled,
          config,
          onModeChange: setMode,
          onNotice: (which) => setNotice({ which, at: performance.now() }),
          onProgramme: (p) => { setProgramme(p); onProgramme?.(p); },
        });
        channel.current = eh;
        await eh.start();
        if (!alive) { eh.stop(); return; }

        // The field follows the PHASE. Swapping it mid-phase would be an event, and an arc is
        // meant to contain exactly one of those.
        shaderSeed.current = eh.nowPlaying.seed;
        phaseRef.current = '';

        let pumpTuneVer = -1;
        const pump = () => {
          if (!alive) return;
          // Live master knob updates immediately; per-instrument & AetherHall tuning propagates to
          // the worker on the next chunk automatically via tuningVersion().
          if (tuningVersion() !== pumpTuneVer) {
            pumpTuneVer = tuningVersion();
            const tuning = getTuning();
            masterRef.current?.gain.setTargetAtTime(mutedRef.current ? 0 : tuning.master, ctx.currentTime, 0.2);
          }
          const f = eh.frame();
          if (f) {
            const u = f.sampler.uniforms();
            uniforms.current[0] = u.uBreath;
            uniforms.current[1] = u.uDepth;
            uniforms.current[2] = u.uCalm;
            uniforms.current[3] = u.uBloom;
            // Guided breathing follows the same breath the music is composed to (see BreathGuide).
            if (f.state.phase === 'settling' && phaseRef.current !== 'settling') settlingAt.current = f.state.t;
            if (f.state.phase === 'arrival') settlingAt.current = undefined;
            breathSrc.current = { state: f.state, at: performance.now(), seed: f.programme.seed, settlingAt: settlingAt.current, ctx: guideContextFor(f.movement, f.state.t) };
            const slot = sceneCycleSlot();
            const cycled = slot !== cycleSlotRef.current;
            if (f.state.phase !== phaseRef.current || cycled) {
              const phaseChanged = f.state.phase !== phaseRef.current;
              phaseRef.current = f.state.phase;
              cycleSlotRef.current = slot;
              // Seeded from the PROGRAMME, so every viewer on the shared side sees the same
              // field — and a Sola burst gets its own, because its seed is its own. The new field
              // dissolves over the old rather than replacing it.
              // A requested session ends → the scene goes back to the shared choice.
              if (!f.isSola) intentionRef.current = null;
              pushShaderLayer(channelFieldFor(
                f.state.phase,
                f.isSola ? f.programme.seed ^ 0x5bf03635 : f.programme.seed,
                sig, STILLNESS_SHADERS, intentionRef.current, new Date().getHours(), slot,
              ), phaseChanged ? CROSSFADE_MS : CYCLE_FADE_MS);
            }
          }
          raf = requestAnimationFrame(pump);
        };
        pump();
      } catch (e) {
        if (alive) setFailed(String((e as Error)?.message ?? e));
      }
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      channel.current?.stop();
      channel.current = null;
      void ctxRef.current?.close();
      ctxRef.current = null;
    };
    // Deliberately mounts once. Changing notices or the callback mid-session would tear down a
    // running channel, and this is the one surface where a restart is the visible failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── The companion: a phone tells this screen how its viewer is ──────────────
  useEffect(() => {
    if (!companion) return;
    let alive = true;
    let timer = 0;
    let current: CompanionRoom | null = null;
    const open = async () => {
      current = await openCompanionRoom();
      if (!alive) return;
      setRoom(current);
      if (current) QRCode.toDataURL(companionUrl(current.code), { width: 240, margin: 1, color: { dark: '#000000', light: '#ffffff' } })
        .then((u) => { if (alive) setQr(u); }).catch(() => {});
    };
    const poll = async () => {
      if (!alive) return;
      if (!current || Date.now() > current.expiresAt) await open();
      else {
        const r = await pollCompanion(current);
        if (!alive) return;
        if (r.status === 'expired') await open();
        else if (r.status === 'checkin') {
          intentionRef.current = r.checkIn.intention;
          channel.current?.attune(r.checkIn);
          setTunedAt(performance.now());
          // The picture answers at once rather than waiting for the next phase: a new place,
          // chosen for what they asked for, dissolving in over the current one.
          const f = channel.current?.frame();
          if (f) pushShaderLayer(channelFieldFor(f.state.phase, (f.programme.seed ^ (Date.now() >>> 0)) >>> 0, sig, STILLNESS_SHADERS, r.checkIn.intention));
        }
      }
      if (alive) timer = window.setTimeout(poll, COMPANION_POLL_MS);
    };
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [companion, pushShaderLayer, sig]);

  // The "tuned to you" line fades after a few seconds.
  useEffect(() => {
    if (tunedAt === null) return;
    const id = window.setTimeout(() => setTunedAt(null), 9000);
    return () => window.clearTimeout(id);
  }, [tunedAt]);

  useEffect(() => {
    mutedRef.current = muted;
    const m = masterRef.current;
    const ctx = ctxRef.current;
    if (m && ctx) m.gain.setTargetAtTime(muted ? 0 : getTuning().master, ctx.currentTime, 0.15);
  }, [muted]);

  // ── The canvas fallback ────────────────────────────────────────────────────
  // Not dead code: this is the reduced-motion path and the WebGL-failure path, and it reads the
  // SAME uniforms, so the two can never disagree about what the channel is doing.
  useEffect(() => {
    if (useShader) return;
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const eh = channel.current;
      if (canvas && eh) {
        const ctx2d = canvas.getContext('2d');
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (ctx2d && w > 1) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
          const u = eh.sampler.uniforms();
          const lum = eh.sampler.luminance;
          // Never fully black — a black frame reads as the channel having died.
          ctx2d.fillStyle = `rgb(${Math.round(6 + lum * 14)},${Math.round(5 + lum * 12)},${Math.round(10 + lum * 20)})`;
          ctx2d.fillRect(0, 0, w, h);
          // The glow does NOT breathe in size — see the note in StillnessDeep. Breath is in
          // its opacity, which is felt without being watched.
          const base = Math.min(w, h) * (0.34 + u.uDepth * 0.22);
          const r = base * 0.88;
          const g = ctx2d.createRadialGradient(w / 2, h * 0.52, 0, w / 2, h * 0.52, r);
          g.addColorStop(0, `rgba(190,175,255,${(0.07 + lum * 0.14 + u.uBreath * 0.07).toFixed(3)})`);
          g.addColorStop(1, 'rgba(190,175,255,0)');
          ctx2d.fillStyle = g;
          ctx2d.fillRect(0, 0, w, h);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [useShader]);

  // ── The notice ─────────────────────────────────────────────────────────────
  const [noticeOpacityNow, setNoticeOpacityNow] = useState(0);
  useEffect(() => {
    if (!notice) return;
    let raf = 0;
    const { fadeInSec, holdSec, fadeOutSec } = NOTICE_TIMING;
    const total = fadeInSec + holdSec + fadeOutSec;
    const step = () => {
      const t = (performance.now() - notice.at) / 1000;
      if (t >= total) { setNoticeOpacityNow(0); setNotice(null); return; }
      const o = t < fadeInSec ? t / fadeInSec
        : t < fadeInSec + holdSec ? 1
        : 1 - (t - fadeInSec - holdSec) / fadeOutSec;
      setNoticeOpacityNow(Math.max(0, Math.min(1, o)));
      raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [notice]);

  if (failed) {
    return (
      <div className="absolute inset-0 grid place-items-center" style={{ background: '#0D0B14' }}>
        <p className="text-[12px] text-white/40">The Endless Hour could not start — {failed}</p>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: '#0D0B14' }}>
      {useShader && analyser ? (
        <div className="absolute inset-0" aria-hidden="true">
          {layers.filter((l) => !errored[l.key]).map((l) => (
            <div
              key={l.key}
              className="absolute inset-0"
              style={{ opacity: l.on ? 1 : 0, transition: `opacity ${l.fadeMs}ms ease-in-out` }}
            >
              <ShaderLayer
                analyser={analyser}
                source={l.shader.src}
                startTimeMs={l.startMs}
                params={uniforms.current}
                sanctuary
                renderScale={detail === 0 ? 0.6 : detail === 1 ? 0.85 : 1}
                fpsCap={detail === 0 ? 30 : undefined}
                onError={(m) => onLayerError(l.key, m as string | null)}
              />
            </div>
          ))}
        </div>
      ) : (
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
      )}

      {/* The programme name, bottom left, small. A generative channel that hides what is on
          reads as broken; one that labels every moment reads as a demo. */}
      <div className="absolute bottom-6 left-6 pointer-events-none select-none">
        <div className="text-[10px] tracking-[0.18em] text-white/30 uppercase">
          8.1 · The Endless Hour
        </div>
        {programme && (
          <div className="text-[15px] font-light text-white/70 mt-0.5" style={{ fontFamily: 'Georgia, serif' }}>
            {programme.title}
          </div>
        )}
      </div>

      {/* Tune it to you. A small code a phone can scan; never a banner. */}
      {companion && room && qr && (
        <div className="absolute bottom-6 right-6 flex items-end gap-3 pointer-events-none select-none" style={{ opacity: 0.55 }}>
          <div className="text-right">
            <div className="text-[10px] tracking-[0.18em] uppercase text-white/50">Tune it to you</div>
            <div className="text-[12px] text-white/60 mt-0.5 font-mono tracking-[0.2em]">{room.code}</div>
          </div>
          <img src={qr} alt="" className="w-16 h-16 rounded-md" style={{ opacity: 0.8 }} />
        </div>
      )}
      <BreathGuide source={breathSrc} script={GUIDE} enabled={guide} />
      <MantraColumn source={breathSrc} script={GUIDE} enabled={guide} />
      {tunedAt !== null && (
        <>
        <style>{'@keyframes ehTunedFade{0%{opacity:0}18%{opacity:1}72%{opacity:1}100%{opacity:0}}'}</style>
        <div className="absolute inset-x-0 top-10 flex justify-center pointer-events-none" role="status">
          <p className="text-[14px] font-light text-white/60" style={{ fontFamily: 'Georgia, serif', animation: 'ehTunedFade 9s ease-in-out forwards' }}>
            Turning toward you.
          </p>
        </div>
        </>
      )}

      {/* Sola. Present but unobtrusive — a dot, not a banner. */}
      {mode !== 'stream' && (
        <div
          className="absolute bottom-[26px] right-[180px] w-1.5 h-1.5 rounded-full pointer-events-none"
          style={{ background: '#D0BCFF', opacity: 0.75, transition: 'opacity 1.2s' }}
          aria-hidden="true"
        />
      )}

      {notice && (
        <div
          className="absolute inset-x-0 bottom-24 flex justify-center px-8 pointer-events-none"
          style={{ opacity: noticeOpacityNow }}
          role="status"
        >
          <div className="text-center">
            <p
              className="text-[15px] font-light text-white/70 leading-relaxed"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              {notice.which === 'open' ? COPY.open : COPY.close}
            </p>
            {/* The sub-line belongs only to the opening. The closing line is past tense and is
                the whole point of that moment — anything under it explains a feeling rather
                than leaving it. */}
            {notice.which === 'open' && (
              <p className="text-[11px] tracking-[0.14em] uppercase text-white/30 mt-1.5">{COPY.sub}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default EndlessHourPlayer;
