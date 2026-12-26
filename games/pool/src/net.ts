// Pool against another person. The match lives on Plajah's game server (/api/gamer): it plays every shot itself, so what it says is what happened. This file
// sends moves, asks for news, and keeps a live link so each player sees the other's cue. Without that link a match still works; you just see only the shots.
import type { MatchDoc } from '../../../services/gamerNet/match';
import type { PoolGame, PoolMove, Seat } from '../../../services/gamerNet/games/pool';
import { GRACE_MS, POOL_IDS, TURN_MS, type OnlinePool, type PoolOptions } from '../../../services/gamerNet/games/poolOnline';
import type { SyncedStyle } from '../../../services/gamerNet/cosmetics/sync';
import { RealtimeClient, type RtEvent } from '../../../services/realtime/client';

const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname), AS = new URLSearchParams(location.search).get('as');
let token: { v: string; at: number } | null = null, asking: Promise<string | null> | null = null;
/** The page the game sits in hands over who is playing (components/games/IframeGameFrame.tsx); on a local lab ?as=<name> does. */
export function whoAmI(): Promise<string | null> {
  if (LOCAL && AS) return Promise.resolve(`tok-${AS}`); if (token && Date.now() - token.at < 5 * 60_000) return Promise.resolve(token.v); if (window.parent === window) return Promise.resolve(null);
  return (asking ??= new Promise<string | null>((done) => {
    const end = (v: string | null): void => { removeEventListener('message', on); clearTimeout(timer); asking = null; token = v ? { v, at: Date.now() } : null; done(v); };
    const on = (e: MessageEvent): void => { if (e.origin !== location.origin || e.source !== window.parent) return; const d = e.data as { type?: string; token?: string | null } | null; if (d?.type === 'plajah.gamerToken') end(typeof d.token === 'string' ? d.token : null); };
    const timer = setTimeout(() => end(null), 3000); addEventListener('message', on); window.parent.postMessage({ type: 'plajah.gamerToken.request' }, location.origin);
  }));
}
export type Reply<T> = ({ ok: true } & T) | { ok: false; error: string; http: number };
async function call<T>(method: string, path: string, body?: object): Promise<Reply<T>> {
  try {
    const who = await whoAmI(), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 9000), r = await fetch(`/api/gamer${path}`, { method, signal: stop.signal, headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${who}` } : {}) }, body: body && JSON.stringify(body) }).finally(() => clearTimeout(timer));
    if (r.status === 401) token = null; const j = await r.json().catch(() => null); if (!j) return { ok: false, error: 'The game server is not answering.', http: r.ok ? 503 : r.status }; return r.ok ? { ok: true, ...j } : { ok: false, error: j.error || 'That did not work.', http: r.status };
  } catch { return { ok: false, error: 'No connection.', http: 0 }; }
}
export interface View { match: MatchDoc; you: number; serverNow: number }
export interface Stats { rating: number; wins: number; losses: number }
export interface Cup { id: string; name: string; status: string; startsAt: number; players: number; maxPlayers: number; round: number; rounds: number }
export interface MyCup { status: string; registered: boolean; matchId: string; result: string; bye: boolean; place: number; opponent: { name: string } | null }
const id = encodeURIComponent;
export const server = {
  me: () => call<{ profile: { uid: string; name: string; games: Record<string, Stats> } }>('GET', '/me'),
  style: () => call<{ style: SyncedStyle }>('GET', '/parlor'), keepStyle: (style: SyncedStyle) => call<{ style: SyncedStyle }>('PUT', '/parlor', { style }),
  queue: (g: PoolGame) => call<{ status: string; matchId?: string }>('POST', '/queue', { game: POOL_IDS[g] }), poll: (g: PoolGame) => call<{ status: string; matchId?: string }>('GET', `/queue?game=${POOL_IDS[g]}`), unqueue: (g: PoolGame) => call<{ status: string; matchId?: string }>('DELETE', `/queue?game=${POOL_IDS[g]}`),
  invite: (g: PoolGame, options: PoolOptions) => call<{ matchId: string; code: string }>('POST', '/private', { game: POOL_IDS[g], options }), join: (code: string, auto = false) => call<{ matchId: string; game: string; code?: string; fresh?: boolean; host?: boolean; hostName?: string }>('POST', '/join', { code, auto }),
  match: (m: string) => call<View>('GET', `/match/${id(m)}`), move: (m: string, move: PoolMove, v: number) => call<View>('POST', `/match/${id(m)}/move`, { move, v }), resign: (m: string) => call<View>('POST', `/match/${id(m)}/resign`, {}), rematch: (m: string) => call<View>('POST', `/match/${id(m)}/rematch`, {}),
  cups: (g: PoolGame) => call<{ tourneys: Cup[] }>('GET', `/tourney?game=${POOL_IDS[g]}`), myCup: (c: string) => call<MyCup>('GET', `/tourney/${id(c)}/me`), enter: (c: string, inn: boolean) => call<object>('POST', `/tourney/${id(c)}/${inn ? 'register' : 'unregister'}`, {}),
};
/** Names come from other people: plain text only, short enough for the score bar. */
export const plain = (s: unknown): string => String(s ?? '').replace(/[<>&"'`\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 16) || 'Player';

/** What the other player is doing with the cue. Whole numbers: a is the aim in millionths of a turn-radian, x and y the cue ball in thousandths of a millimetre. */
export interface CueNews { n: number; a: number; s: number; t: number; r: number; p: number; x: number; y: number; h: number; c: number }
export const WORDS = ['Good luck', 'Nice shot', 'Unlucky', 'Well played', 'Thanks', 'One moment'] as const;
export interface NetHooks { /** Something changed on the server, or a move of ours was answered. */ news(): void; /** Who is there, or whether we are. */ link(): void; word(i: number): void }

const KEPT = 'plajah.pool.online';
export const keptMatch = (): string | null => { try { return localStorage.getItem(KEPT); } catch { return null; } };
const keep = (v: string | null): void => { try { if (v) localStorage.setItem(KEPT, v); else localStorage.removeItem(KEPT); } catch { /* private window */ } };

export class NetMatch {
  o: OnlinePool; readonly me: Seat; readonly names: [string, string]; readonly photos: [string, string]; readonly rated: boolean; readonly id: string;
  /** Moves this screen has shown, ours included. */ shown = 0; sending = false; offline = false; /** Null: no live link, so we cannot know. */ foeHere: boolean | null = null; foeLook: string | null = null; cue: CueNews | null = null; cueAt = 0;
  private hooks: NetHooks = { news: () => 0, link: () => 0, word: () => 0 }; private skew = 0; private timer = 0; private busy = false; private closed = false; private rt: RealtimeClient | null = null; private rtWait = 0; private quietSince = Date.now(); private lastWord = 0;
  constructor(public view: View, private look: string) {
    const m = view.match; this.id = m.id; this.me = view.you as Seat; this.rated = m.rated; this.names = [plain(m.cards[0]?.name), plain(m.cards[1]?.name)]; if (this.names[0] === this.names[1]) this.names[1 - this.me] = `${this.names[1 - this.me].slice(0, 12)} (2)`;
    this.photos = [0, 1].map((i) => { const u = m.cards[i]?.photo ?? ''; return /^https:\/\/[^\s"'<>()]+$/.test(u) ? u : ''; }) as [string, string]; this.o = JSON.parse(m.state) as OnlinePool; this.skew = view.serverNow - Date.now(); this.whole = !this.o.n; keep(m.status === 'active' ? m.id : null);
  }
  /** Begin listening. */
  open(hooks: NetHooks): void { this.hooks = hooks; this.loop(0); if (this.view.match.status === 'active') void this.link(); }
  close(): void { this.closed = true; clearTimeout(this.timer); clearTimeout(this.rtWait); this.rt?.leave(); this.rt = null; }
  get active(): boolean { return this.view.match.status === 'active'; }
  get tourney(): boolean { return !!this.view.match.tourneyId; }
  get live(): boolean { return this.rt?.phase === 'running'; }
  /** Is our move wanted, and is there still time? */
  get canPlay(): boolean { return this.active && !this.sending && this.shown === this.o.n && this.left > 0; }
  /** Milliseconds on the clock of whoever is up. It holds at a full turn until the balls have stopped. */
  get left(): number { return Math.max(0, Math.min(TURN_MS, this.view.match.moveDeadline - GRACE_MS - (Date.now() + this.skew))); }

  private take(v: View): void {
    const was = this.view.match, m = v.match; if (this.closed || m.v < was.v) return; this.skew = v.serverNow - Date.now(); this.quietSince = Date.now(); const changed = m.v !== was.v || m.nextMatchId !== was.nextMatchId || (m.rematchVotes?.length ?? 0) !== (was.rematchVotes?.length ?? 0); this.view = v;
    if (m.v !== was.v) { this.o = JSON.parse(m.state) as OnlinePool; this.past.set(this.o.n, this.o); for (const n of this.past.keys()) if (n < this.o.n - 4) this.past.delete(n); } if (m.status !== 'active' && keptMatch() === this.id) keep(null); if (changed) this.hooks.news();
  }
  private seen(ok: boolean): void { const off = !ok; if (off !== this.offline) { this.offline = off; this.hooks.link(); } }
  private past = new Map<number, OnlinePool>(); /** Did this screen see the match from its first shot? */ whole = false;
  /** What to show next: the very next move if we have it, so a quick player's shots are all seen, or else how things stand now. */
  next(): OnlinePool { return (this.o.n - this.shown <= 4 && this.past.get(this.shown + 1)) || this.o; }
  /** Ask now: the other player says something has happened, or our clock has run out. */
  ask(): void { clearTimeout(this.timer); this.loop(0); }
  private loop(ms: number): void {
    clearTimeout(this.timer); if (this.closed) return; this.timer = window.setTimeout(async () => {
      if (!this.busy && !this.sending) { this.busy = true; const r = await server.match(this.id); this.busy = false; if (this.closed) return; this.seen(r.ok || r.http !== 0); if (r.ok && !this.sending) this.take(r); }
      // the live link tells us the moment they shoot; without it, ask more often
      const mine = this.o.s.turn === this.me; if (!this.active && Date.now() - this.quietSince > 5 * 60_000) return; this.loop(!this.active ? 2000 : mine ? 4000 : this.live && this.foeHere ? 2500 : 1000);
    }, ms);
  }
  /** Send our move until the server has answered. A shot can never count twice: it is tied to the table it was played from. */
  async send(move: PoolMove): Promise<void> {
    const { v } = this.view.match, n = this.o.n; this.sending = true; this.shown = n + 1;
    for (;;) {
      if (this.closed) return; let r = await server.move(this.id, move, v); if (!r.ok) { this.seen(r.http !== 0); if (r.http === 0 || r.http >= 500 || r.http === 401) { await new Promise((k) => setTimeout(k, 1200)); } r = await server.match(this.id); }
      if (r.ok) { this.seen(true); if (r.match.v !== v || r.match.status !== 'active') { this.sending = false; this.take(r); break; } if (this.refusals++ > 6) { this.sending = false; this.refusals = 0; break; } }
    }
    this.refusals = 0; this.nudge(); this.hooks.news();
  }
  private refusals = 0;
  async resign(): Promise<void> { const r = await server.resign(this.id); if (r.ok) { this.take(r); this.nudge(); } keep(null); }
  async rematch(): Promise<boolean> { const r = await server.rematch(this.id); if (r.ok) { this.take(r); this.nudge(); this.hooks.news(); } return r.ok; }

  // ── the live link: the cue, a nudge when a move is in, a few set phrases ──
  private async link(): Promise<void> {
    if (this.closed || !this.active || this.rt) return; const rt = new RealtimeClient({ apiBase: '', getToken: whoAmI, game: 'pool-table', binary: false, onEvent: (e) => { if (this.rt === rt) this.heard(e); } }); this.rt = rt;
    try { await rt.connectTable(this.id); } catch { this.again(rt); }
  }
  private again(rt: RealtimeClient): void { if (this.rt !== rt) return; this.rt = null; this.foeHere = null; this.cue = null; rt.leave(); this.hooks.link(); if (!this.closed && this.active) this.rtWait = window.setTimeout(() => void this.link(), 8000); }
  private heard(e: RtEvent): void {
    if (e.type === 'phase') { if (e.phase === 'closed') { this.again(this.rt!); return; } this.hooks.link(); if (e.phase === 'running') this.greet(); }
    else if (e.type === 'lobby') { const p = e.players.find((q) => q.seat !== this.me), was = this.foeHere; this.foeHere = p ? p.connected : false; if (was !== this.foeHere) { this.hooks.link(); if (this.foeHere) this.greet(); } }
    else if (e.type === 'states') { const c = e.states.find((q) => q.seat !== this.me) as unknown as CueNews | undefined; if (c && ['n', 'a', 's', 't', 'r', 'p', 'x', 'y', 'h', 'c'].every((k) => typeof c[k as keyof CueNews] === 'number')) { this.cue = c; this.cueAt = performance.now(); } }
    else if (e.type === 'relay') { let m: { k?: string; i?: number; look?: string }; try { m = JSON.parse(e.d); } catch { return; } if (m.k === 'go') this.ask(); else if (m.k === 'hi' && typeof m.look === 'string' && /^[a-z]{2,12}$/.test(m.look)) { if (this.foeLook !== m.look) { this.foeLook = m.look; this.hooks.link(); } } else if (m.k === 'say' && Number.isInteger(m.i) && m.i! >= 0 && m.i! < WORDS.length && Date.now() - this.lastWord > 1200) { this.lastWord = Date.now(); this.hooks.word(m.i!); } }
  }
  private greet(): void { this.rt?.relay(JSON.stringify({ k: 'hi', look: this.look })); }
  private nudge(): void { this.rt?.relay('{"k":"go"}'); }
  say(i: number): void { this.rt?.relay(JSON.stringify({ k: 'say', i })); }
  private sent = ''; private sentAt = 0;
  /** Our cue, a dozen times a second while it moves. */
  show(c: CueNews): void { if (!this.live) return; const now = performance.now(); if (now - this.sentAt < 80) return; const key = JSON.stringify(c); if (key === this.sent && now - this.sentAt < 2000) return; this.sent = key; this.sentAt = now; this.rt!.sendState({ ...c }); }
}

/** Waiting for someone: in the ranked queue, or for a friend to open the link. You can practise meanwhile. */
export class Wait {
  readonly since = Date.now(); private timer = 0; private over = false; error = '';
  constructor(readonly kind: 'queue' | 'friend', readonly game: PoolGame, readonly code: string, private matchId: string, private found: (v: View) => void, private lost: (why: string) => void) { this.loop(); }
  private loop(): void {
    this.timer = window.setTimeout(async () => {
      if (this.over) return; if (this.kind === 'queue') { const r = await server.poll(this.game); if (this.over) return; this.error = r.ok ? '' : r.error; if (r.ok && r.status === 'matched' && r.matchId) this.matchId = r.matchId; else if (r.ok && (r.status === 'idle')) { this.over = true; this.lost('You left the queue.'); return; } }
      if (this.matchId) { const r = await server.match(this.matchId); if (this.over) return; this.error = r.ok ? '' : r.error; if (r.ok && r.match.status === 'active') { this.over = true; this.found(r); return; } if (r.ok && r.match.status === 'done') { this.over = true; this.lost('That table has closed.'); return; } }
      this.loop();
    }, 1500);
  }
  get seconds(): number { return Math.floor((Date.now() - this.since) / 1000); }
  /** Stop. If the other player arrived at that very moment, the match is on. */
  async stop(): Promise<void> { if (this.over) return; this.over = true; clearTimeout(this.timer); if (this.kind === 'queue') { const r = await server.unqueue(this.game); if (r.ok && r.status === 'matched' && r.matchId) { const v = await server.match(r.matchId); if (v.ok) this.found(v); } } else if (this.matchId) { const v = await server.match(this.matchId); if (v.ok && v.match.status === 'active') this.found(v); else await server.resign(this.matchId); } }
}
