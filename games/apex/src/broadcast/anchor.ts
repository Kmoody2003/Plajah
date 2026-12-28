// Rhea Castellanos, the Apex Race Day anchor, on camera: a Plajah avatar (the 'rhea' look, fitted to her turnaround sheet and
// portrait) standing at a trackside media spot with a hand mic, a branded riser and a feather flag. The wind moves her hair (spring
// bones), her blazer and trousers (a hem flutter on the garment meshes) and the flag. Her recorded lines (Isadora Radcliffe) play
// through the game's audio, and her jaw and lips follow the clip's loudness.
//
// The intro director (introDirector.ts) owns her: it places her, frames her for the pieces to camera and asks her to speak.

import * as THREE from 'three/webgpu';
import { createAvatarFrom, type PlayerAvatar } from '../avatar/playerAvatar';
import { DEFAULT_AVATAR, type AvatarConfig } from '../../../../playkit/avatar/bodyKit';
import { LOOK_BY_ID } from '../../../../playkit/avatar/wardrobe/catalog';
import { REGION } from '../../../../playkit/avatar/wardrobe/bodyMap';
import { driveFormantVisemes, driveSpeechVisemes, extractFormantTrack, sampleFormantTrack, type FormantFrame, type FormantTrack } from '../../../../playkit/head/faceRig';
import { livingEyesOnRoot, livingHairOnRoot, livingSkinOnBody } from '../../../../playkit/character/livingSkin';
import { isRegionWebGpuRequested } from '../tsl/webgpuRuntime';
import { RHEA_LINES, lineCaption } from './rheaLines';
import { RHEA_RECORDED } from './rheaRecorded';

// ---------- the recorded lines ----------

export type AnchorClipId = 'open-a' | 'open-b' | 'track-a' | 'track-b' | 'lineup-a' | 'lineup-b' | 'hero-a' | 'hero-b' | 'hero-c'
  | 'filler-a' | 'filler-b' | 'filler-c' | 'pitlane' | 'break' | 'signoff';

/** the pilot set (docs/apex-elohim/broadcast-intro-anchor.md §3): file, the words as recorded ("our driver" stands for the car), seconds */
export const ANCHOR_CLIPS: Record<AnchorClipId, { file: string; text: string; sec: number; circuit?: string }> = {
  'open-a': { file: '01-cliff-open-a', sec: 5.83, circuit: 'great_lakes_cliff_raceway', text: 'Good afternoon and welcome to Apex Race Day, live from the Great Lakes Cliff Raceway.' },
  'open-b': { file: '02-cliff-open-b', sec: 5.83, circuit: 'great_lakes_cliff_raceway', text: "It's race day at the Great Lakes Cliff Raceway, and we are live on Apex Race Day." },
  'track-a': { file: '03-cliff-track-a', sec: 9.59, circuit: 'great_lakes_cliff_raceway', text: 'The road course: nine point eight kilometres, a switchback climb and a tunnel. It starts on the beach and finishes a hundred and thirty-five metres above the lake.' },
  'track-b': { file: '04-cliff-track-b', sec: 6.37, circuit: 'great_lakes_cliff_raceway', text: "Today it's a short one at the Cliff Raceway: nine point eight kilometres, the climb, and that tunnel." },
  'lineup-a': { file: '05-lineup-a', sec: 2.53, text: 'Here is your starting grid.' },
  'lineup-b': { file: '06-lineup-b', sec: 4.15, text: 'A full field on the grid today, and the pole sitter leads them away.' },
  'hero-a': { file: '07-hero-a', sec: 3.89, text: 'And all eyes on our driver. Plenty of work to do from there.' },
  'hero-b': { file: '08-hero-b', sec: 4.78, text: 'Starting from the back half of the grid: our driver. Watch this one.' },
  'hero-c': { file: '09-hero-c', sec: 4.0, text: 'From the front row, our driver. Everything to lose.' },
  'filler-a': { file: '10-filler-a', sec: 3.19, text: 'The crews are making their final checks along the grid.' },
  'filler-b': { file: '11-filler-b', sec: 4.23, text: 'Conditions look good. Tyres are warm, and the grid is set.' },
  'filler-c': { file: '12-filler-c', sec: 3.27, text: 'A few minutes now to the start. Stay with us.' },
  pitlane: { file: '13-pitlane', sec: 5.59, text: "Down in pit lane, the crew of our driver have done their work. Now it's up to the driver. Stay with us." },
  break: { file: '14-break', sec: 4.31, text: "We'll be right back with the start. This is Apex Race Day." },
  signoff: { file: '15-signoff', sec: 2.8, text: 'Lights out is only the beginning.' },
};
export const ANCHOR_VOICE_URL = '/games/apex/broadcast/anchor/isadora/';

/** a recorded line: the pilot set above, or one of rheaLines.ts that has been recorded since; null when it has no recording */
export function clipInfo(id: string): { file: string; text: string; sec: number } | null {
  const c = ANCHOR_CLIPS[id as AnchorClipId]; if (c) return c;
  const sec = RHEA_RECORDED[id], l = sec ? RHEA_LINES.find((x) => x.id === id) : undefined;
  return l ? { file: `lines/${id}`, text: l.text, sec } : null;
}
/** the caption for a recorded line: the player's real name (and car number) where the recording says "our driver" */
export function clipCaption(id: AnchorClipId, name: string, carNumber: number): string { return lineCaption(ANCHOR_CLIPS[id].text, name, carNumber); }

/**
 * The recorded clips, decoded once, each with its loudness envelope (100 frames a second, 0..1) for the lips. Plays through the
 * game's own audio graph (its master volume and mute), on the context the game already started.
 */
export class AnchorVoice {
  private buffers = new Map<string, { buf: AudioBuffer; env: Float32Array; formants: FormantTrack }>();
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private playing: { id: string; at: number; env: Float32Array; formants: FormantTrack; dur: number } | null = null;
  private clockNoAudio = 0;
  private disposed = false;

  constructor(private out: () => { ctx: AudioContext; dest: AudioNode } | null, private base = ANCHOR_VOICE_URL) {}

  /** fetch and decode the clips this show will use (in the background), extracting real acoustic formant tracks */
  load(ids: string[]): Promise<void> {
    const o = this.out();
    if (!o) return Promise.resolve();
    return Promise.all([...new Set(ids)].map(async (id) => {
      const info = clipInfo(id); if (!info || this.buffers.has(id)) return;
      try {
        const r = await fetch(`${this.base}${info.file}.mp3`);
        if (!r.ok) return;
        const buf = await o.ctx.decodeAudioData(await r.arrayBuffer());
        if (!this.disposed) {
          const formants = extractFormantTrack(buf.getChannelData(0), buf.sampleRate, 100);
          this.buffers.set(id, { buf, env: formants.level, formants });
        }
      } catch (e) { console.warn('[apex intro] anchor clip', id, e); }
    })).then(() => undefined);
  }

  has(id: string): boolean { return this.buffers.has(id); }

  /** start a clip now (stops the one playing); false when it isn't loaded */
  play(id: string): boolean {
    const o = this.out(), b = this.buffers.get(id);
    if (!o || !b) return false;
    this.stop();
    try {
      if (o.ctx.state === 'suspended') void o.ctx.resume();
      const src = o.ctx.createBufferSource(), g = o.ctx.createGain();
      src.buffer = b.buf; g.gain.value = 1.15;
      src.connect(g); g.connect(o.dest);
      src.start();
      this.src = src; this.gain = g;
      this.playing = { id, at: o.ctx.currentTime, env: b.env, formants: b.formants, dur: b.buf.duration };
      this.clockNoAudio = 0;
      src.onended = () => { if (this.src === src) { this.src = null; } };
      return true;
    } catch (e) { console.warn('[apex intro] anchor voice', e); return false; }
  }

  /** seconds into the clip playing (null when none) */
  position(): number | null {
    const p = this.playing, o = this.out();
    if (!p) return null;
    const t = o ? o.ctx.currentTime - p.at : this.clockNoAudio;
    if (t > p.dur + 0.05) { this.playing = null; return null; }
    return t;
  }
  get current(): string | null { return this.position() !== null ? this.playing!.id : null; }

  /** the voice's loudness 0..1 at `ahead` seconds past now (the face eases, so it reads a little ahead) */
  level(ahead = 0.06): number {
    const t = this.position();
    if (t === null) return 0;
    const env = this.playing!.env, i = Math.floor((t + ahead) * 100);
    return i >= 0 && i < env.length ? env[i] : 0;
  }

  /** real spectral formant frame (open/round/spread/fric) at `ahead` seconds past now for true acoustic lip-sync */
  formants(ahead = 0.05): FormantFrame | null {
    const t = this.position();
    if (t === null) return null;
    return sampleFormantTrack(this.playing!.formants, t + ahead);
  }

  stop(): void {
    try { this.src?.stop(); } catch { /* already stopped */ }
    this.src?.disconnect(); this.gain?.disconnect();
    this.src = null; this.gain = null; this.playing = null;
  }

  dispose(): void { this.disposed = true; this.stop(); this.buffers.clear(); }
}

// ---------- her look ----------

/** Rhea's avatar: the 'rhea' look (catalog.ts) with its fitted body, face, skin and hair colour */
export function anchorConfig(): AvatarConfig {
  const look = LOOK_BY_ID.get('rhea');
  if (!look) return { ...DEFAULT_AVATAR, name: 'Rhea' };
  return {
    version: 1, name: 'Rhea', look: look.id, faceLook: look.id,
    sliders: { ...DEFAULT_AVATAR.sliders, ...look.body },
    skin: look.skin, iris: look.iris ?? '#2e1c12', outfit: look.outfit,
    // her face, hair, and body are fitted directly from her turnaround + head sheets (lookHeads.json `rhea`)
    sculpt: { hips: 0.02, thighs: -0.1, waist: -0.35, belly: -0.1, ...(look.sculpt ?? {}) },
  };
}

const RED = '#e8283c', GOLD = '#ffd166', CHARCOAL = '#2b2f38';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** the hand mic: a black barrel, a mesh head, and the red APEX flag (its axis is +Z, the head at +Z) */
function buildMic(): THREE.Group {
  const g = new THREE.Group(); g.name = 'anchor-mic';
  const black = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.45, metalness: 0.4 });
  const grille = new THREE.MeshStandardMaterial({ color: 0x9a9ca2, roughness: 0.35, metalness: 0.85 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.17, 16).rotateX(Math.PI / 2), black);
  barrel.position.z = 0.0;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 18, 12), grille);
  head.position.z = 0.1;
  const flagTex = canvasTex(256, 128, (c) => {
    c.fillStyle = RED; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#fff'; c.font = '800 54px Outfit, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('APEX', 128, 56);
    c.fillStyle = GOLD; c.fillRect(0, 104, 256, 10);
  });
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, roughness: 0.5 });
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), [flagMat, flagMat, flagMat, flagMat, flagMat, flagMat]);
  flag.position.z = 0.05;
  g.add(barrel, head, flag);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

/** the presenter position: a low black riser with a red edge and the show's mark, and a feather flag that moves in the wind */
function buildStand(): { group: THREE.Group; flag: THREE.Mesh; flagBase: Float32Array } {
  const g = new THREE.Group(); g.name = 'anchor-stand';
  const riser = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 1.3), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.8 }));
  riser.position.y = 0.05; riser.receiveShadow = true; riser.castShadow = true;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.022, 1.32), new THREE.MeshStandardMaterial({ color: RED, roughness: 0.5, emissive: RED, emissiveIntensity: 0.15 }));
  edge.position.y = 0.088;
  const markTex = canvasTex(512, 128, (c) => {
    c.fillStyle = CHARCOAL; c.fillRect(0, 0, 512, 128);
    c.fillStyle = RED; c.fillRect(0, 0, 112, 128);
    c.fillStyle = '#fff'; c.font = '800 46px Outfit, sans-serif'; c.textBaseline = 'middle'; c.fillText('APEX RACE DAY', 132, 66);
    c.fillStyle = GOLD; c.fillRect(132, 98, 230, 6);
  });
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.225), new THREE.MeshStandardMaterial({ map: markTex, roughness: 0.6 }));
  mark.rotation.x = -Math.PI / 2; mark.position.set(0, 0.101, 0.38);
  // the feather flag: a pole and a tall printed flag behind her shoulder
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4, metalness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 3.3, 8), poleMat);
  pole.position.set(0, 1.65, 0);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.08, 16), poleMat);
  foot.position.y = 0.04;
  const flagTex = canvasTex(256, 1024, (c) => {
    c.fillStyle = CHARCOAL; c.fillRect(0, 0, 256, 1024);
    c.fillStyle = RED; c.fillRect(0, 0, 256, 300);
    c.fillStyle = GOLD; c.fillRect(0, 300, 256, 14);
    c.save(); c.translate(150, 980); c.rotate(-Math.PI / 2);
    c.fillStyle = '#fff'; c.font = '800 96px Outfit, sans-serif'; c.textBaseline = 'middle'; c.fillText('APEX', 0, 0);
    c.fillStyle = GOLD; c.font = '700 54px Outfit, sans-serif'; c.fillText('RACE DAY', 290, 6);
    c.restore();
  });
  const fg = new THREE.PlaneGeometry(0.7, 2.6, 8, 26);
  fg.translate(0.35, 0, 0);                                                // hangs off the pole on +X
  // a feather's curved leading edge: the far side is cut lower at the top
  const fp = fg.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), y = fp.getY(i), u = x / 0.7, v = (y + 1.3) / 2.6;
    if (v > 0.75) fp.setY(i, y - u * u * (v - 0.75) * 1.4);
  }
  const flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: flagTex, roughness: 0.7, side: THREE.DoubleSide }));
  flag.position.set(0.02, 1.85, 0); flag.castShadow = true;
  const flagG = new THREE.Group(); flagG.add(pole, foot, flag); flagG.name = 'anchor-feather';
  flagG.position.set(1.9, 0, -2.6);                                       // behind her left shoulder, clear of the lens
  g.add(riser, edge, mark, flagG);
  return { group: g, flag, flagBase: Float32Array.from(fp.array as Float32Array) };
}

// ---------- the presenter ----------

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
/** per vertex: 1 on the mesh's open border, falling to 0 over `rings` rings of neighbours inward */
function edgeRings(m: THREE.Mesh, n: number, rings: number): Float32Array {
  const idx = m.geometry.getIndex(), out = new Float32Array(n);
  if (!idx) return out;
  const count = new Map<number, number>(), key = (a: number, b: number): number => (a < b ? a * 1048576 + b : b * 1048576 + a);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < idx.count; k += 3) for (let q = 0; q < 3; q++) {
    const a = idx.getX(k + q), b = idx.getX(k + (q + 1) % 3), e = key(a, b);
    count.set(e, (count.get(e) ?? 0) + 1); nb[a].push(b); nb[b].push(a);
  }
  let ring: number[] = [];
  for (const [e, c] of count) if (c === 1) { const a = Math.floor(e / 1048576), b = e % 1048576; if (!out[a]) { out[a] = 1; ring.push(a); } if (!out[b]) { out[b] = 1; ring.push(b); } }
  for (let r = 1; r <= rings && ring.length; r++) {
    const next: number[] = [], v = 1 - r / (rings + 1);
    for (const a of ring) for (const b of nb[a]) if (!out[b]) { out[b] = v; next.push(b); }
    ring = next;
  }
  return out;
}
const sm = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the wind's gusts: a slow swell with quicker flurries on top (0.2..1.3) */
function gust(t: number): number {
  return 0.62 + 0.28 * Math.sin(t * 0.37) + 0.18 * Math.sin(t * 1.13 + 1.7) + 0.12 * Math.sin(t * 2.9 + 0.4) * Math.sin(t * 0.21);
}

interface Flutter { mesh: THREE.Mesh; base: Float32Array; w: Float32Array; phase: Float32Array; amp: number }
/** the jacket's red piping: a thin ribbon on its front edges, each ribbon vertex riding one jacket vertex */
interface Piping { mesh: THREE.SkinnedMesh; src: Uint32Array; off: Float32Array; on: THREE.BufferAttribute }

export class RaceDayAnchor {
  /** her skin as a living skin (wrinkles, blood, pores, drawn teeth): node materials, so only on the WebGPU renderer */
  static nodeSkin = isRegionWebGpuRequested();
  /** her recorded lines play over the show's other shots and her figure is never built (standalone headsets: the figure is ~1 GB of graphics memory there) */
  static voiceOnly = false;
  /** an expression laid over her own (the lab's expression checks); null in the game */
  extraFace: Record<string, number> | null = null;
  readonly group = new THREE.Group();
  avatar: PlayerAvatar | null = null;
  /** her avatar is built and dressed (until then the director keeps the camera off her) */
  ready = false;
  failed = false;
  /** world wind: direction (unit, horizontal) and strength (m/s at the gusts' mean) */
  windDir = new THREE.Vector3(1, 0, 0);
  windSpeed = 7;
  private mic = buildMic();
  private stand = buildStand();
  private flutters: Flutter[] = [];
  private piping: Piping | null = null;
  private ownMats: THREE.Material[] = [];
  private t = Math.random() * 10;
  private talk = 0;
  private jaw = 0;
  private gestureL = 0;
  private headYaw = 0;
  private headPitch = 0;
  private cam = new THREE.Vector3();
  private headW = new THREE.Vector3();

  /** one built ahead (the briefing, prewarm()): the show takes it over (adopt()) instead of building her while on air */
  private static pre: RaceDayAnchor | null = null;
  /**
   * Build and compile her during the race's briefing, standing at `at` (in the scene while she builds: a hidden object's shaders do not
   * compile), then taken off the scene until the show adopts her. Once per race; a failed build is dropped.
   */
  static prewarm(scene: THREE.Scene, at: THREE.Vector3, compile?: (o: THREE.Object3D) => void | Promise<unknown>): void {
    if (RaceDayAnchor.voiceOnly || (RaceDayAnchor.pre && !RaceDayAnchor.pre.failed)) return;
    const a = new RaceDayAnchor(scene, at, 0, compile);
    a.prewarmed = true;
    RaceDayAnchor.pre = a;
  }
  /** the prewarmed anchor moved to her mark (built or still building), else a new one */
  static adopt(scene: THREE.Scene, at: THREE.Vector3, yaw: number, compile?: (o: THREE.Object3D) => void | Promise<unknown>): RaceDayAnchor {
    const a = RaceDayAnchor.pre;
    RaceDayAnchor.pre = null;
    if (!a || a.failed) return new RaceDayAnchor(scene, at, yaw, compile);
    a.prewarmed = false;
    a.scene = scene;
    a.group.position.copy(at);
    a.group.rotation.y = yaw;
    a.headW.set(at.x, at.y + 1.62, at.z);
    a.group.updateMatrixWorld(true);
    if (!a.group.parent) scene.add(a.group);
    return a;
  }
  /** built for the briefing and not yet taken by the show: off the scene once built */
  private prewarmed = false;

  /** `at`: her feet on the ground; `yaw`: the way she faces (the camera side) */
  constructor(private scene: THREE.Scene, at: THREE.Vector3, yaw: number, private compile?: (o: THREE.Object3D) => void | Promise<unknown>) {
    this.group.name = 'broadcast-anchor';
    this.group.position.copy(at);
    this.group.rotation.y = yaw;
    this.group.add(this.stand.group, this.mic);
    this.group.visible = false;                                               // the set appears with her: never a mic and riser with no one at them
    this.scene.add(this.group);
    this.headW.set(at.x, at.y + 1.62, at.z);
    void this.build();
  }

  private async build(): Promise<void> {
    try {
      const t0 = performance.now(), at: number[] = [], lap = (): void => { at.push(Math.round(performance.now() - t0)); };
      const av = await createAvatarFrom(anchorConfig()); lap();
      if (!av || !this.group.parent) { this.failed = !av; return; }
      av.root.position.y = 0.1;                                               // on the riser
      av.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(av.root);
      this.avatar = av;
      av.setFace({ mouthSmileLeft: 0.3, mouthSmileRight: 0.3, cheekSquintLeft: 0.12, cheekSquintRight: 0.12 });   // her head is fitted at rest (head sheet front); the on-air smile is ours
      this.prepareCloth(av);
      if (RaceDayAnchor.nodeSkin && av.dresser) {                               // living WebGPU skin, wet eyes, and Marschner dual-scattering hair
        await av.skinReady; lap();
        const live = livingSkinOnBody(av.dresser.body as unknown as THREE.Mesh);
        if (live) this.ownMats.push(live);
        const liveEyes = livingEyesOnRoot(av.root);
        for (const em of liveEyes) this.ownMats.push(em);
        const liveHair = livingHairOnRoot(av.root);
        for (const hm of liveHair) this.ownMats.push(hm);
      }
      this.pose(0);
      this.group.updateMatrixWorld(true);
      av.dresser?.springs?.reset();
      this.group.visible = true;                                              // before the compile: a hidden object's shaders are not compiled
      // ready once her shaders are built: WebGPU skips drawing an object while its pipeline compiles (her clothes showed, her body did not)
      await Promise.race([Promise.resolve(this.compile?.(this.group)), new Promise((r) => setTimeout(r, 45_000))]);      // (8 s called her ready with her shaders still in line: on air, only her microphone showed)
      this.ready = true; lap();
      console.info('[apex intro] Rhea is ready: figure, skin, shaders at', at.join(', '), 'ms');
      if (this.prewarmed) this.group.removeFromParent();                       // compiled: off the scene until the show adopts her
    } catch (e) { console.warn('[apex intro] anchor avatar', e); this.failed = true; }
  }

  /** the jacket's hem and front edges and the trousers' legs move in the wind; the jacket's edges get the show's red piping */
  private prepareCloth(av: PlayerAvatar): void {
    const map = av.dresser?.map;
    if (!map) return;
    // her clothes, her own materials: the weave's normal map is thread-scale and shimmers into zigzags at camera distance
    av.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.name.startsWith('garment:')) return;
      const mt = (m.material as THREE.MeshStandardMaterial).clone();
      if (mt.normalScale) mt.normalScale.set(0.12, 0.12);
      m.material = mt; this.ownMats.push(mt);
    });
    // Slim the trousers' lower legs slightly; keep `garment:blazer` at its true `garments.ts` layered standoff
    // so structured shoulder pads, folded 3D lapels (`lapel:blazer`), crimson piping (`trim:blazer`), and the
    // inner `shell-cream` top never clip or poke through!
    const body = av.dresser?.body.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    av.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!body || !m.isSkinnedMesh || m.name !== 'garment:trousers') return;
      const src = m.userData.src as Int32Array | undefined, pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (!src) return;
      for (let i = 0; i < pos.count; i++) {
        const b = src[i]; if (b < 0 || b >= body.count) continue;
        const r = map.region[b], k = r === REGION.pelvis ? 1 : 1 - 0.35 * sm(0.08, 0.42, map.legT[b]);
        pos.setXYZ(i, body.getX(b) + (pos.getX(i) - body.getX(b)) * k, body.getY(b) + (pos.getY(i) - body.getY(b)) * k, body.getZ(b) + (pos.getZ(i) - body.getZ(b)) * k);
      }
      pos.needsUpdate = true; m.geometry.computeVertexNormals();
    });
    av.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || !/^garment:(blazer|trousers)$/.test(m.name)) return;
      const src = m.userData.src as Int32Array | undefined, pos = m.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!src || !pos) return;
      const n = pos.count, w = new Float32Array(n), phase = new Float32Array(n);
      const blazer = m.name === 'garment:blazer';
      const near = blazer ? edgeRings(m, n, 3) : null;                  // 1 on the open edge, fading over three rings inward
      for (let i = 0; i < n; i++) {
        const b = src[i], y = pos.getY(i), z = pos.getZ(i), x = pos.getX(i);
        if (blazer) {
          const r = map.region[b], th = map.torsoH[b];
          const torso = r === REGION.torso || r === REGION.pelvis ? 1 : 0;    // the sleeves only stir at the cuff
          const arm = r === REGION.upperArm || r === REGION.forearm || r === REGION.hand;
          // a fitted jacket: the hem lifts, the open fronts stir; the body of it stays on her
          w[i] = arm ? 0.12 * sm(0.75, 1, map.armT[b]) : torso * Math.min(1, sm(0.3, 0.06, th) + (z > 0 && th < 0.8 ? 0.6 * near![i] : 0));
        } else {
          w[i] = 0.35 * sm(0.25, 0.95, map.legT[b]);
        }
        phase[i] = x * 9 + y * 6 + z * 4;
      }
      this.flutters.push({ mesh: m, base: Float32Array.from(pos.array as Float32Array), w, phase, amp: blazer ? 0.008 : 0.007 });
      if (blazer) this.pipe(m, pos, src);
    });
  }

  /** red piping on the jacket's open front edges (lapels, fronts, hem), as on her sheet: a 3 mm ribbon along the
   *  garment's border, skinned to the jacket's own bones, each vertex riding a jacket vertex (so it flutters with it) */
  private pipe(m: THREE.SkinnedMesh, pos: THREE.BufferAttribute, src: Int32Array): void {
    // Skip duplicate piping when `garments.ts` already built its morph-following lapel trim (`trim:blazer`)
    if (m.userData.hasLapelTrim) return;
    const idx = m.geometry.getIndex(), nor = m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const si = m.geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined, sw = m.geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    if (!idx || !nor || !si || !sw) return;
    const map = this.avatar?.dresser?.map;
    const count = new Map<number, number>(), key = (a: number, b: number): number => (a < b ? a * 1048576 + b : b * 1048576 + a);
    for (let k = 0; k < idx.count; k += 3) for (let q = 0; q < 3; q++) { const e = key(idx.getX(k + q), idx.getX(k + (q + 1) % 3)); count.set(e, (count.get(e) ?? 0) + 1); }
    const front = (i: number): boolean => {
      const r = map ? map.region[src[i]] : REGION.torso;
      return (r === REGION.torso || r === REGION.pelvis) && !(map && map.torsoH[src[i]] > 0.93);   // not the cuffs, not round the back of the neck
    };
    const P: number[] = [], S: number[] = [], SI: number[] = [], SW: number[] = [], I: number[] = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), na = new THREE.Vector3(), d = new THREE.Vector3(), side = new THREE.Vector3();
    const HALF = 0.0016, LIFT = 0.0012;
    for (const [e, c] of count) {
      if (c !== 1) continue;
      const i = Math.floor(e / 1048576), j = e % 1048576;
      if (!front(i) || !front(j)) continue;
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, j);
      na.fromBufferAttribute(nor, i).add(d.fromBufferAttribute(nor, j)).normalize();
      d.subVectors(b, a); if (d.lengthSq() < 1e-10) continue;
      side.crossVectors(na, d).normalize().multiplyScalar(HALF);
      const v0 = P.length / 3;
      for (const [vi, sgn] of [[i, 1], [i, -1], [j, 1], [j, -1]] as const) {
        const o = vi === i ? a : b;
        P.push(o.x + side.x * sgn + na.x * LIFT, o.y + side.y * sgn + na.y * LIFT, o.z + side.z * sgn + na.z * LIFT);
        S.push(vi);
        SI.push(si.getX(vi), si.getY(vi), si.getZ(vi), si.getW(vi)); SW.push(sw.getX(vi), sw.getY(vi), sw.getZ(vi), sw.getW(vi));
      }
      I.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
    if (!I.length) return;
    const g = new THREE.BufferGeometry(), on = new THREE.BufferAttribute(new Float32Array(P), 3);
    g.setAttribute('position', on);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(I); g.computeVertexNormals();
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ color: '#9c1f2a', roughness: 0.55, side: THREE.DoubleSide }));
    mesh.name = 'anchor:piping'; mesh.frustumCulled = false;
    m.parent?.add(mesh);
    mesh.bind(m.skeleton, m.bindMatrix);
    const srcU = Uint32Array.from(S), off = new Float32Array(P.length);
    for (let k = 0; k < srcU.length; k++) for (let q = 0; q < 3; q++) off[k * 3 + q] = P[k * 3 + q] - pos.array[srcU[k] * 3 + q];
    this.piping = { mesh, src: srcU, off, on };
  }

  /** where her head is, in the world (the director frames on it) */
  head(out = new THREE.Vector3()): THREE.Vector3 { return out.copy(this.headW); }
  /** the way she faces (unit, horizontal) */
  facing(out = new THREE.Vector3()): THREE.Vector3 { const y = this.group.rotation.y; return out.set(Math.sin(y), 0, Math.cos(y)); }

  /** one frame. `level`: voice loudness 0..1 (or optional real `formants` frame); `camera`: where she plays to */
  update(dt: number, level: number, camera: THREE.Vector3, formants?: FormantFrame | null): void {
    this.t += dt;
    this.cam.copy(camera);
    // speech: the jaw follows the voice quickly, the body's energy more slowly
    const k = 1 - Math.exp(-dt * 26);
    this.jaw += (level - this.jaw) * k;
    this.talk += ((level > 0.05 ? 1 : 0) - this.talk) * (1 - Math.exp(-dt * 2.5));
    this.flag(dt);
    const av = this.avatar;
    if (!av) return;
    this.pose(dt);
    const j = this.jaw, open = Math.min(1, j * 1.05);
    av.face.lookAt = camera;
    const speechFace: Record<string, number> = {
      // Her fitted face is at rest (closed mouth, head sheet front): warm on-air smile + real formant/viseme speech
      mouthSmileLeft: 0.28 + 0.08 * this.talk,
      mouthSmileRight: 0.28 + 0.08 * this.talk,
      cheekSquintLeft: 0.14,
      cheekSquintRight: 0.14,
      eyeSquintLeft: 0.12,
      eyeSquintRight: 0.12,
      mouthUpperUpLeft: 0.08,
      mouthUpperUpRight: 0.08,
    };
    if (formants) driveFormantVisemes(formants, this.t, { baseSmile: 0.28, energy: this.talk, seed: 1.7 }, speechFace);
    else driveSpeechVisemes(this.t, open, { baseSmile: 0.28, energy: this.talk, seed: 1.7 }, speechFace);
    av.setFace({ ...speechFace, ...this.extraFace });
    // the wind in her hair: world acceleration on the hair's spring chains
    const g = gust(this.t) * this.windSpeed;
    const springs = av.dresser?.springs;
    if (springs) springs.wind.copy(this.windDir).multiplyScalar(g * 1.8).add(_v.set(0, 0.6 * Math.sin(this.t * 2.3) * g * 0.15, 0));
    av.tick(dt);
    this.clothWind(g);
    // the mic in her right hand, pointed at her mouth
    this.placeMic();
  }

  private pose(dt: number): void {
    const av = this.avatar!, p = av.poser, t = this.t;
    p.begin();
    // stance: weight on one hip, a slow sway, breathing; more life while she talks
    const sway = Math.sin(t * 0.45) * 0.022 + this.talk * Math.sin(t * 1.3) * 0.01;
    p.turn('hips', Z, sway);
    p.turn('spine', Z, -sway * 0.8);
    p.turn('hips', Y, Math.sin(t * 0.3) * 0.03);
    const breath = Math.sin(t * 1.5) * 0.013;
    p.turn('spine', X, 0.02 + breath);
    p.turn('chest', X, -breath * 0.55);
    p.turn('upperChest', X, -breath * 0.30);
    // Natural clavicle respiration lift makes blazer shoulders breathe on camera
    p.turn('leftShoulder', Z, breath * 0.72);
    p.turn('rightShoulder', Z, -breath * 0.72);
    // head to the lens: eyes do most of it (FaceDriver), the head turns part of the way, nods with her phrasing
    this.group.updateMatrixWorld(true);
    const local = av.root.children[0].worldToLocal(_v.copy(this.cam));
    const hp = p.pos('head', _w);
    const dx = local.x - hp.x, dy = local.y - hp.y, dz = local.z - hp.z;
    const yawWant = Math.max(-0.5, Math.min(0.5, Math.atan2(dx, Math.max(0.2, dz))));
    const pitchWant = Math.max(-0.25, Math.min(0.25, Math.atan2(dy, Math.hypot(dx, dz))));
    const kk = dt > 0 ? 1 - Math.exp(-dt * 3) : 1;
    this.headYaw += (yawWant - this.headYaw) * kk; this.headPitch += (pitchWant - this.headPitch) * kk;
    const nod = this.talk * (Math.sin(t * 4.1) * 0.025 + Math.sin(t * 2.3 + 1) * 0.02) + this.jaw * 0.02;
    const tilt = Math.sin(t * 0.7) * 0.03 + this.talk * Math.sin(t * 1.9) * 0.03;
    p.turn('neck', Y, this.headYaw * 0.35);
    p.turn('head', Y, this.headYaw * 0.45);
    p.turn('neck', X, -this.headPitch * 0.3);
    p.turn('head', X, -this.headPitch * 0.4 + nod);
    p.turn('head', Z, tilt);
    // arms: right hand holds the mic under her chin; left hand rests in front, with a small gesture on her emphasis
    p.relaxArms(1.25, 0.22);
    const head = p.pos('head', _w).clone();
    const hips = p.pos('hips', _v).clone();
    const wristR = new THREE.Vector3(head.x - 0.07, head.y - 0.27, head.z + 0.2);
    p.engageClavicle('right', wristR);
    p.ik('rightUpperArm', 'rightLowerArm', 'rightHand', wristR, new THREE.Vector3(-0.6, -1, -0.15));
    p.aim('rightHand', 'rightMiddleProximal', new THREE.Vector3(head.x + 0.02, head.y - 0.2, head.z + 0.27));
    this.gestureL += ((this.jaw > 0.35 ? 1 : 0) * this.talk - this.gestureL) * (dt > 0 ? 1 - Math.exp(-dt * 2.4) : 1);
    if (this.talk > 0.04) {
      // Speech-synced open-palm broadcast beat gestures on her free left hand + prosodic torso phrasing
      p.blendUpperBody(Math.min(1, this.talk * 0.95), () => {
        p.speechGesture({ t, level: Math.max(this.jaw, this.gestureL * 0.75), talk: this.talk, side: 'left', intensity: 0.92 });
        // Re-anchor right mic arm after upper-body torso emphasis so the handheld microphone stays locked near her chin!
        const headMic = p.pos('head', _w).clone();
        const micWrist = new THREE.Vector3(headMic.x - 0.07, headMic.y - 0.27, headMic.z + 0.20);
        p.engageClavicle('right', micWrist);
        p.ik('rightUpperArm', 'rightLowerArm', 'rightHand', micWrist, new THREE.Vector3(-0.6, -1, -0.15));
        p.aim('rightHand', 'rightMiddleProximal', new THREE.Vector3(headMic.x + 0.02, headMic.y - 0.20, headMic.z + 0.27));
        this.curl('right', 1.45);
      });
    } else {
      const wristL = new THREE.Vector3(hips.x + 0.17, hips.y + 0.10 + Math.sin(t * 0.9) * 0.01, hips.z + 0.20);
      p.engageClavicle('left', wristL);
      p.ik('leftUpperArm', 'leftLowerArm', 'leftHand', wristL, new THREE.Vector3(0.7, -1, -0.3));
      p.aim('leftHand', 'leftMiddleProximal', new THREE.Vector3(wristL.x - 0.06, wristL.y - 0.04, wristL.z + 0.08));
      this.curl('left', 0.62);
    }
    this.curl('right', 1.45);
    av.root.children[0].updateMatrixWorld(true);
    // the head, in the world (for the camera)
    const hb = p.bones.get('head');
    if (hb) { hb.updateWorldMatrix(true, false); this.headW.setFromMatrixPosition(hb.matrixWorld); this.headW.y += 0.08; }
  }

  /** close a hand's fingers (0 open … 1.3 a fist round the mic) */
  private curl(side: 'left' | 'right', amount: number): void {
    const p = this.avatar!.poser;
    const wrist = p.pos(`${side}Hand`, new THREE.Vector3()), mid = p.pos(`${side}MiddleProximal`, new THREE.Vector3()), idx = p.pos(`${side}IndexProximal`, new THREE.Vector3()), lit = p.pos(`${side}LittleProximal`, new THREE.Vector3());
    const along = mid.clone().sub(wrist).normalize(), across = idx.clone().sub(lit);
    across.addScaledVector(along, -across.dot(along)).normalize();          // across the knuckles, square to the fingers
    if (along.lengthSq() < 0.5 || across.lengthSq() < 0.5) return;
    const axis = across.clone().multiplyScalar(side === 'right' ? -1 : 1);
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) for (const [seg, k] of [['Proximal', 0.85], ['Intermediate', 1.0], ['Distal', 0.7]] as const) p.turn(`${side}${f}${seg}`, axis, amount * k);
    p.turn(`${side}ThumbProximal`, along, (side === 'right' ? 1 : -1) * amount * 0.25);
    p.turn(`${side}ThumbIntermediate`, axis, amount * 0.3);
  }

  private placeMic(): void {
    const p = this.avatar!.poser, root = this.avatar!.root.children[0];
    const hand = p.bones.get('rightHand'), mid = p.bones.get('rightMiddleProximal');
    if (!hand || !mid) { this.mic.visible = false; return; }
    hand.updateWorldMatrix(true, false); mid.updateWorldMatrix(true, false);
    const a = _v.setFromMatrixPosition(hand.matrixWorld), b = _w.setFromMatrixPosition(mid.matrixWorld);
    const grip = a.clone().lerp(b, 1.15);
    const mouth = new THREE.Vector3().copy(this.headW); mouth.y -= 0.17;
    const fwd = this.facing(new THREE.Vector3());
    mouth.addScaledVector(fwd, 0.09);
    this.group.worldToLocal(grip); this.group.worldToLocal(mouth);
    this.mic.position.copy(grip);
    _q.setFromUnitVectors(Z, mouth.sub(grip).normalize());
    this.mic.quaternion.copy(_q);
    this.mic.position.addScaledVector(_v.set(0, 0, 0.03).applyQuaternion(_q), 1);
    this.mic.visible = true;
    void root;
  }

  private clothWind(g: number): void {
    if (!this.flutters.length) return;
    // the wind in the avatar's own frame
    const yaw = this.group.rotation.y, c = Math.cos(-yaw), s = Math.sin(-yaw);
    const wx = this.windDir.x * c + this.windDir.z * s, wz = -this.windDir.x * s + this.windDir.z * c;
    const t = this.t, str = Math.min(1.6, g / Math.max(1, this.windSpeed));
    for (const f of this.flutters) {
      const pos = f.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, arr = pos.array as Float32Array, b = f.base;
      for (let i = 0; i < f.w.length; i++) {
        const w = f.w[i];
        if (w <= 0.001) continue;
        const ph = f.phase[i];
        const flap = Math.sin(t * 6.3 - ph) * 0.55 + Math.sin(t * 9.7 - ph * 1.7) * 0.3 + Math.sin(t * 2.1 - ph * 0.4) * 0.6;
        const push = (0.55 + 0.45 * flap) * str, a = f.amp * w;
        arr[i * 3] = b[i * 3] + wx * a * push;
        arr[i * 3 + 1] = b[i * 3 + 1] + a * 0.25 * flap * str;
        arr[i * 3 + 2] = b[i * 3 + 2] + wz * a * push + a * 0.35 * flap * str * Math.sign(b[i * 3 + 2]);
      }
      pos.needsUpdate = true;
      const pp = this.piping;
      if (pp && f.mesh.name === 'garment:blazer') {
        const o = pp.on.array as Float32Array;
        for (let k = 0; k < pp.src.length; k++) { const v = pp.src[k] * 3; o[k * 3] = arr[v] + pp.off[k * 3]; o[k * 3 + 1] = arr[v + 1] + pp.off[k * 3 + 1]; o[k * 3 + 2] = arr[v + 2] + pp.off[k * 3 + 2]; }
        pp.on.needsUpdate = true;
      }
    }
  }

  private flag(dt: number): void {
    void dt;
    const f = this.stand.flag, pos = f.geometry.getAttribute('position') as THREE.BufferAttribute, b = this.stand.flagBase, arr = pos.array as Float32Array;
    const t = this.t, g = gust(t);
    for (let i = 0; i < pos.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], u = x / 0.7;
      arr[i * 3 + 2] = b[i * 3 + 2] + u * (Math.sin(t * 5.2 - x * 7 - y * 1.3) * 0.09 + Math.sin(t * 8.1 - x * 11) * 0.03) * g;
      arr[i * 3] = x * (1 - 0.06 * u * g * (0.6 + 0.4 * Math.sin(t * 3.1 - y)));
    }
    pos.needsUpdate = true;
    // the flag streams with the wind: turn its pole toward the wind's way (in the stand's frame)
    const yaw = this.group.rotation.y, lw = Math.atan2(this.windDir.x, this.windDir.z) - yaw;
    const fg = f.parent!;
    fg.rotation.y += ((lw - Math.PI / 2) - fg.rotation.y) * 0.02;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.avatar?.face.release();
    // the avatar's geometry is its own; its skin, fabric and hair textures are shared caches (the player's avatar uses them too)
    this.avatar?.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    (this.piping?.mesh.material as THREE.Material | undefined)?.dispose();
    for (const mt of this.ownMats) mt.dispose();
    for (const g of [this.stand.group, this.mic]) g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mt of mats) { for (const v of Object.values(mt)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose(); mt.dispose(); }
    });
    this.avatar = null;
  }
}
