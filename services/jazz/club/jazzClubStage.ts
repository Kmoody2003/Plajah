// Channel 8.9 Blue Lantern: the 3D club behind the channel's on-screen graphics.
//
// Low-light Art Deco jazz club: the room dim and blue, the bandstand under warm spots, the soloist
// in a follow spot, haze in the beams, a slow broadcast camera. Rooms: clubRoom.ts (one deco room,
// dressed per stop venue); band: clubCast.ts; lights: clubLighting.ts; cameras:
// clubCameraDirector.ts.
//
// The audio render shares this machine's CPU and is tight (broadway renders at ~1.17× real time),
// so this stage is built to stay out of its way:
//   • film cadence: 24 rendered frames a second, not 60 (as the Opus hall settled on);
//   • no post-processing (the Opus hall's DoF composer + soft shadows of every player measured
//     4–5 s main-thread stalls); glows are additive sprites, haze is billboards and beam cones;
//   • a fixed pool of six lights, at most one shadow (the follow spot, on its one player, top tier only);
//   • merged static geometry, instanced props, small canvas textures;
//   • a frame-cost governor that sheds shadows, resolution, pose rate and frame rate in steps when
//     frames run long, and can step back up when there is room;
//   • the scene is built in slices with yields, and musicians load one at a time.
// It drives itself from JazzPlayer's animation frame: `frame()` is cheap when no frame is due.

import * as THREE from 'three';
import { sampleLiveNotesAt } from '../../opus/liveNoteTracker';
import type { OpusNoteEvent, OpusRigId } from '../../opus/types';
import type { TuneMarker } from '../composer';
import type { JazzStyle } from '../styles';
import type { VirtualBandPerformance } from '../virtualBandDirector';
import { ClubCameraDirector, type ClubAnchors } from './clubCameraDirector';
import { ClubCast, DRUM_RIGS } from './clubCast';
import { AT_REST, ON_CAMERA, TuneParts } from './clubParts';
import { createClubMats, type ClubMats } from './clubInstruments';
import { ClubLights } from './clubLighting';
import { buildClubRoom, type ClubRoom } from './clubRoom';
import { ClubSinger } from './clubSinger';
import { clubVenueFor, type ClubVenueId, type ClubVenueSpec } from './clubVenues';

export interface ClubTune {
  id: string;
  venue: string;
  style: JazzStyle | null;
  bpm: number;
  events: readonly OpusNoteEvent[];
  markers: readonly TuneMarker[];
  performance?: VirtualBandPerformance;
}

export interface ClubFrameInput {
  /** Seconds into the tune (audio clock). */
  tSec: number;
  playing: boolean;
  applauding: boolean;
  energy: number;
  chairLevels: Partial<Record<OpusRigId, number>>;
}

export interface ClubStats {
  level: number;
  costMs: number;
  intervalMs: number;
  calls: number;
  triangles: number;
  shot: string;
  venue: string;
  bodies: number;
}

// 30 fps is an exact 2:1 divisor of 60 Hz (and 4:1 of 120 Hz), avoiding 24 fps 3:2 pulldown judder.
const CADENCE = [30, 30, 24, 24, 18];
const SCALE = [1, 1, 0.8, 0.67, 0.6];

function gpuTier(renderer: THREE.WebGLRenderer): 'low' | 'mid' | 'high' {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
    if (/swiftshader|llvmpipe|software|basic render/.test(name)) return 'low';
    if (/nvidia|geforce|rtx|radeon rx|radeon pro|quadro rtx/.test(name)) return 'high';
    return 'mid'; // Intel UHD / Iris / Arc iGPU, Apple, Adreno, Mali
  } catch {
    return 'mid';
  }
}

function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  // a dark room with blue cove strips and a few warm lamps, for reflections on brass, lacquer,
  // the bar mirror and the cymbals
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x020308);
  const box = new THREE.Mesh(new THREE.BoxGeometry(12, 5, 16), new THREE.MeshBasicMaterial({ color: 0x05070f, side: THREE.BackSide }));
  env.add(box);
  const strip = (color: number, k: number, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
    m.position.set(x, y, z);
    env.add(m);
  };
  strip(0x3a6bff, 3, 10, 0.08, 0.08, 0, 2.3, -6);
  strip(0x3a6bff, 3, 10, 0.08, 0.08, 0, 2.3, 6);
  strip(0x3a6bff, 3, 0.08, 0.08, 14, -5, 2.3, 0);
  strip(0x3a6bff, 3, 0.08, 0.08, 14, 5, 2.3, 0);
  for (let i = 0; i < 6; i++) strip(0xffa860, 6, 0.25, 0.25, 0.25, (i % 3 - 1) * 3, 0.6, (i < 3 ? -1 : 1) * 3);
  strip(0xffe0b0, 10, 1.2, 0.2, 0.6, 0, 2.4, -2);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.035);
  pm.dispose();
  env.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  });
  return rt.texture;
}

export class JazzClubStage {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.08, 80);
  private readonly lights = new ClubLights();
  private readonly director = new ClubCameraDirector();
  private readonly mats: ClubMats;
  private cast: ClubCast;
  private singer: ClubSinger;
  private singerTimer = 0;
  private readonly rooms = new Map<ClubVenueId, Promise<ClubRoom>>();
  private room: ClubRoom | null = null;
  private spec: ClubVenueSpec = clubVenueFor('blue-cellar');
  private tune: ClubTune | null = null;
  private parts: TuneParts | null = null;
  private lineupKey = '';
  private readonly envMap: THREE.Texture;
  private readonly resizeObs: ResizeObserver;
  private disposed = false;
  private tier: 'low' | 'mid' | 'high';
  private level = 1;
  private minLevel = 1;
  private nextAt = 0;
  private lastFrameMs = 0;
  private lastRenderMs = 0;
  private costEma = 4;
  private intervalEma = 42;
  private levelChangedMs = 0;
  private frameNo = 0;
  private sectionIdx = -1;
  private sectionAt = 0;
  private lastShot = '';
  private firstFrame = false;
  private hasPart: (rig: OpusRigId) => boolean = () => true;
  /** Called once, after the first frame is on screen with a room in it. */
  onReady: (() => void) | null = null;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.tier = gpuTier(this.renderer);
    this.minLevel = this.tier === 'high' ? 0 : this.tier === 'mid' ? 1 : 2;
    if ((navigator.hardwareConcurrency || 8) <= 4) this.minLevel = Math.min(3, this.minLevel + 1);
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('clubLevel') : null;
    if (q !== null && /^[0-4]$/.test(q)) this.minLevel = Number(q);
    this.level = this.minLevel;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = true;
    const el = this.renderer.domElement;
    el.style.width = '100%';
    el.style.height = '100%';
    el.style.display = 'block';
    container.appendChild(el);
    this.envMap = buildEnvironment(this.renderer);
    this.scene.environment = this.envMap;
    this.scene.background = new THREE.Color(0x05070f);
    this.scene.fog = new THREE.FogExp2(0x070b1a, 0.04);
    this.scene.add(this.lights.group);
    this.mats = createClubMats(undefined);
    this.cast = new ClubCast(this.mats);
    this.scene.add(this.cast.group);
    this.singer = new ClubSinger(this.mats, this.cast.instrGeos);
    this.scene.add(this.singer.group);
    this.applyLevel();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
  }

  /** A new tune: the right room, the band seated, the stop's accent on the neon. */
  async setTune(tune: ClubTune): Promise<void> {
    this.tune = tune;
    this.parts = new TuneParts(tune.events);
    this.sectionIdx = -1;
    const spec = clubVenueFor(tune.venue);
    const room = await this.roomFor(spec);
    if (this.disposed || this.tune !== tune) return;
    if (this.room !== room) {
      if (this.room) this.scene.remove(this.room.group);
      this.room = room;
      this.spec = spec;
      this.scene.add(room.group);
      // what the horns and the lacquer reflect is this room, as its own light left it
      const env = room.environment(this.renderer);
      this.scene.environment = env ? env.texture : this.envMap;
      this.scene.environmentIntensity = env ? env.intensity : 1;
      this.lights.setVenue(spec);
      (this.scene.fog as THREE.FogExp2).density = spec.haze;
      (this.mats.bandFront as THREE.MeshStandardMaterial).map = (room.group.userData.bandFront as THREE.Texture) ?? null;
      (this.mats.bandFront as THREE.MeshStandardMaterial).needsUpdate = true;
    }
    this.singer.setVenue(spec);
    // Warm the singer once the front line has started loading, ready for her first song without waiting 12 s
    if (!this.singerTimer) this.singerTimer = window.setTimeout(() => { if (!this.disposed) void this.singer.preload(); }, 4500);
    room.setAccent(tune.style?.look.glow ?? '#6aa0ff');
    const rigs = [...new Set(tune.events.map((e) => e.rig))].sort();
    const key = `${spec.id}|${rigs.join(',')}`;
    if (key !== this.lineupKey) {
      this.lineupKey = key;
      const drums = tune.style?.drums;
      this.cast.setLineup(spec, rigs, {
        bigBand: !!tune.style?.sections,
        maxBodies: this.tier === 'high' ? 16 : this.tier === 'mid' ? 12 : 8,
        drumsEra: drums === 'twenties' ? 'twenties' : drums === 'bebop' || drums === 'straight' ? 'modern' : 'swing',
      });
    }
  }

  private roomFor(spec: ClubVenueSpec): Promise<ClubRoom> {
    let p = this.rooms.get(spec.id);
    if (!p) {
      p = buildClubRoom(spec, () => new Promise((r) => setTimeout(r, 0)));
      this.rooms.set(spec.id, p);
    }
    return p;
  }

  /** The singer walks on (true) or off (false) now; `instant` puts her there (a viewer joining mid-song). */
  cueSinger(on: boolean, instant = false): void {
    this.singer.cue(on, instant);
  }

  /** Warm the next stop's room in the background (between tunes), so the swap is instant. */
  prewarm(venue: string): void {
    void this.roomFor(clubVenueFor(venue));
  }

  private resize(): void {
    const w = Math.max(2, this.container.clientWidth || 1280);
    const h = Math.max(2, this.container.clientHeight || 720);
    const dpr = Math.min(window.devicePixelRatio || 1, this.level === 0 ? 1.5 : 1);
    this.renderer.setPixelRatio(dpr * SCALE[this.level]);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private applyLevel(): void {
    const shadows = this.level === 0;
    this.lights.setShadows(shadows);
    this.cast.setShadows(shadows);
    this.singer.setShadows(shadows);
    this.renderer.shadowMap.enabled = shadows;
    this.resize();
  }

  stats(): ClubStats {
    return {
      level: this.level,
      costMs: Math.round(this.costEma * 10) / 10,
      intervalMs: Math.round(this.intervalEma),
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      shot: this.lastShot,
      venue: this.spec.id,
      bodies: this.cast.seatList.filter((s) => s.av).length,
    };
  }

  /** Call every animation frame; renders when a frame is due at the stage's cadence. */
  frame(nowMs: number, inp: ClubFrameInput): void {
    if (this.disposed || !this.room) return;
    const period = 1000 / CADENCE[this.level];
    if (nowMs < this.nextAt) return;
    this.nextAt = nowMs - this.nextAt > period * 3 ? nowMs + period : this.nextAt + period;
    const t0 = performance.now();
    // a gap of over three periods is a stall (an avatar being dressed, a hidden tab), not the GPU running behind:
    // left in, the loading stalls pinned the governor at its lowest level for good
    const gap = nowMs - this.lastRenderMs;
    if (this.lastRenderMs && gap < period * 3) this.intervalEma += (gap - this.intervalEma) * 0.08;
    this.lastRenderMs = nowMs;
    const wall = nowMs / 1000;
    const dt = Math.min(0.25, Math.max(0.001, wall - (this.lastFrameMs || wall - period / 1000)));
    this.lastFrameMs = wall;
    this.frameNo++;

    const tune = this.tune;
    const st = tune?.style ?? null;
    const bpm = tune?.bpm ?? 100;
    const beatSec = 60 / bpm;
    const tSec = inp.tSec;
    const beat = ((tSec / beatSec) % 1 + 1) % 1;
    const playing = inp.playing && !!tune;

    // where we are in the tune
    let mIdx = -1;
    if (tune) for (let i = 0; i < tune.markers.length; i++) if (tSec >= tune.markers[i].at - 0.05) mIdx = i;
    const marker = mIdx >= 0 ? tune!.markers[mIdx] : null;
    if (mIdx !== this.sectionIdx) {
      this.sectionIdx = mIdx;
      this.sectionAt = wall;
    }
    const sectionAge = marker ? Math.max(0, tSec - marker.at) : wall - this.sectionAt;

    // who is featured: the marker's soloist; the lead in heads; trades swing to the drummer
    let focusRig: OpusRigId | null = marker?.soloist ?? null;
    if (!focusRig && marker && st && ['head', 'headOut', 'verse', 'tag', 'ensemble', 'intro', 'ending', 'soli'].includes(marker.kind)) focusRig = st.lead;
    if (marker?.kind === 'trade' && Math.floor(sectionAge / (beatSec * 16)) % 2 === 1) focusRig = 'jzSnare';
    if (focusRig && !this.cast.seatOf(focusRig)) focusRig = null;
    // the camera and the follow spot only go to someone who has the music: if the marked player is laying out (a piano intro,
    // a strolling chorus, a break), the light goes to whoever is playing the most just now, front line first
    const parts = this.parts;
    const chairs = (rig: OpusRigId): readonly OpusRigId[] => (DRUM_RIGS.includes(rig) ? DRUM_RIGS : [rig]);
    const hasPart = (rig: OpusRigId): boolean => !parts || !playing || parts.soundsAny(chairs(rig), tSec - ON_CAMERA.back, tSec + ON_CAMERA.ahead);
    this.hasPart = hasPart;
    if (focusRig && !hasPart(focusRig)) {
      let best: OpusRigId | null = null, bestN = 0;
      for (const s of this.cast.seatList) {
        if (!s.av || s.kind === 'drums' || !hasPart(s.rig)) continue;
        const n = parts!.onsets(s.rig, tSec - 1, tSec + 4) * (s.frontLine ? 3 : s.kind === 'bass' ? 0.5 : 1);
        if (n > bestN) { bestN = n; best = s.rig; }
      }
      focusRig = best;
    }
    const resting = (rig: OpusRigId): boolean => !!parts && !parts.soundsAny(chairs(rig), tSec - AT_REST.back, tSec + AT_REST.ahead);
    const nextIn = (rig: OpusRigId): number => (parts ? Math.min(...chairs(rig).map((r) => parts.nextIn(r, tSec))) : Infinity);

    const live = tune && playing ? sampleLiveNotesAt(tune.events, tSec) : {};
    this.cast.update({
      t: wall, tSec, dt, beat, beatSec, energy: inp.energy, live, chairLevels: inp.chairLevels, focusRig, resting, nextIn,
      playing, applauding: inp.applauding, brushes: st?.drums === 'brushes', perfLevel: this.level, frameNo: this.frameNo,
      performance: tune?.performance,
    });

    this.singer.update({
      t: wall, dt, beatSec, energy: inp.energy, kind: marker?.kind ?? null, playing, applauding: inp.applauding,
    });

    // the singer takes the light while she walks and while she sings (the lead horn lays out under her)
    const sg = this.singer;
    const singerLit = sg.present && (sg.walking || sg.leaving || sg.singing(marker?.kind ?? null));
    const focus = singerLit ? sg.headPos() : this.cast.headOf(focusRig);
    const anchors = this.anchors(focus, singerLit ? null : focusRig);
    if (singerLit) { anchors.focusKind = 'horn'; anchors.focusKey = 'singer'; }
    this.lights.update({
      t: wall, dt, energy: inp.energy, beat, kind: marker?.kind ?? null, sectionAge, focus,
      standCentre: anchors.standCentre, playing, applauding: inp.applauding,
      // picked up as she enters, a slow fade as she leaves
      follow: sg.leaving ? { level: 0, fadeSec: 2.6 } : sg.walking ? { level: 0.85, fadeSec: 1.0 } : undefined,
    });
    const cam = this.director.update({
      t: wall, dt, spec: this.spec, bounds: this.room.bounds, anchors, sectionIndex: mIdx, kind: marker?.kind ?? null,
      barSec: beatSec * 4, sectionAge, energy: inp.energy, applauding: inp.applauding, playing,
    });
    this.lastShot = cam.shot;
    this.camera.position.copy(cam.position);
    this.camera.lookAt(cam.target);
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.hfovDeg) / 2) / this.camera.aspect));
    if (Math.abs(this.camera.fov - vfov) > 0.01) {
      this.camera.fov = vfov;
      this.camera.updateProjectionMatrix();
    }
    this.room.update(wall, inp.energy, this.camera, beat);

    this.renderer.render(this.scene, this.camera);

    if (!this.firstFrame) {
      this.firstFrame = true;
      this.onReady?.();
    }

    // governor: CPU cost of this frame, and how far behind cadence the frames arrive (GPU-bound)
    const cost = performance.now() - t0;
    this.costEma += (cost - this.costEma) * 0.1;
    const since = nowMs - this.levelChangedMs;
    const late = this.intervalEma > period * 1.5;
    if ((this.costEma > 12 || late) && since > 2500 && this.level < 4) {
      this.level++;
      this.levelChangedMs = nowMs;
      this.applyLevel();
    } else if (this.costEma < 7 && !late && since > 15000 && this.level > this.minLevel) {
      this.level--;
      this.levelChangedMs = nowMs;
      this.applyLevel();
    }
  }

  private anchors(focus: THREE.Vector3 | null, focusRig: OpusRigId | null): ClubAnchors {
    const seats = this.cast.seatList;
    const spec = this.spec;
    const standCentre = new THREE.Vector3(0, spec.deckH + 1.25, -spec.bandD * 0.42);
    // only the players who have a part just now are offered to the director
    const has = this.hasPart;
    const front = seats.filter((s) => s.frontLine && has(s.rig));
    const frontLine = front.length
      ? front.reduce((a, s) => a.add(s.head), new THREE.Vector3()).divideScalar(front.length)
      : null;
    const playingSeat = (s: typeof seats[number] | undefined) => (s && has(s.rig) ? s : undefined);
    const piano = playingSeat(seats.find((s) => s.kind === 'grand' || s.kind === 'upright'));
    const drums = playingSeat(seats.find((s) => s.kind === 'drums'));
    const bass = playingSeat(seats.find((s) => s.kind === 'bass' || s.kind === 'tuba'));
    const rhythmSeats = [piano, drums, bass].filter(Boolean) as typeof seats[number][];
    const rhythm = rhythmSeats.length
      ? rhythmSeats.reduce((a, s) => a.add(s.head), new THREE.Vector3()).divideScalar(rhythmSeats.length)
      : null;
    const fs = this.cast.seatOf(focusRig);
    const focusKind: ClubAnchors['focusKind'] = !fs ? null
      : fs.kind === 'grand' || fs.kind === 'upright' ? 'piano'
        : fs.kind === 'drums' ? 'drums'
          : fs.kind === 'bass' ? 'bass'
            : fs.kind === 'vibes' ? 'mallets'
              : fs.kind === 'guitar' || fs.kind === 'elecGuitar' || fs.kind === 'banjo' ? 'guitar'
                : fs.kind === 'violin' || fs.kind === 'viola' || fs.kind === 'cello' ? 'strings' : 'horn';
    const room = this.room!;
    const roomFocus = room.barCentre ? room.barCentre.clone().add(new THREE.Vector3(1.4, 0, 0)) : new THREE.Vector3(0, 1.1, Math.min(room.bounds.zFront - 2, 8));
    return {
      standCentre, frontLine, focus, focusKind, focusKey: focusRig,
      piano: piano ? piano.head : null, pianoFacing: piano?.pianoFacing ?? null,
      drums: drums ? drums.head : null, bass: bass ? bass.head : null, rhythm, roomFocus,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.resizeObs.disconnect();
    window.clearTimeout(this.singerTimer);
    this.cast.dispose();
    this.singer.dispose();
    this.lights.dispose();
    for (const p of this.rooms.values()) void p.then((r) => r.dispose());
    this.envMap.dispose();
    for (const m of Object.values(this.mats)) (m as THREE.Material).dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

