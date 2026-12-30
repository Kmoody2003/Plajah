// tyreGround.ts: loose ground with real depth round the player's car, and the ruts tyres cut in it (Playkit ground, playkit/world/ground).
//
// Playkit draws it; this file says what lies where in Apex and how hard a tyre presses. Dirt roads and the rally stage, gravel shoulders and gravel traps are laid
// whole; grass, sand and the derby bowls' mud show only where a tyre has torn them. Over tarmac nothing is drawn. ?ground=0 turns it off, ?gtier=high|mid|phone|low.
import * as THREE from 'three/webgpu';
import { luminance, mix, positionWorld, smoothstep, texture as tslTexture, vec2, vec3, dot, float, clamp, length, cameraPosition } from 'three/tsl';
import { GroundLayer, type GroundWeather, type LayerGround } from '../../../playkit/world/ground/threeLayer';
import { MarkKind } from '../../../playkit/world/ground/marks';
import { DIRT, GRAVEL, MUD, SAND, TURF, type GroundTier } from '../../../playkit/world/ground/recipes';
import { enhanceMaterialWithPlaykitGi, type PlaykitGiUniforms } from '../../../playkit/render/liveLighting';
import { tslNoise2 } from './tsl/worldTsl';
import { groundCut } from './tsl/groundCut';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const enum Loose { Road = 0, Shoulder = 1, Trap = 2, Grass = 3, Sand = 4, Bowl = 5 }
/** what a place is: its ground and the height of what is drawn there; null on tarmac, in water, under a roof */
export type LooseAt = (x: number, z: number, y: number) => { kind: Loose; y: number } | null;
const GROUNDS: LayerGround[] = [
  { dry: DIRT, wet: MUD, plate: 0.03, deep: [0.022, 0.027] },
  { dry: GRAVEL, plate: 0.034, deep: [0.03, 0.03] },
  { dry: GRAVEL, plate: 0.075, deep: [0.068, 0.068] },
  { dry: TURF, wet: MUD, plate: 0.036, deep: [0.026, 0.033], own: true, torn: true },
  { dry: SAND, plate: 0.055, deep: [0.05, 0.05], own: true, torn: true },
  { dry: MUD, wet: MUD, plate: 0.055, deep: [0.05, 0.05], own: true, torn: true },
];
/** metres a rolling tyre sinks, dry and soaked; what sliding or spinning adds; rim as a share of the depth; how steep the wall, metres */
const PRESS: Record<Loose, [dry: number, wet: number, slide: number, rim: number, wall: number]> = {
  [Loose.Road]: [0.019, 0.024, 0.01, 0.5, 0.03], [Loose.Shoulder]: [0.018, 0.016, 0.014, 0.6, 0.04], [Loose.Trap]: [0.048, 0.044, 0.03, 0.55, 0.055],
  [Loose.Grass]: [0.011, 0.024, 0.018, 0.55, 0.035], [Loose.Sand]: [0.03, 0.022, 0.025, 0.45, 0.05], [Loose.Bowl]: [0.034, 0.04, 0.02, 0.5, 0.045],
};
const CUT = 0.045, STEP = 0.34, JUMP = 7;

export class TyreGround {
  private last = new Map<string, { x: number; z: number; run: number; kind: Loose }>(); private weather: GroundWeather = { wet: 0, rain: 0, snow: 0, snowing: 0 }; private y = 0;
  /** false: as if there were none (to compare) */
  enabled = true;
  readonly stats = { strokes: 0, lookMs: 0 };
  private constructor(readonly layer: GroundLayer, private at: LooseAt) {}

  static async create(renderer: unknown, tier: GroundTier, at: LooseAt, dirt: THREE.Texture, gi: PlaykitGiUniforms | null): Promise<TyreGround | null> {
    let me: TyreGround | null = null;
    const layer = await GroundLayer.create(renderer as THREE.WebGPURenderer, { tier, grounds: GROUNDS, snow: false, every: 2, tiles: '/games/shared/ground', earthColor: (stony) => looseColour(dirt, stony), finish: (m) => { if (gi) enhanceMaterialWithPlaykitGi(m as any, gi, { detailStrength: 0, giBounceStrength: 0.18, localRadiance: false }); },
      under: (x, z, out) => { const p = me?.at(x, z, me.y); if (!p) { out[0] = me?.y ?? 0; return; } out[0] = p.y; out[3] = 1; out[6] = p.kind === Loose.Shoulder || p.kind === Loose.Trap ? 0.98 : 0; out[7] = p.kind; } });
    if (!layer) return null; layer.marks.life = 900; return me = new TyreGround(layer, at);
  }

  /** one tyre now at (x, z) on loose ground. `scrub` 0..1.5 how hard it slides, `spin` 0..1 wheelspin, `load` 1: a road car */
  tyre(id: string, x: number, z: number, kind: Loose, scrub: number, spin: number, load = 1, half = 0.13): void {
    const l = this.last.get(id); if (!l) { this.last.set(id, { x, z, run: 0, kind }); return; }
    const d = Math.hypot(x - l.x, z - l.z); if (d < STEP) return;
    if (d < JUMP) {
      const p = PRESS[kind], wet = Math.min(1, this.weather.wet * 1.4), depth = (p[0] + (p[1] - p[0]) * wet + p[2] * Math.min(1, scrub * 0.6 + spin * 0.8)) * load, wide = half * (1 + Math.min(0.5, scrub * 0.35));
      this.layer.press(MarkKind.Tyre, l.x, l.z, x, z, wide, depth, p[4], p[3], l.run); this.stats.strokes++; l.run += d;
    }
    l.x = x; l.z = z; l.kind = kind;
  }
  /** the tyre is on tarmac or in the air: the next contact starts a new track */
  lift(id: string): void { this.last.delete(id); }
  /** the land was built on: look at it again */
  relook(): void { this.layer.land.forget(); }

  /** once a frame before the scene is drawn; `at` null: nobody is driving */
  update(dt: number, at: { x: number; y: number; z: number } | null, wet: number, rain: number, sun: THREE.Vector3, sunShare: number): void {
    const L = this.layer; if (!at || !this.enabled) { L.mesh.visible = false; groundCut.value.w = 0; return; }
    this.y = at.y; this.weather.wet = wet; this.weather.rain = rain; const t = performance.now(); L.update(dt, at.x, at.z, this.weather, sun, sunShare); this.stats.lookMs += (performance.now() - t - this.stats.lookMs) * 0.05;
    groundCut.value.set(at.x, at.z, CUT, L.mesh.visible ? L.focus.value.w * L.settled : 0);
  }
  clear(): void { this.last.clear(); }
}

/** the scanned soil as tsl/worldTsl.ts lays it on the dirt roads (0) and on the gravel beside roads (1), so near and far match */
function looseColour(dirt: THREE.Texture, stony: any): any {
  const xz = positionWorld.xz, rot = vec2(dot(xz, vec2(0.799, 0.602)), dot(xz, vec2(-0.602, 0.799))), big = tslNoise2(xz.div(47.0)), mid = tslNoise2(xz.div(9.0)), fine = tslNoise2(xz.div(1.7));
  const near = float(1.0).sub(smoothstep(float(18.0), float(80.0), length(positionWorld.sub(cameraPosition))));
  const soil = mix(tslTexture(dirt, xz.div(3.1)).rgb, tslTexture(dirt, rot.div(11.0).add(0.37)).rgb, 0.4).mul(mix(vec3(0.94, 0.92, 0.90), vec3(1.20, 1.13, 1.02), big));
  const chip = clamp(luminance(tslTexture(dirt, rot.div(0.9)).rgb).div(0.1087), 0.35, 2.1), stone = mix(vec3(0.200, 0.186, 0.162), soil, 0.35).mul(mix(float(1.0), chip, near.mul(0.8)));
  const verge = mix(stone, soil, smoothstep(float(0.35), float(0.75), mid.mul(0.6).add(fine.mul(0.4)))).mul(float(0.88).add(fine.mul(0.24)));
  const loose = smoothstep(float(0.30), float(0.70), fine.mul(0.55).add(mid.mul(0.45))), road = mix(soil, stone, loose.mul(0.6)).mul(float(0.90).add(fine.mul(0.20)));
  const wet: any = wetNow; return mix(road.mul(mix(vec3(1.0, 1.0, 1.0), vec3(0.42, 0.38, 0.34), wet)), verge.mul(float(1.0).sub(wet.mul(0.42))), stony);
}
let wetNow: any = float(0);
export const setWetNode = (w: any): void => { wetNow = clamp(w, 0.0, 1.0); };
