/**
 * Matter casting SENDER: this phone → a Matter Casting Player (Fire TV, LG / Samsung Matter TVs,
 * Android TVs with a Matter agent).
 *
 * A browser cannot speak Matter, so this only does anything inside the Android app built WITH the
 * CSA tv-casting library (native plugin `PlajahMatterSender`,
 * android/app/src/matterSender/kotlin/com/plajah/app/PlajahMatterSenderPlugin.kt). Everywhere else
 * isMatterSenderAvailable() is false and the cast sheet hides its "Matter TVs" section. There are
 * no invented devices: the list is exactly what DNS-SD found on this Wi-Fi.
 *
 * Pairing (first time per TV) is Matter User Directed Commissioning:
 *   • the TV shows a code → `passcodeRequired`; the user types it, submitPasscode() continues;
 *   • or the TV asks for the phone's code → `showPasscode`; the sheet shows it to enter on the TV.
 * After that the TV reconnects without a prompt.
 *
 * Launch: ContentLauncher.LaunchURL. The TV routes it to Plajah's TV app (same vendor id) when that
 * is installed, which gets a plajah.com cast link (castLink) and plays the stream through its TV
 * receiver; a TV endpoint without Plajah gets the raw stream URL.
 */

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ResolvedCastMedia } from './casting/castMedia';

export interface MatterCastingPlayer {
  /** Matter CastingPlayer.deviceId (stable per TV). */
  id: string;
  name: string;
  host: string;
  ipAddresses: string[];
  port: number;
  vendorId?: number;
  productId?: number;
  deviceType?: number;
  isConnected: boolean;
  /** The TV shows the pairing code (commissioner-generated passcode). */
  tvShowsCode: boolean;
}

export type MatterPairing =
  | { step: 'idle' }
  | { step: 'connecting'; deviceId: string }
  /** Type the code the TV is showing. */
  | { step: 'enterTvCode'; deviceId: string }
  /** Enter this phone's code on the TV. */
  | { step: 'showPhoneCode'; deviceId: string; passcode: string }
  /** The TV has no app for Plajah; it may offer to install it. */
  | { step: 'noApp'; deviceId: string };

export interface MatterSenderState {
  available: boolean;
  scanning: boolean;
  players: MatterCastingPlayer[];
  pairing: MatterPairing;
  /** The TV now playing what we sent, if any. */
  castingTo: MatterCastingPlayer | null;
  error: string | null;
}

interface NativePlayer {
  deviceId: string; name: string; host?: string; ipAddresses?: string[]; port?: number;
  vendorId?: number; productId?: number; deviceType?: number; connected?: boolean;
  supportsCommissionerPasscode?: boolean;
}

interface MatterSenderPlugin {
  getStatus(): Promise<{ available: boolean; error?: string | null; vendorId: number; productId: number }>;
  startDiscovery(): Promise<{ players: NativePlayer[] }>;
  stopDiscovery(): Promise<void>;
  getPlayers(): Promise<{ players: NativePlayer[] }>;
  connect(o: { deviceId: string }): Promise<{ connected: boolean; endpointId?: number; plajahApp?: boolean }>;
  submitPasscode(o: { passcode: string }): Promise<void>;
  cancelConnect(): Promise<void>;
  disconnect(o: { deviceId: string }): Promise<void>;
  launchUrl(o: { deviceId: string; plajahUrl: string; mediaUrl: string; displayString?: string }): Promise<{ status: number; plajahApp: boolean; url: string }>;
  playback(o: { deviceId: string; command: 'play' | 'pause' | 'stop' | 'seek'; positionMs?: number }): Promise<{ status: number }>;
  addListener(ev: 'playersChanged', cb: (e: { players: NativePlayer[] }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'showPasscode', cb: (e: { deviceId: string; passcode: string }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'passcodeRequired', cb: (e: { deviceId: string }) => void): Promise<PluginListenerHandle>;
  addListener(ev: 'connectionState', cb: (e: { deviceId: string; state: string; error?: string }) => void): Promise<PluginListenerHandle>;
}

const PLUGIN = 'PlajahMatterSender';

/** Native Android shell with the sender compiled in (stub builds don't register it). */
export function isMatterSenderAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable(PLUGIN);
  } catch { return false; }
}

/** The plajah.com link Plajah's TV app plays (services/tv/matterCastingBridge playCastLink). */
export function castLink(m: ResolvedCastMedia): string {
  const u = new URL('https://plajah.com/');
  u.searchParams.set('type', 'cast');
  u.searchParams.set('src', m.url);
  u.searchParams.set('kind', m.mediaType);
  u.searchParams.set('title', m.title);
  if (m.artist) u.searchParams.set('artist', m.artist);
  if (m.imageUrl) u.searchParams.set('img', m.imageUrl);
  if (!m.live && m.startTime > 1) u.searchParams.set('t', String(Math.floor(m.startTime)));
  return u.toString();
}

const toPlayer = (p: NativePlayer): MatterCastingPlayer => ({
  id: p.deviceId,
  name: p.name || p.host || 'Matter TV',
  host: p.host || '',
  ipAddresses: p.ipAddresses || [],
  port: p.port || 0,
  vendorId: p.vendorId,
  productId: p.productId,
  deviceType: p.deviceType,
  isConnected: !!p.connected,
  tvShowsCode: !!p.supportsCommissionerPasscode,
});

type Listener = (s: MatterSenderState) => void;

class MatterCastingService {
  private plugin: MatterSenderPlugin | null = null;
  private handles: PluginListenerHandle[] = [];
  private listeners = new Set<Listener>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private state: MatterSenderState = {
    available: false, scanning: false, players: [], pairing: { step: 'idle' }, castingTo: null, error: null,
  };

  constructor() {
    this.state.available = isMatterSenderAvailable();
  }

  private native(): MatterSenderPlugin | null {
    if (!this.state.available) return null;
    if (!this.plugin) {
      this.plugin = registerPlugin<MatterSenderPlugin>(PLUGIN);
      void this.wire(this.plugin);
    }
    return this.plugin;
  }

  private async wire(p: MatterSenderPlugin) {
    try {
      this.handles.push(
        await p.addListener('playersChanged', e => this.setPlayers(e.players)),
        await p.addListener('showPasscode', e => this.update({ pairing: { step: 'showPhoneCode', deviceId: e.deviceId, passcode: e.passcode } })),
        await p.addListener('passcodeRequired', e => this.update({ pairing: { step: 'enterTvCode', deviceId: e.deviceId } })),
        await p.addListener('connectionState', e => {
          if (e.state === 'noApp') this.update({ pairing: { step: 'noApp', deviceId: e.deviceId } });
        }),
      );
    } catch (err) { console.warn('[matter-sender] listeners', err); }
  }

  getState(): MatterSenderState { return this.state; }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    l(this.state);
    return () => { this.listeners.delete(l); };
  }

  private update(patch: Partial<MatterSenderState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => { try { l(this.state); } catch { /* */ } });
  }

  private setPlayers(list: NativePlayer[]) {
    const players = (list || []).map(toPlayer);
    const castingTo = this.state.castingTo && (players.find(p => p.id === this.state.castingTo!.id) || this.state.castingTo);
    this.update({ players, castingTo });
  }

  clearError() { if (this.state.error) this.update({ error: null }); }

  /** Browse for Matter TVs for `ms` (the sheet calls this while it is open). */
  async startDiscovery(ms = 30_000): Promise<MatterCastingPlayer[]> {
    const p = this.native();
    if (!p) return [];
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.update({ scanning: true, error: null });
    try {
      const r = await p.startDiscovery();
      this.setPlayers(r.players);
    } catch (e: any) {
      this.update({ scanning: false, error: e?.message || 'Could not look for Matter TVs.' });
      return this.state.players;
    }
    this.scanTimer = setTimeout(() => { void this.stopDiscovery(); }, ms);
    return this.state.players;
  }

  async stopDiscovery(): Promise<void> {
    if (this.scanTimer) { clearTimeout(this.scanTimer); this.scanTimer = null; }
    const p = this.native();
    if (!p || !this.state.scanning) return;
    try { await p.stopDiscovery(); } catch { /* */ }
    this.update({ scanning: false });
  }

  /** Pair (first time) or reconnect. Resolves when the TV is connected; rejects on failure/cancel. */
  async connect(player: MatterCastingPlayer): Promise<void> {
    const p = this.native();
    if (!p) throw new Error('Matter casting needs the Plajah Android app.');
    this.update({ pairing: { step: 'connecting', deviceId: player.id }, error: null });
    try {
      await p.connect({ deviceId: player.id });
      this.update({ pairing: { step: 'idle' } });
      const r = await p.getPlayers().catch(() => null);
      if (r) this.setPlayers(r.players);
    } catch (e: any) {
      this.update({ pairing: { step: 'idle' }, error: e?.message || 'Pairing failed.' });
      throw e;
    }
  }

  /** Commissioner-generated passcode: the code the TV is showing. */
  async submitPasscode(code: string): Promise<void> {
    const p = this.native();
    if (!p) return;
    try { await p.submitPasscode({ passcode: code }); this.update({ pairing: this.state.pairing.step === 'enterTvCode' ? { step: 'connecting', deviceId: this.state.pairing.deviceId } : this.state.pairing }); }
    catch (e: any) { this.update({ error: e?.message || 'The TV did not accept that code.' }); }
  }

  async cancelPairing(): Promise<void> {
    const p = this.native();
    try { await p?.cancelConnect(); } catch { /* */ }
    this.update({ pairing: { step: 'idle' } });
  }

  /** Pair if needed, then LaunchURL. */
  async cast(player: MatterCastingPlayer, media: ResolvedCastMedia): Promise<void> {
    const p = this.native();
    if (!p) throw new Error('Matter casting needs the Plajah Android app.');
    if (!player.isConnected) await this.connect(player);
    const display = media.artist ? `${media.title} · ${media.artist}` : media.title;
    try {
      await p.launchUrl({ deviceId: player.id, plajahUrl: castLink(media), mediaUrl: media.url, displayString: display });
    } catch (e: any) {
      this.update({ error: e?.message || 'The TV did not open it.' });
      throw e;
    }
    const fresh = this.state.players.find(x => x.id === player.id) || { ...player, isConnected: true };
    this.update({ castingTo: fresh, error: null });
  }

  private async command(command: 'play' | 'pause' | 'stop' | 'seek', positionMs?: number): Promise<void> {
    const p = this.native();
    const tv = this.state.castingTo;
    if (!p || !tv) return;
    try { await p.playback({ deviceId: tv.id, command, positionMs }); }
    catch (e: any) { this.update({ error: e?.message || 'The TV did not respond.' }); }
  }

  play() { return this.command('play'); }
  pause() { return this.command('pause'); }
  seek(seconds: number) { return this.command('seek', Math.max(0, seconds) * 1000); }

  /** Stop on the TV and forget it as the cast target (the pairing stays for next time). */
  async stop(): Promise<void> {
    await this.command('stop');
    this.update({ castingTo: null });
  }

  async disconnect(player: MatterCastingPlayer): Promise<void> {
    const p = this.native();
    try { await p?.disconnect({ deviceId: player.id }); } catch { /* */ }
    if (this.state.castingTo?.id === player.id) this.update({ castingTo: null });
  }
}

export const matterCastingService = new MatterCastingService();
