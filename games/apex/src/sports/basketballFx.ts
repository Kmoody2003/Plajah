import * as THREE from 'three';
import { COURT, courtFloor, IDEAL_RELEASE, Pickup, RELEASE_WINDOW, type HoopEvent } from './basketball';

// Pickup basketball in the world: E on a city court starts a half-court game against the residents who are on it (their names and their figures),
// as many a side as there are players about, up to 3 on 3. You are the walker: W/A/D move, hold SPACE and let go at the top of the meter to shoot
// (on defence SPACE jumps to contest), Q passes on offence and swipes for a steal on defence. E walks off.

export interface HoopsHost {
  scene: THREE.Scene;
  ground: (x: number, z: number) => number;
  banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  grant: (credits: number, xp: number) => void;
  /** a resident's figure (the street figure maker) */
  figure: (pid: number) => THREE.Group;
}
export interface Roster { pid: number; name: string; skill: number }

export class Hoops {
  game: Pickup | null = null;
  private cx = 0; private cz = 0; private y = 0;
  private group = new THREE.Group();
  private ball: THREE.Mesh;
  private figs: (THREE.Group | null)[] = [];
  private hud: HTMLDivElement; private meter: HTMLDivElement;
  private last = { shoot: false, pass: false };
  private names: string[] = [];

  constructor(private host: HoopsHost) {
    this.group.name = 'pickup';
    const bm = new THREE.MeshStandardMaterial({ color: 0xe0661f, roughness: 0.7 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(COURT.ballR, 16, 12), bm);
    const seam = new THREE.MeshBasicMaterial({ color: 0x2a1a10 });
    for (const r of [[0, 0, 0], [Math.PI / 2, 0, 0], [0, 0, Math.PI / 2]] as [number, number, number][]) { const t = new THREE.Mesh(new THREE.TorusGeometry(COURT.ballR * 1.01, 0.005, 4, 24), seam); t.rotation.set(...r); this.ball.add(t); }
    this.group.add(this.ball);
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);display:none;padding:10px 22px;border-radius:999px;background:rgba(20,0,28,.72);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.14);color:#fff;font:600 13px Outfit,sans-serif;letter-spacing:.08em;pointer-events:none;z-index:30;white-space:nowrap';
    document.body.appendChild(this.hud);
    this.meter = document.createElement('div');
    this.meter.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);display:none;width:220px;height:12px;border-radius:9px;background:rgba(255,255,255,.15);overflow:hidden;z-index:31;pointer-events:none';
    document.body.appendChild(this.meter);
  }

  get active(): boolean { return !!this.game; }
  /** the court floor the human stands on */
  get floor(): number { return this.y; }

  /** start a game on the court centred at (x, z): the human plus teammates against the residents found there */
  start(x: number, z: number, mates: Roster[], opps: Roster[], me: { name: string; skill: number }): void {
    this.stop();
    this.cx = x; this.cz = z; this.y = courtFloor(this.host.ground, x, z);
    const t0 = [{ ...me, human: true }, ...mates.map((m) => ({ name: m.name, skill: m.skill }))];
    const t1 = opps.map((o) => ({ name: o.name, skill: o.skill }));
    this.game = new Pickup(t0, t1, Math.floor(Date.now() % 100000) + 1);
    this.names = this.game.players.map((p) => p.name);
    const pids = [-1, ...mates.map((m) => m.pid), ...opps.map((o) => o.pid)];
    this.figs = pids.map((pid) => { if (pid < 0) return null; const g = this.host.figure(pid); this.group.add(g); return g; });
    this.host.scene.add(this.group);
    this.hud.style.display = 'block';
    const n = t1.length;
    this.host.banner(`PICKUP ${n}v${n} · vs ${opps.map((o) => o.name.split(' ')[0]).join(' & ')} · 11 by 1s & 2s, win by 2`, 'gold', 3200);
  }

  stop(): void {
    this.game = null;
    this.host.scene.remove(this.group);
    for (const f of this.figs) if (f) this.group.remove(f);
    this.figs = []; this.hud.style.display = 'none'; this.meter.style.display = 'none';
  }

  /** where the human starts (court local → world) */
  world(x: number, z: number): [number, number] { return [this.cx + x, this.cz + z]; }
  local(wx: number, wz: number): [number, number] { return [wx - this.cx, wz - this.cz]; }

  /** each frame: the walker's position in, the AI and the ball out; returns how high the human is off the floor (for the walker's jump) */
  step(dt: number, walker: { x: number; z: number; yaw: number }, keys: { shoot: boolean; pass: boolean }): number {
    const g = this.game; if (!g) return 0;
    const [lx, lz] = this.local(walker.x, walker.z);
    const pressPass = keys.pass && !this.last.pass, pressShoot = keys.shoot && !this.last.shoot;
    this.last = { ...keys };
    const me = g.human!, hasBall = g.ball.holder === me.id;
    const ev = g.step(dt, { x: lx, z: lz, face: walker.yaw, shoot: hasBall && keys.shoot, pass: hasBall && pressPass, steal: !hasBall && pressPass, jump: !hasBall && pressShoot });
    for (const e of ev) this.onEvent(e);
    // draw
    const b = g.ball;
    this.ball.position.set(this.cx + b.x, this.y + b.y, this.cz + b.z);
    this.ball.rotation.x += (Math.hypot(b.vx, b.vz) + 2) * dt;
    g.players.forEach((p, i) => {
      const f = this.figs[i]; if (!f) return;
      f.position.set(this.cx + p.x, this.y + p.y, this.cz + p.z); f.rotation.set(0, p.face, 0);
      const moving = Math.hypot(p.vx, p.vz) > 0.3, t = performance.now() / 1000;
      const legs = f.children.filter((c) => (c as THREE.Mesh).geometry instanceof THREE.BoxGeometry && c.position.y > 0.8 && c.position.y < 0.9);
      const arms = f.children.filter((c) => (c as THREE.Mesh).geometry instanceof THREE.BoxGeometry && c.position.y > 1.3);
      const sw = moving ? Math.sin(t * 11 + i) * 0.6 : 0;
      legs.forEach((l, k) => { l.rotation.x = k ? -sw : sw; });
      arms.forEach((a, k) => { a.rotation.x = p.y > 0.05 ? -2.8 : g.ball.holder === p.id && k === 1 ? -0.6 - Math.abs(Math.sin(t * 7.5 + p.id)) * 0.5 : (k ? sw : -sw) * 0.7; });
    });
    // HUD
    const [a, c] = g.score, poss = g.possession === 0;
    const take = !g.cleared && poss ? ' &nbsp;·&nbsp; <span style="color:#ffd400">TAKE IT BACK PAST THE ARC</span>' : '';
    this.hud.innerHTML = `PICKUP &nbsp;·&nbsp; <span style="color:#7fd1ff">YOU ${a}</span> – <span style="color:#ff7a59">${c} THEM</span> &nbsp;·&nbsp; to 11, win by 2 &nbsp;·&nbsp; ${poss ? 'YOUR BALL' : 'DEFENCE'}${take}`;
    if (g.charge >= 0) {
      const k = Math.min(1, g.charge / (IDEAL_RELEASE + RELEASE_WINDOW)), ideal = IDEAL_RELEASE / (IDEAL_RELEASE + RELEASE_WINDOW);
      this.meter.style.display = 'block';
      this.meter.innerHTML = `<i style="position:absolute;left:0;top:0;bottom:0;width:${k * 100}%;background:${Math.abs(g.charge - IDEAL_RELEASE) < 0.08 ? '#2ecc71' : '#ffd400'}"></i><b style="position:absolute;top:0;bottom:0;left:${ideal * 100}%;width:3px;background:#fff"></b>`;
    } else this.meter.style.display = 'none';
    return me.y;
  }

  private onEvent(e: HoopEvent): void {
    const g = this.game!, nm = (id: number): string => (g.players[id]?.human ? 'YOU' : (this.names[id] ?? '').split(' ')[0].toUpperCase());
    switch (e.kind) {
      case 'score': this.host.banner(`${nm(e.by)} ${e.points === 2 ? 'FROM DEEP · 2' : 'SCORES · 1'}`, e.team === 0 ? 'ok' : 'bad', 1100); break;
      case 'block': this.host.banner(`${nm(e.by)} WITH THE BLOCK!`, g.players[e.by].team === 0 ? 'ok' : 'bad', 1000); break;
      case 'steal': this.host.banner(`${nm(e.by)} WITH THE STEAL`, g.players[e.by].team === 0 ? 'ok' : 'bad', 1000); break;
      case 'nocount': this.host.banner('DOESN\'T COUNT · YOU HAD TO TAKE IT BACK', 'bad', 1500); break;
      case 'out': this.host.banner(`OUT OF BOUNDS · ${e.team === 0 ? 'YOUR' : 'THEIR'} BALL`, '', 1000); break;
      case 'over': {
        const won = e.winner === 0, [a, c] = g.score, credits = won ? 2500 + a * 100 : 400 + a * 50;
        this.host.grant(credits, won ? 150 : 40);
        this.host.banner(won ? `YOU WIN ${a}–${c} · +${credits.toLocaleString()} cr · run it back? E on the court` : `THEY TAKE IT ${c}–${a} · +${credits} cr · E on the court for another`, won ? 'gold' : 'bad', 4200);
        setTimeout(() => this.stop(), 1500);
        break;
      }
    }
  }
}
