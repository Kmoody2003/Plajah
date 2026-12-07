// The breath guide: a luminous breath wave, the technique and what it helps with, and the guided
// words — all following the music's own breath.
//
// It animates on its own requestAnimationFrame and EXTRAPOLATES the breath between session frames
// (phase advances at 1/breathRate per second), so motion is smooth at the display's rate even when
// the session reports a few times a second. Words cross-fade between two layers instead of
// swapping, and the breathing motion is a GPU transform (scale), never letter-spacing, which
// re-laid-out the text every frame and made it shimmer.

import React, { useEffect, useRef } from 'react';
import type { SessionState } from '../../services/ora/stillness/emotionalEngine';
import { breathShape, cueAt, practiceAt, type GuideContext, type GuideScript } from '../../services/ora/stillness/guidedBreath';

export interface BreathSource { state: SessionState; at: number; seed: number; settlingAt?: number; ctx?: GuideContext }

/** The practice the session is in, named plainly, with what it helps with. */
export function techniqueFor(state: SessionState, seed = 0, ctx: GuideContext = {}): { name: string; pace: string; helps: string } | null {
  const bpm = 60 / Math.max(1, state.breathRate);
  const pr = practiceAt(state, seed, ctx);
  if (pr.id !== 'resonance' && pr.id !== 'arrive') return { name: pr.name, pace: pr.pace.replace('{bpm}', String(Math.round(bpm))), helps: pr.helps };
  if (state.phase === 'arrival' && !state.pacing) {
    return { name: 'Arriving', pace: 'just notice the breath — no need to change it yet', helps: 'Noticing first lets the body slow on its own' };
  }
  if (state.phase === 'depth') {
    return { name: 'Natural breath', pace: 'no count — let it breathe itself', helps: 'Resting attention without effort' };
  }
  if (bpm >= 5 && bpm <= 7) {
    return { name: 'Resonance breathing', pace: `about ${Math.round(bpm)} breaths a minute · longer out than in`, helps: 'Steadies the heart rhythm and settles a busy mind' };
  }
  if (bpm < 5) {
    return { name: 'Slow, extended exhale', pace: `about ${bpm.toFixed(1)} breaths a minute`, helps: 'A long out-breath leans the body toward rest and sleep' };
  }
  return { name: 'Easing the breath', pace: `slowing from ${Math.round(bpm)} breaths a minute`, helps: 'Meets you where you are, then slows a little each minute' };
}

// The breath curve comes from the current practice's pattern (guidedBreath.breathShape): a box
// breath draws flat holds, a cyclic sigh its double in-breath.

export const BreathGuide: React.FC<{ source: React.MutableRefObject<BreathSource | null>; script: GuideScript; enabled?: boolean }> = ({ source, script, enabled = true }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const textA = useRef<HTMLDivElement | null>(null);
  const textB = useRef<HTMLDivElement | null>(null);
  const techName = useRef<HTMLDivElement | null>(null);
  const techSub = useRef<HTMLDivElement | null>(null);
  const tech = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let shown = '';
    let front: 'A' | 'B' = 'A';
    let opA = 0, opB = 0, guideOp = 0, techOp = 0, lastTech = '';
    let lastNow = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dtFrame = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      const src = source.current;
      const cv = canvas.current;
      if (!src || !cv) return;
      // Extrapolate from the last session frame.
      const dt = Math.min(2, (now - src.at) / 1000);
      const B = Math.max(4, src.state.breathRate);
      const st: SessionState = { ...src.state, t: src.state.t + dt, breathPhase: (src.state.breathPhase + dt / B) % 1 };
      const ctx = src.ctx ?? {};
      const cue = cueAt(st, script, src.seed, src.settlingAt, ctx);
      const pattern = cue.practice.pattern;
      const curve = (ph: number) => breathShape(ph, pattern).fullness;
      const ease = (cur: number, target: number, rate: number) => cur + (target - cur) * (1 - Math.exp(-dtFrame * rate));

      // ── words: two layers, cross-faded ──
      const a = textA.current!, b = textB.current!;
      if (cue.text && cue.text !== shown) {
        shown = cue.text;
        front = front === 'A' ? 'B' : 'A';
        (front === 'A' ? a : b).textContent = shown;
      }
      const target = cue.text ? cue.opacity : 0;
      opA = ease(opA, front === 'A' ? target : 0, 3.0);
      opB = ease(opB, front === 'B' ? target : 0, 3.0);
      const s = 1 + cue.breath * 0.035;
      a.style.opacity = opA.toFixed(3);
      b.style.opacity = opB.toFixed(3);
      a.style.transform = b.style.transform = `translateY(${((1 - cue.breath) * 3).toFixed(2)}px) scale(${s.toFixed(4)})`;

      // ── technique ──
      const tq = techniqueFor(st, src.seed, ctx);
      if (tq && tq.name !== lastTech) { lastTech = tq.name; techName.current!.textContent = tq.name; techSub.current!.textContent = `${tq.pace} — ${tq.helps}`; }
      techOp = ease(techOp, tq ? 0.78 : 0, 1.2);
      tech.current!.style.opacity = techOp.toFixed(3);

      // ── the breath wave ──
      // Always there to follow, fainter in Depth where the breath is left to itself.
      guideOp = ease(guideOp, st.phase === 'depth' ? 0.35 : 1, 0.8);
      wrap.current!.style.opacity = guideOp.toFixed(3);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (guideOp < 0.01) return;
      const span = 2.2;                      // breaths across the width; "now" sits at 40%
      const nowX = W * 0.4;
      // Generous top/bottom margin inside the taller canvas so the orb's full halo & labels NEVER clip!
      const yOf = (v: number) => H * 0.66 - v * H * 0.34;
      const grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0.0, 'rgba(139,92,246,0.0)');
      grad.addColorStop(0.10, 'rgba(167,139,250,0.82)');
      grad.addColorStop(0.40, 'rgba(232,121,249,1.0)');
      grad.addColorStop(0.86, 'rgba(125,211,252,0.84)');
      grad.addColorStop(1.0, 'rgba(125,211,252,0.0)');
      const line = new Path2D();
      for (let x = 0; x <= W; x += 2) {
        const p = st.breathPhase + ((x - nowX) / W) * span;
        const y = yOf(curve(p));
        if (x === 0) line.moveTo(x, y); else line.lineTo(x, y);
      }
      // Soft under-wave glow: fades smoothly both vertically (toward bottom) and horizontally past "now"!
      const area = new Path2D(line);
      area.lineTo(W, H); area.lineTo(0, H); area.closePath();
      const fillV = g.createLinearGradient(0, H * 0.28, 0, H * 0.88);
      fillV.addColorStop(0.0, 'rgba(217,70,239,0.22)');
      fillV.addColorStop(0.65, 'rgba(139,92,246,0.07)');
      fillV.addColorStop(1.0, 'rgba(139,92,246,0.0)');
      g.fillStyle = fillV;
      g.fill(area);
      // Softly feather the under-wave fill out past "now" with zero vertical seam
      g.save();
      g.globalCompositeOperation = 'destination-in';
      const fillMask = g.createLinearGradient(0, 0, W, 0);
      fillMask.addColorStop(0.0, 'rgba(0,0,0,0)');
      fillMask.addColorStop(0.12, 'rgba(0,0,0,0.85)');
      fillMask.addColorStop(0.40, 'rgba(0,0,0,1)');
      fillMask.addColorStop(0.50, 'rgba(0,0,0,0.20)');
      fillMask.addColorStop(0.64, 'rgba(0,0,0,0)');
      g.fillStyle = fillMask;
      g.fillRect(0, 0, W, H);
      g.restore();

      // Full-brightness luminous wave line sized for living-room TV distance (fades cleanly at outer edges)
      g.lineWidth = 3.2;
      g.lineCap = 'round';
      g.strokeStyle = grad;
      g.shadowColor = 'rgba(217,70,239,0.85)';
      g.shadowBlur = 18;
      g.stroke(line);
      g.shadowBlur = 0;

      // Full-brightness TV-readable orb riding the breath, swelling smoothly at the top of the inhale
      const v = curve(st.breathPhase);
      const oy = yOf(v), r = 7.0 + v * 5.0;
      const halo = g.createRadialGradient(nowX, oy, 0, nowX, oy, r * 4.2);
      halo.addColorStop(0, 'rgba(255,248,255,1.0)');
      halo.addColorStop(0.24, 'rgba(232,121,249,0.62)');
      halo.addColorStop(0.58, 'rgba(139,92,246,0.20)');
      halo.addColorStop(1, 'rgba(139,92,246,0)');
      g.fillStyle = halo; g.beginPath(); g.arc(nowX, oy, r * 4.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(nowX, oy, r * 0.62, 0, Math.PI * 2); g.fill();

      // Crisp TV-readable in / out cue sitting comfortably inside the padded canvas bounds
      g.font = '500 15px Outfit, system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.shadowColor = 'rgba(0,0,0,0.75)';
      g.shadowBlur = 8;
      g.textAlign = 'center';
      const part = cue.part;
      const label = part === 'in' ? 'in' : part === 'topUp' ? 'a little more' : part === 'holdIn' ? 'hold' : part === 'holdOut' ? 'rest' : 'out';
      const above = part === 'in' || part === 'topUp' || part === 'holdIn';
      g.fillText(label, nowX, above ? oy - r * 2.1 - 10 : oy + r * 2.1 + 18);
      g.shadowBlur = 0;

      // Gentle edge-only horizontal fade mask: keeps full brightness across the wave with ZERO edge clips!
      g.save();
      g.globalCompositeOperation = 'destination-in';
      const edgeMask = g.createLinearGradient(0, 0, W, 0);
      edgeMask.addColorStop(0.0, 'rgba(0,0,0,0)');
      edgeMask.addColorStop(0.09, 'rgba(0,0,0,1)');
      edgeMask.addColorStop(0.91, 'rgba(0,0,0,1)');
      edgeMask.addColorStop(1.0, 'rgba(0,0,0,0)');
      g.fillStyle = edgeMask;
      g.fillRect(0, 0, W, H);
      g.restore();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [enabled, script, source]);

  if (!enabled) return null;
  const text: React.CSSProperties = {
    position: 'absolute', left: 0, right: 0, textAlign: 'center', opacity: 0, willChange: 'opacity, transform',
    fontFamily: 'Outfit, system-ui, sans-serif', fontWeight: 300, fontSize: 'clamp(24px, 3.0vw, 42px)', color: '#fff',
    textShadow: '0 0 32px rgba(0,0,0,0.68), 0 2px 6px rgba(0,0,0,0.55)', transformOrigin: '50% 50%',
  };
  return (
    <div className="absolute inset-x-0 bottom-[6%] flex flex-col items-center pointer-events-none select-none" aria-hidden="true">
      <div style={{ position: 'relative', width: '100%', height: '2.4em', fontSize: 'clamp(24px, 3.0vw, 42px)', marginBottom: 10 }}>
        <div ref={textA} style={text} />
        <div ref={textB} style={text} />
      </div>
      <div ref={wrap} style={{ opacity: 0, width: 'min(760px, 84vw)', marginTop: -30, marginBottom: -26 }}>
        <canvas ref={canvas} style={{ width: '100%', height: 176, display: 'block' }} />
      </div>
      <div ref={tech} style={{ opacity: 0, marginTop: 10, textAlign: 'center', fontFamily: 'Outfit, system-ui, sans-serif', color: '#fff', textShadow: '0 2px 10px rgba(0,0,0,0.72)' }}>
        <div ref={techName} style={{ fontSize: 'clamp(15px, 1.45vw, 22px)', letterSpacing: '0.24em', textTransform: 'uppercase', opacity: 0.92, background: 'linear-gradient(90deg,#DDD6FE,#F5D0FE)', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' }} />
        <div ref={techSub} style={{ fontSize: 'clamp(14px, 1.3vw, 19px)', opacity: 0.84, marginTop: 4, fontWeight: 300 }} />
      </div>
    </div>
  );
};

export default BreathGuide;
