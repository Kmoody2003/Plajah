/**
 * cockpitInfotainment.ts — Era- & class-authentic code-modeled car interiors + live 3D instrument cluster
 * + working GPS Navigation & Touchscreen Infotainment connected to Plajah Music (27 real tracks),
 * Chora Radio (services/onair virtual DJs, Vyra, techno/synth, profile favorites), and Media controls.
 *
 * Styles:
 *   - 'classic'    : warm walnut/mahogany dash, cream/chrome round analog dials, brushed 3-spoke wood-rim wheel,
 *                    vintage toggle switches + amber phosphor retro-modern Plajah Hi-Fi / nav deck.
 *   - 'luxury'     : quilted cognac/cream saddle leather, burled walnut & satin brass trim, plush bolsters,
 *                    champagne ambient contour LED lighting, panoramic glass OLED executive cockpit.
 *   - 'motorsport' : matte Alcantara & exposed carbon fiber, MoTeC telemetry bar with live shift LEDs,
 *                    lap delta & throttle/brake bars, compact co-driver nav + race radio deck.
 *   - 'digital'    : sleek modern curved dual-screen cockpit, floating center glass tablet, Alcantara/carbon
 *                    fascia, customizable accent ambient contour LEDs.
 */
import * as THREE from 'three';

export type CockpitStyle = 'classic' | 'luxury' | 'motorsport' | 'digital';
export type InfotainmentTab = 'nav' | 'music' | 'media' | 'car';

export interface CockpitTheme {
  style: CockpitStyle;
  label: string;
  dashTop: number;
  fascia: number;
  lowerTrim: number;
  console: number;
  seatBase: number;
  seatInsert: number;
  doorCard: number;
  headliner: number;
  metal: number;
  wood: number | null;
  accent: number;
  ambientDefault: number;
  leatherRough: number;
  wheelRim: number;
  wheelSpoke: number;
  screenAspect: [number, number];
  screenOffsetY: number;
  clusterSize: [number, number];
  plush: boolean;
  /** Ambient contour LED strip intensity (luxury & digital shine subtly). */
  ambientIntensity: number;
}

const CLASSIC_IDS = new Set(['continental', 'legacy_gtr', 'ironhide', 'transam_19']);
const LUXURY_IDS = new Set([
  'aureon_seraph', 'aureon_luxury_suv', 'aureon_prestige', 'aureon_lx750',
  'aurelia_monarch', 'vanguard_pinnacle', 'vanguard_sovereign_xl',
  'zephyr_majestic_ev', 'zephyr_titan_ev', 'velox_estate', 'kestrel_vantage',
  'kestrel_defender', 'vanguard_crest', 'titan_colossus', 'aurelia_grand_voyager',
]);
const MOTORSPORT_IDS = new Set([
  'apex_tcr', 'stratos_wrc', 'terracorsa', 'dunerunner', 'badlands', 'solstice_r',
  'vesper_51', 'vortex_f27', 'vortex_gt42', 'apex_sw08', 'kinetix_r33', 'kronos_88', 'vortex_wrc05',
]);

export function cockpitStyleOf(id: string, archetype?: string): CockpitStyle {
  if (CLASSIC_IDS.has(id) || archetype === 'classic') return 'classic';
  if (LUXURY_IDS.has(id)) return 'luxury';
  if (MOTORSPORT_IDS.has(id) || archetype === 'track' || archetype === 'rally' || archetype === 'buggy') return 'motorsport';
  return 'digital';
}

/** Per-model bespoke interior overrides so EVERY car model has its own unique cabin palette, trim, wood, wheel & ambient signature. */
const CAR_INTERIOR_PROFILES: Record<string, Partial<CockpitTheme>> = {
  sovereign:            { label: 'Sovereign Copper Digital', dashTop: 0x16171b, fascia: 0x1c1d22, seatBase: 0x1b1c20, seatInsert: 0x2a2420, accent: 0xff6b2b, ambientDefault: 0xff6b2b, screenAspect: [0.31, 0.175], clusterSize: [0.42, 0.13] },
  kestrel:              { label: 'Kestrel GT-R Digital',     dashTop: 0x16171b, fascia: 0x1c1d22, seatBase: 0x1b1c20, seatInsert: 0x2a2420, accent: 0xff6b2b, ambientDefault: 0xff6b2b, screenAspect: [0.31, 0.175], clusterSize: [0.42, 0.13] },
  continental:          { label: 'Continental 67 Walnut',    dashTop: 0x1d1612, fascia: 0x623518, seatBase: 0x3b2418, seatInsert: 0x523322, wood: 0x703d1a, metal: 0xd8dce2, accent: 0xffb347, ambientDefault: 0xffa64d, wheelRim: 0x733f1b, wheelSpoke: 0xd4d8de, headliner: 0xaba292 },
  legacy_gtr:           { label: 'Legacy 75 Brushed Alloy',  dashTop: 0x191a1d, fascia: 0x8f969e, seatBase: 0x202226, seatInsert: 0x2e3138, wood: null, metal: 0xd6dbe2, accent: 0xe86c1c, ambientDefault: 0xff8533, wheelRim: 0x1b1c20, wheelSpoke: 0xc8ced6, headliner: 0x6c7076, plush: false, screenAspect: [0.19, 0.115] },
  ironhide:             { label: 'Ironhide 440 Oxblood',     dashTop: 0x181516, fascia: 0x454950, seatBase: 0x4a1a1f, seatInsert: 0x5e2329, doorCard: 0x361418, wood: null, metal: 0xd0d4da, accent: 0xef4444, ambientDefault: 0xe63946, wheelRim: 0x231a1a, wheelSpoke: 0xcbd0d8, headliner: 0x7d7a76 },
  aurelia:              { label: 'Zephyr Apex Carbon',       dashTop: 0x111317, fascia: 0x161920, seatBase: 0x151922, seatInsert: 0x1f2838, accent: 0x38bdf8, ambientDefault: 0x38bdf8, screenAspect: [0.33, 0.18], clusterSize: [0.40, 0.125] },
  veloce:               { label: 'Veloce Spyder Cuoio',      dashTop: 0x1c1714, fascia: 0x787d86, seatBase: 0x8c5228, seatInsert: 0xa66636, doorCard: 0x6e3f1e, metal: 0xc8ced6, accent: 0xff3232, ambientDefault: 0xff3b30, wheelRim: 0x2a1d14, wheelSpoke: 0xc4cad2, headliner: 0x262422 },
  voltstrike:           { label: 'Voltstrike Glacier EV',    dashTop: 0xd2d8e0, fascia: 0x9b8064, lowerTrim: 0xc2c8d0, console: 0xc6ccd4, seatBase: 0xd8dde4, seatInsert: 0xe8ecf2, doorCard: 0xc8ced6, headliner: 0xe2e6ec, metal: 0xb8c0cc, accent: 0x00e5ff, ambientDefault: 0x00e5ff, wheelRim: 0x2b313a, wheelSpoke: 0xc8d0dc, screenAspect: [0.34, 0.19], clusterSize: [0.44, 0.135] },
  solstice:             { label: 'Solstice Indigo Bronze',   dashTop: 0x1b2030, fascia: 0x2a3147, seatBase: 0x2a3044, seatInsert: 0x373f58, doorCard: 0x23293a, metal: 0xb89668, accent: 0x818cf8, ambientDefault: 0x818cf8, screenAspect: [0.33, 0.185], clusterSize: [0.44, 0.13] },
  solstice_r:           { label: 'Aero R Teal Carbon',       dashTop: 0x101417, fascia: 0x14181d, seatBase: 0x14181c, seatInsert: 0x1c282a, accent: 0x00f5d4, ambientDefault: 0x00f5d4, screenAspect: [0.22, 0.135], clusterSize: [0.36, 0.12] },
  helios:               { label: 'Helios X1 Hyper OLED',     dashTop: 0x0e1116, fascia: 0x161c24, seatBase: 0x141921, seatInsert: 0x222c3a, metal: 0xd8e2ec, accent: 0x00f5d4, ambientDefault: 0x00f5d4, screenAspect: [0.35, 0.185], clusterSize: [0.46, 0.135] },
  kuronuma:             { label: 'Kuronuma Night Neon',      dashTop: 0x14121a, fascia: 0x1b1724, seatBase: 0x1c1824, seatInsert: 0x2b2238, doorCard: 0x191522, accent: 0xd946ef, ambientDefault: 0xd946ef, screenAspect: [0.30, 0.175], clusterSize: [0.41, 0.13] },
  sidewinder:           { label: 'Sidewinder Apex Yellow',   dashTop: 0x161618, fascia: 0x1d1d21, seatBase: 0x1a1a1d, seatInsert: 0x2a2822, accent: 0xfacc15, ambientDefault: 0xfacc15, screenAspect: [0.28, 0.165], clusterSize: [0.40, 0.125] },
  corsair:              { label: 'Corsair Navy Crimson',     dashTop: 0x111826, fascia: 0x2b3340, seatBase: 0x162236, seatInsert: 0x1f2f4a, doorCard: 0x141d2e, metal: 0xc2c8d2, accent: 0xe11d48, ambientDefault: 0xe11d48, screenAspect: [0.29, 0.165], clusterSize: [0.40, 0.13] },
  apex_tcr:             { label: 'TCR Spec-2 FIA Carbon',    dashTop: 0x121214, fascia: 0x161619, seatBase: 0x141416, seatInsert: 0x281e1f, accent: 0xef4444, ambientDefault: 0xef4444, screenAspect: [0.20, 0.125], clusterSize: [0.33, 0.115] },
  zephyr_emotion:       { label: 'E-Motion Nordic Ash',      dashTop: 0x2a2f36, fascia: 0x8f8272, seatBase: 0xbac0c8, seatInsert: 0xcfd4dc, doorCard: 0x8e959f, headliner: 0xd4d8de, wood: 0x8f8272, accent: 0x60a5fa, ambientDefault: 0x60a5fa, screenAspect: [0.34, 0.185], clusterSize: [0.42, 0.13] },
  terracorsa:           { label: 'Terra Corsa Rally Amber',  dashTop: 0x1c1d21, fascia: 0x26282e, seatBase: 0x24262c, seatInsert: 0x3b3528, accent: 0xf59e0b, ambientDefault: 0xf59e0b, screenAspect: [0.23, 0.14], clusterSize: [0.35, 0.12] },
  stratos_wrc:          { label: 'Stratos WRC Navy',         dashTop: 0x141824, fascia: 0x1c2233, seatBase: 0x192030, seatInsert: 0x26324d, accent: 0xff3b30, ambientDefault: 0xff3b30, screenAspect: [0.21, 0.13], clusterSize: [0.34, 0.115] },
  vanguard:             { label: 'Vanguard Emerald GT',      dashTop: 0x141816, fascia: 0x1e2420, seatBase: 0x1b221e, seatInsert: 0x28352e, metal: 0xc4b898, accent: 0x10b981, ambientDefault: 0x10b981, screenAspect: [0.31, 0.175], clusterSize: [0.42, 0.13] },
  vesper_51:            { label: 'Vesper 51 LMH Carbon',     dashTop: 0x0f1412, fascia: 0x151c18, seatBase: 0x121815, seatInsert: 0x1a2a20, accent: 0x9be319, ambientDefault: 0x9be319, screenAspect: [0.20, 0.12], clusterSize: [0.32, 0.11] },
  vortex_f27:           { label: 'Vortex F1-27 Monocoque',   dashTop: 0x111518, fascia: 0x161c20, seatBase: 0x121619, seatInsert: 0x162b28, accent: 0x0c9a86, ambientDefault: 0x0c9a86, screenAspect: [0.18, 0.11], clusterSize: [0.30, 0.10] },
  vortex_gt42:          { label: 'Vortex 42 Trans-Am Cage',  dashTop: 0x111722, fascia: 0x192334, seatBase: 0x141b28, seatInsert: 0x243045, accent: 0xf09a18, ambientDefault: 0xf09a18, screenAspect: [0.22, 0.13], clusterSize: [0.35, 0.12] },
  apex_sw08:            { label: 'Apex 08 Speedway Carbon',  dashTop: 0x101622, fascia: 0x162033, seatBase: 0x121926, seatInsert: 0x1f2d47, accent: 0xf56614, ambientDefault: 0xf56614, screenAspect: [0.18, 0.11], clusterSize: [0.30, 0.10] },
  kinetix_r33:          { label: 'Kinetix 33 Carbon Gold',   dashTop: 0x141517, fascia: 0x1d1e22, seatBase: 0x18191c, seatInsert: 0x2e281d, accent: 0xc49532, ambientDefault: 0xc49532, screenAspect: [0.18, 0.11], clusterSize: [0.30, 0.10] },
  transam_19:           { label: 'Trans-Am 19 Oxblood Steel',dashTop: 0x1c1715, fascia: 0x3b2226, seatBase: 0x24181a, seatInsert: 0x3b1e23, wood: null, metal: 0xd8dce2, accent: 0xc94a38, ambientDefault: 0xffa64d, wheelRim: 0x1e1917, wheelSpoke: 0xd0d4da, headliner: 0x9b9284, plush: false, screenAspect: [0.18, 0.11] },
  kronos_88:            { label: 'Kronos 88 Group-B Cage',   dashTop: 0x161618, fascia: 0x212124, seatBase: 0x1c1a18, seatInsert: 0x382819, accent: 0xe88b1e, ambientDefault: 0xe88b1e, screenAspect: [0.20, 0.12], clusterSize: [0.34, 0.115] },
  vortex_wrc05:         { label: 'Vortex AWD-05 Rally Spec', dashTop: 0x12181e, fascia: 0x19232c, seatBase: 0x151e26, seatInsert: 0x1a3040, accent: 0x0ca6d8, ambientDefault: 0x0ca6d8, screenAspect: [0.21, 0.125], clusterSize: [0.34, 0.115] },
  aureon_seraph:        { label: 'Seraph Cream Walnut',      dashTop: 0x241c16, fascia: 0x4d311c, seatBase: 0xcab092, seatInsert: 0xdcc6aa, doorCard: 0x8f6b4e, headliner: 0xd8cfc2, metal: 0xc8aa74, wood: 0x54341d, accent: 0xf4cf84, ambientDefault: 0xffc978 },
  aureon_luxury_suv:    { label: 'Aureon Cognac Ebony',      dashTop: 0x1a1715, fascia: 0x2c231e, seatBase: 0x8f502a, seatInsert: 0xa66136, doorCard: 0x6b3b1e, headliner: 0xc8bfb2, metal: 0xcfa468, wood: 0x3b2a1e, accent: 0xffc270, ambientDefault: 0xffb85c },
  aureon_prestige:      { label: 'Prestige Truffle Rose',    dashTop: 0x211a18, fascia: 0x4a2920, seatBase: 0x5c463c, seatInsert: 0x73594c, doorCard: 0x45342d, headliner: 0xd2c4ba, metal: 0xd4a498, wood: 0x522a1f, accent: 0xf0b5a4, ambientDefault: 0xf2b8a8 },
  aureon_lx750:         { label: 'LX-750 Ivory Platinum',    dashTop: 0x26282e, fascia: 0x7d7468, seatBase: 0xd8d2c6, seatInsert: 0xe6e1d6, doorCard: 0xb2aba0, headliner: 0xe2ddd4, metal: 0xd8dce4, wood: 0x7d7468, accent: 0x93c5fd, ambientDefault: 0xc7e0ff },
  aurelia_monarch:      { label: 'Monarch Burgundy Walnut',  dashTop: 0x1c1416, fascia: 0x4f2c1a, seatBase: 0x591e27, seatInsert: 0x702833, doorCard: 0x45171e, headliner: 0xd8cfc4, metal: 0xcfb074, wood: 0x542f1c, accent: 0xf4cf84, ambientDefault: 0xf4cf84 },
  vanguard_pinnacle:    { label: 'Pinnacle Yacht Navy',      dashTop: 0x141a24, fascia: 0x5c3e24, seatBase: 0xcbc2b4, seatInsert: 0xdcd4c8, doorCard: 0x1e2838, headliner: 0xdfd8ce, metal: 0xd4c094, wood: 0x634328, accent: 0xe9cf92, ambientDefault: 0xe9cf92 },
  vanguard_sovereign_xl:{ label: 'Sovereign XL Saddle',      dashTop: 0x1e1915, fascia: 0x422b1a, seatBase: 0x966038, seatInsert: 0xae7244, doorCard: 0x6e4526, headliner: 0xd0c6b8, metal: 0xc8aa74, wood: 0x482f1c, accent: 0xffcf80, ambientDefault: 0xffc86b },
};

export function cockpitThemeFor(id: string, carAccent: number, archetype?: string): CockpitTheme {
  const style = cockpitStyleOf(id, archetype);
  const override = CAR_INTERIOR_PROFILES[id];
  let base: CockpitTheme;
  if (style === 'classic') {
    base = {
      style,
      label: 'Classic Analog',
      dashTop: 0x1c1714,
      fascia: 0x5c3318,      // warm oiled walnut fascia
      lowerTrim: 0x171412,
      console: 0x221b17,
      seatBase: 0x2e1f16,    // heritage saddle/espresso leather
      seatInsert: 0x422b1d,
      doorCard: 0x251a14,
      headliner: 0x9b9284,   // warm cream-grey woven cloth
      metal: 0xd4d8de,       // bright vintage chrome
      wood: 0x6b3b1a,
      accent: 0xffb347,      // warm tungsten amber
      ambientDefault: 0xffa64d,
      leatherRough: 0.62,
      wheelRim: 0x6e3d1a,    // wood-grain rim
      wheelSpoke: 0xd2d6dc,  // brushed slotted alloy
      screenAspect: [0.21, 0.125],
      screenOffsetY: -0.145,
      clusterSize: [0.38, 0.125],
      plush: true,
      ambientIntensity: 0.35,
    };
  } else if (style === 'luxury') {
    base = {
      style,
      label: 'Luxury Plush',
      dashTop: 0x251c17,
      fascia: 0x4d311c,      // burled walnut veneer
      lowerTrim: 0x5f4331,   // cognac leather lower dash
      console: 0x3b2619,
      seatBase: 0xcab092,    // plush cream-sand quilted leather
      seatInsert: 0xdcc6aa,
      doorCard: 0x8f6b4e,
      headliner: 0xd8cfc2,   // ivory Alcantara headliner
      metal: 0xc8aa74,       // satin champagne brass
      wood: 0x54341d,
      accent: 0xf4cf84,      // champagne gold
      ambientDefault: 0xffc978,
      leatherRough: 0.56,
      wheelRim: 0x462d1e,
      wheelSpoke: 0xc8aa74,
      screenAspect: [0.32, 0.17],
      screenOffsetY: -0.075,
      clusterSize: [0.40, 0.13],
      plush: true,
      ambientIntensity: 1.45,
    };
  } else if (style === 'motorsport') {
    base = {
      style,
      label: 'Motorsport Telemetry',
      dashTop: 0x16171a,     // anti-glare matte Alcantara
      fascia: 0x121316,      // dry carbon fiber
      lowerTrim: 0x0e0f11,
      console: 0x121316,
      seatBase: 0x18191d,
      seatInsert: 0x262930,
      doorCard: 0x141619,
      headliner: 0x1f2126,
      metal: 0xb2b8c2,
      wood: null,
      accent: carAccent || 0xff3b30,
      ambientDefault: carAccent || 0xff3b30,
      leatherRough: 0.92,
      wheelRim: 0x1b1c20,
      wheelSpoke: 0x202226,
      screenAspect: [0.21, 0.13],
      screenOffsetY: -0.105,
      clusterSize: [0.34, 0.115],
      plush: false,
      ambientIntensity: 0.55,
    };
  } else {
    // 'digital' — modern supercar / EV / GT glass cockpit
    base = {
      style,
      label: 'Modern Digital',
      dashTop: 0x191b20,
      fascia: 0x14161b,
      lowerTrim: 0x121317,
      console: 0x15171c,
      seatBase: 0x1e2026,
      seatInsert: 0x2a2e38,
      doorCard: 0x191b22,
      headliner: 0x24262e,
      metal: 0xaab2bf,
      wood: null,
      accent: carAccent || 0x00daf3,
      ambientDefault: carAccent || 0x00daf3,
      leatherRough: 0.72,
      wheelRim: 0x16181d,
      wheelSpoke: 0x8e96a4,
      screenAspect: [0.30, 0.175],
      screenOffsetY: -0.068,
      clusterSize: [0.42, 0.13],
      plush: false,
      ambientIntensity: 1.15,
    };
  }
  return override ? { ...base, ...override } : base;
}

// ---------------------------------------------------------------- live data interfaces

export interface InfotainmentNavState {
  routeName: string;
  /** Sampled world-space XZ polyline of the current circuit/road spline (or empty in free roam). */
  routePts: ReadonlyArray<{ x: number; z: number }>;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  rivals: ReadonlyArray<{ x: number; z: number }>;
  lapText?: string;
  posText?: string;
  closed?: boolean;
}

export interface InfotainmentMediaState {
  source: 'soundtrack' | 'chora-radio';
  playing: boolean;
  title: string;
  artist: string;
  subtitle: string;
  progress01: number;
  durationSec: number;
  currentSec: number;
  musicVol: number;
  engineVol: number;
  stationName: string;
  stationIdx: number;
  stationCount: number;
  trackIdx: number;
  trackCount: number;
  radioHostOn: boolean;
  accentHex: string;
}

export interface InfotainmentCarState {
  carName: string;
  rpm: number;
  redlineRpm: number;
  maxRpm: number;
  speedMph: number;
  maxMph: number;
  gear: number;
  throttle: number;
  brake: number;
  hp: number;
  drivetrain: string;
  isEv: boolean;
  headlightsOn: boolean;
}

export interface InfotainmentSnapshot {
  tab: InfotainmentTab;
  ambientHex: string;
  nav: InfotainmentNavState;
  media: InfotainmentMediaState;
  car: InfotainmentCarState;
}

export interface InfotainmentActions {
  setTab: (tab: InfotainmentTab) => void;
  togglePlay: () => void;
  prevTrack: () => void;
  nextTrack: () => void;
  cycleStation: (dir: 1 | -1) => void;
  toggleSource: () => void;
  setMusicVol: (v: number) => void;
  setEngineVol: (v: number) => void;
  setAmbientHex: (hex: string) => void;
  toggleHeadlights: () => void;
  toggleRadioBreaks: () => void;
  openReplay: () => void;
  openPhoto: () => void;
  openCustomStream: (url: string, name: string) => void;
  toggleXray?: () => void;
  cycleXrayCam?: () => void;
  close?: () => void;
}

const AMBIENT_SWATCHES = ['#00daf3', '#ff2d9a', '#ffd166', '#5ef2a8', '#ff6b2b', '#c77dff', '#f5e1be'];

function hexStr(n: number): string {
  return '#' + (n & 0xffffff).toString(16).padStart(6, '0');
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmtClockMMSS(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function computeNextTurn(nav: InfotainmentNavState): { label: string; distM: number; arrow: 'L' | 'R' | 'S' | 'SL' | 'SR' } {
  const pts = nav.routePts;
  if (!pts || pts.length < 6) return { label: 'FREE ROAM · CRUISE', distM: 0, arrow: 'S' };
  let bestI = 0, bestD = Infinity;
  const stride = pts.length > 200 ? Math.floor(pts.length / 180) : 1;
  for (let i = 0; i < pts.length; i += stride) {
    const dx = pts[i].x - nav.playerX, dz = pts[i].z - nav.playerZ;
    const d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; bestI = i; }
  }
  const n = pts.length;
  const step = Math.max(1, stride);
  const idx = (k: number) => (nav.closed !== false ? (k + n) % n : Math.min(n - 1, Math.max(0, k)));
  const p0 = pts[idx(bestI)], p1 = pts[idx(bestI + step * 3)];
  const h0 = Math.atan2(p1.x - p0.x, p1.z - p0.z);
  let accDist = 0;
  let prev = p0;
  for (let k = 1; k <= 14; k++) {
    const pa = pts[idx(bestI + step * k)];
    accDist += Math.hypot(pa.x - prev.x, pa.z - prev.z);
    prev = pa;
    if (accDist < 45) continue;
    const pb = pts[idx(bestI + step * (k + 3))];
    const h1 = Math.atan2(pb.x - pa.x, pb.z - pa.z);
    let dh = h1 - h0;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    if (Math.abs(dh) > 0.34) {
      const sharp = Math.abs(dh) > 0.85;
      // In world XZ with +Y up, positive atan2(dx, dz) delta = left turn
      const left = dh > 0;
      const arrow = left ? (sharp ? 'L' : 'SL') : (sharp ? 'R' : 'SR');
      const label = left ? (sharp ? 'SHARP LEFT' : 'BEAR LEFT') : (sharp ? 'SHARP RIGHT' : 'BEAR RIGHT');
      return { label, distM: Math.round(accDist / 5) * 5, arrow };
    }
    if (accDist > 280) break;
  }
  return { label: 'KEEP STRAIGHT', distM: Math.min(300, Math.round(accDist / 10) * 10 || 200), arrow: 'S' };
}

// ---------------------------------------------------------------- canvas renderers (shared by 3D screen & interactive HUD)

export function drawClusterCanvas(ctx: CanvasRenderingContext2D, W: number, H: number, theme: CockpitTheme, snap: InfotainmentSnapshot): void {
  const c = snap.car;
  const accent = snap.ambientHex || hexStr(theme.accent);
  ctx.clearRect(0, 0, W, H);

  if (theme.style === 'classic') {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#120d0a'); bg.addColorStop(1, '#080604');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Warm brushed walnut header strip
    ctx.fillStyle = '#4a2912'; ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = '#9aa0a8'; ctx.fillRect(0, 14, W, 3);
    const drawVintageDial = (cx: number, cy: number, r: number, val: number, max: number, step: number, red: number, unit: string) => {
      ctx.save(); ctx.translate(cx, cy);
      ctx.fillStyle = '#14110d'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d4d8de'; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = '#4a3d2f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r - 6, 0, Math.PI * 2); ctx.stroke();
      const a0 = Math.PI * 0.75, sp = Math.PI * 1.5;
      if (red < max) {
        ctx.strokeStyle = '#c82820'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(0, 0, r - 18, a0 + sp * (red / max), a0 + sp); ctx.stroke();
      }
      ctx.fillStyle = '#f3dfbe'; ctx.strokeStyle = '#f3dfbe';
      ctx.font = `600 ${Math.round(r * 0.17)}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let x = 0; x <= max + 0.01; x += step / 2) {
        const a = a0 + sp * (x / max), maj = Math.abs(x / step - Math.round(x / step)) < 1e-4;
        ctx.lineWidth = maj ? 3.5 : 1.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r - (maj ? 34 : 26)), Math.sin(a) * (r - (maj ? 34 : 26)));
        ctx.lineTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
        ctx.stroke();
        if (maj) ctx.fillText(String(Math.round(max > 1000 ? x / 1000 : x)), Math.cos(a) * (r - 52), Math.sin(a) * (r - 52));
      }
      ctx.fillStyle = '#d4b483'; ctx.font = `600 ${Math.round(r * 0.11)}px Georgia, serif`;
      ctx.fillText(unit, 0, r * 0.44);
      // Warm glowing analog needle
      const na = a0 + sp * Math.min(1.03, Math.max(0, val / max));
      ctx.strokeStyle = '#ff6a2b'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-Math.cos(na) * 18, -Math.sin(na) * 18); ctx.lineTo(Math.cos(na) * (r - 22), Math.sin(na) * (r - 22)); ctx.stroke();
      ctx.fillStyle = '#d8dce2'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    drawVintageDial(W * 0.25, H * 0.54, H * 0.40, c.rpm, c.maxRpm, 1000, c.redlineRpm, c.isEv ? 'kW x100' : 'RPM x1000');
    drawVintageDial(W * 0.75, H * 0.54, H * 0.40, c.speedMph, c.maxMph, 40, c.maxMph + 1, 'MPH');
    // Small vintage center gear + fuel/temp bar
    ctx.fillStyle = '#0e0b08'; roundRectPath(ctx, W * 0.44, H * 0.30, W * 0.12, H * 0.46, 12); ctx.fill();
    ctx.strokeStyle = '#a89f92'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffb85c'; ctx.font = '700 58px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear), W * 0.5, H * 0.50);
    ctx.fillStyle = '#d4b483'; ctx.font = '600 16px Georgia, serif';
    ctx.fillText(`${Math.round(c.speedMph)} MPH`, W * 0.5, H * 0.69);
    return;
  }

  if (theme.style === 'motorsport') {
    ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, W, H);
    // 12-LED shift bar across top
    const ledCount = 14, rpmT = Math.min(1, Math.max(0, c.rpm / Math.max(100, c.redlineRpm)));
    for (let i = 0; i < ledCount; i++) {
      const lit = rpmT >= (i + 0.5) / ledCount;
      const col = i < 6 ? '#2ee87c' : i < 10 ? '#ffd166' : '#ff3232';
      ctx.fillStyle = lit ? col : '#1d2028';
      const x = 44 + i * ((W - 88) / ledCount);
      roundRectPath(ctx, x, 14, (W - 88) / ledCount - 8, 22, 5); ctx.fill();
    }
    // Giant gear
    ctx.fillStyle = '#12151d'; roundRectPath(ctx, W * 0.40, 56, W * 0.20, H - 80, 16); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 140px Outfit, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear), W * 0.5, H * 0.56);
    // MPH left
    ctx.fillStyle = '#f2f5fa'; ctx.font = '800 84px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
    ctx.fillText(String(Math.round(c.speedMph)), 46, H * 0.54);
    ctx.fillStyle = accent; ctx.font = '700 22px Outfit, sans-serif'; ctx.fillText('MPH', 48, H * 0.77);
    // RPM right
    ctx.fillStyle = rpmT > 0.9 ? '#ff3b30' : '#f2f5fa'; ctx.font = '800 58px "JetBrains Mono", monospace'; ctx.textAlign = 'right';
    ctx.fillText(c.isEv ? `${Math.round(rpmT * 100)}%` : String(Math.round(c.rpm)), W - 46, H * 0.50);
    ctx.fillStyle = '#9aa4b4'; ctx.font = '700 20px Outfit, sans-serif'; ctx.fillText(c.isEv ? 'POWER' : 'RPM', W - 48, H * 0.67);
    // Throttle / Brake bars
    ctx.fillStyle = '#1a1e28'; ctx.fillRect(W - 290, H - 62, 240, 14);
    ctx.fillStyle = '#2ee87c'; ctx.fillRect(W - 290, H - 62, 240 * Math.max(0, Math.min(1, c.throttle)), 14);
    ctx.fillStyle = '#1a1e28'; ctx.fillRect(W - 290, H - 40, 240, 14);
    ctx.fillStyle = '#ff3b30'; ctx.fillRect(W - 290, H - 40, 240 * Math.max(0, Math.min(1, c.brake)), 14);
    return;
  }

  // 'luxury' or 'digital' panoramic glass cockpit
  const isLux = theme.style === 'luxury';
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, isLux ? '#100c09' : '#060911');
  bg.addColorStop(0.5, isLux ? '#17110d' : '#0c1220');
  bg.addColorStop(1, isLux ? '#0d0907' : '#05080f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // Subtle top ambient light line
  ctx.fillStyle = accent; ctx.globalAlpha = isLux ? 0.55 : 0.72;
  ctx.fillRect(0, 0, W, 4);
  ctx.globalAlpha = 1;

  const drawArcGauge = (cx: number, cy: number, r: number, val: number, max: number, label: string, mainText: string) => {
    const a0 = Math.PI * 0.78, sp = Math.PI * 1.44;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = isLux ? 10 : 14; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + sp); ctx.stroke();
    const t = Math.min(1, Math.max(0, val / Math.max(1, max)));
    ctx.strokeStyle = isLux ? '#f4cf84' : t > 0.88 && max > 1000 ? '#ff3b5c' : accent;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + sp * t); ctx.stroke();
    ctx.fillStyle = isLux ? '#f8efe0' : '#fff';
    ctx.font = `${isLux ? '500' : '800'} 54px ${isLux ? 'Georgia, serif' : 'Outfit, system-ui, sans-serif'}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cx, cy - 6);
    ctx.fillStyle = isLux ? '#cbb289' : '#90a2be'; ctx.font = '600 18px Outfit, sans-serif';
    ctx.fillText(label, cx, cy + 36);
  };
  drawArcGauge(W * 0.22, H * 0.54, 114, c.speedMph, c.maxMph, 'MPH', String(Math.round(c.speedMph)));
  drawArcGauge(W * 0.78, H * 0.54, 114, c.rpm, c.maxRpm, c.isEv ? 'kW POWER' : 'RPM', c.isEv ? `${Math.round(Math.min(100, (c.rpm / Math.max(1, c.redlineRpm)) * 100))}%` : `${(c.rpm / 1000).toFixed(1)}k`);

  // Center live card: gear + next turn + now playing ticker
  const turn = computeNextTurn(snap.nav);
  ctx.fillStyle = isLux ? 'rgba(244,207,132,0.08)' : 'rgba(255,255,255,0.05)';
  roundRectPath(ctx, W * 0.37, 26, W * 0.26, H - 52, 18); ctx.fill();
  ctx.strokeStyle = isLux ? 'rgba(244,207,132,0.35)' : 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = isLux ? '#f4cf84' : accent; ctx.font = '700 20px Outfit, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(turn.arrow === 'S' ? '↑ ' + turn.label : `${turn.arrow.startsWith('L') ? '↰' : '↱'} ${turn.distM}m`, W * 0.5, 62);
  ctx.fillStyle = '#fff'; ctx.font = `${isLux ? '500' : '800'} 76px ${isLux ? 'Georgia, serif' : 'Outfit, system-ui, sans-serif'}`;
  ctx.fillText(c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear), W * 0.5, H * 0.50);
  ctx.fillStyle = isLux ? '#d9c6a3' : '#9fb1c8'; ctx.font = '500 18px Outfit, sans-serif';
  const titleShort = (snap.media.title || 'Plajah Music').slice(0, 22);
  ctx.fillText(`${snap.media.playing ? '♫' : '❚❚'} ${titleShort}`, W * 0.5, H - 60);
  if (snap.nav.posText) {
    ctx.fillStyle = isLux ? '#f4cf84' : '#7ef3d5'; ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(`${snap.nav.posText}  ${snap.nav.lapText ?? ''}`, W * 0.5, H - 36);
  }
}

export function drawInfotainmentCanvas(ctx: CanvasRenderingContext2D, W: number, H: number, theme: CockpitTheme, snap: InfotainmentSnapshot): void {
  const accent = snap.ambientHex || hexStr(theme.accent);
  const isLux = theme.style === 'luxury';
  const isClassic = theme.style === 'classic';
  ctx.clearRect(0, 0, W, H);

  // Frame background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  if (isClassic) { bg.addColorStop(0, '#1a120b'); bg.addColorStop(1, '#0c0805'); }
  else if (isLux) { bg.addColorStop(0, '#14100d'); bg.addColorStop(1, '#090706'); }
  else { bg.addColorStop(0, '#0a0f1a'); bg.addColorStop(1, '#060910'); }
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  // Top status bar
  ctx.fillStyle = isClassic ? 'rgba(255,179,71,0.12)' : 'rgba(255,255,255,0.06)';
  ctx.fillRect(0, 0, W, 48);
  ctx.fillStyle = isClassic ? '#ffb85c' : isLux ? '#f4cf84' : accent;
  ctx.font = `700 18px ${isClassic || isLux ? 'Georgia, serif' : 'Outfit, system-ui, sans-serif'}`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(isClassic ? 'PLAJAH HI-FI · NAV' : isLux ? 'PLAJAH EXECUTIVE OS' : 'PLAJAH INFOTAINMENT OS', 22, 24);
  ctx.fillStyle = '#dce2ec'; ctx.font = '600 18px "JetBrains Mono", monospace'; ctx.textAlign = 'right';
  const d = new Date();
  ctx.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${Math.round(snap.car.speedMph)} MPH`, W - 22, 24);

  // Tab content area: y = 52 .. H - 72
  const cy0 = 58, ch = H - 134;
  if (snap.tab === 'nav') {
    const nav = snap.nav;
    // Map canvas
    ctx.save();
    roundRectPath(ctx, 18, cy0, W - 36, ch, 18); ctx.clip();
    ctx.fillStyle = isClassic ? '#16130f' : '#0b1422'; ctx.fillRect(18, cy0, W - 36, ch);
    // Subtle city grid lines rotating with heading
    const mx = W * 0.5, my = cy0 + ch * 0.56;
    const scale = 0.58; // pixels per metre
    const cosY = Math.cos(nav.playerYaw), sinY = Math.sin(nav.playerYaw);
    const proj = (wx: number, wz: number): [number, number] => {
      const dx = wx - nav.playerX, dz = wz - nav.playerZ;
      // Rotate so player's forward (+sinYaw, +cosYaw) points UP (-screenY)
      const fwd = dx * sinY + dz * cosY;
      const right = -dx * cosY + dz * sinY;
      return [mx + right * scale, my - fwd * scale];
    };
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
    for (let g = -600; g <= 600; g += 120) {
      const [ax, ay] = proj(Math.floor(nav.playerX / 120) * 120 + g, Math.floor(nav.playerZ / 120) * 120 - 700);
      const [bx, by] = proj(Math.floor(nav.playerX / 120) * 120 + g, Math.floor(nav.playerZ / 120) * 120 + 700);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      const [cx2, cy2] = proj(Math.floor(nav.playerX / 120) * 120 - 700, Math.floor(nav.playerZ / 120) * 120 + g);
      const [dx2, dy2] = proj(Math.floor(nav.playerX / 120) * 120 + 700, Math.floor(nav.playerZ / 120) * 120 + g);
      ctx.beginPath(); ctx.moveTo(cx2, cy2); ctx.lineTo(dx2, dy2); ctx.stroke();
    }
    // Route ribbon
    if (nav.routePts.length > 2) {
      const drawPoly = (stroke: string, lw: number) => {
        ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        nav.routePts.forEach((p, i) => {
          const [px, py] = proj(p.x, p.z);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        if (nav.closed !== false) ctx.closePath();
        ctx.stroke();
      };
      drawPoly('rgba(255,255,255,0.18)', 22);
      drawPoly(isClassic ? '#ffb347' : accent, 7);
    }
    // Nearby rivals
    for (const rv of nav.rivals) {
      const [rx, ry] = proj(rv.x, rv.z);
      ctx.fillStyle = '#ff4d6d'; ctx.beginPath(); ctx.arc(rx, ry, 7, 0, Math.PI * 2); ctx.fill();
    }
    // Player chevron
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(mx, my - 15); ctx.lineTo(mx + 11, my + 11); ctx.lineTo(mx, my + 5); ctx.lineTo(mx - 11, my + 11); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();

    // Next-turn banner pill
    const turn = computeNextTurn(nav);
    ctx.fillStyle = 'rgba(8,12,20,0.88)'; roundRectPath(ctx, 30, cy0 + 12, W - 60, 62, 14); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = accent; ctx.font = '800 32px Outfit, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(turn.arrow === 'S' ? '↑' : turn.arrow.startsWith('L') ? '↰' : '↱', 48, cy0 + 44);
    ctx.fillStyle = '#fff'; ctx.font = '700 22px Outfit, sans-serif';
    ctx.fillText(`${turn.label}${turn.distM > 0 ? ` · ${turn.distM}m` : ''}`, 92, cy0 + 36);
    ctx.fillStyle = '#9cb0c8'; ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText(`${nav.routeName.toUpperCase()}${nav.posText ? `  |  ${nav.posText}` : ''}${nav.lapText ? `  ${nav.lapText}` : ''}`, 92, cy0 + 58);
  } else if (snap.tab === 'music') {
    const m = snap.media;
    // Album art square with animated glow + EQ
    const artX = 36, artY = cy0 + 26, artS = 186;
    const g = ctx.createLinearGradient(artX, artY, artX + artS, artY + artS);
    g.addColorStop(0, accent); g.addColorStop(1, isClassic ? '#5a2d0c' : '#181028');
    ctx.fillStyle = g; roundRectPath(ctx, artX, artY, artS, artS, 18); ctx.fill();
    const bars = 9, tNow = performance.now() / 160;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < bars; i++) {
      const h = m.playing ? 18 + Math.abs(Math.sin(tNow + i * 0.85)) * 78 : 14;
      roundRectPath(ctx, artX + 24 + i * 16, artY + artS - 32 - h, 10, h, 4); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.font = '800 18px Outfit, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(m.source === 'soundtrack' ? 'PLAJAH MUSIC' : 'CHORA RADIO', artX + 22, artY + 34);

    // Track info
    ctx.fillStyle = '#fff'; ctx.font = `700 30px ${isLux || isClassic ? 'Georgia, serif' : 'Outfit, sans-serif'}`;
    ctx.fillText((m.title || 'Apex Soundtrack').slice(0, 26), 252, cy0 + 56);
    ctx.fillStyle = accent; ctx.font = '600 20px Outfit, sans-serif';
    ctx.fillText((m.artist || 'Plajah Chora').slice(0, 32), 252, cy0 + 92);
    ctx.fillStyle = '#9db0c7'; ctx.font = '500 16px "JetBrains Mono", monospace';
    ctx.fillText((m.subtitle || m.stationName).slice(0, 38), 252, cy0 + 122);
    ctx.fillStyle = '#dbe3ee'; ctx.font = '600 16px Outfit, sans-serif';
    ctx.fillText(m.source === 'soundtrack' ? `TRACK ${m.trackIdx + 1} / ${Math.max(1, m.trackCount)}` : `PRESET ${m.stationIdx + 1} / ${Math.max(1, m.stationCount)}`, 252, cy0 + 162);

    // Scrubber bar
    const bx = 252, bw = W - bx - 38, by = cy0 + 196;
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRectPath(ctx, bx, by, bw, 8, 4); ctx.fill();
    ctx.fillStyle = accent; roundRectPath(ctx, bx, by, bw * Math.max(0.02, Math.min(1, m.progress01)), 8, 4); ctx.fill();
    ctx.fillStyle = '#9fb1c8'; ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText(fmtClockMMSS(m.currentSec), bx, by + 24);
    ctx.textAlign = 'right'; ctx.fillText(fmtClockMMSS(m.durationSec), bx + bw, by + 24);

    // Transport pills visual
    ctx.textAlign = 'center';
    const labels = ['⏮ PREV', m.playing ? '❚❚ PAUSE' : '▶ PLAY', 'NEXT ⏭', m.source === 'soundtrack' ? 'CHORA FM' : 'SOUNDTRACK'];
    const pillW = (W - 96) / 4;
    labels.forEach((lb, i) => {
      const px = 36 + i * (pillW + 8), py = cy0 + ch - 76;
      ctx.fillStyle = i === 1 ? accent : 'rgba(255,255,255,0.10)';
      roundRectPath(ctx, px, py, pillW, 54, 14); ctx.fill();
      ctx.fillStyle = i === 1 ? '#090c12' : '#fff';
      ctx.font = '800 16px Outfit, sans-serif'; ctx.fillText(lb, px + pillW / 2, py + 28);
    });
  } else if (snap.tab === 'media') {
    ctx.textAlign = 'left';
    const cards: [string, string, string][] = [
      ['CHORA RADIO · LIVE DJ', snap.media.stationName || 'Plajah FM', 'Real virtual DJs & stations'],
      ['ON-AIR HOST BREAKS', snap.media.radioHostOn ? 'ENABLED' : 'MUTED', 'Festival & race callouts'],
      ['REPLAY THEATER', 'OPEN REPLAY', 'Broadcast multi-cam highlights'],
      ['PHOTO STUDIO', 'OPEN CAMERA', 'Free-cam shutter & lenses'],
    ];
    cards.forEach(([k, val, sub], i) => {
      const x = 32 + (i % 2) * ((W - 84) / 2 + 20);
      const y = cy0 + 22 + Math.floor(i / 2) * 142;
      const cw2 = (W - 84) / 2, ch2 = 122;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; roundRectPath(ctx, x, y, cw2, ch2, 16); ctx.fill();
      ctx.strokeStyle = i === 0 ? accent : 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = accent; ctx.font = '700 14px "JetBrains Mono", monospace'; ctx.fillText(k, x + 20, y + 30);
      ctx.fillStyle = '#fff'; ctx.font = '800 20px Outfit, sans-serif'; ctx.fillText(val.slice(0, 28), x + 20, y + 66);
      ctx.fillStyle = '#9cb0c8'; ctx.font = '500 15px Outfit, sans-serif'; ctx.fillText(sub, x + 20, y + 96);
    });
  } else {
    // 'car' tab: diagnostics + ambient lighting + theme info
    const c = snap.car;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff'; ctx.font = `700 28px ${isLux || isClassic ? 'Georgia, serif' : 'Outfit, sans-serif'}`;
    ctx.fillText(c.carName.slice(0, 30), 34, cy0 + 38);
    ctx.fillStyle = accent; ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(`${theme.label.toUpperCase()}  ·  ${c.drivetrain}  ·  ${c.hp} HP`, 34, cy0 + 68);
    const stats: [string, string][] = [
      ['SPEED', `${Math.round(c.speedMph)} MPH`],
      ['GEAR', c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : `G${c.gear}`],
      [c.isEv ? 'MOTOR' : 'ENGINE', c.isEv ? `${Math.round((c.rpm / Math.max(1, c.redlineRpm)) * 100)}%` : `${Math.round(c.rpm)} RPM`],
      ['HEADLIGHTS', c.headlightsOn ? 'ON' : 'AUTO/OFF'],
    ];
    stats.forEach(([k, v], i) => {
      const x = 34 + (i % 2) * ((W - 88) / 2 + 20), y = cy0 + 96 + Math.floor(i / 2) * 76;
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; roundRectPath(ctx, x, y, (W - 88) / 2, 62, 12); ctx.fill();
      ctx.fillStyle = '#9db0c7'; ctx.font = '700 13px "JetBrains Mono", monospace'; ctx.fillText(k, x + 18, y + 22);
      ctx.fillStyle = '#fff'; ctx.font = '800 22px Outfit, sans-serif'; ctx.fillText(v, x + 18, y + 46);
    });
    // Ambient strip swatches
    ctx.fillStyle = '#9db0c7'; ctx.font = '700 14px "JetBrains Mono", monospace'; ctx.fillText('CABIN AMBIENT LED', 34, cy0 + ch - 68);
    AMBIENT_SWATCHES.forEach((sw, i) => {
      ctx.fillStyle = sw; ctx.beginPath(); ctx.arc(54 + i * 52, cy0 + ch - 30, sw.toLowerCase() === snap.ambientHex.toLowerCase() ? 18 : 13, 0, Math.PI * 2); ctx.fill();
      if (sw.toLowerCase() === snap.ambientHex.toLowerCase()) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); }
    });
  }

  // Bottom navigation dock
  const tabs: [InfotainmentTab, string][] = [['nav', 'NAV'], ['music', 'MUSIC'], ['media', 'MEDIA'], ['car', 'CAR']];
  ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.fillRect(0, H - 64, W, 64);
  const tw = W / tabs.length;
  ctx.textAlign = 'center';
  tabs.forEach(([id, lbl], i) => {
    const active = snap.tab === id;
    if (active) {
      ctx.fillStyle = accent; ctx.fillRect(i * tw + 24, H - 62, tw - 48, 4);
    }
    ctx.fillStyle = active ? (isLux ? '#f4cf84' : '#fff') : '#8996ab';
    ctx.font = `${active ? '800' : '600'} 19px Outfit, sans-serif`;
    ctx.fillText(lbl, i * tw + tw / 2, H - 30);
  });
}

// ---------------------------------------------------------------- expandable interactive touchscreen overlay

export class InfotainmentOverlay {
  readonly root: HTMLDivElement;
  private open = false;
  private lastDrawMs = 0;
  private lastSnap: InfotainmentSnapshot | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private controlsEl: HTMLDivElement;
  private pill: HTMLButtonElement;
  private theme: CockpitTheme = cockpitThemeFor('sovereign', 0x00daf3);

  constructor(private actions: InfotainmentActions) {
    // Compact floating button when in-car / driving
    this.pill = document.createElement('button');
    this.pill.id = 'apexInfotainmentPill';
    this.pill.textContent = 'SCREEN [I]';
    this.pill.title = 'Open interactive car touchscreen (Nav · Plajah Music · Media · Car)';
    this.pill.style.cssText = 'position:fixed;right:20px;bottom:238px;z-index:48;display:none;padding:7px 13px;border-radius:999px;border:1px solid rgba(0,218,243,.65);background:rgba(9,13,22,.84);backdrop-filter:blur(10px);color:#fff;font:700 11px Outfit,sans-serif;letter-spacing:.14em;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.45)';
    this.pill.onclick = (e) => { e.stopPropagation(); this.toggle(); };
    document.body.appendChild(this.pill);

    this.root = document.createElement('div');
    this.root.id = 'apexInfotainment';
    this.root.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(760px,94vw);z-index:62;display:none;flex-direction:column;border-radius:20px;overflow:hidden;border:1px solid rgba(255,255,255,.22);background:rgba(8,12,20,.92);backdrop-filter:blur(18px);box-shadow:0 24px 64px rgba(0,0,0,.72);color:#fff;font-family:Outfit,Inter,sans-serif';

    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 14px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.1)';
    hdr.innerHTML = `<span id="infTitle" style="font:700 11px 'JetBrains Mono',monospace;letter-spacing:.16em;color:#00daf3">PLAJAH INFOTAINMENT TOUCHSCREEN</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '× CLOSE [I]';
    closeBtn.style.cssText = 'background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:4px 10px;font:700 10px Outfit,sans-serif;letter-spacing:.1em;cursor:pointer';
    closeBtn.onclick = () => this.setOpen(false);
    hdr.appendChild(closeBtn);
    this.root.appendChild(hdr);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 768;
    this.canvas.height = 480;
    this.canvas.style.cssText = 'display:block;width:100%;height:auto;cursor:pointer';
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.addEventListener('click', (e) => this.handleCanvasClick(e));
    this.root.appendChild(this.canvas);
    drawInfotainmentCanvas(this.ctx, 768, 480, this.theme, this.fallbackSnap());

    this.controlsEl = document.createElement('div');
    this.controlsEl.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;background:rgba(0,0,0,.55);border-top:1px solid rgba(255,255,255,.08)';
    this.root.appendChild(this.controlsEl);
    this.buildControls();

    document.body.appendChild(this.root);
  }

  private btn(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `padding:6px 12px;border-radius:999px;border:1px solid ${primary ? 'rgba(0,218,243,.85)' : 'rgba(255,255,255,.18)'};background:${primary ? 'rgba(0,218,243,.22)' : 'rgba(255,255,255,.08)'};color:#fff;font:700 11px Outfit,sans-serif;letter-spacing:.08em;cursor:pointer`;
    b.onclick = (e) => { e.stopPropagation(); onClick(); this.invalidate(); };
    return b;
  }

  private buildControls(): void {
    const c = this.controlsEl;
    c.innerHTML = '';
    c.appendChild(this.btn('NAV', () => this.actions.setTab('nav')));
    c.appendChild(this.btn('MUSIC', () => this.actions.setTab('music')));
    c.appendChild(this.btn('MEDIA', () => this.actions.setTab('media')));
    c.appendChild(this.btn('CAR', () => this.actions.setTab('car')));
    c.appendChild(this.btn('⏮', () => this.actions.prevTrack()));
    c.appendChild(this.btn('▶/❚❚', () => this.actions.togglePlay(), true));
    c.appendChild(this.btn('⏭', () => this.actions.nextTrack()));
    c.appendChild(this.btn('CHORA ⇄', () => this.actions.toggleSource()));
    c.appendChild(this.btn('STATION +', () => this.actions.cycleStation(1)));
    c.appendChild(this.btn('REPLAY', () => { this.setOpen(false); this.actions.openReplay(); }));
    c.appendChild(this.btn('PHOTO', () => { this.setOpen(false); this.actions.openPhoto(); }));
    if (this.actions.toggleXray) c.appendChild(this.btn('X-RAY [X]', () => { this.setOpen(false); this.actions.toggleXray!(); }));
    if (this.actions.cycleXrayCam) c.appendChild(this.btn('X-RAY CAM', () => { this.setOpen(false); this.actions.cycleXrayCam!(); }));
    c.appendChild(this.btn('LIGHTS', () => this.actions.toggleHeadlights()));
    c.appendChild(this.btn('DJ BREAKS', () => this.actions.toggleRadioBreaks()));
    // Custom stream input button
    c.appendChild(this.btn('+ STREAM', () => {
      const url = window.prompt('Enter an internet radio / audio stream URL (.mp3, .aac, stream):');
      if (url && /^https?:\/\//i.test(url.trim())) {
        const name = window.prompt('Preset name:') || 'Custom Stream';
        this.actions.openCustomStream(url.trim(), name.trim());
      }
    }));
    // Ambient LED swatches
    for (const sw of AMBIENT_SWATCHES) {
      const dot = document.createElement('button');
      dot.title = `Cabin ambient LED ${sw}`;
      dot.style.cssText = `width:18px;height:18px;border-radius:50%;border:1px solid rgba(255,255,255,.5);background:${sw};cursor:pointer;padding:0`;
      dot.onclick = (e) => { e.stopPropagation(); this.actions.setAmbientHex(sw); this.invalidate(); };
      c.appendChild(dot);
    }
  }

  private handleCanvasClick(e: MouseEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 768;
    const y = ((e.clientY - r.top) / r.height) * 480;
    // Bottom dock tabs
    if (y >= 416) {
      const tabs: InfotainmentTab[] = ['nav', 'music', 'media', 'car'];
      this.actions.setTab(tabs[Math.min(3, Math.floor((x / 768) * 4))]);
      return;
    }
    // Tab-specific touch hot zones
    if (this.lastTab === 'music' && y >= 318 && y <= 386) {
      const i = Math.floor(((x - 36) / (768 - 72)) * 4);
      if (i === 0) this.actions.prevTrack();
      else if (i === 1) this.actions.togglePlay();
      else if (i === 2) this.actions.nextTrack();
      else if (i === 3) this.actions.toggleSource();
    } else if (this.lastTab === 'media') {
      if (y < 220 && x < 384) this.actions.cycleStation(1);
      else if (y < 220 && x >= 384) this.actions.toggleRadioBreaks();
      else if (y >= 220 && x < 384) { this.setOpen(false); this.actions.openReplay(); }
      else { this.setOpen(false); this.actions.openPhoto(); }
    } else if (this.lastTab === 'car') {
      if (y >= 340) {
        const idx = Math.round((x - 54) / 52);
        if (idx >= 0 && idx < AMBIENT_SWATCHES.length) this.actions.setAmbientHex(AMBIENT_SWATCHES[idx]);
      } else if (y >= 230 && x >= 384) {
        this.actions.toggleHeadlights();
      }
    }
    this.invalidate();
  }

  private lastTab: InfotainmentTab = 'nav';
  private fallbackSnap(): InfotainmentSnapshot {
    const amb = '#' + (this.theme.ambientDefault & 0xffffff).toString(16).padStart(6, '0');
    return {
      tab: this.lastTab,
      ambientHex: amb,
      nav: { routeName: 'Ironport · Great Lakes', routePts: [], playerX: 0, playerZ: 0, playerYaw: 0, rivals: [] },
      media: {
        source: 'soundtrack', playing: false, title: 'Plajah Music', artist: 'Chora Collective',
        subtitle: 'Select NAV · MUSIC · MEDIA · CAR', progress01: 0, durationSec: 0, currentSec: 0,
        musicVol: 1, engineVol: 0.75, stationName: 'Plajah FM', stationIdx: 0, stationCount: 4,
        trackIdx: 0, trackCount: 27, radioHostOn: true, accentHex: amb,
      },
      car: {
        carName: 'Apex Vehicle', rpm: 900, redlineRpm: 7500, maxRpm: 9000,
        speedMph: 0, maxMph: 220, gear: 1, throttle: 0, brake: 0,
        hp: 760, drivetrain: 'RWD', isEv: false, headlightsOn: false,
      },
    };
  }

  invalidate(): void {
    this.lastDrawMs = 0;
    if (this.open) drawInfotainmentCanvas(this.ctx, 768, 480, this.theme, this.lastSnap ?? this.fallbackSnap());
  }
  isOpen(): boolean { return this.open; }
  setPillVisible(vis: boolean): void { this.pill.style.display = vis ? 'block' : 'none'; if (!vis && this.open) this.setOpen(false); }
  setTheme(t: CockpitTheme): void {
    this.theme = t;
    const ttl = this.root.querySelector('#infTitle') as HTMLElement | null;
    if (ttl) ttl.textContent = `PLAJAH OS · ${t.label.toUpperCase()}`;
    this.invalidate();
  }
  toggle(): void { this.setOpen(!this.open); }
  setOpen(on: boolean): void {
    this.open = on;
    this.root.style.display = on ? 'flex' : 'none';
    if (on) this.invalidate();
    else this.actions.close?.();
  }
  update(snap: InfotainmentSnapshot): void {
    this.lastSnap = snap;
    this.lastTab = snap.tab;
    if (!this.open) return;
    const now = performance.now();
    if (now - this.lastDrawMs < 80) return;
    this.lastDrawMs = now;
    drawInfotainmentCanvas(this.ctx, 768, 480, this.theme, snap);
  }
}
