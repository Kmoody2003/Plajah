/**
 * A booth in a Blue Lantern room, with the Parlor and board games on its table and the band on the stand in front of you.
 *
 * The music is Blue Lantern 8.9 itself: the channel's own player with its picture left off (/?venueTv=blue-lantern&ear=1), turned low, so what you hear is what the
 * channel is airing. It says which moment of the channel's clock is coming out of the speakers, and the band on the stand is played at that moment, so the hands and
 * the sound agree. The channel moves from room to room through the hour: when it does, the music carries on over the house speakers and you can follow the band.
 */
import * as THREE from 'three';
import type { ClubVenueId } from '../../../../services/jazz/club/clubVenues';
import { CLUB_VENUES } from '../../../../services/jazz/club/clubVenues';
import type { ClubInteriors } from './clubInterior';
import { jazzClubAt } from './venues';
import { SeatTable } from '../seatTable';

/** how loud the band is: under a game, and when you sit back to listen */
export const BAND_LEVEL = { play: 0.2, listen: 0.5 };

export interface Heard { at: number; room: ClubVenueId; title: string; band: string; what: string }

/** the channel's sound, and the moment of its clock that is being heard */
export class ClubSound {
  private frame: HTMLIFrameElement | null = null; private level = 0; private lag = 0; private known = false;
  now: Heard | null = null;
  start(origin: string): void {
    if (this.frame) return;
    const f = document.createElement('iframe'); f.src = `${origin}/?venueTv=blue-lantern&ear=1&level=0`; f.allow = 'autoplay'; f.title = 'Blue Lantern 8.9'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;border:0;opacity:.01;pointer-events:none;z-index:1'; f.onload = () => { const v = this.level; this.level = -1; this.setLevel(v); };
    document.body.append(f); this.frame = f; addEventListener('message', this.hear);
  }
  stop(): void { removeEventListener('message', this.hear); this.frame?.remove(); this.frame = null; this.now = null; this.known = false; this.lag = 0; }
  setLevel(v: number): void { if (v === this.level) return; this.level = v; this.frame?.contentWindow?.postMessage({ type: 'plajah-venue-level', level: v }, '*'); }
  /** what the channel's clock says at the speakers (ms); before the first note, the clock itself */
  clock(dt: number): number {
    if (this.now) { const d = this.now.at - this.got - this.lag; if (!this.known || Math.abs(d) > 0.4e3) { this.lag += d; this.known = true; } else this.lag += d * Math.min(1, dt * 2); }
    return Date.now() + this.lag;
  }
  private got = 0;
  private hear = (e: MessageEvent): void => {
    if (!this.frame || e.source !== this.frame.contentWindow) return; const m = e.data as ({ type?: string } & Partial<Heard>) | null;
    if (m?.type !== 'plajah-venue-heard' || !Number.isFinite(m.at) || !(String(m.room) in CLUB_VENUES)) return;
    this.got = Date.now(); this.now = { at: m.at!, room: m.room!, title: String(m.title ?? ''), band: String(m.band ?? ''), what: String(m.what ?? '') };
  };
}

export interface BoothWorld {
  rooms: ClubInteriors; canvas: HTMLElement; appOrigin(): string;
  banner(text: string, sub?: string, ms?: number): void;
  /** go into another room (out of this one); false if it could not be opened */
  go(id: ClubVenueId): Promise<boolean>;
  /** up from the table: where you stand */
  left(at: { x: number; y: number; z: number; yaw: number }): void;
}

export class BoothSeat {
  active = false;
  /** the band is on this room's stand */
  live = false;
  readonly sound = new ClubSound();
  readonly seat: SeatTable;
  private k = 0; private look = { yaw: 0, pitch: 0 }; private tilt = 0; private hudT = 0; private moving = false; private clockMs = Date.now();
  constructor(private readonly w: BoothWorld) {
    this.seat = new SeatTable({ venue: 'club', canvas: w.canvas, appOrigin: () => w.appOrigin(), turn: (y, p) => this.turn(y, p), tell: () => this.tell(), act: (a) => { if (a === 'follow') void this.follow(); } });
  }

  /** the moment of the channel being heard */
  get heardMs(): number { return this.clockMs; }
  private get booth() { return this.w.rooms.booths[this.k] ?? null; }

  /** you are in the room, or on your way to it: have the channel playing, unheard, so there is no wait for the first bar at the table */
  warm(): void { this.sound.start(this.w.appOrigin()); if (!this.active) this.sound.setLevel(0); }
  /** out of the room: no sound at all */
  hush(): void { this.sound.stop(); }
  sit(k = 0): boolean {
    if (this.active || !this.w.rooms.booths[k]) return false;
    this.active = true; this.k = k; this.look.yaw = this.look.pitch = 0; this.tilt = 0; this.live = false; this.sound.start(this.w.appOrigin());
    this.seat.start([
      { id: 'play', label: 'Play a game (G)', run: () => this.seat.open(), main: true }, { id: 'follow', label: '', run: () => void this.follow() },
      { id: 'next', label: this.w.rooms.booths.length > 1 ? 'Another booth (C)' : '', run: () => this.next() }, { id: 'off', label: 'Leave the booth (E)', run: () => this.leave() },
    ]);
    this.tell(); return true;
  }
  /** `quiet`: the drive is ending anyway, so nobody has to be put anywhere */
  leave(quiet = false): void {
    if (!this.active) return; const b = this.booth; this.active = false; this.seat.stop(); this.sound.setLevel(0);
    if (quiet || !b) { this.hush(); return; }
    const p = this.w.rooms.toWorld(b.stand.x, b.stand.z), back = this.w.rooms.toWorld(b.stand.x * 0.3, b.stand.z + 3);   // the camera stands behind you, over the aisle and not in a pillar
    this.w.left({ x: p.x, y: p.y, z: p.z, yaw: Math.atan2(p.x - back.x, p.z - back.z) });
  }
  next(): void { const n = this.w.rooms.booths.length; if (n < 2 || this.moving) return; this.seat.black(true); setTimeout(() => { this.k = (this.k + 1) % n; this.look.yaw = this.look.pitch = 0; this.seat.black(false); }, 260); }
  /** the room the band is in: by what is being heard (a set's last tune plays past the hour the timetable moves on at), else by the timetable */
  get bandAt(): ClubVenueId { return this.sound.now?.room ?? jazzClubAt(this.clockMs); }
  /** on foot in the room: the same band and the same clock as at the table */
  walk(dt: number): boolean { this.clockMs = this.sound.clock(dt); const on = this.bandAt === this.w.rooms.active?.clubId; this.w.rooms.setLive(on); this.w.rooms.update(dt, false, this.clockMs); return on; }
  /** the room the band has gone to, when it is not this one */
  private get elsewhere(): ClubVenueId | null { const r = this.bandAt; return this.active && r !== this.w.rooms.active?.clubId ? r : null; }
  async follow(): Promise<void> {
    const to = this.elsewhere; if (!to || this.moving) return;
    this.moving = true; this.seat.black(true); await new Promise((r) => setTimeout(r, 300));
    const ok = await this.w.go(to).catch(() => false); this.moving = false;
    if (!this.active) return;
    if (ok) { this.k = 0; this.look.yaw = this.look.pitch = 0; this.w.banner(CLUB_VENUES[to].name.toUpperCase(), 'Your table came with you', 2600); }
    else if (!this.w.rooms.active) { this.leave(true); return; } else this.w.banner('THAT ROOM IS NOT OPEN YET', '', 1800);
    this.seat.label('next', this.w.rooms.booths.length > 1 ? 'Another booth (C)' : ''); this.seat.black(false); this.tell();
  }

  update(dt: number): void {
    if (!this.active) return;
    this.sound.setLevel(this.seat.playing ? BAND_LEVEL.play : BAND_LEVEL.listen);
    this.clockMs = this.sound.clock(dt); this.live = !this.elsewhere;
    this.w.rooms.setLive(this.live); this.w.rooms.update(dt, false, this.clockMs);
    this.hudT -= dt; if (this.hudT <= 0) { this.hudT = 0.5; this.tell(); }
  }

  /** the seat's camera; returns true when it has placed it */
  camera(cam: THREE.PerspectiveCamera, dt: number, pad?: { lookX: number; lookY: number }): boolean {
    const b = this.booth, r = this.w.rooms, spec = r.active ? CLUB_VENUES[r.active.clubId] : null; if (!this.active || !b || !spec) return false;
    const play = this.seat.playing;
    if (pad && Math.hypot(pad.lookX, pad.lookY) > 0.08) this.turn(-pad.lookX * dt * 1.8, -pad.lookY * dt * 1.2);
    if (play && !this.seat.moving) { this.look.yaw += -this.look.yaw * Math.min(1, dt * 1.5); this.look.pitch += -this.look.pitch * Math.min(1, dt * 1.5); }
    this.tilt += ((play ? 1 : 0) - this.tilt) * Math.min(1, dt * 3.2);
    // the seat faces the booth's opening; the head is turned to the middle of the band
    const lean = 0.2 * this.tilt, ex = b.eye[0] + Math.cos(b.face) * lean, ez = b.eye[2] + Math.sin(b.face) * lean, eye = r.toWorld(ex, ez); eye.y += b.eye[1];
    const aim = r.toWorld(0, -spec.bandD * 0.4); aim.y += spec.deckH + 1.1;
    const dx = aim.x - eye.x, dy = aim.y - eye.y, dz = aim.z - eye.z, flat = Math.hypot(dx, dz), wide = Math.max(1, cam.aspect);
    // the bandstand fills a good part of the width; with a game on the table it sits in the strip left clear above it
    const want = 2 * Math.atan(spec.bandW / flat / 1.15 / Math.min(wide, 1.78)) * 180 / Math.PI, rest = Math.max(40, Math.min(58, want)) + (cam.aspect < 0.8 ? 10 : 0), fov = rest + 6 * this.tilt, down = Math.atan(0.62 * Math.tan(fov * Math.PI / 360));
    cam.position.copy(eye);
    cam.quaternion.setFromEuler(new THREE.Euler(Math.max(-1.15, Math.min(0.9, Math.atan2(dy, flat) - 0.05 * (1 - this.tilt) - down * this.tilt + this.look.pitch)), Math.atan2(-dx, -dz) + this.look.yaw, 0, 'YXZ'));
    if (cam.near !== 0.1 || Math.abs(cam.fov - fov) > 0.02) { cam.near = 0.1; cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    return true;
  }
  private turn(dy: number, dp: number): void { this.look.yaw = Math.max(-2.7, Math.min(2.7, this.look.yaw + dy)); this.look.pitch = Math.max(-0.9, Math.min(0.9, this.look.pitch + dp)); }

  /** true if the key was the booth's */
  key(code: string): boolean {
    if (!this.active) return false;
    if (code === 'KeyE' || code === 'Escape') { if (this.seat.frame) this.seat.close(); else this.leave(); } else if (code === 'KeyG' || code === 'Enter' || code === 'Space') { if (!this.seat.frame) this.seat.open(); else this.seat.setAside(!this.seat.aside); } else if (code === 'KeyF') void this.follow(); else if (code === 'KeyC') this.next();
    return true;
  }

  private tell(): void {
    const here = this.w.rooms.active; if (!here || !this.active) return;
    const h = this.sound.now, away = this.elsewhere, tune = h?.title ? `${h.title}${h.band ? ` · ${h.band}` : ''}` : '';
    const text = away ? `The band is at ${CLUB_VENUES[away].name}${tune ? ` · on the house speakers: ${tune}` : ''}` : `Live on Blue Lantern 8.9${tune ? ` · ${tune}` : ''}`;
    this.seat.info(here.name, text, away ? { id: 'follow', label: 'Follow the band' } : null); this.seat.label('follow', away ? 'Follow the band (F)' : '');
  }
}
