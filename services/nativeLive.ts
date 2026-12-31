// nativeLive — the Android app's native Go Live camera (PlajahCamera plugin → PlajahLiveCamera.kt).
//
// In the app, Simple mode goes live without the WebView's camera at all: the phone's own camera feeds
// the hardware H.264 encoder and publishes RTMP straight to our origin (no canvas, no MediaRecorder,
// no server transcode). The page stays on top (transparent) for chat and controls; zoom walks the
// phone's lenses (.5 ultra-wide → 1 → telephoto) in one control.
//
// The server still owns who may publish: a WebSocket to the relay with {native:true} checks the host,
// hands back a signed origin URL, and keeps streams/{id}.muxLive in step (connecting → live →
// reconnecting → ended), so viewers behave exactly as with the WebView path.
//
// Everywhere else (browsers, older APKs) nativeLiveAvailable() is false and nothing here runs.

import { relayOrigin, type MuxRelayStatus } from './liveMuxRelay';

export interface NativeLiveStatus {
  open: boolean;
  facing?: 'front' | 'back';
  zoom?: number;
  zoomMin?: number;
  zoomMax?: number;
  torch?: boolean;
  streaming?: boolean;
  fps?: number;
}

type Listener = { remove: () => Promise<void> | void };
type Plugin = {
  isAvailable(): Promise<{ available: boolean; live?: boolean }>;
  openLive(o: { front: boolean; fps: number }): Promise<NativeLiveStatus>;
  liveStatus(): Promise<NativeLiveStatus>;
  setLiveZoom(o: { value: number }): Promise<{ zoom: number }>;
  flipLive(): Promise<NativeLiveStatus>;
  setLiveTorch(o: { on: boolean }): Promise<{ torch: boolean }>;
  setLiveMute(o: { audio?: boolean; video?: boolean }): Promise<void>;
  startLive(o: { url: string; record: boolean }): Promise<NativeLiveStatus>;
  stopLive(): Promise<{ path: string | null; bytes?: number }>;
  closeLive(): Promise<void>;
  saveLiveToGallery(o: { path: string }): Promise<{ uri: string }>;
  addListener(event: string, fn: (d: any) => void): Promise<Listener> | Listener;
};

function plugin(): Plugin | null {
  return (globalThis as any).Capacitor?.Plugins?.PlajahCamera ?? null;
}

let availability: Promise<boolean> | null = null;
/** True only inside an APK that has the native Go Live camera. */
export function nativeLiveAvailable(): Promise<boolean> {
  if (!availability) {
    const p = plugin();
    availability = !p ? Promise.resolve(false) : p.isAvailable().then(r => r.live === true).catch(() => false);
  }
  return availability;
}

export const openNativeLive = (front: boolean, fps: number) => plugin()!.openLive({ front, fps });
export const closeNativeLive = () => plugin()?.closeLive().catch(() => {}) ?? Promise.resolve();
export const flipNativeLive = () => plugin()!.flipLive();
export const setNativeTorch = (on: boolean) => plugin()!.setLiveTorch({ on }).then(r => r.torch).catch(() => false);
export const setNativeMute = (o: { audio?: boolean; video?: boolean }) => plugin()?.setLiveMute(o).catch(() => {});
export const saveNativeToGallery = (path: string) => plugin()!.saveLiveToGallery({ path });

/** Pinch-rate zoom: coalesce to one native call in flight, always landing on the latest value. */
let zoomBusy = false;
let zoomWant: number | null = null;
export function setNativeZoom(v: number, onApplied?: (z: number) => void) {
  zoomWant = v;
  if (zoomBusy) return;
  const p = plugin();
  if (!p) return;
  zoomBusy = true;
  const step = () => {
    const z = zoomWant; zoomWant = null;
    if (z == null) { zoomBusy = false; return; }
    p.setLiveZoom({ value: z }).then(r => onApplied?.(r.zoom)).catch(() => {}).finally(step);
  };
  step();
}

/** Native camera events: 'camera' (status after open/flip), 'live' ({state, reason}), 'error'. */
export function onNativeLive(event: 'camera' | 'live' | 'error', fn: (d: any) => void): () => void {
  const p = plugin();
  if (!p) return () => {};
  let handle: Listener | null = null;
  let gone = false;
  Promise.resolve(p.addListener(event, fn)).then(h => { if (gone) void h.remove(); else handle = h; });
  return () => { gone = true; if (handle) void handle.remove(); };
}

/** Read the recorded replay into a Blob (the app's local server serves its own files). */
export async function nativeRecordingBlob(path: string): Promise<Blob | null> {
  try {
    const cap = (globalThis as any).Capacitor;
    const url = cap?.convertFileSrc ? cap.convertFileSrc(`file://${path}`) : `/_capacitor_file_${path}`;
    const r = await fetch(url);
    if (!r.ok) return null;
    const b = await r.blob();
    return b.type ? b : new Blob([b], { type: 'video/mp4' });
  } catch { return null; }
}

export interface NativeLiveHandle {
  /** The host ended: stop publishing, tell the server, and hand back the replay file. */
  end(): Promise<{ path: string | null; bytes?: number }>;
  /** Unmount without ending (should not normally happen mid-live). */
  stop(): void;
}

/**
 * Go live with the native camera. The socket is the host's presence (a drop marks the live
 * "reconnecting"; we reconnect and the phone keeps publishing). Publishing starts once, on the first ready.
 */
export function startNativeLive(opts: {
  streamId: string;
  fps: number;
  getToken: () => Promise<string | null>;
  onStatus?: (s: MuxRelayStatus, detail?: string) => void;
}): NativeLiveHandle {
  const p = plugin()!;
  let ws: WebSocket | null = null;
  let stopped = false;
  let publishing = false;
  let backoff = 1000;
  let timer = 0;
  const status = (s: MuxRelayStatus, d?: string) => { try { opts.onStatus?.(s, d); } catch { /* */ } };

  const offLive = onNativeLive('live', d => {
    if (stopped) return;
    const st = String(d?.state || '');
    if (st === 'live') status('live');
    else if (st === 'connecting' || st === 'retrying' || st === 'disconnected') status('reconnecting', d?.reason);
    else if (st === 'failed') {
      // The phone gave up retrying. Reconnect the presence socket: its next ready republishes.
      publishing = false;
      status('reconnecting', d?.reason === 'auth' ? 'The live server refused this phone.' : 'Lost the connection to the live server.');
      try { ws?.close(4001, 'republish'); } catch { /* */ }
    }
  });

  async function connect(isRetry: boolean) {
    if (stopped) return;
    status(isRetry ? 'reconnecting' : 'connecting');
    const token = await opts.getToken();
    if (stopped) return;
    if (!token) { status('denied', 'Sign in again to go live.'); return; }
    let sock: WebSocket;
    try { sock = new WebSocket(`${relayOrigin()}/api/live/mux-relay?streamId=${encodeURIComponent(opts.streamId)}`); }
    catch { retry(); return; }
    ws = sock;
    let ready = false;
    let terminal = false;
    sock.onopen = () => sock.send(JSON.stringify({ type: 'hello', token, native: true, fps: opts.fps }));
    sock.onmessage = ev => {
      if (typeof ev.data !== 'string') return;
      let msg: any; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'ready') {
        ready = true; backoff = 1000;
        if (!publishing && typeof msg.rtmpUrl === 'string') {
          publishing = true;
          p.startLive({ url: msg.rtmpUrl, record: true }).catch((e: any) => {
            publishing = false;
            status('unavailable', e?.message || 'The camera could not start broadcasting.');
          });
        }
      } else if (msg.type === 'unavailable' || msg.type === 'busy' || msg.type === 'denied') {
        terminal = true;
        status(msg.type === 'denied' ? 'denied' : 'unavailable', msg.reason);
      }
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      if (stopped || terminal) return;
      if (!ready) backoff = Math.min(15_000, backoff * 2);
      retry();
    };
    sock.onerror = () => { /* onclose follows */ };
  }
  function retry() {
    if (stopped) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void connect(true), backoff);
  }
  void connect(false);

  return {
    async end() {
      stopped = true; clearTimeout(timer); offLive();
      const file = await p.stopLive().catch(() => ({ path: null }));
      try { ws?.send(JSON.stringify({ type: 'end' })); } catch { /* */ }
      try { ws?.close(1000, 'ended'); } catch { /* */ }
      ws = null;
      status('ended');
      return file;
    },
    stop() {
      stopped = true; clearTimeout(timer); offLive();
      try { ws?.close(1000, 'stop'); } catch { /* */ }
      ws = null;
    },
  };
}
