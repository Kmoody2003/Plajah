// Live heart rate from a Bluetooth LE sensor (chest strap, arm band, or a watch that broadcasts).
// Browsers use Web Bluetooth. Android WebView has no Web Bluetooth, so the app uses PlajahHeartRatePlugin.kt;
// an APK without that plugin reports "update the app". Neither route is verified on real hardware yet.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { parseHeartRate, plausibleBpm, type HeartRatePacket, type SensorKind } from './healthCore';

export interface HeartRateReading extends HeartRatePacket { at: number }
export type SensorState = 'connected' | 'reconnecting' | 'lost';
export interface SensorHandlers { reading(r: HeartRateReading): void; state(s: SensorState): void }
export interface HeartRateConnection { label: string; close(): Promise<void> }
export interface HeartRateSource { id: SensorKind; connect(on: SensorHandlers): Promise<HeartRateConnection> }

export type SourceChoice = { source: HeartRateSource } | { source: null; reason: string };

/** One packet to one reading. Noise and lost-contact packets are dropped. */
export function readPacket(bytes: ArrayLike<number>, on: SensorHandlers, at = Date.now()) {
  const p = parseHeartRate(bytes);
  if (p && p.contact !== false && plausibleBpm(p.bpm)) on.reading({ ...p, at });
}

const RETRY_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export function webBluetoothSource(bluetooth: any): HeartRateSource {
  return {
    id: 'web-bluetooth',
    async connect(on) {
      const device = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] });
      let closed = false;
      let characteristic: any = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onValue = (e: any) => {
        const v: DataView = e.target.value;
        readPacket(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), on);
      };
      const subscribe = async () => {
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService('heart_rate');
        characteristic?.removeEventListener('characteristicvaluechanged', onValue);
        characteristic = await service.getCharacteristic('heart_rate_measurement');
        characteristic.addEventListener('characteristicvaluechanged', onValue);
        await characteristic.startNotifications();
        if (closed) { device.gatt.disconnect(); return; }
        on.state('connected');
      };
      const retry = (n: number) => {
        if (closed) return;
        if (n >= RETRY_MS.length) { on.state('lost'); return; }
        timer = setTimeout(() => { subscribe().catch(() => retry(n + 1)); }, RETRY_MS[n]);
      };
      const onDrop = () => { if (!closed) { on.state('reconnecting'); retry(0); } };
      device.addEventListener('gattserverdisconnected', onDrop);
      try { await subscribe(); } catch (e) { closed = true; device.removeEventListener('gattserverdisconnected', onDrop); device.gatt.disconnect(); throw e; }
      return {
        label: device.name || 'Heart rate sensor',
        async close() {
          closed = true;
          clearTimeout(timer);
          device.removeEventListener('gattserverdisconnected', onDrop);
          characteristic?.removeEventListener('characteristicvaluechanged', onValue);
          try { await characteristic?.stopNotifications(); } catch { /* already gone */ }
          try { device.gatt.disconnect(); } catch { /* already gone */ }
        },
      };
    },
  };
}

interface HeartRatePlugin {
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  /** Shows a native list of sensors; resolves only after the person taps one. */
  connect(): Promise<{ name: string }>;
  disconnect(): Promise<void>;
  addListener(event: 'reading', cb: (e: { data: number[] }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'state', cb: (e: { state: SensorState }) => void): Promise<PluginListenerHandle>;
}
let plugin: HeartRatePlugin | null = null;
const nativePlugin = () => (plugin ??= registerPlugin<HeartRatePlugin>('PlajahHeartRate'));

export function androidBleSource(p: HeartRatePlugin = nativePlugin()): HeartRateSource {
  return {
    id: 'android-ble',
    async connect(on) {
      const handles = [
        await p.addListener('reading', (e) => readPacket(e.data, on)),
        await p.addListener('state', (e) => on.state(e.state)),
      ];
      const release = async () => { for (const h of handles) await h.remove(); };
      try {
        const { name } = await p.connect();
        return { label: name || 'Heart rate sensor', async close() { await release(); await p.disconnect(); } };
      } catch (e) { await release(); throw e; }
    },
  };
}

export async function pickHeartRateSource(): Promise<SourceChoice> {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() !== 'android') return { source: null, reason: 'Heart rate sensors are not supported in this app yet.' };
    if (!Capacitor.isPluginAvailable('PlajahHeartRate')) return { source: null, reason: 'Update the Plajah app to connect a heart rate sensor.' };
    const a = await nativePlugin().isAvailable().catch(() => ({ available: false, reason: undefined }));
    return a.available ? { source: androidBleSource() } : { source: null, reason: a.reason || 'This device cannot read a Bluetooth sensor.' };
  }
  const bluetooth = typeof navigator !== 'undefined' ? (navigator as any).bluetooth : undefined;
  return bluetooth ? { source: webBluetoothSource(bluetooth) } : { source: null, reason: 'This browser cannot read a Bluetooth sensor. Try Chrome or Edge, or the Android app.' };
}

/** Lab and tests only: a plausible warm-up curve, about one packet a second, with one dropout. */
export function demoSource(o: { everyMs?: number; dropoutAt?: number } = {}): HeartRateSource {
  return {
    id: 'demo',
    async connect(on) {
      let i = 0;
      on.state('connected');
      const timer = setInterval(() => {
        i++;
        if (o.dropoutAt && i >= o.dropoutAt && i < o.dropoutAt + 8) { if (i === o.dropoutAt) on.state('reconnecting'); return; }
        if (o.dropoutAt && i === o.dropoutAt + 8) on.state('connected');
        const bpm = Math.round(88 + 70 * (1 - Math.exp(-i / 40)) + 9 * Math.sin(i / 7));
        readPacket([0x06, bpm], on);
      }, o.everyMs ?? 1000);
      return { label: 'Demo sensor (made-up numbers)', async close() { clearInterval(timer); } };
    },
  };
}

/** Keeps the screen on while a sensor is connected. Capture stops if the screen goes off. */
export function keepScreenOn(): () => void {
  let lock: any = null;
  let done = false;
  const take = async () => {
    try { lock = await (navigator as any).wakeLock?.request('screen'); if (done) await lock?.release(); } catch { /* not supported */ }
  };
  const again = () => { if (document.visibilityState === 'visible') void take(); };
  document.addEventListener('visibilitychange', again);
  void take();
  return () => { done = true; document.removeEventListener('visibilitychange', again); void lock?.release()?.catch(() => {}); };
}
