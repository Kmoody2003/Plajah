/**
 * The caller's side. Their microphone goes to the production team only; to everyone in the room while they are live (so two
 * live callers can talk); and to one producer only during a private talk. LiveKit's server enforces those lists.
 */
import { dec, enc, lineApi, roleOf, type ChatLine, type LineKind } from './callerRoom';
export interface CallState { status: 'connecting' | 'waiting' | 'live' | 'private' | 'ended'; with: string; muted: boolean; camera: boolean; error: string; chat: ChatLine[] }

export class CallerClient {
  state: CallState = { status: 'connecting', with: '', muted: false, camera: false, error: '', chat: [] };
  video: MediaStreamTrack | null = null;
  private room: any = null; private lk: any = null; private mic: MediaStreamTrack | null = null; private els = new Map<string, { a: HTMLAudioElement; show: boolean }>(); private camPub: any = null; private air = new Map<string, Set<string>>(); private soloBy = ''; private gone = false;
  constructor(private kind: LineKind, private id: string, private onChange: (s: CallState) => void) {}
  private set(p: Partial<CallState>) { this.state = { ...this.state, ...p }; this.onChange(this.state); }
  async start(withCamera: boolean): Promise<void> {
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: withCamera ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } : false });
      this.mic = media.getAudioTracks()[0]; this.video = media.getVideoTracks()[0] ?? null; if (this.gone) { this.end(); return; }
      const [g, lk] = await Promise.all([lineApi<{ url: string; token: string }>(`${this.kind}/${this.id}/call`, {}), import('livekit-client')]); if (this.gone) { this.end(); return; }
      this.lk = lk; const room = this.room = new lk.Room({ adaptiveStream: false, dynacast: true, disconnectOnPageLeave: true }), E = lk.RoomEvent;
      room.on(E.TrackSubscribed, (t: any, pub: any, p: any) => { if (t.kind !== 'audio') return; const a = new Audio(), show = pub.trackName === 'show' && roleOf(p) === 'producer'; a.srcObject = new MediaStream([t.mediaStreamTrack]); a.muted = show && !!this.soloBy; void a.play().catch(() => {}); this.els.set(t.sid ?? p.identity, { a, show }); })
        .on(E.TrackUnsubscribed, (t: any, _: any, p: any) => { const k = t.sid ?? p.identity, e = this.els.get(k); if (e) { e.a.srcObject = null; this.els.delete(k); } })
        .on(E.ParticipantConnected, () => this.permissions())
        .on(E.ParticipantDisconnected, (p: any) => { if (p.identity === this.soloBy) this.soloBy = ''; this.air.delete(p.identity); this.permissions(); this.show(); })
        .on(E.DataReceived, (b: Uint8Array, p: any) => this.data(dec(b), p))
        .on(E.Disconnected, () => { if (!this.gone) this.end('The call has ended.'); });
      await room.connect(g.url, g.token, { autoSubscribe: true }); this.permissions();                 // before anything is sent
      if (this.mic) await room.localParticipant.publishTrack(this.mic, { source: lk.Track.Source.Microphone, name: 'mic' });
      if (this.video) this.camPub = await room.localParticipant.publishTrack(this.video, { source: lk.Track.Source.Camera, name: 'camera', simulcast: true });
      this.set({ camera: !!this.video }); this.show(); void room.localParticipant.publishData(enc({ t: 'hi' }), { reliable: true }).catch(() => {});
    } catch (e: any) { this.end(e?.name === 'NotAllowedError' ? 'Your microphone or camera is blocked for this page.' : e?.name === 'NotFoundError' ? 'No microphone or camera was found.' : e?.message || 'The call could not start.'); }
  }
  private get me(): string { return this.room?.localParticipant.identity ?? ''; }
  private get live(): boolean { for (const s of this.air.values()) if (s.has(this.me)) return true; return false; }
  private permissions() {
    const lp = this.room?.localParticipant; if (!lp) return; const all = [...this.room.remoteParticipants.values()] as any[];
    const to = this.soloBy ? [this.soloBy] : all.filter(p => roleOf(p) === 'producer' || this.live).map(p => p.identity);
    lp.setTrackSubscriptionPermissions(false, to.map((participantIdentity: string) => ({ participantIdentity, allowAll: true })));
  }
  private show() { this.els.forEach(e => { if (e.show) e.a.muted = !!this.soloBy; }); const p = this.soloBy && this.room?.remoteParticipants.get(this.soloBy); this.set({ status: p ? 'private' : this.live ? 'live' : 'waiting', with: p?.name ?? '' }); }
  private data(m: any, p: any) {
    if (!m || !p) return; const team = roleOf(p) === 'producer';
    if (m.t === 'chat' && typeof m.text === 'string') this.set({ chat: [...this.state.chat, { from: p.name, text: m.text.slice(0, 400), at: Date.now(), team, to: m.private ? 'you' : undefined }].slice(-200) });
    if (!team) return;                                                                                 // only the team moves callers
    if (m.t === 'solo') { if (m.on) this.soloBy = p.identity; else if (this.soloBy === p.identity) this.soloBy = ''; }
    else if (m.t === 'air' && Array.isArray(m.live)) this.air.set(p.identity, new Set(m.live.map(String))); else return;
    if (this.live) this.soloBy = ''; this.permissions(); this.show();
  }
  say(text: string) { const t = text.trim().slice(0, 400); if (!t || !this.room) return; void this.room.localParticipant.publishData(enc({ t: 'chat', text: t }), { reliable: true }).catch(() => {}); this.set({ chat: [...this.state.chat, { from: 'You', text: t, at: Date.now(), team: false, mine: true }].slice(-200) }); }
  setMuted(m: boolean) { if (this.mic) this.mic.enabled = !m; this.set({ muted: m }); }
  async setCamera(on: boolean) { if (!this.camPub) return; await (on ? this.camPub.unmute() : this.camPub.mute()); this.set({ camera: on }); }
  end(error = ''): void { this.gone = true; const r = this.room; this.room = null; void r?.disconnect(); this.mic?.stop(); this.video?.stop(); this.els.forEach(e => { e.a.srcObject = null; }); this.els.clear(); this.set({ status: 'ended', error }); }
}
