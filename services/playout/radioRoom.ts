// radioRoom — what the radio control room knows and says about a station on the Plajah playout server.
// The server (rust/plajah-playout, radio/desk.rs) works everything out; this file talks to it and puts it in plain words.
export type Kind = 'song' | 'talk' | 'ad' | 'id' | 'sweep' | 'news' | 'live' | 'fill' | 'cart' | 'emergency';
export interface Piece { id: string; kind: Kind; title: string; by: string; at: number; next: number; to: number; secs: number; intro: number; out: number; fade: number; note: string; of: string; tied: boolean; live: boolean; cut: boolean; shape?: string }
export interface Hole { id: string; title: string; at: number; before?: string | null; intro?: number | null }
export interface Hour { at: number; clock: string | null; parts: Array<[Kind, number, number, boolean]> }
export interface RadioPlace { id: string; name: string; url: string; user: string; say: string; on: boolean; key: boolean; now: { ok: boolean; why?: string; since?: number; listeners?: number | null } | null }
export interface Cart { id: string; title: string; kind: Kind; shelf: string; secs: number; on: boolean }
export interface StationSettings { loud: number; shape: number; duck: number; silence: number; kbps: number; mic: string | null; outs: Array<{ id: string; name: string }>; sources: Array<{ name: string; from: string }>; folders: string[]; fills: boolean }
export interface RadioState { bell?: import('./watchClient').BellState | null;
  now: number; name: string; on: boolean; list: Piece[]; waits: number | null; drive: boolean; mic: { has: boolean; on: boolean }; late: number; building: boolean; carts: Cart[]; holes: Hole[]; hours: Hour[]; front: number;
  players: Array<{ ok: boolean; slow: number }>; watchdog: boolean; restarts: number; peak: number; loud: number; hour: number; quiet: number; rescue: boolean;
  library: { songs: number; all: number; bad: Array<{ id: string; title: string; why: string }>; scan: { left?: number; all?: number }; emergency: boolean }; places: RadioPlace[]; web: { on: boolean; to: string; public: string; key: boolean; now: { ok: boolean; why: string; dropped: number } | null } | null; station: StationSettings;
}
export interface Track { id: string; kind: Kind; shelf: string; title: string; by: string; album: string; label: string; isrc: string; secs: number; start: number; intro: number; out: number | null; fade: number; pace: number; hours: [number, number] | null; until: number | null; off: boolean; shape?: string; whole?: number }
export interface Want { kind: Kind; from: string; secs: number; at?: number | null; title: string; live?: string | null }
export interface HourKind { id: string; name: string; wants: Want[] }
export interface Clocks { clocks: HourKind[]; week: string[][]; rules: { artist: number; song: number } }
export interface Aired { id: string; at: number; kind: Kind; title: string; artist: string; album: string | null; label: string | null; isrc: string | null; secs: number; played: number | null }
export interface Device { id: string; name: string; input: boolean }
export interface Order { do: 'go' | 'insert' | 'source' | 'drop' | 'move' | 'blend' | 'drive' | 'mic' | 'cart' | 'hush' | 'late' | 'live' | 'undo' | 'refill'; id?: string; to?: string; after?: string | null; on?: boolean; out?: number; fade?: number; secs?: number; gain?: number; again?: boolean; title?: string; by?: string }

export class RadioDesk {
  constructor(private url: string, private key: string) {}
  private async ask(path: string, body?: unknown, wait = 6000): Promise<Response> {
    const raw = body instanceof Blob; const r = await fetch(this.url + path, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${this.key}`, ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body as Blob : JSON.stringify(body), signal: AbortSignal.timeout(wait) });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `The station answered ${r.status}.`); return r;
  }
  /** Alerts on phones: on with a key from Plajah, or off. */
  bell = async (v: { on: false } | { url: string; owner: string; key: string }): Promise<void> => { await this.ask('/bell', v, 45_000); };
  state = async (): Promise<RadioState> => (await this.ask('/state')).json();
  library = async (): Promise<Track[]> => (await this.ask('/library')).json();
  clocks = async (): Promise<Clocks> => (await this.ask('/clocks')).json();
  devices = async (): Promise<Device[]> => (await this.ask('/devices')).json();
  report = async (from: number, to: number): Promise<Aired[]> => (await this.ask(`/report?from=${Math.round(from)}&to=${Math.round(to)}`, undefined, 30_000)).json();
  hear = async (id: string): Promise<ArrayBuffer> => (await this.ask(`/hear/${id}`, undefined, 60_000)).arrayBuffer();
  run = async (o: Order): Promise<any> => (await this.ask('/do', o)).json();
  station = async (v: Record<string, unknown>): Promise<void> => { await this.ask('/station', v); };
  track = async (v: Partial<Track> & { id: string }): Promise<void> => { await this.ask('/track', v); };
  setClocks = async (c: Clocks): Promise<void> => { await this.ask('/clocks', c); };
  voice = async (hole: string, b: Blob, by: string): Promise<void> => { await this.ask(`/add?for=${encodeURIComponent(hole)}&by=${encodeURIComponent(by)}`, b, 60_000); };
  add = async (shelf: string, sub: string, f: File): Promise<void> => { await this.ask(`/add?shelf=${shelf}&sub=${encodeURIComponent(sub)}&name=${encodeURIComponent(f.name)}`, f, 600_000); };
}

export const COLOR: Record<Kind, string> = { song: '#B45CFF', talk: '#FF8C00', ad: '#FFC83D', id: '#2BD9E8', sweep: '#2BD9E8', news: '#7CC8FF', live: '#FF2BD6', fill: '#8a93a6', cart: '#FF8C00', emergency: '#ff5a5a' };
export const WORD: Record<Kind, string> = { song: 'Music', talk: 'Talk', ad: 'Advert', id: 'Station ID', sweep: 'Sweeper', news: 'News', live: 'Live', fill: 'Background', cart: 'Sound', emergency: 'Emergency' };
export const SHELF: Array<[string, Kind, string]> = [['music', 'song', 'Music'], ['ads', 'ad', 'Adverts'], ['ids', 'id', 'Station IDs'], ['sweeps', 'sweep', 'Sweepers'], ['news', 'news', 'News'], ['carts', 'cart', 'Instant sounds'], ['beds', 'fill', 'Background music'], ['emergency', 'emergency', 'Emergency sounds']];
export const mmss = (s: number): string => { const x = Math.max(0, Math.ceil(s - 0.05)); return x >= 3600 ? `${Math.floor(x / 3600)}:${String(Math.floor(x / 60) % 60).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}` : `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
export const time = (t: number, secs = false): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(secs ? { second: '2-digit' } : {}) });
export const ends = (p: Piece): string => p.live ? 'Live' : p.out < p.secs - 0.3 ? p.fade > 0 ? 'Fades' : 'Rings out' : 'Cold';

export type Tone = 'good' | 'act' | 'now';
export interface RadioNeed { tone: Tone; title: string; text: string; act?: { say: string; do: 'record' | 'go' | 'hand' | 'library' | 'places' | 'emergency'; id?: string } }
/** What needs a person, the most urgent first. Nothing: the station looks after itself. */
export const radioNeeds = (s: RadioState): RadioNeed[] => {
  const v: RadioNeed[] = []; const scanning = (s.library.scan.left ?? 0) > 0;
  if (s.rescue) v.push({ tone: 'now', title: 'The emergency sounds are on', text: s.library.songs ? 'Nothing else could be heard. It goes back to the list by itself as soon as there is sound.' : 'There is no music in the library yet.', act: s.library.songs ? { say: 'Start the next one', do: 'go' } : { say: 'Add music', do: 'library' } });
  if (s.waits != null) v.push({ tone: 'now', title: 'It is waiting for you', text: 'You took over, and the last piece has ended.', act: { say: 'Start the next one', do: 'go' } });
  if (s.mic.on && s.quiet > 6000) v.push({ tone: 'act', title: 'The microphone is open and silent', text: 'Listeners hear nothing at the moment.' });
  for (const p of s.places) if (p.on && p.now && !p.now.ok && p.now.why !== 'starting') v.push({ tone: 'act', title: `${p.name} is not getting the station`, text: `${cap(p.now.why || 'it does not answer')}. It keeps trying.`, act: { say: 'Look at it', do: 'places' } });
  if (s.web?.on && s.web.now && !s.web.now.ok) v.push({ tone: 'act', title: 'The web stream is not getting through', text: `${cap(s.web.now.why || 'it does not answer')}. It keeps trying.`, act: { say: 'Look at it', do: 'places' } });
  if (!s.watchdog || s.players.some((p) => !p.ok)) v.push({ tone: 'act', title: 'One of the two players is starting again', text: 'The other one is on air. Listeners do not notice.' });
  if (!s.library.songs && !scanning && !s.rescue) v.push({ tone: 'act', title: 'There is no music yet', text: 'Add some, and the hours fill themselves.', act: { say: 'Add music', do: 'library' } });
  if (scanning) v.push({ tone: 'good', title: `Listening to ${s.library.scan.left} new ${s.library.scan.left === 1 ? 'file' : 'files'}`, text: 'To find where each one begins and ends, and how loud it is.' });
  const h = s.holes[0]; if (h && h.at - s.now < 2 * 3_600_000) v.push({ tone: 'act', title: s.holes.length > 1 && s.holes[1].at - s.now < 2 * 3_600_000 ? `${s.holes.filter((x) => x.at - s.now < 2 * 3_600_000).length} voice tracks are empty, the first at ${time(h.at)}` : `One voice track is empty, at ${time(h.at)}`, text: 'Record it now, or the music runs on without it.', act: { say: 'Record it', do: 'record', id: h.id } });
  if (s.library.songs > 0 && !s.library.emergency) v.push({ tone: 'act', title: 'There are no emergency sounds', text: 'If everything else fails the station plays its own music instead. Better: half an hour chosen by you.', act: { say: 'Add some', do: 'emergency' } });
  if (fewSongs(s)) v.push({ tone: 'act', title: 'There is too little music for your rules', text: 'Songs and artists come back sooner than you allowed. Add music, or loosen the rules.', act: { say: 'Add music', do: 'library' } });
  if (s.library.bad.length) v.push({ tone: 'act', title: `${s.library.bad.length} ${s.library.bad.length === 1 ? 'file cannot' : 'files cannot'} be used`, text: s.library.bad.slice(0, 3).map((b) => `${b.title}: ${b.why}`).join('. ') + '.' });
  return v;
};
/** So many songs break the rules that it is the library, not the songs. */
export const fewSongs = (s: RadioState): boolean => { const v = s.hours.flatMap((h) => h.parts).filter((p) => p[0] === 'song'); return v.length > 8 && v.filter((p) => p[3]).length > v.length / 3; };
export const cap = (s: string): string => s ? s[0].toUpperCase() + s.slice(1) : s;
export const radioHealth = (s: RadioState): { tone: Tone; text: string } => { const live = s.places.filter((p) => p.on); const ok = live.filter((p) => p.now?.ok).length + (s.web?.on && s.web.now?.ok ? 1 : 0), all = live.length + (s.web?.on ? 1 : 0); if (s.rescue) return { tone: 'now', text: 'Emergency sounds' }; if (!all && !s.station.outs.length) return { tone: 'act', text: 'Goes nowhere yet' }; if (ok < all) return { tone: 'act', text: `Heard in ${ok} of ${all} places` }; return { tone: 'good', text: all ? `Heard in ${all} ${all === 1 ? 'place' : 'places'}${s.station.outs.length ? ' and here' : ''}` : 'Playing on this computer' }; };

/** The royalty report and the proof for advertisers, as a table any spreadsheet opens. */
export const airedCsv = (rows: Aired[], what: 'music' | 'ads'): string => {
  // A cell that a spreadsheet would take for a sum is made plain text.
  const q = (x: unknown) => { let s = String(x ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; }; const len = (r: Aired) => Math.round(r.played ?? r.secs); const d = (t: number) => { const x = new Date(t); const z = (n: number) => String(n).padStart(2, '0'); return [`${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}`, `${z(x.getHours())}:${z(x.getMinutes())}:${z(x.getSeconds())}`]; };
  const own = rows.filter((r) => what === 'music' ? r.kind === 'song' : r.kind === 'ad'); const head = what === 'music' ? ['Date', 'Time', 'Title', 'Artist', 'Album', 'Label', 'ISRC', 'Seconds played'] : ['Date', 'Time', 'Advert', 'Advertiser', 'Seconds planned', 'Seconds played'];
  return [head, ...own.map((r) => what === 'music' ? [...d(r.at), r.title, r.artist, r.album, r.label, r.isrc, len(r)] : [...d(r.at), r.title, r.artist, Math.round(r.secs), len(r)])].map((l) => l.map(q).join(',')).join('\r\n') + '\r\n';
};
/** A recording as a file every player reads: one channel, 16 bit. */
export const wav = (parts: Float32Array[], rate: number): Blob => { const n = parts.reduce((a, p) => a + p.length, 0); const b = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); }; w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true); let o = 44; for (const p of parts) for (const v of p) { b.setInt16(o, Math.max(-1, Math.min(1, v)) * 32767, true); o += 2; } return new Blob([b.buffer as ArrayBuffer], { type: 'audio/wav' }); };
/** About how long an hour made this way lasts, in seconds. */
export const hourLength = (h: HourKind, songs = 215): number => h.wants.reduce((a, w) => a + (w.kind === 'song' ? songs : w.kind === 'ad' || w.kind === 'live' ? w.secs : w.kind === 'talk' ? w.secs || 30 : 8), 0);
