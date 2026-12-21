/**
 * Kith Party online rooms on Plajah Realtime (game `kith-party`): quick match (two players, rated) or a private room with a 6-letter
 * code (up to four, friendly, stays open for rematches). Everything between players goes through the room's relay:
 *   "C" + JSON  lobby control: who picked which Kith, the host's settings, ping, start
 *   "G" + JSON  rollback packets during a match (net/rollback.ts)
 * The host is the player in the lowest seat; it picks the game and starts each round with a fresh seed. A rated match reports the
 * agreed finishing order to the room, which settles it on the Gamer Network ledger.
 */
import { auth } from '../../../services/firebase';
import { RealtimeClient, type RtEvent, type RtPlayer, type RtStanding } from '../../../services/realtime/client';
import type { KithMatchConfig } from './kithGames';

export interface KithLobbyPlayer { seat: number; name: string; connected: boolean; character: string; me: boolean; ping?: number }
export interface KithLobby {
  status: 'idle' | 'searching' | 'lobby' | 'playing' | 'closed' | 'error';
  message: string;
  code: string;
  rated: boolean;
  mySeat: number;
  hostSeat: number;
  players: KithLobbyPlayer[];
  /** settings the host has chosen (shown to everyone) */
  settings: Partial<KithMatchConfig>;
  result: RtStanding[] | null;
}
export interface KithStart { cfg: KithMatchConfig; seats: number[]; round: number }

const getToken = async (): Promise<string | null> => (auth.currentUser ? auth.currentUser.getIdToken() : null);

export class KithOnline {
  private rt: RealtimeClient | null = null;
  private picks = new Map<number, string>();
  private pings = new Map<number, number>();
  private pingTimer = 0;
  private listeners = new Set<(l: KithLobby) => void>();
  private gameRx: ((d: string) => void) | null = null;
  private round = 0;
  lobby: KithLobby = { status: 'idle', message: '', code: '', rated: false, mySeat: -1, hostSeat: -1, players: [], settings: {}, result: null };
  onStart: ((s: KithStart) => void) | null = null;
  myCharacter = 'rello';

  static signedIn(): boolean { return !!auth.currentUser; }
  subscribe(fn: (l: KithLobby) => void): () => void { this.listeners.add(fn); fn(this.lobby); return () => { this.listeners.delete(fn); }; }
  private emit(patch: Partial<KithLobby>): void { this.lobby = { ...this.lobby, ...patch }; for (const fn of this.listeners) fn(this.lobby); }
  get isHost(): boolean { return this.lobby.mySeat >= 0 && this.lobby.mySeat === this.lobby.hostSeat; }

  private client(): RealtimeClient {
    if (!this.rt) this.rt = new RealtimeClient({ apiBase: '', getToken, game: 'kith-party', binary: false, onEvent: e => this.onEvent(e) });
    return this.rt;
  }
  async quick(): Promise<void> {
    if (!KithOnline.signedIn()) { this.emit({ status: 'error', message: 'Sign in to Plajah to play online.' }); return; }
    this.emit({ status: 'searching', message: 'Looking for another Kith fan…', rated: true, code: '' });
    try { const c = this.client(); const id = await c.quickMatch(); await c.connect(id); }
    catch (e: any) { this.fail(e); }
  }
  async create(): Promise<void> {
    if (!KithOnline.signedIn()) { this.emit({ status: 'error', message: 'Sign in to Plajah to play online.' }); return; }
    this.emit({ status: 'searching', message: 'Opening a room…', rated: false });
    try { const c = this.client(); const r = await c.createPrivate(); this.emit({ code: r.code }); await c.connect(r.matchId); }
    catch (e: any) { this.fail(e); }
  }
  async join(code: string): Promise<void> {
    if (!KithOnline.signedIn()) { this.emit({ status: 'error', message: 'Sign in to Plajah to play online.' }); return; }
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) { this.emit({ status: 'error', message: 'Room codes are 6 letters and numbers.' }); return; }
    this.emit({ status: 'searching', message: 'Joining room ' + clean + '…', rated: false, code: clean });
    try { const c = this.client(); const id = await c.joinCode(clean); await c.connect(id); }
    catch (e: any) { this.fail(e); }
  }
  private fail(e: any): void { this.emit({ status: 'error', message: String(e?.message ?? e ?? 'Could not connect') }); this.leave(false); }
  leave(reset = true): void {
    window.clearInterval(this.pingTimer); this.pingTimer = 0;
    try { this.rt?.leaveQueue?.(); } catch { /* */ }
    this.rt?.leave(); this.rt = null; this.picks.clear(); this.pings.clear(); this.gameRx = null; this.round = 0;
    if (reset) this.emit({ status: 'idle', message: '', code: '', mySeat: -1, hostSeat: -1, players: [], settings: {}, result: null, rated: false });
  }

  /* ---------- relay ---------- */
  private ctl(m: Record<string, unknown>): void { this.rt?.relay('C' + JSON.stringify(m)); }
  sendGame(d: string): void { this.rt?.relay('G' + d); }
  /** The match's rollback engine receives here. */
  setGameReceiver(fn: ((d: string) => void) | null): void { this.gameRx = fn; }
  pick(character: string): void { this.myCharacter = character; this.picks.set(this.lobby.mySeat, character); this.ctl({ k: 'pick', c: character }); this.refreshPlayers(); }
  setSettings(s: Partial<KithMatchConfig>): void { if (!this.isHost) return; this.ctl({ k: 'cfg', s }); this.emit({ settings: s }); }
  /** Host: start a round with these settings. */
  start(s: Partial<KithMatchConfig> & { game: KithMatchConfig['game'] }): void {
    if (!this.isHost) return;
    const seats = this.lobby.players.filter(p => p.connected).map(p => p.seat).sort((a, b) => a - b);
    if (seats.length < 2) return;
    const worst = Math.max(0, ...seats.map(x => this.pings.get(x) ?? 80));
    const delay = Math.max(1, Math.min(4, Math.round(worst / 2 / (1000 / 60)) + 1));
    const used = new Set<string>();
    const characters = seats.map(seat => {
      let c = this.picks.get(seat) ?? 'rello';
      if (used.has(c)) c = ['rello', 'chora', 'moki', 'zippi', 'nori', 'pippa'].find(x => !used.has(x)) ?? c;
      used.add(c); return c;
    });
    const cfg: KithMatchConfig = { ...s, characters, seed: (Math.random() * 2 ** 31) >>> 0, delay } as KithMatchConfig;
    this.round++;
    const msg: KithStart = { cfg, seats, round: this.round };
    this.ctl({ k: 'start', v: msg });
    this.begin(msg);
  }
  private begin(s: KithStart): void {
    this.round = s.round;
    this.rt?.setReady(true);
    this.emit({ status: 'playing', result: null });
    this.onStart?.(s);
  }
  /** After a match: back to the room lobby (private rooms) to pick again. */
  backToLobby(): void { this.emit({ status: this.rt ? 'lobby' : 'idle' }); }
  /** Rated matches: report the finishing order (seat numbers, first place first). The room settles once everyone agrees. */
  report(order: number[]): void { if (this.lobby.rated) this.rt?.sendState({ o: order.join(',') }); }

  /* ---------- room events ---------- */
  private onEvent(e: RtEvent): void {
    const seat = this.rt?.seat ?? -1;
    if (seat >= 0 && seat !== this.lobby.mySeat) { this.emit({ mySeat: seat }); this.picks.set(seat, this.myCharacter); this.ctl({ k: 'pick', c: this.myCharacter }); }
    switch (e.type) {
      case 'lobby': {
        this.lastPlayers = e.players;
        if (this.lobby.status === 'searching') this.emit({ status: 'lobby', message: '' });
        this.ctl({ k: 'pick', c: this.myCharacter });
        if (!this.pingTimer) this.pingTimer = window.setInterval(() => this.ctl({ k: 'p', t: performance.now(), s: this.lobby.mySeat }), 1000);
        this.refreshPlayers();
        /* quick match: the host starts as soon as both are here */
        if (this.lobby.rated && this.isHost && this.lobby.status === 'lobby' && e.players.filter(p => p.connected).length >= 2 && this.round === 0) {
          window.setTimeout(() => { if (this.round === 0 && this.lobby.status === 'lobby') this.start({ game: 'circuit', course: 'crestfall-gardens' }); }, 2500);
        }
        return;
      }
      case 'relay': {
        const tag = e.d.charAt(0), body = e.d.slice(1);
        if (tag === 'G') { this.gameRx?.(body); return; }
        if (tag !== 'C') return;
        let m: any; try { m = JSON.parse(body); } catch { return; }
        if (m.k === 'pick' && typeof m.c === 'string') { this.picks.set(e.from, m.c.slice(0, 24)); this.refreshPlayers(); }
        else if (m.k === 'cfg' && e.from === this.lobby.hostSeat) this.emit({ settings: m.s ?? {} });
        else if (m.k === 'start' && e.from === this.lobby.hostSeat && m.v?.cfg) this.begin(m.v as KithStart);
        else if (m.k === 'p') this.ctl({ k: 'q', t: m.t, to: m.s, s: this.lobby.mySeat });
        else if (m.k === 'q' && m.to === this.lobby.mySeat) { this.pings.set(e.from, Math.round(performance.now() - m.t)); this.refreshPlayers(); }
        return;
      }
      case 'left': this.refreshPlayers(); return;
      case 'result': this.emit({ result: e.standings }); return;
      case 'error': this.emit({ status: 'error', message: e.message }); return;
      case 'phase': if (e.phase === 'closed') this.emit({ status: 'closed', message: 'The room has closed.' }); return;
      default: return;
    }
  }
  private lastPlayers: RtPlayer[] = [];
  private refreshPlayers(): void {
    const list = this.lastPlayers.map(p => ({ seat: p.seat, name: p.name, connected: p.connected, character: this.picks.get(p.seat) ?? 'rello', me: p.seat === this.lobby.mySeat, ping: this.pings.get(p.seat) }));
    const here = list.filter(p => p.connected).map(p => p.seat);
    this.emit({ players: list, hostSeat: here.length ? Math.min(...here) : -1 });
  }
}

export const kithOnline = new KithOnline();
