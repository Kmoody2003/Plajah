// The pre-race broadcast intro, on screen: the camera shots, the broadcast graphics (news or radio), the driver's garage, and the cloud transition
// into the drone fly-in. region.ts builds one in startDrive() for a race, calls update() from stepDrive() while it is active (it owns the camera
// then, like the fly-in does), and starts the fly-in from the hand-off pose update() returns. Timing rules are in introPlan.ts, words in introScript.ts.

import * as THREE from 'three/webgpu';
import { buildGarage, type GarageBuilding } from '../garageBuilding';
import { GARAGE_D, type Home } from '../garage/sites';
import { DEFAULT_TIMING, IntroTimeline, introSeen, lineupSec, markIntroSeen, type IntroState } from './introPlan';
import { introLines, type IntroBeat, type IntroFacts, type IntroHost, type IntroLine } from './introScript';
import { AnchorVoice, RaceDayAnchor, clipInfo, type AnchorClipId } from './anchor';
import { freshest, lineCaption, markRheaSaid, rheaFor, rheaSaid, sayingSec, type RheaBeat } from './rheaLines';
import type { CarCue } from '../carSchematics';

export interface IntroCarStats {
  manufacturer?: string;
  classLabel?: string;
  hp?: number;
  torqueNm?: number;
  topMph?: number;
  weightKg?: number;
  drivetrain?: string;
  engineLabel?: string;
  paintHex?: string;
  carNumber?: number;
}

export interface IntroGridCar { name: string; car: string; isPlayer: boolean; pos: THREE.Vector3; yaw: number; stats?: IntroCarStats }

export interface IntroDeps {
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  groundH(x: number, z: number): number;
  /** the circuit's centre line in driving order */
  route: { x: number; z: number }[];
  /** the grid, pole first; the player's car is in it */
  grid: IntroGridCar[];
  facts: IntroFacts;
  host: IntroHost;
  home: Home;
  /** the race can start smoothly (car, grid scenery and shaders in) */
  ready(): boolean;
  /** what the show's own shots film is in: the player's car, the grid's real cars and the city round the start. The show holds on its
   *  opening frame until then (with the anchor built), at most PREP_CAP_SEC, so no shot cuts to a half-loaded grid or a floating mic */
  showReady?(): boolean;
  /** the show opens on a course film (courseFilm.ts); `earlier`: it was filmed in another light than the race's */
  film?: { earlier: boolean };
  /** the live shots can be filmed now: until then a show with a film stays on it */
  set?(): boolean;
  /** say the lines aloud (the Settings host-voice switch) */
  voice(): boolean;
  duck?(on: boolean): void;
  /** compile an object's shaders in the background before it is first drawn */
  compile?(o: THREE.Object3D): void | Promise<unknown>;
  /** the camera the race was started from (the briefing's view): the show opens there, on a view whose shaders the briefing already compiled */
  entry?: { pos: THREE.Vector3; look: THREE.Vector3; fov: number };
  /** the player's bay on the circuit's pit road (its door, and the way the door faces): the garage shot is there; without one a garage is built beside the grid */
  pitBay?: { door: THREE.Vector3; yaw: number } | null;
  /** how far along the car in this grid place is, 0..1, while it is still being drawn and built (carSchematics.ts); null once it is a car */
  building?(place: number): number | null;
  seed?: number;
  store?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** the circuit's id: the recorded anchor lines that name a circuit play only there */
  circuitId?: string;
  /** optional physical door sound hook (e.g. garage bay door rolling open on hand-off) */
  onDoor?(kind: 'garage-door' | 'car-door', action: 'open' | 'shut'): void;
  /** the game's audio graph (context and the bus the anchor's recorded voice plays into); without it the show stays on captions */
  audio?(): { ctx: AudioContext; dest: AudioNode } | null;
}

/** where the drone fly-in starts: up in the clouds behind the grid */
export interface IntroHandoff { from: THREE.Vector3; look: THREE.Vector3; fov: number; near: number }

const ease = (u: number): number => u * u * (3 - 2 * u);
/** the longest the show waits on its opening frame for the grid, the city and the anchor before it goes on air anyway */
const PREP_CAP_SEC = 12;
/** the open: the briefing camera's orbit runs this long, then the show cuts to the anchor for her welcome */
const OPEN_CUT = 1.4;
/** her pit-lane link: the pause before she speaks, and the tail before the camera cranes up to the sky */
const PIT_LEAD = 0.25, PIT_TAIL = 0.35, CRANE_SEC = 2.6;
const ease5 = (u: number): number => u * u * u * (u * (u * 6 - 15) + 10);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const escHtml = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** a closed or open polyline sampled by distance */
class RouteLine {
  private cum: number[] = [0];
  readonly len: number;
  constructor(readonly pts: { x: number; z: number }[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    this.len = this.cum[this.cum.length - 1] || 1;
  }
  nearestS(x: number, z: number): number {
    let best = Infinity, bi = 0;
    for (let i = 0; i < this.pts.length; i++) { const d = (this.pts[i].x - x) ** 2 + (this.pts[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
    return this.cum[bi];
  }
  /** point and unit direction at distance s (wraps) */
  at(s: number): { x: number; z: number; dx: number; dz: number } {
    const n = this.pts.length;
    if (n < 2) return { x: this.pts[0]?.x ?? 0, z: this.pts[0]?.z ?? 0, dx: 0, dz: 1 };
    s = ((s % this.len) + this.len) % this.len;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[hi], L = Math.max(1e-6, this.cum[hi] - this.cum[lo]), u = (s - this.cum[lo]) / L;
    const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, dx, dz };
  }
  minDist(x: number, z: number): number {
    let best = Infinity;
    for (const p of this.pts) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  }
}

/** a canvas painted with soft cloud puffs: the layer the camera passes through */
function cloudCanvas(seed: number, w = 960, h = 540): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  let r = seed * 9301 + 49297;
  const rnd = (): number => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#eef3f8'); bg.addColorStop(1, '#d6e0ea');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 140; i++) {
    const x = rnd() * w, y = rnd() * h, rad = 40 + rnd() * 190, shade = 225 + Math.floor(rnd() * 30);
    const gr = g.createRadialGradient(x, y - rad * 0.2, rad * 0.1, x, y, rad);
    gr.addColorStop(0, `rgba(${shade},${shade},${Math.min(255, shade + 6)},0.85)`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  return c;
}

export class BroadcastIntro {
  active = true;
  /** the camera is up high (aerials, the sky and clouds): region.ts pauses the ground-cover rebuilds, as it does for the fly-in's high part */
  high = false;
  readonly timeline: IntroTimeline;
  private lines: Record<IntroBeat, IntroLine[]>;
  private route: RouteLine;
  private sStart: number;
  private center = new THREE.Vector3();
  private extent = 400;
  private player: IntroGridCar;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private garage: GarageBuilding | null = null;
  private garageAt = { x: 0, y: 0, z: 0, yaw: 0 };
  private atPit = false;
  private root: HTMLDivElement;
  private ui: Record<'bug' | 'strap' | 'caption' | 'card' | 'board' | 'spotlight' | 'skip' | 'top' | 'bottom', HTMLDivElement>;
  private clouds: HTMLDivElement;
  private cloudLayers: HTMLCanvasElement[] = [];
  private cloudFade = -1;
  private lookCur = new THREE.Vector3();
  private shotDt = 1/60;
  private lookInit = false;
  private padWas = false;
  private onKey: (e: KeyboardEvent) => void;
  private spokenFor = '';
  private seed: number;
  /** the anchor on camera (circuit races): her avatar at the media spot, her recorded clips, and which clip each beat plays */
  private anchor: RaceDayAnchor | null = null;
  /** seconds held on the opening frame waiting for the grid, city and anchor; -1 once on air */
  private prepT = 0;
  private prepFrom = 0;
  private voice: AnchorVoice | null = null;
  private clips: Partial<Record<IntroBeat, string>> = {};
  private scenicClips: string[] = [];
  private fillerClips: string[] = [];
  private anchorOpen = false;
  /** the camera's focus distance while it is on the anchor (region.ts softens the background with it); null on the other shots */
  focus: number | null = null;

  constructor(private d: IntroDeps) {
    this.seed = d.seed ?? Math.floor(Math.random() * 1000);
    const skippable = introSeen(d.facts.format, d.store ?? null);
    this.lines = introLines(d.facts, d.host, this.seed);
    const timing = { ...DEFAULT_TIMING, lineup: lineupSec(d.grid.length), ...(d.film ? { open: 5.4, track: 5, scenic: 5 } : {}) };
    if (d.facts.format === 'circuit' && d.audio) this.planAnchor(timing);
    this.timeline = new IntroTimeline(timing, skippable);
    this.route = new RouteLine(d.route.length >= 2 ? d.route : [{ x: 0, z: 0 }, { x: 0, z: 1 }]);
    this.player = d.grid.find((g) => g.isPlayer) ?? d.grid[d.grid.length - 1];
    this.sStart = this.route.nearestS(this.player.pos.x, this.player.pos.z);
    this.fwd.set(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
    this.right.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));
    for (const p of d.route) { this.center.x += p.x; this.center.z += p.z; }
    this.center.multiplyScalar(1 / Math.max(1, d.route.length));
    this.center.y = d.groundH(this.center.x, this.center.z);
    this.extent = d.route.reduce((m, p) => Math.max(m, Math.hypot(p.x - this.center.x, p.z - this.center.z)), 200);
    this.placeGarage();
    if (this.voice) this.placeAnchor();
    // ---- the graphics ----
    this.root = document.createElement('div');
    this.root.id = 'apexBroadcastIntro';
    this.root.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none;font-family:Outfit,Inter,sans-serif;color:#fff;overflow:hidden';
    const div = (css: string): HTMLDivElement => { const e = document.createElement('div'); e.style.cssText = css; this.root.appendChild(e); return e; };
    const news = d.facts.format === 'circuit';
    const accent = news ? '#e8283c' : '#ff2d9a', accent2 = news ? '#ffd166' : '#7ff7ff';
    this.root.style.setProperty('--acc', accent); this.root.style.setProperty('--acc2', accent2);
    this.ui = {
      top: div('position:absolute;left:0;right:0;top:0;height:7.5vh;background:#000;transform:translateY(-100%);transition:transform .6s cubic-bezier(.2,0,0,1)'),
      bottom: div('position:absolute;left:0;right:0;bottom:0;height:7.5vh;background:#000;transform:translateY(100%);transition:transform .6s cubic-bezier(.2,0,0,1)'),
      bug: div('position:absolute;left:3.2vw;top:calc(7.5vh + 18px);display:flex;align-items:center;gap:10px;font:800 13px Outfit,sans-serif;letter-spacing:.22em;opacity:0;transition:opacity .5s'),
      strap: div('position:absolute;left:3.2vw;bottom:calc(7.5vh + 92px);display:flex;flex-direction:column;gap:2px;opacity:0;transform:translateX(-20px);transition:opacity .45s,transform .45s'),
      caption: div('position:absolute;left:3.2vw;bottom:calc(7.5vh + 22px);max-width:min(64vw,980px);padding:12px 18px;border-radius:6px;background:rgba(8,10,18,.74);backdrop-filter:blur(10px);border-left:4px solid var(--acc);font:500 clamp(15px,1.35vw,21px) Inter,sans-serif;line-height:1.35;opacity:0;transition:opacity .35s'),
      card: div('position:absolute;left:3.2vw;top:calc(7.5vh + 64px);max-width:44vw;opacity:0;transform:translateY(10px);transition:opacity .5s,transform .5s'),
      board: div('position:absolute;right:3vw;top:calc(7.5vh + 64px);width:min(330px,26vw);opacity:0;transform:translateX(24px);transition:opacity .5s,transform .5s'),
      spotlight: div('position:absolute;left:3.2vw;bottom:calc(7.5vh + 94px);width:min(460px,42vw);opacity:0;transform:translateY(14px);transition:opacity .35s,transform .35s'),
      skip: div('position:absolute;right:3vw;bottom:calc(7.5vh + 22px);font:700 12px Outfit,sans-serif;letter-spacing:.2em;color:rgba(255,255,255,.75);padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.2);display:none'),
    };
    this.ui.bug.innerHTML = news
      ? `<span style="display:inline-flex;align-items:center;gap:7px;padding:5px 10px;background:${accent};border-radius:3px"><i style="width:8px;height:8px;border-radius:50%;background:#fff;animation:apexIntroBlink 1.2s infinite"></i>LIVE</span><span>${escHtml(d.host.station)}</span>${d.film?.earlier ? '<span data-earlier style="padding:4px 9px;border-radius:3px;background:rgba(8,10,18,.66);letter-spacing:.16em;font-size:11px">EARLIER TODAY</span>' : ''}`
      : `<span style="padding:5px 12px;border-radius:999px;background:${accent};box-shadow:0 0 18px ${accent}">ON AIR</span><span>${escHtml(d.host.station)}</span><span style="display:inline-flex;gap:3px;align-items:flex-end;height:16px">${[0, 1, 2, 3, 4].map((i) => `<i style="width:3px;height:100%;background:${accent2};transform-origin:bottom;animation:apexIntroEq ${0.5 + i * 0.13}s ${i * 0.07}s infinite alternate"></i>`).join('')}</span>`;
    this.ui.strap.innerHTML = `<span style="font:800 clamp(18px,1.6vw,26px) Outfit,sans-serif;letter-spacing:.04em">${escHtml(d.host.name)}</span><span style="font:600 11px Outfit,sans-serif;letter-spacing:.24em;color:${accent2};text-transform:uppercase">${escHtml(d.host.role)}</span>`;
    this.ui.skip.textContent = 'SKIP  ▸  ENTER / Ⓐ';
    const style = document.createElement('style');
    style.textContent = '@keyframes apexIntroBlink{50%{opacity:.25}}@keyframes apexIntroEq{from{transform:scaleY(.25)}to{transform:scaleY(1)}}';
    this.root.appendChild(style);
    // the cloud layer the camera passes through on the way to the fly-in
    this.clouds = document.createElement('div');
    this.clouds.style.cssText = 'position:fixed;inset:0;z-index:39;pointer-events:none;opacity:0;overflow:hidden';
    for (let i = 0; i < 2; i++) {
      const cv = cloudCanvas(this.seed + i * 17);
      cv.style.cssText = `position:absolute;left:-10%;top:-10%;width:120%;height:120%;opacity:${i ? 0.6 : 1};will-change:transform`;
      this.clouds.appendChild(cv); this.cloudLayers.push(cv);
    }
    document.body.append(this.clouds, this.root);
    requestAnimationFrame(() => { this.ui.top.style.transform = 'translateY(0)'; this.ui.bottom.style.transform = 'translateY(0)'; this.ui.bug.style.opacity = '1'; });
    this.onKey = (e: KeyboardEvent): void => {
      if (!this.active || (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space')) return;
      if (this.timeline.skip()) { e.preventDefault(); e.stopPropagation(); this.onSkip(); }
    };
    addEventListener('keydown', this.onKey, true);
    d.duck?.(true);
    // capture scripts / console: what the anchor is doing
    (window as unknown as { __apexAnchor?: () => unknown }).__apexAnchor = () => ({
      ready: !!this.anchor?.ready, failed: !!this.anchor?.failed, onCamera: this.focus !== null, focus: this.focus,
      clip: this.voice?.current ?? null, clipT: this.voice?.position() ?? null, level: this.voice?.level(0) ?? 0,
      audio: this.d.audio?.()?.ctx.state ?? null,
    });
  }

  // ---------- the anchor: who says what, where she stands, how she is framed ----------
  /** which recorded clip each beat plays, the captions to match, and beats stretched so every clip finishes on its shot */
  private planAnchor(tm: typeof DEFAULT_TIMING): void {
    const f = this.d.facts, cliff = this.d.circuitId === 'great_lakes_cliff_raceway', s = this.seed;
    const name = f.player.name, num = f.player.carNumber;
    const c = this.clips, wet = /rain|storm|wet|snow|fog/i.test(f.weather ?? ''), store = this.d.store ?? null, said = rheaSaid(store);
    let r = Math.abs(s) * 7919 + 13; const random = (): number => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
    const bikes = /moto|supercross/i.test(this.d.circuitId ?? ''), length = new Map<string, number>();
    // What she says at each moment: every line that is true of this race (rheaLines.ts, and the pilot recordings), the ones not heard lately first. Her own voice comes
    // before a silent caption: a line without a recording is used where there is no recorded one, or where the device voice speaks for her.
    const choose = (beat: RheaBeat, pilot: AnchorClipId[], n = 1): { id: string; text: string }[] => {
      const all = [...pilot.map((id) => ({ id: id as string, text: clipInfo(id)!.text })), ...(bikes ? [] : rheaFor(beat, f))], voiced = all.filter((l) => clipInfo(l.id)), pool = this.d.voice() || !voiced.length ? all : voiced;
      const got = freshest(pool, n, said, random); for (const l of got) length.set(l.id, clipInfo(l.id)?.sec ?? sayingSec(l.text)); return got;
    };
    const line = (beat: IntroBeat, l: { text: string }): IntroLine => ({ beat, caption: lineCaption(l.text, name, num), spoken: l.text });
    const slot = f.player.slot;
    const pilots: Record<'open' | 'track' | 'lineup' | 'hero' | 'garage' | 'sky', AnchorClipId[]> = {
      open: cliff ? ['open-a', 'open-b'] : [], track: cliff ? ['track-a', 'track-b'] : [], lineup: slot > 1 ? ['lineup-a', 'lineup-b'] : ['lineup-a'],
      hero: [slot <= 2 ? 'hero-c' : slot > Math.ceil(f.grid.length / 2) ? 'hero-b' : 'hero-a'], garage: ['pitlane'], sky: ['signoff'],
    };
    for (const b of ['open', 'track', 'lineup', 'hero', 'garage', 'sky'] as const) {
      const [l, ...more] = choose(b, pilots[b], b === 'track' && this.d.film ? 7 : 1); if (!l) continue;
      if (more.length) { this.scenicClips = more.map((m) => m.id); this.lines.scenic = more.map((m) => line('scenic', m)); }      // more about the course, while the film runs on
      c[b] = l.id; if (b !== 'sky') this.lines[b] = [line(b, l)];
    }
    // one per filler shot (introDirector.filler: 0 crane over the grid, 1 the anchor to camera, 2 trackside)
    const fill = choose('filler', wet ? ['filler-a', 'filler-c'] : ['filler-a', 'filler-c', 'filler-b'], 9);
    this.fillerClips = fill.map((l) => l.id); this.lines.filler = fill.map((l) => line('filler', l));
    markRheaSaid([...Object.values(c), ...this.fillerClips.slice(0, 2)], store);
    // every clip plays to its end on its own shot; Rhea opens on camera for every circuit (even caption-only lines when no pre-recorded mp3 exists for that venue)
    const sec = (id?: string): number => (id ? length.get(id) ?? 0 : 0);
    this.anchorOpen = !this.d.film && !!c.open;
    if (c.open) tm.open = Math.max(tm.open, OPEN_CUT + 0.15 + sec(c.open) + 0.45);
    if (c.track) tm.track = Math.max(tm.track, sec(c.track) + 0.7);
    tm.lineup = Math.max(tm.lineup, sec(c.lineup) + 0.8);
    tm.hero = Math.max(tm.hero, sec(c.hero) + 0.6);
    tm.filler = Math.max(tm.filler, ...this.fillerClips.map((id) => sec(id) + 0.7));
    tm.garageSec = PIT_LEAD + Math.max(3.6, sec(c.garage)) + PIT_TAIL + CRANE_SEC;
    tm.capSec = Math.max(tm.capSec, tm.open + tm.track + tm.lineup + tm.hero + 2);
    this.voice = new AnchorVoice(() => this.d.audio?.() ?? null);
    if (tm.scenic) tm.scenic = Math.max(tm.scenic, ...this.scenicClips.map((id) => sec(id) + 0.6));
    void this.voice.load([...Object.values(c), ...this.fillerClips, ...this.scenicClips]);
  }

  /**
   * Her media spot: in the pit lane in front of the player's bay, a few metres in from the pit wall, facing the garages, so the
   * camera looks past her over the wall to the track and the grid. Without a pit road: between the intro's garage and the grid.
   */
  private placeAnchor(): void {
    if (RaceDayAnchor.voiceOnly || (window as unknown as { __apexAnchorOff?: boolean }).__apexAnchorOff) return;   // debug: the show without her on set (her lines still play)
    const front = this.atPit ? 0 : GARAGE_D / 2, along = this.atPit ? 8.6 : 7;
    const at = this.garageWorld(4, 0, front + along);
    at.y = this.atPit ? this.garageAt.y : this.d.groundH(at.x, at.z);
    try {
      this.anchor = RaceDayAnchor.adopt(this.d.scene, at, this.garageAt.yaw + Math.PI, this.d.compile);   // built during the briefing when it could be
      // a cross-wind along the straight: her hair and the flag stream across the shot
      const a = this.player.yaw + 0.35;
      this.anchor.windDir.set(Math.sin(a), 0, Math.cos(a));
    } catch (e) { console.warn('[apex intro] anchor', e); this.anchor = null; }
  }

  /** a piece to camera: medium or medium-close, at her eye line, a little off her axis, with a handheld operator's drift */
  private anchorShot(kind: 'open' | 'filler' | 'pit', u: number, cut: boolean, t: number): boolean {
    const a = this.anchor;
    if (!a?.ready) return false;
    const head = a.head(new THREE.Vector3()), f = a.facing(new THREE.Vector3());
    const [dist, fov, ang, drop] = kind === 'filler' ? [2.75, 30, -0.3, 0.3] : kind === 'pit' ? [1.6, 30, 0.14, 0.13] : [1.85, 30, 0.26, 0.15];
    const c = Math.cos(ang), s = Math.sin(ang), dx = f.x * c + f.z * s, dz = f.z * c - f.x * s;
    const push = 1 - 0.06 * ease(u);                                       // the operator eases in a touch over the piece
    const right = new THREE.Vector3(dz, 0, -dx);
    const hx = 0.011 * Math.sin(t * 1.27) + 0.006 * Math.sin(t * 2.93 + 1.1) + 0.003 * Math.sin(t * 6.1);
    const hy = 0.009 * Math.sin(t * 1.07 + 2) + 0.005 * Math.sin(t * 3.71) + 0.002 * Math.sin(t * 7.3 + 0.5);
    const pos = new THREE.Vector3(head.x + dx * dist * push, head.y - 0.05, head.z + dz * dist * push).addScaledVector(right, hx);
    pos.y += hy;
    const look = new THREE.Vector3(head.x, head.y - drop, head.z).addScaledVector(right, hx * 0.35 + 0.004 * Math.sin(t * 0.9));
    look.y += hy * 0.3;
    this.shoot(pos, look, fov, 0.1, 18000, cut);
    this.focus = pos.distanceTo(head);
    return true;
  }

  // ---------- the driver's garage, beside the grid ----------
  private placeGarage(): void {
    const d = this.d, p = this.player.pos, gh = d.groundH;
    if (d.pitBay) {                                                        // the circuit's pit road: the player's own bay, door facing the lane
      this.garageAt = { x: d.pitBay.door.x, y: d.pitBay.door.y, z: d.pitBay.door.z, yaw: d.pitBay.yaw };
      this.atPit = true;
      return;
    }
    let best: { x: number; z: number; y: number; score: number } | null = null;
    for (const side of [1, -1]) for (const dist of [26, 34, 44]) for (const k of [0, -16, 16]) {
      const cx = p.x + this.right.x * dist * side + this.fwd.x * k, cz = p.z + this.right.z * dist * side + this.fwd.z * k;
      if (this.route.minDist(cx, cz) < 17) continue;
      const hs: number[] = [];
      for (const ox of [-6, 0, 6]) for (const oz of [-8, 0, 8]) hs.push(gh(cx + this.right.x * ox + this.fwd.x * oz, cz + this.right.z * ox + this.fwd.z * oz));
      const range = Math.max(...hs) - Math.min(...hs);
      if (range > 1.6) continue;
      hs.sort((a, b) => a - b);
      const score = range + dist * 0.02 + Math.abs(k) * 0.01;
      if (!best || score < best.score) best = { x: cx, z: cz, y: hs[4], score };
    }
    if (!best) { const cx = p.x + this.right.x * 30, cz = p.z + this.right.z * 30; best = { x: cx, z: cz, y: gh(cx, cz), score: 0 }; }
    const yaw = Math.atan2(p.x - best.x, p.z - best.z);                  // the bay door (+z) faces the grid
    this.garageAt = { x: best.x, y: best.y, z: best.z, yaw };
    try {
      const g = buildGarage(this.d.home);
      // no real lights in the open world: a new light changes every material's light set and would recompile the whole scene
      const lights: THREE.Object3D[] = [];
      g.group.traverse((o) => { if ((o as THREE.Light).isLight) lights.push(o); });
      for (const l of lights) { if ((l as THREE.SpotLight).target) (l as THREE.SpotLight).target.removeFromParent(); l.removeFromParent(); }
      g.setLights(true);
      g.group.add(this.nameSign());
      g.group.position.set(best.x, best.y, best.z);
      g.group.rotation.y = yaw;
      g.group.name = 'broadcast-intro-garage';
      this.d.scene.add(g.group);
      this.garage = g;
      this.d.compile?.(g.group);
    } catch (e) { console.warn('[apex intro] garage', e); this.garage = null; }
  }

  private nameSign(): THREE.Mesh {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 200;
    const g = c.getContext('2d')!;
    const news = this.d.facts.format === 'circuit';
    g.fillStyle = '#0c0e14'; g.fillRect(0, 0, 1024, 200);
    g.fillStyle = news ? '#e8283c' : '#ff2d9a'; g.fillRect(0, 0, 200, 200);
    g.fillStyle = '#fff'; g.font = '800 120px Outfit, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(this.d.facts.player.carNumber), 100, 108);
    g.textAlign = 'left'; g.font = '800 92px Outfit, sans-serif';
    g.fillText(this.d.facts.player.name.toUpperCase(), 236, 104, 760);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.1), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(0, 4.75, GARAGE_D / 2 + 0.06);
    return m;
  }

  private garageWorld(lx: number, ly: number, lz: number, out = new THREE.Vector3()): THREE.Vector3 {
    const a = this.garageAt, s = Math.sin(a.yaw), c = Math.cos(a.yaw);
    return out.set(a.x + lx * c + lz * s, a.y + ly, a.z - lx * s + lz * c);
  }

  // ---------- the shots ----------
  private shoot(pos: THREE.Vector3, look: THREE.Vector3, fov: number, near: number, far: number, cut: boolean, lookRate = 0): void {
    const cam = this.d.camera, gh = this.d.groundH(pos.x, pos.z);
    if (pos.y < gh + 0.8) pos.y = gh + 0.8;
    this.high = pos.y - gh > 60;
    if (cut || !this.lookInit || lookRate <= 0) { this.lookCur.copy(look); this.lookInit = true; }
    else this.lookCur.lerp(look, 1 - Math.pow(1 - lookRate, this.shotDt * 60));
    cam.position.copy(pos);
    cam.lookAt(this.lookCur);
    if (cam.fov !== fov || cam.near !== near || cam.far !== far) { cam.fov = fov; cam.near = near; cam.far = far; cam.updateProjectionMatrix(); }
  }

  /** the opening: from the briefing camera, a slow orbit and push-in around what it was looking at (no cut from the briefing) */
  private opening(u: number, cut: boolean, offset = 0): void {
    const e = this.d.entry;
    if (!e || e.pos.distanceTo(e.look) < 60) { this.aerial(u, cut, this.player.yaw + Math.PI * 1.15, 1); return; }
    const dx = e.pos.x - e.look.x, dz = e.pos.z - e.look.z, R0 = Math.hypot(dx, dz), H0 = e.pos.y - e.look.y, a0 = Math.atan2(dx, dz);
    const k = ease(u), a = a0 + offset + k * 0.26, R = R0 * (1 - 0.14 * k), H = H0 * (1 - 0.16 * k);
    const pos = new THREE.Vector3(e.look.x + Math.sin(a) * R, e.look.y + H, e.look.z + Math.cos(a) * R);
    this.shoot(pos, e.look.clone(), e.fov + (44 - e.fov) * k, 2, 40000, cut);
  }

  private aerial(u: number, cut: boolean, angle0: number, rScale: number): void {
    const R = clamp(this.extent * 0.95 * rScale, 320, 2600), H = clamp(this.extent * 0.42 * rScale, 150, 1100);
    const a = angle0 + u * 0.32;
    const pos = new THREE.Vector3(this.center.x + Math.sin(a) * R, this.center.y + H, this.center.z + Math.cos(a) * R);
    this.shoot(pos, this.center.clone(), 42, 2, 40000, cut);
  }

  private trackDolly(u: number, cut: boolean, s0: number, s1: number, side: number, h: number): void {
    const e = ease(u), s = s0 + (s1 - s0) * e;
    const p = this.route.at(this.sStart + s), q = this.route.at(this.sStart + s + 45);
    // Use a chord across the dolly, avoiding a lateral jump at each polyline joint.
    const a = this.route.at(this.sStart+s-6), b = this.route.at(this.sStart+s+6);
    const len = Math.hypot(b.x-a.x,b.z-a.z) || 1;
    const rx = (b.z-a.z)/len, rz = -(b.x-a.x)/len;                                           // right of the direction of travel
    const pos = new THREE.Vector3(p.x + rx * 9 * side, 0, p.z + rz * 9 * side);
    pos.y = this.d.groundH(pos.x, pos.z) + h;
    const look = new THREE.Vector3(q.x, this.d.groundH(q.x, q.z) + 1.2, q.z);
    this.shoot(pos, look, 50, 1, 18000, cut, 0.2);
  }

  private lineup(u: number, cut: boolean): string {
    const grid = this.d.grid, front = grid[0].pos, back = this.player.pos;
    const f = this.fwd, r = this.right;
    const along = (v: THREE.Vector3): number => (v.x - back.x) * f.x + (v.z - back.z) * f.z;
    const L0 = along(front) + 7, L1 = -3, L = L0 + (L1 - L0) * ease5(u);
    // walk the grid 5.5 m right of its own centre line (the two columns), close enough to stay inside a street circuit's walls
    const lat = grid.reduce((m, g) => m + (g.pos.x - back.x) * r.x + (g.pos.z - back.z) * r.z, 0) / grid.length + 5.5;
    const pos = new THREE.Vector3(back.x + f.x * L + r.x * lat, 0, back.z + f.z * L + r.z * lat);
    pos.y = this.d.groundH(pos.x, pos.z) + 1.35;
    let near = grid[0], nd = Infinity;
    for (const g of grid) { const dd = Math.abs(along(g.pos) - (L - 2.5)); if (dd < nd) { nd = dd; near = g; } }
    // Keep driver labels discrete but blend the framing continuously across the two grid columns.
    const look = new THREE.Vector3();
    let total = 0;
    for (const g of grid) {
      const distance = (along(g.pos) - (L - 2.5)) / 4;
      const weight = 1 / ((1 + distance * distance) ** 2);
      look.addScaledVector(g.pos, weight);
      total += weight;
    }
    look.divideScalar(total); look.y += 0.7;
    this.shoot(pos, look, 38, 0.5, 18000, cut, 0.08);
    return near.name;
  }

  private hero(u: number, cut: boolean): void {
    const p = this.player.pos, a = this.player.yaw + 0.55 + ease(u) * 1.45, r = 6.4 - u * 0.8;
    const pos = new THREE.Vector3(p.x + Math.sin(a) * r, p.y + 1.05 + u * 0.25, p.z + Math.cos(a) * r);
    this.shoot(pos, new THREE.Vector3(p.x, p.y + 0.6, p.z), 34, 0.3, 18000, cut);
  }

  private filler(u: number, cut: boolean, i: number): void {
    const k = i % 3, p = this.player.pos;
    if (k === 0) {                                                         // crane over the grid, looking down the field to the pole
      const pos = new THREE.Vector3(p.x - this.fwd.x * 22 + this.right.x * 6, p.y + 10 + ease(u) * 16, p.z - this.fwd.z * 22 + this.right.z * 6);
      const front = this.d.grid[0].pos;
      this.shoot(pos, new THREE.Vector3(front.x + this.fwd.x * 40, front.y, front.z + this.fwd.z * 40), 46, 1, 20000, cut);
    } else if (k === 1) {                                                 // the anchor to camera; else a low sweep along the waiting grid (never cut back to the opening shot)
      if (this.anchorShot('filler', u, cut, this.timeline.state.elapsed)) return;
      const front = this.d.grid[0].pos;
      const pos = new THREE.Vector3(front.x + this.fwd.x * (14 - u * 6) + this.right.x * 7.5, front.y + 2.2 + ease(u) * 1.8, front.z + this.fwd.z * (14 - u * 6) + this.right.z * 7.5);
      this.shoot(pos, new THREE.Vector3(p.x, p.y + 0.9, p.z), 40, 0.5, 18000, cut);
    } else {                                                              // high wide push over the start straight toward turn one (distinct from the opening & track shots)
      const front = this.d.grid[0].pos;
      const pos = new THREE.Vector3(front.x + this.fwd.x * (45 + ease(u) * 35) - this.right.x * 28, front.y + 22 - ease(u) * 5, front.z + this.fwd.z * (45 + ease(u) * 35) - this.right.z * 28);
      this.shoot(pos, new THREE.Vector3(front.x + this.fwd.x * 160, front.y + 1.5, front.z + this.fwd.z * 160), 44, 1, 20000, cut);
    }
  }

  private garageShot(beat: 'garage' | 'sky', u: number, cut: boolean): void {
    const g = this.garage;
    if (!g && !this.atPit) {                                               // no garage (build failed): tilt up from the grid instead
      const p = this.player.pos, pos = new THREE.Vector3(p.x - this.fwd.x * 18, p.y + 3 + (beat === 'sky' ? 6 + u * 8 : u * 6), p.z - this.fwd.z * 18);
      const up = beat === 'sky' ? 140 + u * 400 : ease(u) * 140;
      this.shoot(pos, new THREE.Vector3(p.x + this.fwd.x * 30, p.y + up, p.z + this.fwd.z * 30), 48, 0.5, 40000, cut);
      return;
    }
    const front = this.atPit ? 0 : GARAGE_D / 2, back = this.atPit ? 11 : 15;   // in the pit lane the camera stays inside the pit wall
    if (beat === 'garage') {
      const e = ease(u), e2 = ease(clamp((u - 0.35) / 0.65, 0, 1));
      const pos = this.garageWorld(-1.5 + e * 1.5, 1.6 + e * 5.4, front + back - e * 4);
      const look = this.garageWorld(0, 2.6 + e2 * 70, front - e2 * 6);
      this.shoot(pos, look, 46, 0.3, 40000, cut);
    } else {
      const e = ease(u);
      const pos = this.garageWorld(0, 7 + e * 9, front + back - 4 - e * 2);
      const look = this.garageWorld(0, 72.6 + e * 420, front - 6 - e * 4);
      this.shoot(pos, look, 46 + e * 6, 0.3, 40000, cut);
    }
  }

  // ---------- graphics ----------
  private show(el: HTMLDivElement, on: boolean, html?: string): void {
    if (html !== undefined && el.innerHTML !== html) el.innerHTML = html;
    const o = on ? '1' : '0';
    if (el.style.opacity !== o) { el.style.opacity = o; el.style.transform = on ? 'none' : el === this.ui.board ? 'translateX(24px)' : el === this.ui.strap ? 'translateX(-20px)' : (el === this.ui.card || el === this.ui.spotlight) ? 'translateY(12px)' : ''; }
  }

  private lineFor(st: IntroState): IntroLine | null {
    const ls = this.lines[st.beat];
    if (!ls.length) return null;
    return ls[st.beat === 'scenic' ? st.scenicIndex % ls.length : st.beat === 'filler' ? st.fillerIndex % ls.length : 0];
  }

  /** the beat's recorded clip, at its moment in the shot; device speech (the Settings switch) for lines without a recording */
  private speak(st: IntroState): void {
    const key = `${st.beat}:${st.beat === 'scenic' ? st.scenicIndex : st.fillerIndex}`;
    const clip = st.beat === 'scenic' ? this.scenicClips[st.scenicIndex % Math.max(1, this.scenicClips.length)] : st.beat === 'filler' ? (this.voice ? this.fillerClips[st.fillerIndex % this.fillerClips.length] : undefined) : this.clips[st.beat];
    if (!clip || !this.voice || !clipInfo(clip)) { this.say(this.lineFor(st), key); return; }
    if (this.spokenFor === key) return;
    const at = st.beat === 'open' ? OPEN_CUT + 0.15 : st.beat === 'garage' ? PIT_LEAD : st.beat === 'sky' ? 0.1 : 0.3;
    if (st.beatT < at) return;
    if (this.voice.play(clip)) { this.spokenFor = key; try { speechSynthesis?.cancel(); } catch { /* none */ } return; }
    if (st.beatT > at + 1.2) { this.spokenFor = ''; this.say(this.lineFor(st), key); }   // not decoded in time: the device voice, if it is on
  }

  private say(line: IntroLine | null, key: string): void {
    if (!line || this.spokenFor === key) return;
    this.spokenFor = key;
    if (!this.d.voice() || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const ut = new SpeechSynthesisUtterance(line.spoken);
      ut.rate = this.d.host.kind === 'radio' ? 1.08 : 1.0; ut.pitch = 1;
      speechSynthesis.speak(ut);
    } catch { /* no speech engine */ }
  }

  private graphics(st: IntroState, current: string): void {
    const f = this.d.facts, acc2 = this.d.facts.format === 'circuit' ? '#ffd166' : '#7ff7ff';
    const flex = st.phase === 'flex';
    const early = this.d.film?.earlier ? this.ui.bug.querySelector<HTMLElement>('[data-earlier]') : null; if (early && !this.onFilm) early.remove();
    const line = this.lineFor(st);
    this.show(this.ui.caption, !!line && (flex || st.beat === 'garage'), line ? escHtml(line.caption) : '');
    this.show(this.ui.strap, st.beat === 'open' || st.beat === 'garage');
    const card = st.beat === 'track' || (st.beat === 'scenic' && st.scenicIndex === 0 && st.beatT < 3)
      ? `<div style="font:700 11px Outfit,sans-serif;letter-spacing:.3em;color:${acc2}">${escHtml(f.tag)}</div><div style="font:800 clamp(30px,3.4vw,54px) Outfit,sans-serif;line-height:1.02;margin:6px 0 10px">${escHtml(f.circuit)}</div>${f.facts.map((l) => `<div style="font:500 14px Inter,sans-serif;color:rgba(255,255,255,.82);margin:3px 0">${escHtml(l)}</div>`).join('')}<div style="font:700 12px Outfit,sans-serif;letter-spacing:.2em;margin-top:10px">${f.laps} ${f.laps === 1 ? 'LAP' : 'LAPS'}${f.weather ? ' · ' + escHtml(f.weather.toUpperCase()) : ''}</div>`
      : st.beat === 'hero'
        ? `<div style="font:700 11px Outfit,sans-serif;letter-spacing:.3em;color:${acc2}">YOUR DRIVER · CAR ${f.player.carNumber}</div><div style="font:800 clamp(34px,4vw,64px) Outfit,sans-serif;line-height:1;margin:6px 0 8px">${escHtml(f.player.name)}</div><div style="font:600 16px Inter,sans-serif;color:rgba(255,255,255,.85)">${escHtml(f.player.car)}</div><div style="font:700 12px Outfit,sans-serif;letter-spacing:.2em;margin-top:8px">STARTING P${f.player.slot} OF ${f.grid.length}</div>`
        : '';
    this.show(this.ui.card, !!card, card || undefined);
    const lineupOn = st.beat === 'lineup' || (st.beat === 'filler' && st.fillerIndex % 3 === 0);
    if (lineupOn) {
      const rows = f.grid.map((g, i) => {
        const on = g.name === current, me = g.isPlayer;
        const made = this.d.building?.(i) ?? null, bar = made === null ? '' : `<i style="flex:none;width:44px;height:3px;border-radius:2px;background:linear-gradient(90deg,#7fd4ff ${Math.round(made * 8) * 12.5}%,rgba(127,212,255,.2) 0);box-shadow:0 0 8px rgba(89,198,255,.7)"></i>`;
        return bar && `<div style="display:flex;gap:10px;align-items:center;padding:5px 10px;border-radius:4px;background:${on ? 'rgba(89,198,255,.2)' : 'transparent'};color:#a9e0ff;font:${on ? 700 : 500} 13px Inter,sans-serif"><b style="width:26px;font:800 13px Outfit,sans-serif">P${i + 1}</b><span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(g.name)}</span>${bar}</div>` || `<div style="display:flex;gap:10px;align-items:center;padding:5px 10px;border-radius:4px;background:${on ? 'rgba(255,255,255,.16)' : 'transparent'};${me ? `color:${acc2};` : ''}font:${on ? 700 : 500} 13px Inter,sans-serif"><b style="width:26px;font:800 13px Outfit,sans-serif;color:${me ? acc2 : 'rgba(255,255,255,.6)'}">P${i + 1}</b><span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(g.name)}</span><span style="font:500 11px Inter,sans-serif;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:42%">${escHtml(g.car)}</span></div>`;
      }).join('');
      this.show(this.ui.board, true, `<div style="padding:12px 10px;border-radius:8px;background:rgba(8,10,18,.72);backdrop-filter:blur(10px);border-top:3px solid var(--acc)"><div style="font:800 12px Outfit,sans-serif;letter-spacing:.28em;padding:0 10px 8px">STARTING GRID</div>${rows}</div>`);
      // Broadcast Special-FX Driver Profile + Model & Spec Telemetry Card synced to the active grid car as its holographic blueprint sweeps into real bodywork!
      const spotIdx = this.d.grid.findIndex((g) => g.name === current);
      const spotCar = spotIdx >= 0 ? this.d.grid[spotIdx] : null;
      if (spotCar && this.focus === null && !this.onFilm) {
        const sc = spotCar.stats;
        const paint = sc?.paintHex || (spotCar.isPlayer ? '#ff7a2f' : '#59c6ff');
        const made = this.d.building?.(spotIdx) ?? null;
        const holoTag = made !== null
          ? `<span style="padding:2px 7px;border-radius:3px;background:rgba(89,198,255,.22);border:1px solid rgba(127,212,255,.65);color:#9be2ff;font:700 10px Outfit,sans-serif;letter-spacing:.18em">HOLO-SCAN ${Math.min(99, Math.round(made * 100))}%</span>`
          : `<span style="padding:2px 7px;border-radius:3px;background:rgba(255,209,102,.18);border:1px solid rgba(255,209,102,.55);color:${acc2};font:700 10px Outfit,sans-serif;letter-spacing:.18em">GRID READY</span>`;
        const initials = spotCar.name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
        const num = sc?.carNumber ?? (spotIdx + 1);
        // Deterministic stylized racing driver portrait (helmet + tinted visor reflection + racing suit collar in team livery)
        const portraitSvg = `<svg viewBox="0 0 84 84" width="76" height="76" style="display:block;border-radius:6px;background:linear-gradient(155deg,#101c2f 0%,#060b14 100%);border:1px solid rgba(89,198,255,.35);flex:none">
          <defs><linearGradient id="v${spotIdx}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8be4ff" stop-opacity=".92"/><stop offset="55%" stop-color="#17385c"/><stop offset="100%" stop-color="#050a14"/></linearGradient></defs>
          <path d="M10 84 C12 63 24 56 42 56 C60 56 72 63 74 84 Z" fill="${paint}" opacity=".9"/>
          <path d="M29 57 L42 68 L55 57 L59 84 L25 84 Z" fill="#101520" opacity=".88"/>
          <rect x="33" y="48" width="18" height="12" rx="4" fill="#1e2430"/>
          <ellipse cx="42" cy="34" rx="20" ry="21" fill="#e8eef7"/>
          <path d="M22 31 C22 17 31 12 42 12 C53 12 62 17 62 31 L58 26 C52 21 32 21 26 26 Z" fill="${paint}"/>
          <path d="M24 31 C30 27 54 27 60 31 C59 40 53 44 42 44 C31 44 25 40 24 31 Z" fill="url(#v${spotIdx})"/>
          <path d="M28 32 C34 29.5 44 29.5 52 31" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".55" fill="none"/>
          <text x="7" y="16" fill="rgba(255,255,255,.78)" font-family="Outfit,sans-serif" font-weight="800" font-size="11">#${num}</text>
          <text x="76" y="79" text-anchor="end" fill="rgba(255,255,255,.7)" font-family="Outfit,sans-serif" font-weight="700" font-size="10">${escHtml(initials)}</text>
        </svg>`;
        const statsRow = sc?.hp
          ? `<div style="display:flex;gap:12px;margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,.12);font:700 11px Outfit,sans-serif;letter-spacing:.12em;color:rgba(255,255,255,.88)"><span><b style="color:${acc2}">${Math.round(sc.hp)}</b> HP</span>${sc.topMph ? `<span><b style="color:#7fd4ff">${Math.round(sc.topMph)}</b> MPH</span>` : ''}${sc.weightKg ? `<span><b>${Math.round(sc.weightKg)}</b> KG</span>` : ''}${sc.drivetrain ? `<span style="opacity:.75">${escHtml(sc.drivetrain)}</span>` : ''}${sc.classLabel ? `<span style="margin-left:auto;color:#7fd4ff">${escHtml(sc.classLabel)}</span>` : ''}</div>`
          : '';
        this.show(this.ui.spotlight, true, `<div style="display:flex;gap:13px;align-items:center;padding:12px 14px;border-radius:8px;background:linear-gradient(125deg,rgba(7,14,28,.88),rgba(11,18,34,.78));backdrop-filter:blur(12px);border-left:4px solid ${paint};box-shadow:0 12px 32px rgba(0,0,0,.45)">${portraitSvg}<div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:8px;margin-bottom:3px"><span style="padding:2px 7px;border-radius:3px;background:var(--acc);font:800 11px Outfit,sans-serif;letter-spacing:.14em">P${spotIdx + 1}</span>${holoTag}</div><div style="font:800 20px Outfit,sans-serif;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(spotCar.name)}</div><div style="font:700 13px Inter,sans-serif;color:#a9e0ff;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(spotCar.car)}</div>${sc?.engineLabel ? `<div style="font:600 11px Outfit,sans-serif;letter-spacing:.12em;color:rgba(255,255,255,.68);margin-top:2px">${escHtml(sc.engineLabel)}</div>` : ''}${statsRow}</div></div>`);
      } else this.show(this.ui.spotlight, false);
    } else {
      this.show(this.ui.board, false);
      this.show(this.ui.spotlight, false);
    }
    this.ui.skip.style.display = this.timeline.skippable && flex ? 'block' : 'none';
  }

  private onSkip(): void {
    try { speechSynthesis?.cancel(); } catch { /* none */ }
    this.voice?.stop();
    this.spokenFor = '';
  }

  private pollPad(): void {
    let down = false;
    try { for (const p of navigator.getGamepads?.() ?? []) if (p && (p.buttons[0]?.pressed || p.buttons[9]?.pressed)) down = true; } catch { /* no pads */ }
    if (down && !this.padWas && this.timeline.skip()) this.onSkip();
    this.padWas = down;
  }

  // ---------- behind the titles (raceTitles.ts) ----------
  /** the shots the show will use, stood for in turn while the titles cover the picture: what each needs (shaders, pictures, streamed buildings) is asked for then, not on air */
  static readonly REHEARSALS = 8;
  rehearse(k: number): void {
    const n = k % BroadcastIntro.REHEARSALS;
    if (n === 0) this.aerial(0, true, this.player.yaw + Math.PI * 1.15, 1.12);
    else if (n === 1) { if (!this.anchorShot('open', 0, true, 0)) this.lineup(0.02, true); }
    else if (n === 2) this.trackDolly(0.1, true, 60, 260, 1, 4.5);
    else if (n === 3) this.trackDolly(0.8, true, 60, 260, 1, 4.5);
    else if (n === 4) this.lineup(0.15, true);
    else if (n === 5) this.lineup(0.6, true);
    else if (n === 6) this.hero(0.4, true);
    else this.garageShot('garage', 0.2, true);
    this.focus = null; this.lookInit = false;
    this.d.camera.updateMatrixWorld();
  }
  /** the show is on its course film, not on the game's own picture */
  get onFilm(): boolean { const b = this.timeline.state.beat; return !!this.d.film && this.prepT < 0 && (b === 'open' || b === 'track' || b === 'scenic'); }
  /** the film never arrived: the show opens live, as on a course that has none */
  withoutFilm(): void { this.d.film = undefined; this.timeline.noFilm(); }
  /** the anchor is on her mark, or will not be needed */
  get setReady(): boolean { return !this.anchor || this.anchor.ready || this.anchor.failed; }
  /** the titles are lifting: the clock starts now */
  goLive(): void { this.prepT = -1; }

  /** Keep each grid car in its glowing blueprint until the live lineup pan reaches it, then sweep seamlessly into its pre-loaded painted bodywork on camera! */
  carCue(at: THREE.Vector3, isPlayer: boolean): CarCue {
    const st = this.timeline.state, c = this.d.camera.position, d = Math.hypot(c.x - at.x, c.z - at.z);
    if (this.onFilm || st.beat === 'open' || st.beat === 'track' || st.beat === 'scenic') return { draw: false, reveal: false };
    if (st.beat === 'lineup') {
      return {
        draw: d < 42 || st.beatU > 0.72,
        reveal: d < 24 || st.beatU > 0.80 || (isPlayer && st.beatU > 0.65),
      };
    }
    if (st.beat === 'hero') return { draw: true, reveal: true };
    return { draw: true, reveal: true };
  }

  /** one frame: moves the camera and the graphics. Returns the fly-in's start pose on the frame the intro hands off, else null. */
  update(dt: number, presentationDt = dt): IntroHandoff | null {
    if (!this.active) return null;
    this.pollPad();
    this.shotDt = Math.min(dt, 0.1);
    // Physics caps its time step at 100 ms. Keep the broadcast clock moving
    // through shader stalls while keeping the camera interpolation stable.
    // hold the show on its opening frame (no clock, no lines) until what it films is in; the anchor counts once built or failed
    if (this.prepT >= 0) {
      const anchorIn = !this.anchorOpen || !this.anchor || this.anchor.ready || this.anchor.failed;
      if (this.prepT === 0) this.prepFrom = performance.now();
      const waited = (performance.now() - this.prepFrom) / 1000;                 // real seconds: a slow machine's long frames must not stretch the cap
      if ((this.d.showReady?.() ?? true) && anchorIn || waited >= PREP_CAP_SEC) { console.info('[apex intro] on air after', waited.toFixed(1), 's', { anchor: anchorIn, scene: this.d.showReady?.() ?? true }); this.prepT = -1; }
      else this.prepT += Math.max(dt, 1e-3);
    }
    const st = this.timeline.step(this.prepT >= 0 ? 0 : presentationDt, this.d.ready(), this.d.set?.() ?? true);
    const cut = st.changed;
    this.garage?.update(dt);
    if (cut && st.beat === 'garage') { this.garage?.setDoor(true); this.d.onDoor?.('garage-door', 'open'); }
    let current = '';
    this.focus = null;
    if (this.onFilm) { /* the film is the picture: the camera stands for the live shots to come (region.ts) */ }
    else switch (st.beat) {
      case 'open':
        // the welcome is to camera: the briefing camera's orbit, then a cut to the anchor (once she is built)
        if (!(this.anchorOpen && st.beatT >= OPEN_CUT && this.anchorShot('open', (st.beatT - OPEN_CUT) / Math.max(0.1, st.beatDur - OPEN_CUT), this.anchorCut('open', st), st.elapsed)))
          this.aerial(st.beatU, cut, this.player.yaw + Math.PI * 1.15, 1.12);
        break;
      case 'track': this.trackDolly(st.beatU, cut, 60, 260, 1, 4.5); break;
      case 'lineup': {
        // When a course film covered the opening beat, give Rhea a crisp 2.6 s live on-camera intro before gliding down the grid!
        const liveWelcomeSec = this.d.film && !this.anchorOpen && this.anchor?.ready ? 2.6 : 0;
        if (liveWelcomeSec > 0 && st.beatT < liveWelcomeSec && this.anchorShot('open', st.beatT / liveWelcomeSec, this.anchorCut('lineup-welcome', st), st.elapsed)) {
          current = this.d.grid[0]?.name ?? '';
        } else {
          const gridU = liveWelcomeSec > 0 ? clamp((st.beatT - liveWelcomeSec) / Math.max(0.5, st.beatDur - liveWelcomeSec), 0, 1) : st.beatU;
          current = this.lineup(gridU, cut || (liveWelcomeSec > 0 && this.cutTo('lineup-grid')));
        }
        break;
      }
      case 'hero': this.hero(st.beatU, cut); break;
      case 'filler': this.filler(st.beatU, cut, st.fillerIndex); break;
      case 'garage': {
        // her last link, from pit lane, then the crane up past the garage to the sky
        const link = this.anchor?.ready ? Math.max(0, st.beatDur - CRANE_SEC) : 0;   // no anchor on camera: the crane takes the whole beat
        if (link > 0 && st.beatT < link && this.anchorShot('pit', st.beatT / link, this.anchorCut('garage', st), st.elapsed)) break;
        const u = link > 0 ? clamp((st.beatT - link) / CRANE_SEC, 0, 1) : st.beatU;
        this.garageShot('garage', u, cut || this.cutTo('crane'));
        break;
      }
      case 'sky': this.garageShot(st.beat, st.beatU, cut); break;
      case 'clouds': this.high = true; break;
    }
    // the clouds close in as the camera tilts to the sky, and stay closed until the race is ready
    const cloud = st.beat === 'sky' ? ease(clamp((st.beatU - 0.2) / 0.8, 0, 1)) : st.beat === 'clouds' || st.phase === 'done' ? 1 : 0;
    this.setClouds(cloud, st.elapsed);
    if (st.beat === 'sky' && cut) { this.ui.top.style.transform = 'translateY(-100%)'; this.ui.bottom.style.transform = 'translateY(100%)'; }
    this.graphics(st, current);
    this.speak(st);
    this.tickAnchor(dt);
    if (st.phase !== 'done') return null;
    // ---- hand-off: up in the clouds behind the grid ----
    this.active = false;
    if (!this.timeline.state.skipped) markIntroSeen(this.d.facts.format, this.d.store ?? null);
    this.root.style.transition = 'opacity .4s'; this.root.style.opacity = '0';
    this.d.duck?.(false);
    this.cloudFade = 0;
    if (this.garage) { this.garage.group.removeFromParent(); }
    if (this.anchor) this.anchor.group.visible = false;                   // her sign-off plays on over the clouds; she stays off the race
    this.focus = null;
    const p = this.player.pos;
    const from = new THREE.Vector3(p.x - this.fwd.x * 430 + this.right.x * 120, p.y + 640, p.z - this.fwd.z * 430 + this.right.z * 120);
    return { from, look: new THREE.Vector3(p.x + this.fwd.x * 60, p.y, p.z + this.fwd.z * 60), fov: 50, near: 1 };
  }

  private setClouds(a: number, t: number): void {
    const o = a.toFixed(3);
    if (this.clouds.style.opacity !== o) this.clouds.style.opacity = o;
    if (a > 0) this.cloudLayers.forEach((cv, i) => { cv.style.transform = `translate(${Math.sin(t * 0.21 + i) * 3}%, ${Math.cos(t * 0.17 + i * 2) * 2}%) scale(${1.05 + i * 0.08})`; });
  }

  /** after the hand-off: the clouds part over the first moments of the fly-in. Returns false once they are gone (then call dispose()). */
  afterHandoff(dt: number): boolean {
    if (this.cloudFade < 0) return false;
    this.cloudFade += dt;
    const u = clamp(this.cloudFade / 1.5, 0, 1);
    this.clouds.style.opacity = (1 - ease(u)).toFixed(3);
    this.cloudLayers.forEach((cv, i) => { cv.style.transform = `scale(${1.1 + i * 0.1 + ease(u) * (1.6 + i * 0.8)})`; });   // pushed outwards: the camera drops through them
    if (u >= 1) { this.cloudFade = -1; return false; }
    return true;
  }

  /** a cut to the anchor's camera happens once per beat (the shot after it is a new set-up, so it's a cut too) */
  private shotKey = '';
  private cutTo(k: string): boolean { if (this.shotKey === k) return false; this.shotKey = k; return true; }
  private anchorCut(beat: string, st: IntroState): boolean { return this.cutTo(`anchor:${beat}:${st.fillerIndex}`); }

  /** her pose, face, voice-driven lips and the wind, while the camera is near enough to see it */
  private tickAnchor(dt: number): void {
    const a = this.anchor;
    if (!a || !a.group.visible) return;
    const near = this.d.camera.position.distanceToSquared(a.group.position) < 90 * 90;
    if (near || !a.ready) {
      let lvl = this.voice?.level() ?? 0;
      const fm = this.voice?.formants() ?? null;
      // Caption-only circuit lines (without a pre-recorded mp3): synthesize natural syllable cadence while on camera so she speaks livelily instead of freezing!
      if (lvl <= 0.01 && this.focus !== null && this.ui.caption.style.opacity === '1') {
        const el = this.timeline.state.elapsed;
        const phrase = Math.sin(el * 1.45) > -0.58 ? 1 : 0;
        lvl = phrase * (0.24 + 0.44 * Math.abs(Math.sin(el * 6.8 + Math.sin(el * 2.3) * 1.4)) * (0.65 + 0.35 * Math.sin(el * 11.7)));
      }
      a.update(Math.min(dt, 0.1), lvl, this.d.camera.position, fm);
    }
  }

  dispose(): void {
    this.active = false;
    this.voice?.dispose(); this.voice = null;
    this.anchor?.dispose(); this.anchor = null;
    removeEventListener('keydown', this.onKey, true);
    try { speechSynthesis?.cancel(); } catch { /* none */ }
    this.root.remove(); this.clouds.remove();
    if (this.garage) {
      const g = this.garage.group;
      g.removeFromParent();
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mt of mats) { for (const v of Object.values(mt)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose(); mt.dispose(); }
      });
      this.garage = null;
    }
    this.d.duck?.(false);
  }
}
