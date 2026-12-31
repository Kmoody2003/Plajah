/**
 * The production team's side of a call-in line, shared by Stage and the video switcher on this computer.
 * Each caller becomes a production feed (productionFeeds.ts). Its picture is there to cue; its SOUND is silent until a desk
 * has that caller on Program (setProgram). The team's microphone reaches callers only while someone presses Talk, or one
 * caller only during a private talk: LiveKit's server enforces who receives it, not the listeners' apps.
 * Callers hear the show through a return without any caller in it (setReturn), so nobody hears themself back.
 */
import { auth } from '../backendService';
import { publishProductionFeed, removeProductionFeed } from '../productionFeeds';
import { DeskRules } from './desk';

export type LineKind = 'user' | 'org' | 'club';
export interface LineRef { kind: LineKind; id: string; name: string }
export interface CallerView { id: string; name: string; feedId: string; live: boolean; voice: boolean; solo: boolean; listening: boolean; hasVideo: boolean; hasAudio: boolean; busy: boolean; speaking: boolean }
export interface ChatLine { from: string; text: string; at: number; team: boolean; mine?: boolean; to?: string }
export interface CallerRoomState { line: LineRef | null; status: 'off' | 'connecting' | 'on'; error: string; open: boolean; talking: boolean; callers: CallerView[]; team: string[]; chat: ChatLine[] }
interface Entry { id: string; name: string; video?: MediaStreamTrack; audio?: MediaStreamTrack; keep?: HTMLAudioElement; src?: MediaStreamAudioSourceNode; gate: GainNode; ear: GainNode; out: MediaStreamAudioDestinationNode; card?: { track: MediaStreamTrack; timer: number }; feedVideo?: string; listening: boolean; busy: string; speaking: boolean }

export async function lineApi<T>(path: string, body?: object): Promise<T> {
  const t = await auth.currentUser?.getIdToken();
  const r = await fetch(`/api/caller-line/${path}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.error || `That did not work (${r.status})`); return j as T;
}
export const roleOf = (p: any): string => { try { return JSON.parse(p?.metadata || '{}').role ?? ''; } catch { return ''; } };
export const enc = (o: object) => new TextEncoder().encode(JSON.stringify(o));
export const dec = (b: Uint8Array): any => { try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; } };
export const callerFeedId = (l: LineRef, id: string) => `caller:${l.kind}_${l.id}:${id.replace(/^c:/, '')}`;

/** A caller without a camera still needs something to cue and take: a card with their name. */
function nameCard(name: string): { track: MediaStreamTrack; timer: number } {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 1280; c.height = 720;
  const draw = () => { g.fillStyle = '#14141c'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#FF8C00'; g.beginPath(); g.arc(640, 300, 120, 0, 7); g.fill(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#111'; g.font = '700 120px system-ui, sans-serif'; g.fillText((name.trim()[0] || '?').toUpperCase(), 640, 306); g.fillStyle = '#fff'; g.font = '600 56px system-ui, sans-serif'; g.fillText(name.slice(0, 32), 640, 510, 1160); };
  draw(); return { track: c.captureStream(5).getVideoTracks()[0], timer: window.setInterval(draw, 500) };
}

export class CallerRoom {
  state: CallerRoomState = { line: null, status: 'off', error: '', open: false, talking: false, callers: [], team: [], chat: [] };
  readonly rules = new DeskRules();
  private room: any = null; private lk: any = null; private entries = new Map<string, Entry>(); private ctx: AudioContext | null = null; private mic: MediaStreamTrack | null = null; private beat = 0; private subs = new Set<() => void>(); private onProgram = new Map<string, string[]>(); private title = ''; private turn = 0; private talkSid = ''; private showSid = ''; private show: MediaStreamTrack | null = null; private showTurn = 0;

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  getState = () => this.state;
  private set(p: Partial<CallerRoomState>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()); }
  private refresh() {
    const l = this.state.line;
    this.set({ callers: !l ? [] : [...this.entries.values()].map(e => ({ id: e.id, name: e.name, feedId: callerFeedId(l, e.id), live: this.rules.live(e.id), voice: this.rules.voice(e.id), solo: this.rules.solo === e.id, listening: e.listening, hasVideo: !!e.video, hasAudio: !!e.audio, busy: !!e.busy, speaking: e.speaking })),
      team: this.room ? ([...this.room.remoteParticipants.values()] as any[]).filter(p => roleOf(p) === 'producer').map(p => p.name) : [] });
  }

  async join(line: LineRef): Promise<void> {
    if (this.state.line?.id === line.id && this.state.line.kind === line.kind && this.state.status !== 'off') return;
    this.leave(); const mine = ++this.turn; this.set({ line, status: 'connecting', error: '' });
    try {
      const g = await lineApi<{ url: string; token: string }>(`${line.kind}/${line.id}/desk`, {}), lk = await import('livekit-client');
      if (mine !== this.turn) return;
      this.lk = lk; const room = this.room = new lk.Room({ adaptiveStream: false, dynacast: true, disconnectOnPageLeave: true }), E = lk.RoomEvent;
      this.ctx = new AudioContext();
      room.on(E.ParticipantConnected, (p: any) => { this.meet(p); this.permissions(); this.tellAir(); })
        .on(E.TrackMuted, (pub: any, p: any) => { if (roleOf(p) === 'caller' && pub.kind === 'video') this.track(p, 'video', undefined); })
        .on(E.TrackUnmuted, (pub: any, p: any) => { if (roleOf(p) === 'caller' && pub.kind === 'video') this.track(p, 'video', pub.track?.mediaStreamTrack); })
        .on(E.ParticipantDisconnected, (p: any) => { this.rules.elsewhere(p.identity, null); for (const e of this.entries.values()) if (e.busy === p.identity) e.busy = ''; this.lose(p.identity); })
        .on(E.TrackSubscribed, (t: any, _: any, p: any) => { if (roleOf(p) === 'caller') this.track(p, t.kind, t.kind === 'video' && t.isMuted ? undefined : t.mediaStreamTrack); })
        .on(E.TrackUnsubscribed, (t: any, _: any, p: any) => { if (roleOf(p) === 'caller') this.track(p, t.kind, undefined); })
        .on(E.ActiveSpeakersChanged, (ps: any[]) => { const on = new Set(ps.map(p => p.identity)); for (const e of this.entries.values()) e.speaking = on.has(e.id); this.refresh(); })
        .on(E.DataReceived, (b: Uint8Array, p: any) => this.data(dec(b), p))
        .on(E.Disconnected, () => { if (this.room === room) { this.leave(); this.set({ error: 'The call room disconnected. Join it again.' }); } });
      await room.connect(g.url, g.token, { autoSubscribe: true });
      if (mine !== this.turn) { void room.disconnect(); return; }
      this.set({ status: 'on' }); for (const p of room.remoteParticipants.values()) this.meet(p); this.permissions(); this.sendAll({ t: 'hi' }); this.refresh(); void this.sendShow();
    } catch (e: any) { if (mine === this.turn) { this.leave(); this.set({ line, error: e?.message || 'The call room could not start' }); } }
  }
  private meet(p: any) {
    if (roleOf(p) !== 'caller' || this.entries.has(p.identity) || !this.ctx) { this.refresh(); return; }
    const gate = this.ctx.createGain(), ear = this.ctx.createGain(), out = this.ctx.createMediaStreamDestination(); gate.gain.value = ear.gain.value = 0; gate.connect(out); ear.connect(this.ctx.destination);
    this.entries.set(p.identity, { id: p.identity, name: p.name || 'Caller', gate, ear, out, listening: false, busy: '', speaking: false });
    this.rules.join(p.identity); this.applyPrograms(); this.publish(p.identity);
  }
  private track(p: any, kind: string, t: MediaStreamTrack | undefined) {
    this.meet(p); const e = this.entries.get(p.identity); if (!e || !this.ctx) return;
    if (kind === 'video') { e.video = t; this.publish(e.id); }
    else {
      e.src?.disconnect(); e.src = undefined; if (e.keep) { e.keep.srcObject = null; e.keep = undefined; } e.audio = t;
      if (t) { const s = new MediaStream([t]); e.keep = new Audio(); e.keep.muted = true; e.keep.srcObject = s; void e.keep.play().catch(() => {}); e.src = this.ctx.createMediaStreamSource(s); e.src.connect(e.gate); e.src.connect(e.ear); }   // (the muted element keeps Chrome feeding remote sound into the graph)
    }
    void this.ctx.resume(); this.refresh();
  }
  /** The feed other desks see: their picture, and sound from behind the gate. */
  private publish(id: string) {
    const e = this.entries.get(id), l = this.state.line; if (!e || !l) return; const key = e.video?.id ?? 'none'; if (e.feedVideo === key) { this.refresh(); return; } e.feedVideo = key;
    if (e.card) { clearInterval(e.card.timer); e.card.track.stop(); e.card = undefined; } if (!e.video) e.card = nameCard(e.name);
    publishProductionFeed({ id: callerFeedId(l, id), label: `${e.name} · Caller`, stream: new MediaStream([e.video ?? e.card!.track, ...e.out.stream.getAudioTracks()]), kind: 'caller' }); this.refresh();
  }
  private lose(id: string) {
    const e = this.entries.get(id); if (e) { e.src?.disconnect(); e.gate.disconnect(); e.ear.disconnect(); if (e.keep) e.keep.srcObject = null; if (e.card) { clearInterval(e.card.timer); e.card.track.stop(); } this.entries.delete(id); if (this.state.line) removeProductionFeed(callerFeedId(this.state.line, id)); }
    const solo = this.rules.solo === id; this.rules.leave(id); if (solo) void this.talk(false); this.permissions(); this.tellAir(); this.refresh();
  }

  /** Stage and the switcher say what each has on Program. This is the only thing that lets a caller's sound out. */
  setProgram(desk: string, feedIds: string[]): void {
    const was = this.onProgram.get(desk) ?? []; if (was.length === feedIds.length && was.every((x, i) => x === feedIds[i])) return;
    this.onProgram.set(desk, feedIds); this.applyPrograms();
  }
  deskGone(desk: string): void { this.onProgram.delete(desk); this.rules.deskGone(desk); this.applyPrograms(); }
  /** Their voice on air without their picture (a phone-style guest, or one who keeps talking while the picture cuts away). */
  setVoice(id: string, on: boolean): void { const solo = this.rules.solo; this.rules.setVoice(id, on); this.applyPrograms(solo); }
  private applyPrograms(solo = this.rules.solo) {
    const l = this.state.line; if (!l) return;
    for (const [desk, ids] of this.onProgram) this.rules.program(desk, [...this.entries.keys()].filter(id => ids.includes(callerFeedId(l, id))));
    this.endTalk(solo);
    for (const e of this.entries.values()) if (this.ctx) e.gate.gain.setTargetAtTime(this.rules.audible(e.id) ? 1 : 0, this.ctx.currentTime, 0.01);
    this.tellAir(); this.refresh();
  }
  /** A private talk that going live just ended: tell everyone and close the microphone. */
  private endTalk(solo: string | null) {
    if (solo && !this.rules.solo) { this.sendTo([solo], { t: 'solo', on: false }); this.sendTeam({ t: 'busy', id: solo, on: false }); this.listen(solo, false); void this.talk(false); }
  }
  private tellAir() { const live = [...this.entries.keys()].filter(id => this.rules.liveHere(id)); this.sendAll({ t: 'air', live }); }
  private sendAll(o: object) { void this.room?.localParticipant.publishData(enc(o), { reliable: true }).catch(() => {}); }

  /** Hear a caller on this computer's speakers without them being on air. */
  listen(id: string, on: boolean): void { const e = this.entries.get(id); if (!e || !this.ctx) return; e.listening = on; void this.ctx.resume(); e.ear.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.01); this.refresh(); }
  /** Talk to every caller while on. */
  async talk(on: boolean): Promise<void> {
    if (!this.room) return;
    if (on && !this.mic) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => null);
      if (!s || !this.room) { s?.getTracks().forEach(t => t.stop()); this.set({ error: 'The microphone is blocked for this page' }); return; }
      this.mic = s.getAudioTracks()[0]; this.permissions();                       // who may hear it is set before it is sent
      const pub = await this.room.localParticipant.publishTrack(this.mic, { source: this.lk.Track.Source.Microphone, name: 'talkback', dtx: true }); this.talkSid = pub.trackSid;
    }
    this.permissions();
    if (!on && this.mic) { const m = this.mic; this.mic = null; this.talkSid = ''; await this.room.localParticipant.unpublishTrack(m, true).catch(() => {}); m.stop(); }
    this.set({ talking: on && !this.rules.solo });
  }
  /** A private talk between this producer and one caller. */
  async solo(id: string | null): Promise<void> {
    const was = this.rules.solo; if (id === was) id = null;
    if (id && this.entries.get(id)?.busy) { this.set({ error: 'Someone on the team is already talking to them.' }); return; }
    if (!this.rules.setSolo(id)) { this.set({ error: 'They are live. Take them off Program first to talk privately.' }); return; }
    if (was) { this.sendTo([was], { t: 'solo', on: false }); this.sendTeam({ t: 'busy', id: was, on: false }); this.listen(was, false); }
    if (id) { this.sendTo([id], { t: 'solo', on: true }); this.sendTeam({ t: 'busy', id, on: true }); this.listen(id, true); await this.talk(true); } else await this.talk(false);
    this.set({ error: '' }); this.refresh();
  }
  private permissions() {
    const lp = this.room?.localParticipant; if (!lp) return; const solo = this.rules.solo;
    lp.setTrackSubscriptionPermissions(false, this.callerIds().map(participantIdentity => ({ participantIdentity, allowedTrackSids: [this.showSid, !solo || solo === participantIdentity ? this.talkSid : ''].filter(Boolean) })));
  }
  /** What callers hear of the show: this desk's sound without the callers in it. null = nothing. */
  setReturn(track: MediaStreamTrack | null): void { if (this.show === track) return; this.show = track; void this.sendShow(); }
  private async sendShow(): Promise<void> {
    const room = this.room, turn = ++this.showTurn; if (!room || this.state.status !== 'on') return;
    for (const pub of [...room.localParticipant.trackPublications.values()] as any[]) if (pub.trackName === 'show' && pub.track) await room.localParticipant.unpublishTrack(pub.track, false).catch(() => {});
    if (turn !== this.showTurn || !this.show || this.room !== room) return; this.showSid = '';
    const pub = await room.localParticipant.publishTrack(this.show, { source: this.lk.Track.Source.Unknown, name: 'show', dtx: true, red: false }).catch(() => null); if (!pub) return;
    if (turn !== this.showTurn) { await room.localParticipant.unpublishTrack(pub.track, false).catch(() => {}); return; }
    this.showSid = pub.trackSid; this.permissions();
  }
  private callerIds() { return [...this.entries.keys()]; }
  private sendTo(ids: string[], o: object) { if (ids.length) void this.room?.localParticipant.publishData(enc(o), { reliable: true, destinationIdentities: ids }).catch(() => {}); }
  private sendTeam(o: object) { this.sendTo(([...(this.room?.remoteParticipants.values() ?? [])] as any[]).filter(p => roleOf(p) === 'producer').map(p => p.identity), o); }
  private data(m: any, p: any) {
    if (!m || !p) return; const role = roleOf(p);
    if (m.t === 'chat' && typeof m.text === 'string') this.set({ chat: [...this.state.chat, { from: p.name, text: m.text.slice(0, 400), at: Date.now(), team: role === 'producer' }].slice(-200) });
    if (m.t === 'busy' && role === 'producer') { const e = this.entries.get(m.id); if (e) { e.busy = m.on ? p.identity : ''; this.refresh(); } }
    if (m.t === 'air' && role === 'producer' && Array.isArray(m.live)) { const solo = this.rules.solo; this.rules.elsewhere(p.identity, m.live.map(String)); this.endTalk(solo); this.refresh(); }
    if (m.t === 'hi') { this.tellAir(); if (this.rules.solo && role === 'producer') this.sendTeam({ t: 'busy', id: this.rules.solo, on: true }); }
  }
  /** Written chat between the team and the callers. It never goes on air. `to`: one caller only. */
  chat(text: string, to?: string): void {
    const t = text.trim().slice(0, 400); if (!t || !this.room) return; const o = { t: 'chat', text: t, private: !!to };
    if (to) { this.sendTo([to], o); } else void this.room.localParticipant.publishData(enc(o), { reliable: true }).catch(() => {});
    this.set({ chat: [...this.state.chat, { from: 'You', text: t, at: Date.now(), team: true, mine: true, to: to ? this.entries.get(to)?.name : undefined }].slice(-200) });
  }
  async setOpen(open: boolean, title = this.title): Promise<void> {
    const l = this.state.line; if (!l) return; this.title = title; clearInterval(this.beat);
    try { await lineApi(`${l.kind}/${l.id}/${open ? 'open' : 'close'}`, { title }); this.set({ open, error: '' }); if (open) this.beat = window.setInterval(() => { void lineApi(`${l.kind}/${l.id}/open`, { title }).catch(() => {}); }, 30_000); } catch (e: any) { this.set({ error: e.message }); }
  }
  async remove(id: string): Promise<void> { const l = this.state.line; if (!l) return; try { await lineApi(`${l.kind}/${l.id}/remove`, { identity: id }); } catch (e: any) { this.set({ error: e.message }); } }
  leave(): void {
    this.turn++; const l = this.state.line; clearInterval(this.beat); if (l && this.state.open) void lineApi(`${l.kind}/${l.id}/close`, {}).catch(() => {});
    const room = this.room; for (const id of [...this.entries.keys()]) this.lose(id); this.room = null; void room?.disconnect(); this.mic?.stop(); this.mic = null; void this.ctx?.close().catch(() => {}); this.ctx = null;
    this.talkSid = this.showSid = ''; this.rules.reset(); this.set({ line: null, status: 'off', open: false, talking: false, callers: [], team: [], chat: [], error: '' });
  }
}
export const callerRoom = new CallerRoom();
