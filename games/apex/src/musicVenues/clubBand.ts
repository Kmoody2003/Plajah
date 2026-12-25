// The band on the stand in a Blue Lantern room. They are the channel's own players (services/jazz/club/clubCast.ts) playing the tune the channel is
// airing at this moment (services/jazz/plan.ts and composer.ts), note for note on the channel's clock: walk in during a tenor solo and the tenor is
// soloing. The room has no sound of its own; the seat is the channel's player.
import * as THREE from 'three';
import { composeTune, type ComposedTune } from '../../../../services/jazz/composer';
import { jazzOnAir, type ScheduledTune } from '../../../../services/jazz/plan';
import { JAZZ_STYLES, type JazzStyle } from '../../../../services/jazz/styles';
import { sampleLiveNotesAt } from '../../../../services/opus/liveNoteTracker';
import type { OpusRigId } from '../../../../services/opus/types';
import { ClubCast, DRUM_RIGS } from '../../../../services/jazz/club/clubCast';
import { AT_REST, TuneParts } from '../../../../services/jazz/club/clubParts';
import { bandFrontTexture } from '../../../../services/jazz/club/clubTextures';
import { createClubMats } from '../../../../services/jazz/club/clubInstruments';
import { clubVenueFor, type ClubVenueSpec } from '../../../../services/jazz/club/clubVenues';

const styleOf = (t: ScheduledTune): JazzStyle | null => (t.plan.style === 'intermission' ? null : JAZZ_STYLES[t.plan.style]);

/** For the rooms lab only: everyone lays out, and the channel clock can be moved to another tune. */
export const BAND_DEBUG = { rest: false, shiftMs: 0 };

export class ClubBand {
  readonly group = new THREE.Group();
  private cast: ClubCast;
  private lights = new THREE.Group();
  private wash: THREE.SpotLight[] = [];
  private watts = 0;
  private tuneId = '';
  private tune: { sched: ScheduledTune; composed: ComposedTune; parts: TuneParts; style: JazzStyle | null } | null = null;
  private lineup = '';
  private frameNo = 0;
  private spec: ClubVenueSpec | null = null;

  constructor(warm?: (o: THREE.Object3D) => Promise<unknown>) {
    const mats = createClubMats(bandFrontTexture());
    // the game's eye is opened wider in here than the channel's cameras (CLUB_EXPOSURE) and there is no room in the varnish to darken it: the woods come down to match
    for (const k of ['woodMaple', 'violinWood', 'sunburstWood', 'spruceLight', 'copper'] as const) (mats[k] as THREE.MeshStandardMaterial).color.multiplyScalar(0.18);
    this.cast = new ClubCast(mats); this.cast.beforeShow = warm;
    this.group.name = 'club-band';
    this.group.add(this.cast.group, this.lights);
    for (let i = 0; i < 3; i++) { const s = new THREE.SpotLight(0xffc488, 0, 0, 0.5, 0.7, 2); this.wash.push(s); this.lights.add(s, s.target); }
  }

  /** hang the stand spots for this room (the same pipe the channel's rig uses) */
  setRoom(spec: ClubVenueSpec): void {
    if (this.spec === spec) return;
    this.spec = spec; this.lineup = '';
    const zFront = -spec.bandD - 0.8 + spec.length, pipeZ = Math.min(3.2, zFront * 0.3), pipeY = Math.min(spec.height - 0.15, 6.5);
    this.wash.forEach((s, i) => {
      const x = (i - 1) * spec.bandW * 0.32;
      s.position.set(x, pipeY, pipeZ); s.target.position.set(x * 0.9, spec.deckH + 0.9, -spec.bandD * 0.5);
      const d = s.position.distanceTo(s.target.position);
      s.angle = Math.min(0.75, Math.atan((spec.bandW * 0.3) / d)); this.watts = 3.2 * d * d;
    });
  }

  /** everyone on the stand has walked on */
  get seated(): boolean { return this.cast.full; }

  /** Dark is a light turned down, not one taken out: every surface's shader is built for the lights there are, and one more or less rebuilds them all. */
  private show(on: boolean): void { this.cast.group.visible = on; for (const w of this.wash) w.intensity = on ? this.watts : 0; }

  /** each frame while the walker is in the room. `live`: the channel is airing from here. `heardMs`: the moment of the channel coming out of the speakers, when its sound is on (booth.ts). */
  update(dt: number, ms: number, live: boolean, anyRoom = false, heardMs = ms): void {
    ms += BAND_DEBUG.shiftMs; heardMs += BAND_DEBUG.shiftMs;
    const spec = this.spec; this.show(live && !!spec);
    if (!live || !spec) return;
    const on = jazzOnAir(heardMs);
    if (!anyRoom && clubVenueFor(on.tune.plan.venue).id !== spec.id) { this.show(false); return; }   // the minute the channel moves on, the stand is cleared
    if (on.tune.plan.id !== this.tuneId) {
      this.tuneId = on.tune.plan.id;
      const composed = composeTune(on.tune.plan);
      this.tune = { sched: on.tune, composed, parts: new TuneParts(composed.events), style: styleOf(on.tune) };
      const rigs = [...new Set(composed.events.map((e) => e.rig))].sort(), key = `${spec.id}|${rigs.join(',')}`;
      if (key !== this.lineup) {
        this.lineup = key;
        const drums = this.tune.style?.drums;
        this.cast.setLineup(spec, rigs, { bigBand: !!this.tune.style?.sections, maxBodies: 12, drumsEra: drums === 'twenties' ? 'twenties' : drums === 'bebop' || drums === 'straight' ? 'modern' : 'swing' });
      }
    }
    const tune = this.tune!; const tSec = on.offsetSec, beatSec = 60 / tune.sched.plan.bpm, parts = tune.parts;
    const dur = tune.composed.events.reduce((m, e) => Math.max(m, e.at + (e.holdSec || 0.25)), 0), playing = tSec < dur + 0.5;
    const chairs = (rig: OpusRigId): readonly OpusRigId[] => (DRUM_RIGS.includes(rig) ? DRUM_RIGS : [rig]);
    let marker = null as ComposedTune['markers'][number] | null;
    for (const m of tune.composed.markers) if (tSec >= m.at - 0.05) marker = m;
    this.cast.update({
      t: ms / 1000, tSec, dt, beat: ((tSec / beatSec) % 1 + 1) % 1, beatSec, energy: 0.5,
      live: playing && !BAND_DEBUG.rest ? sampleLiveNotesAt(tune.composed.events, tSec) : {}, chairLevels: {},
      focusRig: marker?.soloist ?? null, resting: (rig) => BAND_DEBUG.rest || !parts.soundsAny(chairs(rig), tSec - AT_REST.back, tSec + AT_REST.ahead),
      nextIn: (rig) => Math.min(...chairs(rig).map((r) => parts.nextIn(r, tSec))),
      playing, applauding: !playing, brushes: tune.style?.drums === 'brushes', perfLevel: 1, frameNo: this.frameNo++,
    });
  }
}
