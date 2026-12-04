// Opus 8.4 — Plajah Lighting Director Show Engine & Smart Home Bridge (`smartLightingSync.ts`).
//
// Built directly on Plajah's native Lighting Designer show engine (`services/lightShowEngine.ts`
// `LightShow` / `Cue` / `FixtureState` / `evaluateShow`) and `ldSyncBus` (`services/ldBridge.ts`):
//   • Compiles a complete, deliberate, multi-act concert `LightShow` Cue List for every work on air
//     (`buildOpusConcertLightShow`) across 5 dedicated concert-hall lighting zones:
//       - `front-key`          (soloist / main follow-spot color & intensity)
//       - `stage-wash-l`       (stage-left architectural uplight wash)
//       - `stage-wash-r`       (stage-right architectural uplight wash — dramatic dual-tone contrast!)
//       - `back-rim`           (dramatic rear sculptural silhouette & art-wall halo)
//       - `house-chandeliers`  (auditorium chandelier & sconce dimming / gala applause bloom)
//   • Transitions deliberately between song sections (Opening, 2nd Theme / Lyrical Passage,
//     Development / Storm Contrast, Solo Cadenza Isolation, Recapitulation Radiant Swell, Finale Coda)
//     using era & key-mode palettes (minor keys = theatrical chiaroscuro cobalt/crimson/gold;
//     Impressionist = moonlit indigo/violet/silver; Baroque = deep candlelight amber/burgundy;
//     Romantic = sunset ruby/violet/gold!).
//   • Streams synchronized room cues out to Plajah's Smart Home Platform:
//       1. Plajah Home Hub (`services/home/plajahHubClient.ts`): Matter & local Philips Hue Bridge.
//       2. Plajah Smart Lighting Service (`services/smartLightingService.ts`): Hue Cloud, Nanoleaf, Govee, Razer.
//       3. Plajah Local Ambient Bus (`BroadcastChannel('plajah-home-lights')`, `plajah-ld-screen-sync`, `ldSyncBus`).

import {
  evaluateShow,
  type Cue,
  type FixtureState,
  type LDColor,
  type LightShow,
} from '../lightShowEngine';
import { CONCERT_HALLS, type ConcertHallId } from './concertVenues';
import { OPUS_RIGS } from './orchestraRigs';
import type { OpusEra, OpusRigId, OpusScore } from './types';

export interface ConcertLightingInput {
  hallId: ConcertHallId;
  era: OpusEra;
  energy: number;
  focusRig: OpusRigId | null;
  applauding: boolean;
  playing: boolean;
  timeSec: number;
  /** Optional score-aligned playback time (seconds) for evaluating the work's Lighting Director Cue List! */
  scoreTimeSec?: number;
  /** Compiled Plajah Lighting Director `LightShow` for the active work! */
  lightShow?: LightShow | null;
}

export interface ConcertLightingCue {
  /** Primary synchronized room & front-key light RGB (`0..255`). */
  rgb: [number, number, number];
  /** CSS hex of the primary synchronized room light. */
  hex: string;
  /** Secondary architectural/stage wash RGB (`0..255`) for dual-zone rooms & stage shells. */
  washRgb: [number, number, number];
  /** CSS hex of the secondary wash color. */
  washHex: string;
  /** Dedicated stage-left architectural uplight RGB (`0..255`). */
  washLeftRgb: [number, number, number];
  /** Dedicated stage-right architectural uplight RGB (`0..255`) for theatrical dual-tone stage lighting! */
  washRightRgb: [number, number, number];
  /** Dramatic rear rim / silhouette light RGB (`0..255`). */
  rimRgb: [number, number, number];
  /** Follow-spot intensity multiplier (`0.4..1.45`) driven by Lighting Director cue + musical climax. */
  spotIntensity: number;
  /** House chandelier dimming level (`0.12..1.0`) — dims low during intimate solos, blooms on applause! */
  houseIntensity: number;
  /** Active Lighting Director cue label (e.g. "Development · Chiaroscuro", "Soloist Isolation"). */
  cueLabel: string;
  /** Target color temperature in Kelvin (`2100..5400 K`) for Matter / Hue tunable-white lamps. */
  kelvin: number;
  /** Target room brightness (`0.14..0.95`) — dignified concert atmosphere, never harsh strobing! */
  brightness: number;
  /** Human-readable lighting cue description shown in the HUD & Plajah Home panel. */
  moodLabel: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const f = clamp(t, 0, 1);
  return [
    Math.round(clamp(lerp(a[0], b[0], f), 0, 255)),
    Math.round(clamp(lerp(a[1], b[1], f), 0, 255)),
    Math.round(clamp(lerp(a[2], b[2], f), 0, 255)),
  ];
}

export function rgbToHex(rgb: readonly [number, number, number]): string {
  const h = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

export function ldColorToRgb(c: LDColor): [number, number, number] {
  const h = (((c.h % 360) + 360) % 360) / 360;
  const s = clamp(c.s, 0, 100) / 100;
  const l = clamp(c.l, 0, 100) / 100;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t0: number) => {
    let t = t0;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    Math.round(clamp(hue2rgb(h + 1 / 3) * 255, 0, 255)),
    Math.round(clamp(hue2rgb(h) * 255, 0, 255)),
    Math.round(clamp(hue2rgb(h - 1 / 3) * 255, 0, 255)),
  ];
}

// ── Deliberate Theatrical Concert-Hall Palettes per Era & Harmonic Mode ──────

interface ActPalette {
  label: string;
  key: LDColor;
  washL: LDColor;
  washR: LDColor;
  rim: LDColor;
  house: number;
  spot: number;
  fadeSec: number;
}

function buildActPalettesForWork(era: OpusEra, isMinor: boolean): ActPalette[] {
  if (era === 'Impressionist') {
    return [
      {
        label: 'Moonlit Nocturne · Opening',
        key: { h: 214, s: 58, l: 74 },
        washL: { h: 228, s: 78, l: 42 },
        washR: { h: 266, s: 66, l: 44 },
        rim: { h: 196, s: 82, l: 64 },
        house: 0.24, spot: 0.92, fadeSec: 3.5,
      },
      {
        label: 'Silver Mist · Lyrical Drift',
        key: { h: 38, s: 68, l: 78 },
        washL: { h: 198, s: 72, l: 46 },
        washR: { h: 288, s: 58, l: 44 },
        rim: { h: 42, s: 84, l: 68 },
        house: 0.30, spot: 0.98, fadeSec: 4.5,
      },
      {
        label: 'Twilight Climax · Amethyst Swell',
        key: { h: 284, s: 54, l: 74 },
        washL: { h: 256, s: 82, l: 48 },
        washR: { h: 332, s: 72, l: 48 },
        rim: { h: 186, s: 85, l: 66 },
        house: 0.42, spot: 1.24, fadeSec: 3.2,
      },
      {
        label: 'Clair de Lune · Pearl Whisper',
        key: { h: 210, s: 44, l: 82 },
        washL: { h: 220, s: 72, l: 38 },
        washR: { h: 244, s: 64, l: 40 },
        rim: { h: 46, s: 76, l: 74 },
        house: 0.20, spot: 0.88, fadeSec: 5.0,
      },
    ];
  }

  if (era === 'Baroque' || era === 'Renaissance') {
    return [
      {
        label: 'Candlelit Chiaroscuro · Prelude',
        key: { h: 36, s: 82, l: 72 },
        washL: { h: 26, s: 86, l: 44 },
        washR: { h: 354, s: 72, l: 36 },
        rim: { h: 42, s: 90, l: 62 },
        house: 0.32, spot: 0.96, fadeSec: 3.0,
      },
      {
        label: 'Cathedral Gold · Counterpoint',
        key: { h: 42, s: 76, l: 76 },
        washL: { h: 34, s: 84, l: 48 },
        washR: { h: 212, s: 64, l: 38 },
        rim: { h: 46, s: 92, l: 68 },
        house: 0.38, spot: 1.06, fadeSec: 4.0,
      },
      {
        label: 'Deep Velvet · Soloist Isolation',
        key: { h: 38, s: 72, l: 80 },
        washL: { h: 238, s: 66, l: 30 },
        washR: { h: 344, s: 68, l: 32 },
        rim: { h: 34, s: 88, l: 66 },
        house: 0.18, spot: 1.22, fadeSec: 3.5,
      },
      {
        label: 'Gilded Nave · Radiant Finale',
        key: { h: 40, s: 84, l: 78 },
        washL: { h: 30, s: 90, l: 50 },
        washR: { h: 46, s: 86, l: 48 },
        rim: { h: 44, s: 95, l: 72 },
        house: 0.52, spot: 1.28, fadeSec: 3.0,
      },
    ];
  }

  if (era === 'Romantic' || isMinor) {
    return [
      {
        label: isMinor ? 'Sturm und Drang · Shadow & Gold' : 'Romantic Dawn · Amber & Slate',
        key: { h: 34, s: 76, l: 74 },
        washL: { h: 224, s: 78, l: 36 },
        washR: { h: 16, s: 86, l: 44 },
        rim: { h: 38, s: 92, l: 64 },
        house: 0.26, spot: 1.02, fadeSec: 3.2,
      },
      {
        label: 'Lyrical Nocturne · Rose & Indigo',
        key: { h: 28, s: 66, l: 78 },
        washL: { h: 244, s: 72, l: 42 },
        washR: { h: 340, s: 74, l: 46 },
        rim: { h: 204, s: 76, l: 64 },
        house: 0.22, spot: 0.94, fadeSec: 4.5,
      },
      {
        label: 'Dramatic Development · Crimson Storm',
        key: { h: 20, s: 84, l: 70 },
        washL: { h: 350, s: 84, l: 42 },
        washR: { h: 232, s: 84, l: 38 },
        rim: { h: 28, s: 96, l: 62 },
        house: 0.20, spot: 1.32, fadeSec: 2.6,
      },
      {
        label: 'Apotheosis · Golden Triumph',
        key: { h: 42, s: 86, l: 78 },
        washL: { h: 36, s: 90, l: 52 },
        washR: { h: 18, s: 86, l: 48 },
        rim: { h: 48, s: 96, l: 72 },
        house: 0.56, spot: 1.38, fadeSec: 3.0,
      },
    ];
  }

  // Classical (Mozart / Haydn / Beethoven Major): Luminous Viennese Gilded Contrast!
  return [
    {
      label: 'Viennese Exposition · Ivory & Gold',
      key: { h: 40, s: 70, l: 78 },
      washL: { h: 36, s: 82, l: 48 },
      washR: { h: 210, s: 64, l: 44 },
      rim: { h: 44, s: 88, l: 68 },
      house: 0.36, spot: 1.00, fadeSec: 3.5,
    },
    {
      label: 'Cantabile Theme · Rose & Champagne',
      key: { h: 34, s: 64, l: 80 },
      washL: { h: 344, s: 64, l: 46 },
      washR: { h: 38, s: 76, l: 48 },
      rim: { h: 22, s: 80, l: 66 },
      house: 0.28, spot: 0.96, fadeSec: 4.2,
    },
    {
      label: 'Development · Cobalt & Amber Tension',
      key: { h: 214, s: 52, l: 78 },
      washL: { h: 228, s: 82, l: 40 },
      washR: { h: 28, s: 88, l: 46 },
      rim: { h: 198, s: 84, l: 64 },
      house: 0.22, spot: 1.24, fadeSec: 2.8,
    },
    {
      label: 'Grand Recapitulation · Gala Gold',
      key: { h: 42, s: 82, l: 80 },
      washL: { h: 38, s: 88, l: 52 },
      washR: { h: 28, s: 86, l: 50 },
      rim: { h: 46, s: 94, l: 74 },
      house: 0.54, spot: 1.32, fadeSec: 3.0,
    },
  ];
}

function makeZoneStates(act: ActPalette): FixtureState[] {
  return [
    { fixtureId: 'front-key', color: act.key, intensity: clamp(act.spot / 1.4, 0.35, 1.0) },
    { fixtureId: 'stage-wash-l', color: act.washL, intensity: 0.85 },
    { fixtureId: 'stage-wash-r', color: act.washR, intensity: 0.85 },
    { fixtureId: 'back-rim', color: act.rim, intensity: 0.90 },
    { fixtureId: 'house-chandeliers', color: act.key, intensity: act.house },
  ];
}

/**
 * Compile a genuine Plajah Lighting Director `LightShow` (`services/lightShowEngine.ts`) with
 * deliberate, movement- & section-aligned concert lighting cues for any Opus 8.4 score!
 */
export function buildOpusConcertLightShow(score: OpusScore, hallId: ConcertHallId): LightShow {
  const isMinor = /\bminor\b|\bmoll\b/i.test(`${score.keyName} ${score.title}`);
  const acts = buildActPalettesForWork(score.era, isMinor);
  const cues: Cue[] = [];

  const totalDur = Math.max(24, score.durationSec || 120);
  const movs = score.movements.length > 0
    ? score.movements
    : [{ index: 0, title: score.title, tempoMark: 'Moderato', bpm: 96, at: 0, end: totalDur, rigs: [] }];

  let cueIdx = 0;
  for (let m = 0; m < movs.length; m++) {
    const mov = movs[m];
    const mStart = Math.max(0, mov.at);
    const mEnd = Math.max(mStart + 12, mov.end || totalDur);
    const mDur = mEnd - mStart;

    // Create 3–5 deliberate lighting cues inside each movement so dramatic color & focus shifts
    // visibly unfold across exposition, lyrical theme, development, soloist isolation & finale!
    const innerSteps = mDur > 140 ? 5 : mDur > 75 ? 4 : 3;
    for (let s = 0; s < innerSteps; s++) {
      const frac = s / innerSteps;
      const t = mStart + mDur * frac;
      const act = acts[(m + s) % acts.length];
      cues.push({
        id: `opus-cue-${cueIdx++}`,
        time: Number(t.toFixed(2)),
        fadeDuration: s === 0 && m === 0 ? 1.5 : act.fadeSec,
        transition: s === 2 ? 'EASE_IN' : 'EASE',
        section: mov.title,
        label: `${mov.title ? `${mov.title.split('—')[0].trim()} · ` : ''}${act.label}`,
        states: makeZoneStates(act),
        aiGenerated: true,
      });
    }
  }

  // Final radiant cadence swell near the end of the piece
  const finaleAct = acts[acts.length - 1];
  if (totalDur > 20) {
    cues.push({
      id: `opus-cue-finale`,
      time: Number(Math.max(4, totalDur - Math.min(12, totalDur * 0.12)).toFixed(2)),
      fadeDuration: 3.8,
      transition: 'EASE_OUT',
      section: 'Finale',
      label: `Finale · ${finaleAct.label}`,
      states: makeZoneStates({ ...finaleAct, house: Math.min(0.68, finaleAct.house + 0.14), spot: 1.38 }),
      aiGenerated: true,
    });
  }

  return {
    id: `opus-ld-${score.id}-${hallId}`,
    name: `${score.composer} — ${score.title} (${hallId})`,
    trackId: score.id,
    fixtures: [],
    groups: [],
    scenes: [],
    cues,
    bpm: movs[0]?.bpm ?? 96,
    masterIntensity: 1.0,
    masterSpeed: 1.0,
    partyMode: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

const ERA_TINT: Record<OpusEra, [number, number, number]> = {
  Renaissance: [252, 202, 134],
  Baroque: [255, 206, 126],
  Classical: [255, 224, 168],
  Romantic: [242, 162, 114],
  Impressionist: [164, 198, 242],
};

const FAMILY_ACCENT: Record<string, [number, number, number]> = {
  Strings: [255, 204, 132],
  Brass: [255, 178, 76],
  Woodwinds: [176, 226, 204],
  Keyboard: [250, 226, 178],
  Plucked: [224, 192, 248],
  Percussion: [248, 118, 76],
  Chorus: [236, 172, 218],
};

/**
 * Evaluate the live Concert Lighting Director cue (using Plajah's `evaluateShow` when a song
 * `LightShow` is loaded, blended gracefully with venue acoustics, soloist accent & live musical energy!).
 */
export function computeConcertLightingCue(inp: ConcertLightingInput): ConcertLightingCue {
  const hall = CONCERT_HALLS[inp.hallId] ?? CONCERT_HALLS['orchestra-hall-detroit'];
  const e = clamp(inp.energy, 0, 1);
  const breathe = 0.5 + 0.5 * Math.sin(inp.timeSec * 0.42);

  if (inp.applauding) {
    const rgb = mixRgb(hall.baseAmbientRgb, [255, 214, 146], 0.55);
    const washRgb = mixRgb(hall.accentWashRgb, [255, 196, 112], 0.48);
    return {
      rgb,
      hex: rgbToHex(rgb),
      washRgb,
      washHex: rgbToHex(washRgb),
      washLeftRgb: mixRgb(washRgb, [255, 212, 136], 0.45),
      washRightRgb: mixRgb(washRgb, [255, 188, 124], 0.45),
      rimRgb: [255, 224, 164],
      spotIntensity: 1.25,
      houseIntensity: 0.92,
      cueLabel: 'House Applause · Gala Bloom',
      kelvin: 2850,
      brightness: 0.88,
      moodLabel: 'House Applause Glow',
    };
  }

  const fam = inp.focusRig ? OPUS_RIGS[inp.focusRig]?.section : undefined;
  const famRgb = fam && FAMILY_ACCENT[fam] ? FAMILY_ACCENT[fam] : hall.accentWashRgb;

  // Evaluate Plajah Lighting Director Cue List if available!
  if (inp.lightShow && inp.lightShow.cues.length > 0) {
    const tEval = Math.max(0, inp.scoreTimeSec ?? inp.timeSec);
    const states = evaluateShow(inp.lightShow, tEval);
    const fk = states.get('front-key');
    const wl = states.get('stage-wash-l');
    const wr = states.get('stage-wash-r');
    const rm = states.get('back-rim');
    const hs = states.get('house-chandeliers');

    // Find current active cue label
    let activeCue = inp.lightShow.cues[0];
    for (const c of inp.lightShow.cues) {
      if (c.time <= tEval + 0.05) activeCue = c;
    }

    const keyBase = fk ? ldColorToRgb(fk.color) : hall.baseAmbientRgb;
    const washLeftRgb = wl ? ldColorToRgb(wl.color) : hall.accentWashRgb;
    const washRightRgb = wr ? ldColorToRgb(wr.color) : famRgb;
    const rimRgb = rm ? ldColorToRgb(rm.color) : [255, 216, 148] as [number, number, number];

    const primaryRgb = mixRgb(keyBase, famRgb, 0.14 + e * 0.18);
    const washRgb = mixRgb(washLeftRgb, washRightRgb, 0.5);
    const spotIntensity = clamp((fk?.intensity ?? 0.78) * 1.28 + e * 0.34, 0.55, 1.48);
    const houseIntensity = inp.playing
      ? clamp((hs?.intensity ?? 0.30) + e * 0.18, 0.14, 0.82)
      : 0.58;
    const brightness = inp.playing
      ? clamp(0.24 + (fk?.intensity ?? 0.6) * 0.34 + e * 0.34 + breathe * 0.03, 0.20, 0.92)
      : 0.48;
    const kelvin = Math.round(clamp(
      hall.baseKelvin + (primaryRgb[2] - primaryRgb[0]) * 6.5 + (e - 0.35) * 320,
      2100,
      5400,
    ));

    return {
      rgb: primaryRgb,
      hex: rgbToHex(primaryRgb),
      washRgb,
      washHex: rgbToHex(washRgb),
      washLeftRgb,
      washRightRgb,
      rimRgb,
      spotIntensity,
      houseIntensity,
      cueLabel: activeCue?.label || `${hall.shortName} · Directed`,
      kelvin,
      brightness,
      moodLabel: activeCue?.label || `${fam ?? inp.era} Focus`,
    };
  }

  // Fallback reactive lighting when no LightShow cue stack is passed
  const eraRgb = ERA_TINT[inp.era] ?? ERA_TINT.Classical;
  const baseMix = mixRgb(hall.baseAmbientRgb, eraRgb, 0.28);
  const primaryRgb = mixRgb(baseMix, famRgb, 0.18 + e * 0.26);
  const washRgb = mixRgb(hall.accentWashRgb, famRgb, 0.32 + breathe * 0.14);
  const washLeftRgb = mixRgb(hall.accentWashRgb, eraRgb, 0.42);
  const washRightRgb = mixRgb(famRgb, hall.baseAmbientRgb, 0.32);
  const rimRgb = mixRgb(primaryRgb, [255, 224, 168], 0.35);

  const brightness = inp.playing
    ? clamp(0.24 + e * 0.58 + breathe * 0.04, 0.20, 0.88)
    : 0.46;
  const kelvinOffset = (inp.era === 'Impressionist' ? 420 : inp.era === 'Romantic' ? -220 : 0) + (e - 0.35) * 380;
  const kelvin = Math.round(clamp(hall.baseKelvin + kelvinOffset, 2100, 5200));

  const moodLabel = !inp.playing
    ? `${hall.shortName} · Pre-Concert`
    : e > 0.68
      ? `Tutti Swell · ${fam ?? 'Orchestra'}`
      : e < 0.28
        ? `Adagio Glow · ${fam ?? inp.era}`
        : `${fam ?? inp.era} Focus`;

  return {
    rgb: primaryRgb,
    hex: rgbToHex(primaryRgb),
    washRgb,
    washHex: rgbToHex(washRgb),
    washLeftRgb,
    washRightRgb,
    rimRgb,
    spotIntensity: 0.85 + e * 0.45,
    houseIntensity: inp.playing ? 0.32 + e * 0.20 : 0.54,
    cueLabel: moodLabel,
    kelvin,
    brightness,
    moodLabel,
  };
}

export interface SmartLightSyncStatus {
  enabled: boolean;
  hubReachable: boolean;
  hubLightCount: number;
  directLightCount: number;
  lastCue: ConcertLightingCue | null;
  summary: string;
}

const SYNC_PREF_KEY = 'plajah.opus.smartLightSync';

/**
 * Live bridge connecting Opus 8.4 Concert Lighting Director to Plajah's Smart Home Platform
 * (`plajahHubClient` Matter/Hue Hub + `smartLightingService` Hue/Nanoleaf/Govee/Razer + `ldSyncBus` + BroadcastChannel).
 */
export class OpusSmartLightingBridge {
  private _enabled = false;
  private hubReachable = false;
  private hubLightIds: string[] = [];
  private directLightCount = 0;
  private lastDirectPushMs = 0;
  private lastHubPushMs = 0;
  private lastHubBrightness = -1;
  private lastHubKelvin = -1;
  private lastCue: ConcertLightingCue | null = null;
  private channel: BroadcastChannel | null = null;
  private screenChannel: BroadcastChannel | null = null;
  private probeInFlight = false;
  private lastProbeMs = 0;
  private onStatus?: (s: SmartLightSyncStatus) => void;

  constructor(opts: { onStatus?: (s: SmartLightSyncStatus) => void } = {}) {
    this.onStatus = opts.onStatus;
    try {
      this._enabled = localStorage.getItem(SYNC_PREF_KEY) === '1';
    } catch {
      this._enabled = false;
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel('plajah-home-lights');
        this.screenChannel = new BroadcastChannel('plajah-ld-screen-sync');
      } catch {
        this.channel = null;
        this.screenChannel = null;
      }
    }
    if (this._enabled) {
      void this.probeDevices();
    }
  }

  get enabled(): boolean {
    return this._enabled;
  }

  setEnabled(on: boolean): void {
    this._enabled = on;
    try {
      localStorage.setItem(SYNC_PREF_KEY, on ? '1' : '0');
    } catch { /* ignore */ }
    if (on) {
      void this.probeDevices();
    }
    this.emitStatus();
  }

  toggle(): boolean {
    this.setEnabled(!this._enabled);
    return this._enabled;
  }

  getStatus(): SmartLightSyncStatus {
    const total = this.hubLightIds.length + this.directLightCount;
    const summary = !this._enabled
      ? 'Smart Lights: Off'
      : total > 0
        ? `Plajah Home · ${total} ${total === 1 ? 'light' : 'lights'} synced`
        : 'Plajah Home · Ambient Bus Ready';
    return {
      enabled: this._enabled,
      hubReachable: this.hubReachable,
      hubLightCount: this.hubLightIds.length,
      directLightCount: this.directLightCount,
      lastCue: this.lastCue,
      summary,
    };
  }

  private emitStatus(): void {
    this.onStatus?.(this.getStatus());
  }

  /** Quietly discover connected lights on Plajah Home Hub (Matter/Hue) & smartLightingService. */
  async probeDevices(): Promise<void> {
    if (this.probeInFlight) return;
    this.probeInFlight = true;
    this.lastProbeMs = Date.now();
    try {
      try {
        const mod = await import('../smartLightingService');
        const active = mod.smartLightingService.lights.filter((l) => l.on);
        this.directLightCount = active.length;
      } catch {
        this.directLightCount = 0;
      }

      try {
        const hub = await import('../home/plajahHubClient');
        const ping = await hub.pingHub();
        if (ping) {
          const st = await hub.getHubState();
          this.hubReachable = true;
          this.hubLightIds = st.devices
            .filter((d) => d.kind === 'light' && d.online && d.state.on !== false)
            .map((d) => d.id);
        } else {
          this.hubReachable = false;
          this.hubLightIds = [];
        }
      } catch {
        this.hubReachable = false;
        this.hubLightIds = [];
      }
    } finally {
      this.probeInFlight = false;
      this.emitStatus();
    }
  }

  /** Push the live Lighting Director cue out to Plajah Smart Home, Screen-as-Fixture & ambient bus! */
  pushCue(cue: ConcertLightingCue, meta: { hallId: ConcertHallId; focusRig: OpusRigId | null; energy: number }): void {
    this.lastCue = cue;
    const now = Date.now();

    if (!this._enabled) return;

    if (now - this.lastProbeMs > 45_000) {
      void this.probeDevices();
    }

    // 1. Fast Ambient Bus, Plajah LD Screen-as-Fixture & Direct Smart Lighting Service (~4 Hz max)
    if (now - this.lastDirectPushMs >= 240) {
      this.lastDirectPushMs = now;
      const payload = {
        source: 'opus-8.4',
        at: now,
        rgb: cue.rgb,
        hex: cue.hex,
        washRgb: cue.washRgb,
        washHex: cue.washHex,
        washLeftHex: rgbToHex(cue.washLeftRgb),
        washRightHex: rgbToHex(cue.washRightRgb),
        cueLabel: cue.cueLabel,
        kelvin: cue.kelvin,
        brightness: Math.round(cue.brightness * 100),
        moodLabel: cue.moodLabel,
        hallId: meta.hallId,
        focusRig: meta.focusRig,
        energy: meta.energy,
      };
      try {
        this.channel?.postMessage({ type: 'opus-lighting-cue', payload });
        this.screenChannel?.postMessage({
          type: 'LD_SCREEN_SYNC',
          background: `radial-gradient(circle at 25% 35%, ${rgbToHex(cue.washLeftRgb)}, ${rgbToHex(cue.washRightRgb)} 70%, ${cue.hex})`,
          intensity: cue.brightness,
          strobe: 0,
          timestamp: now,
        });
      } catch { /* ignore */ }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('plajah:opus-lighting-sync', { detail: payload }));
      }
      if (this.directLightCount > 0) {
        void import('../smartLightingService')
          .then((mod) => mod.smartLightingService.pushCrowdColor(cue.rgb, cue.brightness))
          .catch(() => {});
      }
    }

    // 2. Plajah Home Hub (Matter & local Hue Bridge, ~1.25 Hz max & only on meaningful delta!)
    if (this.hubReachable && this.hubLightIds.length > 0 && now - this.lastHubPushMs >= 800) {
      const briPct = Math.round(cue.brightness * 100);
      const briChanged = Math.abs(briPct - this.lastHubBrightness) >= 4;
      const kChanged = Math.abs(cue.kelvin - this.lastHubKelvin) >= 140;
      if (briChanged || kChanged) {
        this.lastHubPushMs = now;
        this.lastHubBrightness = briPct;
        this.lastHubKelvin = cue.kelvin;
        void import('../home/plajahHubClient').then((hub) => {
          for (const id of this.hubLightIds) {
            if (briChanged) void hub.sendHubCommand(id, 'brightness', briPct).catch(() => {});
            if (kChanged) void hub.sendHubCommand(id, 'colorTemp', cue.kelvin).catch(() => {});
          }
        }).catch(() => {});
      }
    }
  }

  dispose(): void {
    try {
      this.channel?.close();
      this.screenChannel?.close();
    } catch { /* ignore */ }
    this.channel = null;
    this.screenChannel = null;
  }
}
