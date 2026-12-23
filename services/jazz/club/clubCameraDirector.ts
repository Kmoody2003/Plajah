// Channel 8.9 Blue Lantern: the club's TV director. Slow broadcast moves (dolly, slide, crane,
// push-in) and cuts that land on the music: the composer's section markers say when a solo
// starts, who is soloing, when the band trades fours, shouts, or ends. Each shot is a planned
// move from one camera position to another, eased over its hold, so nothing ever whips.
//
// Shot vocabulary for a small room (unlike the Opus hall's 11 concert cameras): a house wide from
// the back, a push-in between the tables, soloist close-up / profile / low hero, the rhythm
// section, the pianist's hands, the drummer, the bass player's hands, a slow crane, the front
// line two-shot, and a reverse onto the room and the bar for the applause.

import * as THREE from 'three';
import type { SectionKind } from '../plan';
import type { ClubVenueSpec } from './clubVenues';

export type ClubShotId =
  | 'house-wide' | 'table-push' | 'solo-close' | 'solo-profile' | 'solo-low' | 'rhythm' | 'piano-hands'
  | 'drums' | 'bass-hands' | 'crane' | 'front-line' | 'room-reverse';

export interface ClubAnchors {
  standCentre: THREE.Vector3;
  /** The players below are given only while they have a part to play (clubParts.ts ON_CAMERA): a player who is laying out is
   *  null here, so no close shot is ever planned on them, and a close shot they are in is left when they stop. */
  frontLine: THREE.Vector3 | null;
  focus: THREE.Vector3 | null;
  /** Who the focus is (a chair, or the singer): a close shot is cut when this changes. */
  focusKey?: string | null;
  /** What kind of player the focus is (picks the close-up). */
  focusKind: 'horn' | 'piano' | 'bass' | 'drums' | 'mallets' | 'guitar' | 'strings' | null;
  piano: THREE.Vector3 | null;
  pianoFacing: THREE.Vector3 | null;
  drums: THREE.Vector3 | null;
  bass: THREE.Vector3 | null;
  rhythm: THREE.Vector3 | null;
  roomFocus: THREE.Vector3;
}

/** The player or group a shot is about, if it is close enough for the viewer to expect them to be playing. */
type Subject = 'focus' | 'piano' | 'drums' | 'bass' | 'frontLine' | 'rhythm';
const SUBJECT: Partial<Record<ClubShotId, Subject>> = {
  'solo-close': 'focus', 'solo-profile': 'focus', 'solo-low': 'focus', 'piano-hands': 'piano', drums: 'drums', 'bass-hands': 'bass', 'front-line': 'frontLine', rhythm: 'rhythm',
};

export interface ClubDirectorInput {
  t: number;
  dt: number;
  spec: ClubVenueSpec;
  bounds: { xHalf: number; zBack: number; zFront: number; height: number };
  anchors: ClubAnchors;
  /** Index of the current section (changes = a cut opportunity) and its kind. */
  sectionIndex: number;
  kind: SectionKind | null;
  /** Seconds per bar (for trades). */
  barSec: number;
  sectionAge: number;
  energy: number;
  applauding: boolean;
  playing: boolean;
}

export interface ClubCameraState {
  position: THREE.Vector3;
  target: THREE.Vector3;
  hfovDeg: number;
  shot: ClubShotId;
  justCut: boolean;
}

interface Plan {
  id: ClubShotId;
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  l0: THREE.Vector3;
  l1: THREE.Vector3;
  mm: number;
  /** Follow the focus with the look target (soloist shots). */
  track: boolean;
  dur: number;
  /** who the shot was planned on (focus shots) */
  focusKey?: string | null;
}

const mmToHfov = (mm: number) => THREE.MathUtils.radToDeg(2 * Math.atan(36 / (2 * mm)));
const ease = (u: number) => u * u * (3 - 2 * u);

const ROTATION: Partial<Record<SectionKind | 'applause' | 'idle', ClubShotId[]>> = {
  intro: ['table-push', 'rhythm', 'house-wide'],
  verse: ['front-line', 'table-push', 'house-wide'],
  head: ['front-line', 'house-wide', 'table-push', 'solo-close', 'crane'],
  headOut: ['front-line', 'table-push', 'house-wide', 'solo-low'],
  ensemble: ['house-wide', 'front-line', 'crane'],
  soli: ['house-wide', 'front-line', 'crane'],
  solo: ['solo-close', 'solo-profile', 'table-push', 'rhythm', 'solo-low', 'house-wide'],
  cadenza: ['solo-close', 'solo-profile', 'solo-low'],
  trade: ['solo-close', 'drums'],
  shout: ['crane', 'house-wide', 'front-line'],
  rideOut: ['house-wide', 'crane', 'front-line'],
  tag: ['front-line', 'house-wide'],
  ending: ['house-wide'],
  applause: ['room-reverse', 'house-wide'],
  idle: ['house-wide', 'table-push', 'room-reverse'],
};

const HOLD: Partial<Record<ClubShotId, number>> = {
  'house-wide': 11, 'table-push': 10, 'solo-close': 10, 'solo-profile': 8, 'solo-low': 8, rhythm: 8,
  'piano-hands': 9, drums: 7, 'bass-hands': 7, crane: 13, 'front-line': 9, 'room-reverse': 7,
};

export class ClubCameraDirector {
  private plan: Plan | null = null;
  private shotStart = 0;
  private lastSection = -1;
  private rot = 0;
  private lastTradeHalf = -1;
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly trackOffset = new THREE.Vector3();
  private hfov = mmToHfov(28);
  private side = 1;

  update(inp: ClubDirectorInput): ClubCameraState {
    const kindKey = inp.applauding ? 'applause' : !inp.playing || !inp.kind ? 'idle' : inp.kind;
    let cut = false;
    const age = inp.t - this.shotStart;
    let want: ClubShotId | null = null;

    if (!this.plan) {
      want = 'house-wide';
    } else if (inp.sectionIndex !== this.lastSection && !inp.applauding) {
      // a new section: cut to its opening shot (a beat late, like a real director), unless we
      // only just cut
      if (age > 2.5) {
        this.rot = 0;
        want = this.firstShotFor(inp.kind, inp.anchors);
      }
    } else if (inp.kind === 'trade' && inp.barSec > 0) {
      // trading fours: soloist for four bars, drummer for four
      const half = Math.floor(inp.sectionAge / (inp.barSec * 4)) % 2;
      if (half !== this.lastTradeHalf && age > 2.8) {
        this.lastTradeHalf = half;
        want = half === 1 && inp.anchors.drums ? 'drums' : 'solo-close';
      }
    } else if (inp.applauding && this.plan.id !== 'room-reverse' && this.plan.id !== 'house-wide' && age > 1.2) {
      want = 'room-reverse';
    }
    if (inp.sectionIndex !== this.lastSection && (want || age > 2.5)) this.lastSection = inp.sectionIndex;

    // the player this shot is on has stopped playing (or the solo has passed to someone else): leave it for whoever has the music now
    if (!want && this.plan && age > 1.6 && !inp.applauding) {
      const sub = SUBJECT[this.plan.id], a = inp.anchors;
      const gone = sub === 'focus' ? !a.focus || (this.plan.focusKey != null && a.focusKey != null && a.focusKey !== this.plan.focusKey)
        : sub === 'piano' ? !a.piano : sub === 'drums' ? !a.drums : sub === 'bass' ? !a.bass : sub === 'frontLine' ? !a.frontLine : sub === 'rhythm' ? !a.rhythm : false;
      if (gone) want = a.focus ? (this.plan.id === 'solo-close' ? 'solo-profile' : 'solo-close') : a.frontLine && this.plan.id !== 'front-line' ? 'front-line' : 'house-wide';
    }

    if (!want && this.plan) {
      const hold = (HOLD[this.plan.id] ?? 9) * (1.05 - 0.3 * Math.min(1, inp.energy));
      if (age >= hold) {
        const list = ROTATION[kindKey as keyof typeof ROTATION] ?? ROTATION.idle!;
        this.rot++;
        want = list[this.rot % list.length];
        if (want === this.plan.id) want = list[(this.rot + 1) % list.length];
      }
    }

    if (want) {
      const next = this.makePlan(want, inp);
      if (next) {
        next.focusKey = SUBJECT[next.id] === 'focus' ? inp.anchors.focusKey ?? null : null;
        this.plan = next;
        this.shotStart = inp.t;
        cut = true;
        this.trackOffset.set(0, 0, 0);
      }
    }

    const p = this.plan!;
    const u = ease(Math.min(1, (inp.t - this.shotStart) / p.dur));
    const desPos = p.p0.clone().lerp(p.p1, u);
    const desLook = p.l0.clone().lerp(p.l1, u);
    if (p.track && inp.anchors.focus) {
      // soloist shots keep the player framed as they sway (a camera op's gentle correction)
      const off = inp.anchors.focus.clone().sub(p.l1).multiplyScalar(0.8);
      off.y *= 0.5;
      this.trackOffset.lerp(off, 1 - Math.exp(-inp.dt / 0.8));
      desLook.add(this.trackOffset);
    }
    this.clampInside(desPos, inp);
    if (cut) {
      this.pos.copy(desPos);
      this.look.copy(desLook);
      this.hfov = mmToHfov(p.mm);
    } else {
      const k = 1 - Math.exp(-inp.dt / 0.35);
      this.pos.lerp(desPos, k);
      this.look.lerp(desLook, k);
      this.hfov += (mmToHfov(p.mm) - this.hfov) * k;
    }
    return { position: this.pos.clone(), target: this.look.clone(), hfovDeg: this.hfov, shot: p.id, justCut: cut };
  }

  private firstShotFor(kind: SectionKind | null, a: ClubAnchors): ClubShotId {
    if (kind === 'solo' || kind === 'cadenza' || kind === 'trade') {
      if (a.focusKind === 'piano' && a.piano) return 'piano-hands';
      if (a.focusKind === 'drums' && a.drums) return 'drums';
      if (a.focusKind === 'bass' && a.bass) return 'bass-hands';
      return 'solo-close';
    }
    if (kind === 'shout' || kind === 'rideOut') return 'crane';
    if (kind === 'ending' || kind === 'tag') return 'house-wide';
    if (kind === 'intro') return a.piano ? 'piano-hands' : 'table-push';
    return a.frontLine ? 'front-line' : 'house-wide';
  }

  private clampInside(p: THREE.Vector3, inp: ClubDirectorInput): void {
    const b = inp.bounds;
    p.x = Math.max(-b.xHalf + 0.35, Math.min(b.xHalf - 0.35, p.x));
    p.y = Math.max(0.5, Math.min(b.height - 0.2, p.y));
    p.z = Math.max(b.zBack + 0.6, Math.min(b.zFront - 0.35, p.z));
  }

  private makePlan(id: ClubShotId, inp: ClubDirectorInput): Plan | null {
    const { spec, bounds, anchors: a } = inp;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const dH = spec.deckH;
    const H = bounds.height;
    const small = spec.width < 9;
    this.side = -this.side;
    const sx = this.side;
    const dur = (HOLD[id] ?? 9) + 3;
    const F = a.focus;
    // camera on the side of the stage nearer the middle, so the soloist faces in to the shot
    const sOf = (x: number) => (x >= 0 ? -1 : 1);
    switch (id) {
      case 'house-wide': {
        const z = Math.min(bounds.zFront - 0.8, small ? 8.4 : 6 + spec.bandW * 0.55);
        const y = Math.min(H - 0.45, dH + (small ? 1.25 : 2.6));
        const p0 = V(-sx * bounds.xHalf * 0.3, y, z);
        return { id, p0, p1: p0.clone().add(V(sx * Math.min(1.6, bounds.xHalf * 0.35), 0.05, -0.5)), l0: a.standCentre.clone().add(V(-sx * 0.3, -0.2, 0)), l1: a.standCentre.clone().add(V(sx * 0.3, -0.2, 0)), mm: small ? 22 : 28, track: false, dur };
      }
      case 'table-push': {
        const z = Math.min(bounds.zFront - 1.6, small ? 5.4 : 4 + spec.bandW * 0.3);
        const p0 = V(sx * Math.min(1.4, bounds.xHalf * 0.3), 1.08, z);
        return { id, p0, p1: p0.clone().add(V(-sx * 0.25, 0.08, -1.3)), l0: a.standCentre.clone().add(V(0, -0.35, 0)), l1: (F ?? a.standCentre).clone().add(V(0, -0.25, 0)), mm: 40, track: false, dur };
      }
      case 'solo-close': {
        if (!F) return this.makePlan('front-line', inp);
        const s = sOf(F.x);
        const p0 = F.clone().add(V(s * 1.25, -0.02, 2.7));
        return { id, p0, p1: p0.clone().add(V(s * 0.45, 0.06, -0.4)), l0: F.clone().add(V(0, -0.14, 0)), l1: F.clone().add(V(0, -0.1, 0)), mm: a.focusKind === 'horn' ? 70 : 62, track: true, dur };
      }
      case 'solo-profile': {
        if (!F) return this.makePlan('house-wide', inp);
        const s = sOf(F.x);
        const p0 = F.clone().add(V(s * 2.5, 0.05, 1.1));
        return { id, p0, p1: F.clone().add(V(s * 2.25, 0.1, 0.55)), l0: F.clone().add(V(0, -0.18, 0)), l1: F.clone().add(V(0, -0.15, 0)), mm: 58, track: true, dur };
      }
      case 'solo-low': {
        if (!F) return this.makePlan('table-push', inp);
        const s = sOf(F.x);
        const p0 = V(F.x + s * 0.7, Math.max(0.9, dH + 0.1), 1.9);
        return { id, p0, p1: p0.clone().add(V(0, 0.3, -0.2)), l0: F.clone().add(V(0, -0.05, 0)), l1: F.clone(), mm: 45, track: true, dur };
      }
      case 'rhythm': {
        if (!a.rhythm) return this.makePlan('house-wide', inp);
        const R = a.rhythm;
        const p0 = V(-sx * spec.bandW * 0.28, dH + 1.45, Math.min(bounds.zFront - 1, 3.4));
        return { id, p0, p1: p0.clone().add(V(sx * 0.9, 0, -0.3)), l0: R.clone(), l1: R.clone().add(V(sx * 0.2, 0, 0)), mm: 42, track: false, dur };
      }
      case 'piano-hands': {
        if (!a.piano) return this.makePlan('rhythm', inp);
        const P = a.piano;
        const f = a.pianoFacing ?? V(1, 0, 0);
        const keys = P.clone().add(f.clone().multiplyScalar(0.42)).add(V(0, -0.5, 0));
        const side = V(-f.z, 0, f.x); // pianist's left
        const p0 = P.clone().add(f.clone().multiplyScalar(0.35)).add(side.clone().multiplyScalar(-1.1)).add(V(0, 0.75, 0));
        if (p0.z < P.z) p0.add(side.clone().multiplyScalar(2.2));
        p0.z = Math.max(p0.z, P.z + 0.6);
        return { id, p0, p1: p0.clone().add(V(0, -0.1, 0)).lerp(keys, 0.12), l0: keys.clone().add(V(0, 0.15, 0)), l1: keys.clone().add(V(0, 0.3, 0)).lerp(P, 0.25), mm: 50, track: false, dur };
      }
      case 'drums': {
        if (!a.drums) return this.makePlan('rhythm', inp);
        const D = a.drums;
        const s = sOf(D.x) || sx;
        const p0 = D.clone().add(V(s * 1.8, 0.05, 2.0));
        return { id, p0, p1: D.clone().add(V(s * 1.45, 0.3, 1.6)), l0: D.clone().add(V(0, -0.45, 0.35)), l1: D.clone().add(V(0, -0.35, 0.3)), mm: 40, track: false, dur };
      }
      case 'bass-hands': {
        if (!a.bass) return this.makePlan('rhythm', inp);
        const B = a.bass;
        const s = sOf(B.x);
        const p0 = B.clone().add(V(s * 1.25, -0.45, 1.75));
        return { id, p0, p1: p0.clone().add(V(-s * 0.2, 0.15, -0.25)), l0: B.clone().add(V(0.2, -0.6, 0.3)), l1: B.clone().add(V(0.2, -0.4, 0.3)), mm: 55, track: false, dur };
      }
      case 'crane': {
        const p0 = V(sx * 0.4, Math.max(0.9, dH * 0.5 + 0.7), Math.min(bounds.zFront - 1, small ? 2.6 : 3.2));
        const p1 = V(-sx * 0.6, Math.min(H - 0.3, dH + (small ? 1.6 : 3.4)), Math.min(bounds.zFront - 1, small ? 6.8 : 8 + spec.bandW * 0.2));
        return { id, p0, p1, l0: a.standCentre.clone().add(V(0, -0.1, 0)), l1: a.standCentre.clone().add(V(0, -0.35, 0)), mm: small ? 22 : 24, track: false, dur: dur + 3 };
      }
      case 'front-line': {
        if (!a.frontLine) return this.makePlan('house-wide', inp);
        const FL = a.frontLine;
        const p0 = V(FL.x + sx * 0.35, dH + 1.25, Math.min(bounds.zFront - 1, 3.3));
        return { id, p0, p1: p0.clone().add(V(-sx * 0.5, 0.05, -0.55)), l0: FL.clone().add(V(0, -0.1, 0)), l1: FL.clone().add(V(0, -0.05, 0)), mm: small ? 38 : 45, track: false, dur };
      }
      case 'room-reverse': {
        const p0 = V(sx * spec.bandW * 0.3, dH + 1.55, 0.2);
        const look = a.roomFocus.clone();
        return { id, p0, p1: p0.clone().add(V(-sx * 0.9, 0, 0.25)), l0: look, l1: look.clone().add(V(-sx * 0.6, 0, 0)), mm: small ? 24 : 30, track: false, dur };
      }
    }
    return null;
  }
}
