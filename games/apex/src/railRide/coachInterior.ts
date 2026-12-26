// The observation car as the game draws it: the kit's surfaces with the light baked for them (its own lamps, and the daylight through its windows, mixed by the
// hour), the coach reflected in its own lacquer and brass, window glass that gives the lamps back after dark and carries the rain, and the tunnel's walls
// sliding past outside. One group, placed on the train every frame by ride.ts. No sun, no shadow maps, no lights of its own: about fifteen draws.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { Discard, Fn, attribute, cameraPosition, cameraProjectionMatrix, mrt, cameraWorldMatrix, clamp, dot, equirectUV, exp2, float, floor, fract, max, min, mix, mx_noise_float, normalMap, normalWorldGeometry, normalize, positionLocal, positionWorld, reflect, sin, smoothstep, sqrt, step, texture as tex, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { clubGeometries, loadClubSurface } from '../../../../services/jazz/club/clubKitMesh';
import type { ClubKit, ClubMat } from '../../../../services/jazz/club/clubKit';
import { COACH, COACH_EMITTERS, buildCoachKit, coachTints } from './coachKit';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const COACH_ASSETS = '/venues/observation-car';
const METAL: Partial<Record<ClubMat, number>> = { brass: 1, mirror: 1, chevron: 0.25 };
/** polished flats: their drawn grain would break a reflection into specks */
const SMOOTH = new Set<ClubMat>(['lacquer', 'tableTop', 'darkWood', 'brass', 'mirror']);
const GLOW: Partial<Record<ClubMat, number>> = { neon: 1.5, amber: 1.9 };
interface Baked { hash: string; rows: number; lampsRange: number; dayRange: number; envLampsRange: number; envDayRange: number }

const loader = new THREE.TextureLoader();
async function picture(url: string, env = false): Promise<THREE.Texture> {
  const t = await loader.loadAsync(url); t.colorSpace = THREE.SRGBColorSpace;
  if (env) { t.mapping = THREE.EquirectangularReflectionMapping; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; } else { t.channel = 1; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}

export class CoachInterior {
  /** placed at the coach's middle, its floor at y = 0; +z along the car */
  readonly group = new THREE.Group();
  /** the tunnel's walls: laid along the direction of travel whichever way the coach is turned */
  readonly tunnel = new THREE.Group();
  /** how bright the lamps are, and what the daylight through the windows is (radiance in the world's units) */
  readonly lamps = uniform(1);
  /** the lamps' own glass: steadier than the light they give, so a shade never burns out to a white shape */
  readonly shades = uniform(1);
  /** which way the coach is turned against the way it runs: the rain is blown back */
  readonly along = uniform(1);
  readonly day = uniform(new THREE.Color(1, 1, 1));
  readonly rain = uniform(0);
  /** metres run (the rain and the tunnel's lamps go by with it), and the seconds */
  readonly run = uniform(0);
  readonly time = uniform(0);
  /** the stretch of tunnel alongside, as metres ahead of the coach's middle: from, to */
  readonly bore = uniform(new THREE.Vector2(0, 0));
  private turn = uniform(new THREE.Vector2(1, 0));
  baked = false;
  /** the coach as its passenger's eye sees it, this frame and the last. Kilometres from the map's origin a world position is only good to a millimetre on the
   *  graphics card, which this close is most of a pixel, different every frame: the edges shook, and the smoothing over time turned that into a smear. */
  private near = uniform(new THREE.Matrix4()); private nearClip = uniform(new THREE.Matrix4()); private wasClip = uniform(new THREE.Matrix4()); private fresh = true;

  /** `targets`: what the renderer is drawing into besides the colour (motion, normals), null in a plain draw */
  static async load(targets: () => unknown): Promise<CoachInterior> { const c = new CoachInterior(targets); await c.build(); return c; }
  constructor(private readonly live: () => unknown) {}
  /** While its shaders are built ahead, the coach answers with what the picture draws into, as it was when they were asked for: by the time each one is built the
   *  renderer is between frames and says "nothing", and a shader built for nothing is not the one the picture wants, so all of them were built a second time.
   *  (`onBeforeRender` runs as the parts are gathered, the one moment the renderer still knows.) */
  private held: { is: unknown } | null = null;
  hold(on: boolean): void {
    const held = this.held = on ? { is: null as unknown } : null, note = (): void => { if (held) held.is ??= this.live(); };
    for (const g of [this.group, this.tunnel]) g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { if (on) o.onBeforeRender = note; else delete (o as Partial<THREE.Mesh>).onBeforeRender; } });
  }
  private targets(): unknown { const t = this.live(); return this.held ? this.held.is ?? t : t; }
  /** once a frame, when the camera is where it will be drawn from */
  settle(cam: THREE.PerspectiveCamera): void {
    const mv = (this.near.value as THREE.Matrix4).copy(cam.matrixWorld).invert().multiply(this.group.matrixWorld), clip = this.nearClip.value as THREE.Matrix4, was = this.wasClip.value as THREE.Matrix4;
    was.copy(clip); clip.multiplyMatrices(cam.projectionMatrix, mv); if (this.fresh) { was.copy(clip); this.fresh = false; }
  }
  /** the coach jumped (another train, the other window): no motion from where it was */
  jump(): void { this.fresh = true; }
  private seat(m: GPU.MeshBasicNodeMaterial, clear = false): void {
    const at = vec4(positionLocal, 1), a: any = (this.nearClip as any).mul(at), b: any = (this.wasClip as any).mul(at);
    (m as any).vertexNode = (cameraProjectionMatrix as any).mul(this.near).mul(at);
    const move = a.xy.div(a.w).sub(b.xy.div(b.w)), kept = new Map<string, unknown>();
    Object.defineProperty(m, 'mrtNode', { configurable: true, enumerable: true, set: () => { /* the coach's own */ }, get: () => {
      const names = Object.keys((this.targets() as { outputNodes?: Record<string, unknown> } | null)?.outputNodes ?? {}).filter((n) => n !== 'output' && (clear || n === 'velocity')); if (!names.length) return null;
      const key = names.join(); if (!kept.has(key)) kept.set(key, mrt(Object.fromEntries(names.map((n) => [n, clear ? vec4(0, 0, 0, 0) : move])) as any)); return kept.get(key);
    } });
  }

  /** the heading the reflections are seen in */
  setYaw(yaw: number): void { this.turn.value.set(Math.cos(yaw), Math.sin(yaw)); }

  private async build(): Promise<void> {
    // everything is asked for at once: in three rounds, each stood in line behind the city's own pictures (20 s, 2026-12-26)
    const file = fetch(`${COACH_ASSETS}/coach.json`).then((r) => r.json() as Promise<Baked>), baked = Promise.all([picture(`${COACH_ASSETS}/lamps.webp`), picture(`${COACH_ASSETS}/day.webp`), picture(`${COACH_ASSETS}/env-lamps.webp`, true), picture(`${COACH_ASSETS}/env-day.webp`, true)]);
    baked.catch(() => undefined);
    const kit = buildCoachKit(), tints = coachTints(); for (const k of Object.keys(kit.mats) as ClubMat[]) if (!COACH_EMITTERS.includes(k)) void loadClubSurface(k).catch(() => null);
    const info = await file;
    if (info.hash !== kit.hash) throw new Error(`the coach's light is of an older model (${info.hash} against ${kit.hash}); rebake with tools/coach`);
    const [L, D, EL, ED] = await baked;
    const geos = clubGeometries(kit as unknown as ClubKit, info.rows), names = Object.keys(geos) as ClubMat[], turn = this.turn as any;
    const pics = await Promise.all(names.map((k) => (COACH_EMITTERS.includes(k) ? null : loadClubSurface(k).catch(() => null))));
    const flat = (v: any): any => vec3(v.x.mul(turn.x).sub(v.z.mul(turn.y)), v.y, v.x.mul(turn.y).add(v.z.mul(turn.x)));                  // a world direction in the coach's own frame
    const around = (r: any, lod: any): any => (tex(EL, equirectUV(r)) as any).level(lod).rgb.mul(info.envLampsRange).mul(this.lamps).add((tex(ED, equirectUV(r)) as any).level(lod).rgb.mul(info.envDayRange).mul(this.day));
    names.forEach((k, i) => {
      const e = new GPU.MeshBasicNodeMaterial(), S = pics[i], metal = METAL[k] ?? 0;
      if (COACH_EMITTERS.includes(k)) e.colorNode = vec3(...tints[k]).mul(GLOW[k] ?? 1.6).mul(this.shades);
      else e.colorNode = Fn(() => {
        let albedo: any = vec3(...tints[k]), rough: any = float(0.6), n: any = normalWorldGeometry;
        if (S) {
          albedo = albedo.mul(tex(S.a, uv()).rgb);
          const nr: any = tex(S.n, uv()).toVar(), xy = nr.xy.mul(2).sub(1); rough = nr.z;
          const nv: any = normalMap(vec3(xy.mul(SMOOTH.has(k) ? 0.12 : 0.4).add(0.5), sqrt(max(0.01, float(1).sub(dot(xy, xy)))).mul(0.5).add(0.5)) as any);
          n = normalize((cameraWorldMatrix as any).mul(vec4(nv, 0)).xyz);
        }
        rough = clamp(rough, 0.05, 1).toVar(); n = n.toVar();
        const luv: any = attribute('uv1', 'vec2'), E: any = tex(L, luv).rgb.mul(info.lampsRange).mul(this.lamps).add(tex(D, luv).rgb.mul(info.dayRange).mul(this.day)).toVar();
        const v = normalize(cameraPosition.sub(positionWorld)).toVar(), nv = clamp(dot(n, v), 0.02, 1), room = around(flat(normalize(reflect(v.negate(), n))), max(rough.mul(6), 2.4)).mul(SMOOTH.has(k) && !metal ? 0.55 : 1);
        // split-sum reflectance (Karis' fit), as the station and the club rooms
        const f0 = mix(vec3(0.045), albedo, float(metal)), c0 = rough.mul(-1).add(1), c1 = rough.mul(-0.0275).add(0.0425), a = min(c0.mul(c0), exp2(nv.mul(-9.28))).mul(c0).add(c1), A = a.mul(-1.04).add(rough.mul(-0.572).add(1.04)), B = a.mul(1.04).add(rough.mul(0.022).sub(0.04));
        const seen = clamp(dot(E, vec3(0.3, 0.6, 0.1)).mul(9).div(max((this.lamps as any).mul(0.5).add(dot(this.day as any, vec3(0.3, 0.6, 0.1)).mul(0.5)), 0.05)), 0.1, 1);
        return albedo.mul(1 - metal).mul(E).add(room.mul(f0.mul(A).add(B)).mul(seen));
      })() as any;
      e.name = 'coach-' + k; (e as any).fog = false; this.seat(e);
      const m = new THREE.Mesh(geos[k]!, e as unknown as THREE.Material); m.name = 'coach-' + k; m.frustumCulled = false; m.castShadow = m.receiveShadow = false; this.group.add(m);
    });

    // the glass: adds what it reflects (the lamps, after dark) and the rain on it, and takes nothing away
    const W = COACH.window, H = W.y1 - W.y0, len = COACH.pitch * COACH.bays, glass = new GPU.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); (glass as any).fog = false; glass.name = 'coach-glass';
    glass.colorNode = Fn(() => {
      const n: any = normalWorldGeometry, v = normalize(cameraPosition.sub(positionWorld)), side = step(0, dot(n, v)).mul(2).sub(1), N = n.mul(side), nv = clamp(dot(N, v), 0.02, 1);
      const F = float(1).sub(nv).pow(5).mul(0.9).add(0.055), back = around(flat(normalize(reflect(v.negate(), N))), float(0.6)).mul(F);
      // rain: beads that sit, and streaks drawn back along the pane by the train's own wind
      const p: any = vec2((positionLocal as any).z.mul(this.along), (positionLocal as any).y).toVar(), t: any = this.time, w = clamp((this.rain as any).mul(1.3), 0, 1);
      const cell = p.mul(vec2(27, 27)).add(vec2(floor(p.y.mul(27)).mul(0.37), 0)), id: any = floor(cell), rnd: any = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5)), q: any = (fract(cell) as any).sub(0.5).sub(vec2(rnd.sub(0.5).mul(0.62), (fract(rnd.mul(17)) as any).sub(0.5).mul(0.62)) as any);
      const bead = smoothstep(fract(rnd.mul(53)).mul(0.13).add(0.05), 0.02, q.length()).mul(step(0.4, fract(rnd.mul(29)))).mul(smoothstep(-0.12, 0.12, q.y).mul(0.7).add(0.3));
      const sl = p.y.mul(38).sub(p.x.mul(8)), lane = floor(sl), lr = fract(sin(lane.mul(91.7)).mul(4375.5)), head = fract(p.x.mul(0.45).add(t.mul(lr.mul(0.5).add(0.35))).add(lr.mul(7))), streak = smoothstep(0.35, 0, fract(sl).sub(0.5).abs()).mul(smoothstep(0.86, 1, head)).mul(step(0.45, lr)).mul(mx_noise_float(p.mul(30)).mul(0.5).add(0.75));
      return back.add((this.day as any).mul(0.2).add((this.lamps as any).mul(vec3(0.05, 0.035, 0.02))).mul(bead.mul(0.6).add(streak)).mul(w));
    })() as any;
    this.seat(glass, true);
    for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(len, H).rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2).translate(s * (COACH.half + 0.075), (W.y0 + W.y1) / 2, 0), m = new THREE.Mesh(g, glass as unknown as THREE.Material); m.name = 'coach-glass'; m.frustumCulled = false; m.renderOrder = 40; this.group.add(m); }

    // the tunnel: a wall each side, only where there is one alongside, its ribs, its cable run and its lamps going by
    const wall = new GPU.MeshBasicNodeMaterial({ side: THREE.DoubleSide }); (wall as any).fog = false; wall.name = 'coach-tunnel';
    wall.colorNode = Fn(() => {
      const p: any = positionLocal, z: any = p.z, y: any = p.y, s = z.add(this.run), b: any = this.bore;
      Discard(z.lessThan(b.x).or(z.greaterThan(b.y)));
      const rib = smoothstep(0.42, 0.46, fract(s.div(3)).sub(0.5).abs()), stone = mx_noise_float(vec2(s.mul(0.9), y.mul(1.6))).mul(0.35).add(mx_noise_float(vec2(s.mul(5), y.mul(7))).mul(0.18)).add(0.75), wet = smoothstep(0.1, 0.7, mx_noise_float(vec2(s.mul(0.7), y.mul(0.12))));
      const d = fract(s.div(14)).sub(0.5).mul(14), dy = y.sub(2.1), r2 = d.mul(d).mul(0.55).add(dy.mul(dy)), pool = float(1).div(r2.mul(1.6).add(0.5));
      const cable = smoothstep(0.03, 0.02, y.sub(1.45).abs()).add(smoothstep(0.02, 0.012, y.sub(1.32).abs())), lamp = smoothstep(0.2, 0.17, d.abs()).mul(smoothstep(0.075, 0.06, dy.abs()));
      const base = vec3(0.2, 0.19, 0.175).mul(stone).mul(rib.mul(-0.45).add(1)).mul(wet.mul(-0.4).add(1)).mul(cable.clamp(0, 1).mul(-0.75).add(1));
      return base.mul(pool.mul(vec3(1, 0.66, 0.34)).mul(0.9).add(0.03)).add(lamp.mul(vec3(1, 0.7, 0.36)).mul(3)).mul(this.lamps);
    })() as any;
    for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(90, 9).rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2).translate(s * 2.5, 2.4, 0), wall as unknown as THREE.Material); m.name = 'coach-tunnel'; m.frustumCulled = false; this.tunnel.add(m); }
    this.tunnel.visible = false;
    this.baked = true;
  }
}
