// The opening of Chapter I (docs/era-clash-3d-narration.md, proposed): Lady Sayo, the narrator, tells how the war
// came. Each of her lines plays under its own in-engine shots, in the game's own world and light: the castle at
// dusk, her room and the letter, the goshawk Hayate leaving the castle, the hawk's flight over the burning harbour
// and the fog, the wakō ships coming out of it, and last Haru, Chen and Roland in one small boat in the harbour,
// where the naval mission begins. Skippable at any moment (Esc / Enter / Space, the Skip button, the pad's B).
//
// The hand-off is one call: play() resolves when the last shot ends (or on skip), and main.ts then starts the
// chapter (beginChapter → naval.begin()). Nothing here owns the sea or the ships: the last two beats film the naval
// mission's own wakō ships and the tenma it starts in (naval.ts, raft.ts), so the film ends where the play begins.
import * as THREE from 'three/webgpu';
import { computeAdaptiveFov } from '../../../playkit/platform/mobileStandard';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB, retarget, dressForgeModel, CMU_TO_CONTRACT, type RigSpec } from './core/character';
import { groomForgeModel } from '../../../playkit/avatar/wardrobe/forgeHeadMap';
import { livingHairOnRoot } from '../../../playkit/character/livingSkin';
import { SpringBones } from '../../../playkit/character/springBones';
import { Bird, SPECIES } from './core/bird';
import { OPENING_IDS, INTRO_IDS, NARRATOR, LINES, SAYO_INTRO_IDS } from './narration';
import { roadX } from './chapter1';
import { OTSU } from './otsu';
import { COAST_DZ } from './river';
import type { Voice } from './voice';
import { sheetMaterial } from './core/materials';

export interface OpeningCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  voice: Voice;
  world: {
    heightAt(x: number, z: number): number;
    castleHill: { spots: { yard: THREE.Vector3; keepDoor: THREE.Vector3; castleGate: THREE.Vector3 } };
  };
  /** The naval mission's sea: its wakō ships and the boat the company starts in (absent with ?nosea). */
  harbour?: { ships(): THREE.Vector3[]; boat(): { pos: THREE.Vector3; yaw: number; seats: THREE.Vector3[] } | null };
  /** Haru (the player's object) and his two companions: placed in the boat for the last shot. */
  hero: THREE.Object3D; allies: THREE.Object3D[];
  /** The look (look.ts via main.ts): the raid's smoke and fire, the sea mist; restore() hands it back to the game. */
  look: { setRaid(k: number): void; setMist(k: number): void; restore(): void };
  /** The world's fill lights and sky light, dimmed for the room by lamplight. */
  lights: { hemi: THREE.HemisphereLight; amb: THREE.AmbientLight };
  /** Where the shadow-casting sun is centred (it follows this point). */
  focus(p: THREE.Vector3): void;
  /** Compile the scene's pipelines for this camera ahead of time (renderer.compileAsync), so no shot stalls on a shader. */
  compile?(): Promise<void>;
}

/** Narrator's figure: peasant.web.glb (1.29 MB) until sayo.glb ships (?sayo=1 opts in early without a wasted 404). */
/** Lady Sayo's hair, read off her portrait (front_4x): black, parted in the centre, no fringe, a little lift on top,
 *  the sides falling past the ears' tops to the jaw before they are drawn back to a tie low at the nape. */
const SAYO_HAIR = {
  color: '#141216',
  profile: { partPosition: 0, crownLiftM: 0.01, templeVolumeM: 0.012, backVolumeM: 0.012, bangsCoverage: 0, waveAmplitude: 0.04, earExposed: false, rootHex: '#0d0c0f', midHex: '#141216', tipHex: '#1d191b' },
};
const SAYO_URLS = new URLSearchParams(globalThis.location?.search ?? '').has('sayo')
  ? ['/games/era-clash/3d/assets/characters/sayo.glb', '/games/era-clash/3d/assets/characters/peasant.glb']
  : ['/games/era-clash/3d/assets/characters/peasant.glb'];
/** A Forge model carries no clips: Sayo borrows the peasant woman's contract idle, joint for joint (as mobs.ts does). */
const LEND_URL = '/games/era-clash/3d/assets/characters/peasant.glb';
const CONTRACT_SAME: RigSpec = { ...CMU_TO_CONTRACT, map: Object.fromEntries(Object.keys(CMU_TO_CONTRACT.map).map((n) => [n, n])), srcLegs: CMU_TO_CONTRACT.dstLegs };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ease = (t: number) => t * t * (3 - 2 * t);
const lerpV = (a: THREE.Vector3, b: THREE.Vector3, t: number, out = new THREE.Vector3()) => out.copy(a).lerp(b, t);

interface Shot {
  /** Share of its line's time (the shots of one line add up to 1). */
  share: number;
  /** Camera position and target over the shot (t 0…1, eased); either may follow something that moves. */
  cam: (t: number, out: THREE.Vector3) => void;
  look: (t: number, out: THREE.Vector3) => void;
  fov?: number;
  enter?: () => void;
  tick?: (t: number, dt: number) => void;
}
interface Beat { line: string; shots: Shot[]; enter?: () => void; /** a Flow action clip shown over the scene for this beat (?intro=hybrid) */ insert?: string; /** a chapter super over the first seconds (the intro beats) */ super?: { kicker: string; title: string } }

export class Opening {
  active = false;
  private done: (() => void) | null = null;
  private skipBtn: HTMLButtonElement;
  private card: HTMLDivElement;
  private beats: Beat[] = [];
  /** The tale's four prologue beats (the story card read aloud, INTRO_IDS), filmed in the world before Sayo's six. */
  private introBeats: Beat[] = [];
  private sayoBeats: Beat[] = [];
  private superEl: HTMLDivElement;
  private superTimer = 0;
  private bi = -1; private si = 0;
  private bt = 0; private st = 0; private beatDur = 10;
  private lineDone = false;
  private beatAt = 0;
  /** Pacing record (openingShots/openingTime.mjs read it): when each beat began, frames drawn, how it ended. */
  timing = { clicked: 0, started: 0, beats: [] as { line: string; at: number; dur: number; spoke?: number; said?: number }[], frames: 0, ended: 0, skipped: false };
  private bird: Bird;
  private sayo: THREE.Object3D | null = null;
  private sayoHair: SpringBones | null = null;
  private sayoMixer: THREE.AnimationMixer | null = null;
  private room = new THREE.Group();
  private letter: { tex: THREE.CanvasTexture; draw(k: number): void } | null = null;
  private brush = new THREE.Group();
  private perch = new THREE.Group();
  private lamp: THREE.PointLight;
  private sayoKey: THREE.PointLight;
  private keep: THREE.Object3D[] = [];
  private saved: { hemi: number; amb: number; env: number; fov: number; vis: boolean[] } | null = null;
  private _a = new THREE.Vector3(); private _b = new THREE.Vector3();
  private onKey = (e: KeyboardEvent) => {
    if (!this.active || e.repeat) return;
    if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); this.skip(); }
  };

  constructor(private c: OpeningCtx) {
    this.bird = new Bird(SPECIES.goshawk, { letter: true });
    this.lamp = new THREE.PointLight(0xffb468, 0, 7, 1.6);
    // Warm firelight key on Sayo's face at the parapet (motivated by the burning harbour below; intensity 0 off-shot to avoid shader recompiles)
    this.sayoKey = new THREE.PointLight(0xffcfa0, 0, 8, 1.4);
    this.sayoKey.castShadow = false;
    this.skipBtn = document.createElement('button');
    // plain to see from the first frame: in the lower letterbox bar, with the key and the pad button that also skip
    this.skipBtn.id = 'openSkip';
    this.skipBtn.innerHTML = 'Skip to the boat&nbsp;›<span class="plajah-kbm-only" style="margin-left:10px;opacity:.6;font-size:12px">Esc</span><span class="plajah-pad-only" style="margin-left:10px;opacity:.75;font-size:12px">Ⓑ</span>';
    this.skipBtn.style.cssText = 'position:fixed;right:3vw;bottom:calc(5.5vh - 22px);z-index:40;display:none;min-height:44px;padding:12px 22px;border:1px solid #f0c46aaa;border-radius:6px;background:#000c;color:#f6ecd8;font:600 16px/1 system-ui,sans-serif;letter-spacing:.06em;cursor:pointer';
    this.skipBtn.addEventListener('click', () => this.skip());
    document.body.appendChild(this.skipBtn);
    // letterbox: the opening is a film, not the game yet
    this.card = document.createElement('div');
    this.card.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:30;display:none;box-shadow:inset 0 11vh 0 0 #000, inset 0 -11vh 0 0 #000;transition:opacity .6s';
    document.body.appendChild(this.card);
    // the chapter super (kicker + title) over the prologue beats, in the upper letterbox bar
    this.superEl = document.createElement('div');
    this.superEl.id = 'openSuper';
    this.superEl.style.cssText = 'position:fixed;left:max(4vw, env(safe-area-inset-left));top:calc(11vh + 14px);z-index:31;pointer-events:none;opacity:0;transition:opacity 1.1s ease, transform 1.4s ease;transform:translateY(6px);color:#f4e6c8;text-shadow:0 1px 3px #000,0 0 18px #000;max-width:86vw';
    document.body.appendChild(this.superEl);
    // the quest tracker, waypoint and compass belong to the game, not the film: hidden while it plays
    const css = document.createElement('style');
    css.textContent = 'body.filming #qObj, body.filming #qWay, body.filming #qCompass, body.filming #qHint, body.filming #qLog { visibility: hidden !important; }';
    document.head.appendChild(css);
  }

  /** Dev (captures): stop the clock on beat `bi`, shot `si`, at `t` (0…1); the world keeps moving under it. */
  private frozen = false;
  async still(bi: number, si: number, t: number) {
    if (!this.active) { await this.start(undefined, 0); this.c.voice.hush(); }   // all ten beats: the prologue's four, then Sayo's six
    this.frozen = true;
    const b = this.beats[bi];
    if (bi !== this.bi) { this.bi = bi; b.enter?.(); }
    this.si = si; b.shots[si].enter?.();
    this.beatDur = 10; this.st = t * Math.max(0.5, b.shots[si].share * this.beatDur);
    this.frame(0);   // the camera is on the shot now, not at the next frame (headless frames can be seconds apart)
    return b.shots.length;
  }
  get shotCounts() { return this.beats.map((b) => b.shots.length); }

  /** Pad B / Back (main.ts forwards it). */
  skip() { if (this.active) { this.timing.skipped = true; this.finish(); } }

  /**
   * `introFrom`: the first of the tale's four prologue beats still to tell (0 = all four; the Read Prologue's stills
   * may have told some while the world loaded). Absent or 4 = Sayo's six beats only.
   */
  async play(opts?: { onReady?: () => void; introFrom?: number }): Promise<void> {
    if (this.active) return;
    await this.start(opts?.onReady, opts?.introFrom ?? INTRO_IDS.length);
    return new Promise((r) => { this.done = r; });
  }
  /**
   * Everything the film needs before its first frame, started in the background while the Read Prologue plays:
   * the sets + Sayo's model AND her six voice clips decoded in parallel, then ONE scene-wide parallel pipeline
   * warm-up (against the real post scene pass, in 4 ms background slices) so Beat 1 starts with zero stall.
   */
  private prepared: Promise<void> | null = null;
  private isReady = false;
  get ready() { return this.isReady; }
  /** How long each warm-up step took, ms (openingTime.mjs reports it). */
  prep = { build: 0, clips: 0, compile: [] as number[] };
  private clipSec = new Map<string, number>();
  private hybridBeats: Beat[] = [];
  private readonly hybrid = new URLSearchParams(location.search).get('intro') === 'hybrid';
  private insertVid: HTMLVideoElement | null = null;
  /** Show a Flow action clip over the scene for this beat (null hides it); it starts so its last frame lands on the line's end. */
  private showInsert(name: string | null, dur = 8) {
    if (!name) { if (this.insertVid) { this.insertVid.pause(); this.insertVid.style.opacity = '0'; } return; }
    let v = this.insertVid;
    if (!v) {
      v = this.insertVid = document.createElement('video');
      v.playsInline = true; v.preload = 'auto';
      v.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;z-index:30;pointer-events:none;opacity:0;transition:opacity .25s;background:#000';
      document.body.appendChild(v);
    }
    const vid = v;
    vid.src = `/games/era-clash/3d/assets/film/${name}.mp4`;
    vid.volume = 0.7;
    vid.onloadedmetadata = () => { vid.currentTime = Math.max(0, (vid.duration || 8) - dur - 0.2); };
    vid.style.opacity = '1';
    void vid.play().catch(() => { vid.muted = true; void vid.play().catch(() => {}); });
  }
  prepare(): Promise<void> {
    this.prepared ??= (async () => {
      const t0 = performance.now(), prep = this.prep = { build: 0, clips: 0, compile: [] as number[] };
      const buildP = this.build().then(() => { prep.build = performance.now() - t0; });
      const clipsP = Promise.all([...INTRO_IDS, ...OPENING_IDS, ...(this.hybrid ? SAYO_INTRO_IDS : [])].map((id) => this.c.voice.getTimings(id).then((t) => { if (t.duration > 0.2) this.clipSec.set(id, t.duration); })))
        .then(() => { prep.clips = performance.now() - t0; });
      await Promise.all([buildP, clipsP]);
      // Lock Beat 0's three shots directly to Sayo's real spoken sentences in n-open-castle.mp3:
      // Shot 0 = Hero Close-Up ("My name is Sayo. I was seventeen the spring the sea opened.")
      // Shot 1 = Castle Keep ("My father, Lord Takamine, had taken his spears inland to the war,")
      // Shot 2 = Over-shoulder Bay ("and left me his castle above the bay.")
      const b0 = this.sayoBeats[0];
      if (b0?.line === 'n-open-castle' && b0.shots.length === 3) {
        const tm = await this.c.voice.getTimings('n-open-castle').catch(() => null);
        if (tm && tm.duration > 2 && tm.words.length > 10) {
          const sent1End = tm.words.find((w) => w.sentence === 1 && w.breakLevel === 2);
          const warWord = tm.words.find((w) => w.sentence >= 2 && /^war\b/i.test(w.text));
          if (sent1End) {
            const s0 = THREE.MathUtils.clamp((sent1End.end + 0.14) / tm.duration, 0.34, 0.54);
            const t1End = warWord ? (warWord.end + 0.12) / tm.duration : s0 + 0.28;
            const s1 = THREE.MathUtils.clamp(t1End - s0, 0.22, 0.38);
            const s2 = Math.max(0.18, 1 - s0 - s1);
            const norm = s0 + s1 + s2;
            b0.shots[0].share = s0 / norm;
            b0.shots[1].share = s1 / norm;
            b0.shots[2].share = s2 / norm;
          }
        }
      }
      if (this.c.compile && this.beats.length) {
        const cam = this.c.camera, was = { p: cam.position.clone(), q: cam.quaternion.clone() };
        const sh = (this.introBeats[0] ?? this.beats[0]).shots[0]; sh.cam(0, this._a); sh.look(0, this._b);
        cam.position.copy(this._a); cam.lookAt(this._b);
        const c0 = performance.now();
        await this.c.compile().catch(() => {});
        prep.compile.push(Math.round(performance.now() - c0));
        cam.position.copy(was.p); cam.quaternion.copy(was.q);
      }
      this.isReady = true;
    })();
    return this.prepared;
  }
  /** The story card's Continue (no opening this run): take the prepared sets out of the world again. */
  release() {
    if (this.active) return;
    for (const o of this.keep) o.removeFromParent();
    this.keep.length = 0; this.prepared = null; this.isReady = false;
  }
  private async start(onReady?: () => void, introFrom = INTRO_IDS.length) {
    this.timing = { clicked: performance.now(), started: 0, beats: [], frames: 0, ended: 0, skipped: false };
    await this.prepare();
    this.prepared = null;   // a later run builds afresh (finish() takes the sets down)
    this.isReady = false;
    const sayo = this.hybrid && this.hybridBeats.length ? this.hybridBeats : this.sayoBeats;
    this.beats = [...this.introBeats.slice(Math.max(0, Math.min(this.introBeats.length, introFrom))), ...sayo];
    this.active = true;
    this.timing.started = performance.now();
    this.skipBtn.style.display = ''; this.card.style.display = ''; document.body.classList.add('filming');
    addEventListener('keydown', this.onKey, true);
    const { lights, scene, camera, hero, allies } = this.c;
    this.saved = { hemi: lights.hemi.intensity, amb: lights.amb.intensity, env: (scene as unknown as { environmentIntensity?: number }).environmentIntensity ?? 1, fov: camera.fov,
      vis: [hero.visible, ...allies.map((a) => a.visible)] };
    hero.visible = false; allies.forEach((a) => (a.visible = false));
    this.c.look.setRaid(this.beats[0] === sayo[0] ? 0.55 : 0);   // the tale opens at peace; Sayo's third night burns
    // Stage Beat 0 Shot 0 (Lady Sayo's hero close-up) BEFORE revealing the 3D scene and starting her introduction
    this.enterBeat(0, false);
    this.sayoMixer?.update(0.016);
    this.frame(0);
    onReady?.();
    this.speakCurrentBeat();
  }

  /** Called every frame after the game's own tick (it owns the camera while active). */
  frame(dt: number) {
    if (!this.active) return;
    const b = this.beats[this.bi]; if (!b) return;
    const pb = !this.frozen ? this.c.voice.playbackState() : null;
    if (!this.frozen) {
      this.timing.frames++;
      if (pb && pb.id === b.line) {
        // Lock camera shot progression directly to Lady Sayo's audio clock so frame drops never desync shots from her words
        this.bt = pb.elapsed;
        let acc = 0;
        let targetSi = b.shots.length - 1;
        let targetSt = Math.max(0.5, b.shots[targetSi].share * this.beatDur);
        for (let i = 0; i < b.shots.length; i++) {
          const d = Math.max(0.5, b.shots[i].share * this.beatDur);
          if (this.bt < acc + d || i === b.shots.length - 1) {
            targetSi = i;
            targetSt = Math.max(0, this.bt - acc);
            break;
          }
          acc += d;
        }
        while (this.si < targetSi) {
          this.si++;
          b.shots[this.si].enter?.();
        }
        this.st = targetSt;
      } else {
        const k = this.lineDone ? 4 : 1;
        this.bt += dt * k;
        this.st += dt * k;
      }
    }
    const shot = b.shots[this.si];
    const sDur = Math.max(0.5, shot.share * this.beatDur);
    const t = Math.min(1, this.st / sDur);
    shot.tick?.(t, dt);
    shot.cam(ease(t), this._a); shot.look(ease(t), this._b);
    const cam = this.c.camera;
    cam.position.copy(this._a); cam.lookAt(this._b);
    const fov = computeAdaptiveFov(shot.fov ?? 40, cam.aspect, 68);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.bird.update(dt);
    this.sayoMixer?.update(dt);
    this.sayoHair?.update(dt);
    if (this.crewOn) this.seatCrew();
    if (this.frozen) return;
    if ((!pb || pb.id !== b.line) && t >= 1 && this.si < b.shots.length - 1) { this.si++; this.st = 0; b.shots[this.si].enter?.(); }
    // Advance immediately once her voice finishes the beat (with a hard ceiling if audio never fired)
    else if (this.lineDone && (this.si >= b.shots.length - 1 || t >= 0.85 || performance.now() - this.beatAt > (this.beatDur + 0.4) * 1000)) this.next();
  }

  private enterBeat(idx: number, speak = true) {
    this.bi = idx;
    const b = this.beats[this.bi];
    if (!b) { this.finish(); return; }
    this.si = 0; this.bt = 0; this.st = 0; this.lineDone = false; this.beatAt = performance.now();
    // the beat lasts exactly as long as her line (its decoded clip, else the subtitle's reading time), with no hold
    // after it; only a line too short for its shots is stretched, to 1.4 s a shot
    const words = LINES[b.line]?.text.split(/\s+/).length ?? 20;
    const clip = this.clipSec.get(b.line);
    this.beatDur = Math.max(b.shots.length * 1.4, clip ? clip : words * 0.3 + 0.5);
    b.enter?.(); b.shots[0].enter?.();
    this.showInsert(b.insert ?? null, this.beatDur);
    this.showSuper(b.super ?? null);
    this.timing.beats.push({ line: b.line, at: performance.now(), dur: this.beatDur });
    if (speak) this.speakCurrentBeat();
  }

  private speakCurrentBeat() {
    const b = this.beats[this.bi];
    if (!b) return;
    const at = this.bi;
    const rec = this.timing.beats[this.timing.beats.length - 1];
    void this.c.voice.say(b.line, { prio: 2, gapMs: 0 }).then(() => {
      if (rec) { rec.said = performance.now(); rec.spoke = this.c.voice.startedAt.get(b.line); }
      if (this.bi === at) this.lineDone = true;
    });
  }

  private next() {
    this.enterBeat(this.bi + 1, true);
  }

  private finish() {
    if (!this.active) return;
    this.active = false;
    this.timing.ended = performance.now();
    removeEventListener('keydown', this.onKey, true);
    this.c.voice.hush();
    this.showInsert(null);
    this.skipBtn.style.display = 'none'; this.card.style.display = 'none'; document.body.classList.remove('filming');
    this.showSuper(null);
    const { scene, lights, camera, hero, allies } = this.c;
    if (this.saved) {
      lights.hemi.intensity = this.saved.hemi; lights.amb.intensity = this.saved.amb;
      (scene as unknown as { environmentIntensity?: number }).environmentIntensity = this.saved.env;
      camera.fov = this.saved.fov; camera.updateProjectionMatrix();
      hero.visible = this.saved.vis[0]; allies.forEach((a, i) => (a.visible = this.saved!.vis[i + 1]));
    }
    this.c.look.restore();
    this.sayoKey.intensity = 0;
    for (const o of this.keep) o.removeFromParent();
    this.keep.length = 0;
    this.crewOn = false;
    const d = this.done; this.done = null; d?.();
  }

  private showSuper(s: { kicker: string; title: string } | null) {
    clearTimeout(this.superTimer);
    const el = this.superEl;
    if (!s) { el.style.opacity = '0'; return; }
    el.innerHTML = `<div style="font:600 12px/1.4 Cinzel,serif;letter-spacing:.22em;color:#e8b4c4">${s.kicker}</div>`
      + `<div style="font:800 clamp(20px,3.2vw,34px)/1.15 Cinzel,serif;letter-spacing:.04em;margin-top:4px">${s.title}</div>`;
    el.style.transform = 'translateY(6px)'; el.style.opacity = '0';
    requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });
    this.superTimer = window.setTimeout(() => { el.style.opacity = '0'; }, 5200);
  }

  // ── The sets ──────────────────────────────────────────────────────────────────────────────────────────
  private async build() {
    const { scene, world } = this.c;
    const yard = world.castleHill.spots.yard.clone();
    // Sayo stands at the yard's parapet, looking south over the town to the bay
    let sayoAt = yard.clone();
    for (const url of SAYO_URLS) {
      try {
        const g = await loadGLB(url);
        const fig = cloneSkinned(g.scene); fig.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
        const forged = dressForgeModel(fig);   // Sayo from the Forge: node materials, her living face skin, soft-edged hair strands
        // her hair from the avatar rig's groom (curved cards, Marschner shading, spring-hung tail) in place of the Forge's
        // strand cards: the portrait's centre part, a little lift, the sides over the ears' tops, drawn to a low tie
        const groom = forged ? groomForgeModel(fig, 'lowpony', SAYO_HAIR.color, SAYO_HAIR.profile) : null;
        if (groom) { livingHairOnRoot(fig); if (groom.springs.length) this.sayoHair = new SpringBones(fig, groom.springs, []); }
        // the Forge builds Sayo at her own 1.52 m; the stand-in is a 1.56 m figure already
        let idle = g.animations.find((a) => a.name === 'idle');
        if (!idle && url !== LEND_URL) {
          const lend = await loadGLB(LEND_URL).catch(() => null);
          const c = lend?.animations.find((a) => a.name === 'idle');
          if (lend && c) idle = retarget(g.scene, lend.scene, c, 'idle', CONTRACT_SAME);
        }
        if (idle) { this.sayoMixer = new THREE.AnimationMixer(fig); this.sayoMixer.clipAction(idle).play(); }
        fig.name = `narrator:${NARRATOR.name}`;
        this.sayo = fig; break;
      } catch { /* try the next */ }
    }
    sayoAt = yard.clone().add(V(0, 0, -3.5)); sayoAt.y = world.heightAt(sayoAt.x, sayoAt.z);
    let sayoEyeY = sayoAt.y + 1.42;
    if (this.sayo) {
      this.sayo.position.copy(sayoAt);
      this.sayo.rotation.y = Math.PI;
      this.sayoMixer?.update(0.016);
      this.sayo.updateMatrixWorld(true);
      this._box.setFromObject(this.sayo);
      if (!this._box.isEmpty()) {
        sayoEyeY = THREE.MathUtils.clamp(this._box.max.y - 0.14, sayoAt.y + 1.28, sayoAt.y + 1.68);
      }
      scene.add(this.sayo);
      this.keep.push(this.sayo);
    }
    this.sayoKey.position.set(sayoAt.x - 1.05, sayoEyeY + 0.42, sayoAt.z - 1.55);
    this.sayoKey.intensity = 0;
    scene.add(this.sayoKey);
    this.keep.push(this.sayoKey);
    // the hawk's perch: a lacquered block on a post beside her (falconers' perch, hoko)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.05, 10), new THREE.MeshStandardNodeMaterial({ color: 0x2b1d16, roughness: 0.6 }));
    post.position.y = 0.52; post.castShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.12), new THREE.MeshStandardNodeMaterial({ color: 0x6a1a14, roughness: 0.4 }));
    top.position.y = 1.07; top.castShadow = true;
    this.perch.add(post, top);
    const perchAt = sayoAt.clone().add(V(0.76, 0, 0.22)); this.perch.position.copy(perchAt); this.perch.rotation.y = Math.PI;
    scene.add(this.perch); this.keep.push(this.perch);
    const birdPerch = perchAt.clone().add(V(0, 1.1 + 0.155, 0));
    this.bird.group.position.copy(birdPerch); this.bird.group.rotation.y = Math.PI; this.bird.group.scale.setScalar(1);
    this.bird.group.visible = true;   // (the ships beat hides her; a second run starts with her back)
    scene.add(this.bird.group); this.keep.push(this.bird.group);
    this.buildRoom();

    // ── the beats ────────────────────────────────────────────────────────────────────────────────────
    const C = V(62, 46, 400);   // CASTLE_HILL's top: the keep (landmarks.ts)
    const hAt = (x: number, z: number, up: number) => V(x, world.heightAt(x, z) + up, z);
    const fixed = (p: THREE.Vector3) => (_t: number, o: THREE.Vector3) => o.copy(p);
    const path = (a: THREE.Vector3, b: THREE.Vector3) => (t: number, o: THREE.Vector3) => lerpV(a, b, t, o);
    const birdLook = (dy = 0) => (_t: number, o: THREE.Vector3) => o.copy(this.bird.group.position).setY(this.bird.group.position.y + dy);
    const setLights = (room: boolean) => {
      const s = this.saved!; const { hemi, amb } = this.c.lights;
      hemi.intensity = room ? s.hemi * 0.03 : s.hemi; amb.intensity = room ? s.amb * 0.05 : s.amb;
      (this.c.scene as unknown as { environmentIntensity?: number }).environmentIntensity = room ? 0.03 : s.env;
      this.lamp.intensity = room ? 2.6 : 0;
      if (room) this.sayoKey.intensity = 0;
    };
    const bird = this.bird;
    const flyTo = (from: THREE.Vector3, to: THREE.Vector3, bank: number) => (t: number) => {
      bird.group.position.lerpVectors(from, to, t);
      bird.group.rotation.set(0, Math.atan2(to.x - from.x, to.z - from.z), 0);
      Object.assign(bird.pose, { fold: 0, beat: 0.25 + 0.5 * Math.abs(Math.sin(t * 7)), bank: bank * Math.sin(t * Math.PI), fan: 0.35, legs: 0 });
    };
    const view = sayoAt.clone().add(V(-20, 0, -420)); view.y = 14;   // over the wall and the town, toward the bay
    const room = this.room.position;
    const desk = room.clone().add(V(0, 0.36, 0));

    const ships = () => this.c.harbour?.ships() ?? [];
    const ship = (i: number) => ships()[i] ?? ships()[0] ?? V(-104, 0, -725);
    const beats: Beat[] = [
      { line: 'n-open-castle', enter: () => setLights(false), shots: [
        // Shot 0 ("My name is Sayo. I was seventeen the spring the sea opened."): front three-quarter hero close-up of Sayo at dusk, backlit by Takamine Castle with Hayate perched beside her
        { share: 0.42, enter: () => { this.c.focus(sayoAt); this.sayoKey.intensity = 2.8; }, fov: 28,
          cam: path(V(sayoAt.x - 0.68, sayoEyeY + 0.04, sayoAt.z - 2.02), V(sayoAt.x - 0.34, sayoEyeY + 0.02, sayoAt.z - 1.38)),
          look: path(V(sayoAt.x + 0.08, sayoEyeY - 0.06, sayoAt.z + 0.02), V(sayoAt.x + 0.02, sayoEyeY - 0.03, sayoAt.z)) },
        // Shot 1 ("My father, Lord Takamine, had taken his spears inland to the war,"): grand crane up the dusk keep on its hill
        { share: 0.28, enter: () => { this.c.focus(C); this.sayoKey.intensity = 0; }, fov: 38,
          cam: path(hAt(C.x - 52, C.z - 92, 10), hAt(C.x - 42, C.z - 74, 21)),
          look: path(V(C.x, C.y + 14, C.z), V(C.x, C.y + 21, C.z)) },
        // Shot 2 ("and left me his castle above the bay."): over Sayo's shoulder looking out across the burning harbour and mist-wrapped bay
        { share: 0.30, enter: () => { this.c.focus(sayoAt); this.sayoKey.intensity = 1.6; }, fov: 34,
          cam: path(V(sayoAt.x + 0.92, sayoEyeY + 0.14, sayoAt.z + 1.55), V(sayoAt.x + 0.64, sayoEyeY + 0.10, sayoAt.z + 1.05)),
          look: path(V(sayoAt.x, sayoEyeY - 0.14, sayoAt.z - 4), view) },
      ] },
      { line: 'n-open-letter', enter: () => { setLights(true); this.c.focus(room); }, shots: [
        // the lamp, the desk, the brush moving down the paper
        { share: 0.6, fov: 32, cam: path(desk.clone().add(V(0.55, 0.62, 0.62)), desk.clone().add(V(0.32, 0.5, 0.42))), look: fixed(desk.clone().add(V(0, 0.02, 0))),
          tick: (t) => this.writeAt(t * 0.85) },
        // closer: the last column, the name
        { share: 0.4, fov: 26, cam: path(desk.clone().add(V(-0.12, 0.42, 0.3)), desk.clone().add(V(-0.08, 0.34, 0.22))), look: fixed(desk.clone().add(V(-0.06, 0.02, -0.02))),
          tick: (t) => this.writeAt(0.85 + t * 0.15) },
      ] },
      { line: 'n-open-hawk', enter: () => { setLights(false); this.sayoKey.intensity = 1.2; this.c.focus(sayoAt); Object.assign(bird.pose, { fold: 1, beat: 0, bank: 0, fan: 0.15, legs: 1 }); bird.group.position.copy(birdPerch); bird.group.rotation.set(0, Math.PI, 0); }, shots: [
        // Hayate on the perch, the letter on her leg; she rouses, opens and is gone over the parapet
        { share: 0.5, fov: 30, cam: fixed(birdPerch.clone().add(V(-0.8, 0.12, 1.0))), look: fixed(birdPerch.clone().add(V(0, 0.05, 0))),
          tick: (t) => { Object.assign(bird.pose, { fold: t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3, beat: t > 0.85 ? 0.6 : 0, fan: 0.15 + t * 0.5 }); } },
        { share: 0.5, fov: 40, cam: fixed(sayoAt.clone().add(V(-1.6, 1.4, 2.2))), look: birdLook(),
          enter: () => { bird.pose.legs = 0.4; },
          tick: (t) => { const k = t * t; bird.group.position.copy(birdPerch).add(V(0, 0.6 * t + 4 * k, -22 * k)); Object.assign(bird.pose, { fold: 0, beat: 1, bank: 0, fan: 0.7, legs: Math.max(0, 0.4 - t) }); } },
      ] },
      { line: 'n-open-coast', enter: () => { this.sayoKey.intensity = 0; }, shots: (() => {
        // down the valley over the town; over the harbour and the burning boats on the beach; out into the fog
        const a0 = sayoAt.clone().add(V(0, 12, -30)), a1 = hAt(30, 120, 40);
        const b0 = hAt(-30, -380, 26), b1 = hAt(-78, -500, 14);
        const c0 = V(-86, 12, -520), c1 = V(-20, 10, -590);
        return [
          { share: 0.34, fov: 50, enter: () => this.c.focus(a1), tick: flyTo(a0, a1, 0.25), cam: (t: number, o: THREE.Vector3) => o.copy(bird.group.position).add(V(3 - t * 2, 2.2, 7)), look: birdLook(-1.5) },
          { share: 0.33, fov: 46, enter: () => { this.c.focus(b1); this.c.look.setMist(0.6); }, tick: flyTo(b0, b1, -0.3), cam: (t: number, o: THREE.Vector3) => o.copy(bird.group.position).add(V(6, 1.5 + t, 5)), look: birdLook(-2) },
          { share: 0.33, fov: 44, enter: () => { this.c.focus(c0); this.c.look.setMist(1); }, tick: flyTo(c0, c1, 0.4), cam: fixed(V(-92, 9, -500)), look: birdLook() },
        ];
      })() },
      // (no sea: the shots still frame where the ships would come from)
      { line: 'n-open-ships', enter: () => { this.c.look.setMist(1.15); bird.group.visible = false; }, shots: [
        // low on the swell: the first hull comes out of the fog, then the other two behind it
        { share: 0.55, fov: 34, enter: () => this.c.focus(ship(0)), cam: (t, o) => o.copy(ship(0)).add(V(16 - 3 * t, 1.7, 46 - 6 * t)), look: (_t, o) => o.copy(ship(0)).setY(4.5) },
        { share: 0.45, fov: 28, enter: () => this.c.focus(ship(2)), cam: (t, o) => o.copy(ship(1)).add(V(-14 + 2 * t, 2.2, 34)), look: (_t, o) => o.copy(ship(2)).setY(5) },
      ] },
      { line: 'n-open-boat', enter: () => { this.c.look.setMist(1); this.c.look.setRaid(0.65); this.crewOn = true; this.seatCrew(true); }, shots: (() => {
        const B = () => this.c.harbour?.boat()?.pos ?? V(-24, 0, -508);
        return [
          // across the water, the small boat in the harbour's fog, the three of them aboard
          { share: 0.5, fov: 34, enter: () => this.c.focus(B()), cam: (t: number, o: THREE.Vector3) => o.copy(B()).add(V(9 - t * 2, 1.6, -7 + t)), look: (_t: number, o: THREE.Vector3) => o.copy(B()).setY(1.6) },
          // closer on Haru at the bow, looking out to where the ships are coming
          { share: 0.5, fov: 32, cam: (t: number, o: THREE.Vector3) => {
            // inside the boat, forward of him and a little to the side, at his eye height: he looks past us to the sea
            const y = this.c.harbour?.boat()?.yaw ?? Math.PI, h = this.c.hero.position;
            return o.set(h.x + Math.sin(y) * (4.4 - 0.5 * t) + Math.cos(y) * 0.9, this.headY() + 0.15, h.z + Math.cos(y) * (4.4 - 0.5 * t) - Math.sin(y) * 0.9);
          }, look: (_t: number, o: THREE.Vector3) => o.copy(this.c.hero.position).setY(this.headY() - 0.45) },
        ];
      })() },
    ];
    this.sayoBeats = beats;
    // Sayo's castle beat sets her night's look itself (the prologue beats before it may have left peace or fire)
    const castleEnter = beats[0].enter;
    beats[0].enter = () => { this.c.look.setRaid(0.55); this.c.look.setMist(0); this.crewOn = false; this.c.hero.visible = false; this.c.allies.forEach((a) => (a.visible = false)); castleEnter?.(); };
    this.hybridBeats = this.buildHybrid(beats, sayoAt, fixed);
    this.introBeats = this.buildIntro(C, hAt, fixed, path, ship, setLights);
    this.beats = [...this.introBeats, ...this.sayoBeats];
  }

  /**
   * ?intro=hybrid: the thirteen-beat opening (docs/era-clash-3d-flow-performance.md I01–I13) in Sayo's own Flow
   * voice (s-intro-NN). Beats with a set filmed in the engine re-use the six-beat opening's shots, re-timed to the new
   * lines; the rest (her father and brother, the gate, the bell, the beach, the war camp) show Kenne's Flow action
   * clip over the scene until those sets are built. Each insert is a separate beat, so swapping one for engine shots
   * later is a one-line change here.
   */
  private buildHybrid(six: Beat[], sayoAt: THREE.Vector3, fixed: (p: THREE.Vector3) => (t: number, o: THREE.Vector3) => THREE.Vector3): Beat[] {
    const [castle, letter, hawk, , ships, boat] = six;
    const re = (sh: Shot, share: number, extra?: Partial<Shot>): Shot => ({ ...sh, share, ...extra });
    // an insert beat holds the camera still behind the clip (the scene keeps its look under it)
    const hold: Shot = { share: 1, fov: 40, cam: fixed(sayoAt.clone().add(V(-0.7, 1.5, -2))), look: fixed(sayoAt.clone().add(V(0, 1.4, 0))) };
    const ins = (n: number): Beat => ({ line: SAYO_INTRO_IDS[n - 1], insert: `A${String(n).padStart(2, '0')}`, shots: [hold] });
    const id = (n: number) => SAYO_INTRO_IDS[n - 1];
    return [
      // I01: Sayo at the keep's rail at dusk; the keep on its hill
      { line: id(1), enter: castle.enter, shots: [re(castle.shots[0], 0.58), re(castle.shots[1], 0.42)] },
      ins(2), ins(3), ins(4), ins(5), ins(6),
      // I07: dawn at the rail, the smoke below (over her shoulder toward the bay, then on her face)
      { line: id(7), enter: () => { castle.enter?.(); this.c.look.setRaid(1); }, shots: [re(castle.shots[2], 0.55), re(castle.shots[0], 0.45)] },
      // I08: one lamp, the desk, the brush down the paper; I09: closer, her brother's name
      { line: id(8), enter: letter.enter, shots: [re(letter.shots[0], 1, { tick: (t) => this.writeAt(t * 0.85) })] },
      { line: id(9), enter: letter.enter, shots: [re(letter.shots[1], 1, { tick: (t) => this.writeAt(0.85 + t * 0.15) })] },
      // I10: Hayate rouses on the perch and is gone over the parapet
      { line: id(10), enter: hawk.enter, shots: hawk.shots.map((sh) => re(sh, 0.5)) },
      ins(11), ins(12),
      // I13: the first hull out of the fog, then the three in their small boat
      { line: id(13), enter: ships.enter, shots: [re(ships.shots[0], 0.5), re(boat.shots[0], 0.5, { enter: () => { boat.enter?.(); boat.shots[0].enter?.(); } })] },
    ];
  }

  /**
   * The tale's prologue (tale.ts intro + Chapter I's story, voiced as n-intro-0/1 and n-ch1-0/1), filmed in the
   * world instead of over stills: the city at peace under the snow mountain, the sea opening, the wakō out of the
   * fog and the three in their boat, the harbour burning, the streets on fire and the castle above them.
   */
  private buildIntro(C: THREE.Vector3, hAt: (x: number, z: number, up: number) => THREE.Vector3,
    fixed: (p: THREE.Vector3) => (t: number, o: THREE.Vector3) => THREE.Vector3,
    path: (a: THREE.Vector3, b: THREE.Vector3) => (t: number, o: THREE.Vector3) => THREE.Vector3,
    ship: (i: number) => THREE.Vector3, setLights: (room: boolean) => void): Beat[] {
    const look = this.c.look;
    const B = () => this.c.harbour?.boat()?.pos ?? V(-24, 0, -508);
    const quayZ = -66 + COAST_DZ;   // the harbour quay front (otsu.ts), moved south with the coast
    const rX = (z: number) => roadX(z);
    const street = (z: number, up: number, dx = 0) => hAt(rX(z) + dx, z, up);
    const peace = () => { setLights(false); look.setRaid(0); look.setMist(0); this.crewOn = false; this.c.hero.visible = false; this.c.allies.forEach((a) => (a.visible = false)); };
    return [
      { line: INTRO_IDS[0], super: { kicker: 'PROLOGUE I · SENGOKU AGE, c. 1570', title: 'The Peace of Otsu-no-ura' }, enter: peace, shots: [
        // high over the bay, drifting in toward the town, the castle and the snow mountain behind them
        { share: 0.38, fov: 50, enter: () => this.c.focus(V(0, 0, -120)),
          cam: path(V(-26, 46, quayZ - 150), V(-16, 40, quayZ - 95)), look: path(V(0, 8, -300), V(4, 18, 60)) },
        // a slow crane up the keep on its hill: Lord Takamine's castle above the bay
        { share: 0.32, fov: 36, enter: () => this.c.focus(C),
          cam: path(V(C.x - 110, C.y + 4, C.z - 170), V(C.x - 80, C.y + 16, C.z - 128)), look: path(V(C.x, C.y + 8, C.z), V(C.x, C.y + 16, C.z)) },
        // low over the water, looking out to sea: the fog rises where the seam reaches the bay
        { share: 0.30, fov: 42, enter: () => this.c.focus(V(-30, 0, quayZ - 110)),
          tick: (t) => look.setMist(0.15 + 0.85 * t),
          cam: path(V(-34, 5.5, quayZ - 60), V(-30, 3.6, quayZ - 150)), look: path(V(-30, 4, quayZ - 420), V(-24, 3, quayZ - 520)) },
      ] },
      { line: INTRO_IDS[1], super: { kicker: 'PROLOGUE II · THE SEAM IN THE SEA', title: 'Warriors of Three Ages' }, enter: () => { look.setMist(0.55); look.setRaid(0.2); }, shots: [
        // low on the swell, gliding past the wakō hulls as they come out of the fog
        { share: 0.55, fov: 36, enter: () => this.c.focus(ship(0)),
          cam: (t, o) => o.copy(ship(0)).add(V(-26 + 8 * t, 2.2, 40 - 8 * t)), look: (_t, o) => o.copy(ship(0)).setY(5) },
        // and far above them, in the same fog, one small boat with three men in it
        { share: 0.45, fov: 40, enter: () => { this.crewOn = true; this.seatCrew(true); this.c.focus(B()); look.setMist(0.9); },
          cam: (t, o) => o.copy(B()).add(V(-12 + 3 * t, 17 - 8 * t, -15 + 5 * t)), look: (_t, o) => o.copy(B()).setY(1) },
      ] },
      { line: INTRO_IDS[2], super: { kicker: 'CHAPTER I · THE HARBOUR CITY OF OTSU-NO-URA', title: 'Smoke Over Otsu-no-ura' },
        enter: () => { look.setMist(0.35); look.setRaid(1); this.crewOn = false; this.c.hero.visible = false; this.c.allies.forEach((a) => (a.visible = false)); }, shots: [
        // along the burning quay from the water: the fishing fleet and the dock warehouses alight
        { share: 0.4, fov: 40, enter: () => this.c.focus(V(-30, 0, quayZ)),
          cam: path(V(-64, 3.4, quayZ - 24), V(-22, 3.2, quayZ - 20)), look: path(V(-52, 5, quayZ + 12), V(-14, 5, quayZ + 12)) },
        // high over the harbour, up the forest road toward the Outer Wall and the smoke over the city
        { share: 0.3, fov: 46, enter: () => this.c.focus(V(0, 0, -200)),
          cam: path(V(-24, 44, quayZ - 70), V(-14, 38, quayZ - 30)), look: path(V(0, 6, -260), V(0, 10, OTSU.wallZ - 20)) },
        // the Outer Wall's gate at the end of the road
        { share: 0.3, fov: 38, enter: () => this.c.focus(street(OTSU.wallZ, 0)),
          cam: path(street(OTSU.wallZ - 46, 2.6, 2), street(OTSU.wallZ - 30, 3.4, 1.5)), look: fixed(street(OTSU.wallZ, 6)) },
      ] },
      { line: INTRO_IDS[3], super: { kicker: 'CHAPTER I · THE CASTLE SEAL', title: 'Before the Seam’s Captain Arrives' }, enter: () => { look.setMist(0.2); look.setRaid(1); }, shots: [
        // down the burning street of the Grand Marketplace, at a walker's height
        { share: 0.45, fov: 44, enter: () => this.c.focus(street(OTSU.plaza.z, 0)),
          cam: path(street(OTSU.wallZ + 4, 3.2), street(OTSU.plaza.z - 8, 2.8)), look: path(street(OTSU.plaza.z + 4, 2.4), street(OTSU.plaza.z + 16, 2.6)) },
        // and up the castle road, over the gates, to the keep: the prize
        { share: 0.55, fov: 34, enter: () => this.c.focus(C),
          cam: path(street(OTSU.otemonZ - 10, 30, 6), street(OTSU.otemonZ + 30, 42, 4)), look: path(V(C.x, C.y + 4, C.z), V(C.x, C.y + 14, C.z)) },
      ] },
    ];
  }

  private crewOn = false;
  private _box = new THREE.Box3();
  /** Haru's eye height, from his drawn bounds (the player's origin isn't at his feet on a boat). */
  private headY() { this._box.setFromObject(this.c.hero); return this._box.isEmpty() ? this.c.hero.position.y + 1.6 : this._box.max.y - 0.12; }
  /** Haru standing at the stern oar, Chen and Roland on the thwarts (the naval mission's own seats). */
  private seatCrew(show = false) {
    const { hero, allies } = this.c;
    const b = this.c.harbour?.boat();
    if (b) {
      // Haru aft of the thwarts, where he'll take the ro
      hero.position.copy(b.pos).add(V(-Math.sin(b.yaw) * 2.1, 0.3, -Math.cos(b.yaw) * 2.1));
      allies.forEach((a, i) => { const s = b.seats[i % Math.max(1, b.seats.length)]; if (s) a.position.copy(s); });
    } else {
      hero.position.set(-24, this.c.world.heightAt(-24, -470), -470);
      allies.forEach((a, i) => a.position.set(-24 + (i ? 1.4 : -1.4), this.c.world.heightAt(-24, -471), -471));
    }
    const yaw = b?.yaw ?? Math.PI;
    hero.rotation.y = yaw; allies.forEach((a) => (a.rotation.y = yaw));
    if (show) { hero.visible = true; allies.forEach((a) => (a.visible = true)); }
  }

  /** Her room by one lamp: tatami, shoji, the low desk, the inkstone, the letter being written. Off the map, underground. */
  private buildRoom() {
    const R = this.room; R.position.set(-260, -80, 220);
    const m = (col: number, rough = 0.85) => new THREE.MeshStandardNodeMaterial({ color: col, roughness: rough });
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; R.add(b); return b; };
    // tatami floor (two mats), dark heri borders
    box(3.6, 0.05, 3.6, m(0xb6a06a, 0.95), 0, -0.025, 0);
    for (const x of [-0.9, 0.9]) box(0.04, 0.052, 3.6, m(0x1f2a24), x, -0.02, 0);
    // walls: shoji (paper on a lattice), pale and lit by the lamp; a dark beam above
    // shoji sheet: four 0.9 m panels side by side per wall (panel = 0.9 x 1.8 m, stretched to the 2.2 m wall)
    const shoji = sheetMaterial('shoji_lattice', [4, 1]);
    shoji.side = THREE.DoubleSide;
    shoji.emissive = new THREE.Color(0xffdfae); shoji.emissiveIntensity = 0.18;   // lamp-lit washi
    for (const [x, z, ry] of [[0, -1.8, 0], [-1.8, 0, Math.PI / 2], [1.8, 0, Math.PI / 2], [0, 1.8, 0]] as [number, number, number][]) {
      const w = new THREE.Group(); w.position.set(x, 0, z); w.rotation.y = ry; R.add(w);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.2), shoji); p.position.y = 1.1; p.receiveShadow = p.castShadow = true; w.add(p);
    }
    box(3.7, 0.18, 3.7, m(0x2a1d14), 0, 2.29, 0);   // the ceiling
    // the low desk (tsukue), the inkstone, the brush rest
    const wood = m(0x3a2418, 0.45);
    box(0.9, 0.035, 0.45, wood, 0, 0.34, 0);
    for (const x of [-0.4, 0.4]) box(0.05, 0.32, 0.4, wood, x, 0.16, 0);
    box(0.12, 0.025, 0.18, m(0x15161a, 0.2), 0.33, 0.37, 0.02);   // suzuri
    box(0.08, 0.008, 0.05, m(0x050505, 0.05), 0.33, 0.384, -0.03);   // the ink pool
    // the letter: a canvas the brush writes onto, column by column (right to left, top to bottom)
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 384;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.315), new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.95 }));
    sheet.rotation.x = -Math.PI / 2; sheet.position.set(-0.08, 0.359, 0.02); sheet.receiveShadow = true; R.add(sheet);
    // 父上へ 霧の夜 浦に見知らぬ船 浜に上がり 舟と蔵を焼く 鐘は鳴り止まず 佐代
    const cols = ['父上へ', '霧の夜　浦に見知らぬ船', '浜に上がり　舟と蔵を焼く', '鐘は鳴り止まず', 'お早く', '佐代'];
    const total = cols.reduce((n, c) => n + c.length, 0);
    const g = cv.getContext('2d')!;
    let drawn = -1;
    const tip = new THREE.Vector3();
    const draw = (k: number) => {
      const n = Math.floor(k * total); if (n === drawn) return; drawn = n;
      g.fillStyle = '#efe7d4'; g.fillRect(0, 0, 512, 384);
      g.fillStyle = 'rgba(120,100,70,0.08)'; for (let i = 0; i < 260; i++) g.fillRect(Math.random() * 512, Math.random() * 384, 2, 1);   // washi fibre
      g.fillStyle = '#16120e'; g.textBaseline = 'top'; g.font = '30px "Yu Mincho","MS Mincho","Hiragino Mincho ProN",serif';
      let left = n, x = 470;
      for (let ci = 0; ci < cols.length && left > 0; ci++) {
        const col = cols[ci], show = Math.min(col.length, left); left -= show;
        const name = ci === cols.length - 1; const y0 = name ? 220 : 24;
        for (let j = 0; j < show; j++) g.fillText(col[j], x, y0 + j * 34);
        tip.set(x / 512 - 0.5, 0, (y0 + show * 34) / 384 - 0.5);
        x -= ci === 0 ? 70 : 62;
      }
      tex.needsUpdate = true;
    };
    draw(0);
    this.letter = { tex, draw };
    // the brush: a bamboo handle, a black tip; it follows the writing
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.2, 8), m(0xb59a5c, 0.5)); handle.position.y = 0.1;
    const bt = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.03, 8), m(0x0a0a0a, 0.3)); bt.rotation.x = Math.PI;
    this.brush.add(handle, bt); this.brush.rotation.set(0.25, 0, -0.2); R.add(this.brush);
    (this.brush.userData as { tip: THREE.Vector3 }).tip = tip;
    // the lamp: an andon, paper round a flame
    const andon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 4, 1, true), new THREE.MeshStandardNodeMaterial({ color: 0xfff0d0, emissive: 0xffa040, emissiveIntensity: 1.4, side: THREE.DoubleSide, roughness: 1 }));
    andon.position.set(0.62, 0.5, -0.35); R.add(andon);
    this.lamp.position.set(0.62, 0.55, -0.35); R.add(this.lamp);
    // her silhouette's sleeve at the frame's edge: a dark indigo fold (the figure itself waits for her Forge model)
    const sleeve = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), m(0x1b2140, 0.8)); sleeve.scale.set(0.16, 0.1, 0.3); sleeve.position.set(-0.55, 0.42, 0.35); R.add(sleeve);
    this.c.scene.add(R); this.keep.push(R);
  }

  private writeAt(k: number) {
    this.letter?.draw(Math.min(1, k));
    const tip = (this.brush.userData as { tip: THREE.Vector3 }).tip;
    const flick = Math.sin(performance.now() * 0.02) * 0.004;
    this.brush.position.set(-0.08 + tip.x * 0.42, 0.37 + Math.abs(flick), 0.02 + tip.z * 0.315);
    this.lamp.intensity = 2.6 + Math.sin(performance.now() * 0.013) * 0.25 + Math.sin(performance.now() * 0.031) * 0.15;
  }
}
