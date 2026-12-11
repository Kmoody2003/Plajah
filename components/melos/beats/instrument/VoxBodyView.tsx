// VOX body view: a side-on (sagittal) diagram of the singer, driven by the same tube the engine
// sings through. The airway from the folds to the lips is drawn with the engine's own area
// function (the tongue and jaw move because the tube moves), the larynx rises with pitch, the
// velum drops for nasals, the lungs fill on each breath and empty as the note uses the air, and
// air particles flow at the singer's real airflow. A strobe inset shows the folds from above.

import React, { useEffect, useRef } from 'react';
import type { VoiceMotion } from '../../../../services/melos/instruments/voice/engine';
import type { LiveFrame } from '../../../../services/melos/instruments/voice/liveVoice';

export interface BodyClock {
  /** seconds into the playing render, or null when silent */
  time: () => number | null;
  motion: () => VoiceMotion | null;
  /** the live voice's body right now, when playing from the keys */
  live?: () => LiveFrame | null;
}

interface Props {
  clock: BodyClock;
  /** the resting tube for the chosen vowel (shown when silent) */
  restAreas: number[] | null;
  /** the resting posture for the chosen vowel: jaw, tongue place, tongue height, lip opening, protrusion (0..1) */
  restPosture?: number[] | null;
  lengthCm: number;
  female: boolean;
  training: number;
  restHz: number;
  accent: string;
  label?: string;
}

const W = 300, H = 440;
// the back/top wall of the airway (posterior pharynx, velum, hard palate) from the folds to the lips
const WALL: [number, number][] = [
  [172, 252], [165, 232], [159, 208], [156, 184], [157, 163], [163, 147], [177, 139], [198, 135], [220, 137], [237, 142], [246, 146],
];
const A_VIEW = 12; // area drawn at full width

type Frame = { areas: ArrayLike<number>; posture?: ArrayLike<number>; f0: number; amp: number; voiced: number; nasal: number; breath: number; reg: number; inhale: number; lung: number };

function sampleWall(n: number, lift: number) {
  // cumulative arc length along WALL
  const pts = WALL.map(([x, y], i) => [x, y + lift * Math.max(0, 1 - i / 3.5)] as [number, number]);
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = seg[seg.length - 1];
  const out: { x: number; y: number; nx: number; ny: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = ((i + 0.5) / n) * total;
    let k = 1;
    while (k < seg.length - 1 && seg[k] < s) k++;
    const u = (s - seg[k - 1]) / (seg[k] - seg[k - 1]);
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    // normal: smoothed tangent turned toward the front / floor of the airway
    const kp = Math.max(1, k - 1), kn = Math.min(pts.length - 1, k + 1);
    const tx = pts[kn][0] - pts[kp - 1][0], ty = pts[kn][1] - pts[kp - 1][1];
    const tl = Math.hypot(tx, ty) || 1;
    out.push({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, nx: -ty / tl, ny: tx / tl });
  }
  return out;
}

export const VoxBodyView: React.FC<Props> = ({ clock, restAreas, restPosture, lengthCm, female, training, restHz, accent, label }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const capRef = useRef<HTMLDivElement | null>(null);
  const live = useRef({ restAreas, restPosture, restHz, training, female, lengthCm, label });
  live.current = { restAreas, restPosture, restHz, training, female, lengthCm, label };

  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    type P = { u: number; nose: boolean; v: number };
    const parts: P[] = [];
    let raf = 0, last = performance.now(), strobe = 0, emitAcc = 0, lastCap = '';
    let jawS = 0, liftS = 0, velS = 0, lungS = 0.9, openS = 0, lipS = 0.6, proS = 0;

    const frameAt = (): { f: Frame; playing: boolean } => {
      const lf = clock.live?.();
      if (lf) return { playing: true, f: lf };
      const t = clock.time(), m = clock.motion();
      const L = live.current;
      if (t !== null && m && t >= 0 && t < m.frames / m.fps) {
        const x = t * m.fps, i0 = Math.min(m.frames - 1, Math.floor(x)), i1 = Math.min(m.frames - 1, i0 + 1), fr = x - i0;
        const mix = (a: Float32Array) => a[i0] + (a[i1] - a[i0]) * fr;
        const areas = new Float32Array(m.n);
        for (let j = 0; j < m.n; j++) areas[j] = m.areas[i0 * m.n + j] + (m.areas[i1 * m.n + j] - m.areas[i0 * m.n + j]) * fr;
        const posture = m.posture ? [0, 1, 2, 3, 4].map((k) => m.posture![i0 * 5 + k] + (m.posture![i1 * 5 + k] - m.posture![i0 * 5 + k]) * fr) : undefined;
        return { playing: true, f: { areas, posture, f0: mix(m.f0), amp: mix(m.amp), voiced: mix(m.voiced), nasal: mix(m.nasal), breath: mix(m.breath), reg: mix(m.reg), inhale: mix(m.inhale), lung: mix(m.lung) } };
      }
      // at rest: quiet breathing through a relaxed throat
      const b = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 2 * Math.PI * 0.22);
      return { playing: t !== null, f: { areas: L.restAreas ?? new Array(40).fill(3), posture: L.restPosture ?? undefined, f0: L.restHz, amp: 0, voiced: 0, nasal: 0, breath: 0, reg: 0, inhale: b > 0.5 ? (b - 0.5) * 0.4 : 0, lung: 0.62 + 0.2 * b } };
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const { f, playing } = frameAt();
      const L = live.current;
      const n = f.areas.length;
      const flow = f.amp * (f.voiced > 0.05 ? 1 : 0.4) * (0.6 + 0.4 * f.breath);
      // larynx height follows pitch (trained singers keep it lower and steadier)
      const lift = -Math.max(-1, Math.min(1.6, Math.log2(Math.max(40, f.f0) / L.restHz))) * 7 * (1 - 0.6 * L.training);
      liftS += (lift - liftS) * Math.min(1, dt * 12);
      velS += (Math.min(1, f.nasal * 2.5) - velS) * Math.min(1, dt * 18);
      lungS += (f.lung - lungS) * Math.min(1, dt * 10);
      // jaw and lips: from the singer's posture when the throat is articulated, else guessed from the lip area
      const pz = f.posture;
      const lipA = f.areas[n - 1] ?? 3;
      const jaw = pz ? 2 + 14 * pz[0] : Math.max(0, Math.min(14, (Math.sqrt(lipA) - 1.1) * 7));
      jawS += (jaw - jawS) * Math.min(1, dt * 14);
      const lipO = pz ? Math.min(1, Math.sqrt(Math.max(0, lipA - 0.02) / 3)) : 0.6;
      lipS += (lipO - lipS) * Math.min(1, dt * 18);
      proS += ((pz ? pz[4] : 0) - proS) * Math.min(1, dt * 14);

      g.clearRect(0, 0, W, H);
      g.lineJoin = 'round'; g.lineCap = 'round';

      // ── body outline (head, neck, chest) ──
      const jy = jawS;
      g.beginPath();
      g.moveTo(150, 18);
      g.bezierCurveTo(200, 14, 228, 38, 232, 72);
      g.lineTo(236, 92); g.lineTo(258, 120); g.lineTo(242, 129); g.lineTo(247, 141);
      g.lineTo(249, 145);
      g.lineTo(246, 150 + jy * 0.9); g.lineTo(248, 156 + jy);
      g.bezierCurveTo(248, 168 + jy, 242, 180 + jy, 233, 186 + jy * 0.8);
      g.bezierCurveTo(216, 192 + jy * 0.5, 200, 196, 194, 206);
      g.lineTo(193, 262);
      g.bezierCurveTo(198, 280, 244, 288, 280, 300);
      g.lineTo(284, 440); g.lineTo(42, 440); g.lineTo(42, 304);
      g.bezierCurveTo(72, 292, 118, 284, 128, 262);
      g.lineTo(126, 212);
      g.bezierCurveTo(96, 196, 84, 150, 88, 100);
      g.bezierCurveTo(92, 50, 116, 20, 150, 18);
      g.closePath();
      g.fillStyle = 'rgba(244,114,182,0.06)'; g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 1.2; g.stroke();

      // spine (behind the airway)
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 9;
      g.beginPath(); g.moveTo(140, 150); g.bezierCurveTo(138, 210, 136, 260, 118, 330); g.lineTo(104, 430); g.stroke();
      g.lineWidth = 1;

      // ── nasal cavity, opened by the velum ──
      g.beginPath();
      g.moveTo(170, 134); g.bezierCurveTo(172, 116, 196, 106, 226, 110); g.lineTo(246, 122); g.lineTo(240, 128);
      g.bezierCurveTo(222, 127, 196, 129, 178, 133); g.closePath();
      g.fillStyle = `rgba(0,218,243,${0.04 + 0.22 * velS * flow})`; g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke();

      // ── lungs, trachea, diaphragm ──
      const lv = lungS;
      const lb = 372 + 44 * lv; // bottom of the lung, lower when full
      g.beginPath();
      g.moveTo(170, 316);
      g.bezierCurveTo(118 - 22 * lv, 318, 92 - 18 * lv, 360, 100 - 10 * lv, lb);
      g.bezierCurveTo(130, lb + 10, 200, lb + 10, 232 + 10 * lv, lb - 6);
      g.bezierCurveTo(240 + 12 * lv, 360, 222 + 10 * lv, 318, 190, 316);
      g.closePath();
      g.fillStyle = `rgba(212,0,85,${0.16 + 0.16 * lv})`; g.fill();
      g.strokeStyle = 'rgba(244,114,182,0.55)'; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(58, lb + 14); g.bezierCurveTo(110, lb - 8, 210, lb - 8, 270, lb + 14); g.stroke();
      g.lineWidth = 1;
      // trachea up to the larynx
      const gx = WALL[0][0] + 9, gy = WALL[0][1] + liftS;
      g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 11;
      g.beginPath(); g.moveTo(180, 318); g.bezierCurveTo(181, 296, 180, 276, gx, gy + 6); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 7; g.stroke();
      g.lineWidth = 1;

      // ── the airway, shaped by the tube ──
      const wall = sampleWall(n, liftS);
      const sc = 34 / Math.sqrt(A_VIEW);
      const front = wall.map((w, i) => {
        const d = Math.max(2, sc * Math.sqrt(Math.max(0.05, f.areas[i])));
        return { x: w.x + w.nx * d, y: w.y + w.ny * d + (i > n * 0.6 ? jawS * ((i - n * 0.6) / (n * 0.4)) * 0.8 : 0) };
      });
      // tongue (from the epiglottis to behind the teeth) and the floor of the mouth
      const iS = Math.round(n * 0.14), iE = Math.round(n * 0.9);
      g.beginPath();
      g.moveTo(front[iS].x, front[iS].y);
      for (let i = iS + 1; i <= iE; i++) g.lineTo(front[i].x, front[i].y);
      g.lineTo(229, 170 + jy); g.bezierCurveTo(212, 182 + jy * 0.7, 196, 188, 186, 200);
      g.lineTo(front[iS].x + 6, front[iS].y + 10);
      g.closePath();
      g.fillStyle = 'rgba(230,80,130,0.55)'; g.fill();
      g.strokeStyle = 'rgba(255,150,190,0.7)'; g.stroke();
      // lumen (the air column), glowing with the airflow
      g.beginPath();
      wall.forEach((w, i) => (i ? g.lineTo(w.x, w.y) : g.moveTo(w.x, w.y)));
      for (let i = n - 1; i >= 0; i--) g.lineTo(front[i].x, front[i].y);
      g.closePath();
      g.fillStyle = `rgba(0,218,243,${0.08 + 0.35 * flow})`; g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.3;
      g.beginPath(); wall.forEach((w, i) => (i ? g.lineTo(w.x, w.y) : g.moveTo(w.x, w.y))); g.stroke();
      g.lineWidth = 1;
      // lips: the upper lip stays with the face, the lower rides on the jaw; rounding pushes both
      // forward and narrows the gap (closed for m, b, p)
      {
        const px = 247 + 7 * proS, yU = 146, yL = 153 + jawS;
        const mid = (yU + yL) / 2, gap = lipS * (yL - yU + 3);
        const top = mid - gap / 2, bot = mid + gap / 2;
        g.fillStyle = 'rgba(236,72,153,0.85)'; g.strokeStyle = 'rgba(255,190,215,0.9)';
        g.beginPath(); g.moveTo(240, yU - 4); g.quadraticCurveTo(px + 4, yU - 5, px + 3, top - 1); g.quadraticCurveTo(px - 4, top + 1.5, 240, top + 1); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(240, yL + 5); g.quadraticCurveTo(px + 4, yL + 6, px + 3, bot + 1); g.quadraticCurveTo(px - 4, bot - 1.5, 240, bot - 1); g.closePath(); g.fill(); g.stroke();
        // teeth: upper fixed, lower with the jaw
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.fillRect(236, yU - 1, 3, 6); g.fillRect(235, yL - 4 + jawS * 0.1, 3, 5);
      }
      // velum: seals the nose for oral sounds, drops for /m n ŋ/
      const vx0 = 182, vy0 = 137;
      const vx1 = 160 + 8 * velS, vy1 = 146 + 14 * velS;
      g.strokeStyle = 'rgba(255,150,190,0.95)'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(vx0, vy0); g.quadraticCurveTo((vx0 + vx1) / 2, vy1 - 2, vx1, vy1); g.stroke();
      g.lineWidth = 1;
      // epiglottis
      g.strokeStyle = 'rgba(255,200,220,0.7)'; g.lineWidth = 3;
      const ep = front[Math.round(n * 0.12)];
      g.beginPath(); g.moveTo(ep.x + 4, ep.y + 8); g.lineTo(ep.x - 1, ep.y - 10); g.stroke();
      g.lineWidth = 1;
      // larynx (thyroid cartilage) and the folds across the bottom of the tube
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.beginPath(); g.roundRect(166, gy - 12, 26, 26, 6); g.stroke();
      const voicedNow = f.voiced > 0.05 && f.amp > 0.03;
      strobe += dt * (voicedNow ? 2.6 : 0);
      const oq = 0.5 + 0.3 * f.reg;
      const ph = strobe % 1;
      const vib = voicedNow ? Math.max(0, Math.sin(Math.PI * Math.min(1, ph / oq))) * (ph < oq ? 1 : 0) : 0;
      const open = voicedNow ? 0.12 + 0.88 * vib * Math.min(1, f.amp * 1.2) * (1 - 0.4 * f.reg) + 0.2 * f.breath : 0.9 + 0.1 * f.inhale;
      openS += (open - openS) * Math.min(1, dt * 30);
      const w0 = wall[0], fr0 = front[0];
      const cx = (w0.x + fr0.x) / 2, cy = (w0.y + fr0.y) / 2 + 3;
      g.strokeStyle = '#FF8C00'; g.lineWidth = 3;
      const halfGap = 1 + 4 * openS;
      g.beginPath(); g.moveTo(w0.x - 2, cy); g.lineTo(cx - halfGap, cy); g.moveTo(cx + halfGap, cy); g.lineTo(fr0.x + 2, cy); g.stroke();
      g.lineWidth = 1;

      // ── air particles: lungs → trachea → folds → throat → lips (or nose) ──
      const path = (u: number, nose: boolean): [number, number] => {
        if (u < 0.3) { const v = u / 0.3; return [180 + (gx - 180) * v, 330 + (gy + 4 - 330) * v]; }
        const v = (u - 0.3) / 0.7;
        if (nose && v > 0.42) {
          const q = (v - 0.42) / 0.58;
          return [170 + 76 * q, 140 - 22 * Math.sin(Math.PI * Math.min(1, q * 1.2)) * (1 - q * 0.4)];
        }
        const k = Math.min(n - 1, Math.floor(v * n)), w = wall[k], fp = front[k];
        if (v >= 0.999) return [262, 150 + jy * 0.4];
        return [(w.x + fp.x) / 2, (w.y + fp.y) / 2];
      };
      const exhale = f.inhale < 0.02;
      const rate = exhale ? (playing ? 90 * flow : 0) : 50 * f.inhale;
      emitAcc += rate * dt;
      while (emitAcc >= 1 && parts.length < 160) {
        emitAcc -= 1;
        parts.push({ u: exhale ? 0 : 1, nose: Math.random() < velS * 0.8, v: 0.25 + 0.5 * Math.random() });
      }
      const speed = exhale ? 0.35 + 1.4 * flow : -0.9;
      g.fillStyle = 'rgba(0,218,243,0.85)';
      for (let i = parts.length - 1; i >= 0; i--) {
        const pt = parts[i];
        pt.u += speed * pt.v * dt;
        if (pt.u > 1.05 || pt.u < -0.02) { parts.splice(i, 1); continue; }
        const [x, y] = path(Math.min(1, Math.max(0, pt.u)), pt.nose);
        g.beginPath(); g.arc(x + (Math.random() - 0.5) * 1.5, y + (Math.random() - 0.5) * 1.5, 1.6, 0, 2 * Math.PI); g.fill();
      }

      // ── labels ──
      g.font = '9px system-ui'; g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillText('nasal cavity', 186, 104);
      g.fillText('velum', 150, 128);
      g.fillText('tongue', 196, 168 + jy * 0.6);
      g.fillText('pharynx', 116, 196);
      g.fillText('folds', 200, gy + 4);
      g.fillText('trachea', 194, 300);
      g.fillText('lungs', 150, 360);
      g.fillText('diaphragm', 230, lb + 24);
      g.fillText('lips', 262 + 6 * proS, 160 + jy * 0.5);
      if (pz) g.fillText('jaw', 222, 196 + jy * 0.8);

      // ── strobe inset: the folds from above ──
      const ix = 8, iy = 8, iw = 84, ih = 84;
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.strokeStyle = 'rgba(255,255,255,0.15)';
      g.beginPath(); g.roundRect(ix, iy, iw, ih, 10); g.fill(); g.stroke();
      const cxi = ix + iw / 2, top = iy + 16, bot = iy + ih - 14;
      const spread = 2 + 20 * openS;
      g.fillStyle = 'rgba(255,240,245,0.85)';
      g.beginPath(); g.moveTo(cxi, top); g.quadraticCurveTo(cxi - spread * 0.6, (top + bot) / 2, cxi - spread, bot); g.lineTo(ix + 10, bot); g.lineTo(ix + 10, top); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(cxi, top); g.quadraticCurveTo(cxi + spread * 0.6, (top + bot) / 2, cxi + spread, bot); g.lineTo(ix + iw - 10, bot); g.lineTo(ix + iw - 10, top); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.9)';
      g.beginPath(); g.moveTo(cxi, top); g.quadraticCurveTo(cxi - spread * 0.6, (top + bot) / 2, cxi - spread, bot); g.lineTo(cxi + spread, bot); g.quadraticCurveTo(cxi + spread * 0.6, (top + bot) / 2, cxi, top); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '8.5px system-ui';
      g.fillText('folds · from above', ix + 6, iy + 11);
      g.fillText(voicedNow ? 'strobe · slowed' : f.inhale > 0.02 ? 'breathing in' : 'open · at rest', ix + 6, iy + ih - 4);

      // caption (DOM, updated only on change)
      const cap = voicedNow
        ? `${Math.round(f.f0)} Hz · folds meet ${Math.round(f.f0)}× a second · ${velS > 0.4 ? 'nose open' : 'nose sealed'} · lungs ${Math.round(lungS * 100)}%${L.label ? ` · ${L.label}` : ''}`
        : f.inhale > 0.02 ? `Breathing in · lungs ${Math.round(lungS * 100)}%` : `${L.lengthCm.toFixed(1)} cm throat at rest · lungs ${Math.round(lungS * 100)}%`;
      if (cap !== lastCap && capRef.current) { capRef.current.textContent = cap; lastCap = cap; }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [clock]);

  return (
    <div className="flex flex-col gap-1 items-center">
      <canvas ref={ref} className="w-full max-w-[300px] rounded-lg" style={{ aspectRatio: `${W} / ${H}`, background: 'rgba(0,0,0,0.45)' }}
        role="img" aria-label="Diagram of the singer's lungs, larynx, throat, mouth and nose, moving with the voice" />
      <div ref={capRef} className="text-[10px] text-center" style={{ color: accent, minHeight: 14 }} />
    </div>
  );
};
