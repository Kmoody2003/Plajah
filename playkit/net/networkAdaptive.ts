// playkit/net/networkAdaptive.ts
//
// Shared low-latency network quality monitor & adaptive multiplayer/asset pacer for every Playkit game.
// Pure TypeScript (no DOM / Three.js dependency, safe in Node, browsers, WebView2, Android APK, TVs & consoles).
//
// Core principles:
//   1. Never let background GLB/texture downloads induce bufferbloat during active online play.
//   2. Scale telemetry send rate smoothly with real RTT + jitter + Network Information API (`4g`/`3g`/`saveData`),
//      preventing uplink congestion on mobile cellular, Fire TV Wi-Fi, and console browsers.
//   3. Quantize coordinates/angles/velocities for tighter delta compression and lean JSON fallback packets.

export type NetworkQualityTier = 'excellent' | 'good' | 'fair' | 'constrained';

export interface NetworkConnectionLike {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
  saveData?: boolean;
}

export interface NetworkSnapshot {
  quality: NetworkQualityTier;
  effectiveType: string;
  rttMs: number;
  jitterMs: number;
  downlinkMbps: number;
  saveData: boolean;
  online: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Quantize world coordinate to 1 mm precision (cuts JSON noise & improves delta compression). */
export function quantizeCoord(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}

/** Quantize angle (radians) to 0.001 rad precision (~0.057 deg). */
export function quantizeAngle(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}

/** Quantize velocity (m/s) to 0.01 m/s precision. */
export function quantizeVel(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function readBrowserConnection(): NetworkConnectionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkConnectionLike;
    mozConnection?: NetworkConnectionLike;
    webkitConnection?: NetworkConnectionLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export class NetworkAdaptiveMonitor {
  private ewmaRttMs = 0;
  private ewmaJitterMs = 0;
  private lastRttMs = 0;
  private hasLiveRtt = false;

  constructor(private readonly connectionOverride?: () => NetworkConnectionLike | null) {}

  /** Feed a live WebSocket/WebRTC RTT sample (and optional explicit jitter) from RealtimeClient. */
  recordRtt(rttMs: number, explicitJitterMs?: number): void {
    if (!Number.isFinite(rttMs) || rttMs < 0) return;
    const clampedRtt = Math.min(2000, rttMs);
    if (!this.hasLiveRtt) {
      this.hasLiveRtt = true;
      this.ewmaRttMs = clampedRtt;
      this.ewmaJitterMs = explicitJitterMs ?? 0;
    } else {
      const sampleJitter = explicitJitterMs ?? Math.abs(clampedRtt - this.lastRttMs);
      this.ewmaRttMs = this.ewmaRttMs * 0.8 + clampedRtt * 0.2;
      this.ewmaJitterMs = this.ewmaJitterMs * 0.8 + Math.min(500, sampleJitter) * 0.2;
    }
    this.lastRttMs = clampedRtt;
  }

  snapshot(): NetworkSnapshot {
    const conn = this.connectionOverride ? this.connectionOverride() : readBrowserConnection();
    const effectiveType = (conn?.effectiveType ?? '4g').toLowerCase();
    const saveData = Boolean(conn?.saveData);
    const downlinkMbps = typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) && conn.downlink > 0 ? conn.downlink : 10;
    const connRtt = typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) && conn.rtt > 0 ? conn.rtt : 45;
    const rttMs = this.hasLiveRtt ? this.ewmaRttMs : connRtt;
    const jitterMs = this.hasLiveRtt ? this.ewmaJitterMs : 0;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    let quality: NetworkQualityTier = 'excellent';
    if (!online || saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g' || rttMs >= 190 || jitterMs >= 55 || downlinkMbps < 1.5) {
      quality = 'constrained';
    } else if (rttMs >= 110 || jitterMs >= 28 || downlinkMbps < 4) {
      quality = 'fair';
    } else if (rttMs >= 55 || jitterMs >= 14) {
      quality = 'good';
    }

    return {
      quality,
      effectiveType,
      rttMs: Math.round(rttMs),
      jitterMs: Math.round(jitterMs),
      downlinkMbps: +downlinkMbps.toFixed(1),
      saveData,
      online,
    };
  }

  /**
   * Adaptive telemetry send frequency (Hz): holds full 30 Hz on clean fiber/5G/LAN races,
   * and steps down gracefully under cellular/high-RTT congestion to prevent uplink bufferbloat.
   */
  recommendedSendHz(baseHz = 30, mode: 'race' | 'open-world' = 'race'): number {
    const s = this.snapshot();
    const maxHz = Math.max(8, Math.min(60, baseHz));
    if (mode === 'open-world') {
      if (s.quality === 'constrained') return Math.min(maxHz, 10);
      if (s.quality === 'fair') return Math.min(maxHz, 14);
      if (s.quality === 'good') return Math.min(maxHz, 18);
      return Math.min(maxHz, 20);
    }
    if (s.quality === 'constrained') return Math.min(maxHz, 15);
    if (s.quality === 'fair') return Math.min(maxHz, 20);
    if (s.quality === 'good') return Math.min(maxHz, 25);
    return maxHz;
  }

  /**
   * Adaptive background asset fetch concurrency: protects live multiplayer packets from HTTP/2
   * download bufferbloat and respects cellular / Save-Data / slow TV Wi-Fi links.
   */
  recommendedAssetConcurrency(baseConcurrency: number, inOnlineMatch = false): number {
    const base = Math.max(1, Math.round(baseConcurrency));
    const s = this.snapshot();
    if (inOnlineMatch) {
      if (s.quality === 'constrained' || s.quality === 'fair') return 1;
      return Math.min(base, 2);
    }
    if (s.saveData || s.effectiveType === 'slow-2g' || s.effectiveType === '2g') return 1;
    if (s.effectiveType === '3g' || s.quality === 'constrained') return Math.min(base, 2);
    if (s.quality === 'fair') return Math.min(base, 3);
    return clamp(base, 1, 8);
  }
}
