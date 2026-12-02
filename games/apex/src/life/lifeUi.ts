import * as THREE from 'three';
import type { LifeSim, Whereabouts } from './lifeSim';
import { h01 } from './rng';
import { DOW_NAME, dow } from './schedule';
import { COURT, courtFloor } from '../sports/basketball';

// The population sim in the world, on foot: the residents who are out of doors near you (walking between places, at the courts and parks, fishing, at a
// yard sale) drawn as simple figures; E at a building's door shows who lives or works there and what they are doing right now. Everyone you have met
// goes in the Journal with the latest from their lives.

export interface LifeHost {
  ground: (x: number, z: number) => number;
  clock: () => { day: number; minute: number };
  banner: (text: string, kind?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  /** the Journal's discovered set (shared with fishing) */
  discover: (key: string) => boolean;
  known: () => string[];
  /** can this building be walked into (interiors) */
  enterable?: (placeId: number) => boolean;
}

const MAX_FIG = 28, RANGE = 85;
const SHIRTS = [0xd7262e, 0x2a5aa8, 0xf2c200, 0x3aa35b, 0xff7a1a, 0x8e44ad, 0xf2f2f2, 0x1d1d22, 0x14b8a6, 0xe0457b, 0x8b5a2b, 0x5d6d7e];
const SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0xf1c27d, 0xffdbac, 0x5a3825];

interface Fig { g: THREE.Group; legs: THREE.Mesh[]; arms: THREE.Mesh[]; pid: number; x: number; z: number; yaw: number; walk: number }
const COURT_W = 28, COURT_D = 15;

export class LifeUi {
  readonly group = new THREE.Group();
  private figs: Fig[] = [];
  private card: HTMLDivElement;
  private cardAt: number | null = null;
  private t = 0; private scanT = 0;
  private shown: Whereabouts[] = [];
  private mats = new Map<number, THREE.MeshStandardMaterial>();

  constructor(public life: LifeSim, private host: LifeHost) {
    this.group.name = 'residents';
    this.card = document.createElement('div');
    this.card.style.cssText = 'position:fixed;right:24px;top:90px;width:380px;max-height:70vh;overflow:auto;display:none;padding:18px 20px;border-radius:20px;background:rgba(2,2,2,.8);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.14);color:#fff;font:400 12.5px Inter,sans-serif;z-index:32;line-height:1.45';
    document.body.appendChild(this.card);
  }

  private mat(c: number): THREE.MeshStandardMaterial { let m = this.mats.get(c); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 }); this.mats.set(c, m); } return m; }
  private makeFig(pid: number): Fig {
    const g = new THREE.Group();
    const shirt = this.mat(SHIRTS[Math.floor(h01('shirt', pid) * SHIRTS.length)]), skin = this.mat(SKIN[Math.floor(h01('skin', pid) * SKIN.length)]), pants = this.mat(h01('pants', pid) < 0.5 ? 0x2b3446 : 0x3a3a3a);
    const p = this.life.people[pid], k = p.age < 13 ? 0.62 + p.age * 0.025 : 1;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.5, 3, 8), shirt); body.position.y = 1.15; body.scale.set(1, 1, 0.7); g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), skin); head.position.y = 1.62; g.add(head);
    const legs = [-0.09, 0.09].map((x) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.8, 0.14), pants); l.geometry.translate(0, -0.4, 0); l.position.set(x, 0.85, 0); g.add(l); return l; });
    const arms = [-0.24, 0.24].map((x) => { const a = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.09), shirt); a.geometry.translate(0, -0.3, 0); a.position.set(x, 1.42, 0); g.add(a); const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), skin); hand.position.y = -0.62; a.add(hand); return a; });
    g.scale.setScalar(k);
    this.group.add(g);
    return { g, legs, arms, pid, x: 0, z: 0, yaw: 0, walk: 0 };
  }

  /** each frame on foot: refresh who is about (a few times a second) and move the figures */
  step(dt: number, at: THREE.Vector3, onFoot: boolean): void {
    this.t += dt;
    if (!onFoot) { if (this.figs.length) this.clearFigs(); this.closeCard(); return; }
    if (this.cardAt !== null) { const pl = this.life.places[this.cardAt]; if (Math.hypot(pl.door[0] - at.x, pl.door[1] - at.z) > 18) this.closeCard(); }
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.5;
      const { day, minute } = this.host.clock();
      for (const p of this.life.placesNear(at.x, at.z, 220)) if (p.use === 'court') this.court(p.id);
      this.shown = this.life.outdoorsNear(at.x, at.z, RANGE, day, minute, MAX_FIG * 2).filter((w) => {
        if (w.seg.act !== 'travel' || w.seg.fromPlace === undefined) return true;
        const a = this.life.places[w.seg.fromPlace], b = this.life.places[w.seg.place];
        return Math.hypot(a.x - b.x, a.z - b.z) < 900;                                // longer trips are made by car: not on foot here
      }).slice(0, MAX_FIG);
      const want = new Set(this.shown.map((w) => w.person.id));
      for (const f of [...this.figs]) if (!want.has(f.pid)) { this.group.remove(f.g); this.figs.splice(this.figs.indexOf(f), 1); }
      for (const w of this.shown) if (!this.figs.some((f) => f.pid === w.person.id)) { const f = this.makeFig(w.person.id); f.x = w.x; f.z = w.z; this.figs.push(f); }
    }
    for (const f of this.figs) {
      const w = this.shown.find((s) => s.person.id === f.pid); if (!w) continue;
      // spread people out around the spot they share (a court, a park bench, a porch), and keep the walkers moving along their leg
      const spread = w.seg.act === 'travel' ? 0 : this.life.places[w.seg.place].outdoor ? 7 : 2.5;
      const a = h01('spot', f.pid) * Math.PI * 2, r = spread * (0.35 + 0.65 * h01('rad', f.pid));
      let tx = w.x + Math.cos(a) * r, tz = w.z + Math.sin(a) * r;
      const onCourt = this.life.places[w.seg.place].use === 'court' && w.seg.act !== 'travel';
      if (onCourt) {                                                                    // pickup ball: a new spot on the court every couple of seconds
        const beat = Math.floor(this.t / 2.2 + h01('beat', f.pid) * 3);
        tx = w.x + (h01('cx', f.pid, beat) - 0.5) * (COURT_W - 3); tz = w.z + (h01('cz', f.pid, beat) - 0.5) * (COURT_D - 2);
      }
      const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
      const sp = Math.min(d, (onCourt ? 4.2 : 1.4) * dt * (d > 6 && !onCourt ? 4 : 1));
      if (d > 0.05) { f.x += dx / d * sp; f.z += dz / d * sp; f.yaw = Math.atan2(dx, dz); f.walk += sp * 3.2; }
      else if (w.seg.act === 'fishing') f.yaw = a + Math.PI;                             // facing out over the water
      const onSlab = this.life.places[w.seg.place].use === 'court' && w.seg.act !== 'travel';
      f.g.position.set(f.x, onSlab ? this.floorOf(w.seg.place) : this.host.ground(f.x, f.z), f.z); f.g.rotation.y = f.yaw;
      const sw = d > 0.05 ? Math.sin(f.walk) * 0.5 : 0;
      f.legs[0].rotation.x = sw; f.legs[1].rotation.x = -sw;
      f.arms[0].rotation.x = -sw * 0.8; f.arms[1].rotation.x = sw * 0.8;
      if (w.seg.act === 'fishing' && d <= 0.05) { f.arms[0].rotation.x = -1.1; f.arms[1].rotation.x = -0.9; }   // holding a rod out
    }
  }

  private courts = new Map<number, THREE.Group>();
  private floors = new Map<number, number>();
  private floorOf(id: number): number { let y = this.floors.get(id); if (y === undefined) { const p = this.life.places[id]; y = courtFloor(this.host.ground, p.x, p.z); this.floors.set(id, y); } return y; }
  /** a basketball court where the population puts one: slab, lines, two hoops (built when you come near, kept after) */
  private court(id: number): void {
    if (this.courts.has(id)) return;
    const pl = this.life.places[id], g = new THREE.Group(), y = this.floorOf(id);
    // the slab's top is the court floor; it runs 2.5 m down so sloping ground never shows a gap under its edge
    const slab = new THREE.Mesh(new THREE.BoxGeometry(COURT_W + 2, 2.5, COURT_D + 2), new THREE.MeshStandardMaterial({ color: 0x2f5d50, roughness: 0.85 }));
    slab.position.y = -1.25; g.add(slab);
    // painted lines as flat 8 cm strips (1-pixel lines vanish at any distance)
    const L: number[] = [], hw = COURT_W / 2, hd = COURT_D / 2, lw = 0.04;
    const seg = (a: number[], b: number[]): void => {
      const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1, ox = -dz / n * lw, oz = dx / n * lw, y = 0.085;
      L.push(a[0] + ox, y, a[1] + oz, b[0] + ox, y, b[1] + oz, b[0] - ox, y, b[1] - oz, a[0] + ox, y, a[1] + oz, b[0] - ox, y, b[1] - oz, a[0] - ox, y, a[1] - oz);
    };
    seg([-hw, -hd], [hw, -hd]); seg([hw, -hd], [hw, hd]); seg([hw, hd], [-hw, hd]); seg([-hw, hd], [-hw, -hd]); seg([0, -hd], [0, hd]);
    for (let k = 0; k < 24; k++) { const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2; seg([Math.cos(a0) * 1.8, Math.sin(a0) * 1.8], [Math.cos(a1) * 1.8, Math.sin(a1) * 1.8]); }
    // the three-point line (the 2 in a pickup game): an arc of 6.75 m round each rim, straight down to the baseline in the corners; the lane
    for (const sx of [-1, 1]) {
      const rx = hw - COURT.hw + COURT.rimX, A = Math.asin(6.6 / COURT.arc);
      for (let k = 0; k < 24; k++) { const a0 = -A + (k / 24) * 2 * A, a1 = -A + ((k + 1) / 24) * 2 * A; seg([sx * (rx - Math.cos(a0) * COURT.arc), Math.sin(a0) * COURT.arc], [sx * (rx - Math.cos(a1) * COURT.arc), Math.sin(a1) * COURT.arc]); }
      const cx = rx - Math.cos(A) * COURT.arc;
      seg([sx * cx, -6.6], [sx * hw, -6.6]); seg([sx * cx, 6.6], [sx * hw, 6.6]);
      seg([sx * (hw - 5.8), -2.45], [sx * hw, -2.45]); seg([sx * (hw - 5.8), 2.45], [sx * hw, 2.45]); seg([sx * (hw - 5.8), -2.45], [sx * (hw - 5.8), 2.45]);
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(L, 3));
    g.add(new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7, side: THREE.DoubleSide })));
    const metal = new THREE.MeshStandardMaterial({ color: 0x6b7178, metalness: 0.6, roughness: 0.4 }), board = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 }), rim = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.5 });
    for (const sx of [-1, 1]) {
      // the hoop where the game (sports/basketball.ts) expects it: rim 1.575 m in from the baseline at 3.05 m, the board 1.2 m in
      const off = hw - COURT.hw;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.9, 8), metal); pole.position.set(sx * (hw + 0.5), 1.95, 0); g.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.1), metal); arm.position.set(sx * (off + COURT.boardX + 0.85), 3.45, 0); g.add(arm);
      const bb = new THREE.Mesh(new THREE.BoxGeometry(0.05, COURT.boardY1 - COURT.boardY0, COURT.boardHalfW * 2), board); bb.position.set(sx * (off + COURT.boardX + 0.025), (COURT.boardY0 + COURT.boardY1) / 2, 0); g.add(bb);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(COURT.rimR, 0.02, 6, 16), rim); ring.rotation.x = Math.PI / 2; ring.position.set(sx * (off + COURT.rimX), COURT.rimY, 0); g.add(ring);
      const net = new THREE.Mesh(new THREE.CylinderGeometry(COURT.rimR, COURT.rimR * 0.6, 0.42, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, transparent: true, opacity: 0.55, side: THREE.DoubleSide })); net.position.set(sx * (off + COURT.rimX), COURT.rimY - 0.21, 0); g.add(net);
    }
    g.position.set(pl.x, y, pl.z);
    this.group.add(g); this.courts.set(id, g);
  }

  /** a resident's figure on its own (for the interiors), not managed by the street view */
  spawnFigure(pid: number): THREE.Group { const f = this.makeFig(pid); this.group.remove(f.g); return f.g; }

  private clearFigs(): void { for (const f of this.figs) this.group.remove(f.g); this.figs = []; this.shown = []; }

  /** E at a door: the building's card. Returns false when no building is close */
  inspect(at: THREE.Vector3): boolean {
    if (this.cardAt !== null) { this.closeCard(); return true; }
    let best = -1, bd = 14;
    for (const p of this.life.placesNear(at.x, at.z, 60)) { const d = Math.hypot(p.door[0] - at.x, p.door[1] - at.z); if (d < bd) { bd = d; best = p.id; } }
    if (best < 0) return false;
    if (this.host.discover('life')) this.host.banner('DISCOVERED · THE PEOPLE OF THE CITY  —  E AT ANY DOOR', 'gold', 3600);
    const { day, minute } = this.host.clock(), c = this.life.describe(best, day, minute);
    for (const hh of this.life.reg.households) if (hh.home === best) this.host.discover('hh:' + hh.id);
    this.cardAt = best;
    const sec = (t: string): string => `<div style="font:700 10px Outfit,sans-serif;letter-spacing:.22em;color:#D0BCFF;margin:12px 0 4px">${t}</div>`;
    this.card.innerHTML = `<div style="font:800 19px Outfit,sans-serif">${c.title}</div><div style="color:rgba(255,255,255,.6)">${c.sub}</div>`
      + sec('WHO') + c.lines.filter(Boolean).map((l) => `<div>${l}</div>`).join('')
      + sec(`RIGHT NOW · ${DOW_NAME[dow(day)].toUpperCase()} ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.floor(minute % 60)).padStart(2, '0')}`) + c.now.map((l) => `<div style="color:rgba(255,255,255,.8)">${l}</div>`).join('')
      + (c.news.length ? sec('LATELY') + c.news.map((l) => `<div style="color:rgba(255,255,255,.75);margin-bottom:4px">${l}</div>`).join('') : '')
      + `<div style="margin-top:12px;color:${this.host.enterable?.(best) ? '#ffd400' : 'rgba(255,255,255,.4)'};font-size:11px">${this.host.enterable?.(best) ? 'E again to go inside · walk away to close' : 'E to close'}</div>`;
    this.card.style.display = 'block';
    return true;
  }
  closeCard(): void { this.cardAt = null; this.card.style.display = 'none'; }
  /** the building whose card is open */
  get cardPlace(): number | null { return this.cardAt; }

  /** who is that? the resident nearest the walker, for a name over their head (the HUD line) */
  nearestName(at: THREE.Vector3): string | null {
    let best: Fig | null = null, bd = 4;
    for (const f of this.figs) { const d = Math.hypot(f.x - at.x, f.z - at.z); if (d < bd) { bd = d; best = f; } }
    if (!best) return null;
    const w = this.shown.find((s) => s.person.id === best!.pid); if (!w) return null;
    const p = w.person; this.host.discover('hh:' + p.hh);
    return `${p.first} ${p.last}, ${p.age} · ${this.life.doing(w)}`;
  }

  /** the Journal page: the households you know and the latest from them */
  bookHtml(): string {
    const { day, minute } = this.host.clock();
    const known = new Set(this.host.known().filter((k) => k.startsWith('hh:')).map((k) => Number(k.slice(3))));
    if (!known.size) return `<div style="font:800 20px Outfit,sans-serif;margin-top:22px">People you know</div><div style="color:rgba(255,255,255,.55);margin-top:6px">Nobody yet. Knock on a door (E), or say hello to someone on the street.</div>`;
    const ppl = new Set<number>(); for (const h of known) for (const m of this.life.reg.households[h]?.members ?? []) ppl.add(m);
    const news = this.life.beats(day, minute, 400).filter((b) => b.story.people.some((p) => ppl.has(p))).slice(0, 10);
    return `<div style="font:800 20px Outfit,sans-serif;margin-top:22px">People you know · ${known.size} households</div>`
      + (news.length ? news.map((b) => `<div style="margin:6px 0;color:rgba(255,255,255,.8)"><b style="color:#D0BCFF">${DOW_NAME[dow(b.day)].slice(0, 3)}</b> ${b.text}</div>`).join('') : '<div style="color:rgba(255,255,255,.55);margin-top:6px">Quiet week so far.</div>')
      + `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-top:10px">${[...known].slice(0, 24).map((h) => { const hh = this.life.reg.households[h]; if (!hh) return ''; return `<div style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.05)"><b>${hh.name}</b><div style="color:rgba(255,255,255,.55);font-size:12px">${this.life.places[hh.home].address}</div><div style="font-size:12px;color:rgba(255,255,255,.75)">${hh.members.map((m) => { const p = this.life.people[m]; return `${p.first} (${this.life.doing(this.life.where(m, day, minute))})`; }).join(' · ')}</div></div>`; }).join('')}</div>`;
  }
}
