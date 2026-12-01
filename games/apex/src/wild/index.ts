import * as THREE from 'three';
import type { HeightGrid } from '../venues/geom';
import { buildMarsh, carveMarsh, marshInside, type MarshSpec } from './marsh';
import { buildTrail, makeTrail, trailNear, TRAIL_COLOR, TRAIL_LABEL, type Trail, type TrailSpec } from './trails';

// The wild places (region/trails.json, tools/plan_trails.py): off-road trails for 4x4s, motorbikes and walkers, and the marshes. region.ts calls carve
// (before the terrain is meshed), build (with the furniture), then asks where trees and grass may stand, what surface a wheel is on, and where water is.

export interface WildData { trails: TrailSpec[]; marshes: MarshSpec[] }
export type SurfaceKind = 'asphalt' | 'sand' | 'grass' | 'gravel';

export class Wild {
  readonly trails: Trail[];
  constructor(readonly data: WildData) { this.trails = data.trails.map(makeTrail); }

  carve(g: HeightGrid): Record<string, number> {
    const log: Record<string, number> = {};
    for (const m of this.data.marshes) log[m.id] = carveMarsh(g, m);
    return log;
  }

  build(ground: (x: number, z: number) => number): { group: THREE.Group; surfaces: THREE.Mesh[] } {
    const group = new THREE.Group(); group.name = 'wild';
    const surfaces: THREE.Mesh[] = [];
    for (const m of this.data.marshes) group.add(buildMarsh(m, ground).group);
    for (const T of this.trails) {
      const marsh = T.spec.marsh ? this.data.marshes.find((m) => m.id === T.spec.marsh) : undefined;
      const b = buildTrail(T, ground, marsh?.level);
      group.add(b.group); surfaces.push(...b.surfaces);
    }
    return { group, surfaces };
  }

  /** in a marsh (0..1 toward its middle) */
  marshAt(x: number, z: number): { m: MarshSpec; w: number } | null {
    for (const m of this.data.marshes) {
      if (Math.abs(x - m.x) > m.rx * 1.3 + 20 || Math.abs(z - m.z) > m.rx * 1.3 + 20) continue;
      const w = marshInside(m, x, z); if (w > 0) return { m, w };
    }
    return null;
  }
  /** the marsh water surface over a point, if a pool is there */
  waterAt(x: number, z: number, ground: number): number | null {
    const k = this.marshAt(x, z);
    return k && ground < k.m.level ? k.m.level : null;
  }
  /** keep trees off the trails and out of the marsh water */
  treeBlocked(x: number, z: number, pad: number): boolean {
    for (const T of this.trails) if (trailNear(T, x, z, 1.5 + pad)) return true;
    const k = this.marshAt(x, z); return !!k && k.w > 0.15;
  }
  /** no grass on a motor trail's ruts or in the pools */
  grassBlocked(x: number, z: number, ground: number): boolean {
    for (const T of this.trails) if (T.spec.kind !== 'hike' && trailNear(T, x, z, 0.2)) return true;
    return this.waterAt(x, z, ground) !== null;
  }
  /** dirt on the motor trails, bog in the marsh */
  surfaceAt(x: number, z: number): SurfaceKind | null {
    for (const T of this.trails) if ((T.spec.kind === 'jeep' || T.spec.kind === 'moto') && trailNear(T, x, z, 0.3)) return 'gravel';
    const k = this.marshAt(x, z);
    return k && k.w > 0.3 ? 'sand' : null;
  }

  /** for the minimap and the trail list */
  landmarks(): { name: string; x: number; z: number }[] {
    return [...this.trails.filter((t) => t.spec.kind !== 'boardwalk').map((t) => ({ name: t.spec.name, x: t.spec.trailhead[0], z: t.spec.trailhead[1] })), ...this.data.marshes.map((m) => ({ name: m.name, x: m.x, z: m.z }))];
  }
  list(): { id: string; name: string; kind: TrailSpec['kind']; label: string; color: string; km: number; climb: number; start: [number, number]; ahead: [number, number] }[] {
    return this.trails.map((t) => ({ id: t.spec.id, name: t.spec.name, kind: t.spec.kind, label: TRAIL_LABEL[t.spec.kind], color: TRAIL_COLOR[t.spec.kind], km: t.spec.length_m / 1000, climb: t.spec.climb_m,
      start: [t.P[0].x, t.P[0].z], ahead: [t.P[Math.min(4, t.P.length - 1)].x, t.P[Math.min(4, t.P.length - 1)].z] }));
  }
}
