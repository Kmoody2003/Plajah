// Channel 8.9 Blue Lantern: the band on the stand.
//
// Who plays comes from the tune's score (the rigs its events use). Where they stand comes from each
// chair's normalised stageX / stageDepth in services/opus/orchestraRigs.ts (JAZZ_RIGS: horns in
// front, the rhythm section behind on risers), mapped onto the room's bandstand by stageToWorld,
// then nudged apart so no two players overlap. Sections (saxes, trumpets, trombones, strings) seat
// a row of players at their chair's spot.
//
// The musicians are the Opus 8.4 Playkit cast (orchestraAvatarCast.ts: Character Designer bodies,
// photographic heads, two-bone IK, live FACS faces) with jazz instruments and jazz poses layered on:
// saxes, the drum kit, archtop and banjo, vibraphone, pizzicato bass, a club grand or a barrelhouse
// upright. Every pose follows the notes actually sounding (liveNoteTracker), so sticks land on
// the beats the kit plays, the bassist's hand moves with the walking line, the pianist's hands
// travel to the register being played.
//
// Cost: avatars load one at a time with a pause between (no long main-thread block while the
// audio pre-rolls); instruments are merged per material; non-featured players pose at a lower
// rate; shadows are cast only by the player under the follow spot.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildDetailedConcertGrandPiano, createSharedInstrumentGeos, type SharedInstrumentGeos,
} from '../../opus/instrumentModels3D';
import {
  createPlaykitMusicianAvatar, posePlaykitMusician, type PlaykitMusicianInstance, type PlaykitMusicianRole, type PlaykitPoseFrame,
} from '../../opus/orchestraAvatarCast';
import { pianoMidiToKeyX, stringMidiToFingerPos, tromboneMidiToSlideExtension, type LiveNotesByRig, type LivePlayedNote } from '../../opus/liveNoteTracker';
import { OPUS_RIGS } from '../../opus/orchestraRigs';
import type { OpusRigId } from '../../opus/types';
import type { ClubVenueSpec } from './clubVenues';
import { stageToWorld } from './clubVenues';
import {
  buildBandStand, buildDrumKit, buildFretted, buildPlayerChair, buildRibbonMic, buildSaxophone, buildUprightPiano, buildVibes,
  type ClubMats, type DrumKitModel, type FrettedModel, type SaxKind, type SaxModel, type VibesModel,
} from './clubInstruments';

export type SeatKind =
  | 'sax' | 'clarinet' | 'trumpet' | 'trombone' | 'tuba' | 'bass' | 'grand' | 'upright' | 'drums' | 'vibes'
  | 'guitar' | 'elecGuitar' | 'banjo' | 'violin' | 'viola' | 'cello' | 'flute' | 'horn';

/** The orchestra look roster slot whose person is the club's singer (clubSinger.ts): the band skips it. */
export const SINGER_LOOK_SLOT = 2;

export const DRUM_RIGS: readonly OpusRigId[] = ['jzKick', 'jzSnare', 'jzTom', 'jzBlock', 'jzRide', 'jzHat', 'jzCrash'];

interface SeatSpec {
  key: string;
  rig: OpusRigId;
  kind: SeatKind;
  role: PlaykitMusicianRole;
  seated: boolean;
  sax?: SaxKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Row of a section (gets a band stand) / a front-line player (gets a microphone). */
  section: boolean;
  frontLine: boolean;
  /** How often this player poses (1 = every rendered frame). */
  rate: number;
}

interface Seat extends SeatSpec {
  root: THREE.Group;
  av: PlaykitMusicianInstance | null;
  props: THREE.Object3D[];
  saxModel?: SaxModel;
  kit?: DrumKitModel;
  fretted?: FrettedModel;
  vibes?: VibesModel;
  pianoFacing?: THREE.Vector3;
  head: THREE.Vector3;
  phase: number;
  s: { finger: number; bow: number; slide: number; lx: number; rx: number; lPress: number; rPress: number; strumY: number; pluck: number; lStrike: number; rStrike: number; lastOnset: number; accDt: number };
}

export interface CastFrame {
  t: number;
  dt: number;
  beat: number;
  beatSec: number;
  energy: number;
  live: LiveNotesByRig;
  chairLevels: Partial<Record<OpusRigId, number>>;
  focusRig: OpusRigId | null;
  playing: boolean;
  applauding: boolean;
  brushes: boolean;
  /** 0 = full, higher = pose less often. */
  perfLevel: number;
  frameNo: number;
}

const SAX_OF: Partial<Record<OpusRigId, SaxKind>> = { jzAlto: 'alto', jzVelvet: 'alto', jzTenor: 'tenor', jzBari: 'bari', jzSoprano: 'soprano' };

function kindOf(rig: OpusRigId): { kind: SeatKind; role: PlaykitMusicianRole } | null {
  if (SAX_OF[rig] || rig === 'jzSaxes') return { kind: 'sax', role: 'woodwind' };
  switch (rig) {
    case 'jzClarinet': return { kind: 'clarinet', role: 'woodwind' };
    case 'jzCornet': case 'jzTrumpet': case 'jzHarmon': case 'jzTrumpets': return { kind: 'trumpet', role: 'trumpet' };
    case 'jzTrombone': case 'jzTrombones': return { kind: 'trombone', role: 'trombone' };
    case 'jzTuba': return { kind: 'tuba', role: 'tuba' };
    case 'jzBass': case 'jzElecBass': return { kind: 'bass', role: 'bass' };
    case 'jzPiano': return { kind: 'grand', role: 'piano' };
    case 'jzUpright': case 'jzOrgan': case 'jzRhodes': case 'jzFeltPiano': return { kind: 'upright', role: 'piano' };
    case 'jzVibes': return { kind: 'vibes', role: 'percussion' };
    case 'jzGuitar': return { kind: 'guitar', role: 'harp' };
    case 'jzElecGuitar': return { kind: 'elecGuitar', role: 'harp' };
    case 'jzBanjo': return { kind: 'banjo', role: 'harp' };
    case 'violin1': case 'violin2': case 'stringOrchestra': return { kind: 'violin', role: 'violin' };
    case 'viola': return { kind: 'viola', role: 'violin' };
    case 'cello': return { kind: 'cello', role: 'cello' };
    case 'flute': return { kind: 'flute', role: 'flute' };
    case 'frenchHorn': return { kind: 'horn', role: 'horn' };
  }
  return null;
}

/** Which notes drive a seat (sections share their chair's notes; the drummer plays every kit piece). */
function notesFor(seat: SeatSpec, live: LiveNotesByRig): LivePlayedNote[] {
  if (seat.kind === 'drums') {
    const out: LivePlayedNote[] = [];
    for (const r of DRUM_RIGS) { const n = live[r]; if (n) out.push(...n); }
    return out;
  }
  return live[seat.rig] ?? [];
}

/**
 * Plan the seats for a lineup on a venue. Pure (no three.js objects), so it is testable:
 * positions come from OPUS_RIGS stageX/stageDepth, then players are nudged apart.
 */
export function planSeats(spec: ClubVenueSpec, rigs: readonly OpusRigId[], opts: { bigBand: boolean; maxBodies: number }): SeatSpec[] {
  const out: SeatSpec[] = [];
  const has = new Set(rigs);
  const drumRigs = DRUM_RIGS.filter((r) => has.has(r));
  const toward = (x: number, z: number, k = 0.45) => Math.atan2(-x, 7 - z) * k;
  const push = (s: Omit<SeatSpec, 'yaw' | 'rate'> & { yaw?: number; rate?: number }) =>
    out.push({ yaw: toward(s.x, s.z), rate: 2, ...s } as SeatSpec);

  // rhythm section first (they are always on the stand), then the front line, then sections
  const order = [...rigs].sort((a, b) => (OPUS_RIGS[b]?.stageDepth ?? 0) - (OPUS_RIGS[a]?.stageDepth ?? 0));
  for (const rig of order) {
    if (DRUM_RIGS.includes(rig)) continue;
    const k = kindOf(rig);
    const spec0 = OPUS_RIGS[rig];
    if (!k || !spec0) continue;
    const w = stageToWorld(spec, spec0.stageX, spec0.stageDepth);
    const sectionN = rig === 'jzSaxes' ? 4 : rig === 'jzTrumpets' || rig === 'jzTrombones' ? 3 : rig === 'violin1' || rig === 'violin2' ? 2 : rig === 'stringOrchestra' ? 3 : 1;
    const isSection = sectionN > 1 || (opts.bigBand && rig === 'jzBari');
    const seatedKinds: SeatKind[] = ['grand', 'upright', 'guitar', 'elecGuitar', 'banjo', 'violin', 'viola', 'cello', 'flute', 'horn'];
    const seated = isSection || seatedKinds.includes(k.kind);
    for (let i = 0; i < sectionN; i++) {
      const off = (i - (sectionN - 1) / 2) * 0.82;
      const saxKind: SaxKind | undefined = rig === 'jzSaxes' ? (i < 2 ? 'alto' : 'tenor') : SAX_OF[rig];
      push({
        key: `${rig}#${i}`, rig, kind: k.kind, role: k.role, seated, sax: saxKind,
        x: w.x + off, y: w.y, z: w.z, section: isSection,
        frontLine: !seated && spec0.stageDepth < 0.32 && ['sax', 'clarinet', 'trumpet', 'trombone'].includes(k.kind),
      });
    }
  }
  if (drumRigs.length) {
    let sx = 0, sd = 0;
    for (const r of drumRigs) { sx += OPUS_RIGS[r].stageX; sd += OPUS_RIGS[r].stageDepth; }
    const w = stageToWorld(spec, sx / drumRigs.length, sd / drumRigs.length);
    push({ key: 'drums', rig: drumRigs.includes('jzSnare') ? 'jzSnare' : drumRigs[0], kind: 'drums', role: 'percussion', seated: true, x: w.x, y: w.y, z: w.z, section: false, frontLine: false });
  }

  // budget: thin the sections first (keep at least two of each), then drop back-row duplicates
  let over = out.length - opts.maxBodies;
  for (const rig of ['jzTrombones', 'jzTrumpets', 'jzSaxes', 'violin2', 'violin1', 'stringOrchestra'] as OpusRigId[]) {
    while (over > 0) {
      const idx = out.map((s, i) => [s, i] as const).filter(([s]) => s.rig === rig);
      if (idx.length <= (rig === 'violin1' || rig === 'violin2' ? 1 : 2)) break;
      out.splice(idx[idx.length - 1][1], 1);
      over--;
    }
  }
  if (out.length > opts.maxBodies) out.length = opts.maxBodies;

  // nudge apart: players closer than ~0.8 m (at a similar depth) slide sideways; stay on the deck
  const lim = spec.bandW / 2 - 0.35;
  const radius = (s: SeatSpec) => (s.kind === 'grand' ? 1.0 : s.kind === 'drums' ? 0.75 : s.kind === 'vibes' ? 0.75 : s.kind === 'upright' ? 0.8 : s.kind === 'bass' ? 0.5 : 0.4);
  for (let it = 0; it < 24; it++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        const dz = Math.abs(a.z - b.z);
        const need = radius(a) + radius(b);
        if (dz > need * 0.75) continue;
        const dx = b.x - a.x;
        const gap = Math.abs(dx);
        if (gap >= need) continue;
        const sgn = dx === 0 ? (j % 2 ? 1 : -1) : Math.sign(dx);
        const d = (need - gap) / 2 + 0.01;
        // the drummer and the pianist hold their marks; everyone else gives way
        const fixA = a.kind === 'drums' || a.kind === 'grand', fixB = b.kind === 'drums' || b.kind === 'grand';
        if (!fixA) a.x -= sgn * (fixB ? d * 2 : d);
        if (!fixB) b.x += sgn * (fixA ? d * 2 : d);
        moved = true;
      }
    }
    for (const s of out) s.x = Math.max(-lim, Math.min(lim, s.x));
    if (!moved) break;
  }
  for (const s of out) {
    s.yaw = toward(s.x, s.z);
    if (s.kind === 'grand' || s.kind === 'upright') s.yaw = (s.x <= 0 ? 1 : -1) * (Math.PI / 2 + 0.2);
    if (s.kind === 'bass') s.yaw = toward(s.x, s.z, 0.9);
    // featured players and the rhythm section pose every frame; section rows less often
    s.rate = s.section ? 3 : s.frontLine || s.kind === 'drums' || s.kind === 'grand' || s.kind === 'upright' || s.kind === 'bass' ? 1 : 2;
  }
  return out;
}

/** Merge a group's static meshes into one mesh per material (keeps descendants of `keep` live). */
export function mergeStatic(group: THREE.Object3D, keep: THREE.Object3D[] = []): void {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const keepSet = new Set<THREE.Object3D>();
  for (const k of keep) k.traverse((o) => keepSet.add(o));
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const victims: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || keepSet.has(m) || Array.isArray(m.material) || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    const g0 = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g0.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g0.deleteAttribute(k);
    if (!g0.getAttribute('normal')) g0.computeVertexNormals();
    if (!g0.getAttribute('uv')) g0.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g0.getAttribute('position').count * 2), 2));
    g0.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    let list = buckets.get(m.material);
    if (!list) { list = []; buckets.set(m.material, list); }
    list.push(g0);
    victims.push(m);
  });
  for (const v of victims) {
    v.parent?.remove(v);
    v.geometry.dispose();
  }
  for (const [mat, list] of buckets) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'merged';
    group.add(mesh);
  }
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);
const POLE_L = new THREE.Vector3(0.65, -0.75, -0.1);
const POLE_R = new THREE.Vector3(-0.65, -0.75, -0.1);

/** The live band, placed in a venue. */
export class ClubCast {
  readonly group = new THREE.Group();
  private seats: Seat[] = [];
  private readonly pool = new Map<string, PlaykitMusicianInstance>();
  readonly instrGeos: SharedInstrumentGeos;
  private loadToken = 0;
  private disposed = false;
  private shadowSeat: Seat | null = null;
  private shadowsOn = false;
  private sheetTex: THREE.CanvasTexture;
  private nextSlot = 0;
  private readonly slotOf = new Map<string, number>();
  /** Photographic turntable-head hero look indices first (skipping slot 2 = Vesper), then remaining looks. */
  private readonly lookOrder = [0, 1, 3, 4, 5, 6, 7, 8, 9, ...Array.from({ length: 24 }, (_, i) => i + 10)];

  constructor(private readonly mats: ClubMats) {
    this.group.name = 'ClubCast';
    this.instrGeos = createSharedInstrumentGeos();
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = '#efe6d2'; g.fillRect(0, 0, 64, 48);
    g.strokeStyle = '#555'; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(4, 10 + i * 3); g.lineTo(60, 10 + i * 3); g.stroke(); }
    this.sheetTex = new THREE.CanvasTexture(c);
  }

  get seatList(): readonly Seat[] { return this.seats; }

  /** Seat the band for this tune. Avatars already loaded for the same chair are reused. */
  setLineup(spec: ClubVenueSpec, rigs: readonly OpusRigId[], opts: { bigBand: boolean; maxBodies: number; drumsEra: 'twenties' | 'swing' | 'modern' }): void {
    // take down the old stand (avatars go back to the pool)
    for (const s of this.seats) {
      if (s.av) s.root.remove(s.av.container);
      this.group.remove(s.root);
      for (const p of s.props) p.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
    }
    this.seats = [];
    const plan = planSeats(spec, rigs, opts);
    for (const sp of plan) {
      const root = new THREE.Group();
      root.name = `Seat:${sp.key}`;
      root.position.set(sp.x, sp.y, sp.z);
      root.rotation.y = sp.yaw;
      const seat: Seat = {
        ...sp, root, av: null, props: [], head: new THREE.Vector3(sp.x, sp.y + (sp.seated ? 1.25 : 1.62), sp.z),
        phase: (sp.key.length * 1.37 + sp.x * 3.1) % (Math.PI * 2),
        s: { finger: 0.3, bow: 0, slide: 0, lx: 0.15, rx: -0.15, lPress: 0, rPress: 0, strumY: 0, pluck: 0, lStrike: 0, rStrike: 0, lastOnset: -1, accDt: 0 },
      };
      this.buildProps(seat, opts.drumsEra);
      this.group.add(root);
      root.updateMatrixWorld(true);
      const pooled = this.pool.get(sp.key);
      if (pooled) this.mount(seat, pooled);
      this.seats.push(seat);
    }
    void this.loadMissing();
  }

  private buildProps(seat: Seat, era: 'twenties' | 'swing' | 'modern'): void {
    const m = this.mats;
    const add = (o: THREE.Object3D, keep: THREE.Object3D[] = []) => {
      mergeStatic(o, keep);
      seat.root.add(o);
      seat.props.push(o);
    };
    if (seat.seated && seat.kind !== 'grand' && seat.kind !== 'upright' && seat.kind !== 'drums') add(buildPlayerChair(m));
    if (seat.section) add(buildBandStand(m));
    if (seat.frontLine) {
      const mic = buildRibbonMic(m, 1.42);
      mic.position.set(0.24, 0, 0.55);
      add(mic);
    }
    switch (seat.kind) {
      case 'drums': {
        const kit = buildDrumKit(m, era);
        seat.kit = kit;
        add(kit.group, [kit.rideCymbal, kit.crashCymbal, kit.hatTop]);
        break;
      }
      case 'vibes': {
        const v = buildVibes(m);
        v.group.position.set(0, 0, 0.5);
        seat.vibes = v;
        add(v.group);
        break;
      }
      case 'grand': {
        const { group } = buildDetailedConcertGrandPiano(m, this.sheetTex);
        group.scale.set(0.78, 1, 0.7);
        group.position.set(0, 0, 0.75);
        const holder = new THREE.Group();
        holder.add(group);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 0.34), m.ebonyLacquer);
        bench.position.set(0, 0.48, -0.02);
        holder.add(bench);
        for (const bx of [-0.3, 0.3]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.3), m.ebonyLacquer);
          leg.position.set(bx, 0.23, -0.02);
          holder.add(leg);
        }
        add(holder);
        seat.pianoFacing = new THREE.Vector3(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
        break;
      }
      case 'upright': {
        const up = buildUprightPiano(m);
        up.rotation.y = Math.PI;
        up.position.set(0, 0, 0.72);
        const holder = new THREE.Group();
        holder.add(up);
        add(holder);
        seat.pianoFacing = new THREE.Vector3(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
        break;
      }
      case 'elecGuitar': {
        const amp = new THREE.Group();
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.24), m.felt);
        box.position.y = 0.21;
        const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), m.calfskin);
        grille.position.set(0, 0.22, 0.121);
        amp.add(box, grille);
        amp.position.set(-0.62, 0, -0.25);
        amp.rotation.y = 0.5;
        add(amp);
        break;
      }
    }
  }

  private mount(seat: Seat, av: PlaykitMusicianInstance): void {
    seat.av = av;
    seat.root.add(av.container);
    // jazz instruments the Opus roles don't have
    if (seat.kind === 'sax') {
      if (av.instrument && !av.instrument.userData.jazz) {
        av.container.remove(av.instrument);
        av.instrument.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
        av.instrument = undefined;
      }
      if (!av.instrument) {
        const sax = buildSaxophone(this.mats, seat.sax ?? 'alto');
        mergeStatic(sax.group);
        sax.group.userData.jazz = true;
        sax.group.userData.model = sax;
        av.container.add(sax.group);
        av.instrument = sax.group;
      }
      seat.saxModel = av.instrument.userData.model as SaxModel;
    } else if (seat.kind === 'guitar' || seat.kind === 'elecGuitar' || seat.kind === 'banjo') {
      if (!av.instrument) {
        const fr = buildFretted(this.mats, seat.kind === 'banjo' ? 'banjo' : 'archtop');
        mergeStatic(fr.group);
        fr.group.userData.model = fr;
        av.container.add(fr.group);
        av.instrument = fr.group;
      }
      seat.fretted = av.instrument.userData.model as FrettedModel;
    } else if (seat.kind === 'bass') {
      if (av.bow) av.bow.visible = false; // jazz bass is plucked
    } else if (seat.kind === 'drums') {
      // sticks, not timpani mallets: hide the felt heads
      for (const p of [av.leftHandProp, av.rightHandProp]) if (p && p.children[1]) p.children[1].visible = false;
    }
    av.container.traverse((o) => { (o as THREE.Mesh).castShadow = false; });
    this.poseSeat(seat, null, 1 / 30);
  }

  private async loadMissing(): Promise<void> {
    const token = ++this.loadToken;
    // featured players first: front line, then rhythm, then sections
    const queue = [...this.seats].filter((s) => !s.av).sort((a, b) => (a.frontLine ? 0 : a.section ? 2 : 1) - (b.frontLine ? 0 : b.section ? 2 : 1));
    for (const seat of queue) {
      if (this.disposed || token !== this.loadToken) return;
      if (seat.av) continue;
      let slot = this.slotOf.get(seat.key);
      if (slot === undefined) {
        slot = this.lookOrder[this.nextSlot % this.lookOrder.length];
        this.nextSlot++;
        this.slotOf.set(seat.key, slot);
      }
      try {
        // Give front-line & combo players the full hero Character Rig + Head Rig (spring hair & shadows);
        // keep multi-player big-band back-row sections lean.
        const isHero = seat.frontLine || !seat.section;
        const av = await createPlaykitMusicianAvatar({
          rigId: seat.rig, role: seat.role, seated: seat.seated, slotIndex: slot, isHero,
          mats: this.mats, instrGeos: this.instrGeos,
        });
        if (!av) return; // the body kit could not load: the stand stays dressed with instruments
        if (this.disposed) { av.dispose(); return; }
        this.pool.set(seat.key, av);
        // the lineup may have changed while this one loaded: mount it if its chair is still here
        const now = this.seats.find((s) => s.key === seat.key && !s.av);
        if (now) this.mount(now, av);
      } catch (e) {
        console.warn('[jazz-club] musician failed to load', seat.key, e);
      }
      // Brief breathing room for the audio scheduler; front-line players populate faster so the stand fills quickly.
      const idx = queue.indexOf(seat);
      await new Promise((r) => setTimeout(r, idx < 3 ? 45 : 80));
    }
    this.trimPool();
  }

  private trimPool(): void {
    const inUse = new Set(this.seats.map((s) => s.key));
    const spare = [...this.pool.keys()].filter((k) => !inUse.has(k));
    while (this.pool.size > 26 && spare.length) {
      const k = spare.shift()!;
      this.pool.get(k)?.dispose();
      this.pool.delete(k);
    }
  }

  /** Head position (world) of the first player of a rig; drum kit pieces map to the drummer. */
  headOf(rig: OpusRigId | null): THREE.Vector3 | null {
    if (!rig) return null;
    const isDrum = DRUM_RIGS.includes(rig);
    const s = this.seats.find((x) => (isDrum ? x.kind === 'drums' : x.rig === rig));
    return s ? s.head : null;
  }

  seatOf(rig: OpusRigId | null): Seat | null {
    if (!rig) return null;
    const isDrum = DRUM_RIGS.includes(rig);
    return this.seats.find((x) => (isDrum ? x.kind === 'drums' : x.rig === rig)) ?? null;
  }

  setShadows(on: boolean): void {
    this.shadowsOn = on;
    if (!on && this.shadowSeat?.av) this.shadowSeat.av.container.traverse((o) => { (o as THREE.Mesh).castShadow = false; });
    if (!on) this.shadowSeat = null;
  }

  update(f: CastFrame): void {
    // the player under the follow spot casts its shadow on the shell; nobody else does
    if (this.shadowsOn) {
      const want = this.seatOf(f.focusRig);
      if (want !== this.shadowSeat) {
        this.shadowSeat?.av?.container.traverse((o) => { (o as THREE.Mesh).castShadow = false; });
        want?.av?.container.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
        this.shadowSeat = want;
      }
    }
    const slow = f.perfLevel >= 3 ? 2 : 1;
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i];
      seat.s.accDt += f.dt;
      const focused = f.focusRig === seat.rig || (seat.kind === 'drums' && f.focusRig !== null && DRUM_RIGS.includes(f.focusRig));
      const rate = focused ? 1 : seat.rate * slow;
      if ((f.frameNo + i) % rate !== 0) continue;
      const dt = seat.s.accDt;
      seat.s.accDt = 0;
      this.poseSeat(seat, f, dt);
    }
  }

  private poseSeat(seat: Seat, f: CastFrame | null, dt: number): void {
    const av = seat.av;
    if (!av) return;
    const t = f?.t ?? 0;
    const notes = f ? notesFor(seat, f.live) : [];
    const level = f ? (seat.kind === 'drums' ? Math.max(...DRUM_RIGS.map((r) => f.chairLevels[r] ?? 0)) : f.chairLevels[seat.rig] ?? 0) : 0;
    const active = !!f && f.playing && (notes.length > 0 || level > 0.02);
    const energy = f ? f.energy : 0.2;
    const st = seat.s;
    const k = 1 - Math.exp(-dt / 0.12);

    let lead: number | null = null;
    let lo = 999, hi = -1;
    let newest: LivePlayedNote | null = null;
    for (const n of notes) {
      if (n.note > hi) hi = n.note;
      if (n.note < lo) lo = n.note;
      if (!newest || n.progress * n.holdSec < newest.progress * newest.holdSec) newest = n;
    }
    if (hi >= 0) lead = hi;
    const age = newest ? newest.progress * newest.holdSec : 9;
    const onset = newest ? newest.attackIndex : -1;

    if (lead !== null && (seat.kind === 'bass' || seat.kind === 'violin' || seat.kind === 'viola' || seat.kind === 'cello')) {
      st.finger += (stringMidiToFingerPos(seat.kind === 'bass' ? lo : lead, seat.rig) - st.finger) * k;
      const dir = (newest?.attackIndex ?? 0) % 2 ? 1 : -1;
      st.bow += (dir * ((newest?.progress ?? 0) * 1.6 - 0.8) - st.bow) * k;
    }
    if (lead !== null && seat.kind === 'trombone') st.slide += (tromboneMidiToSlideExtension(lead) - st.slide) * (1 - Math.exp(-dt / 0.06));
    if (seat.kind === 'grand' || seat.kind === 'upright') {
      const xs = seat.kind === 'grand' ? 0.78 : 0.86;
      if (lo < 999) st.lx += (pianoMidiToKeyX(lo) * xs - st.lx) * k;
      if (hi >= 0) st.rx += (pianoMidiToKeyX(Math.max(hi, lo + 7)) * xs - st.rx) * k;
      const press = age < 0.08 ? 1 : 0;
      st.lPress += (press * (newest && newest.note < 60 ? 1 : 0.4) - st.lPress) * 0.5;
      st.rPress += (press * (newest && newest.note >= 60 ? 1 : 0.4) - st.rPress) * 0.5;
    }

    const frame: PlaykitPoseFrame = {
      t, dt, beatPh: f ? (t / f.beatSec) * Math.PI * 2 : 0, energy, active, applauding: !!f?.applauding, phase: seat.phase,
      smoothFingerPos: st.finger, smoothBowPos: st.bow, smoothSlideExt: st.slide,
      smoothLeftPianoX: st.lx, smoothRightPianoX: st.rx, smoothTimpaniYaw: 0,
      leftPress: st.lPress, rightPress: st.rPress, pizzPluck: 0, spiccatoBounce: 0,
      vibrato: active && age > 0.35 ? Math.sin(t * 34) * 0.5 : 0,
      leftStrike: 0, rightStrike: 0, conductorFocusYaw: 0, leadNoteMidi: lead,
    };
    posePlaykitMusician(av, frame);

    // jazz overrides on top of the Opus poses (re-IK the arms with clavicle engagement onto jazz instruments)
    const poser = av.poser;
    const rootPos = av.avatarScene.position;
    const ik = (side: 'left' | 'right', target: THREE.Vector3, pole: THREE.Vector3) => {
      tmpC.copy(target).sub(rootPos);
      poser.engageClavicle(side, tmpC);
      poser.ik(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, tmpC, pole);
    };
    // Live Head Rig gaze: musicians glance toward the active soloist or out toward the club room
    const focusHead = f?.focusRig && f.focusRig !== seat.rig ? this.headOf(f.focusRig) : null;
    if (focusHead) {
      av.gazeTarget.copy(focusHead);
      av.face.lookAt = av.gazeTarget;
    } else {
      av.gazeTarget.set(seat.x * 0.4, seat.y + 1.35, seat.z + 3.2);
      av.face.lookAt = av.gazeTarget;
    }
    const headLocal = poser.pos('head', tmpA).add(rootPos);
    const mouthY = headLocal.y + 0.025, mouthZ = headLocal.z + 0.13;

    if (seat.kind === 'sax' && av.instrument && seat.saxModel) {
      const breath = active ? Math.sin(t * 2.2 + seat.phase) * 0.012 * energy : 0;
      const isBari = seat.sax === 'bari', isSop = seat.sax === 'soprano';
      av.instrument.position.set(headLocal.x - 0.005, mouthY - 0.004 + breath, mouthZ - 0.02);
      av.instrument.rotation.set(isSop ? 0.62 : 0.1 + (active ? 0.05 * energy : 0), 0, isSop ? 0 : isBari ? -0.42 : seat.sax === 'tenor' ? -0.32 : -0.26);
      av.instrument.updateMatrix();
      ik('left', tmpB.copy(seat.saxModel.leftHand).applyMatrix4(av.instrument.matrix), POLE_L);
      ik('right', tmpB.copy(seat.saxModel.rightHand).applyMatrix4(av.instrument.matrix), POLE_R);
    } else if (seat.kind === 'drums' && seat.kit) {
      const kit = seat.kit;
      // which piece each hand is on, from the strokes sounding now
      let rTarget = kit.ride, lTarget = kit.snare;
      let rAge = 9, lAge = 9;
      let kickAge = 9;
      for (const n of notes) {
        const a = n.progress * n.holdSec;
        if (n.rig === 'jzRide') { if (a < rAge) { rAge = a; rTarget = kit.ride; } }
        else if (n.rig === 'jzCrash') { if (a < rAge) { rAge = a; rTarget = kit.crash; } }
        else if (n.rig === 'jzTom') { if (a < rAge) { rAge = a; rTarget = n.note < 45 ? kit.floorTom : kit.tom; } }
        else if (n.rig === 'jzHat') { if (a < lAge) { lAge = a; lTarget = kit.hat; } }
        else if (n.rig === 'jzSnare' || n.rig === 'jzBlock') {
          if (n.attackIndex % 2 === 0 || rAge < 0.1) { if (a < lAge) { lAge = a; lTarget = kit.snare; } }
          else if (a < rAge) { rAge = a; rTarget = kit.snare; }
        } else if (n.rig === 'jzKick') kickAge = Math.min(kickAge, a);
      }
      const strike = (a: number) => (a < 9 ? Math.exp(-a / 0.07) : 0);
      st.rStrike = strike(rAge);
      st.lStrike = strike(lAge);
      const lift = (s: number) => 0.03 + (1 - s) * (0.06 + 0.08 * energy) * (active ? 1 : 0.3);
      const brush = f?.brushes && active ? 1 : 0;
      tmpB.copy(rTarget).add(tmpA.set(0, lift(st.rStrike), -0.12));
      ik('right', tmpB, POLE_R);
      if (brush) {
        // brush sweep: slow circles on the snare head, a stir per two beats
        const ph = (t / (f!.beatSec * 2)) * Math.PI * 2;
        tmpB.copy(kit.snare).add(tmpA.set(Math.cos(ph) * 0.07, 0.02, Math.sin(ph) * 0.05 - 0.1));
      } else tmpB.copy(lTarget).add(tmpA.set(0, lift(st.lStrike), -0.12));
      ik('left', tmpB, POLE_L);
      // sticks point from the hand to the head of the drum
      for (const [prop, side, tgt] of [[av.rightHandProp, 'rightHand', rTarget], [av.leftHandProp, 'leftHand', brush ? kit.snare : lTarget]] as const) {
        if (!prop) continue;
        const hand = poser.pos(side, tmpA).add(rootPos);
        prop.position.copy(hand);
        tmpB.copy(tgt).sub(hand).normalize();
        prop.quaternion.setFromUnitVectors(Z, tmpB);
      }
      kit.rideCymbal.rotation.z = rTarget === kit.ride ? Math.sin(t * 22) * 0.05 * st.rStrike : kit.rideCymbal.rotation.z * 0.9;
      kit.crashCymbal.rotation.z = rTarget === kit.crash ? Math.sin(t * 18) * 0.12 * st.rStrike : kit.crashCymbal.rotation.z * 0.92;
      kit.hatTop.position.y = 0.875 + (lTarget === kit.hat ? 0.01 * (1 - st.lStrike) : 0.012);
      void kickAge;
    } else if (seat.kind === 'vibes' && seat.vibes) {
      const v = seat.vibes;
      const sorted = notes.slice().sort((a, b) => a.progress * a.holdSec - b.progress * b.holdSec).slice(0, 2);
      const lN = sorted.length ? Math.min(...sorted.map((n) => n.note)) : 60;
      const rN = sorted.length ? Math.max(...sorted.map((n) => n.note)) : 76;
      const a0 = sorted.length ? sorted[0].progress * sorted[0].holdSec : 9;
      const s = a0 < 9 ? Math.exp(-a0 / 0.08) : 0;
      st.lx += (v.barX(lN) - st.lx) * k * 1.6;
      st.rx += (v.barX(rN) - st.rx) * k * 1.6;
      const lift = 0.06 + (1 - s) * 0.08 * (active ? 1 : 0.2);
      ik('left', tmpB.set(Math.max(st.lx, st.rx + 0.12), v.barY + lift, 0.5 + v.barZ(lN) - 0.12), POLE_L);
      ik('right', tmpB.set(Math.min(st.rx, st.lx - 0.12), v.barY + lift, 0.5 + v.barZ(rN) - 0.12), POLE_R);
      for (const [prop, side] of [[av.rightHandProp, 'rightHand'], [av.leftHandProp, 'leftHand']] as const) {
        if (!prop) continue;
        const hand = poser.pos(side, tmpA).add(rootPos);
        prop.position.copy(hand);
        prop.quaternion.setFromUnitVectors(Z, tmpB.set(0, -0.6, 1).normalize());
      }
    } else if (seat.fretted && av.instrument) {
      const fr = seat.fretted;
      av.instrument.position.set(0.04, 0.68, 0.2);
      av.instrument.rotation.set(-0.1, 0.18, 0);
      av.instrument.updateMatrix();
      const pos = lead !== null ? Math.max(0, Math.min(1, (lead - 52) / 24)) : 0.3;
      st.finger += (pos - st.finger) * k;
      tmpB.copy(fr.nut).lerp(fr.neckJoint, st.finger).applyMatrix4(av.instrument.matrix);
      ik('left', tmpB.add(tmpA.set(0, -0.03, 0.03)), POLE_L);
      if (onset !== st.lastOnset && age < 0.1) { st.lastOnset = onset; st.strumY = onset % 2 ? 1 : -1; }
      st.strumY *= Math.exp(-dt / 0.09);
      tmpB.copy(fr.strum).applyMatrix4(av.instrument.matrix).add(tmpA.set(0, 0.05 * st.strumY * (active ? 1 : 0), 0.05));
      ik('right', tmpB, POLE_R);
    } else if (seat.kind === 'bass') {
      // pizzicato: the plucking hand pulls through the string on every note
      if (onset !== st.lastOnset && age < 0.12) { st.lastOnset = onset; st.pluck = 1; }
      st.pluck *= Math.exp(-dt / 0.08);
      ik('right', tmpB.set(0.17 - st.pluck * 0.07 * (active ? 1 : 0), 0.96 + st.pluck * 0.02, 0.37), POLE_R);
    }

    // cache the head (world) for the camera and the follow spot
    poser.pos('head', tmpA);
    av.avatarScene.localToWorld(tmpA);
    seat.head.copy(tmpA);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.seats) for (const p of s.props) p.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
    for (const av of this.pool.values()) av.dispose();
    this.pool.clear();
    this.sheetTex.dispose();
  }
}
