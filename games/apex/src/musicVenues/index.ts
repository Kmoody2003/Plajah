// The music venues in the world (venues.ts says which, buildings.ts what they look like).
//
// Placement: each venue goes on the nearest open, level ground to its spot that is close to a road (off the
// roads, out of the buildings and the water), its front turned to the nearest road. Orchestra Hall uses the
// civic opera hall that already stands downtown and only adds its name pylon on the forecourt.
//
// Play: walk up to the doors (on foot) and the HUD line says what's on. E at a live room takes a seat: the
// channel's own player fills the screen (the same picture and sound as Plajah TV), and the game pauses
// under it. E at a dark room says when it's next on and where the channel is airing from now, and routes the
// satnav there. Each room is a Journal discovery the first time you reach its doors.

import * as THREE from 'three';
import { mergeByMaterial } from '../carBatch';
import { buildVenue, type VenueBuilding } from './buildings';
import { CHANNEL_LABEL, MUSIC_VENUES, channelNow, seatUrl, venueStatus, type MusicVenue, type VenueStatus } from './venues';

export interface MusicVenueWorld {
  scene: THREE.Object3D;
  ground: (x: number, z: number) => number;
  /** open, level ground a building may stand on (off roads, out of buildings and water) */
  open: (x: number, z: number) => boolean;
  roadDist: (x: number, z: number) => number;
  /** the civic opera hall's forecourt and its riverward axis (civicDistrict / civicVenues spots), if it was built */
  opera: () => { forecourt: [number, number, number]; dir: [number, number] } | null;
  /** add a building footprint to the car and walker collision */
  collide: (x: number, z: number, rotY: number, w: number, d: number, h: number) => void;
  banner: (text: string, kind?: string, ms?: number) => void;
  /** a live show was watched from a seat (once per show: key is channel, venue and the show's end) */
  watched?: (channel: string, key: string) => void;
  /** a Journal discovery; true the first time */
  discover: (key: string) => boolean;
  /** route the satnav to a place */
  route: (x: number, z: number, name: string) => void;
  /** pause / resume the game under the seat */
  pause: (on: boolean) => void;
}

export interface PlacedVenue {
  v: MusicVenue;
  x: number;
  z: number;
  yaw: number;
  y: number;
  building: VenueBuilding;
  door: [number, number];
  status: VenueStatus;
}

const DOOR_R = 9;

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** The site for the seat's player: this site in production, plajah.com from a dev server or an app shell. `?tvorigin=` overrides. */
function tvBase(): string {
  const q = new URLSearchParams(location.search).get('tvorigin');
  if (q !== null) return q.replace(/\/$/, '');
  return /(^|\.)plajah\.com$/i.test(location.hostname) ? '' : 'https://plajah.com';
}

export class MusicVenues {
  readonly placed: PlacedVenue[] = [];
  private t = 99;
  /** venues whose signs are still to be brought up to date */
  private todo = 0;
  private seat: HTMLDivElement | null = null;
  private seatVenue: PlacedVenue | null = null;
  private night = 0;

  constructor(private readonly w: MusicVenueWorld) {}

  /** Place and build every venue. Call once the roads, buildings and the civic district are in. */
  async build(breathe: () => Promise<void> | void = () => undefined): Promise<void> {
    for (const v of MUSIC_VENUES) {
      try { const p = v.existing === 'opera' ? this.placeOpera(v) : await this.placeNew(v, breathe); if (p) this.placed.push(p); }
      catch (e) { console.warn('[apex] music venue failed', v.id, e); }
      await breathe();
    }
    console.log('[apex] music venues', JSON.stringify(this.placed.map((p) => [p.v.id, Math.round(p.x), Math.round(p.z)])));
    this.update(0, Date.now(), 0, null);
  }

  private finish(v: MusicVenue, x: number, z: number, yaw: number, y: number): PlacedVenue {
    const building = buildVenue(v);
    mergeByMaterial(building.group);                                              // a few draws per venue (the live glows and signs keep their own materials)
    building.group.position.set(x, y, z); building.group.rotation.y = yaw;
    building.group.updateMatrixWorld(true);
    this.w.scene.add(building.group);
    const c = Math.cos(yaw), s = Math.sin(yaw), [dx, dz] = building.door;
    const door: [number, number] = [x + dx * c + dz * s, z - dx * s + dz * c];
    return { v, x, z, yaw, y, building, door, status: venueStatus(v, Date.now()) };
  }

  private placeOpera(v: MusicVenue): PlacedVenue | null {
    const o = this.w.opera();
    if (!o) return null;
    const [fx, fy, fz] = o.forecourt, [ox, oz] = o.dir, len = Math.hypot(ox, oz) || 1, ux = ox / len, uz = oz / len;
    const x = fx - uz * 16 + ux * 6, z = fz + ux * 16 + uz * 6;                  // beside the forecourt's axis, facing the river walk
    return this.finish(v, x, z, Math.atan2(ux, uz), Math.max(fy, this.w.ground(x, z)));
  }

  private async placeNew(v: MusicVenue, breathe: () => Promise<void> | void): Promise<PlacedVenue | null> {
    const W = v.w, D = v.d, R = Math.hypot(W, D) / 2;
    const fits = (cx: number, cz: number): number | null => {
      let lo = Infinity, hi = -Infinity;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const x = cx + (i * W) / 4.4, z = cz + (j * D) / 4.4;
        if (!this.w.open(x, z) || this.w.roadDist(x, z) < 4) return null;
        const h = this.w.ground(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      if (hi - lo > (v.outdoor ? 7 : 4.5)) return null;
      const rd = this.w.roadDist(cx, cz);
      if (rd < R * 0.5 + 4 || rd > R + 70) return null;                          // by a road, not on it
      return hi;
    };
    // a coarse sweep first (where most venues land); a dense district with few free lots gets a second, finer one
    for (const [dr, da] of [[24, 14], [8, 4]]) for (let r = 0; r <= 1600; r += dr) {
      const n = Math.max(1, Math.round(r / da));
      for (let k = 0; k < n; k++) {
        if (k % 8 === 0) await breathe();
        const a = (k / n) * Math.PI * 2 + r * 0.013, x = v.at[0] + Math.cos(a) * r, z = v.at[1] + Math.sin(a) * r;
        const top = fits(x, z);
        if (top === null) continue;
        // face the nearest road: the direction (of 16) whose point 0.8R + 20 m out is nearest a road
        let best = 0, bd = Infinity;
        for (let i = 0; i < 16; i++) { const b = (i / 16) * Math.PI * 2, dd = this.w.roadDist(x + Math.sin(b) * (R * 0.8 + 20), z + Math.cos(b) * (R * 0.8 + 20)); if (dd < bd) { bd = dd; best = b; } }
        const y = v.outdoor ? this.w.ground(x, z) : top;
        const p = this.finish(v, x, z, best, y);
        if (!v.outdoor) this.w.collide(x, z, best, W, D, 14);
        return p;
      }
    }
    console.warn('[apex] music venue: no site near', v.id, v.at);
    return null;
  }

  /** Each frame (cheap): status once a second, signs and glows, and the HUD line for a walker at a door. */
  update(dt: number, nowMs: number, night: number, walker: { x: number; z: number } | null): string | null {
    this.t += dt;
    if (this.t >= 1 || Math.abs(night - this.night) > 0.05) {
      this.t = 0; this.night = night; this.todo = this.placed.length;
    }
    // one venue a frame: a sign is painted on a canvas, and all ten at once held a frame for 0.6 s
    if (this.todo > 0) {
      const p = this.placed[--this.todo];
      if (p) {
        p.status = venueStatus(p.v, nowMs);
        const line = p.status.live ? `LIVE NOW · ${p.status.what}` : p.status.nextMs ? `NEXT SHOW ${clock(p.status.nextMs)}` : 'DARK TONIGHT';
        p.building.setState(p.status.live, night, line.toUpperCase());
      }
    }
    if (!walker || this.seat) return null;
    const p = this.at(walker);
    if (!p) return null;
    if (this.w.discover('venue:' + p.v.id)) this.w.banner(`DISCOVERED · ${p.v.name.toUpperCase()}`, 'gold', 2600);
    const ch = CHANNEL_LABEL[p.v.channel];
    if (p.v.clubId) return p.status.live                                             // the Blue Lantern rooms are walked into (clubInterior.ts); the seat is inside
      ? `${p.v.name.toUpperCase()} · LIVE ON ${ch.toUpperCase()} · ${p.status.what} · E go in`
      : `${p.v.name.toUpperCase()} · the stage is dark · next show ${p.status.nextMs ? clock(p.status.nextMs) : 'not tonight'} · E go in`;
    return p.status.live
      ? `${p.v.name.toUpperCase()} · LIVE ON ${ch.toUpperCase()} · ${p.status.what} · E take a seat`
      : `${p.v.name.toUpperCase()} · doors closed · next show ${p.status.nextMs ? clock(p.status.nextMs) : 'not tonight'} · E where it's on now`;
  }

  /** The venue whose doors the walker is at. */
  at(pos: { x: number; z: number }): PlacedVenue | null {
    for (const p of this.placed) if (Math.hypot(pos.x - p.door[0], pos.z - p.door[1]) < DOOR_R) return p;
    return null;
  }

  /** E at the doors. True if it was handled. */
  interact(pos: { x: number; z: number }, inside?: PlacedVenue): boolean {
    const p = inside ?? this.at(pos);
    if (!p) return false;
    if (p.status.live) { this.openSeat(p); return true; }
    const now = channelNow(p.v.channel, Date.now()), live = now.venue && this.placed.find((q) => q.v.id === now.venue!.id);
    if (live) {
      this.w.route(live.door[0], live.door[1], live.v.name);
      this.w.banner(`${CHANNEL_LABEL[p.v.channel].toUpperCase()} IS LIVE FROM ${live.v.name.toUpperCase()} · SATNAV SET`, 'gold', 3200);
    } else {
      this.w.banner(`${CHANNEL_LABEL[p.v.channel].toUpperCase()} IS ON TOUR · LIVE FROM ${now.roomName.toUpperCase()} · BACK HERE ${p.status.nextMs ? clock(p.status.nextMs) : 'TOMORROW'}`, '', 3600);
    }
    return true;
  }

  isSeated(): boolean { return !!this.seat; }

  /** Take a seat: the channel's own player, full screen, over a paused game. */
  openSeat(p: PlacedVenue): void {
    if (this.seat) return;
    this.w.watched?.(p.v.channel, `${p.v.channel}:${p.v.id}:${p.status.untilMs}`);
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#020202;display:flex;flex-direction:column;font-family:Outfit,system-ui,sans-serif;color:#f3f1f6';
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 16px;background:linear-gradient(90deg,rgba(107,0,153,.55),rgba(212,0,85,.4));font-size:14px;font-weight:700';
    const title = document.createElement('div'); title.style.flex = '1';
    title.textContent = `${p.v.name} · ${p.v.district} · LIVE on ${CHANNEL_LABEL[p.v.channel]}`;
    const leave = document.createElement('button');
    leave.textContent = 'Leave your seat (E / Esc)';
    leave.style.cssText = 'font:700 14px Outfit,system-ui,sans-serif;color:#fff;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.25);border-radius:999px;padding:8px 16px;cursor:pointer';
    leave.onclick = () => this.closeSeat();
    bar.append(title, leave);
    const frame = document.createElement('iframe');
    frame.src = seatUrl(tvBase(), p.v);
    frame.allow = 'autoplay; fullscreen';
    frame.title = `${p.v.name}, live`;
    frame.style.cssText = 'flex:1;border:0;width:100%;background:#000';
    el.append(bar, frame);
    document.body.appendChild(el);
    this.seat = el; this.seatVenue = p;
    this.w.pause(true);
    leave.focus();
  }

  closeSeat(): void {
    if (!this.seat) return;
    this.seat.remove(); this.seat = null;
    const p = this.seatVenue; this.seatVenue = null;
    this.w.pause(false);
    if (p) this.w.banner(`YOU LEFT ${p.v.name.toUpperCase()}`, '', 1200);
  }

  /** Map pins: every room, the live ones lit. */
  pins(): { name: string; x: number; z: number; color: string; glyph: string }[] {
    return this.placed.map((p) => ({
      name: p.status.live ? `${p.v.name} · LIVE` : p.v.name, x: p.door[0], z: p.door[1],
      color: p.status.live ? (p.v.channel === 'opus' ? '#d0bcff' : '#7fb0ff') : '#8a8794',
      glyph: p.v.channel === 'opus' ? '♪' : '♫',
    }));
  }

  /** Satnav destinations. */
  places(): { name: string; x: number; z: number }[] {
    return this.placed.map((p) => ({ name: `${p.v.name} (${CHANNEL_LABEL[p.v.channel]})`, x: p.door[0], z: p.door[1] }));
  }
}
