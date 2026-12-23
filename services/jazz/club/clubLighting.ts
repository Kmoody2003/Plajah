// Channel 8.9 Blue Lantern: the club's light rig and its operator.
//
// A fixed pool of six lights, so the fragment cost never grows with the room: a dim blue house
// fill (hemisphere), a blue key over the room, a blue back rim from behind the bandshell, three
// warm amber stand spots, and a warm-white follow spot from the back of the room. Everything
// else that glows (table lamps, sconces, neon, footlights) is emissive.
//
// The operator follows the composer's section markers (services/jazz/composer.ts TuneMarker):
// heads bring the stand up warm with the follow spot on the lead; a solo pulls the wash down and
// puts the follow spot on the soloist; trades swing it between the soloist and the drummer every
// four bars; a shout chorus floods the stand and lifts the blue; a cadenza leaves one spot; the
// ending fades to the soloist, then the house comes up a touch for the applause. The singer's
// walk on and off is lit by the stage (jazzClubStage passes `follow`): picked up as she enters,
// a slow fade as she leaves.

import * as THREE from 'three';
import type { SectionKind } from '../plan';
import type { ClubVenueSpec } from './clubVenues';
import { beamTexture } from './clubTextures';

export interface ClubCueInput {
  t: number;
  dt: number;
  energy: number;
  /** 0..1 position in the beat. */
  beat: number;
  kind: SectionKind | null;
  /** Seconds since the current section began. */
  sectionAge: number;
  /** Who the follow spot is on (world head position), or null for no follow spot. */
  focus: THREE.Vector3 | null;
  /** Centre of the band (world), for the wash. */
  standCentre: THREE.Vector3;
  playing: boolean;
  applauding: boolean;
  /** The follow spot's level and fade, set outright (the singer's entrance and exit, which run through the
   *  applause when the spot would otherwise be down). */
  follow?: { level: number; fadeSec: number };
}

interface Beam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

const WASH_BY_KIND: Record<SectionKind, number> = {
  intro: 0.55, verse: 0.5, head: 0.9, ensemble: 0.85, solo: 0.5, soli: 0.8, trade: 0.6,
  shout: 1.0, headOut: 0.9, rideOut: 1.0, tag: 0.8, cadenza: 0.14, ending: 0.65,
};
const FOLLOW_BY_KIND: Record<SectionKind, number> = {
  intro: 0.55, verse: 0.75, head: 0.7, ensemble: 0.55, solo: 1.0, soli: 0.7, trade: 0.95,
  shout: 0.45, headOut: 0.7, rideOut: 0.5, tag: 0.75, cadenza: 1.0, ending: 0.85,
};

export class ClubLights {
  readonly group = new THREE.Group();
  readonly follow: THREE.SpotLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly key: THREE.DirectionalLight;
  private readonly rim: THREE.SpotLight;
  private readonly wash: THREE.SpotLight[] = [];
  private readonly beams: Beam[] = [];
  private readonly followBeam: Beam;
  private spec: ClubVenueSpec | null = null;
  /** Smoothed levels (0..1+) the operator is fading toward. */
  private lv = { house: 0.3, wash: 0.4, follow: 0, rim: 0.6, key: 0.5 };
  private readonly followAim = new THREE.Vector3(0, 1.5, -1.5);
  private readonly beamGeo: THREE.ConeGeometry;
  private calib = { wash: 40, follow: 400, rim: 60, key: 0.45 };

  constructor() {
    this.group.name = 'ClubLights';
    this.hemi = new THREE.HemisphereLight(0x2a3e7a, 0x07060a, 0.2);
    this.key = new THREE.DirectionalLight(0x4a74ff, 0.45);
    this.key.target.position.set(0, 1, -2);
    this.rim = new THREE.SpotLight(0x3a66ff, 40, 0, 0.85, 0.75, 2);
    this.follow = new THREE.SpotLight(0xfff0dc, 300, 0, 0.08, 0.45, 2);
    this.follow.shadow.mapSize.set(1024, 1024);
    this.follow.shadow.bias = -0.0004;
    this.follow.shadow.normalBias = 0.02;
    this.group.add(this.hemi, this.key, this.key.target, this.rim, this.rim.target, this.follow, this.follow.target);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.SpotLight(0xffc488, 40, 0, 0.42, 0.7, 2);
      this.wash.push(s);
      this.group.add(s, s.target);
    }
    // haze beams: an open cone, apex at the origin pointing down -Y, unit length and radius
    this.beamGeo = new THREE.ConeGeometry(1, 1, 28, 1, true);
    this.beamGeo.translate(0, -0.5, 0); // apex at the origin, base at y = -1
    const mk = (color: number): Beam => {
      const mat = new THREE.MeshBasicMaterial({
        color, map: beamTexture(), transparent: true, opacity: 0.05, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.beamGeo, mat);
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, mat };
    };
    for (let i = 0; i < 3; i++) this.beams.push(mk(0xffc488));
    this.followBeam = mk(0xfff0dc);
  }

  /** Re-hang the rig for a room. */
  setVenue(spec: ClubVenueSpec): void {
    this.spec = spec;
    const H = spec.height;
    const zFront = -spec.bandD - 0.8 + spec.length;
    // key: high front-left, over the audience
    this.key.position.set(-spec.width * 0.4, H * 2, Math.min(zFront, 14));
    this.key.target.position.set(0, 0.8, -spec.bandD * 0.4);
    // rim: behind the shell top, raking the band toward the room
    this.rim.position.set(0, Math.min(H - 0.25, spec.deckH + 3.6), -spec.bandD - 0.3);
    this.rim.target.position.set(0, spec.deckH + 1.2, 0.8);
    this.rim.angle = 0.95;
    // stand spots: on a front-of-house pipe
    const pipeZ = Math.min(3.2, zFront * 0.3);
    const pipeY = Math.min(H - 0.15, 6.5);
    for (let i = 0; i < 3; i++) {
      const s = this.wash[i];
      const x = (i - 1) * spec.bandW * 0.32;
      s.position.set(x, pipeY, pipeZ);
      s.target.position.set(x * 0.9, spec.deckH + 0.9, -spec.bandD * 0.5);
      const d = s.position.distanceTo(s.target.position);
      s.angle = Math.min(0.75, Math.atan((spec.bandW * 0.24) / d));
    }
    // follow spot: from the back of the house, high
    this.follow.position.set(0.6, Math.min(H - 0.3, 9), Math.min(zFront - 0.6, 16));
    // calibrate intensities by throw distance (physical falloff): target illuminance per role
    const dw = this.wash[1].position.distanceTo(this.wash[1].target.position);
    const df = this.follow.position.distanceTo(new THREE.Vector3(0, spec.deckH + 1.4, -1.2));
    const dr = this.rim.position.distanceTo(this.rim.target.position);
    this.calib = { wash: 11 * dw * dw, follow: 15 * df * df, rim: 6 * dr * dr, key: 0.5 };
    this.follow.angle = Math.atan(0.85 / df);
    this.rim.color.set(spec.blue);
    this.key.color.set(spec.blue).lerp(new THREE.Color(0xfff2e0), 0.4);   // enough white in the key that faces and brass keep their own colour
    this.hemi.color.set(spec.blue).multiplyScalar(0.55);
  }

  setShadows(on: boolean): void {
    this.follow.castShadow = on;
  }

  update(c: ClubCueInput): void {
    if (!this.spec) return;
    const k = c.kind;
    const target = { house: 0.22, wash: 0.35, follow: 0, rim: 0.55, key: 0.45 };
    if (!c.playing || c.applauding) {
      target.house = c.applauding ? 0.55 : 0.45;
      target.wash = c.applauding ? 0.7 : 0.3;
      target.follow = 0;
      target.rim = 0.5;
      target.key = 0.6;
    } else if (k) {
      target.wash = WASH_BY_KIND[k];
      target.follow = c.focus ? FOLLOW_BY_KIND[k] : 0;
      target.rim = 0.55 + c.energy * 0.45 + (k === 'shout' || k === 'rideOut' ? 0.45 : 0);
      target.house = k === 'cadenza' ? 0.1 : 0.2;
      target.key = k === 'cadenza' ? 0.22 : 0.4 + c.energy * 0.15;
      if (k === 'ending') {
        // fade the stand toward the soloist through the ending
        const f = Math.min(1, c.sectionAge / 6);
        target.wash *= 1 - 0.5 * f;
      }
    }
    // a lighting operator's fades: ~1.2 s, a touch faster for the follow spot
    const a = 1 - Math.exp(-c.dt / 1.2);
    if (c.follow) target.follow = c.follow.level;
    const af = 1 - Math.exp(-c.dt / (c.follow?.fadeSec ?? 0.7));
    this.lv.house += (target.house - this.lv.house) * a;
    this.lv.wash += (target.wash - this.lv.wash) * a;
    this.lv.follow += (target.follow - this.lv.follow) * af;
    this.lv.rim += (target.rim - this.lv.rim) * a;
    this.lv.key += (target.key - this.lv.key) * a;

    // shout chorus: the rim breathes on the beat
    const pulse = (k === 'shout' || k === 'rideOut') && c.playing ? 1 + 0.18 * Math.pow(Math.max(0, Math.cos(c.beat * Math.PI * 2)), 6) : 1;

    this.hemi.intensity = 0.5 * this.lv.house;
    this.key.intensity = this.calib.key * this.lv.key * 1.6;
    this.rim.intensity = this.calib.rim * this.lv.rim * pulse;
    for (let i = 0; i < 3; i++) this.wash[i].intensity = this.calib.wash * this.lv.wash * (i === 1 ? 1.0 : 0.85);

    // the follow spot glides onto its subject like an operator's hand (never snaps)
    if (c.focus) {
      const g = 1 - Math.exp(-c.dt / 0.45);
      this.followAim.lerp(c.focus, g);
    }
    this.follow.target.position.copy(this.followAim).add(new THREE.Vector3(0, -0.35, 0));
    this.follow.intensity = this.calib.follow * this.lv.follow;

    // haze beams follow the lights
    for (let i = 0; i < 3; i++) this.aimBeam(this.beams[i], this.wash[i], 0.04 * this.lv.wash);
    this.aimBeam(this.followBeam, this.follow, 0.07 * this.lv.follow);
  }

  private aimBeam(b: Beam, light: THREE.SpotLight, opacity: number): void {
    const from = light.position;
    const to = light.target.position;
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 0.01 || opacity < 0.002) {
      b.mesh.visible = false;
      return;
    }
    b.mesh.visible = true;
    dir.divideScalar(len);
    const r = Math.tan(light.angle) * len;
    b.mesh.position.copy(from);
    b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    b.mesh.scale.set(r, len, r);
    b.mat.opacity = opacity;
  }

  dispose(): void {
    this.beamGeo.dispose();
    for (const b of [...this.beams, this.followBeam]) b.mat.dispose();
    this.follow.shadow.map?.dispose();
  }
}
