/**
 * onlineMultiplayer.ts — Dual Online Architecture for Apex Elohim:
 *
 * 1. Online Circuit Racing Mode:
 *    Up to 12-player circuit lobbies (join/create room, ready state, synchronized
 *    countdown, 20 Hz car state telemetry & dead-reckoning remote interpolation).
 * 2. Online Persistent Open-World Mode:
 *    Drop-in/drop-out shared open world with remote player avatars/cars,
 *    head-to-head/convoy invites, Cops & Robbers PvP pursuit sync, and persistent
 *    player stats/personal bests.
 *
 * Transport: BroadcastChannel (instant zero-config multi-tab sync) + optional
 * WebSocket relay (`wss://` / `ws://`) when `serverUrl` is provided.
 *
 * Online race through the Plajah Realtime server (joinServerRace): matchmaking and a signed join ticket
 * from /api/gamer/rt, then a server room (services/realtime/) that runs the lobby, ready, synced countdown,
 * 20 Hz state relay and the finish order. The server referees the race; this client only reports where
 * the car is. The result lands on both players' gamer ledgers. See docs/GAMER_NETWORK.md → Realtime.
 */

import * as THREE from 'three';
import type { CarState } from './physics';
import type { PursuitRole } from './copsAndRobbers';
import { RealtimeClient, type RtEvent, type RtStanding } from '../../../services/realtime/client';
import { RemoteMotion } from '../../../playkit/net/remoteMotion';
import { NetworkAdaptiveMonitor, quantizeAngle, quantizeCoord, quantizeVel, type NetworkSnapshot } from '../../../playkit/net/networkAdaptive';
import { NET_PROFILES, ON_FOOT_MOTION } from '../../../services/realtime/profiles';
import type { GameVoiceSession, GameVoiceState } from '../../../services/gamerNet/gameVoiceCore';

export const APEX_RACE_GAME = 'apex-race';
export const APEX_WORLD_GAME = 'apex-world';
export type ServerRaceJoin = 'quick' | 'create' | { code: string };
export interface ServerRaceOpts {
  apiBase: string;
  getToken(): Promise<string | null>;
  how: ServerRaceJoin;
  /** Lobby/race events for the UI (lobby list, room code, countdown, finishes, final order). */
  onRt?(e: RtEvent): void;
}

/** Firebase ID token for /api/gamer/rt. Inside Plajah the game runs in IframeGameFrame, which answers
 * `plajah.gamerToken.request`; on a local lab `?as=<name>` signs in as the lab's stub user. */
export function resolveGamerToken(timeoutMs = 3000): Promise<string | null> {
  const as = new URLSearchParams(location.search).get('as');
  if (as && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return Promise.resolve(`tok-${as}`);
  if (window.parent === window) return Promise.resolve(null);
  return new Promise(resolve => {
    const done = (tok: string | null) => { removeEventListener('message', on); clearTimeout(timer); resolve(tok); };
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== window.parent) return;
      const d = e.data as { type?: string; token?: string | null } | null;
      if (d?.type === 'plajah.gamerToken') done(typeof d.token === 'string' ? d.token : null);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    addEventListener('message', on);
    window.parent.postMessage({ type: 'plajah.gamerToken.request' }, location.origin);
  });
}

/** How a player is getting about right now. `ride` = moved by something else on foot: train, gondola, skis, board. */
export type GetAbout = 'drive' | 'foot' | 'ride' | 'air';
/** The player out of their car: where the person (or aircraft) is, what they are doing and which room they are in. */
export interface OutOfCar { by: 'foot' | 'ride' | 'air'; act: string; room: string; x: number; y: number; z: number; yaw: number; pitch?: number; roll?: number }

export type OnlineMode = 'offline' | 'persistent_world' | 'online_race';

export interface RemoteDriverPacket {
  type: 'state' | 'leave' | 'race_invite' | 'pursuit_apb' | 'chat';
  peerId: string;
  driverName: string;
  carId: string;
  paintHex: number;
  mode: OnlineMode;
  roomId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  steerAngle: number;
  speedMps: number;
  isDrifting: boolean;
  isBraking: boolean;
  onFoot?: boolean;
  pursuitRole?: PursuitRole;
  lap?: number;
  splineT?: number;
  ts: number;
  payload?: string;
  by?: GetAbout; act?: string; room?: string; pitch?: number; roll?: number;
  /** The car left behind while its driver is out of it. */
  px?: number; py?: number; pz?: number; pyaw?: number;
}

/** Someone out of their car, ready to draw (remotePeople.ts). */
export interface RemotePerson { by: 'foot' | 'ride' | 'air'; act: string; room: string; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; speed: number; pitch: number; roll: number; motion: RemoteMotion; lastAt: number }

export interface RemoteDriver {
  peerId: string;
  /** `pos`/`yaw` are always the CAR. While its driver is out of it, the car stands parked and this is the person. */
  out: RemotePerson | null;
  /** Their look, as sent (remotePeople.ts reads it). */
  card?: string;
  driverName: string;
  carId: string;
  paintHex: number;
  roomId: string;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  targetYaw: number;
  steerAngle: number;
  speedMps: number;
  isDrifting: boolean;
  isBraking: boolean;
  onFoot: boolean;
  pursuitRole?: PursuitRole;
  lap: number;
  splineT: number;
  lastSeenMs: number;
  mesh?: THREE.Group;
  heroRequested?: boolean;
  /** Where to draw this car now, from the server-timed updates (Plajah Realtime rooms only). */
  motion?: RemoteMotion;
}

export interface PersistentProfile {
  driverName: string;
  xp: number;
  credits: number;
  wins: number;
  pursuitBusts: number;
  pursuitEscapes: number;
  bestSpeedMph: number;
}

const PROFILE_KEY = 'apex_elohim_online_profile_v1';

export function loadPersistentProfile(): PersistentProfile {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(PROFILE_KEY) : null;
    if (raw) return JSON.parse(raw) as PersistentProfile;
  } catch {
    // Fallback to default
  }
  return {
    driverName: `Driver-${Math.floor(100 + Math.random() * 899)}`,
    xp: 0,
    credits: 25000,
    wins: 0,
    pursuitBusts: 0,
    pursuitEscapes: 0,
    bestSpeedMph: 0,
  };
}

export function savePersistentProfile(profile: PersistentProfile): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(PROFILE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export class OnlineSessionManager {
  readonly peerId = `p_${Math.random().toString(36).slice(2, 10)}`;
  readonly profile: PersistentProfile = loadPersistentProfile();
  mode: OnlineMode = 'offline';
  roomId = 'open-world-na-1';
  readonly remotes = new Map<string, RemoteDriver>();

  /** Set while racing through the Plajah Realtime server. */
  rt: RealtimeClient | null = null;
  standings: RtStanding[] = [];
  private channel: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  /** Adaptive network quality monitor (RTT/jitter/cellular/Save-Data -> send Hz & asset fetch concurrency). */
  readonly netMonitor = new NetworkAdaptiveMonitor();
  private sendAcc = 0;
  private lastBrakingSent = false;
  private lastDriftingSent = false;
  private lastSteerSent = 0;
  private readonly rtStateScratch: Record<string, number | boolean | string> = {};
  private get sendHzNow(): number {
    return this.netMonitor.recommendedSendHz(
      this.rt ? NET_PROFILES.racer.sendHz : 20,
      this.mode === 'online_race' ? 'race' : 'open-world',
    );
  }
  private get sendInterval(): number { return 1 / Math.max(8, this.sendHzNow); }
  get networkStats(): NetworkSnapshot & { sendHz: number } {
    return { ...this.netMonitor.snapshot(), sendHz: this.sendHzNow };
  }
  private onEvent?: (msg: string) => void;
  private me = { x: 0, y: 0, z: 0, vx: 0, vz: 0, by: 'drive' as GetAbout, room: '' };
  onChat?: (msg: { id: string; senderId: string; sender: string; channel: 'all' | 'lobby' | 'proximity'; text: string; at: number; quick?: string }) => void;

  constructor(onEvent?: (msg: string) => void) {
    this.onEvent = onEvent;
  }

  sendChatMessage(msg: { id: string; senderId: string; sender: string; channel: 'all' | 'lobby' | 'proximity'; text: string; at: number; quick?: string }): void {
    if (this.mode === 'offline') return;
    this.broadcastPacket({
      type: 'chat',
      peerId: this.peerId,
      driverName: msg.sender,
      carId: 'kestrel',
      paintHex: 0xc24d12,
      mode: this.mode,
      roomId: this.roomId,
      x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, steerAngle: 0, speedMps: 0,
      isDrifting: false, isBraking: false,
      ts: msg.at,
      payload: JSON.stringify(msg),
    });
  }

  connectPersistentWorld(wsUrl?: string): void {
    this.disconnect();
    this.mode = 'persistent_world';
    this.roomId = 'open-world-na-1';
    this.openTransport(wsUrl);
    this.onEvent?.(`ONLINE PERSISTENT WORLD · CONNECTED AS ${this.profile.driverName}`);
  }

  joinOnlineRace(circuitId: string, wsUrl?: string): void {
    this.disconnect();
    this.mode = 'online_race';
    this.roomId = `race_${circuitId}`;
    this.openTransport(wsUrl);
    this.onEvent?.(`ONLINE RACE LOBBY (${circuitId}) · ${this.profile.driverName}`);
  }

  /** Online open-world shard through the Plajah Realtime server (32-player 950 m spatial interest-radius cruising). */
  async joinServerOpenWorld(opts: ServerRaceOpts): Promise<{ matchId: string; code?: string }> {
    this.disconnect();
    this.mode = 'persistent_world';
    this.roomId = 'open-world-na-1';
    this.standings = [];
    const rt = new RealtimeClient({ apiBase: opts.apiBase, getToken: opts.getToken, game: APEX_WORLD_GAME, onEvent: e => { this.onRt(e); opts.onRt?.(e); } });
    this.rt = rt;
    try {
      let matchId: string;
      let code: string | undefined;
      if (opts.how === 'quick') {
        matchId = await rt.joinShard({ region: 'ironport' });
      } else if (opts.how === 'create') {
        const created = await rt.createPrivate({ region: 'ironport' });
        matchId = created.matchId;
        code = created.code;
      } else {
        matchId = await rt.joinCode(opts.how.code);
      }
      if (this.rt !== rt) return { matchId, code };
      await rt.connect(matchId);
      rt.setReady(true);
      this.onEvent?.(`ONLINE OPEN WORLD · ${this.profile.driverName}`);
      return { matchId, code };
    } catch (e) {
      if (this.rt === rt) { this.rt = null; this.mode = 'offline'; }
      throw e;
    }
  }

  /** Broadcast a convoy/race invite to all drivers in the current open-world session. */
  sendRaceInvite(circuitId: string, roomCode?: string): void {
    if (this.mode === 'offline') return;
    this.broadcastPacket({
      type: 'race_invite',
      peerId: this.peerId,
      driverName: this.profile.driverName,
      carId: 'kestrel',
      paintHex: 0xc24d12,
      mode: this.mode,
      roomId: this.roomId,
      x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, steerAngle: 0, speedMps: 0,
      isDrifting: false, isBraking: false,
      ts: Date.now(),
      payload: JSON.stringify({ circuitId, roomCode: roomCode ?? '' }),
    });
  }

  /** Update driver callsign and persist to localStorage. */
  setDriverName(name: string): void {
    const clean = name.trim().slice(0, 20);
    if (!clean) return;
    this.profile.driverName = clean;
    savePersistentProfile(this.profile);
  }

  /** Online race through the Plajah Realtime server: queue / room code → ticket → room. Resolves once in the lobby. */
  async joinServerRace(circuitId: string, opts: ServerRaceOpts): Promise<{ circuitId: string }> {
    this.disconnect();
    this.mode = 'online_race';
    this.roomId = `race_${circuitId}`;
    this.standings = [];
    const rt = new RealtimeClient({ apiBase: opts.apiBase, getToken: opts.getToken, game: APEX_RACE_GAME, onEvent: e => { this.onRt(e); opts.onRt?.(e); } });
    this.rt = rt;
    try {
      const matchId = opts.how === 'quick' ? await rt.quickMatch()
        : opts.how === 'create' ? (await rt.createPrivate({ circuitId })).matchId
        : await rt.joinCode(opts.how.code);
      if (this.rt !== rt) return { circuitId }; // cancelled while queueing
      await rt.connect(matchId);
      const syncedCircuit = typeof rt.meta?.circuitId === 'string' ? rt.meta.circuitId : circuitId;
      this.roomId = `race_${syncedCircuit}`;
      this.onEvent?.(`ONLINE RACE LOBBY · ${this.profile.driverName}`);
      return { circuitId: syncedCircuit };
    } catch (e) {
      if (this.rt === rt) { this.rt = null; this.mode = 'offline'; }
      throw e;
    }
  }

  private onRt(e: RtEvent): void {
    const rt = this.rt; if (!rt) return;
    if (e.type === 'states') {
      for (const st of e.states) {
        if (st.seat === rt.seat) continue;
        this.handlePacket({
          type: 'state', peerId: `seat:${st.seat}`, driverName: rt.nameOf(st.seat), carId: String(st.car ?? 'kestrel'), paintHex: Number(st.paint ?? 0x3a7bd5),
          mode: this.mode, roomId: this.roomId, x: Number(st.x) || 0, y: Number(st.y) || 0, z: Number(st.z) || 0, vx: Number(st.vx) || 0, vz: Number(st.vz) || 0,
          yaw: Number(st.yaw) || 0, steerAngle: Number(st.steer) || 0, speedMps: Number(st.spd) || 0, isDrifting: !!st.drift, isBraking: !!st.brake,
          lap: Number(st.lap) || 0, splineT: Number(st.splineT) || 0, ts: Number(st.at) || rt.serverNow(),
          by: st.by === 'foot' || st.by === 'ride' || st.by === 'air' ? st.by : 'drive', act: String(st.act ?? ''), room: String(st.room ?? ''), pitch: Number(st.pitch) || 0, roll: Number(st.roll) || 0,
          px: Number(st.px) || 0, py: Number(st.py) || 0, pz: Number(st.pz) || 0, pyaw: Number(st.pyaw) || 0,
        });
        const r = this.remotes.get(`seat:${st.seat}`);
        if (r) r.card = rt.cards.get(st.seat);
        if (r && !r.out) {
          const motion = (r.motion ??= new RemoteMotion(NET_PROFILES.racer.motion));
          motion.setJitterMs(rt.jitterMs);
          motion.push({ at: Number(st.at) || rt.serverNow(), x: r.targetPos.x, y: r.targetPos.y, z: r.targetPos.z, vx: r.vel.x, vz: r.vel.z, yaw: r.targetYaw }, rt.serverNow());
        }
      }
    } else if (e.type === 'card') { const r = this.remotes.get(`seat:${e.seat}`); if (r) r.card = e.card;
    } else if (e.type === 'left' || e.type === 'gone') { const r = this.remotes.get(`seat:${e.seat}`); r?.mesh?.parent?.remove(r.mesh); this.remotes.delete(`seat:${e.seat}`); }
    else if (e.type === 'result') this.standings = e.standings;
  }

  /** What the grid should do this frame: hold in the lobby, count down to the server's GO, or race.
   *  Open-world shards never freeze the car on a starting grid. */
  raceHold(): null | { lobby: true } | { remainingSec: number } {
    const rt = this.rt; if (!rt || this.mode === 'persistent_world') return null;
    if (rt.phase === 'countdown' && rt.goAt) return { remainingSec: Math.max(0, (rt.goAt - rt.serverNow()) / 1000) };
    if (rt.phase === 'lobby' || rt.phase === 'connecting' || rt.phase === 'queue') return { lobby: true };
    return null;
  }

  setReady(ready: boolean): void { this.rt?.setReady(ready); }

  /** Proximity voice for this room (opt-in from a click: it asks for the mic). Drivers fade out with distance. */
  voice: GameVoiceSession | null = null;
  private nearTimer = 0;
  private uidOf(r: RemoteDriver): string | null { const seat = Number(r.peerId.slice(5)); return this.rt?.players.find(p => p.seat === seat)?.uid ?? null; }
  /** The name shown for a player's camera. */
  nameOfUid(uid: string): string { return this.rt?.players.find(p => p.uid === uid)?.name ?? 'Driver'; }
  async startVoice(apiBase: string, getToken: () => Promise<string | null>, onChange?: (s: GameVoiceState) => void, joinNow = true): Promise<GameVoiceState | null> {
    const rt = this.rt; if (!rt?.matchId) return null;
    if (this.voice) return this.voice.state;
    const { GameVoiceSession: V } = await import('../../../services/gamerNet/gameVoiceCore');
    if (this.rt !== rt) return null;
    // Hear a car clearly within ~25 m, fading out completely past 180 m (a few corners away).
    const v = new V({ apiBase, getToken, scope: `rt_${rt.matchId}`, spatial: { refDistance: 25, maxDistance: 180, rolloff: 1.2 }, onChange });
    this.voice = v;
    if (!joinNow) return v.state;             // the camera button joins by itself, muted
    await v.join();
    if (v.state.status !== 'on' && v.state.status !== 'connecting') { if (this.voice === v) this.voice = null; }
    return v.state;
  }
  stopVoice(): void { this.voice?.leave(); this.voice = null; }

  disconnect(): void {
    this.stopVoice();
    if (this.rt) { const rt = this.rt; this.rt = null; if (rt.phase === 'queue') void rt.leaveQueue().catch(() => null); rt.leave(); }
    if (this.mode !== 'offline') {
      this.broadcastPacket({
        type: 'leave',
        peerId: this.peerId,
        driverName: this.profile.driverName,
        carId: 'kestrel',
        paintHex: 0xc24d12,
        mode: this.mode,
        roomId: this.roomId,
        x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, steerAngle: 0, speedMps: 0,
        isDrifting: false, isBraking: false,
        ts: Date.now(),
      });
    }
    this.channel?.close();
    this.channel = null;
    this.ws?.close();
    this.ws = null;
    for (const r of this.remotes.values()) r.mesh?.parent?.remove(r.mesh);
    this.remotes.clear();
    this.mode = 'offline';
  }

  private openTransport(wsUrl?: string): void {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('apex_elohim_net_v1');
      this.channel.onmessage = (ev) => this.handlePacket(ev.data as RemoteDriverPacket);
    }
    if (wsUrl && typeof WebSocket !== 'undefined') {
      try {
        this.ws = new WebSocket(wsUrl);
        this.ws.onmessage = (ev) => {
          try {
            this.handlePacket(JSON.parse(String(ev.data)) as RemoteDriverPacket);
          } catch {
            // Ignore non-JSON frames
          }
        };
      } catch {
        // Fallback to BroadcastChannel
      }
    }
  }

  private broadcastPacket(pkt: RemoteDriverPacket): void {
    this.channel?.postMessage(pkt);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (pkt.type === 'state' && this.ws.bufferedAmount > 4096) return;
      this.ws.send(JSON.stringify(pkt));
    }
  }

  private handlePacket(pkt: RemoteDriverPacket): void {
    if (!pkt || pkt.peerId === this.peerId || pkt.roomId !== this.roomId) return;
    if (pkt.type === 'leave') {
      const dead = this.remotes.get(pkt.peerId);
      if (dead?.mesh) dead.mesh.parent?.remove(dead.mesh);
      this.remotes.delete(pkt.peerId);
      return;
    }
    if (pkt.type === 'race_invite' && pkt.payload) {
      this.onEvent?.(`CONVOY INVITE FROM ${pkt.driverName}`);
      return;
    }
    if (pkt.type === 'pursuit_apb' && pkt.payload) {
      this.onEvent?.(pkt.payload);
      return;
    }
    if (pkt.type === 'chat' && pkt.payload) {
      try {
        this.onChat?.(JSON.parse(pkt.payload));
      } catch { /* ignore malformed chat */ }
      return;
    }

    // Out of the car: the state's position is the person; the car stands where it was left. Everything below is about the car.
    const by = pkt.by ?? 'drive', person = by === 'drive' ? null : { by, at: pkt.ts, x: pkt.x, y: pkt.y, z: pkt.z, vx: pkt.vx, vz: pkt.vz, yaw: pkt.yaw };
    if (person) { pkt.x = pkt.px ?? pkt.x; pkt.y = pkt.py ?? pkt.y; pkt.z = pkt.pz ?? pkt.z; pkt.yaw = pkt.pyaw ?? pkt.yaw; pkt.vx = pkt.vz = 0; }
    let r = this.remotes.get(pkt.peerId);
    if (!r) {
      r = {
        out: null,
        peerId: pkt.peerId,
        driverName: pkt.driverName,
        carId: pkt.carId,
        paintHex: pkt.paintHex,
        roomId: pkt.roomId,
        pos: new THREE.Vector3(pkt.x, pkt.y, pkt.z),
        targetPos: new THREE.Vector3(pkt.x, pkt.y, pkt.z),
        vel: new THREE.Vector3(pkt.vx, 0, pkt.vz),
        yaw: pkt.yaw,
        targetYaw: pkt.yaw,
        steerAngle: pkt.steerAngle ?? 0,
        speedMps: pkt.speedMps,
        isDrifting: Boolean(pkt.isDrifting),
        isBraking: Boolean(pkt.isBraking),
        onFoot: Boolean(pkt.onFoot),
        pursuitRole: pkt.pursuitRole,
        lap: pkt.lap ?? 1,
        splineT: pkt.splineT ?? 0,
        lastSeenMs: Date.now(),
      };
      this.remotes.set(pkt.peerId, r);
      this.onEvent?.(`${pkt.driverName} JOINED SESSION`);
    } else {
      r.targetPos.set(pkt.x, pkt.y, pkt.z);
      r.vel.set(pkt.vx, 0, pkt.vz);
      r.targetYaw = pkt.yaw;
      r.steerAngle = pkt.steerAngle ?? r.steerAngle;
      r.speedMps = pkt.speedMps;
      r.isDrifting = Boolean(pkt.isDrifting);
      r.isBraking = Boolean(pkt.isBraking);
      r.onFoot = Boolean(pkt.onFoot);
      r.pursuitRole = pkt.pursuitRole;
      r.lap = pkt.lap ?? r.lap;
      r.splineT = pkt.splineT ?? r.splineT;
      r.lastSeenMs = Date.now();
    }
    if (!person) { if (r.out) { r.out = null; r.motion = undefined; } return; }
    // Getting out, boarding an aircraft or going through a door starts a fresh track: nobody slides across the map between them.
    const room = pkt.room ?? '', act = pkt.act ?? '';
    if (!r.out || r.out.by !== person.by || r.out.room !== room) {
      r.motion = undefined;
      r.out = { by: person.by, act, room, pos: new THREE.Vector3(person.x, person.y, person.z), vel: new THREE.Vector3(), yaw: person.yaw, speed: 0, pitch: 0, roll: 0, lastAt: 0,
        motion: new RemoteMotion(person.by === 'air' ? NET_PROFILES.racer.motion : ON_FOOT_MOTION) };
    }
    r.out.act = act; r.out.pitch = pkt.pitch ?? 0; r.out.roll = pkt.roll ?? 0;
    r.out.motion.push({ at: person.at, x: person.x, y: person.y, z: person.z, vx: person.vx, vz: person.vz, yaw: person.yaw }, this.rt ? this.rt.serverNow() : Date.now());
  }

  /** Where this player's own body is and how fast it moves, whichever way they are getting about. */
  private track(dt: number, car: CarState, out: OutOfCar | null): void {
    const m = this.me, by: GetAbout = out?.by ?? 'drive', room = out?.room ?? '';
    const x = out ? out.x : car.pos.x, y = out ? out.y : car.pos.y, z = out ? out.z : car.pos.z;
    if (!out) { m.vx = car.vel.x; m.vz = car.vel.z; }
    else if (m.by !== by || m.room !== room || dt < 1e-4) { m.vx = m.vz = 0; }
    else {
      const vx = (x - m.x) / dt, vz = (z - m.z) / dt, k = 1 - Math.exp(-dt * 18);
      if (Math.hypot(vx, vz) > 150) m.vx = m.vz = 0;            // moved by a door or fast travel, not by walking
      else { m.vx += (vx - m.vx) * k; m.vz += (vz - m.vz) * k; }
    }
    m.x = x; m.y = y; m.z = z; m.by = by; m.room = room;
  }
  private whereabouts(car: CarState, out?: OutOfCar | null): { by: GetAbout; act: string; room: string } & Partial<RemoteDriverPacket> {
    if (!out) return { by: 'drive', act: '', room: '' };
    const m = this.me;
    return {
      by: out.by, act: out.act.slice(0, 24), room: out.room.slice(0, 40), x: m.x, y: m.y, z: m.z, vx: m.vx, vz: m.vz, yaw: out.yaw, pitch: out.pitch ?? 0, roll: out.roll ?? 0,
      px: car.pos.x, py: car.pos.y, pz: car.pos.z, pyaw: car.yaw,
    };
  }

  step(
    dt: number,
    playerState: CarState,
    opts?: { carId?: string; paintHex?: number; onFoot?: boolean; pursuitRole?: PursuitRole; lap?: number; splineT?: number; out?: OutOfCar | null }
  ): void {
    if (this.mode === 'offline') return;
    this.track(dt, playerState, opts?.out ?? null);

    // Feed live RealtimeClient RTT + jitter into the adaptive monitor
    if (this.rt && this.rt.rttMs > 0) {
      this.netMonitor.recordRtt(this.rt.rttMs, this.rt.jitterMs);
    }

    // 1. Broadcast local car state at adaptive RTT/jitter-aware rate (up to 30 Hz on clean fiber/5G, scaling cleanly under cellular congestion).
    // Sudden braking, drift onset, or sharp steering inputs flush immediately (>= 25 ms burst floor) for razor-sharp online door-to-door racing!
    this.sendAcc += dt;
    const maneuverEdge =
      playerState.isBraking !== this.lastBrakingSent ||
      playerState.isDrifting !== this.lastDriftingSent ||
      Math.abs(playerState.steerAngle - this.lastSteerSent) > 0.25;
    const interval = this.sendInterval;
    const shouldSend = this.sendAcc >= interval || (maneuverEdge && this.sendAcc >= 0.025);
    if (shouldSend && this.rt) {
      // Realtime server: compact quantized state in a reused scratch map (zero per-tick V8 allocations!)
      this.sendAcc = this.sendAcc >= interval ? Math.min(this.sendAcc - interval, interval) : 0;
      this.lastBrakingSent = playerState.isBraking;
      this.lastDriftingSent = playerState.isDrifting;
      this.lastSteerSent = playerState.steerAngle;
      const st = this.rtStateScratch;
      for (const k in st) delete st[k];
      st.x = quantizeCoord(playerState.pos.x);
      st.y = quantizeCoord(playerState.pos.y);
      st.z = quantizeCoord(playerState.pos.z);
      st.vx = quantizeVel(playerState.vel.x);
      st.vz = quantizeVel(playerState.vel.z);
      st.yaw = quantizeAngle(playerState.yaw);
      st.steer = quantizeAngle(playerState.steerAngle);
      st.spd = quantizeVel(playerState.speedMps);
      st.drift = playerState.isDrifting;
      st.brake = playerState.isBraking;
      st.lap = opts?.lap ?? 0;
      st.splineT = quantizeAngle(opts?.splineT ?? 0);
      st.car = opts?.carId ?? 'kestrel';
      st.paint = opts?.paintHex ?? 0xc24d12;
      const wb = this.whereabouts(playerState, opts?.out);
      st.by = wb.by; st.act = wb.act; st.room = wb.room;
      if (wb.by !== 'drive') {
        st.x = quantizeCoord(wb.x ?? playerState.pos.x);
        st.y = quantizeCoord(wb.y ?? playerState.pos.y);
        st.z = quantizeCoord(wb.z ?? playerState.pos.z);
        st.vx = quantizeVel(wb.vx ?? 0);
        st.vz = quantizeVel(wb.vz ?? 0);
        st.yaw = quantizeAngle(wb.yaw ?? playerState.yaw);
        st.pitch = quantizeAngle(wb.pitch ?? 0);
        st.roll = quantizeAngle(wb.roll ?? 0);
        st.px = quantizeCoord(wb.px ?? playerState.pos.x);
        st.py = quantizeCoord(wb.py ?? playerState.pos.y);
        st.pz = quantizeCoord(wb.pz ?? playerState.pos.z);
        st.pyaw = quantizeAngle(wb.pyaw ?? playerState.yaw);
      }
      this.rt.sendState(st);
    } else if (shouldSend) {
      this.sendAcc = 0;
      this.lastBrakingSent = playerState.isBraking;
      this.lastDriftingSent = playerState.isDrifting;
      this.lastSteerSent = playerState.steerAngle;
      this.broadcastPacket({
        type: 'state',
        peerId: this.peerId,
        driverName: this.profile.driverName,
        carId: opts?.carId ?? 'kestrel',
        paintHex: opts?.paintHex ?? 0xc24d12,
        mode: this.mode,
        roomId: this.roomId,
        x: quantizeCoord(playerState.pos.x),
        y: quantizeCoord(playerState.pos.y),
        z: quantizeCoord(playerState.pos.z),
        vx: quantizeVel(playerState.vel.x),
        vz: quantizeVel(playerState.vel.z),
        yaw: quantizeAngle(playerState.yaw),
        steerAngle: quantizeAngle(playerState.steerAngle),
        speedMps: quantizeVel(playerState.speedMps),
        isDrifting: playerState.isDrifting,
        isBraking: playerState.isBraking,
        onFoot: opts?.onFoot,
        ...this.whereabouts(playerState, opts?.out),
        pursuitRole: opts?.pursuitRole,
        lap: opts?.lap,
        splineT: quantizeAngle(opts?.splineT ?? 0),
        ts: Date.now(),
      });
    }

    // Proximity voice: me as the listener facing along the car, every other driver at their car.
    if (this.voice && this.rt) {
      if ((this.nearTimer -= dt) <= 0) {         // the nearest drivers' cameras come first
        this.nearTimer = 1; const p0 = this.me;
        this.voice.setNearest([...this.remotes.values()].map(r => ({ r, q: r.out?.pos ?? r.pos })).sort((a, b) => Math.hypot(a.q.x - p0.x, a.q.z - p0.z) - Math.hypot(b.q.x - p0.x, b.q.z - p0.z)).slice(0, 12).map(n => this.uidOf(n.r)).filter((u): u is string => !!u));
      }
      const p = this.me, facing = opts?.out ? opts.out.yaw : playerState.yaw;   // the person's ears, not the parked car's
      this.voice.setListener({ x: p.x, y: p.y, z: p.z }, { x: Math.sin(facing), y: 0, z: Math.cos(facing) });
      for (const [id, r] of this.remotes) {
        const seat = id.startsWith('seat:') ? Number(id.slice(5)) : NaN;
        const uid = this.rt.players.find(pl => pl.seat === seat)?.uid;
        const q = r.out?.pos ?? r.pos;
        if (uid) this.voice.setPeer(uid, { x: q.x, y: q.y, z: q.z });
      }
    }

    // 2. Dead-reckon & smoothly interpolate remote drivers + prune stale peers (> 6s)
    const now = Date.now();
    const alpha = 1 - Math.exp(-12 * dt);
    for (const [id, r] of this.remotes.entries()) {
      if (now - r.lastSeenMs > 6000) {
        if (r.mesh) r.mesh.parent?.remove(r.mesh);
        this.remotes.delete(id);
        continue;
      }
      if (r.out) {
        const o = r.out, m = o.motion.sample(this.rt ? this.rt.serverNow() : now);
        o.pos.set(m.x, m.y, m.z); o.vel.set(m.vx, 0, m.vz); o.yaw = m.yaw; o.speed = Math.hypot(m.vx, m.vz);
        r.pos.lerp(r.targetPos, alpha);                         // the car settles where it was left
        r.yaw += Math.atan2(Math.sin(r.targetYaw - r.yaw), Math.cos(r.targetYaw - r.yaw)) * alpha;
        r.speedMps = 0; r.steerAngle = 0; r.isBraking = false;
        continue;
      }
      if (r.motion && this.rt) {
        const m = r.motion.sample(this.rt.serverNow());
        r.pos.set(m.x, m.y, m.z);
        r.yaw = m.yaw;
        continue;
      }
      r.targetPos.x += r.vel.x * dt;
      r.targetPos.z += r.vel.z * dt;
      r.pos.lerp(r.targetPos, alpha);
      let dy = r.targetYaw - r.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      r.yaw += dy * alpha;
    }
  }
}
