// Vehicle models — make/model/config templates for the wrap designer, from our own sourced data.
//
// Honest scope (see docs/print/VEHICLE_TEMPLATES.md):
//   • Overall dimensions are copied, with a cited source per vehicle, from published spec sheets. A model is
//     `verified` only when the numbers came from the MANUFACTURER's own sheet and its overhangs + wheelbase add
//     up to the overall length. Dealer / aggregator numbers stay `estimated`.
//   • A value we had to estimate (overhang split, body width when only mirror width is published) is marked
//     `est` on that value. Nothing is given more decimals than its source.
//   • The side OUTLINES are always derived by us from those dimensions plus typical body proportions (nose,
//     hood height, windshield rake, rocker, arch size). They are never OEM drawings, and they say so.
//   • Commercial template libraries are copyrighted and licensed — nothing here is copied from one.
// Units are inches. Pure: no DOM, no Firebase.

import {
  buildVehicleWrap, DEFAULT_VEHICLE_MATERIAL, r4,
  type SurfaceId, type VehicleTemplateId, type WrapJob, type WrapMaterial, type WrapModelRef, type WrapSurface, type WrapZone,
} from './wrap';

// ── Model ────────────────────────────────────────────────────────────────────

export type TemplateTrust = WrapModelRef['trust'];

export interface DimSource {
  id: string;
  publisher: string;
  title: string;
  url: string;
  kind: 'oem' | 'dealer' | 'aggregator' | 'shop' | 'photo';
  modelYear?: number;
  accessed: string;
}

/** One number with where it came from. `est` = we estimated it; `src` = a DimSource id. */
export interface Sourced { in: number; src?: string; est?: true; note?: string }

export interface VehicleDims {
  lengthIn: Sourced;
  heightIn: Sourced;
  /** Body width excluding mirrors. */
  widthIn: Sourced;
  wheelbaseIn: Sourced;
  frontOverhangIn: Sourced;
  rearOverhangIn: Sourced;
  /** Pickups: front bumper to back of cab. */
  cabBackIn?: Sourced;
}

export interface VehicleConfig {
  /** e.g. '148″ WB · extended · high roof' */
  label: string;
  roof?: 'low' | 'medium' | 'high' | 'standard' | 'super-high';
  length?: 'regular' | 'long' | 'extended';
  bed?: string;
  drive?: '4x2' | '4x4';
}

export interface VehicleModelTemplate {
  id: string;
  make: string;
  model: string;
  /** Model years the cited dimensions are published for. */
  years: [number, number];
  /** Years the body generation spans (wider than `years`; dimensions may differ slightly outside them). */
  generationYears?: [number, number];
  body: 'cargo-van' | 'pickup' | 'car' | 'suv' | 'truck' | 'other';
  config: VehicleConfig;
  dims: VehicleDims;
  sources: DimSource[];
  /** Dimensions come from the manufacturer's own published spec sheet (outline may still be estimated). */
  verified: boolean;
  trust: TemplateTrust;
  /** Side outlines derived from dimensions (true) vs measured / traced (false). */
  outlineEstimated: boolean;
  /** Generic template the non-side surfaces (front, rear, hood, roof) and typical ranges come from. */
  baseTemplate: VehicleTemplateId;
  surfaces: WrapSurface[];
  notes: string[];
  /** Shop library: who measured it. */
  shop?: { name?: string; ownerUid?: string; measuredAt?: number };
}

export const modelLabel = (t: Pick<VehicleModelTemplate, 'make' | 'model' | 'config'>) => `${t.make} ${t.model} ${t.config.label}`;
export const yearLabel = (y: [number, number]) => y[0] === y[1] ? String(y[0]) : `${y[0]}–${y[1]}`;

export const TRUST_LABEL: Record<TemplateTrust, string> = {
  verified: 'Verified dims · estimated outline',
  estimated: 'Estimated',
  'shop-measured': 'Shop-measured',
  'photo-traced': 'Photo-traced',
};

/** Badge text for a template: the trust level, honest about the outline. */
export function trustBadge(t: Pick<VehicleModelTemplate, 'trust' | 'outlineEstimated'>): string {
  if (t.trust === 'verified') return t.outlineEstimated ? TRUST_LABEL.verified : 'Verified';
  return TRUST_LABEL[t.trust];
}

// ── Sources (accessed 2026-10-22) ────────────────────────────────────────────

const ACCESSED = '2026-10-22';
export const SOURCES: Record<string, DimSource> = {
  'ford-transit-2025': { id: 'ford-transit-2025', publisher: 'Ford Motor Company (media)', kind: 'oem', modelYear: 2025, accessed: ACCESSED,
    title: '2025 Ford Transit Technical Specifications — Exterior dimensions, Cargo Van',
    url: 'https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2025/specs/2025%20Ford%20Transit%20Technical%20Specifications.pdf' },
  'ford-f150-2026': { id: 'ford-f150-2026', publisher: 'Ford Motor Company (media)', kind: 'oem', modelYear: 2026, accessed: ACCESSED,
    title: '2026 Ford F-150 Technical Specifications — Exterior dimensions, SuperCrew',
    url: 'https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2026/specs/2026_Ford_F150_Specs.pdf' },
  'promaster-thibault-2025': { id: 'promaster-thibault-2025', publisher: 'Thibault Chrysler (dealer)', kind: 'dealer', modelYear: 2025, accessed: ACCESSED,
    title: 'Ram ProMaster 2500, 3500: Dimensions and Specs of the Cargo Van',
    url: 'https://blog.thibaultchrysler.com/en/ram-promaster-dimensions-and-specs/' },
  'sprinter-warwick-2024': { id: 'sprinter-warwick-2024', publisher: 'Mercedes-Benz of Warwick (dealer)', kind: 'dealer', modelYear: 2024, accessed: ACCESSED,
    title: '2024 Mercedes-Benz Sprinter Dimensions',
    url: 'https://www.mercedesbenzofwarwick.com/2024-mercedes-benz-sprinter-dimensions/' },
  'express-iseecars-2025': { id: 'express-iseecars-2025', publisher: 'iSeeCars (aggregator)', kind: 'aggregator', modelYear: 2025, accessed: ACCESSED,
    title: '2025 Chevrolet Express Dimensions',
    url: 'https://www.iseecars.com/car/2025-chevrolet-express-dimensions' },
};

// ── Seed data ────────────────────────────────────────────────────────────────

/** Body proportions we use to draw a side outline (ALL estimated, inches). */
interface Shape {
  /** Bottom of the body side (sill) above the ground — the bottom of the side trim. */
  rocker: number;
  hoodTop: number;
  /** Front bumper to the windshield base. */
  nose: number;
  /** Horizontal run of the windshield. */
  screenRun: number;
  /** Roof height over the cab; a taller roof rises behind the windshield. */
  cabRoof: number;
  capRun: number;
  archR: number;
  tireR: number;
  frontDoorW: number;
  /** Vans: sliding door on the passenger side. Pickups: rear door width. */
  secondDoorW: number;
  /** Pickups: bed rail height above the ground. */
  bedRail?: number;
  fuel: 'driver' | 'passenger';
  /** Fraction of (length − wheelbase) that is front overhang, when the overhang isn't published. */
  frontShare: number;
}

const SHAPES: Record<string, Shape> = {
  transit: { rocker: 16, hoodTop: 46, nose: 42, screenRun: 30, cabRoof: 82, capRun: 26, archR: 17, tireR: 15, frontDoorW: 42, secondDoorW: 54, fuel: 'driver', frontShare: 0.45 },
  promaster: { rocker: 15, hoodTop: 44, nose: 38, screenRun: 32, cabRoof: 90, capRun: 24, archR: 16, tireR: 14, frontDoorW: 40, secondDoorW: 50, fuel: 'driver', frontShare: 0.5 },
  sprinter: { rocker: 16, hoodTop: 45, nose: 40, screenRun: 30, cabRoof: 94, capRun: 28, archR: 16.5, tireR: 15, frontDoorW: 42, secondDoorW: 52, fuel: 'driver', frontShare: 0.4 },
  express: { rocker: 17, hoodTop: 46, nose: 58, screenRun: 26, cabRoof: 85, capRun: 0, archR: 16.5, tireR: 15, frontDoorW: 40, secondDoorW: 48, fuel: 'driver', frontShare: 0.42 },
  f150: { rocker: 19, hoodTop: 52, nose: 72, screenRun: 30, cabRoof: 999, capRun: 0, archR: 18, tireR: 16, frontDoorW: 44, secondDoorW: 36, bedRail: 52, fuel: 'driver', frontShare: 0.43 },
};

interface SeedConfig {
  config: VehicleConfig;
  L: number; H: number; W?: number; WB: number; FO?: number; RO?: number; cabBack?: number;
  note?: string;
}

interface SeedFamily {
  make: string; model: string; years: [number, number]; generationYears: [number, number];
  body: 'cargo-van' | 'pickup'; base: VehicleTemplateId; shape: string; source: string;
  /** Body width (excl. mirrors) when published once for every config. */
  W?: number;
  /** Width we estimate when the source only publishes it with mirrors. */
  estW?: number;
  configs: SeedConfig[];
  notes: string[];
}

const SEED: SeedFamily[] = [
  {
    make: 'Ford', model: 'Transit', years: [2025, 2025], generationYears: [2015, 2026], body: 'cargo-van', base: 'cargo-van', shape: 'transit', source: 'ford-transit-2025', W: 81.3,
    configs: [
      { config: { label: '130″ WB · regular length · low roof', roof: 'low', length: 'regular' }, WB: 129.9, L: 219.9, H: 82.2, FO: 40.3, RO: 49.7 },
      { config: { label: '148″ WB · long · low roof', roof: 'low', length: 'long' }, WB: 147.6, L: 237.6, H: 82.9, FO: 40.3, RO: 49.7 },
      { config: { label: '148″ WB · long · medium roof', roof: 'medium', length: 'long' }, WB: 147.6, L: 235.5, H: 101.3, FO: 40.3, RO: 47.6 },
      { config: { label: '148″ WB · long · high roof', roof: 'high', length: 'long' }, WB: 147.6, L: 235.5, H: 109.6, FO: 40.3, RO: 47.6 },
      { config: { label: '148″ WB · extended · high roof', roof: 'high', length: 'extended' }, WB: 147.6, L: 263.9, H: 110.4, FO: 40.3, RO: 76.0, note: 'Single rear wheel figures; Ford lists 83.7 in body width for the dual-rear-wheel extended van.' },
    ],
    notes: ['Dimensions: Ford\'s 2025 Transit spec sheet (cargo van, single rear wheel).'],
  },
  {
    make: 'Ford', model: 'F-150 SuperCrew', years: [2026, 2026], generationYears: [2021, 2026], body: 'pickup', base: 'pickup', shape: 'f150', source: 'ford-f150-2026',
    configs: [
      { config: { label: '5.5 ft box · 145.4″ WB · 4x2', bed: '5.5 ft', drive: '4x2' }, WB: 145.4, L: 232.0, H: 75.4, W: 79.9, FO: 37.4, RO: 49.2, cabBack: 155.6 },
      { config: { label: '5.5 ft box · 145.4″ WB · 4x4', bed: '5.5 ft', drive: '4x4' }, WB: 145.4, L: 232.0, H: 77.1, W: 79.9, FO: 37.4, RO: 49.2, cabBack: 155.6 },
      { config: { label: '6.5 ft box · 157.2″ WB · 4x2', bed: '6.5 ft', drive: '4x2' }, WB: 157.2, L: 243.8, H: 78.5, W: 79.7, FO: 37.4, RO: 49.2, cabBack: 155.9, note: 'Ford\'s sheet lists this 4x2 cab height (78.5 in) above the 4x4\'s — measure yours.' },
      { config: { label: '6.5 ft box · 157.2″ WB · 4x4', bed: '6.5 ft', drive: '4x4' }, WB: 157.2, L: 243.9, H: 77.5, W: 79.9, FO: 37.4, RO: 49.2, cabBack: 155.6 },
    ],
    notes: ['Height is the empty cab height. Tremor and Raptor sit differently — measure them.', 'Bed rails, toolboxes and tonneau covers are not part of the outline.'],
  },
  {
    make: 'Ram', model: 'ProMaster', years: [2025, 2025], generationYears: [2014, 2026], body: 'cargo-van', base: 'cargo-van', shape: 'promaster', source: 'promaster-thibault-2025', W: 80.3,
    configs: [
      { config: { label: '118″ WB · low roof (1500)', roof: 'low', length: 'regular' }, WB: 118, L: 195.4, H: 91.7 },
      { config: { label: '136″ WB · low roof', roof: 'low', length: 'regular' }, WB: 136, L: 213.2, H: 93.0 },
      { config: { label: '159″ WB · high roof', roof: 'high', length: 'long' }, WB: 159, L: 236.2, H: 103.6 },
      { config: { label: '159″ WB · extended · high roof', roof: 'high', length: 'extended' }, WB: 159, L: 250.6, H: 102.1, note: 'Length and height as listed for the 3500 window van with the extended body.' },
    ],
    notes: ['Dimensions from a Ram dealer\'s published guide, not Ram\'s own sheet — estimated until checked against Stellantis specifications.'],
  },
  {
    make: 'Mercedes-Benz', model: 'Sprinter', years: [2024, 2024], generationYears: [2019, 2026], body: 'cargo-van', base: 'cargo-van', shape: 'sprinter', source: 'sprinter-warwick-2024', estW: 80,
    configs: [
      { config: { label: '144″ WB · standard roof', roof: 'standard', length: 'regular' }, WB: 144, L: 233.5, H: 96.3 },
      { config: { label: '144″ WB · high roof', roof: 'high', length: 'regular' }, WB: 144, L: 233.5, H: 107.5 },
      { config: { label: '170″ WB · high roof', roof: 'high', length: 'long' }, WB: 170, L: 274.3, H: 107.3 },
      { config: { label: '170″ WB · extended · high roof', roof: 'high', length: 'extended' }, WB: 170, L: 290, H: 107.0 },
    ],
    notes: ['Dimensions from a Mercedes-Benz dealer page, not Mercedes-Benz\'s own sheet. The source gives width only with mirrors (92.3 in); body width is estimated.', 'AWD models sit a few inches taller.'],
  },
  {
    make: 'Chevrolet', model: 'Express Cargo', years: [2025, 2025], generationYears: [2003, 2026], body: 'cargo-van', base: 'cargo-van', shape: 'express', source: 'express-iseecars-2025', W: 79.3,
    configs: [
      { config: { label: '135″ WB · regular (2500/3500)', roof: 'standard', length: 'regular' }, WB: 135.2, L: 224.1, H: 84.8 },
      { config: { label: '155″ WB · extended (2500/3500)', roof: 'standard', length: 'extended' }, WB: 155.2, L: 244.1, H: 84.3 },
    ],
    notes: ['Dimensions from an aggregator listing, not GM\'s own sheet — estimated.', 'GMC Savana shares this body; measure before using it for one.'],
  },
];

// ── Outline derivation ───────────────────────────────────────────────────────

type P = [number, number];
const fmt = (v: number) => { const x = r4(v); return String(x === 0 ? 0 : x); };

/** Builds an absolute M/L/C/Z path, optionally mirrored left↔right inside a box of width w. */
class PathOut {
  private parts: string[] = [];
  constructor(private w: number, private mirror: boolean) {}
  private p([x, y]: P) { return `${fmt(this.mirror ? this.w - x : x)} ${fmt(y)}`; }
  M(a: P) { this.parts.push(`M ${this.p(a)}`); return this; }
  L(a: P) { this.parts.push(`L ${this.p(a)}`); return this; }
  C(a: P, b: P, c: P) { this.parts.push(`C ${this.p(a)} ${this.p(b)} ${this.p(c)}`); return this; }
  /** Circular arc (y-down frame) from angle a0 to a1 in ≤90° cubic pieces. */
  arc(cx: number, cy: number, r: number, a0: number, a1: number) {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9)), d = (a1 - a0) / n, k = (4 / 3) * Math.tan(d / 4);
    for (let i = 0; i < n; i++) {
      const t0 = a0 + i * d, t1 = t0 + d;
      const x0 = cx + r * Math.cos(t0), y0 = cy + r * Math.sin(t0), x1 = cx + r * Math.cos(t1), y1 = cy + r * Math.sin(t1);
      this.C([x0 - k * r * Math.sin(t0), y0 + k * r * Math.cos(t0)], [x1 + k * r * Math.sin(t1), y1 - k * r * Math.cos(t1)], [x1, y1]);
    }
    return this;
  }
  Z() { this.parts.push('Z'); return this.parts.join(' '); }
}

interface Geo { L: number; H: number; WB: number; FO: number; cabBack?: number; s: Shape; body: 'cargo-van' | 'pickup' }

/** Wheel-arch opening on the side trim: centre x, chord half-width at the trim bottom, circle centre y. */
function arches(g: Geo) {
  const h = g.H - g.s.rocker, cy = g.H - g.s.tireR;
  const dy = h - cy; // ≤ 0: the trim bottom sits above the wheel centre
  const half = Math.sqrt(Math.max(0, g.s.archR ** 2 - dy ** 2));
  return [g.FO + g.WB, g.FO].map(cx => ({ cx, cy, half, top: cy - g.s.archR }));
}

/** Driver-side outline (front at the left); `mirror` gives the passenger side. y = 0 is the roof top. */
function sideOutline(g: Geo, mirror: boolean): string {
  const { L, H, s } = g, h = H - s.rocker;
  const yz = (z: number) => H - z; // height above ground → trim y
  const cab = Math.min(s.cabRoof, H);
  const fr = 8, rr = 6;
  const hood = yz(s.hoodTop), shield = s.nose + s.screenRun;
  const out = new PathOut(L, mirror);
  out.M([0, h]).L([0, hood + fr]).C([0, hood + fr * 0.45], [fr * 0.45, hood], [fr, hood]);
  out.L([s.nose, hood - 3]).L([shield, yz(cab)]);
  if (g.body === 'pickup' && g.cabBack) {
    const rail = yz(s.bedRail ?? s.hoodTop);
    out.L([g.cabBack - rr, 0]).C([g.cabBack - rr * 0.45, 0], [g.cabBack, rr * 0.45], [g.cabBack, rr]);
    out.L([g.cabBack, rail]).L([L - 3, rail]).L([L, rail + 3]);
  } else {
    if (H - cab > 1 && s.capRun > 0) out.C([shield + s.capRun * 0.35, yz(cab) - (H - cab) * 0.6], [shield + s.capRun * 0.6, 0], [shield + s.capRun, 0]);
    out.L([L - rr, 0]).C([L - rr * 0.45, 0], [L, rr * 0.45], [L, rr]);
  }
  out.L([L, h]);
  for (const a of arches(g)) {
    out.L([a.cx + a.half, h]);
    const a0 = Math.atan2(h - a.cy, a.half);
    out.arc(a.cx, a.cy, s.archR, a0, -Math.PI - a0);
  }
  return out.L([0, h]).Z();
}

const zoneOf = (kind: WrapZone['kind'], x: number, y: number, w: number, h: number, note: string, shape?: 'arch'): WrapZone =>
  ({ kind, note, rect: { x: r4(x), y: r4(y), w: r4(Math.max(0.5, w)), h: r4(h) }, ...(shape ? { shape } : {}) });

function sideZones(g: Geo, mirror: boolean): WrapZone[] {
  const { L, H, s } = g, h = H - s.rocker, yz = (z: number) => H - z;
  const cab = Math.min(s.cabRoof, H), belt = s.hoodTop + 4;
  const d0 = s.nose + 2, d1 = d0 + s.frontDoorW;
  const out: WrapZone[] = [];
  const gapZ = (x: number, top: number, note = 'Door gap (estimated position) — vinyl is cut here; a good seam, a bad place for a face.') => out.push(zoneOf('door-gap', x - 0.25, top, 0.5, h - 2 - top, note));
  // Door glass starts behind the windshield's A-pillar (taken at mid-glass height).
  const hood = yz(s.hoodTop) - 3, shield = s.nose + s.screenRun, gy = (yz(cab) + 3 + yz(belt)) / 2;
  const pillar = s.nose + (shield - s.nose) * Math.min(1, Math.max(0, (hood - gy) / (hood - yz(cab))));
  const g0 = Math.max(d0 + 4, pillar + 3);
  out.push(zoneOf('window', g0, yz(cab) + 3, d1 - 4 - g0, yz(belt) - yz(cab) - 3, 'Front door glass (estimated) — left clear, or perforated film.'));
  gapZ(d0, yz(cab) + 2); gapZ(d1, yz(cab) + 2);
  out.push(zoneOf('handle', d1 - 9, yz(belt - 6), 6, 3, 'Door handle (estimated) — vinyl is relieved around it.'));
  if (g.body === 'pickup' && g.cabBack) {
    const r1 = Math.min(d1 + s.secondDoorW, g.cabBack - 4);
    out.push(zoneOf('window', d1 + 3, yz(cab) + 4, r1 - d1 - 6, yz(belt) - yz(cab) - 4, 'Rear door glass (estimated).'));
    gapZ(r1, yz(cab) + 4);
    out.push(zoneOf('handle', r1 - 9, yz(belt - 6), 6, 3, 'Rear door handle (estimated).'));
    out.push(zoneOf('door-gap', g.cabBack + 1.5, yz(s.bedRail ?? belt), 1, (s.bedRail ?? belt) - s.rocker - 2, 'Cab-to-bed gap — panels split here.'));
  } else if (mirror) {
    const e = d1 + 1 + s.secondDoorW;
    gapZ(e, yz(cab) + 2, 'Sliding door rear edge (estimated) — a good seam.');
    out.push(zoneOf('handle', d1 + 4, yz(belt - 6), 6, 3, 'Sliding door handle (estimated).'));
    out.push(zoneOf('body-line', d1, yz(cab) - 1, e - d1, 1.5, 'Sliding door track — vinyl is cut along it.'));
  }
  if ((s.fuel === 'driver') !== mirror) {
    const fx = g.body === 'pickup' && g.cabBack ? g.cabBack + 8 : d1 + 4;
    out.push(zoneOf('fuel-door', fx, yz(s.hoodTop - 4), 8, 8, 'Fuel door (estimated position) — it is cut free.'));
  }
  for (const a of arches(g)) out.push(zoneOf('wheel-well', a.cx - s.archR, a.top, 2 * s.archR, h - a.top, 'Wheel arch — on the published wheelbase where the overhang is published; graphics are cut away.', 'arch'));
  out.push(zoneOf('body-line', 0, yz(belt) - 0.5, L, 1, 'Belt line (estimated) — text across it distorts.'));
  // The passenger side is built from the driver side in driver-side coordinates; mirror the rects.
  return mirror ? out.map(q => ({ ...q, rect: { ...q.rect, x: r4(L - q.rect.x - q.rect.w) } })) : out;
}

function deriveTemplate(f: SeedFamily, c: SeedConfig): VehicleModelTemplate {
  const s = SHAPES[f.shape], src = SOURCES[f.source];
  const pub = (v: number, note?: string): Sourced => ({ in: v, src: src.id, ...(note ? { note } : {}) });
  const est = (v: number, note: string): Sourced => ({ in: v, est: true, note });
  const span = c.L - c.WB;
  const FO = c.FO ?? Math.round(span * s.frontShare);
  const W = c.W ?? f.W;
  const dims: VehicleDims = {
    lengthIn: pub(c.L), heightIn: pub(c.H), wheelbaseIn: pub(c.WB),
    widthIn: W != null ? pub(W) : est(f.estW!, 'Source publishes width with mirrors only; body width estimated.'),
    frontOverhangIn: c.FO != null ? pub(c.FO) : est(FO, 'Not published by this source; split of length − wheelbase estimated.'),
    rearOverhangIn: c.RO != null ? pub(c.RO) : est(r4(c.L - c.WB - FO), 'Length − wheelbase − estimated front overhang.'),
    ...(c.cabBack != null ? { cabBackIn: pub(c.cabBack) } : {}),
  };
  const verified = src.kind === 'oem' && c.FO != null && c.RO != null && Math.abs(c.FO + c.WB + c.RO - c.L) <= 0.15;
  const geo: Geo = { L: c.L, H: c.H, WB: c.WB, FO, cabBack: c.cabBack, s, body: f.body };
  const sideH = r4(c.H - s.rocker);
  const side = (mirror: boolean): WrapSurface => ({
    id: mirror ? 'passenger-side' : 'driver-side',
    label: f.body === 'pickup' ? (mirror ? 'Passenger side (cab + bed)' : 'Driver side (cab + bed)') : (mirror ? 'Passenger side (sliding door)' : 'Driver side'),
    w: r4(c.L), h: sideH, outline: sideOutline(geo, mirror), zones: sideZones(geo, mirror),
  });
  const rest = buildVehicleWrap(f.base, { lengthIn: c.L, heightIn: c.H, widthIn: W ?? f.estW! }).surfaces
    .filter(x => x.id !== 'driver-side' && x.id !== 'passenger-side');
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
  return {
    id: `${slug(f.make)}-${slug(f.model)}-${slug(c.config.label)}`,
    make: f.make, model: f.model, years: f.years, generationYears: f.generationYears, body: f.body, config: c.config,
    dims, sources: [src], verified, trust: verified ? 'verified' : 'estimated', outlineEstimated: true, baseTemplate: f.base,
    surfaces: [side(false), side(true), ...rest],
    notes: [...f.notes, ...(c.note ? [c.note] : []),
      'Side outline, door gaps, glass, handles and fuel door are drawn from typical proportions (estimated), not OEM drawings.'],
  };
}

export const VEHICLE_MODELS: VehicleModelTemplate[] = SEED.flatMap(f => f.configs.map(c => deriveTemplate(f, c)));

// ── Search ───────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[″"]/g, '').replace(/[^a-z0-9.]+/g, ' ').trim();

/** Free-text search over make, model, config and year ("transit 148 high", "2025 promaster"). */
export function searchVehicleModels(query: string, list: VehicleModelTemplate[] = VEHICLE_MODELS): VehicleModelTemplate[] {
  const terms = norm(query).split(' ').filter(Boolean);
  if (!terms.length) return list.slice();
  return list.filter(t => {
    const hay = norm(`${t.make} ${t.model} ${t.config.label} ${t.config.roof || ''} ${t.config.length || ''} ${t.body}`);
    return terms.every(q => /^\d{4}$/.test(q) ? yearFits(t, +q) !== 'no' : hay.includes(q));
  });
}

/** 'exact' — the cited model year; 'generation' — same body, dimensions cited for another year; 'no'. */
export function yearFits(t: Pick<VehicleModelTemplate, 'years' | 'generationYears'>, year: number): 'exact' | 'generation' | 'no' {
  if (year >= t.years[0] && year <= t.years[1]) return 'exact';
  const g = t.generationYears;
  return g && year >= g[0] && year <= g[1] ? 'generation' : 'no';
}

export const makesOf = (list: VehicleModelTemplate[] = VEHICLE_MODELS) => [...new Set(list.map(t => t.make))].sort();
export const modelsOf = (make: string, list: VehicleModelTemplate[] = VEHICLE_MODELS) => [...new Set(list.filter(t => t.make === make).map(t => t.model))].sort();

// ── Job ──────────────────────────────────────────────────────────────────────

/** A model template → a WrapJob the designer, preflight, tiling and the Tela board already understand. */
export function buildModelWrap(
  t: VehicleModelTemplate,
  opts: { windowFilm?: 'none' | 'perforated'; material?: Partial<WrapMaterial>; bleedIn?: number; surfaces?: SurfaceId[]; year?: number } = {},
): WrapJob {
  const film = opts.windowFilm || 'none';
  const label = modelLabel(t);
  const d = t.dims;
  const dim = (name: string, v: Sourced) => `${name} ${v.in} in${v.est ? ' (estimated)' : ''}`;
  const fit = opts.year ? yearFits(t, opts.year) : 'exact';
  const notes = [
    'Measure before print: check every panel on the vehicle — trims, racks, upfits and model-year changes move things.',
    `${trustBadge(t)} — ${([['length', d.lengthIn], ['height', d.heightIn], ['width', d.widthIn], ['wheelbase', d.wheelbaseIn]] as Array<[string, Sourced]>).filter(([, v]) => v.in > 0).map(([n, v]) => dim(n, v)).join(', ')}.`,
    ...t.sources.map(s => `Source: ${s.publisher}, “${s.title}”${s.url ? ` (${s.url})` : ''}, ${s.kind === 'shop' || s.kind === 'photo' ? 'on' : 'accessed'} ${s.accessed}.`),
    ...(fit === 'generation' ? [`Dimensions are cited for ${yearLabel(t.years)}; ${opts.year} shares the body generation but may differ — measure.`] : []),
    film === 'perforated' ? 'Windows: perforated window film (typically 50/50) — reduces visibility; check local law for front side glass.' : 'Windows left clear — keep artwork that matters off the glass.',
    ...t.notes,
  ];
  return {
    id: `model:${t.id}`, kind: 'vehicle', label,
    surfaces: t.surfaces.filter(s => !opts.surfaces || opts.surfaces.includes(s.id as SurfaceId)).map(s => ({ ...s, zones: s.zones.map(z => ({ ...z, rect: { ...z.rect } })) })),
    bleedIn: opts.bleedIn ?? 3, material: { ...DEFAULT_VEHICLE_MATERIAL, ...opts.material }, designScale: 0.1, notes,
    templateId: t.baseTemplate, windowFilm: film,
    model: { id: t.id, label, trust: t.trust, verified: t.verified, sourceUrls: t.sources.map(s => s.url).filter(Boolean) },
  };
}

/** Resize a surface to measured panel sizes: the outline and zones stretch with it. */
export function scaleSurface(s: WrapSurface, w: number, h: number): WrapSurface {
  if (!(w > 0 && h > 0) || (w === s.w && h === s.h)) return s;
  const kx = w / s.w, ky = h / s.h;
  let k = 0;
  const outline = s.outline?.replace(/[MLCZ]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g, t => /[MLCZ]/.test(t) ? (k = 0, t) : fmt(Number(t) * (k++ % 2 === 0 ? kx : ky)));
  return {
    ...s, w: r4(w), h: r4(h), ...(outline ? { outline } : {}),
    zones: s.zones.map(z => ({ ...z, rect: { x: r4(z.rect.x * kx), y: r4(z.rect.y * ky), w: r4(Math.max(0.5, z.rect.w * kx)), h: r4(z.rect.h * ky) } })),
  };
}

/** Wrap measured / traced surfaces as a template (shop library, photo-to-template). */
export function templateFromSurfaces(o: {
  make: string; model: string; years: [number, number]; configLabel: string; surfaces: WrapSurface[];
  trust: 'shop-measured' | 'photo-traced'; base?: VehicleTemplateId; body?: VehicleModelTemplate['body'];
  lengthIn?: number; heightIn?: number; widthIn?: number; wheelbaseIn?: number; notes?: string[]; id?: string;
  shop?: VehicleModelTemplate['shop'];
}): VehicleModelTemplate {
  const side = o.surfaces.find(s => s.id === 'driver-side' || s.id === 'passenger-side');
  const m = (v: number | undefined, fallback: number): Sourced => v != null ? { in: v, src: o.trust === 'shop-measured' ? 'shop' : 'photo' } : { in: fallback, est: true };
  const L = o.lengthIn ?? side?.w ?? 0, H = o.heightIn ?? side?.h ?? 0;
  const src: DimSource = o.trust === 'shop-measured'
    ? { id: 'shop', publisher: o.shop?.name || 'Shop measurement', kind: 'shop', title: 'Measured on the vehicle by the installer', url: '', accessed: new Date(o.shop?.measuredAt ?? Date.now()).toISOString().slice(0, 10) }
    : { id: 'photo', publisher: 'Photo trace', kind: 'photo', title: 'Traced from a side photo, scaled by one known length', url: '', accessed: new Date().toISOString().slice(0, 10) };
  return {
    id: o.id || `${o.trust}:${norm(`${o.make} ${o.model} ${o.configLabel}`).replace(/ /g, '-')}`,
    make: o.make, model: o.model, years: o.years, body: o.body || 'other', config: { label: o.configLabel },
    dims: { lengthIn: m(o.lengthIn, L), heightIn: m(o.heightIn, H), widthIn: m(o.widthIn, 0), wheelbaseIn: m(o.wheelbaseIn, 0), frontOverhangIn: { in: 0, est: true }, rearOverhangIn: { in: 0, est: true } },
    sources: [src], verified: false, trust: o.trust, outlineEstimated: false, baseTemplate: o.base || 'cargo-van',
    surfaces: o.surfaces, notes: o.notes || [], ...(o.shop ? { shop: o.shop } : {}),
  };
}
