import * as THREE from 'three';
import { HuntWorld, inSeason, SPECIES, WEAPONS, windAt, type Animal, type Habitat, type HuntEvent, type Species, type Weapon } from './hunt';

// Hunting on foot: H takes the gear out (rifle, bow or camera, Q to change), C crouches (quieter and harder to see), hold SPACE to raise the scope
// (A/D and W/S aim, the camera goes to your eye), E fires or takes the picture. Walk up to an animal that is down and press E to tag it.
// Tracks, droppings, beds and blood show on the ground near you; the wind arrow on the HUD says which way your scent is going.

export interface HuntHost {
  scene: THREE.Scene;
  ground: (x: number, z: number) => number;
  habitat: (x: number, z: number) => Habitat;
  banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  grant: (credits: number, xp: number) => void;
  discover: (key: string) => boolean;
  month: () => number;
  rain: () => number;
}

const ORDER: Weapon[] = ['rifle', 'bow', 'camera'];
const MAX_SIGN = 400;

export class HuntFx {
  active = false; aiming = false; crouch = false;
  weapon: Weapon = 'rifle';
  readonly world: HuntWorld;
  pitch = 0;
  private group = new THREE.Group();
  private meshes = new Map<number, THREE.Group>();
  private signMesh: THREE.InstancedMesh;
  private scope: HTMLDivElement; private hud: HTMLDivElement;
  private popT = 0; private t = 0;
  private log: { sp: Species; weight: number; points: number; value: number }[] = [];

  constructor(private host: HuntHost) {
    this.world = new HuntWorld({ habitat: host.habitat, ground: host.ground }, 11);
    this.group.name = 'hunting'; host.scene.add(this.group);
    const g = new THREE.CircleGeometry(0.09, 8); g.rotateX(-Math.PI / 2); g.scale(0.7, 1, 1.3);
    this.signMesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }), MAX_SIGN);
    this.signMesh.count = 0; this.signMesh.frustumCulled = false; this.group.add(this.signMesh);
    this.scope = document.createElement('div');
    this.scope.style.cssText = 'position:fixed;inset:0;display:none;pointer-events:none;z-index:29;background:radial-gradient(circle at 50% 50%, transparent 0 34vmin, rgba(0,0,0,.94) 34.4vmin)';
    this.scope.innerHTML = '<div style="position:absolute;left:50%;top:16vmin;bottom:16vmin;width:1px;background:rgba(0,0,0,.8)"></div><div style="position:absolute;top:50%;left:calc(50% - 34vmin);right:calc(50% - 34vmin);height:1px;background:rgba(0,0,0,.8)"></div><div id="huntDot" style="position:absolute;left:calc(50% - 3px);top:calc(50% - 3px);width:6px;height:6px;border-radius:50%;background:#ff3b30"></div>';
    document.body.appendChild(this.scope);
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);display:none;padding:9px 20px;border-radius:999px;background:rgba(10,18,8,.72);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.14);color:#fff;font:600 12.5px Outfit,sans-serif;letter-spacing:.06em;pointer-events:none;z-index:30;white-space:nowrap';
    document.body.appendChild(this.hud);
    try { this.log = JSON.parse(localStorage.getItem('apex.life.hunt') ?? '[]'); } catch { this.log = []; }
  }

  toggle(): void {
    this.active = !this.active; this.aiming = false;
    this.hud.style.display = this.active ? 'block' : 'none'; this.scope.style.display = 'none';
    if (this.active) {
      if (this.host.discover('hunting')) this.host.banner('DISCOVERED · HUNTING  —  C crouch · hold SPACE to aim · E fire · Q rifle / bow / camera', 'gold', 4200);
      else this.host.banner(`${WEAPONS[this.weapon].name.toUpperCase()} · ${WEAPONS[this.weapon].note}`, '', 2200);
    } else { this.crouch = false; this.host.banner('GEAR AWAY', '', 900); }
  }
  cycle(): void { this.weapon = ORDER[(ORDER.indexOf(this.weapon) + 1) % ORDER.length]; this.host.banner(`${WEAPONS[this.weapon].name.toUpperCase()} · ${WEAPONS[this.weapon].note}`, '', 2200); }
  stop(): void { if (this.active) this.toggle(); for (const m of this.meshes.values()) this.group.remove(m); this.meshes.clear(); }

  /** each frame on foot: animals, sign, HUD. Returns the status line */
  step(dt: number, at: THREE.Vector3, yaw: number, speed: number, camYaw: number): string {
    this.t += dt;
    this.popT -= dt;
    if (this.popT <= 0) { this.popT = 1; this.world.populate(at.x, at.z, 600); }
    const ev = this.world.step(dt, { x: at.x, z: at.z, y: at.y, speed: this.aiming ? 0 : speed, crouch: this.crouch }, this.host.rain());
    for (const e of ev) this.onEvent(e);
    this.draw(at);
    const w = windAt(this.world.time), rel = Math.atan2(w.x, w.z) - camYaw;
    const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8];
    const noise = HuntWorld.noise({ x: 0, z: 0, y: 0, speed: this.aiming ? 0 : speed, crouch: this.crouch });
    const bars = noise > 0.7 ? '▮▮▮' : noise > 0.3 ? '▮▮▯' : '▮▯▯';
    const mo = this.host.month(), open = (Object.keys(SPECIES) as Species[]).filter((s) => this.weapon !== 'camera' && inSeason(s, this.weapon, mo)).map((s) => SPECIES[s].name.split(' ').pop());
    this.hud.innerHTML = `HUNTING · ${WEAPONS[this.weapon].name} · wind ${arrow} ${w.speed.toFixed(0)} m/s (your scent goes that way) · noise ${bars}${this.crouch ? ' · crouched' : ''} · ${this.weapon === 'camera' ? 'photo hunting: any season' : open.length ? 'in season: ' + open.join(', ') : '<span style="color:#ff7a59">nothing in season for this weapon</span>'}`;
    const down = this.world.animals.find((a) => a.state === 'down' && Math.hypot(a.x - at.x, a.z - at.z) < 3);
    return down ? `${SPECIES[down.sp].name}${down.points ? ` · ${down.points} points` : ''} · E to tag it` : `HUNTING · C crouch · hold SPACE aim (A/D W/S) · E fire · Q weapon · H put away`;
  }

  /** E: fire if aiming, else tag what is down beside you */
  act(eye: THREE.Vector3, yaw: number, at: THREE.Vector3): void {
    if (this.aiming) {
      const dx = Math.sin(yaw) * Math.cos(this.pitch), dy = Math.sin(this.pitch), dz = Math.cos(yaw) * Math.cos(this.pitch);
      const r = this.world.shoot(this.weapon, eye.x, eye.y, eye.z, dx, dy, dz, this.host.month());
      for (const e of this.world.drain()) this.onEvent(e);
      if (this.weapon !== 'camera' && r.hit && !r.legal) { this.host.grant(-1500, 0); this.host.banner(`OUT OF SEASON · A WARDEN WROTE YOU UP · -1,500 cr`, 'bad', 3000); }
      return;
    }
    const down = this.world.animals.find((a) => a.state === 'down' && Math.hypot(a.x - at.x, a.z - at.z) < 3);
    if (!down) { this.host.banner('NOTHING TO TAG HERE', '', 900); return; }
    const t = this.world.tag(down.id); if (!t) return;
    this.log.push(t); try { localStorage.setItem('apex.life.hunt', JSON.stringify(this.log.slice(-200))); } catch { /* storage */ }
    this.host.grant(t.value, 60 + t.points * 10);
    const best = Math.max(0, ...this.log.filter((x) => x.sp === t.sp && x !== t).map((x) => x.weight));
    this.host.banner(`TAGGED · ${SPECIES[t.sp].name.toUpperCase()} · ${t.weight} kg${t.points ? ` · ${t.points} points` : ''}${t.weight > best ? ' · BEST YET' : ''} · +${t.value.toLocaleString()} cr`, 'gold', 3600);
  }

  private onEvent(e: HuntEvent): void {
    switch (e.kind) {
      case 'flee': if (e.why === 'smelled') this.host.banner('IT WINDED YOU', 'bad', 1100); else if (e.why === 'saw') this.host.banner('SPOTTED · IT\'S RUNNING', 'bad', 1000); break;
      case 'hit': this.host.banner(e.vital ? `GOOD HIT · ${e.dist.toFixed(0)} m` : `HIT · BUT NOT CLEAN · FOLLOW THE BLOOD`, e.vital ? 'ok' : 'bad', 1600); break;
      case 'miss': this.host.banner(`MISS · ${e.dist.toFixed(0)} m${this.weapon === 'bow' ? ' · hold over for the drop' : ''}`, 'bad', 1200); break;
      case 'down': this.host.banner('IT\'S DOWN · WALK UP AND PRESS E TO TAG IT', 'gold', 2200); break;
      case 'photo': { const credits = e.score * 8; this.host.grant(credits, 10 + Math.round(e.score / 5)); const an = this.world.animals[e.id]; this.host.banner(`PHOTO · ${SPECIES[an.sp].name.toUpperCase()} · ${e.score}/100 · +${credits} cr`, e.score > 70 ? 'gold' : 'ok', 2000); break; }
      case 'flush': break;
      default: break;
    }
  }

  /** the scope: from the eye, along the aim, zoomed */
  aimCamera(cam: THREE.PerspectiveCamera, eye: THREE.Vector3, yaw: number, baseFov: number): void {
    cam.position.copy(eye);
    cam.lookAt(eye.x + Math.sin(yaw) * Math.cos(this.pitch) * 10, eye.y + Math.sin(this.pitch) * 10, eye.z + Math.cos(yaw) * Math.cos(this.pitch) * 10);
    const fov = baseFov / WEAPONS[this.weapon].zoom;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // a little sway: less crouched, less when holding still
    const sway = (this.crouch ? 0.0006 : 0.0016);
    cam.rotation.x += Math.sin(this.t * 1.3) * sway; cam.rotation.y += Math.cos(this.t * 0.9) * sway;
  }
  setAiming(on: boolean, cam: THREE.PerspectiveCamera, baseFov: number): void {
    if (on === this.aiming) return;
    this.aiming = on; this.scope.style.display = on ? 'block' : 'none';
    if (!on && Math.abs(cam.fov - baseFov) > 0.01) { cam.fov = baseFov; cam.updateProjectionMatrix(); }
  }

  private draw(at: THREE.Vector3): void {
    const seen = new Set<number>();
    for (const an of this.world.animals) {
      if (an.state === 'gone' || Math.hypot(an.x - at.x, an.z - at.z) > 450) continue;
      seen.add(an.id);
      let m = this.meshes.get(an.id);
      if (!m) { m = this.model(an); this.meshes.set(an.id, m); this.group.add(m); }
      m.position.set(an.x, an.y, an.z);
      const lying = an.state === 'down' || an.state === 'bedded';
      m.rotation.set(0, an.face, lying ? Math.PI / 2 * (an.state === 'down' ? 1 : 0.15) : 0);
      const moving = Math.hypot(an.vx, an.vz) > 0.3, run = Math.hypot(an.vx, an.vz) > 3;
      const legs = m.userData.legs as THREE.Object3D[] | undefined, head = m.userData.head as THREE.Object3D | undefined;
      legs?.forEach((l, i) => { l.rotation.x = moving ? Math.sin(this.t * (run ? 16 : 6) + i * Math.PI / 2 + (i > 1 ? Math.PI : 0)) * (run ? 0.8 : 0.35) : 0; });
      if (head) head.rotation.x = an.state === 'relaxed' && !moving ? 1.0 : an.state === 'alert' ? -0.2 : 0;   // grazing head down, alert head up
      if (an.sp === 'mallard') m.position.y = an.y + (an.state === 'flee' || an.state === 'wounded' ? 0 : 0.02);
    }
    for (const [id, m] of this.meshes) if (!seen.has(id)) { this.group.remove(m); this.meshes.delete(id); }
    // sign within 40 m
    const COL: Record<string, number> = { track: 0x2b2117, droppings: 0x3a2a14, blood: 0xa3141c, bed: 0x6b7a3a };
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    for (let i = this.world.sign.length - 1; i >= 0 && n < MAX_SIGN; i--) {
      const sg = this.world.sign[i];
      if (Math.hypot(sg.x - at.x, sg.z - at.z) > 40) continue;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sg.face);
      const k = sg.kind === 'bed' ? 9 : sg.kind === 'droppings' ? 0.9 : sg.kind === 'blood' ? 0.8 : SPECIES[sg.sp].body.len * 0.55;
      s.set(k, 1, k); p.set(sg.x, this.host.ground(sg.x, sg.z) + 0.03, sg.z);
      mtx.compose(p, q, s); this.signMesh.setMatrixAt(n, mtx); this.signMesh.setColorAt(n, c.setHex(COL[sg.kind])); n++;
    }
    this.signMesh.count = n; this.signMesh.instanceMatrix.needsUpdate = true; if (this.signMesh.instanceColor) this.signMesh.instanceColor.needsUpdate = true;
  }

  /** simple low-poly bodies for each species */
  private model(an: Animal): THREE.Group {
    const g = new THREE.Group(), legs: THREE.Object3D[] = [];
    const M = (c: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = g): THREE.Mesh => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); parent.add(b); return b; };
    const leg = (x: number, z: number, len: number, w: number, m: THREE.Material): void => { const l = new THREE.Group(); l.position.set(x, len, z); g.add(l); box(w, len, w, 0, -len / 2, 0, m, l); legs.push(l); };
    const info = SPECIES[an.sp];
    if (an.sp === 'deer' || an.sp === 'elk') {
      const big = an.sp === 'elk' ? 1.5 : 1, coat = M(an.sp === 'elk' ? 0x6b4a2e : 0x8f6440), belly = M(0xd8c8b0), dark = M(0x2a2018);
      box(0.42 * big, 0.45 * big, info.body.len * 0.9, 0, info.body.y, 0, coat);
      box(0.3 * big, 0.12 * big, info.body.len * 0.7, 0, info.body.y - 0.24 * big, 0, belly);
      for (const [x, z] of [[-0.14, 0.5], [0.14, 0.5], [-0.14, -0.5], [0.14, -0.5]]) leg(x * big, z * info.body.len * 0.9, info.body.y - 0.2 * big, 0.08 * big, coat);
      const head = new THREE.Group(); head.position.set(0, info.body.y + 0.2 * big, info.body.len * 0.45); g.add(head);
      box(0.16 * big, 0.5 * big, 0.16 * big, 0, 0.25 * big, 0.05, coat, head);
      box(0.18 * big, 0.2 * big, 0.36 * big, 0, 0.5 * big, 0.2 * big, coat, head);
      box(0.06, 0.06, 0.04, 0, 0.5 * big, 0.4 * big, dark, head);
      if (an.buck && an.points) for (const s of [-1, 1]) {
        const base = new THREE.Group(); base.position.set(s * 0.07 * big, 0.62 * big, 0.12 * big); base.rotation.z = -s * 0.5; head.add(base);
        box(0.025, 0.45 * big, 0.025, 0, 0.22 * big, 0, M(0xd9cba8), base);
        for (let k = 0; k < Math.min(5, an.points / 2); k++) { const tine = box(0.02, 0.16 * big, 0.02, 0, 0.12 * big + k * 0.08 * big, 0.04, M(0xd9cba8), base); tine.rotation.x = 0.5; }
      }
      box(0.1, 0.16, 0.06, 0, info.body.y + 0.1, -info.body.len * 0.47, M(0xf4f0e8));     // the white tail
      g.userData.head = head;
    } else if (an.sp === 'turkey') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), M(0x2a2420)); body.scale.set(0.8, 0.9, 1.2); body.position.y = 0.5; g.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.62, 0.22); g.add(head);
      box(0.05, 0.25, 0.05, 0, 0.12, 0, M(0x7a8aa0), head); box(0.06, 0.06, 0.08, 0, 0.26, 0.03, M(0xc0302a), head);
      if (an.buck) { const fan = new THREE.Mesh(new THREE.CircleGeometry(0.32, 12, 0, Math.PI), M(0x5a4030)); fan.position.set(0, 0.62, -0.25); g.add(fan); }
      for (const x of [-0.08, 0.08]) leg(x, 0, 0.32, 0.03, M(0xb08060));
      g.userData.head = head;
    } else if (an.sp === 'mallard') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), M(an.buck ? 0x9a9a92 : 0x7a5a3a)); body.scale.set(0.8, 0.65, 1.4); body.position.y = 0.08; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), M(an.buck ? 0x1f6b3a : 0x7a5a3a)); head.position.set(0, 0.2, 0.15); g.add(head);
      box(0.04, 0.02, 0.07, 0, 0.19, 0.23, M(0xe0b030));
    } else {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), M(0x8a7a66)); body.scale.set(0.9, 0.8, 1.3); body.position.y = 0.14; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), M(0x8a7a66)); head.position.set(0, 0.22, 0.12); g.add(head);
      for (const x of [-0.03, 0.03]) box(0.025, 0.12, 0.01, x, 0.33, 0.1, M(0x8a7a66));
      box(0.06, 0.06, 0.06, 0, 0.17, -0.17, M(0xf4f4f4));
    }
    g.userData.legs = legs;
    return g;
  }
}
