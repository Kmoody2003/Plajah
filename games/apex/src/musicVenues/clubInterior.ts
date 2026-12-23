// Inside the Blue Lantern rooms. The room you walk into is the room the channel plays from: the same model (services/jazz/club/clubKit.ts), the same
// drawn surfaces and the same baked light of its own fixtures (public/venues/blue-lantern, written by tools/club), loaded through the same loader the
// channel uses (clubKitMesh.ts). Shaded the way the metro station is: baked light on each surface's colour, and the room itself in the lacquer, the brass
// and the mirror. No sun, no sky, no shadow maps.
//
// The room is built out of sight below the world (as the houses and shops are) and the walker steps in through its street doors. When the channel is
// airing from this room the stage lights are up and the house is full: E takes a seat (the channel's own player). E at the doors goes back out.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraWorldMatrix, clamp, dot, equirectUV, exp2, float, max, min, mix, normalMap, normalWorldGeometry, normalize, positionWorld, reflect, sqrt, texture as tex, uniform, uv, vec3, vec4 } from 'three/tsl';
import { CLUB_VENUES, type ClubVenueId, type ClubVenueSpec } from '../../../../services/jazz/club/clubVenues';
import { CLUB_EMITTERS, buildClubKit, clubTints, type ClubKit, type ClubMat, type V3 } from '../../../../services/jazz/club/clubKit';
import type { ClubBand } from './clubBand';
import { clubChairGeometry, clubGeometries, clubPatronGeometry, loadClubBaked, loadClubSurface, type ClubBaked } from '../../../../services/jazz/club/clubKitMesh';
/* eslint-disable @typescript-eslint/no-explicit-any */

const POCKET_Y = -460;
/** the camera's exposure in the rooms: the eye has come in from the street and settled (the channel's cameras sit lower, with their own stage lights) */
export const CLUB_EXPOSURE = 1.9;
const METAL: Partial<Record<ClubMat, number>> = { brass: 1, mirror: 1, sunburst: 0.7, chevron: 0.25 };
const GLOW: Partial<Record<ClubMat, number>> = { neon: 2.2, amber: 2.4, bulb: 4, lantern: 2.6 };
const CLOTHES = [0x101014, 0x1a1418, 0x14161e, 0x2a1a20, 0x0e1416, 0x3a2a24, 0x241a3a, 0x3a1420];

interface Built { id: ClubVenueId; spec: ClubVenueSpec; kit: ClubKit; group: THREE.Group; house: THREE.Object3D; live: { value: number }; turn: { value: THREE.Vector2 }; baked: boolean }

/** light leaving a surface: the baked light of the house (and of the stage, when it is up) on its colour, and the room in its polish */
function shade(B: ClubBaked, S: { a: THREE.Texture; n: THREE.Texture } | null, tint: V3, metal: number, live: any, turn: any): any {
  return Fn(() => {
    const flat = (v: any): any => vec3(v.x.mul(turn.x).sub(v.z.mul(turn.y)), v.y, v.x.mul(turn.y).add(v.z.mul(turn.x)));   // a world direction in the room's own frame
    let albedo: any = vec3(...tint), rough: any = float(0.6), n: any = normalWorldGeometry;
    if (S) {
      albedo = albedo.mul(tex(S.a, uv()).rgb);
      const nr: any = tex(S.n, uv()).toVar(), xy = nr.xy.mul(2).sub(1);
      rough = nr.z;
      const nv: any = normalMap(vec3(xy.mul(0.5).add(0.5), sqrt(max(0.01, float(1).sub(dot(xy, xy)))).mul(0.5).add(0.5)) as any);
      n = normalize((cameraWorldMatrix as any).mul(vec4(nv, 0)).xyz);
    }
    rough = clamp(rough, 0.04, 1).toVar(); n = n.toVar();
    const luv: any = attribute('uv1', 'vec2');
    let E: any = tex(B.light, luv).rgb.mul(B.lightRange);
    if (B.stage) E = E.add(tex(B.stage, luv).rgb.mul(B.stageRange).mul(live));
    E = E.toVar();
    const v = normalize(cameraPosition.sub(positionWorld)).toVar(), nv = clamp(dot(n, v), 0.02, 1), r: any = flat(normalize(reflect(v.negate(), n)));
    const room: any = (tex(B.env, equirectUV(r)) as any).level(max(rough.mul(6), 1.3)).rgb.mul(B.envRange);
    // split-sum reflectance (Karis' fit), as the station
    const f0 = mix(vec3(0.045), albedo, float(metal)), c0 = rough.mul(-1).add(1), c1 = rough.mul(-0.0275).add(0.0425), a004 = min(c0.mul(c0), exp2(nv.mul(-9.28))).mul(c0).add(c1), A = a004.mul(-1.04).add(rough.mul(-0.572).add(1.04)), Bk = a004.mul(1.04).add(rough.mul(0.022).sub(0.04));
    const open = clamp(dot(E, vec3(0.3, 0.6, 0.1)).mul(9), 0.08, 1);                                              // a corner the light cannot reach reflects little of it
    return albedo.mul(1 - metal).mul(E).add(room.mul(f0.mul(A).add(Bk)).mul(open));
  })();
}

async function build(id: ClubVenueId): Promise<Built> {
  const spec = CLUB_VENUES[id], kit = buildClubKit(spec), tints = clubTints(spec), group = new THREE.Group(); group.name = 'club-' + id;
  const B = await loadClubBaked(id, kit.hash, { stage: true }), geos = clubGeometries(kit, B?.rows), live = uniform(0), turn = uniform(new THREE.Vector2(1, 0));
  const names = Object.keys(geos) as ClubMat[];
  const pics = await Promise.all(names.map((k) => CLUB_EMITTERS.includes(k) ? null : loadClubSurface(k).catch(() => null)));
  names.forEach((k, i) => {
    let m: THREE.Material;
    if (CLUB_EMITTERS.includes(k)) { const e = new GPU.MeshBasicNodeMaterial(); e.colorNode = vec3(...tints[k]).mul(GLOW[k] ?? 2); m = e as unknown as THREE.Material; }
    else if (B) { const e = new GPU.MeshBasicNodeMaterial(); e.colorNode = shade(B, pics[i], tints[k], METAL[k] ?? 0, live, turn); m = e as unknown as THREE.Material; }
    else m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...tints[k]), map: pics[i]?.a ?? null, roughness: 0.6, metalness: METAL[k] ?? 0 });   // no bake to hand: the walker's lamp lights it
    (m as THREE.Material & { fog: boolean }).fog = false; m.name = 'club-' + k;
    const mesh = new THREE.Mesh(geos[k]!, m); mesh.frustumCulled = false; mesh.name = 'club-' + k; group.add(mesh);
  });
  // the chairs, and the house that fills them when there is a show
  const L = kit.layout, mt = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  if (L.chairs.length) {
    const chairs = new THREE.InstancedMesh(clubChairGeometry(), new THREE.MeshStandardMaterial(spec.seating === 'rows' ? { color: spec.palette.velvet, roughness: 0.9 } : { color: 0x4a3226, roughness: 0.4 }), L.chairs.length);
    L.chairs.forEach((c, i) => chairs.setMatrixAt(i, mt.compose(new THREE.Vector3(c.x, 0, c.z), q.setFromAxisAngle(up, c.ry), one)));
    chairs.frustumCulled = false; group.add(chairs);
  }
  const house = new THREE.Group(); house.visible = false; group.add(house);
  if (L.patrons.length) {
    const people = new THREE.InstancedMesh(clubPatronGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), L.patrons.length);
    L.patrons.forEach((p, i) => { people.setMatrixAt(i, mt.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.ry), new THREE.Vector3(p.scale, p.scale, p.scale))); people.setColorAt(i, new THREE.Color(CLOTHES[p.cloth % CLOTHES.length]).multiplyScalar(5)); });
    people.frustumCulled = false; house.add(people);
  }
  return { id, spec, kit, group, house, live, turn, baked: !!B };
}

export interface ClubDoor { clubId: ClubVenueId; name: string; x: number; z: number; yaw: number; door: [number, number] }

export class ClubInteriors {
  active: ClubDoor | null = null;
  private rooms = new Map<ClubVenueId, Promise<Built>>();
  private room: Built | null = null;
  private origin = new THREE.Vector3();
  private theta = 0;
  private fill: THREE.HemisphereLight | null = null;
  private entering = false;
  private band: ClubBand | null = null;
  private isLive = false;

  constructor(private readonly scene: THREE.Object3D, private readonly warm?: (o: THREE.Object3D) => void) {}

  /** fetch and build a room ahead of the doors (called while the walker stands at them) */
  prepare(id: ClubVenueId): Promise<Built> {
    let p = this.rooms.get(id);
    if (!p) { p = build(id); this.rooms.set(id, p); p.catch((e) => { console.warn('[apex] club room failed', id, e); this.rooms.delete(id); }); }
    return p;
  }

  /** through the street doors: where to put the walker, or null if the room could not be built */
  async enter(d: ClubDoor, live: boolean): Promise<{ x: number; y: number; z: number; yaw: number } | null> {
    if (this.active || this.entering) return null;
    this.entering = true;
    try {
      const r = await this.prepare(d.clubId);
      this.room = r; this.active = d; this.theta = d.yaw; this.origin.set(d.x, POCKET_Y, d.z);
      r.turn.value.set(Math.cos(d.yaw), Math.sin(d.yaw));
      r.group.position.copy(this.origin); r.group.rotation.y = d.yaw; r.group.updateMatrixWorld(true);
      this.setLive(live);
      this.scene.add(r.group); this.warm?.(r.group);
      this.fill = new THREE.HemisphereLight(0xffe2c0, 0x2a2430, 1.5); this.scene.add(this.fill);          // the walker and the house have no baked light of their own
      // the band: the channel's own players, on the channel's clock (a chunk of its own: the composer comes with it)
      void import('./clubBand').then(({ ClubBand }) => { this.band ??= new ClubBand(); if (this.room === r) { this.band.setRoom(r.spec); r.group.add(this.band.group); } }).catch((e) => console.warn('[apex] club band failed', e));
      const e = r.kit.layout.entrance, p = this.toWorld(e.x, e.z - 1.2);
      return { x: p.x, y: POCKET_Y, z: p.z, yaw: d.yaw + Math.PI };
    } catch { return null; } finally { this.entering = false; }
  }

  /** back out of the doors: where to put the walker */
  exit(): { x: number; z: number; yaw: number } | null {
    const d = this.active, r = this.room; if (!d || !r) return null;
    this.scene.remove(r.group); if (this.fill) this.scene.remove(this.fill); if (this.band) r.group.remove(this.band.group);
    this.active = null; this.room = null; this.fill = null;
    const dx = d.door[0] - d.x, dz = d.door[1] - d.z, L = Math.hypot(dx, dz) || 1;
    return { x: d.door[0] + dx / L * 1.2, z: d.door[1] + dz / L * 1.2, yaw: Math.atan2(dx, dz) };
  }

  /** the stage lights and the house: up while the channel is airing from this room */
  setLive(on: boolean): void { this.isLive = on; if (this.room) { this.room.live.value = on ? 1 : 0; this.room.house.visible = on; } }

  /** each frame inside: the band plays what the channel is airing */
  update(dt: number, anyRoom = false): void { if (this.room) this.band?.update(dt, Date.now(), this.isLive, anyRoom); }   // anyRoom: the lab seats the band wherever it is

  toWorld(x: number, z: number): THREE.Vector3 {
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    return new THREE.Vector3(this.origin.x + x * c + z * s, this.origin.y, this.origin.z - x * s + z * c);
  }
  toLocal(wx: number, wz: number): { x: number; z: number } {
    const c = Math.cos(this.theta), s = Math.sin(this.theta), dx = wx - this.origin.x, dz = wz - this.origin.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  ground = (): number => POCKET_Y;

  /** the walls, the bandstand's front, the bar and the tables: how deep the walker is in one, and the way into it */
  wall = (x: number, _y: number, z: number): { d: number; ux: number; uz: number } => {
    const r = this.room; if (!r) return { d: 0, ux: 0, uz: 0 };
    const l = this.toLocal(x, z), b = r.kit.layout.bounds, pad = 0.38;
    let d = 0, ux = 0, uz = 0;
    const hit = (dd: number, x1: number, z1: number): void => { if (dd > d) { d = dd; ux = x1; uz = z1; } };
    hit(Math.abs(l.x) - (b.xHalf - pad), Math.sign(l.x), 0);
    hit(l.z - (b.zFront - pad), 0, 1);
    hit(pad - l.z, 0, -1);                                                                                   // the bandstand: the house stays on its side of the footlights
    const bar = r.kit.layout.barCentre;
    if (bar) { const half = Math.min(6.5, r.spec.length * 0.32) / 2 + pad, edge = bar[0] + 0.4 + pad; if (Math.abs(l.z - bar[2]) < half && l.x < edge) hit(Math.min(edge - l.x, half - Math.abs(l.z - bar[2])), edge - l.x < half - Math.abs(l.z - bar[2]) ? -1 : 0, edge - l.x < half - Math.abs(l.z - bar[2]) ? 0 : -Math.sign(l.z - bar[2])); }
    for (const t of r.kit.layout.tableSpots) { const dx = t[0] - l.x, dz = t[2] - l.z, k = Math.hypot(dx, dz); if (k < 0.72 && k > 1e-3) hit(0.72 - k, dx / k, dz / k); }
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    return { d, ux: ux * c + uz * s, uz: -ux * s + uz * c };
  };

  /** is a point outside the room? (the camera's boom stops short of the walls) */
  solid = (x: number, y: number, z: number): boolean => {
    const r = this.room; if (!r) return false;
    const l = this.toLocal(x, z), b = r.kit.layout.bounds;
    return Math.abs(l.x) > b.xHalf - 0.25 || l.z > b.zFront - 0.25 || l.z < b.zBack + 0.25 || y > POCKET_Y + b.height - 0.2 || y < POCKET_Y + 0.15;
  };

  /** keep the camera in the room (its boom would otherwise back out through the wall behind the walker) */
  keepIn(cam: THREE.Vector3): void {
    const r = this.room; if (!r) return;
    const l = this.toLocal(cam.x, cam.z), b = r.kit.layout.bounds, x = Math.max(-b.xHalf + 0.3, Math.min(b.xHalf - 0.3, l.x)), z = Math.max(0.5, Math.min(b.zFront - 0.3, l.z)), w = this.toWorld(x, z);
    cam.x = w.x; cam.z = w.z; cam.y = Math.max(POCKET_Y + 0.4, Math.min(POCKET_Y + b.height - 0.3, cam.y));
  }

  atDoors(walker: { x: number; z: number }): boolean {
    const r = this.room; if (!r) return false;
    const l = this.toLocal(walker.x, walker.z), e = r.kit.layout.entrance;
    return Math.hypot(l.x - e.x, l.z - e.z) < 2.4;
  }

  /** the HUD line inside */
  line(walker: { x: number; z: number }, live: boolean, what: string, next: string): string {
    if (!this.active) return '';
    const door = this.atDoors(walker);
    if (door) return `${this.active.name.toUpperCase()} · E to go outside`;
    return live ? `${this.active.name.toUpperCase()} · LIVE · ${what} · E take a seat` : `${this.active.name.toUpperCase()} · the stage is dark · next show ${next} · E at the doors to leave`;
  }

  /** the rooms are lit by their own fixtures: the sun, the sky and the fog stay outside. Returns the undo. */
  dimWorld(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, scene: THREE.Scene, renderer: { toneMappingExposure: number }): () => void {
    const s = sun.intensity, h = hemi.intensity, e = scene.environmentIntensity, x = renderer.toneMappingExposure, fog = scene.fog;
    sun.intensity = 0; hemi.intensity = 0; scene.environmentIntensity = e * 0.05; renderer.toneMappingExposure = CLUB_EXPOSURE; scene.fog = null;
    return () => { sun.intensity = s; hemi.intensity = h; scene.environmentIntensity = e; renderer.toneMappingExposure = x; scene.fog = fog; };
  }
}
