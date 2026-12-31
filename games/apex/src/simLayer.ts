import * as THREE from 'three';
import { type GeneratedRoads, type SimData, type UserMapData, featuresToSim } from './sim/data';
import { buildRoadGraph, type RoadInput } from './sim/network';
import { type RailNetwork, layoutRail } from './sim/rail';
import { type AirportLayout, layoutAirport, layoutHalcyon } from './sim/airport';
import { CENTRE } from './sim/halcyon';
import { carveAirport, carveRail, clearTrack } from './sim/carve';
import { SimWorld } from './sim/world';
import { denseArea } from './sim/signals';
import { buildIntersections, type IntersectionLayer } from './intersections';
import { buildRailScenes, type RailScenes } from './railScenes';
import { buildAirportScenes, type AirportScenes } from './airportScenes';
import { DETAIL_CARS, streetCars } from './streetCars';
import { createTrafficLibraryMaterial, loadCarLibraryModels, type LibraryVehicleRole } from './carLibraryInstancer';
import { startsOnFullTier } from './startTier';
import { markStillChildren } from '../../../playkit/render/stillSubtrees';

/**
 * The simulation layer in the game: the map editor's roads, zones, rails, stations and airport become a road graph, a rail network and an airfield; the terrain is graded for the rails
 * and the field before it is meshed (planSim + carveSim, called from boot), then SimLayer draws them and runs the sim: cars and trucks commuting between the zones along the real roads,
 * trains on their timetables (gates close at level crossings, traffic waits), planes landing and taking off.
 */
export interface SimPlan { data: SimData; net: RailNetwork | null; L: AirportLayout | null; /** tall buildings (x, z): where they cluster is downtown */ tall?: [number, number][] }

export function planSim(map: UserMapData | null, gen: GeneratedRoads, ground: (x: number, z: number) => number, tall?: [number, number][], /** designed roads the railway must bridge (the scenic highways): not driven by the sim */ fixedRoads?: RoadInput[], fixedY?: (x: number, z: number) => number | undefined): SimPlan {
  const data = featuresToSim(map, gen);
  let net: RailNetwork | null = null, L: AirportLayout | null = null;
  try {
    if (data.rails.length) net = layoutRail(data.rails, data.stations, ground, buildRoadGraph(data.roads), fixedRoads?.length ? buildRoadGraph(fixedRoads) : null, fixedY);
    // an airport drawn in the map editor, else Halcyon International (sim/halcyon.ts)
    const rw = data.airport.find((a) => a.kind === 'runway');
    if (rw) L = layoutAirport(data.airport, Math.max(ground((rw.pts[0][0] + rw.pts[1][0]) / 2, (rw.pts[0][1] + rw.pts[1][1]) / 2), 4));
    else L = layoutHalcyon(Math.max(ground(CENTRE[0], CENTRE[1]), 4));
  } catch (e) { console.warn('sim plan failed', e); }
  return { data, net, L, tall };
}

export function carveSim(plan: SimPlan, heights: Float32Array, W: number, H: number, mpp: number): void {
  if (plan.net) carveRail(heights, W, H, mpp, plan.net.lines.map((l) => ({ profile: l.profile, double: l.kind === 'double' })));
  if (plan.L) carveAirport(heights, W, H, mpp, plan.L);
}

/** the last word on the ground beside the line: whatever later earthworks spread over the track is dug back off it */
/** `alsoPaved`: metres to the edge of pavement the rail plan does not know (the race circuits, which grade their own cuttings): kept like a road's */
export const clearRail = (plan: SimPlan, heights: Float32Array, W: number, H: number, mpp: number, alsoPaved?: (x: number, z: number) => number): number => {
  if (!plan.net) return 0;
  const own = plan.net.roadGap, gap = alsoPaved ? (x: number, z: number): number => Math.min(own ? own(x, z) : 1e9, alsoPaved(x, z)) : own;
  return clearTrack(heights, W, H, mpp, plan.net.lines.map((l) => ({ profile: l.profile, double: l.kind === 'double', city: l.city })), gap);
};

export class SimLayer {
  readonly group = new THREE.Group();
  readonly world: SimWorld;
  readonly rail: RailScenes | null;
  readonly airport: AirportScenes | null;
  private carGroup = new THREE.Group();
  private carBuckets = new Map<LibraryVehicleRole, THREE.InstancedMesh>();
  private carRoles: LibraryVehicleRole[] = [];
  private heavyRolesList: LibraryVehicleRole[] = [];
  private bucketCounts = new Map<LibraryVehicleRole, number>();
  private trafficVisible = true;
  /** stop lines, crosswalks, signals and stop signs, from the sim's junction control */
  readonly junctions: IntersectionLayer;
  private t = 0;
  private stepAcc = 0;
  private hiddenSkip = 0;
  private _m4 = new THREE.Matrix4();
  private _near: number[] = [];
  private _q = new THREE.Quaternion();
  private _up = new THREE.Vector3(0, 1, 0);
  private _sc = new THREE.Vector3(1, 1, 1);
  private _p = new THREE.Vector3();
  private _col = new THREE.Color();
  private groundCache = new Float32Array(320 * 3); // [lastX, lastZ, cachedY] per slot

  constructor(private plan: SimPlan, private o: { streetHeight?: (id:string,x:number,z:number)=>number|null; ground: (x: number, z: number) => number; carGround?: (x: number, z: number) => number; water: (x: number, z: number) => boolean; keepOut?: (x: number, z: number) => boolean; /** a road's footprint as built: no station building or freight shed on it */ buildingKeepOut?: (x: number, z: number) => boolean; roadDist?: (x: number, z: number) => number; /** where a crosswalk may be painted (city and town streets, off the race courses) */ crosswalkOk?: (x: number, z: number) => boolean }) {
    this.group.name = 'sim-layer';
    const isMidGpuInit = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
    this.world = new SimWorld({ roads: plan.data.roads, zones: plan.data.zones, services: plan.data.services, rail: plan.net, airport: plan.L, water: o.water, maxCars: isMidGpuInit ? 64 : 136, downtown: plan.tall?.length ? denseArea(plan.tall) : undefined });
    this.junctions = buildIntersections(this.world.signals, this.world.graph, o.carGround ?? o.ground, o.keepOut, o.crosswalkOk);
    this.group.add(this.junctions.group);
    this.rail = plan.net ? buildRailScenes({ net: plan.net, sim: this.world.trains, ground: o.ground, surface: o.carGround, keepOut: o.buildingKeepOut, roadDist: o.roadDist }) : null;
    this.airport = plan.L ? buildAirportScenes({ L: plan.L, sim: this.world.air, ga: this.world.ga, ground: o.ground }) : null;
    if (typeof window !== 'undefined') (window as unknown as { apexAirport?: unknown }).apexAirport = { scenes: this.airport, sim: this.world.air, ga: this.world.ga };   // the dev console's handle on the airport
    if (this.rail) this.group.add(this.rail.group);
    // the railway's fixed scenery (track, stations, boards, crossings: 1,800 objects) is placed once and not walked again; the trains keep moving
    // (playkit/render/stillSubtrees.ts, ?still=0 leaves it out)
    if (this.rail && typeof location !== 'undefined' && !location.search.includes('still=0')) markStillChildren(this.rail.group, { fix: true, except: (c) => c.name === 'trains' });
    if (this.airport) this.group.add(this.airport.group);
    this.carGroup.name = 'sim-library-traffic';
    this.group.add(this.carGroup);
    this.groundCache.fill(-1e9);
    // Load real 3D Car Library models: cap to 10 diverse vehicle classes on WebGPU iGPUs (saves 16 redundant InstancedMesh draw calls!)
    void loadCarLibraryModels().then((models) => {
      const heavyRoles = new Set<LibraryVehicleRole>(['truck', 'semi', 'bus', 'tow', 'hauler', 'carrier', 'tactical']);
      const isMidGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
      // Keep rich traffic visual variety while capping InstancedMesh bucket draw calls (12 roles on high vs 26 previously -> saves ~14 draw calls in heavy downtown traffic!)
      const roles: LibraryVehicleRole[] = isMidGpu
        ? ['sedan', 'suv', 'pickup', 'muscle', 'truck']
        : ['sedan', 'suv', 'coupe', 'pickup', 'van', 'taxi', 'police', 'sport_gt', 'muscle', 'ev_sedan', 'truck', 'bus'];
      this.carRoles.length = 0;
      this.heavyRolesList.length = 0;
      for (const role of roles) {
        const mod = models.get(role);
        if (!mod) continue;
        const mat = createTrafficLibraryMaterial(role, mod.size);
        const cap = heavyRoles.has(role) ? 32 : 48;
        const im = new THREE.InstancedMesh(mod.geometry, mat, cap);
        im.frustumCulled = false;
        im.count = 0;
        im.castShadow = false;
        im.receiveShadow = true;
        this.carBuckets.set(role, im);
        this.carGroup.add(im);
        if (heavyRoles.has(role)) this.heavyRolesList.push(role);
        else this.carRoles.push(role);
      }
      this.carGroup.visible = this.trafficVisible;
      const detail = streetCars();
      if (detail) { this.group.add(detail.group); void startsOnFullTier().then((full) => detail.load((r) => models.get(r)?.geometry, !full)); }   // the textured cars, near the camera
    });
  }

  /** true within r metres of a rail line or the airfield: nothing grows or is built there */
  near(x: number, z: number, r: number): boolean { return !!(this.rail?.near(x, z, r) || this.airport?.inside(x, z, r) || this.junctions.near(x, z, r)); }
  get surfaces(): THREE.Mesh[] { return this.airport?.surfaces ?? []; }

  /** public traffic is off on a closed circuit: the cars are hidden (the sim keeps running) while a race or time trial is on */
  setPublicTraffic(on: boolean): void { this.trafficVisible = on; this.carGroup.visible = on; if (!on) { streetCars()?.beginMoving(); streetCars()?.endMoving(); } }

  /**
   * Map Overview mode: hides close-up AI traffic cars & road intersections to keep 60 FPS,
   * while keeping the operating Railroad (3 lines, 8 stations, live Freight & Passenger trains!)
   * and Halcyon International Airport (Runway 09/27, Terminal, Hangars, live Flights!) VISIBLE!
   */
  setMapOverview(on: boolean): void {
    this.group.visible = true;
    this.carGroup.visible = !on && this.trafficVisible;
    const detail = streetCars(); if (detail) detail.group.visible = !on;
    this.junctions.group.visible = !on;
    if (this.rail) this.rail.group.visible = true;
    if (this.airport) this.airport.group.visible = true;
  }

  /** Lightweight 60-FPS Map Overview step: advances live Freight/Passenger Trains and Scheduled Flights without stepping street cars. */
  updateTransitOnly(dt: number): void {
    this.t += dt;
    const stepDt = Math.min(dt, 0.1);
    this.world.trains?.step(stepDt);
    this.world.air?.step(stepDt);
    this.world.ga?.step(stepDt);
    this.rail?.update(this.t, stepDt);
    this.airport?.update(this.t, stepDt);
  }

  update(dt: number, cam: THREE.Vector3): void {
    this.t += dt;
    streetCars()?.updateParked(cam);
    this.rail?.update(this.t, dt, cam);
    if (this.airport) {
      // Distance-cull Halcyon Airport's terminals, hangars & parked jets when driving > 3.2 km away (e.g. Downtown Ironport)
      const airportNear = Math.hypot(cam.x - CENTRE[0], cam.z - CENTRE[1]) < 3200;
      if (this.airport.group.visible !== airportNear) this.airport.group.visible = airportNear;
      if (airportNear) this.airport.update(this.t, dt, cam);
    }
    // During closed-circuit races when public traffic is hidden, throttle background traffic stepping to 15 Hz so it never competes with race-start frame times
    if (!this.trafficVisible || this.carBuckets.size === 0) {
      this.stepAcc += dt;
      if (++this.hiddenSkip < 4) return;
      this.hiddenSkip = 0;
      const stepDt = Math.min(this.stepAcc, 0.1);
      this.stepAcc = 0;
      this.world.setFocus(cam.x, cam.z);
      this.world.step(stepDt);
      this.junctions.update(cam);
      return;
    }

    // In free roam with heavy downtown traffic, cap traffic simulation & matrix upload cleanly at ~30 Hz and cull far cars
    this.stepAcc += dt;
    const isMidGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
    const dense = this.world.cars.length > 40;
    if (dense && this.stepAcc < (isMidGpu ? 1 / 20 : 1 / 34)) return;
    const stepDt = Math.min(this.stepAcc, 0.08);
    this.stepAcc = 0;
    this.world.setFocus(cam.x, cam.z);
    this.world.step(stepDt);
    this.junctions.update(cam);

    const m4 = this._m4, q = this._q, up = this._up, sc = this._sc, p = this._p, col = this._col;
    const gc = this.groundCache;
    const gFn = this.o.carGround ?? this.o.ground;
    const maxVisDist2 = isMidGpu ? 210 * 210 : 280 * 280;
    const counts = this.bucketCounts;
    counts.clear();
    for (const role of this.carBuckets.keys()) counts.set(role, 0);

    // nearest first: when a model's instance slots or the draw budget run out, it is the farthest cars that go (zero per-car array allocations!)
    const list = this.world.cars, near = this._near;
    near.length = 0;
    for (let i = 0; i < list.length; i++) {
      const dx = list[i].x - cam.x, dz = list[i].z - cam.z, d2 = dx * dx + dz * dz;
      if (d2 <= maxVisDist2 && i < 4096) near.push(Math.floor(d2) * 4096 + i);         // packed: whole m^2, then the car's index (its model stays its own)
    }
    near.sort((a, b) => a - b);
    const detail = streetCars();
    detail?.beginMoving();
    const maxDraw = isMidGpu ? 72 : 128;
    const heavyPool = this.heavyRolesList;
    for (let n = 0; n < near.length && n < maxDraw; n++) {
      const i = near[n] % 4096;
      const c = list[i];
      const role: LibraryVehicleRole = c.kind === 'truck'
        ? (heavyPool[i % Math.max(1, heavyPool.length)] ?? 'pickup')
        : this.carRoles[i % Math.max(1, this.carRoles.length)] ?? 'sedan';
      const im = this.carBuckets.get(role);
      if (!im) continue;
      const slot = counts.get(role) ?? 0;

      q.setFromAxisAngle(up, c.yaw);
      sc.set(1, 1, 1);
      const base = i * 3;
      let gy = gc[base + 2];
      if (gy < -1e8 || Math.abs(c.x - gc[base]) + Math.abs(c.z - gc[base + 1]) > 2.2) {
        const road = this.world.graph.edges[c.path[c.pi]]?.road;
        gy = ((road ? this.o.streetHeight?.(road,c.x,c.z) : null) ?? gFn(c.x,c.z)) + 0.03;
        gc[base] = c.x;
        gc[base + 1] = c.z;
        gc[base + 2] = gy;
      }
      p.set(c.x, gy, c.z);
      m4.compose(p, q, sc);
      if (detail?.putMoving(i, role, m4, c.color, Math.floor(near[n] / 4096))) continue;
      if (slot >= im.instanceMatrix.count) continue;
      im.setMatrixAt(slot, m4);
      im.setColorAt(slot, col.setHex(DETAIL_CARS[role]?.own ?? c.color));
      counts.set(role, slot + 1);
    }
    detail?.endMoving();
    for (const [role, im] of this.carBuckets) {
      const cnt = counts.get(role) ?? 0;
      im.count = cnt;
      im.visible = cnt > 0;
      if (cnt > 0) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
  }
}
