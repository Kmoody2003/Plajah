// Opus 8.4 — Tela-Powered Television Broadcast Lower Third (`telaBroadcastLowerThird.ts`).
//
// Built directly on Plajah's native Tela / Fabula motion-graphic lower-third specification
// (`services/fabula/lowerThirds.ts` + `components/plajahPixels/engine/core/lowerThirdLayer.ts`),
// rendering animated 1920×1080 broadcast plates, gilded hairline rules, and per-glyph serif
// typography announcing the live work, composer, catalogue, key, tempo, duration, forces,
// and concert-hall acoustic telemetry!

import {
  anim,
  evaluateLowerThird,
  mo,
  type LowerThirdSpec,
} from '../fabula/lowerThirds';
import { drawLowerThird } from '../../components/plajahPixels/engine/core/lowerThirdLayer';
import { ACOUSTIC_VENUES } from './chamberAcoustics';
import { CONCERT_HALLS, type ConcertHallId } from './concertVenues';
import { activeMovementAndSection } from './conservatoryNotes';
import type { AcousticVenueId, OpusScore } from './types';
import { CANVAS_BRAND, ENGINE_BRAND } from '../tela/telaBrand';

/** Official Opus 8.4 Television Concert Hall Lower-Third Template (1920×1080 Tela Spec). */
export const OPUS_TELA_LOWER_THIRD_SPEC: LowerThirdSpec = {
  id: 'opus-concert-tv-lower-third',
  name: 'Opus 8.4 Concert Hall TV',
  group: 'BROADCAST',
  family: 'CLASSICAL',
  tagline: `Velvet-ebony broadcast plate, antique-gold hairline, and Cormorant serif typography — live classical television graphics powered by ${ENGINE_BRAND}.`,
  format: 'lower-third',
  colors: {
    accent: '#DFB968',
    ink: '#F7EFE0',
    paper: '#120C09',
    secondary: '#C9B89B',
  },
  origin: { x: 4.5, y: 78.5 },
  duration: 10.5,
  layers: [
    // Deep velvet-ebony main broadcast plate
    {
      id: 'main-plate',
      label: 'Broadcast Plate',
      kind: 'rect',
      rx: 10,
      x: 0,
      y: -14,
      w: 1260,
      h: 162,
      fill: 'paper',
      opacity: 0.90,
      stroke: 'accent',
      strokeWidth: 1.5,
      in: mo('wipeR', 0.65, 0.08, 'expo'),
      out: mo('wipeR', 0.45, 0, 'inOut'),
    },
    // Left vertical antique-gold broadcast bar
    {
      id: 'gold-spine',
      label: 'Gold Broadcast Spine',
      kind: 'rect',
      rx: 3,
      x: 0,
      y: -14,
      w: 10,
      h: 162,
      fill: 'accent',
      in: mo('growY', 0.42, 0, 'expo'),
      out: mo('fade', 0.30),
    },
    // Top-left television kicker pill ("OPUS 8.4 TV · <HALL> · POWERED BY TELA")
    {
      id: 'kicker-pill',
      label: 'Opus TV Kicker',
      kind: 'rect',
      rx: 6,
      x: 0,
      y: -58,
      w: 840,
      h: 38,
      fill: 'accent',
      opacity: 0.96,
      in: mo('slideD', 0.45, 0.02, 'back', 0.7),
      out: mo('slideU', 0.30, 0.04, 'inOut', 0.7),
    },
    // Hairline divider separating Piece Title from Live Stats strip
    {
      id: 'divider-rule',
      label: 'Gold Hairline Rule',
      kind: 'rect',
      x: 34,
      y: 80,
      w: 1185,
      h: 2,
      fill: 'accent',
      opacity: 0.55,
      in: mo('growX', 0.75, 0.24, 'expo'),
      out: mo('growX', 0.35, 0, 'inOut'),
    },
    // Live red/gold broadcast beacon dot inside kicker
    {
      id: 'onair-dot',
      label: 'Broadcast Beacon',
      kind: 'ellipse',
      x: 18,
      y: -45,
      w: 12,
      h: 12,
      fill: '#7A161F',
      in: mo('pop', 0.35, 0.16, 'back'),
      out: mo('fade', 0.25),
    },
  ],
  tag: {
    font: 'inter',
    weight: 800,
    size: 18,
    color: 'paper',
    tracking: 0.10,
    upper: true,
    x: 40,
    y: -49,
    w: 785,
    align: 'left',
    anim: anim('fadeIn', 0.35, 0.16, 0.22, 0),
    maxLines: 1,
  },
  title: {
    font: 'cormorant',
    weight: 700,
    size: 52,
    color: 'ink',
    x: 34,
    y: 8,
    w: 1190,
    align: 'left',
    anim: anim('fadeUp', 0.72, 0.22, 0.38, 0.45),
    shadow: true,
    maxLines: 1,
  },
  subtitle: {
    font: 'inter',
    weight: 500,
    size: 22,
    color: 'secondary',
    tracking: 0.04,
    x: 34,
    y: 96,
    w: 1190,
    align: 'left',
    anim: anim('fadeIn', 0.52, 0.42, 0.28, 0.25),
    maxLines: 1,
  },
  defaults: {
    tag: 'OPUS 8.4 TV · ORCHESTRA HALL · POWERED BY TELA',
    title: 'Ludwig van Beethoven — Symphony No. 9 in D minor',
    subtitle: 'Op. 125 · 1824 · D major · ♩=108 · 01:52 · 835 notes · Full Symphony Orchestra & Choir',
  },
  lesson: {
    principle: 'Classical television lower thirds enter gracefully in reading order — network kicker, gilded plate, serif title, then musical statistics — and exit smoothly so the stage remains supreme.',
    history: 'Inspired by PBS Great Performances and BBC Proms broadcast typography, pairing Cormorant serif titles with a compact tabular statistics ribbon.',
    tryThis: `Adjust the plate opacity or divider timing in ${CANVAS_BRAND} to match evening gala lighting.`,
    interestTag: 'Concert Broadcast Graphics',
    related: ['television', 'classical music', CANVAS_BRAND],
  },
  tags: ['opus', 'classical', 'television', 'broadcast', 'tela'],
};

export interface OpusLowerThirdTexts {
  tag: string;
  title: string;
  subtitle: string;
}

function formatMinSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/** Build live television lower-third title & musical statistics for any Opus score on air! */
export function buildOpusLowerThirdTexts(
  score: OpusScore,
  venueId: AcousticVenueId,
  timeSec = 0,
  hallId?: ConcertHallId,
): OpusLowerThirdTexts {
  const venue = ACOUSTIC_VENUES[venueId] ?? ACOUSTIC_VENUES['orchestra-hall-detroit'];
  const hall = hallId ? CONCERT_HALLS[hallId] : undefined;
  const { movement } = activeMovementAndSection(score, timeSec);
  const bpm = Math.round(movement?.bpm ?? 96);
  const chairs = new Set(score.movements.flatMap((m) => m.rigs)).size;
  const stats = [
    score.catalogue || score.era,
    score.year || null,
    score.keyName,
    `♩=${bpm}`,
    formatMinSec(score.durationSec),
    `${score.events.length.toLocaleString()} notes`,
    `${chairs} ${chairs === 1 ? 'chair' : 'sections'}`,
    `RT60 ${venue.rt60.toFixed(2)}s`,
  ].filter(Boolean).join(' · ');

  const shortVenue = (hall ? hall.shortName : venue.name.split('·')[0].trim()).toUpperCase();
  return {
    tag: `OPUS 8.4 TV · ${shortVenue} · POWERED BY TELA`,
    title: `${score.composer} — ${score.title}`,
    subtitle: `${movement?.title ? `${movement.title}  |  ` : ''}${stats}`,
  };
}

/**
 * Stateful 60 fps canvas controller that renders Plajah's Tela / Fabula broadcast lower third
 * cleanly over the 3D Orchestra Hall TV feed on piece starts, movement cues, and periodic IDs.
 */
export class OpusTelaLowerThirdController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private active = false;
  private startedAtMs = 0;
  private durationSec = 10.5;
  private texts: OpusLowerThirdTexts = {
    tag: OPUS_TELA_LOWER_THIRD_SPEC.defaults.tag || 'OPUS 8.4 TV · POWERED BY TELA',
    title: OPUS_TELA_LOWER_THIRD_SPEC.defaults.title,
    subtitle: OPUS_TELA_LOWER_THIRD_SPEC.defaults.subtitle,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  get isShowing(): boolean {
    return this.active;
  }

  /** Trigger a smooth animated Tela broadcast lower third for `durationSec` (default 10.5 s). */
  show(texts: OpusLowerThirdTexts, durationSec = 10.5): void {
    this.texts = texts;
    this.durationSec = Math.max(4.5, durationSec);
    this.startedAtMs = performance.now();
    this.active = true;
  }

  hide(): void {
    this.active = false;
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /** Call once per animation frame to draw the animated Tela lower third onto its overlay canvas. */
  renderFrame(nowMs = performance.now()): void {
    if (!this.ctx) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(2, Math.round(rect.width * dpr));
    const H = Math.max(2, Math.round(rect.height * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }

    this.ctx.clearRect(0, 0, W, H);
    if (!this.active) return;

    const elapsedSec = (nowMs - this.startedAtMs) * 0.001;
    if (elapsedSec >= this.durationSec + 0.15) {
      this.active = false;
      return;
    }

    const resolved = evaluateLowerThird(
      OPUS_TELA_LOWER_THIRD_SPEC,
      elapsedSec,
      this.durationSec,
      this.texts,
    );
    drawLowerThird(this.ctx, resolved, W, H);
  }
}
