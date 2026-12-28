// controlRoom — what the control room knows and says about a channel on the Plajah playout server.
//
// The server (rust/plajah-playout, link.rs) is the truth: it works out every rundown and every "what if". This file
// talks to it, groups its list the way a person thinks of it (programmes, not segments), decides what needs a
// person, and puts all of it in plain words.

/** coming: its file is still in storage and will be brought in. stored: the same for a film in the library. */
export type Check = 'ok' | 'waiting' | 'missing' | 'broken' | 'short' | 'coming' | 'stored';
/** What the server's file mover is doing (rust/plajah-playout, mover.rs). Times are UTC ms, sizes bytes. */
export interface Fetching { id: string; title?: string | null; airs: number | null; size?: number | null; ready: number; why?: string | null }
export interface Files {
  at: number; broken?: string; disk: { used: number; limit: number; free: number; files: number }; rate: number;
  moving: (Fetching & { done: number; size: number }) | null; queue: Fetching[]; no_room: Fetching[];
  clear: Array<{ id: string; title?: string | null; size?: number | null; why: string; now: boolean }>; clearing: boolean; hold: string | null; ahead_hours: number; keep_hours: number;
}
/** The live feed: two encoders in step, and everywhere it goes. A key is only ever told as set or not. */
export interface Place { id: string; name: string; kind: 'plajah' | 'address'; url: string; key: boolean; on: boolean; check?: string | null; state?: 'connecting' | 'on' | 'waiting' | 'off' | null; why?: string | null; since?: number | null; kbps?: number | null; seen?: boolean | null; tries?: number | null }
export interface Feed { on: boolean; height: number; fps: number; kbps: number; spare: boolean; /** Working or not. */ encoders: boolean[]; blank: boolean; behind_ms: number; to: Place[];
  /** How loud everything is played (LKFS), or null: as it comes. `level`: how loud it has been this hour. */
  loud?: number | null; level?: number | null; captions?: boolean; sizes?: Array<[number, number]>; computer?: string; pack?: Pack | null; pair?: Pair | null }
/** The channel in short pieces, the way TV platforms fetch it. */
export interface Pack { on: boolean; to: string; public: string; key: boolean; now?: { at: number; held?: boolean; ok?: boolean; why?: string; since?: number; pieces?: number; away?: boolean; waiting?: number; break?: string | null; guide?: boolean; sizes?: Array<{ height: number; kbps: number; peak: number; gaps: number }> } | null }
/** Two computers with the same channel. */
export interface Pair { on: boolean; spare: boolean; with: string; key: boolean; now?: { at: number; on: boolean; other: boolean; good?: boolean | null; ready?: boolean; why?: string } | null }
export interface FeedChange { on?: boolean; spare?: boolean; height?: number; fps?: number; kbps?: number; remove?: string; place?: { id?: string; name?: string; kind?: 'plajah' | 'address'; url?: string; key?: string; check?: string; on?: boolean }; loud?: number | null; captions?: boolean; sizes?: Array<[number, number]>; pack?: { on?: boolean; to?: string; public?: string; key?: string }; pair?: { on?: boolean; spare?: boolean; with?: string; key?: string } | null; hand?: boolean; by?: string }
export interface Entry {
  key: string; since: number | null; from: number | null; to: number | null; late: number;
  id?: string; title?: string; start?: number; check?: Check; short?: number; thumb?: string | null;
  extra?: boolean; held?: boolean; why?: string; planned?: string;
}
export interface Player { up: boolean; ready: boolean; good: boolean; beat: number; heals: number }
export interface LogLine { utc_ms: number; by: string; ev: string; [k: string]: any }
export interface State { bell?: import('./watchClient').BellState | null;
  now: number; name: string; rev: number; hz: number; showing: 'item' | 'filler' | 'slate' | 'changing'; front: number;
  players: [Player, Player]; watchdog: boolean; restarts: number; sound: boolean; peak: number; list: Entry[];
  edits: Array<{ id: string; at: number; do: string; until?: number | null }>; undo: { do: string; title: string; at: number } | null;
  settled: boolean; filler: Check | 'none'; broken: string | null; ends: number | null; log: LogLine[]; files?: Files | null; screen?: boolean; feed?: Feed | null;
}
export interface MediaItem { id: string; title: string; seconds: number | null; check: Check; thumb: string | null }
export interface Effect {
  do: string; title: string; rev: number; at: number; then: Entry | null; next: Entry | null; late: number; early: number; back: number | null;
  gone: Array<{ id: string; title: string }>; filler: Array<{ since: number | null; to: number | null; held: boolean }>;
}
export interface Command { do: 'go' | 'insert' | 'drop' | 'hold' | 'release' | 'rejoin' | 'undo'; to?: string; media?: string[]; after?: string; now?: boolean; ids?: string[]; rev?: number; by?: string }

export class Desk {
  constructor(private url: string, private key: string) {}
  private async ask(path: string, body?: unknown, wait = 5000): Promise<Response> {
    const r = await fetch(this.url + path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(wait), cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `The playout server answered ${r.status}.`);
    return r;
  }
  /** Alerts on phones: on with a key from Plajah, or off. */
  bell = async (v: { on: false } | { url: string; owner: string; key: string }): Promise<void> => { await this.ask('/bell', v, 45_000); };
  state = async (): Promise<State> => (await this.ask('/state')).json();
  media = async (): Promise<MediaItem[]> => (await this.ask('/media')).json();
  /** What it would do. Nothing is changed. */
  tryOut = async (c: Command): Promise<Effect> => (await this.ask('/do', { ...c, dry: true })).json();
  run = async (c: Command): Promise<Effect> => (await this.ask('/do', c)).json();
  /** Bring these in from storage now, whether or not they are in the schedule. */
  fetch = async (media: string[]): Promise<void> => { await this.ask('/fetch', { do: 'fetch', media }); };
  /** Change the live feed or one of the places it goes. */
  feed = async (c: FeedChange): Promise<void> => { await this.ask('/feed', c); };
  /** 480 x 270 pixels of what is really going out, or null while there is none. */
  async picture(): Promise<Uint8ClampedArray<ArrayBuffer> | null> { const r = await this.ask('/picture'); return r.status === 200 ? new Uint8ClampedArray(await r.arrayBuffer()) : null; }
  /** The log of one UTC day, line by line; nothing was written: no lines. */
  async asrun(day: string): Promise<string[]> { const r = await this.ask(`/asrun/${day}`); if (r.status !== 200) throw new Error('The playout server could not give out its log.'); return (await r.text()).split('\n').filter(Boolean); }
  private thumbs = new Map<string, Promise<string>>();
  thumb(id: string): Promise<string> {
    let p = this.thumbs.get(id);
    if (!p) { p = this.ask(`/thumb/${id}`).then((r) => r.blob()).then((b) => URL.createObjectURL(b)); p.catch(() => this.thumbs.delete(id)); this.thumbs.set(id, p); }
    return p;
  }
}

// ---- words
export const clock = (ms: number | null, seconds = false) => (ms == null ? '' : new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }));
/** 1:02:07 or 4:09. For counting down. */
export function count(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}
/** "2 h 15 min", "40 min", "25 s". For reading. */
export function span(ms: number): string {
  const s = Math.round(ms / 1000); if (s < 90) return `${s} s`;
  const m = Math.round(s / 60); if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

/** "6.6 GB", "340 MB". */
export const gb = (n?: number | null) => (n == null ? '' : n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

// ---- programmes
export interface Programme { key: string; title: string; since: number; to: number; parts: Entry[]; kind: 'programme' | 'hole' | 'break' | 'held'; late: number; extra: boolean; thumb: string | null; trouble: Entry | null; waiting: boolean; /** Its file is still in storage. */ coming?: boolean }
const END = Number.MAX_SAFE_INTEGER;
/** Segments of one film with its breaks between them are one programme. A break on its own is just a break. */
export function programmes(list: Entry[]): Programme[] {
  const out: Programme[] = [];
  const bad = (e: Entry) => e.check === 'missing' || e.check === 'broken' || e.check === 'short';
  for (let i = 0; i < list.length; i++) {
    const e = list[i]; const since = e.since ?? 0, to = e.to ?? END; const last = out[out.length - 1];
    if (!e.id) {
      const small = !e.held && (e.why === 'break' || to - since < 5000); const next = list[i + 1];
      if (small && last?.kind === 'programme' && next?.id && next.title === last.title && !!next.extra === last.extra) { last.parts.push(e); last.to = to; continue; }
      out.push({ key: e.key, title: e.held ? 'Held' : small ? 'Break' : e.planned || 'Nothing planned', since, to, parts: [e], kind: e.held ? 'held' : small ? 'break' : 'hole', late: 0, extra: false, thumb: null, trouble: null, waiting: false });
      continue;
    }
    if (last?.kind === 'programme' && last.title === e.title && last.extra === !!e.extra) {
      last.parts.push(e); last.to = to; last.trouble ??= bad(e) ? e : null; last.waiting ||= e.check === 'waiting'; last.coming ||= e.check === 'coming'; last.thumb ??= e.thumb ?? null; continue;
    }
    out.push({ key: e.key, title: e.title || 'Untitled', since, to, parts: [e], kind: 'programme', late: e.late, extra: !!e.extra, thumb: e.thumb ?? null, trouble: bad(e) ? e : null, waiting: e.check === 'waiting', coming: e.check === 'coming' });
  }
  return out;
}
export const firstId = (p: Programme) => p.parts.find((e) => e.id)?.id;
export const lastId = (p: Programme) => [...p.parts].reverse().find((e) => e.id)?.id;

// ---- what needs a person
export interface Need { key: string; level: 'now' | 'act' | 'watch'; due: number | null; title: string; text: string; /** The hole or programme it is about. */ about?: Programme; fix?: 'fill' | 'release' | 'replace' }
const WHY: Record<string, string> = { 'no file': 'has no file on the playout disk', 'file too short': 'has a file that ends early', live: 'is a live feed, which this server cannot carry yet', 'off air': 'is empty in the schedule', 'held film': 'is held back, so the live feed cannot carry it', 'members only': 'is for members only, so the live feed cannot carry it' };
export function needs(s: State, ps: Programme[] = programmes(s.list)): Need[] {
  const out: Need[] = []; const down = s.screen === false ? 0 : s.players.filter((p) => !p.up || !p.ready).length;
  if (s.showing === 'slate') out.push({ key: 'slate', level: 'now', due: s.now, title: 'Nothing is on air but the blue slate', text: s.filler === 'ok' ? 'The server is opening something to show.' : 'There is no filler that plays. Put something in now.', fix: 'fill' });
  if (down === 2) out.push({ key: 'players', level: 'now', due: s.now, title: 'Both players are restarting', text: 'The server is bringing them back by itself.' });
  if (down === 1) out.push({ key: 'player', level: 'watch', due: null, title: 'One player is restarting', text: 'The other one is on air. No picture was lost.' });
  if (s.broken) out.push({ key: 'broken', level: 'act', due: null, title: 'The newest rundown is damaged', text: 'The channel follows the last good one until a new one arrives.' });
  if (s.filler === 'none' || s.filler === 'missing' || s.filler === 'broken') out.push({ key: 'filler', level: 'act', due: null, title: s.filler === 'none' ? 'There is no filler' : 'The filler does not play', text: 'Any hole would show a plain slate.' });
  for (const p of ps) {
    if (p.to <= s.now) continue; const on = p.since <= s.now;
    if (p.kind === 'held') out.push({ key: p.key, level: on ? 'now' : p.to >= END ? 'act' : 'watch', due: Math.max(p.since, s.now), title: on ? 'The channel is held' : `The channel holds at ${clock(p.since)}`, text: on ? 'Filler is playing until you let it go on.' : 'Filler plays from then until you let it go on.', fix: 'release', about: p });
    if (p.kind === 'hole' && p.to - p.since > 1000) { const e = p.parts[0]; out.push({ key: p.key, level: on ? 'now' : 'act', due: Math.max(p.since, s.now), title: e.why && e.planned ? `${e.planned} ${WHY[e.why] ?? 'cannot play'}` : 'Nothing is planned here', text: `Filler covers ${p.to >= END ? 'everything' : span(p.to - Math.max(p.since, s.now))} from ${on ? 'now' : clock(p.since)}.`, fix: 'fill', about: p }); }
    if (p.trouble) { const t = p.trouble; out.push({ key: `${p.key}!`, level: 'act', due: Math.max(t.since ?? 0, s.now), title: `${p.title} ${t.check === 'missing' ? 'is missing from the playout disk' : t.check === 'broken' ? 'does not play' : `ends ${span((t.short ?? 0) * 1000)} early`}`, text: t.check === 'short' ? 'Filler covers the rest.' : 'Filler plays instead unless you choose something else.', fix: 'replace', about: p }); }
  }
  // Only when it is true: a film that is simply on its way needs nobody.
  const f = s.files;
  if (f?.broken) out.push({ key: 'files', level: 'act', due: null, title: 'Films are not being brought in', text: f.broken });
  else if (f && s.now - f.at > 180_000) out.push({ key: 'files', level: 'watch', due: null, title: 'Fetching films has paused', text: 'The server is starting it again.' });
  if (f && !f.broken) for (const x of [...(f.moving ? [f.moving] : []), ...f.queue, ...f.no_room]) {
    if (x.airs == null || x.airs < s.now - 12 * 3_600_000) continue; const name = x.title || x.id; const room = f.no_room.includes(x); const p = ps.find((q) => q.coming && q.title === name && q.to > s.now);
    const late = x.ready > Math.max(x.airs, 0) && x.airs - s.now < 6 * 3_600_000; const due = Math.max(x.airs, s.now);
    if (room) out.push({ key: `room-${x.id}`, level: 'act', due, title: `There is no room for ${name}`, text: `The playout disk is full.${f.clearing ? '' : ' Clearing old films is switched off.'}`, ...(p ? { fix: 'replace' as const, about: p } : {}) });
    else if (x.why) out.push({ key: `get-${x.id}`, level: x.airs - s.now < 24 * 3_600_000 ? 'act' : 'watch', due, title: `${name} cannot be brought in`, text: `${x.why[0].toUpperCase()}${x.why.slice(1)}. The server keeps trying.`, ...(p ? { fix: 'replace' as const, about: p } : {}) });
    else if (late) out.push({ key: `late-${x.id}`, level: 'act', due, title: x.airs <= s.now ? `${name} is still arriving` : `${name} arrives too late`, text: `It is ready at about ${clock(x.ready)}. Filler covers until then.`, ...(p ? { fix: 'replace' as const, about: p } : {}) });
  }
  const d = s.feed;
  if (d?.on && (d.to.some((t) => t.on) || d.pack?.on)) {
    const up = d.encoders.filter(Boolean).length, want = d.spare ? 2 : 1;
    if (d.blank || !up) out.push({ key: 'feed', level: 'now', due: s.now, title: 'The live feed shows plain blue', text: 'The server is bringing the encoders back by itself.' });
    else if (up < want) out.push({ key: 'encoder', level: 'watch', due: null, title: 'One encoder is restarting', text: 'The other one carries the feed. Nobody sees a difference.' });
    for (const t of d.to) if (t.on && (t.state === 'waiting' || t.state === 'connecting' && (t.tries ?? 0) > 2)) { const key = /key/.test(t.why ?? ''); out.push({ key: `line-${t.id}`, level: 'act', due: null, title: `${t.name} is not getting the channel`, text: `${t.why ? `${t.why[0].toUpperCase()}${t.why.slice(1)}. ` : ''}${key ? 'Put in the right key.' : 'The server keeps trying.'}` }); }
      else if (t.on && t.state === 'on' && t.seen === false) out.push({ key: `line-${t.id}`, level: 'act', due: null, title: `Viewers of ${t.name} are not getting the channel`, text: 'It is being sent, but it does not come out at the other end. The server connects again by itself.' });
  }
  const k = d?.on && d.pack?.on ? d.pack.now : null; if (k && !k.held && k.ok === false) out.push({ key: 'pack', level: 'act', due: null, title: 'TV platforms are not getting the channel', text: `${k.why ? `${k.why[0].toUpperCase()}${k.why.slice(1)}. ` : ''}The server keeps trying.` });
  const m = d?.on && d.pair?.on ? d.pair : null; if (m?.now) {
    if (m.spare && m.now.on) out.push({ key: 'machine', level: 'act', due: null, title: 'The spare computer is on air', text: m.now.other ? 'The main one is back. Hand the channel back when it suits you.' : 'The main one does not answer.' });
    else if (!m.now.other) out.push({ key: 'machine', level: m.now.on || !m.spare ? 'act' : 'now', due: null, title: m.spare ? 'The main computer does not answer' : 'The spare computer does not answer', text: m.spare ? m.now.why === 'the two machines do not have the same key' ? 'The two computers have different pairing codes.' : 'This one takes over if viewers lose the channel.' : 'The channel is on air, but nothing would take over from this computer.' });
  }
  if (s.ends != null && s.ends - s.now < 3 * 3_600_000 && !ps.some((p) => p.kind === 'held')) out.push({ key: 'ends', level: 'act', due: s.ends, title: 'The schedule runs out', text: `Nothing is planned after ${clock(s.ends)}.` });
  const rank = { now: 0, act: 1, watch: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.due ?? 0) - (b.due ?? 0));
}
/** The one line at the top: is there anything I have to do, and by when? */
export function headline(s: State, ps = programmes(s.list), ns = needs(s, ps)): { tone: 'good' | 'act' | 'now'; text: string; sub: string } {
  const n = ns.find((x) => x.level !== 'watch');
  if (n) return { tone: n.level === 'now' ? 'now' : 'act', text: n.level === 'now' || n.due == null ? n.title : `Nothing needs you until ${clock(n.due)}`, sub: n.level === 'now' || n.due == null ? n.text : `${n.title}. ${n.text}` };
  const ahead = ps.filter((p) => p.to > s.now && p.kind === 'programme'); const left = ahead.filter((p) => p.waiting).length;
  const until = ahead.length ? ahead[ahead.length - 1].to : s.now;
  const away = ahead.filter((p) => p.coming).length;
  if (away) return { tone: 'good', text: 'Nothing needs you', sub: `${away === 1 ? 'One programme is' : `${away} programmes are`} still on the way from storage, all in good time.` };
  return left ? { tone: 'good', text: 'Nothing needs you', sub: `Still checking ${left} coming ${left === 1 ? 'programme' : 'programmes'}.` } : { tone: 'good', text: 'Nothing needs you', sub: `Every file for the next ${span(Math.min(until, s.now + 14 * 3_600_000) - s.now)} has been opened and plays.` };
}

/** The pictures TV platforms ask for beside the big one: height and kbit/s. */
export const ladder = (height: number): Array<[number, number]> => ([[720, 2800], [480, 1200], [360, 700], [216, 300]] as Array<[number, number]>).filter((x) => x[0] < height);
/** A code for two computers to know each other by. Made here, shown once. */
export const pairingCode = (): string => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('').replace(/(.{5})(?=.)/g, '$1-');
/** What a TV platform would find if it looked now. */
export function platformChecks(f: Feed): Array<{ id: string; tone: 'good' | 'act' | 'off'; name: string; text: string }> {
  const p = f.pack, n = p?.now; if (!p?.on || !f.on) return []; const l = f.level, out: ReturnType<typeof platformChecks> = []; const up = !!n && !n.held && n.ok !== false && (n.pieces ?? 0) > 2; const gaps = (n?.sizes ?? []).reduce((a, x) => a + x.gaps, 0);
  out.push({ id: 'pieces', tone: up && !gaps ? 'good' : n?.held ? 'off' : 'act', name: 'Pictures', text: n?.held ? 'The other computer sends them' : !up ? n?.why ? `${n.why[0].toUpperCase()}${n.why.slice(1)}` : 'Getting ready' : gaps ? 'Some pieces are missing' : `${n!.sizes!.length} sizes, ${n!.sizes!.map((x) => `${x.height}p`).join(', ')}` });
  out.push({ id: 'address', tone: p.public ? 'good' : 'act', name: 'Address', text: p.public || 'Say where platforms fetch it' });
  out.push(f.loud == null ? { id: 'loud', tone: 'act', name: 'Loudness', text: 'As it comes. Platforms ask for one level.' } : { id: 'loud', tone: l == null || Math.abs(l - f.loud) <= 2 ? 'good' : 'act', name: 'Loudness', text: l == null ? `Set to ${f.loud}, still measuring` : `${l.toFixed(1)} this hour, set to ${f.loud}` });
  out.push({ id: 'captions', tone: f.captions === false ? 'act' : 'good', name: 'Captions', text: f.captions === false ? 'Off' : 'Sent for every film that has a subtitle file' });
  out.push({ id: 'ads', tone: 'good', name: 'Ad breaks', text: n?.break ? 'In a break now' : 'Marked to the exact picture' });
  out.push({ id: 'guide', tone: n?.guide ? 'good' : 'act', name: 'Guide', text: n?.guide ? 'Two weeks, kept up to date' : 'Not there yet' });
  return out;
}
/** One place the feed goes, in a few words. */
export function placeText(t: Place, feedOn: boolean, now: number): { tone: 'good' | 'act' | 'off'; text: string } {
  if (!t.on || !feedOn) return { tone: 'off', text: 'Off' };
  if (t.state === 'on') return t.seen === false ? { tone: 'act', text: 'Sent, but viewers are not getting it' } : { tone: 'good', text: `On air${t.since != null ? ` for ${span(Math.max(1000, now - t.since))}` : ''}${t.seen ? ', seen by viewers' : ''}` };
  return { tone: 'act', text: t.why ? `${t.why[0].toUpperCase()}${t.why.slice(1)}. Trying again.` : 'Connecting' };
}
/** The key Plajah gives for a channel says which channel it is: where to ask, and what to say there. */
export function readChannelKey(code: string, site = 'https://plajah.com'): { url: string; key: string } | null {
  const m = /^([A-Za-z0-9_-]{1,120})\.(plf_[A-Za-z0-9_-]{20,100})$/.exec(code.trim()); return m ? { url: `${site}/api/fast/${m[1]}/live-feed/ticket`, key: m[2] } : null;
}
/** What is wrong with an address somebody typed, or nothing. */
export function addressTrouble(url: string): string | null {
  const u = url.trim(); if (!u) return 'Put in the address they gave you.';
  if (/^https?:/i.test(u)) return 'That is a web page. The address to send to starts with rtmp, rtmps or srt.';
  return /^(rtmps?|srt|rist|udp|rtp):\/\/[^\s/]+/i.test(u) ? null : 'The address starts with rtmp, rtmps, srt, rist, udp or rtp.';
}

/** What a button does, in the words of somebody standing next to you. */
export function effectText(e: Effect, onTitle?: string): string {
  const f = e.filler.find((x) => (x.to ?? END) - (x.since ?? 0) > 5000); const cover = f ? ` Filler covers ${f.to == null ? 'the time after that' : span(f.to - (f.since ?? 0))} from ${clock(f.since)}.` : '';
  const late = e.late > 1500 ? ` What follows runs up to ${span(e.late)} late${e.back ? ` and is back on time by ${clock(e.back)}` : ' until you jump back to the schedule'}.` : '';
  switch (e.do) {
    case 'go': return e.then?.id ? `${e.then.title} starts${e.early > 1500 ? ` ${span(e.early)} early` : ''}.${late}${cover}` : `Nothing is left to play. Filler takes over.`;
    case 'hold': return onTitle ? `When ${onTitle} ends${f?.since ? ` at ${clock(f.since)}` : ''}, filler plays until you let it go on.` : 'Filler stays on, and nothing starts until you let it go on.';
    case 'release': return e.then?.id ? `${e.then.title} starts${e.then.since && e.then.since - e.at > 5000 ? ` at ${clock(e.then.since)}, as planned` : ''}.${late}` : `The channel goes on as planned.${late}`;
    case 'insert': return `${e.title} ${e.then?.since && e.then.since - e.at > 5000 && e.then.extra ? `${/ and \d+ more$/.test(e.title) ? 'start' : 'starts'} at ${clock(e.then.since)}` : / and \d+ more$/.test(e.title) ? 'go in' : 'goes in'}.${late || ' Nothing else moves.'}`;
    case 'drop': return `${e.title} comes out.${cover || late || ' Nothing else moves.'}`;
    case 'rejoin': return e.then?.id ? `Straight to ${e.then.title}, already under way, exactly on schedule.` : 'Back to the schedule, which has nothing on now. Filler plays.';
    default: return e.title ? `Takes back: ${e.title}.` : 'Takes back the last change.';
  }
}

/** Files that fill a hole best: as little filler left over as possible, nothing that is on today anyway. */
export function fillFor(ms: number, media: MediaItem[], today: Set<string>): MediaItem[] {
  const c = media.filter((m) => m.seconds && m.seconds * 1000 <= ms && (m.check === 'ok' || m.check === 'waiting') && !today.has(m.title)).sort((a, b) => b.seconds! - a.seconds!);
  let best: MediaItem[] = [], left = ms;
  for (const first of c.slice(0, 40)) {
    const pick = [first]; let r = ms - first.seconds! * 1000;
    for (const m of c) if (pick.length < 12 && m !== first && m.seconds! * 1000 <= r) { pick.push(m); r -= m.seconds! * 1000; }
    // A few seconds saved are not worth another handful of shorts.
    if (r + pick.length * 15_000 < left + best.length * 15_000 || !best.length) { best = pick; left = r; }
  }
  return best;
}

// ---- the log, for people
const DID: Record<string, string> = { go: 'Skipped to', insert: 'Put in', drop: 'Took out', hold: 'Held after', release: 'Let it go on', rejoin: 'Jumped back to the schedule', undo: 'Took back' };
export function logText(l: LogLine): { tone: 'air' | 'hand' | 'fault' | 'quiet'; text: string } | null {
  switch (l.ev) {
    case 'on': return l.key ? { tone: 'air', text: String(l.key).startsWith('fill') ? 'Filler on air' : `${l.title ?? 'An item'} on air` } : { tone: 'fault', text: 'Slate on air' };
    case 'operator': return { tone: 'hand', text: l.do === 'feed' ? `${l.who ? `${l.who}: ` : ''}${l.title === 'new settings' ? 'New settings for the live feed' : l.title === 'nowhere' ? 'Stopped the live feed' : `The live feed goes to ${l.title}`}` : `${l.who ? `${l.who}: ` : ''}${DID[l.do] ?? l.do}${l.title && l.do !== 'release' && l.do !== 'rejoin' ? ` ${l.title}` : ''}` };
    case 'line': return l.on ? { tone: 'air', text: `${l.name} is getting the channel` } : { tone: 'fault', text: `${l.name}: ${l.why}` };
    case 'machine': return l.on ? { tone: l.spare ? 'fault' : 'air', text: l.spare ? `The spare computer took over: ${l.why}` : 'This computer is on air' } : { tone: 'quiet', text: l.spare ? 'The main computer has the channel again' : 'The other computer is on air' };
    case 'swap': return { tone: 'quiet', text: 'The live feed changed encoder' };
    case 'feed': return { tone: 'air', text: 'The live feed has its picture back' };
    case 'handover': return { tone: 'fault', text: 'The second player took over' };
    case 'fault': return { tone: 'fault', text: l.by === 'files' ? String(l.why) : l.why ? `Repaired: ${l.why}` : 'A fault was repaired' };
    case 'stocked': return { tone: 'quiet', text: `${l.title || l.id} is on the playout disk` };
    case 'cleared': return { tone: 'quiet', text: `Cleared ${l.title || l.id} from the playout disk, ${gb(l.size)}` };
    case 'kept': return { tone: 'quiet', text: `Kept ${l.title || l.id}: ${l.why}` };
    case 'late': return { tone: 'quiet', text: `A file opened slowly and was tried again` };
    case 'sound': return { tone: 'quiet', text: 'Sound is back' };
    case 'skip': return { tone: 'fault', text: 'A file that crashed the player is no longer used' };
    case 'watchdog': return { tone: 'quiet', text: 'The server started' };
    case 'stopped': return { tone: 'quiet', text: 'The server was stopped' };
    default: return null;
  }
}
