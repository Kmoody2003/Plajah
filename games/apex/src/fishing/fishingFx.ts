import * as THREE from 'three';
import { FishingSession, type FishEvent, type FishInput } from './fishingGame';
import { classifyWater, HABITAT_LABEL, type FishSpot, type WaterQuery } from './habitat';
import { Journal } from './journal';
import { LURES, speciesById, type Conditions, type Lure } from './species';

// Fishing on foot, in the world: E at the water's edge takes the rod out. Hold SPACE to charge the cast and let go to throw; Q changes the lure;
// a worm or a fly is left to sit, the lures are reeled in with W (or the right trigger). When the bobber goes under (or the rod jerks), SPACE strikes.
// Then the fight: reel with W, ease off when the fish runs, watch the tension bar. J opens the Journal. E again puts the rod away.
// The session logic is in fishingGame.ts; this draws the rod, the line, the bobber and the splash, and runs the HUD and the Journal.

export interface FishingHost {
  walker: { active: boolean; pos: THREE.Vector3; yaw: number; mesh: THREE.Object3D };
  water: WaterQuery;
  conditions: () => Conditions;
  grant: (credits: number, xp: number) => void;
  banner: (text: string, kind?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  rumble?: (lo: number, hi: number, ms: number) => void;
  /** more Journal pages (the people you know) */
  bookExtra?: () => string;
}

const LURE_ORDER: Lure[] = ['worm', 'spinner', 'crankbait', 'spoon', 'fly'];
const ROD_LEN = 2.4;

export class Fishing {
  active = false;
  readonly journal: Journal;
  readonly group = new THREE.Group();
  private sess: FishingSession | null = null;
  private lure: Lure;
  private rod = new THREE.Group();
  private line: THREE.Line; private linePos = new Float32Array(25 * 3);
  private bob: THREE.Group;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private ringT = 0;
  private hud: HTMLDivElement; private book: HTMLDivElement;
  private landing = new THREE.Vector3(); private heading = 0; private onLand = false;
  private castHeld = false; private strikeArmed = true;
  private discoverT = 0; private t = 0;
  private tip = new THREE.Vector3();
  bookOpen = false;

  constructor(private host: FishingHost) {
    this.journal = new Journal({ load: () => { try { return localStorage.getItem('apex.life.journal'); } catch { return null; } }, save: (s) => { try { localStorage.setItem('apex.life.journal', s); } catch { /* blocked */ } } });
    let l: Lure = 'worm'; try { const v = localStorage.getItem('apex.fishing.lure') as Lure | null; if (v && LURE_ORDER.includes(v)) l = v; } catch { /* blocked */ }
    this.lure = l;
    this.group.name = 'fishing';
    // the rod: cork grip, reel, a tapered blank; it hangs off the walker's right hand
    const blank = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.016, ROD_LEN, 6), new THREE.MeshStandardMaterial({ color: 0x1b1b22, roughness: 0.35, metalness: 0.4 }));
    blank.position.y = ROD_LEN / 2; this.rod.add(blank);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8), new THREE.MeshStandardMaterial({ color: 0xa8865c, roughness: 0.9 }));
    grip.position.y = 0.12; this.rod.add(grip);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12), new THREE.MeshStandardMaterial({ color: 0x8f949c, metalness: 0.8, roughness: 0.3 }));
    reel.rotation.z = Math.PI / 2; reel.position.set(0, 0.32, 0.05); this.rod.add(reel);
    this.rod.visible = false;
    // the line and the bobber
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.95 }));
    this.line.frustumCulled = false; this.line.visible = false; this.group.add(this.line);
    this.bob = new THREE.Group();
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe0242b, roughness: 0.5 }));
    const bot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 }));
    this.bob.add(top, bot); this.bob.scale.setScalar(2.2); this.bob.visible = false; this.group.add(this.bob);   // a big float so it reads at 30 m
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.group.add(this.ring);
    // HUD and Journal
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;left:50%;bottom:110px;transform:translateX(-50%);display:none;min-width:360px;max-width:560px;padding:14px 20px;border-radius:18px;background:rgba(2,2,2,.66);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);color:#fff;font:500 13px Outfit,sans-serif;text-align:center;pointer-events:none;z-index:31';
    document.body.appendChild(this.hud);
    this.book = document.createElement('div');
    this.book.style.cssText = 'position:fixed;inset:6% 18%;display:none;overflow:auto;padding:26px 30px;border-radius:22px;background:rgba(2,2,2,.86);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.16);color:#fff;font:400 13px Inter,sans-serif;z-index:40';
    document.body.appendChild(this.book);
  }

  /** the walker is out of the vehicle: the rod rides on it */
  /** the walker faces +z, so -x is the right hand */
  attach(): void { if (this.rod.parent !== this.host.walker.mesh) { this.host.walker.mesh.add(this.rod); this.rod.position.set(-0.26, 1.02, 0.22); } }

  /** water ahead within casting range (for E and for the discovery) */
  waterAhead(): FishSpot | null {
    const w = this.host.walker, fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
    for (const d of [3, 6, 10, 16, 24, 32]) { const s = classifyWater(w.pos.x + fx * d, w.pos.z + fz * d, this.host.water); if (s) return s; }
    return null;
  }

  toggle(): boolean {
    if (this.active) { this.stop(); this.host.banner('ROD AWAY', '', 900); return true; }
    if (!this.host.walker.active) return false;
    const s = this.waterAhead();
    if (!s) { this.host.banner('FACE THE WATER TO FISH', 'bad', 1300); return true; }
    this.attach();
    this.journal.discover('fishing');
    if (this.journal.visit(s.habitat)) this.host.banner(`NEW WATER · ${HABITAT_LABEL[s.habitat].toUpperCase()}`, 'gold', 1800);
    this.sess = new FishingSession(s, this.lure, this.host.conditions(), (Date.now() % 1e9) + 1);
    this.active = true; this.rod.visible = true; this.castHeld = false; this.strikeArmed = true;
    this.hud.style.display = 'block';
    return true;
  }

  stop(): void {
    this.active = false; this.sess = null;
    this.rod.visible = false; this.line.visible = false; this.bob.visible = false; this.ring.material.opacity = 0;
    this.hud.style.display = 'none';
  }

  cycleLure(): void {
    if (!this.active || !this.sess || this.sess.phase !== 'idle') return;
    this.lure = LURE_ORDER[(LURE_ORDER.indexOf(this.lure) + 1) % LURE_ORDER.length];
    this.sess.lure = this.lure;
    try { localStorage.setItem('apex.fishing.lure', this.lure); } catch { /* blocked */ }
    this.host.banner(LURES[this.lure].name.toUpperCase(), '', 900);
  }

  /** may the walker turn (aim the cast)? */
  get canAim(): boolean { return !this.active || this.sess?.phase === 'idle' || this.sess?.phase === 'charging'; }

  /** each frame on foot: the discovery check when the rod is away, the session when it is out */
  step(dt: number, inp: { space: boolean; reel: number }): string | null {
    this.t += dt;
    if (!this.active) {
      this.discoverT -= dt;
      if (this.discoverT <= 0 && this.host.walker.active) {
        this.discoverT = 0.6;
        if (!this.journal.isDiscovered('fishing') && this.waterAhead()) { this.journal.discover('fishing'); this.host.banner('DISCOVERED · FISHING  —  PRESS E AT THE WATER', 'gold', 3600); }
      }
      return null;
    }
    const s = this.sess!;
    const fi: FishInput = { cast: false, reel: inp.reel, strike: false };
    if (s.phase === 'bite' || s.phase === 'waiting') { fi.strike = inp.space && this.strikeArmed; }
    else fi.cast = inp.space;
    if (inp.space) this.strikeArmed = false; else this.strikeArmed = true;
    if (s.phase === 'idle' && inp.space && !this.castHeld) { s.cond = this.host.conditions(); }
    this.castHeld = inp.space;
    for (const e of s.step(dt, fi)) this.onEvent(e);
    this.draw(dt);
    this.drawHud();
    return `FISHING · ${HABITAT_LABEL[s.spot.habitat]} · ${LURES[this.lure].name} · SPACE cast/strike · W reel · A/D aim · Q lure · J journal · E put away`;
  }

  private onEvent(e: FishEvent): void {
    const s = this.sess!, w = this.host.walker;
    switch (e.kind) {
      case 'cast': {
        this.heading = w.yaw;
        this.landing.set(w.pos.x + Math.sin(w.yaw) * e.distance, 0, w.pos.z + Math.cos(w.yaw) * e.distance);
        const spot = classifyWater(this.landing.x, this.landing.z, this.host.water);
        this.onLand = !spot;
        if (spot) { s.spot = spot; this.landing.y = spot.level; } else this.landing.y = this.host.water.ground(this.landing.x, this.landing.z);
        break;
      }
      case 'splash':
        if (this.onLand) { s.reset(); this.host.banner('ON THE BANK  —  AIM AT THE WATER', 'bad', 1300); break; }
        this.ringT = 0.8;
        if (this.journal.visit(s.spot.habitat)) this.host.banner(`NEW WATER · ${HABITAT_LABEL[s.spot.habitat].toUpperCase()}`, 'gold', 1800);
        break;
      case 'nibble': this.host.rumble?.(0.15, 0, 60); break;
      case 'bite': this.host.rumble?.(0.6, 0.3, 180); this.ringT = 0.5; break;
      case 'hooked': this.host.banner('FISH ON!', 'ok', 900); break;
      case 'missed': this.host.banner('MISSED IT', 'bad', 900); break;
      case 'run': this.host.rumble?.(0.4, 0.5, 300); break;
      case 'snap': this.host.banner('LINE SNAPPED', 'bad', 1500); this.host.rumble?.(1, 0.6, 200); break;
      case 'thrown': this.host.banner('IT THREW THE HOOK', 'bad', 1500); break;
      case 'spooled': this.host.banner('SPOOLED  —  IT TOOK ALL THE LINE', 'bad', 1500); break;
      case 'reeledIn': break;
      case 'landed': {
        const c = e.c, r = this.journal.log(c);
        if (c.credits) this.host.grant(c.credits, 20 + Math.round(c.kg * 4));
        else this.host.grant(0, 120);
        const tag = r.newSpecies ? 'NEW SPECIES · ' : r.record ? 'NEW RECORD · ' : '';
        this.host.banner(`${tag}${c.name.toUpperCase()} · ${c.kg.toFixed(2)} kg · ${c.cm} cm${c.trophy ? ' · TROPHY' : ''} · ${c.released ? 'RELEASED' : `+${c.credits.toLocaleString()} cr`}`, r.newSpecies || c.trophy || r.record ? 'gold' : 'ok', 3600);
        break;
      }
    }
  }

  private draw(dt: number): void {
    const s = this.sess!, w = this.host.walker;
    // rod pose: back on the charge, whips forward on the cast, bends up under a fish
    let pitch = 0.95;                                                                    // radians forward of vertical
    if (s.phase === 'charging') pitch = 0.95 - s.power * 1.4;
    else if (s.phase === 'flight') pitch = Math.min(1.25, -0.45 + s.phaseT * 6);
    else if (s.phase === 'fight') pitch = 0.95 - s.tension * 0.55 + (s.running ? Math.sin(this.t * 18) * 0.05 : 0);
    else if (s.phase === 'bite') pitch = 1.05;
    this.rod.rotation.set(pitch, 0, 0.12);
    this.rod.updateMatrixWorld(true);
    this.tip.set(0, ROD_LEN, 0); this.rod.localToWorld(this.tip);
    // the lure: in flight on an arc, then on the water out along the cast, pulled about by a fish
    const lureOut = s.phase === 'flight' || s.phase === 'waiting' || s.phase === 'bite' || s.phase === 'fight';
    this.line.visible = lureOut; this.bob.visible = lureOut;
    if (!lureOut) { this.ring.material.opacity = 0; return; }
    const lure = new THREE.Vector3();
    if (s.phase === 'flight') {
      const k = Math.min(1, s.phaseT / 0.75);
      lure.lerpVectors(this.tip, this.landing, k); lure.y += Math.sin(k * Math.PI) * (3 + s.distance * 0.12);
    } else {
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const side = s.phase === 'fight' ? Math.sin(this.t * (s.running ? 2.2 : 0.9)) * Math.min(6, s.distance * 0.25) : 0;
      lure.set(w.pos.x + fx * s.distance + fz * side, this.landing.y, w.pos.z + fz * s.distance - fx * side);
      const dip = s.phase === 'fight' ? 0.18 : s.bobber * (s.phase === 'bite' ? 0.2 : 0.08);
      lure.y = this.landing.y + 0.02 - dip + Math.sin(this.t * 2.1) * 0.015;
    }
    this.bob.position.copy(lure);
    // the line: tip to lure, sagging when slack, straight under tension
    const sag = s.phase === 'fight' ? (1 - Math.min(1, s.tension)) * 0.6 : s.phase === 'flight' ? 0.2 : Math.min(1.5, s.distance * 0.04);
    for (let i = 0; i <= 24; i++) {
      const k = i / 24;
      this.linePos[i * 3] = this.tip.x + (lure.x - this.tip.x) * k;
      this.linePos[i * 3 + 1] = this.tip.y + (lure.y - this.tip.y) * k - Math.sin(k * Math.PI) * sag;
      this.linePos[i * 3 + 2] = this.tip.z + (lure.z - this.tip.z) * k;
    }
    (this.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    // splash ring
    if (this.ringT > 0) {
      this.ringT = Math.max(0, this.ringT - dt);
      const k = 1 - this.ringT / 0.8;
      this.ring.position.set(lure.x, this.landing.y + 0.03, lure.z); this.ring.scale.setScalar(0.3 + k * 1.6);
      this.ring.material.opacity = (1 - k) * 0.7;
    } else this.ring.material.opacity = 0;
  }

  private drawHud(): void {
    const s = this.sess!;
    const bar = (k: number, col: string, mark?: number): string => `<div style="position:relative;height:9px;border-radius:9px;background:rgba(255,255,255,.12);overflow:hidden;margin:8px 0 4px"><i style="display:block;height:100%;width:${Math.round(Math.max(0, Math.min(1, k)) * 100)}%;background:${col}"></i>${mark !== undefined ? `<b style="position:absolute;top:0;bottom:0;left:${mark * 100}%;width:2px;background:#ff3b30"></b>` : ''}</div>`;
    const lure = LURES[this.lure], where = HABITAT_LABEL[s.spot.habitat];
    let h = '';
    const head = (t: string, col = '#D0BCFF'): string => `<div style="font:700 11px Outfit,sans-serif;letter-spacing:.24em;color:${col}">${t}</div>`;
    switch (s.phase) {
      case 'idle': h = head(`${where.toUpperCase()} · ${lure.name.toUpperCase()}`) + `<div style="margin-top:6px;color:rgba(255,255,255,.8)">Hold <b>SPACE</b> to cast · <b>A/D</b> aim · <b>Q</b> lure · <b>J</b> journal</div><div style="margin-top:4px;color:rgba(255,255,255,.5);font-size:12px">${lure.note}</div>`; break;
      case 'charging': h = head('CASTING') + bar(s.power, 'linear-gradient(90deg,#7b2ff7,#ff3cac)'); break;
      case 'flight': h = head('…'); break;
      case 'waiting': h = head(lure.moving ? 'HOLD W TO RETRIEVE' : 'WATCH THE BOBBER') + `<div style="margin-top:6px;color:rgba(255,255,255,.7)">${s.distance.toFixed(0)} m out${s.bobber > 0.2 ? ' · <b style="color:#ffd400">something is nibbling…</b>' : ''}</div>`; break;
      case 'bite': h = `<div style="font:900 30px Outfit,sans-serif;letter-spacing:.12em;color:#ff3cac">STRIKE!  SPACE</div>`; break;
      case 'fight': {
        const t = s.tension, col = t > 0.9 ? '#ff3b30' : t > 0.7 ? '#f2c200' : '#2ecc71';
        h = head(s.running ? 'IT\'S RUNNING — EASE OFF' : 'FISH ON — REEL WITH W', s.running ? '#ff7a1a' : '#2ecc71') + `<div style="display:flex;justify-content:space-between;margin-top:6px;font-size:11px;color:rgba(255,255,255,.6)"><span>LINE TENSION</span><span>${s.distance.toFixed(1)} m</span></div>` + bar(t / 1.1, col, 1 / 1.1)
          + `<div style="display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,.6)"><span>FISH STRENGTH</span></div>` + bar(s.fishStamina, 'rgba(208,188,255,.8)');
        break;
      }
      case 'landed': {
        const c = s.last; if (!c) break;
        const sp = speciesById(c.species);
        h = head(c.trophy ? 'TROPHY CATCH' : 'LANDED', '#ffd400') + `<div style="font:800 22px Outfit,sans-serif;margin:4px 0">${c.name}</div><div>${c.kg.toFixed(2)} kg · ${c.cm} cm · ${c.released ? 'released' : `+${c.credits.toLocaleString()} cr`}</div><div style="margin-top:6px;color:rgba(255,255,255,.55);font-size:12px">${sp?.note ?? ''}</div>`;
        break;
      }
      case 'lost': h = head('GONE', '#ff3b30'); break;
    }
    this.hud.innerHTML = h;
  }

  toggleBook(): void {
    this.bookOpen = !this.bookOpen;
    if (!this.bookOpen) { this.book.style.display = 'none'; return; }
    const j = this.journal, pages = j.pages();
    this.book.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline"><div style="font:800 26px Outfit,sans-serif">Journal · Fishing</div><div style="color:rgba(255,255,255,.6)">${j.caughtSpecies}/${pages.length} species · ${j.data.total} fish · ${j.data.credits.toLocaleString()} cr · J to close</div></div>
      <div style="margin:8px 0 16px;color:rgba(255,255,255,.55)">Waters fished: ${j.data.spots.length ? j.data.spots.map((h) => HABITAT_LABEL[h]).join(' · ') : 'none yet'}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px">${pages.map((p) => `<div style="padding:12px 14px;border-radius:14px;background:${p.caught ? 'rgba(123,47,247,.16)' : 'rgba(255,255,255,.04)'};border:1px solid rgba(255,255,255,.1)">
        <div style="font:700 15px Outfit,sans-serif">${p.name}</div>
        <div style="color:rgba(255,255,255,.7);margin:3px 0">${p.caught ? `${p.caught.count} caught · best ${p.caught.bestKg.toFixed(2)} kg, ${p.caught.bestCm} cm` : '—'}</div>
        <div style="color:rgba(255,255,255,.5);font-size:12px">${p.note}</div></div>`).join('')}</div>${this.host.bookExtra?.() ?? ''}`;
    this.book.style.display = 'block';
  }
}
