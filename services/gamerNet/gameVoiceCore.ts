// Game voice and party video without React or Firebase — for games that run on their own page (Plajah Motorsport Apex inside
// IframeGameFrame). Gets a LiveKit token from /api/gamer/chat/voice with the player's ID token, publishes the mic
// (audio only), and plays every other player through SpatialVoice so far-away drivers fade out.
//
//   const v = new GameVoiceSession({ apiBase: '', getToken, scope: `rt_${matchId}` });
//   await v.join();                       // asks for the mic (call from a click)
//   v.setListener(pos, forward);          // every frame
//   v.setPeer(uid, pos);                  // per remote player
//   v.setMuted(true); v.leave();
//   await v.setCamera(true);              // turns the camera on (joining first, muted, if voice was off)
//
// The microphone goes through the automatic gate (playkit/live/gate.ts). Nobody's voice reaches a player's live
// stream unless that person turned on "streamers may use my voice" (setStreamOk); voicesForStream() lists them.
//
// The server only grants players of that room who aren't on child accounts, and lists anyone this player has
// blocked; those voices are never played.

import { avPrefs, MicChannel, saveAvPrefs } from '../../playkit/live/mic';
import { SpatialVoice, type SpatialOpts, type Vec3 } from './spatialVoice';

export interface GameVoiceOpts {
  apiBase: string;
  getToken(): Promise<string | null>;
  scope: string;
  spatial?: SpatialOpts;
  onChange?(s: GameVoiceState): void;
  /** Most cameras shown at once (nearest first, see setNearest). */
  maxCameras?: number;
}
export interface GameVoiceState { status: 'off' | 'connecting' | 'on' | 'unavailable' | 'error'; error: string; muted: boolean; peers: string[]; speaking: string[]; camera?: boolean; cameras?: string[]; streamOk?: boolean }

export class GameVoiceSession {
  readonly state: GameVoiceState = { status: 'off', error: '', muted: false, peers: [], speaking: [] };
  private room: any = null;
  /** The gated microphone; the live stream uses the same one, so one mute covers both. */
  mic: MicChannel | null = null;
  cameraTrack: MediaStreamTrack | null = null;
  private cams = new Map<string, MediaStreamTrack>();
  private voices = new Map<string, MediaStreamTrack>();
  private onAir = new Set<string>();
  private near: string[] = [];
  private lk: any = null;
  private space: SpatialVoice | null = null;
  private exclude = new Set<string>();
  private o: GameVoiceOpts;

  constructor(o: GameVoiceOpts) { this.o = o; }

  private set(p: Partial<GameVoiceState>) { Object.assign(this.state, p); this.o.onChange?.({ ...this.state }); }

  async join(opts: { muted?: boolean } = {}): Promise<void> {
    if (this.room || this.state.status === 'connecting') return;
    this.set({ status: 'connecting', error: '', ...(opts.muted ? { muted: true } : {}) });
    try {
      const token = await this.o.getToken();
      if (!token) { this.set({ status: 'error', error: 'Sign in to use voice' }); return; }
      const res = await fetch(`${this.o.apiBase}/api/gamer/chat/voice`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ scope: this.o.scope }),
      });
      const g = await res.json().catch(() => ({}));
      if (!res.ok) { this.set({ status: res.status === 503 || res.status === 404 ? 'unavailable' : 'error', error: g?.error || `Voice failed (${res.status})` }); return; }
      this.exclude = new Set<string>(Array.isArray(g.exclude) ? g.exclude : []);

      const [lk, mic] = await Promise.all([import('livekit-client'), MicChannel.open()]);
      this.lk = lk; this.mic = mic; mic.setMuted(this.state.muted);
      this.space = new SpatialVoice(this.o.spatial);
      const room = new lk.Room({ adaptiveStream: false, dynacast: true, disconnectOnPageLeave: true });
      this.room = room;
      const E = lk.RoomEvent;
      room
        .on(E.TrackSubscribed, (track: any, _pub: any, p: any) => {
          if (this.exclude.has(p.identity)) { _pub.setSubscribed(false); return; }
          if (track.kind === 'video') { this.cams.set(p.identity, track.mediaStreamTrack); this.camsChanged(); this.pickCameras(); return; }
          this.voices.set(p.identity, track.mediaStreamTrack);
          this.space?.add(p.identity, new MediaStream([track.mediaStreamTrack]));
          if (!this.state.peers.includes(p.identity)) this.set({ peers: [...this.state.peers, p.identity] });
        })
        .on(E.TrackUnsubscribed, (t: any, _pub: any, p: any) => { if (t.kind === 'video') { this.cams.delete(p.identity); this.camsChanged(); return; } this.voices.delete(p.identity); this.space?.remove(p.identity); })
        .on(E.TrackUnpublished, () => this.pickCameras())
        .on(E.TrackMuted, (pub: any, p: any) => { if (pub.kind === 'video' && this.cams.delete(p.identity)) this.camsChanged(); })
        .on(E.ParticipantConnected, () => { if (this.state.streamOk) this.tellStreamOk(); })
        .on(E.DataReceived, (data: Uint8Array, p: any, _k: any, topic?: string) => {
          if (topic !== 'plajah.onair' || !p) return;
          if (data[0] === 1 && !this.exclude.has(p.identity)) this.onAir.add(p.identity); else this.onAir.delete(p.identity);
          this.set({});
        })
        .on(E.ParticipantDisconnected, (p: any) => { this.space?.remove(p.identity); this.voices.delete(p.identity); this.onAir.delete(p.identity); if (this.cams.delete(p.identity)) this.camsChanged(); this.set({ peers: this.state.peers.filter(x => x !== p.identity) }); })
        .on(E.ActiveSpeakersChanged, (ps: any[]) => this.set({ speaking: ps.map(x => x.identity).filter((id: string) => !this.exclude.has(id)) }))
        .on(E.Disconnected, () => { if (this.room === room) this.teardown('off'); });
      await room.connect(g.url, g.token, { autoSubscribe: true });
      if (this.room !== room) { await room.disconnect(); return; }
      if (this.mic) await room.localParticipant.publishTrack(this.mic.track, { source: lk.Track.Source.Microphone, name: 'mic', dtx: true, red: true } as any);
      this.mic?.setMuted(this.state.muted);      // publishing switches the track back on: shut it again
      this.space.resume();
      this.set({ status: 'on' });
    } catch (e: any) {
      this.teardown('error', e?.message || 'Could not start voice — check your microphone');
    }
  }

  setMuted(m: boolean): void { this.mic?.setMuted(m); this.set({ muted: m }); }

  /** Party video. From off, this joins the room with the microphone muted: turning a camera on never opens a mic. */
  async setCamera(on: boolean): Promise<void> {
    if (!on) {
      const t = this.cameraTrack; this.cameraTrack = null;
      if (t) { void this.room?.localParticipant.unpublishTrack(t, true).catch(() => {}); t.stop(); }
      this.set({ camera: false }); return;
    }
    if (this.cameraTrack) return;
    if (!this.room) { await this.join({ muted: true }); if (this.state.status !== 'on') return; }
    try {
      const id = avPrefs().cam;
      const s = await navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { ideal: id } } : {}), width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } } });
      const t = s.getVideoTracks()[0];
      if (!this.room) { t.stop(); return; }
      this.cameraTrack = t; t.contentHint = 'motion'; t.addEventListener('ended', () => { if (this.cameraTrack === t) void this.setCamera(false); });
      this.set({ camera: true }); saveAvPrefs({ ready: true });
      // Small and lowest priority: on a thin line the game's own traffic and the voices go first.
      await this.room.localParticipant.publishTrack(t, { source: this.lk.Track.Source.Camera, name: 'camera', simulcast: false, videoCodec: 'h264',
        videoEncoding: { maxBitrate: 220_000, maxFramerate: 15, priority: 'very-low' }, degradationPreference: 'balanced' } as any);
    } catch (e: any) { this.cameraTrack?.stop(); this.cameraTrack = null; this.set({ camera: false, error: e?.name === 'NotAllowedError' ? 'The camera is blocked for this page' : e?.message || 'No camera found' }); }
  }
  cameraOf(uid: string): MediaStreamTrack | null { return this.cams.get(uid) ?? null; }
  /** Players by distance, nearest first: in a full world only the nearest cameras are fetched. */
  setNearest(uids: string[]): void { if (uids.length === this.near.length && uids.every((u, i) => u === this.near[i])) return; this.near = uids; this.pickCameras(); }
  private pickCameras(): void {
    const room = this.room; if (!room) return;
    const ps = [...room.remoteParticipants.values()] as any[], rank = (id: string) => { const i = this.near.indexOf(id); return i < 0 ? 1e6 : i; };
    const withCam = ps.filter(p => !this.exclude.has(p.identity) && [...p.videoTrackPublications.values()].length).sort((a, b) => rank(a.identity) - rank(b.identity));
    const max = this.o.maxCameras ?? 6;
    withCam.forEach((p, i) => { for (const pub of p.videoTrackPublications.values()) if (pub.isDesired !== (i < max)) pub.setSubscribed(i < max); });
  }
  private camsChanged(): void { this.set({ cameras: [...this.cams.keys()] }); }

  /** May people who stream this session put my voice on their stream? Off until the player says yes. */
  setStreamOk(ok: boolean): void { this.set({ streamOk: ok }); this.tellStreamOk(); }
  private tellStreamOk(): void { void this.room?.localParticipant.publishData(new Uint8Array([this.state.streamOk ? 1 : 0]), { reliable: true, topic: 'plajah.onair' }).catch(() => {}); }
  /** The voices whose owners agreed, for a live stream. */
  voicesForStream(): Map<string, MediaStreamTrack> { return new Map([...this.voices].filter(([id]) => this.onAir.has(id) && !this.exclude.has(id))); }
  setListener(pos: Vec3, forward?: Vec3): void { this.space?.setListener(pos, forward); }
  setPeer(uid: string, pos: Vec3 | null): void { this.space?.setPeer(uid, pos); }
  inRange(): string[] { return this.space?.inRange() ?? []; }

  private teardown(status: GameVoiceState['status'], error = ''): void {
    const room = this.room; this.room = null;
    void room?.disconnect?.().catch?.(() => {});
    this.mic?.close(); this.mic = null;
    this.cameraTrack?.stop(); this.cameraTrack = null; this.cams.clear(); this.voices.clear(); this.onAir.clear(); this.near = [];
    this.space?.dispose(); this.space = null;
    this.set({ status, error, peers: [], speaking: [], camera: false, cameras: [] });
  }

  leave(): void { this.teardown('off'); }
}
