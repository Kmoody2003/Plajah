import * as THREE from 'three';
import { heightAt, makePark, type Park } from './park';
import { Skater, type SkateEvent, type SkateInput } from './skate';

// Skate parks in the world: nine concrete parks (four in the city, five out round the map), each laid out from its seed, built when you come near.
// E in a park steps onto a board. The controls panel takes the corner where the car's speedometer sits, laid out as the car's are, in keyboard or
// controller labels: W / RT push, S / LT brake, A / D / the stick turn and spin, SPACE / A ollie (hold to crouch), Q / X flip, C / B grab,
// SHIFT / RB grind or manual. E walks off. The trick line, the combo and the session's score run across the top.

export interface SkateSite { id: string; name: string; x: number; z: number; size: 'small' | 'large' }
export interface SkateHost { scene: THREE.Scene; ground: (x: number, z: number) => number; banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void; grant: (credits: number, xp: number) => void; discover: (key: string) => boolean; hudRoot: HTMLElement }

const CSS = `
.sk-hud{position:absolute;right:max(20px,env(safe-area-inset-right));bottom:max(15px,env(safe-area-inset-bottom));width:330px;padding:12px 14px 10px;border-radius:16px;
  background:linear-gradient(160deg,rgba(24,10,30,.88),rgba(24,10,30,.62));border:1px solid rgba(255,60,172,.3);backdrop-filter:blur(10px);font:600 11px 'JetBrains Mono',monospace;color:#f2e8f6;display:none}
.sk-hud .sk-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.sk-hud .sk-name{font:800 12px Outfit,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#ff7ac8}
.sk-hud .sk-score b{font:800 18px 'JetBrains Mono',monospace;color:#fff}
.sk-hud .sk-bal{height:8px;border-radius:8px;background:rgba(255,255,255,.12);position:relative;margin:4px 0 8px}
.sk-hud .sk-bal i{position:absolute;top:-3px;width:4px;height:14px;border-radius:3px;background:#fff;transform:translateX(-50%)}
.sk-hud .sk-bal:before{content:'';position:absolute;left:30%;right:30%;top:0;bottom:0;background:rgba(46,204,113,.35);border-radius:8px}
.sk-hud .sk-rows{display:grid;grid-template-columns:auto 1fr;gap:4px 8px;align-items:center}
.sk-hud .sk-k{display:flex;gap:3px;justify-content:flex-end}
.sk-hud kbd{font:800 9px 'JetBrains Mono',monospace;min-width:18px;padding:2px 5px;border-radius:5px;text-align:center;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.26);border-bottom-width:2px;color:#fff;white-space:nowrap}
.sk-hud .sk-l{color:#cdbfd4;font:600 10px Outfit,system-ui,sans-serif;letter-spacing:.04em}
.sk-hud .sk-on .sk-l{color:#fff}.sk-hud .sk-on kbd{border-color:#ff3cac;background:rgba(255,60,172,.25)}
.sk-line{position:fixed;left:50%;top:64px;transform:translateX(-50%);display:none;text-align:center;pointer-events:none;z-index:30;font:800 20px Outfit,system-ui,sans-serif;letter-spacing:.06em;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.7)}
.sk-line small{display:block;font:700 12px Outfit,system-ui,sans-serif;letter-spacing:.2em;color:#ff7ac8}
`;

export class SkateParks {
  readonly parks: { site: SkateSite; park: Park; y: number; group: THREE.Group | null }[];
  skater: Skater | null = null;
  private at: { site: SkateSite; park: Park; y: number } | null = null;
  private board = new THREE.Group();
  private hud: HTMLDivElement; private line: HTMLDivElement;
  private pad: 'kb' | 'pad' = 'kb';
  private lastLine = 0;
  private yHeld = false;

  constructor(private host: SkateHost, sites: SkateSite[], floor: (s: SkateSite, p: Park) => number) {
    this.parks = sites.map((site) => { const park = makePark(site.id, site.name, site.size, site.id); return { site, park, y: floor(site, park), group: null }; });
    // the board: deck, trucks, wheels
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.02, 0.8), new THREE.MeshStandardMaterial({ color: 0x1d1d22, roughness: 0.7 })); deck.position.y = 0.09; this.board.add(deck);
    const art = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.004, 0.78), new THREE.MeshStandardMaterial({ color: 0xff3cac, roughness: 0.5 })); art.position.y = 0.078; this.board.add(art);
    for (const z of [-0.27, 0.27]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.05), new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.3 })); truck.position.set(0, 0.06, z); this.board.add(truck);
      for (const x of [-0.09, 0.09]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.03, 10), new THREE.MeshStandardMaterial({ color: 0xf4f0e0, roughness: 0.4 })); w.rotation.z = Math.PI / 2; w.position.set(x, 0.027, z); this.board.add(w); }
    }
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.hud = document.createElement('div'); this.hud.className = 'sk-hud'; host.hudRoot.appendChild(this.hud);
    this.line = document.createElement('div'); this.line.className = 'sk-line'; document.body.appendChild(this.line);
  }

  /** the park you are standing in, if any */
  parkAt(x: number, z: number): { site: SkateSite; park: Park; y: number } | null {
    for (const p of this.parks) if (Math.abs(x - p.site.x) < p.park.W / 2 + 1 && Math.abs(z - p.site.z) < p.park.D / 2 + 1) return p;
    return null;
  }
  /** the riding surface under a world point (for the walker in a park): the park floor plus its ramps */
  surface(x: number, z: number): number | null { const p = this.parkAt(x, z); return p ? p.y + heightAt(p.park, x - p.site.x, z - p.site.z) : null; }

  /** build the parks within 400 m, each the first time */
  near(x: number, z: number): void {
    for (const p of this.parks) if (!p.group && Math.hypot(x - p.site.x, z - p.site.z) < 400) { p.group = this.build(p.park); p.group.position.set(p.site.x, p.y, p.site.z); this.host.scene.add(p.group); }
  }

  start(x: number, z: number, yaw: number): boolean {
    const p = this.parkAt(x, z); if (!p) return false;
    this.at = p; this.skater = new Skater(p.park);
    this.skater.x = x - p.site.x; this.skater.z = z - p.site.z; this.skater.y = heightAt(p.park, this.skater.x, this.skater.z);
    this.skater.ux = Math.sin(yaw); this.skater.uz = Math.cos(yaw); this.skater.face = yaw;
    this.hud.style.display = 'block'; this.line.style.display = 'block';
    if (this.host.discover('skating')) this.host.banner(`DISCOVERED · SKATE PARKS  —  ${this.parks.length} round the map`, 'gold', 3200);
    else this.host.banner(`${p.site.name.toUpperCase()}`, 'ok', 1600);
    return true;
  }
  stop(): void { this.skater = null; this.at = null; this.hud.style.display = 'none'; this.line.style.display = 'none'; this.board.parent?.remove(this.board); }
  get active(): boolean { return !!this.skater; }

  /** each frame skating: input in (keys and the controller), the skater out in world coordinates */
  step(dt: number, keys: Set<string>, axes: { throttle: number; brake: number; steer: number }, walkerMesh: THREE.Object3D): { x: number; y: number; z: number; yaw: number } | null {
    const s = this.skater, p = this.at; if (!s || !p) return null;
    const gp = navigator.getGamepads?.().find((g) => g && g.connected) ?? null, b = (i: number): boolean => !!gp?.buttons[i]?.pressed;
    if (gp && gp.buttons.some((x) => x.pressed)) this.pad = 'pad'; else if (keys.size) this.pad = 'kb';
    if (b(3) && !this.yHeld) { this.yHeld = true; this.stop(); return null; } this.yHeld = b(3);
    const inp: SkateInput = {
      push: keys.has('KeyW') || keys.has('ArrowUp') || axes.throttle > 0.4, brake: keys.has('KeyS') || keys.has('ArrowDown') || axes.brake > 0.4,
      left: keys.has('KeyA') || keys.has('ArrowLeft') || axes.steer > 0.35, right: keys.has('KeyD') || keys.has('ArrowRight') || axes.steer < -0.35,
      ollie: keys.has('Space') || b(0), flip: keys.has('KeyQ') || b(2), grab: keys.has('KeyC') || b(1), grind: keys.has('ShiftLeft') || keys.has('ShiftRight') || b(5),
    };
    for (const e of s.step(dt, inp)) this.onEvent(e);
    // the board under the walker: flips roll it, shove-its turn it
    if (this.board.parent !== walkerMesh) walkerMesh.add(this.board);
    const f = s.flipName && s.flipT < s.flipDur ? s.flipT / s.flipDur : 0;
    const roll = /Kickflip|360 Flip/.test(s.flipName) ? f * Math.PI * 2 : s.flipName === 'Heelflip' ? -f * Math.PI * 2 : s.flipName === 'Impossible' ? 0 : 0;
    const spin = /Shove-it|360 Flip/.test(s.flipName) ? f * Math.PI * (s.flipName === '360 Flip' ? 2 : 1) : 0;
    const wrap = s.flipName === 'Impossible' ? f * Math.PI * 2 : 0;
    this.board.rotation.set(wrap, spin, roll);
    this.board.position.y = s.mode === 'air' && f > 0 ? 0.35 : 0;
    walkerMesh.scale.y = s.mode === 'bail' ? 1 : s.crouch > 0 ? 0.85 : s.grabName && s.grabName !== '__done' ? 0.72 : s.mode === 'grind' ? 0.92 : 1;
    walkerMesh.rotation.set(s.mode === 'bail' ? 1.2 : 0, s.face + (s.mode === 'grind' && /slide/.test(s.grindName) ? Math.PI / 2 : 0), 0);
    this.drawHud(s, p.site.name);
    return { x: p.site.x + s.x, y: p.y + s.y + 0.1, z: p.site.z + s.z, yaw: s.face };
  }

  private onEvent(e: SkateEvent): void {
    if (e.kind === 'land' && e.combo > 0) {
      const credits = Math.round(e.combo / 20);
      this.host.grant(credits, Math.min(60, Math.round(e.combo / 100)));
      this.host.banner(`${e.tricks > 1 ? `${e.tricks}x COMBO · ` : ''}${e.combo.toLocaleString()} PTS · +${credits} cr`, e.combo > 3000 ? 'gold' : 'ok', 1500);
    } else if (e.kind === 'bail') this.host.banner(e.lost ? `BAILED · ${e.lost.toLocaleString()} PTS LOST` : 'BAILED', 'bad', 1200);
    this.lastLine = performance.now();
  }

  private drawHud(s: Skater, name: string): void {
    const pad = this.pad === 'pad';
    const k = (kb: string[], gp: string[]): string => (pad ? gp : kb).map((x) => `<kbd>${x}</kbd>`).join('');
    const rows: { keys: string; label: string; on?: boolean }[] = [
      { keys: k(['W'], ['RT']), label: 'Push', on: s.mode === 'ground' && s.speed < 2 },
      { keys: k(['S'], ['LT']), label: 'Brake' },
      { keys: k(['A', 'D'], ['LS']), label: s.mode === 'air' ? 'Spin' : s.mode === 'grind' ? 'Balance the grind' : 'Turn', on: s.mode === 'grind' },
      { keys: k(['SPACE'], ['A']), label: 'Hold to crouch, let go to ollie', on: s.mode === 'ground' && s.speed > 2 },
      { keys: k(['Q'], ['X']), label: 'Flip trick (+ A / D / W / S for others)', on: s.mode === 'air' },
      { keys: k(['C'], ['B']), label: 'Grab (hold)', on: s.mode === 'air' },
      { keys: k(['SHIFT'], ['RB']), label: 'Grind near a rail · manual on the flat', on: s.mode === 'air' },
      { keys: k(['W', 'S'], ['LS']), label: 'Balance a manual', on: s.mode === 'manual' },
      { keys: k(['E'], ['Y']), label: 'Step off the board' },
    ];
    const bal = s.mode === 'grind' || s.mode === 'manual' ? `<div class="sk-bal"><i style="left:${50 + Math.max(-1, Math.min(1, s.balance)) * 50}%"></i></div>` : '';
    this.hud.innerHTML = `<div class="sk-top"><span class="sk-name">${name}</span><span class="sk-score"><b>${s.total.toLocaleString()}</b> pts · best ${s.best.toLocaleString()}</span></div>${bal}
      <div class="sk-rows">${rows.map((r) => `<div class="sk-k ${r.on ? 'sk-on' : ''}">${r.keys}</div><div class="sk-l ${r.on ? 'sk-on' : ''}"><span class="sk-l">${r.label}</span></div>`).join('')}</div>`;
    // the trick line: what is in the combo right now
    const cur = s.mode === 'grind' ? s.grindName : s.mode === 'manual' ? 'Manual' : s.flipName && s.flipT < s.flipDur ? s.flipName : s.grabName && s.grabName !== '__done' ? s.grabName : '';
    const list = [...s.comboTricks, ...(cur ? [cur] : [])];
    this.line.innerHTML = list.length ? `${list.slice(-5).join(' + ')}<small>${s.combo.toLocaleString()} × ${Math.max(1, s.comboTricks.length)}</small>` : '';
  }

  /** the park's concrete, ramps, bowl, rails and copings, as meshes */
  private build(park: Park): THREE.Group {
    const g = new THREE.Group(); g.name = 'skatepark-' + park.id;
    const res = 0.25, nx = Math.round(park.W / res), nz = Math.round(park.D / res);
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = -park.W / 2 + i * res, z = -park.D / 2 + j * res; pos.push(x, heightAt(park, x, z), z); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.82 })));
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(park.W, 3, park.D), new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 0.9 })); skirt.position.y = -1.52; g.add(skirt);
    const steel = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.8, roughness: 0.3 }), paint = new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.5 });
    for (const gr of park.grinds) {
      const a = new THREE.Vector3(...gr.a), b = new THREE.Vector3(...gr.b), L = a.distanceTo(b), mid = a.clone().add(b).multiplyScalar(0.5);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(gr.kind === 'rail' ? 0.03 : 0.035, gr.kind === 'rail' ? 0.03 : 0.035, L, 8), gr.kind === 'ledge' ? paint : steel);
      pipe.position.copy(mid); pipe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); g.add(pipe);
      if (gr.kind === 'rail') for (const t of [0.08, 0.5, 0.92]) { const p = a.clone().lerp(b, t), base = heightAt(park, p.x, p.z); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, p.y - base, 6), steel); post.position.set(p.x, (p.y + base) / 2, p.z); g.add(post); }
    }
    return g;
  }
}
