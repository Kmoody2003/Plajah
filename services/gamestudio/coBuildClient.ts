// services/gamestudio/coBuildClient.ts
//
// High-level Wave 1 multiplayer co-building client wrapping RealtimeClient ('studio-vibe').
//   - Host creates a private co-build room -> 6-char invite code + shareable URL (?vibeCode=XXXXXX)
//   - Deduplicates locally echoed ops via clientOpId
//   - Applies incoming remote snapshots & ops to the Studio project and relays peer avatar transforms
//   - Derives a deterministic LiveTalk / LiveKit voice room ID so party/proximity comms attach automatically

import {
  RealtimeClient,
  type RtCoBuildRole,
  type RtEvent,
  type RtPlayer,
  type RtStudioOpEnvelope,
} from '../realtime/client';
import { STUDIO_VIBE } from '../realtime/games';
import type { Op } from './ops';
import type { PeerAvatarState } from './runtime';
import type { GameProject } from './schema';
import { validateProject } from './validate';

export interface CoBuildSnapshot {
  connected: boolean;
  connecting: boolean;
  matchId: string;
  code: string;
  role: RtCoBuildRole;
  seat: number;
  seq: number;
  players: RtPlayer[];
  voiceRoomId: string;
  lastError: string | null;
}

export interface StudioCoBuildCallbacks {
  onSnapshot?: (project: GameProject, ops: RtStudioOpEnvelope[], seq: number) => void;
  onRemoteOp?: (op: Op, entry: RtStudioOpEnvelope) => void;
  onPeerStates?: (peers: PeerAvatarState[]) => void;
  onStateChange?: (state: CoBuildSnapshot) => void;
  onNotice?: (message: string) => void;
}

export function buildVibeInviteUrl(code: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'https://plajah.com/');
  const u = new URL(base);
  u.searchParams.set('vibeCode', code.toUpperCase());
  return u.toString();
}

export function coBuildVoiceRoomId(matchId: string): string {
  return matchId ? `plajah-studio-vibe-${matchId}` : '';
}

export class StudioCoBuildClient {
  private rt: RealtimeClient | null = null;
  private pendingClientOpIds = new Set<string>();
  private opCounter = 0;
  private state: CoBuildSnapshot = {
    connected: false,
    connecting: false,
    matchId: '',
    code: '',
    role: 'host',
    seat: -1,
    seq: 0,
    players: [],
    voiceRoomId: '',
    lastError: null,
  };
  private initialProjectToPush: GameProject | null = null;

  constructor(
    private opts: {
      apiBase?: string;
      getToken: () => Promise<string | null>;
      WebSocketImpl?: typeof WebSocket;
    },
    private cb: StudioCoBuildCallbacks = {},
  ) {}

  get snapshot(): CoBuildSnapshot {
    return { ...this.state, players: [...this.state.players] };
  }

  private emitState(patch: Partial<CoBuildSnapshot>): void {
    this.state = { ...this.state, ...patch };
    this.cb.onStateChange?.(this.snapshot);
  }

  private createRt(): RealtimeClient {
    return new RealtimeClient({
      apiBase: this.opts.apiBase ?? '',
      getToken: this.opts.getToken,
      game: STUDIO_VIBE,
      WebSocketImpl: this.opts.WebSocketImpl,
      onEvent: (e) => this.handleEvent(e),
    });
  }

  /** Host a new live co-build room and push the current GameProject as its base snapshot. */
  async hostRoom(project: GameProject, defaultRole: 'builder' | 'player' = 'builder'): Promise<{ matchId: string; code: string; inviteUrl: string }> {
    this.disconnect();
    this.initialProjectToPush = project;
    this.rt = this.createRt();
    this.emitState({ connecting: true, lastError: null, role: 'host' });
    try {
      const { matchId, code } = await this.rt.createPrivate({ defaultRole, projectName: project.name.slice(0, 48) });
      this.emitState({ matchId, code, voiceRoomId: coBuildVoiceRoomId(matchId) });
      await this.rt.connect(matchId);
      return { matchId, code, inviteUrl: buildVibeInviteUrl(code) };
    } catch (e: any) {
      this.emitState({ connecting: false, connected: false, lastError: String(e?.message || e) });
      throw e;
    }
  }

  /** Join an existing co-build room by 6-char invite code. */
  async joinByCode(code: string): Promise<{ matchId: string }> {
    const clean = code.trim().toUpperCase();
    if (!clean) throw new Error('Enter a room code to join.');
    this.disconnect();
    this.initialProjectToPush = null;
    this.rt = this.createRt();
    this.emitState({ connecting: true, lastError: null, code: clean });
    try {
      const matchId = await this.rt.joinCode(clean);
      this.emitState({ matchId, code: clean, voiceRoomId: coBuildVoiceRoomId(matchId) });
      await this.rt.connect(matchId);
      return { matchId };
    } catch (e: any) {
      this.emitState({ connecting: false, connected: false, lastError: String(e?.message || e) });
      throw e;
    }
  }

  /** Broadcast a local undoable Op to all connected co-builders & players. */
  broadcastOp(op: Op): string | null {
    if (!this.rt || !this.state.connected) return null;
    if (this.state.role !== 'host' && this.state.role !== 'builder') return null;
    const clientOpId = `op_${this.state.seat}_${Date.now().toString(36)}_${(++this.opCounter).toString(36)}`;
    this.pendingClientOpIds.add(clientOpId);
    if (this.pendingClientOpIds.size > 200) {
      const first = this.pendingClientOpIds.values().next().value;
      if (first) this.pendingClientOpIds.delete(first);
    }
    this.rt.sendStudioOp(op, clientOpId);
    return clientOpId;
  }

  /** Host-only: compact/replace the room's base snapshot (e.g., after Reset or Project Open). */
  pushSnapshot(project: GameProject): void {
    if (!this.rt || !this.state.connected || this.state.role !== 'host') return;
    this.rt.sendStudioInit(project);
  }

  /** Host-only: promote or demote a peer between 'builder' and 'player'. */
  setPeerRole(seat: number, role: 'builder' | 'player'): void {
    if (!this.rt || !this.state.connected || this.state.role !== 'host') return;
    this.rt.setStudioRole(seat, role);
  }

  /** Stream local player / builder cursor coordinates at <=20 Hz. */
  sendAvatarState(pos: [number, number, number], yaw: number, action?: string): void {
    if (!this.rt || !this.state.connected) return;
    this.rt.sendState({
      x: pos[0],
      y: pos[1],
      z: pos[2],
      yaw,
      ...(action ? { action: action.slice(0, 24) } : {}),
    });
  }

  disconnect(): void {
    if (this.rt) {
      this.rt.leave();
      this.rt = null;
    }
    this.pendingClientOpIds.clear();
    this.initialProjectToPush = null;
    this.emitState({
      connected: false,
      connecting: false,
      matchId: '',
      code: '',
      seat: -1,
      seq: 0,
      players: [],
      voiceRoomId: '',
    });
  }

  private handleEvent(e: RtEvent): void {
    switch (e.type) {
      case 'phase':
        if (e.phase === 'running' || e.phase === 'lobby') {
          this.emitState({
            connected: true,
            connecting: false,
            seat: this.rt?.seat ?? this.state.seat,
            players: this.rt?.players ?? this.state.players,
          });
        } else if (e.phase === 'closed' || e.phase === 'idle') {
          this.emitState({ connected: false, connecting: false });
        }
        return;
      case 'lobby': {
        const me = e.players.find(p => p.seat === this.rt?.seat);
        this.emitState({
          players: e.players,
          seat: this.rt?.seat ?? this.state.seat,
          ...(me?.role ? { role: me.role } : {}),
        });
        return;
      }
      case 'studioSnap': {
        this.emitState({ seq: e.seq, role: e.role, connected: true, connecting: false });
        if (e.project === null && e.role === 'host' && this.initialProjectToPush) {
          this.rt?.sendStudioInit(this.initialProjectToPush);
          this.initialProjectToPush = null;
          return;
        }
        if (e.project && validateProject(e.project).ok) {
          this.cb.onSnapshot?.(e.project as GameProject, e.ops, e.seq);
        }
        return;
      }
      case 'studioOp': {
        this.emitState({ seq: Math.max(this.state.seq, e.entry.seq) });
        if (e.entry.clientOpId && this.pendingClientOpIds.has(e.entry.clientOpId)) {
          this.pendingClientOpIds.delete(e.entry.clientOpId);
          return;
        }
        this.cb.onRemoteOp?.(e.entry.op as Op, e.entry);
        return;
      }
      case 'studioRole':
        if (e.seat === this.state.seat) {
          this.emitState({ role: e.role });
          this.cb.onNotice?.(e.role === 'builder' ? 'Host granted you Co-Builder access.' : 'You are now in Player mode.');
        }
        return;
      case 'studioDenied':
        this.emitState({ lastError: e.reason });
        this.cb.onNotice?.(e.reason);
        return;
      case 'states': {
        const peers: PeerAvatarState[] = e.states.map((st) => {
          const pl = this.state.players.find(p => p.seat === st.seat);
          return {
            seat: st.seat,
            uid: pl?.uid ?? `seat_${st.seat}`,
            name: pl?.name ?? `Player ${st.seat + 1}`,
            role: pl?.role ?? 'player',
            pos: [Number(st.x ?? 0), Number(st.y ?? 0), Number(st.z ?? 0)],
            yaw: Number(st.yaw ?? 0),
            ...(typeof st.action === 'string' ? { action: st.action } : {}),
          };
        });
        this.cb.onPeerStates?.(peers);
        return;
      }
      case 'error':
        this.emitState({ lastError: e.message });
        this.cb.onNotice?.(e.message);
        return;
    }
  }
}
