// softGround.ts — the soft floors of the Rift's maps: the Citadel's snow, the marsh's mud, the Compound's ash, with the footprints
// the vessels and their enemies leave (Playkit ground, playkit/world/ground).
//
// A level says what lies on its terrain (group.userData.softFloor); this file asks the collision world where something stands on it and keeps the ground out
// from under there. ?ground=0 turns it off, ?gtier=high|mid|phone|low.
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { GroundLayer, type GroundWeather, type LayerGround } from '../../../playkit/world/ground/threeLayer';
import { Footsteps, type Walker } from '../../../playkit/world/ground/footsteps';
import { ASH, GROUND_TIERS, groundTierFor, MUD } from '../../../playkit/world/ground/recipes';
import type { GroundUnder } from '../../../playkit/world/ground/landWindow';
import type { CollisionWorld } from './collision';

export type FloorKind = 'snow' | 'mud' | 'ash';
export interface SoftFloor {
  kind: FloorKind;
  /** height of the terrain as it is drawn */
  height: (x: number, z: number) => number;
  /** 0..1: how much of it lies here (left out: everywhere) */
  much?: (x: number, z: number, y: number) => number;
}

/** the drawn height of a PlaneGeometry(w, d, sx, sz) laid flat and moved to (cx, cz), its corners set by `h`: straight across its triangles, as the GPU draws it */
export function drawnHeight(h: (x: number, z: number) => number, w: number, d: number, sx: number, sz: number, cx: number, cz: number): (x: number, z: number) => number {
  const n = sx + 1, at = new Float32Array(n * (sz + 1)).fill(NaN), x0 = cx - w / 2, z0 = cz - d / 2, a = w / sx, b = d / sz;
  const get = (i: number, j: number): number => { const k = j * n + i; if (at[k] !== at[k]) at[k] = h(x0 + i * a, z0 + j * b); return at[k]; };
  return (x, z) => {
    const u = Math.min(sx - 1e-4, Math.max(0, (x - x0) / a)), v = Math.min(sz - 1e-4, Math.max(0, (z - z0) / b)), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j;
    const p = get(i, j), q = get(i + 1, j), r = get(i, j + 1), o = get(i + 1, j + 1);
    return s + t <= 1 ? p + (q - p) * s + (r - p) * t : o + (r - o) * (1 - s) + (q - o) * (1 - t);
  };
}

const GROUNDS: Record<FloorKind, LayerGround> = {
  snow: { dry: ASH, plate: 0 },                                       // snow is laid over nothing else
  mud: { dry: MUD, plate: 0.05, deep: [0.045, 0.045], own: true },
  ash: { dry: ASH, plate: 0.05, deep: [0.045, 0.045], own: true, tint: [0.4, 0.41, 0.44] },
};
const WEATHER: Record<FloorKind, GroundWeather> = { snow: { wet: 0, rain: 0, snow: 0.62, snowing: 0.1 }, mud: { wet: 0.9, rain: 0, snow: 0, snowing: 0 }, ash: { wet: 0, rain: 0, snow: 0, snowing: 0 } };

export class SoftGround {
  /** false: as if there were none (to compare) */
  enabled = true;
  private sun = new THREE.Vector3(0.3, 1, 0.2); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private me: Walker[] = [];
  private constructor(readonly layer: GroundLayer, readonly steps: Footsteps, private weather: GroundWeather, private light: () => THREE.DirectionalLight | null) {}

  static async create(renderer: THREE.WebGPURenderer, scene: THREE.Scene, floor: SoftFloor | undefined, world: CollisionWorld, silicon: string): Promise<SoftGround | null> {
    const q = new URLSearchParams(location.search); if (!floor || q.get('ground') === '0') return null;
    const tier = GROUND_TIERS[(q.get('gtier') ?? '') as keyof typeof GROUND_TIERS] ?? groundTierFor(silicon), snow = floor.kind === 'snow', H = floor.height, E = 0.6;
    const under: GroundUnder = (x, z, out) => {
      const y = H(x, z); out[0] = y; out[3] = out[4] = 0; if (y < -200 || y !== y) { out[0] = 0; return; }
      const sx = (H(x + E, z) - H(x - E, z)) / (2 * E), sz = (H(x, z + E) - H(x, z - E)) / (2 * E), flat = 1 - Math.min(1, Math.max(0, (Math.hypot(sx, sz) - 0.45) / 0.35)); if (flat <= 0) return;
      const much = flat * (floor.much?.(x, z, y) ?? 1); if (much <= 0) return;
      const top = world.floorAt(x, z, y + 2.2, 2.4); if (top !== null && top > y + 0.09) return;   // a floor, a step or a rock stands here
      out[snow ? 4 : 3] = much;
    };
    try {
      const layer = await GroundLayer.create(renderer, { tier, under, every: 2, snow, grounds: [GROUNDS[floor.kind]], tiles: '/games/shared/ground', earthColor: () => vec3(0.2) }); if (!layer) return null;
      const weather = { ...WEATHER[floor.kind] }; layer.marks.life = 300; scene.add(layer.mesh);
      const light = (): THREE.DirectionalLight | null => { const g = scene.userData.godrays as THREE.DirectionalLight | undefined; if (g) return g; let best: THREE.DirectionalLight | null = null; scene.traverse((o) => { const l = o as THREE.DirectionalLight; if (l.isDirectionalLight && (!best || l.intensity > best.intensity)) best = l; }); return best; };
      console.info('[ground]', floor.kind, tier.key); return new SoftGround(layer, new Footsteps(layer, under, weather), weather, light);
    } catch (e) { console.warn('[ground] not made', e); return null; }
  }

  private lamp: THREE.DirectionalLight | null = null; private asked = 0;
  /** once a frame, after everyone has moved and before the scene is drawn */
  update(dt: number, player: THREE.Object3D, foes: readonly { mesh: THREE.Object3D; hp: number }[]): void {
    if (this.asked++ % 120 === 0) this.lamp = this.light();
    if (this.lamp) { this.sun.copy(this.lamp.getWorldPosition(this.a)).sub(this.lamp.target.getWorldPosition(this.b)).normalize(); }
    const n = foes.length + 1; while (this.me.length < n) this.me.push({ obj: player, alive: true }); this.me.length = n;
    this.me[0].obj = player; this.me[0].alive = true; for (let i = 0; i < foes.length; i++) { const w = this.me[i + 1]; w.obj = foes[i].mesh; w.alive = foes[i].hp > 0; }
    this.steps.update(dt, player.position, this.me); this.layer.on = this.enabled; this.layer.update(dt, player.position.x, player.position.z, this.weather, this.sun, this.lamp ? 1 : 0);
  }
}
