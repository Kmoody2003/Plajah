// Channel 8.9 Blue Lantern: the club's singer, Vesper Hale (services/singer/voices.ts).
//
// She is on the stand only for her songs. Coming out of the applause before a sung tune she walks
// in from the house, up the bandstand steps at the stage-right corner, and across to a mic stand
// at downstage centre, reaching it as the band counts in; after her song, if the next tune is not
// hers, she walks back off the same way. Back-to-back songs keep her at the mic, and a viewer who
// joins mid-song finds her already there.
//
// At the mic she sings with one hand on the stand; through the instrumental choruses (solos,
// trades, soli, shout) she takes a step back, hands together, and lets the soloist have the light.
//
// Cost: one avatar, posed once a frame with the poser's own walk cycle (a dozen bone turns) or the
// standing pose plus two arm IKs. Nothing is simulated (no cloth, springs or soft body).

import * as THREE from 'three';
import type { SharedInstrumentGeos } from '../../opus/instrumentModels3D';
import {
  createPlaykitMusicianAvatar, posePlaykitMusician, type PlaykitMusicianInstance, type PlaykitPoseFrame,
} from '../../opus/orchestraAvatarCast';
import { LOOK_BY_ID, type OutfitSelection } from '../../../playkit/avatar/wardrobe/catalog';
import type { SectionKind } from '../plan';
import { SINGER_LOOK_SLOT } from './clubCast';
import { buildRibbonMic, disposeGroup, type ClubMats } from './clubInstruments';
import type { ClubVenueSpec } from './clubVenues';

/** Her look: a photographic head from the roster, in a garnet satin evening gown. Her story is
 *  still to be written (Legend of Elohim): only the clothes say anything about her yet. */
const SINGER_LOOK_ID = 'city-woman';
const SINGER_OUTFIT = (hair: string, hairColor: string, brows: string): OutfitSelection => ({
  top: 'gown-top-garnet', bottom: 'gown-skirt-garnet', feet: 'heel-black',
  hair, hairColor, beard: 'none', brows, gear: ['earrings-pearl'],
});

/** Sections where the band plays without her: she steps back from the mic. */
const INSTRUMENTAL: ReadonlySet<SectionKind> = new Set<SectionKind>(['solo', 'trade', 'soli', 'shout']);

const WALK_SPEED = 1.05;      // m/s, an unhurried entrance…
const ENTRANCE_SEC = 7;       // …but never longer than this, however wide the stand (the ballroom's walk is ~10 m)
const STRIDE_M = 1.15;        // metres per full gait cycle
const STEP_BACK = 0.42;       // metres back from the mic in the instrumental choruses
const POLE_L = new THREE.Vector3(0.7, -0.6, -0.3);
const POLE_R = new THREE.Vector3(-0.7, -0.6, -0.2);

export interface SingerFrame {
  t: number;
  dt: number;
  beatSec: number;
  energy: number;
  kind: SectionKind | null;
  playing: boolean;
  applauding: boolean;
}

export class ClubSinger {
  readonly group = new THREE.Group();
  private av: PlaykitMusicianInstance | null = null;
  private loading: Promise<void> | null = null;
  private mic: THREE.Group | null = null;
  private spec: ClubVenueSpec | null = null;
  /** The walk, house → steps → mic, as a polyline with its running length. */
  private path: THREE.Vector3[] = [];
  private lens: number[] = [];
  private total = 0;
  /** Where she is along the path (0 = out in the house, total = at the mic). */
  private s = 0;
  /** Wants to be at the mic. */
  private on = false;
  /** An instant cue waiting for her path and body (the room is laid out after the cue arrives). */
  private snap = false;
  private phase = 0;
  private yaw = 0;
  private back = 0;
  private micSpot = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private disposed = false;
  private lastT = 0;

  constructor(private readonly mats: ClubMats, private readonly geos: SharedInstrumentGeos) {
    this.group.name = 'ClubSinger';
  }

  /** On the stand or walking (the follow spot and cameras may want her). */
  get present(): boolean { return !!this.av && this.s > 0.01; }
  /** At (or stepping back from) the mic. */
  get atMic(): boolean { return this.present && this.s >= this.total - 0.01; }
  /** Walking on or off. */
  get walking(): boolean { return this.present && !this.atMic; }
  /** Walking off (for the slower follow-spot fade). */
  get leaving(): boolean { return this.present && !this.on; }
  /** In a section she sings (at the mic, not stepped back). */
  singing(kind: SectionKind | null): boolean { return this.atMic && this.on && !(kind && INSTRUMENTAL.has(kind)); }
  /** Her head in world space (valid while present). */
  headPos(): THREE.Vector3 { return this.head; }

  /** Load her in the background (call when the band is in, so she is ready before her first song). */
  preload(): Promise<void> {
    if (!this.loading) this.loading = this.load();
    return this.loading;
  }

  private async load(): Promise<void> {
    const look = LOOK_BY_ID.get(SINGER_LOOK_ID);
    const av = await createPlaykitMusicianAvatar({
      rigId: 'conductor', role: 'choir', seated: false, slotIndex: SINGER_LOOK_SLOT, isHero: true,
      mats: this.mats, instrGeos: this.geos, look,
      outfit: look ? SINGER_OUTFIT(look.outfit.hair, look.outfit.hairColor, look.outfit.brows) : undefined,
    });
    if (!av) return;
    if (this.disposed) { av.dispose(); return; }
    if (av.instrument) av.instrument.visible = false;   // the choir folder: she sings without one
    av.container.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    this.av = av;
    av.container.visible = false;
    this.group.add(av.container);
    // the mic at her mouth: measured on her, standing at rest
    av.poser.begin();
    const mouthY = av.poser.pos('head', this.tmpA).y + 0.03;
    this.mic = buildRibbonMic(this.mats, mouthY - 0.12);             // just under her chin: the camera sees her face
    this.group.add(this.mic);
    if (this.spec) this.layout(this.spec);
  }

  /** A new room: the mic stand at downstage centre and the walk from the house up the steps. */
  setVenue(spec: ClubVenueSpec): void {
    const first = !this.spec;
    const changed = this.spec?.id !== spec.id;
    this.spec = spec;
    this.layout(spec);
    // mid-walk when the room changed under her: start the entrance again in this room (an exit is just over)
    if (changed && !first) this.s = this.on && this.s < this.total ? 0 : this.on ? this.total : 0;
  }

  private layout(spec: ClubVenueSpec): void {
    const bw = spec.bandW, dh = spec.deckH;
    // the deck's front edge bulges to z ≈ +0.4 at centre (clubRoom deck shape): she stands just behind
    // the mic, a pace in front of the front line (z −0.55)
    this.micSpot.set(0, dh, -0.12);
    if (this.mic) this.mic.position.set(0, dh, 0.14);
    // the steps sit at the stage-right corner (x = bw/2 − 0.6), from z ≈ 1.03 at the floor up to 0.07
    const sx = bw / 2 - 0.6;
    this.path = [
      new THREE.Vector3(sx + 0.9, 0, 3.3),          // out of the house, from the dark past the tables
      new THREE.Vector3(sx, 0, 1.3),                // the foot of the steps
      new THREE.Vector3(sx, dh, 0.02),              // up the three steps onto the deck
      new THREE.Vector3(sx - 0.5, dh, -0.12),       // onto the stand
      this.micSpot.clone(),                         // across to the mic
    ];
    this.lens = [0];
    for (let i = 1; i < this.path.length; i++) this.lens.push(this.lens[i - 1] + this.path[i].distanceTo(this.path[i - 1]));
    this.total = this.lens[this.lens.length - 1];
    if (this.s > this.total) this.s = this.total;
  }

  /** Walk on (true) or off (false); `instant` puts her there now (a viewer joining mid-song). */
  cue(on: boolean, instant = false): void {
    this.on = on;
    if (on) void this.preload();
    this.snap = instant;
    if (instant && !on) this.s = 0;
  }

  private pointAt(s: number, out: THREE.Vector3): THREE.Vector3 {
    const p = this.path, l = this.lens;
    if (s <= 0) return out.copy(p[0]);
    for (let i = 1; i < p.length; i++) {
      if (s <= l[i]) return out.copy(p[i - 1]).lerp(p[i], (s - l[i - 1]) / Math.max(1e-6, l[i] - l[i - 1]));
    }
    return out.copy(p[p.length - 1]);
  }

  update(f: SingerFrame): void {
    const av = this.av;
    if (!av || !this.spec || !this.path.length) return;
    if (this.snap) { this.s = this.on ? this.total : 0; this.snap = false; }
    const goal = this.on ? this.total : 0;
    const prevS = this.s;
    // wall time, not the renderer's (capped) frame step: she keeps her pace through a slow frame
    const dtw = this.lastT ? Math.min(1, Math.max(0, f.t - this.lastT)) : f.dt;
    this.lastT = f.t;
    const speed = Math.max(WALK_SPEED, this.total / ENTRANCE_SEC);
    const step = speed * dtw;
    this.s = goal > this.s ? Math.min(goal, this.s + step) : Math.max(goal, this.s - step);
    const moving = Math.abs(this.s - prevS) > 1e-5;
    const visible = this.s > 0.01;
    av.container.visible = visible;
    // the stand goes up with her entrance and comes down after her exit
    if (this.mic) this.mic.visible = visible || this.on;
    if (!visible) return;

    // where she stands and which way she faces
    const pos = this.pointAt(this.s, this.tmpA);
    let wantYaw = 0;                                  // the audience is +z
    if (moving) {
      const ahead = this.pointAt(this.s + (goal > prevS ? 0.25 : -0.25), this.tmpB).sub(pos);
      if (ahead.x * ahead.x + ahead.z * ahead.z > 1e-6) wantYaw = Math.atan2(ahead.x, ahead.z);
    }
    let dy = wantYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * (1 - Math.exp(-dtw / 0.28));
    // at the mic: a step back through the instrumental choruses
    const atMic = this.s >= this.total - 0.01;
    const stepBack = atMic && this.on && f.kind !== null && INSTRUMENTAL.has(f.kind) ? 1 : 0;
    this.back += (stepBack - this.back) * (1 - Math.exp(-dtw / 0.6));
    pos.z -= this.back * STEP_BACK;
    av.container.position.copy(pos);
    av.container.rotation.y = this.yaw;

    if (moving || !atMic) {
      // the poser's own gait: a dozen turns a frame
      this.phase += (step / STRIDE_M) * Math.PI * 2;
      av.poser.walk({ phase: this.phase, amp: 0.36, run: false, air: 0, speed, t: f.t });
      av.avatarScene.position.set(0, Math.abs(Math.sin(this.phase)) * 0.012, 0);
      av.face.expression = {};
      av.face.update(f.dt);
    } else {
      const singing = this.singing(f.kind) && f.playing;
      const frame: PlaykitPoseFrame = {
        t: f.t, dt: f.dt, beatPh: (f.t / f.beatSec) * Math.PI * 2, energy: f.energy, active: singing,
        applauding: f.applauding, phase: 0.7,
        smoothFingerPos: 0, smoothBowPos: 0, smoothSlideExt: 0, smoothLeftPianoX: 0, smoothRightPianoX: 0,
        smoothTimpaniYaw: 0, leftPress: 0, rightPress: 0, pizzPluck: 0, spiccatoBounce: 0, vibrato: 0,
        leftStrike: 0, rightStrike: 0, conductorFocusYaw: 0, leadNoteMidi: null,
      };
      // the standing pose (sway, nod, the face singing) with her hands together in front
      posePlaykitMusician(av, frame);
      if (singing && this.mic) {
        // right hand resting on the stand just under the mic, left hand easy at her side, lifting with the phrase
        const poser = av.poser;
        const rootPos = av.avatarScene.position;
        const micLocal = this.tmpB.set(-0.02, 0, 0.25 + this.back * STEP_BACK);   // the stand, in her own frame
        const shaftY = poser.pos('head', this.tmpA).y + rootPos.y - 0.42;   // her hand on the stand at chest height
        micLocal.y = shaftY;
        micLocal.sub(rootPos);
        poser.engageClavicle('right', micLocal);
        poser.ik('rightUpperArm', 'rightLowerArm', 'rightHand', micLocal, POLE_R);
        const lift = 0.06 + f.energy * 0.18 + Math.sin(f.t * 0.9) * 0.03;
        const hip = poser.pos('leftUpperLeg', this.tmpA);   // already in her own (root) frame
        hip.set(hip.x + 0.16, hip.y + 0.05 + lift, hip.z + 0.1 + lift * 0.6);
        poser.engageClavicle('left', hip);
        poser.ik('leftUpperArm', 'leftLowerArm', 'leftHand', hip, POLE_L);
      }
    }
    av.container.updateMatrixWorld(true);
    av.poser.pos('head', this.head);
    av.avatarScene.localToWorld(this.head);
  }

  setShadows(on: boolean): void {
    this.av?.container.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = on; });
  }

  dispose(): void {
    this.disposed = true;
    this.av?.dispose();
    this.av = null;
    if (this.mic) disposeGroup(this.mic);
  }
}
