/**
 * Unified Casting Service for Plajah & Chora
 *
 * Every path here is one a browser can actually complete:
 *
 *  1. Google Cast: Chromecast, Google TV, Nest Hub / Audio, Android TV, speaker groups, and TVs
 *     with Chromecast built in (Sony, TCL, Hisense, Vizio, Philips…). Chrome / Edge only. The
 *     browser's own device picker opens, then the REAL stream URL is loaded on the receiver,
 *     picking up at the current position. Inside the Android app the web Cast SDK cannot run (an
 *     Android WebView has no Cast media router), so there the sheet lists Cast devices from the
 *     app's own Cast plugin (PlajahSpeakers, services/speakerGroupsBridge) and loads the stream
 *     through it: castToNativeCast().
 *  2. AirPlay: Safari on Mac / iPhone / iPad. Apple TV, HomePod, and the many AirPlay 2 TVs
 *     (Samsung 2018+, LG 2019+, Vizio, Sony, Roku). Uses the playing element's AirPlay picker.
 *  3. Nearby devices (W3C Remote Playback): Chrome on Android hands the playing element to a
 *     Cast / nearby TV through the system picker.
 *  4. Plajah on your TV: any TV running the Plajah app or plajah.com (Samsung Tizen, LG webOS,
 *     Fire TV, Android / Google TV) via the existing TV receiver mesh
 *     (services/tv/tvReceiverService). Same account = listed automatically; another account =
 *     pair with the code shown on the TV.
 *  5. Matter TVs (Android app only): Fire TV, LG / Samsung Matter TVs. The native Matter casting
 *     sender (services/matterCastingService, PlajahMatterSender) discovers them on the Wi-Fi, pairs
 *     with the code on the TV, and sends ContentLauncher.LaunchURL. Hidden where the sender is not
 *     built in (web, iOS, an APK without the CSA library).
 *
 * Removed on purpose: the Samsung "Smart View by IP" sender (a ws:// socket from an https page is
 * blocked as mixed content, and it reported "Connected" even when nothing played) and the browser
 * "Matter" sender (a browser cannot speak Matter; it posted to a BroadcastChannel and the device
 * list was invented). Samsung TVs are reached through AirPlay or Plajah on your TV; Matter TVs
 * through the native sender in the Android app, or Plajah on your TV.
 */

import { googleCastService } from '../googleCastService';
import {
  resolveCastMedia, findPlayingMediaElement, supportsAirPlay, supportsRemotePlayback, isChromiumBrowser,
  type CastMediaInput,
} from './castMedia';
import type { TvTarget } from '../tv/tvReceiverService';
import {
  speakers, isSpeakerPickerSupported, onSessionChanged, onMediaStatus,
  type SpeakerRoute, type SpeakerSession,
} from '../speakerGroupsBridge';
import { matterCastingService, isMatterSenderAvailable, type MatterCastingPlayer } from '../matterCastingService';

export type CastProtocol = 'google_cast' | 'airplay' | 'remote_playback' | 'plajah_tv' | 'matter';

export type CastDeviceType = 'tv' | 'speaker' | 'display' | 'soundbar' | 'group';

export interface CastDevice {
  id: string;
  name: string;
  protocol: CastProtocol;
  type: CastDeviceType;
  model?: string;
  location?: string;
  isGroup: boolean;
  status: 'available' | 'connecting' | 'connected' | 'error';
  volume: number;      // 0.0 - 1.0
  isMuted: boolean;
}

export interface CastAbilities {
  /** Cast SDK is usable (Chromium). `googleCastReady` flips true once the SDK has loaded. */
  googleCast: boolean;
  /** Android app: Google Cast through the native PlajahSpeakers plugin (the web SDK can't run there). */
  nativeCast: boolean;
  googleCastReady: boolean;
  airplay: boolean;
  remotePlayback: boolean;
  /** Native Matter casting sender is built into this app (Android only). */
  matter: boolean;
}

export interface UnifiedCastingState {
  isAvailable: boolean;
  isCasting: boolean;
  /** A handoff is being set up (picker open, loading on the TV). */
  isConnecting: boolean;
  activeDevice: CastDevice | null;
  abilities: CastAbilities;
  volume: number;
  isMuted: boolean;
  currentTime: number;
  duration: number;
  /** Google Cast receiver is paused. */
  remotePaused: boolean;
  /** Last failure, in words the hub can show. Cleared on the next attempt. */
  lastError: string | null;
  currentMedia: CastMediaInput | null;
}

/**
 * How a successful cast plays out locally:
 *  'remote' — the TV fetched the stream itself; pause this device so they don't double up.
 *  'routed' — this device's player is being sent to the TV (AirPlay / Remote Playback); keep it.
 */
export type CastHandoff = 'remote' | 'routed';

type CastingListener = (state: UnifiedCastingState) => void;

const NOTHING_TO_CAST = 'Nothing castable is playing yet. Start a song or video, then cast.';

class UnifiedCastingService {
  private listeners: Set<CastingListener> = new Set();
  private syncInterval: any = null;
  private activeTvTarget: TvTarget | null = null;
  private routedEl: HTMLMediaElement | null = null;
  private wired = new WeakSet<HTMLMediaElement>();
  /** The active google_cast device runs through the native plugin, not the web SDK. */
  private nativeCastActive = false;
  private nativeVolumeBeforeMute = 1;

  private state: UnifiedCastingState = {
    isAvailable: true,
    isCasting: false,
    isConnecting: false,
    activeDevice: null,
    abilities: { googleCast: false, nativeCast: false, googleCastReady: false, airplay: false, remotePlayback: false, matter: false },
    volume: 1.0,
    isMuted: false,
    currentTime: 0,
    duration: 0,
    remotePaused: false,
    lastError: null,
    currentMedia: null,
  };

  constructor() {
    if (typeof window !== 'undefined') this.init();
  }

  private init() {
    const nativeCast = isSpeakerPickerSupported();
    this.state.abilities = {
      // In the Android app the web SDK never loads (no media router in a WebView), even though the
      // WebView's user agent says Chrome.
      googleCast: isChromiumBrowser() && !nativeCast,
      nativeCast,
      googleCastReady: googleCastService.isSdkReady(),
      airplay: supportsAirPlay(),
      remotePlayback: supportsRemotePlayback(),
      matter: isMatterSenderAvailable(),
    };

    // The Matter TV we cast to went away / was stopped from the sheet's Matter section.
    if (this.state.abilities.matter) {
      matterCastingService.subscribe((m) => {
        const active = this.state.activeDevice;
        if (active?.protocol === 'matter' && !m.castingTo) {
          this.updateState({ isCasting: false, activeDevice: null });
        }
      });
    }

    if (nativeCast) this.wireNativeCast();

    // Google Cast session state → hub state. Also covers a session joined from Chrome's own cast
    // button or auto-rejoined after a reload.
    googleCastService.subscribe((g) => {
      if (this.nativeCastActive) return;
      const ready = googleCastService.isSdkReady();
      if (ready !== this.state.abilities.googleCastReady) {
        this.state.abilities = { ...this.state.abilities, googleCastReady: ready };
      }
      if (g.connectionState === 'CONNECTED' && g.deviceName) {
        const active = this.state.activeDevice;
        const isGoogle = active?.protocol === 'google_cast';
        if (!isGoogle || active?.name !== g.deviceName || !this.state.isCasting) {
          if (!this.state.isConnecting || isGoogle) {
            this.updateState({
              isCasting: true,
              activeDevice: this.googleDevice(g.deviceName, 'connected', g.volume, g.isMuted),
            });
          }
        }
        this.updateState({ volume: g.volume, isMuted: g.isMuted, currentTime: g.currentTime, duration: g.duration, remotePaused: g.isPaused });
      } else if (this.state.activeDevice?.protocol === 'google_cast' && g.connectionState !== 'CONNECTING' && !this.state.isConnecting) {
        this.updateState({ isCasting: false, activeDevice: null });
        this.stopSync();
      } else {
        this.notify();
      }
    });
  }

  private googleDevice(name: string, status: CastDevice['status'], volume = 1, isMuted = false): CastDevice {
    return {
      id: `gcast:${name}`, name, protocol: 'google_cast', type: 'display', isGroup: false,
      status, volume, isMuted, model: 'Google Cast',
    };
  }

  public getState(): UnifiedCastingState {
    return { ...this.state };
  }

  public subscribe(listener: CastingListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => { this.listeners.delete(listener); };
  }

  private notify() {
    const s = this.getState();
    this.listeners.forEach((l) => { try { l(s); } catch { /* listener error */ } });
  }

  private updateState(updates: Partial<UnifiedCastingState>) {
    this.state = { ...this.state, ...updates };
    this.notify();
  }

  public clearError() {
    if (this.state.lastError) this.updateState({ lastError: null });
  }

  /** Warm the Cast SDK so the first tap opens the picker straight away. */
  public async prepare(): Promise<void> {
    if (!this.state.abilities.googleCast) return;
    const ready = await googleCastService.waitForSdk(4000);
    if (ready !== this.state.abilities.googleCastReady) {
      this.updateState({ abilities: { ...this.state.abilities, googleCastReady: ready } });
    }
  }

  // ── 1. Google Cast ──────────────────────────────────────────────────────────

  /** Opens Chrome's device picker (if not already connected), then plays the media on it. */
  public async castWithGoogle(media: CastMediaInput): Promise<CastHandoff | null> {
    const resolved = resolveCastMedia(media);
    if (!resolved) { this.updateState({ lastError: NOTHING_TO_CAST }); return null; }
    this.updateState({ isConnecting: true, lastError: null, currentMedia: media });
    try {
      await googleCastService.loadMedia(resolved);
      const g = googleCastService.getState();
      this.activeTvTarget = null;
      this.updateState({
        isConnecting: false,
        isCasting: true,
        activeDevice: this.googleDevice(g.deviceName || 'Cast device', 'connected', g.volume, g.isMuted),
      });
      this.startSync();
      return 'remote';
    } catch (e: any) {
      const msg = e?.message || 'Google Cast could not start.';
      const cancelled = /No Cast device was picked/.test(msg);
      this.updateState({
        isConnecting: false,
        lastError: cancelled
          ? (googleCastService.isSdkReady() ? null : 'Google Cast is not available in this browser. Use Chrome or Edge, or pick another option.')
          : msg,
      });
      return null;
    }
  }

  // ── 1b. Google Cast through the Android app's native plugin ─────────────────

  private wireNativeCast() {
    onSessionChanged((sess: SpeakerSession) => {
      if (!this.nativeCastActive) return;
      const gone = sess.state === 'ended' || sess.state === 'failed'
        || (!sess.connected && !['starting', 'resuming', 'suspended'].includes(sess.state));
      if (gone && !this.state.isConnecting) {
        this.nativeCastActive = false;
        if (this.state.activeDevice?.protocol === 'google_cast') this.updateState({ isCasting: false, activeDevice: null });
      } else if (typeof sess.volume === 'number') {
        this.updateState({ volume: sess.volume });
      }
    });
    onMediaStatus((m) => {
      if (!this.nativeCastActive) return;
      this.updateState({
        currentTime: (m.positionMs || 0) / 1000,
        duration: (m.durationMs || 0) / 1000,
        remotePaused: m.playerState === 'paused',
        isMuted: !!m.muted,
      });
    });
  }

  /** Resolves once the native Cast session on [routeId] is connected (or rejects after a timeout). */
  private waitForNativeSession(routeId: string, ms = 25_000): Promise<void> {
    return new Promise((resolve, reject) => {
      let done = false;
      let off: () => void = () => {};
      const finish = (err?: Error) => {
        if (done) return;
        done = true; clearTimeout(timer); off();
        if (err) reject(err); else resolve();
      };
      const check = (s: SpeakerSession | null) => {
        if (!s) return;
        if (s.connected && (!s.routeId || s.routeId === routeId) && ['current', 'started', 'resuming'].includes(s.state)) finish();
        else if (s.state === 'failed') finish(new Error('The Cast device did not accept the connection.'));
      };
      const timer = setTimeout(() => finish(new Error('The Cast device did not answer. Check it is on this Wi-Fi.')), ms);
      off = onSessionChanged(check);
      void speakers.getState().then(check);
    });
  }

  /** Android app: connect to a Cast device found by the native plugin and play the stream on it. */
  public async castToNativeCast(route: SpeakerRoute, media: CastMediaInput): Promise<CastHandoff | null> {
    const resolved = resolveCastMedia(media);
    if (!resolved) { this.updateState({ lastError: NOTHING_TO_CAST }); return null; }
    this.updateState({ isConnecting: true, lastError: null, currentMedia: media });
    try {
      if (this.state.activeDevice?.protocol === 'matter') await matterCastingService.stop();
      this.nativeCastActive = true;
      const picked = await speakers.selectRoute(route.id);
      if (!picked) throw new Error(`Could not connect to ${route.name}.`);
      await this.waitForNativeSession(route.id);
      const ok = await speakers.loadMedia({
        url: resolved.url,
        contentType: resolved.contentType,
        title: resolved.title,
        artist: resolved.artist,
        album: resolved.album,
        artworkUrl: resolved.imageUrl,
        startTimeMs: resolved.live ? 0 : Math.round(resolved.startTime * 1000),
        isLive: resolved.live,
        autoplay: true,
      });
      if (!ok) throw new Error(`${route.name} could not play this stream.`);
      this.activeTvTarget = null;
      this.updateState({
        isConnecting: false,
        isCasting: true,
        remotePaused: false,
        volume: route.volume ?? this.state.volume,
        activeDevice: {
          id: `gcast:${route.id}`, name: route.name, protocol: 'google_cast',
          type: route.isGroup ? 'group' : route.deviceType === 'tv' ? 'tv' : 'speaker',
          isGroup: route.isGroup, status: 'connected', volume: route.volume ?? 1, isMuted: false, model: 'Google Cast',
        },
      });
      return 'remote';
    } catch (e: any) {
      this.nativeCastActive = false;
      void speakers.deselect();
      this.updateState({ isConnecting: false, lastError: e?.message || 'Google Cast could not start.' });
      return null;
    }
  }

  // ── 2. AirPlay (Safari) ─────────────────────────────────────────────────────

  public openAirPlay(media: CastMediaInput): void {
    const el = findPlayingMediaElement(media.mediaType || 'audio');
    if (!el || typeof (el as any).webkitShowPlaybackTargetPicker !== 'function') {
      this.updateState({ lastError: el ? 'AirPlay is not available for this player.' : NOTHING_TO_CAST });
      return;
    }
    this.updateState({ lastError: null, currentMedia: media });
    try { el.setAttribute('x-webkit-airplay', 'allow'); } catch { /* */ }
    this.wireRouted(el, 'airplay');
    try { (el as any).webkitShowPlaybackTargetPicker(); }
    catch { this.updateState({ lastError: 'The AirPlay picker could not open.' }); }
  }

  // ── 3. Nearby devices (W3C Remote Playback, Chrome on Android) ──────────────

  public async openRemotePlayback(media: CastMediaInput): Promise<void> {
    const el = findPlayingMediaElement(media.mediaType || 'audio');
    const remote = (el as any)?.remote;
    if (!el || !remote?.prompt) {
      this.updateState({ lastError: el ? 'Nearby-device casting is not available in this browser.' : NOTHING_TO_CAST });
      return;
    }
    this.updateState({ lastError: null, currentMedia: media });
    try { (el as any).disableRemotePlayback = false; } catch { /* */ }
    this.wireRouted(el, 'remote_playback');
    try {
      await remote.prompt();
    } catch (e: any) {
      const name = e?.name || '';
      if (name === 'NotAllowedError' || name === 'AbortError') return; // closed the picker
      this.updateState({
        lastError: name === 'NotFoundError'
          ? 'No nearby TV or speaker was found on this Wi-Fi.'
          : name === 'NotSupportedError'
            ? 'This stream cannot be sent to a nearby device. Try Google Cast or Plajah on your TV.'
            : (e?.message || 'Nearby-device casting failed.'),
      });
    }
  }

  /** Track AirPlay / Remote Playback connect + disconnect on the routed element. */
  private wireRouted(el: HTMLMediaElement, protocol: 'airplay' | 'remote_playback') {
    this.routedEl = el;
    if (this.wired.has(el)) return;
    this.wired.add(el);
    const label = protocol === 'airplay' ? 'AirPlay' : 'Nearby device';
    const on = () => this.updateState({
      isCasting: true, isConnecting: false, lastError: null,
      activeDevice: { id: protocol, name: label, protocol, type: 'tv', isGroup: false, status: 'connected', volume: el.volume, isMuted: el.muted },
    });
    const off = () => {
      if (this.state.activeDevice?.protocol === protocol) this.updateState({ isCasting: false, activeDevice: null });
    };
    if (protocol === 'airplay') {
      el.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
        (el as any).webkitCurrentPlaybackTargetIsWireless ? on() : off();
      });
    } else {
      const remote = (el as any).remote;
      remote?.addEventListener?.('connecting', () => this.updateState({ isConnecting: true }));
      remote?.addEventListener?.('connect', on);
      remote?.addEventListener?.('disconnect', () => { this.updateState({ isConnecting: false }); off(); });
    }
  }

  // ── 4. Plajah on your TV (TV receiver mesh) ─────────────────────────────────

  public async sendToPlajahTv(target: TvTarget, media: CastMediaInput): Promise<CastHandoff | null> {
    const resolved = resolveCastMedia(media);
    if (!resolved) { this.updateState({ lastError: NOTHING_TO_CAST }); return null; }
    this.updateState({ isConnecting: true, lastError: null, currentMedia: media });
    try {
      const tv = await import('../tv/tvReceiverService');
      const sourceLabel = 'your phone';
      const duty = resolved.mediaType === 'video'
        ? {
            dutyType: 'REELLO_VIDEO' as const,
            title: resolved.title,
            subtitle: resolved.artist,
            sourceData: { videoUrl: resolved.url, videoTitle: resolved.title, thumbnail: resolved.imageUrl, sourceLabel },
          }
        : {
            dutyType: 'CHORA_PLAYLIST' as const,
            title: resolved.title,
            subtitle: resolved.artist,
            sourceData: {
              tracks: [{ id: resolved.url, title: resolved.title, artist: resolved.artist || 'Plajah', url: resolved.url, coverImage: resolved.imageUrl }],
              currentTrackIndex: 0,
              sourceLabel,
            },
          };
      await tv.sendDutyToTv(target, duty as any);
      if (this.state.activeDevice?.protocol === 'google_cast' && this.nativeCastActive) { this.nativeCastActive = false; void speakers.stop(); void speakers.deselect(); }
      else if (this.state.activeDevice?.protocol === 'google_cast') googleCastService.disconnect();
      this.activeTvTarget = target;
      this.updateState({
        isConnecting: false,
        isCasting: true,
        activeDevice: {
          id: `tv:${target.deviceId}`, name: target.name, protocol: 'plajah_tv', type: 'tv', isGroup: false,
          status: 'connected', volume: 1, isMuted: false, model: 'Plajah TV',
        },
      });
      return 'remote';
    } catch (e: any) {
      this.updateState({ isConnecting: false, lastError: e?.message || 'Could not reach that TV.' });
      return null;
    }
  }

  // ── 5. Matter TVs (native sender, Android app) ──────────────────────────────

  /** Pairs on first use (the sheet shows the passcode step), then launches the stream on the TV. */
  public async castToMatter(player: MatterCastingPlayer, media: CastMediaInput): Promise<CastHandoff | null> {
    if (!this.state.abilities.matter) { this.updateState({ lastError: 'Matter casting needs the Plajah Android app.' }); return null; }
    const resolved = resolveCastMedia(media);
    if (!resolved) { this.updateState({ lastError: NOTHING_TO_CAST }); return null; }
    this.updateState({ isConnecting: true, lastError: null, currentMedia: media });
    try {
      await matterCastingService.cast(player, resolved);
      const prev = this.state.activeDevice;
      if (prev?.protocol === 'google_cast' && this.nativeCastActive) { this.nativeCastActive = false; void speakers.stop(); void speakers.deselect(); }
      else if (prev?.protocol === 'google_cast') googleCastService.disconnect();
      this.activeTvTarget = null;
      this.updateState({
        isConnecting: false,
        isCasting: true,
        remotePaused: false,
        activeDevice: {
          id: `matter:${player.id}`, name: player.name, protocol: 'matter', type: 'tv', isGroup: false,
          status: 'connected', volume: 1, isMuted: false, model: 'Matter',
        },
      });
      return 'remote';
    } catch (e: any) {
      matterCastingService.clearError();
      this.updateState({ isConnecting: false, lastError: e?.message || 'The Matter TV did not respond.' });
      return null;
    }
  }

  // ── Stop / volume ───────────────────────────────────────────────────────────

  public async stopCasting(): Promise<void> {
    const active = this.state.activeDevice;
    if (active?.protocol === 'google_cast' && this.nativeCastActive) {
      this.nativeCastActive = false;
      await speakers.stop();
      await speakers.deselect();
    } else if (active?.protocol === 'google_cast') {
      googleCastService.disconnect();
    } else if (active?.protocol === 'plajah_tv' && this.activeTvTarget) {
      try {
        const tv = await import('../tv/tvReceiverService');
        await tv.sendDutyToTv(this.activeTvTarget, tv.STANDBY_DUTY);
      } catch { /* TV gone — drop it locally anyway */ }
      this.activeTvTarget = null;
    } else if (active?.protocol === 'matter') {
      await matterCastingService.stop();
    } else if (active?.protocol === 'airplay' && this.routedEl) {
      // The web cannot drop an AirPlay route itself; reopen the picker so the user taps this device.
      try { (this.routedEl as any).webkitShowPlaybackTargetPicker?.(); } catch { /* */ }
      return;
    } else if (active?.protocol === 'remote_playback' && this.routedEl) {
      try { await (this.routedEl as any).remote?.prompt?.(); } catch { /* */ }
      return;
    }
    this.stopSync();
    this.updateState({ isCasting: false, isConnecting: false, activeDevice: null });
  }

  public get canControlVolume(): boolean {
    return this.state.activeDevice?.protocol === 'google_cast';
  }

  public setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.updateState({ volume: clamped, isMuted: clamped === 0 });
    if (this.state.activeDevice?.protocol !== 'google_cast') return;
    if (this.nativeCastActive) void speakers.setVolume(clamped);
    else googleCastService.setVolume(clamped);
  }

  public toggleMute(): void {
    const nextMute = !this.state.isMuted;
    this.updateState({ isMuted: nextMute });
    if (this.state.activeDevice?.protocol !== 'google_cast') return;
    if (this.nativeCastActive) {
      // The native plugin has no mute: drop to 0 and restore.
      if (nextMute) { this.nativeVolumeBeforeMute = this.state.volume || 1; void speakers.setVolume(0); }
      else void speakers.setVolume(this.nativeVolumeBeforeMute);
    } else googleCastService.setMuted(nextMute);
  }

  public togglePlayPause(): void {
    const p = this.state.activeDevice?.protocol;
    if (p === 'google_cast' && this.nativeCastActive) {
      const paused = !this.state.remotePaused;
      this.updateState({ remotePaused: paused });
      void (paused ? speakers.pause() : speakers.play());
    } else if (p === 'google_cast') googleCastService.togglePlayPause();
    else if (p === 'matter') {
      const paused = !this.state.remotePaused;
      this.updateState({ remotePaused: paused });
      void (paused ? matterCastingService.pause() : matterCastingService.play());
    }
  }

  public updatePlaybackProgress(currentTime: number, duration: number): void {
    this.updateState({ currentTime, duration });
  }

  private startSync() {
    this.stopSync();
    this.syncInterval = setInterval(() => {
      if (this.state.isCasting && this.state.activeDevice?.protocol === 'google_cast') {
        const g = googleCastService.getState();
        this.updateState({ currentTime: g.currentTime, duration: g.duration, volume: g.volume, isMuted: g.isMuted });
      }
    }, 1000);
  }

  private stopSync() {
    if (this.syncInterval) { clearInterval(this.syncInterval); this.syncInterval = null; }
  }
}

export const unifiedCastingService = new UnifiedCastingService();
