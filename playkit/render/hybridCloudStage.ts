// playkit/render/hybridCloudStage.ts
//
// Plajah Hybrid Split-Rendering Engine ("Cloud World + Local Hero") for ultra-low devices
// (TCL / Android TV sets, Amazon Fire TV Sticks, low-RAM mobile browsers, software rasterizers).
//
// Architecture:
//   1. Hardware Intelligence: Strictly gates activation to ultra-low profiles where local full-world
//      rendering cannot sustain 24-30 FPS smoothly (capable phones, consoles, Quest & PCs always
//      render 100% locally at $0 cloud GPU cost).
//   2. Zero-Latency Local Hero: The TV / stick renders ONLY the local player entity (vehicle/avatar),
//      contact shadow, and HUD at 30-60 FPS (~15k-25k tris, ~8 draw calls), preserving instant
//      controller/remote/keyboard responsiveness.
//   3. Cloud-Rendered World Backdrop: A cloud GPU node renders the rich 3D environment from the
//      client's streamed camera pose into a hardware-decoded H.264/HEVC/AV1 WebRTC video track
//      (every TCL TV & Fire TV Stick has dedicated hardware video decode).
//   4. Pose-Tagged Reprojection & Lighting Sync: Each cloud frame carries its camera orientation
//      + compact ambient/sun irradiance header over the WebRTC DataChannel so the client applies
//      sub-millisecond rotational reprojection (eliminating turn lag) and shades the local hero
//      to match the cloud world's lighting, tunnels, and weather.
//   5. Creator Cloud-Assist Metering Contract: Opt-in per-title policy enabling creator upcharge
//      tiers strictly for eligible ultra-low online sessions, with automatic fallback to
//      `local-ultra-low` (24-30 FPS local render) whenever cloud assist is unprovisioned or offline.
//
// Pure TypeScript (no game-specific names, no Three.js dependency) — reusable by every Playkit game.

import type { MobileFirstProfile, RenderExecutionMode } from '../platform/mobileStandard';

export interface HybridCloudPose {
  seq: number;
  clientTimeMs: number;
  /** World-space camera position (meters). */
  x: number;
  y: number;
  z: number;
  /** Camera orientation Euler (radians, YXZ). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Vertical field of view (degrees). */
  fovDeg: number;
  /** Forward velocity vector for server-side 1-frame lookahead prediction. */
  vx: number;
  vy: number;
  vz: number;
}

export interface HybridCloudLightProbe {
  /** Frame sequence ID matching the cloud-rendered backdrop frame. */
  frameSeq: number;
  /** Camera pose the cloud frame was actually rendered from (for local reprojection warp). */
  renderedYaw: number;
  renderedPitch: number;
  renderedFovDeg: number;
  /** Compact sun direction + sky/ground ambient irradiance (linear RGB 0..4) for local hero shading. */
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  skyColor: [number, number, number];
  groundColor: [number, number, number];
  wetness: number;
  exposure: number;
}

export interface HybridReprojectionOffset {
  /** Normalized UV shift [-0.5..0.5] to warp the cloud video backdrop to the live camera pose. */
  shiftU: number;
  shiftV: number;
  /** Subtle overscan scale (>= 1.0) so rotational reprojection never exposes black screen borders. */
  overscanScale: number;
  /** True when delta yaw/pitch exceeds safe homography warp range (> 22 deg). */
  clamped: boolean;
}

export interface CreatorCloudAssistPolicy {
  /** Creator/title opted into Cloud World Assist for ultra-low devices. */
  enabled: boolean;
  /** WebRTC signaling endpoint (e.g. `https://edge.plajah.com/api/cloud-world/offer`). Null = local fallback only. */
  signalingUrl: string | null;
  /** Target cloud backdrop stream resolution (`720p30` keeps per-player GPU cost minimal). */
  streamProfile: '540p30' | '720p30' | '1080p30';
  /** Creator tier billing SKU identifier for metered session accounting. */
  billingTier: 'free-local-only' | 'creator-cloud-assist-standard' | 'creator-cloud-assist-pro';
  /** Maximum acceptable RTT (ms) before automatically falling back to local ultra-low rendering. */
  maxRttMs?: number;
  /** Optional session metering hook called at connect/disconnect with elapsed seconds. */
  onMeterTick?: (info: { sessionId: string; elapsedSec: number; streamProfile: string; siliconClass: string }) => void;
}

export interface HybridCloudEligibility {
  eligible: boolean;
  recommendedMode: RenderExecutionMode;
  reason: string;
}

const wrapAngle = (a: number): number => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Deterministic eligibility check: Hybrid Cloud-World + Local-Hero rendering is strictly reserved
 * for ultra-low devices (TCL / Android TV sets, Fire TV Sticks, software rasterizers, <= 2.5 GB RAM,
 * or sustained local FPS < 22) when the game is online AND the creator enabled Cloud Assist.
 */
export function evaluateHybridCloudEligibility(opts: {
  profile: MobileFirstProfile;
  isOnlineSession: boolean;
  policy?: CreatorCloudAssistPolicy | null;
  rttMs?: number;
  saveData?: boolean;
  sustainedLocalFps?: number;
}): HybridCloudEligibility {
  const { profile, isOnlineSession, policy } = opts;
  const localFpsStruggling = typeof opts.sustainedLocalFps === 'number' && opts.sustainedLocalFps > 0 && opts.sustainedLocalFps < 22;
  const deviceUltraLow = profile.autoScale.hybridCloudEligible || localFpsStruggling;

  if (!deviceUltraLow) {
    return {
      eligible: false,
      recommendedMode: profile.autoScale.executionMode,
      reason: 'Device has sufficient local GPU headroom; full/lean local rendering avoids cloud latency and GPU cost.',
    };
  }
  if (!isOnlineSession) {
    return {
      eligible: false,
      recommendedMode: 'local-ultra-low',
      reason: 'Offline mode active; running automatic 24-30 FPS ultra-low local preset.',
    };
  }
  if (!policy?.enabled || !policy.signalingUrl) {
    return {
      eligible: false,
      recommendedMode: 'local-ultra-low',
      reason: 'Creator Cloud-Assist endpoint not provisioned; running automatic 24-30 FPS ultra-low local preset.',
    };
  }
  if (opts.saveData) {
    return {
      eligible: false,
      recommendedMode: 'local-ultra-low',
      reason: 'Browser Save-Data enabled; skipping video stream in favor of ultra-low local rendering.',
    };
  }
  const maxRtt = policy.maxRttMs ?? 140;
  if (typeof opts.rttMs === 'number' && opts.rttMs > maxRtt) {
    return {
      eligible: false,
      recommendedMode: 'local-ultra-low',
      reason: `Network RTT ${Math.round(opts.rttMs)} ms exceeds hybrid cloud threshold (${maxRtt} ms); staying local.`,
    };
  }
  return {
    eligible: true,
    recommendedMode: 'hybrid-cloud-world',
    reason: `Ultra-low device (${profile.siliconClass}) eligible for Cloud World + Local Hero (${policy.streamProfile}).`,
  };
}

/**
 * Computes zero-latency rotational timewarp UV offsets to align the most recent cloud-rendered
 * backdrop video frame (`renderedYaw/Pitch`) to the player's instantaneous live camera pose.
 */
export function computeBackdropReprojection(
  liveYaw: number,
  livePitch: number,
  liveFovDeg: number,
  aspect: number,
  probe: Pick<HybridCloudLightProbe, 'renderedYaw' | 'renderedPitch' | 'renderedFovDeg'>,
): HybridReprojectionOffset {
  const safeAspect = Math.max(0.5, Number.isFinite(aspect) ? aspect : 16 / 9);
  const vFovRad = (clamp(probe.renderedFovDeg || liveFovDeg || 60, 25, 110) * Math.PI) / 180;
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * safeAspect);

  const dYaw = wrapAngle(liveYaw - probe.renderedYaw);
  const dPitch = clamp(livePitch - probe.renderedPitch, -0.5, 0.5);
  const maxWarpRad = 0.38; // ~22 deg safety cap
  const clamped = Math.abs(dYaw) > maxWarpRad || Math.abs(dPitch) > maxWarpRad * 0.6;
  const cYaw = clamp(dYaw, -maxWarpRad, maxWarpRad);
  const cPitch = clamp(dPitch, -maxWarpRad * 0.6, maxWarpRad * 0.6);

  const shiftU = clamp(cYaw / Math.max(0.2, hFovRad), -0.25, 0.25);
  const shiftV = clamp(cPitch / Math.max(0.2, vFovRad), -0.20, 0.20);
  const overscanScale = 1 + Math.min(0.24, Math.max(Math.abs(shiftU), Math.abs(shiftV)) * 2.1 + 0.04);

  return { shiftU, shiftV, overscanScale, clamped };
}

/** Compact pose encoder (fixed-precision JSON <= 140 bytes) for 30-60 Hz WebRTC DataChannel transmission. */
export function encodeHybridPosePacket(p: HybridCloudPose): string {
  const q3 = (n: number): number => Math.round(n * 1000) / 1000;
  const q2 = (n: number): number => Math.round(n * 100) / 100;
  return JSON.stringify([
    p.seq,
    Math.round(p.clientTimeMs),
    q2(p.x), q2(p.y), q2(p.z),
    q3(p.yaw), q3(p.pitch), q3(p.roll),
    q2(p.fovDeg),
    q2(p.vx), q2(p.vy), q2(p.vz),
  ]);
}

export function decodeHybridLightProbe(raw: string): HybridCloudLightProbe | null {
  try {
    const d = JSON.parse(raw) as Partial<HybridCloudLightProbe>;
    if (typeof d.frameSeq !== 'number' || !Array.isArray(d.sunDir) || !Array.isArray(d.sunColor)) return null;
    return {
      frameSeq: d.frameSeq,
      renderedYaw: Number(d.renderedYaw) || 0,
      renderedPitch: Number(d.renderedPitch) || 0,
      renderedFovDeg: Number(d.renderedFovDeg) || 60,
      sunDir: [Number(d.sunDir[0]) || 0, Number(d.sunDir[1]) || 1, Number(d.sunDir[2]) || 0],
      sunColor: [Number(d.sunColor[0]) || 1, Number(d.sunColor[1]) || 1, Number(d.sunColor[2]) || 1],
      skyColor: Array.isArray(d.skyColor) ? [Number(d.skyColor[0]) || 0.5, Number(d.skyColor[1]) || 0.65, Number(d.skyColor[2]) || 0.9] : [0.5, 0.65, 0.9],
      groundColor: Array.isArray(d.groundColor) ? [Number(d.groundColor[0]) || 0.2, Number(d.groundColor[1]) || 0.2, Number(d.groundColor[2]) || 0.2] : [0.2, 0.2, 0.2],
      wetness: clamp(Number(d.wetness) || 0, 0, 1),
      exposure: clamp(Number(d.exposure) || 1, 0.2, 3.0),
    };
  } catch {
    return null;
  }
}

export type HybridCloudState = 'idle' | 'connecting' | 'active' | 'fallback-local';

/**
 * Client runtime controller for Hybrid Cloud-World + Local-Hero split rendering.
 * Gracefully degrades to `fallback-local` (`local-ultra-low`) whenever WebRTC or signaling is unavailable.
 */
export class PlaykitHybridCloudStage {
  state: HybridCloudState = 'idle';
  latestProbe: HybridCloudLightProbe | null = null;
  videoTrack: MediaStreamTrack | null = null;
  sessionId = '';

  private pc: RTCPeerConnection | null = null;
  private poseChannel: RTCDataChannel | null = null;
  private seq = 0;
  private startedAt = 0;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private policy: CreatorCloudAssistPolicy | null = null;
  private siliconClass = 'unknown';

  /** True when the game should hide local world/terrain/buildings and render ONLY local hero + HUD over the cloud video stream. */
  get isLocalHeroOnlyActive(): boolean {
    return this.state === 'active' && Boolean(this.videoTrack);
  }

  async connect(opts: {
    profile: MobileFirstProfile;
    policy: CreatorCloudAssistPolicy;
    worldId: string;
    onVideoStream?: (stream: MediaStream) => void;
    onStateChange?: (state: HybridCloudState) => void;
  }): Promise<boolean> {
    this.disconnect();
    this.policy = opts.policy;
    this.siliconClass = opts.profile.siliconClass;
    const setState = (s: HybridCloudState): void => {
      if (this.state !== s) {
        this.state = s;
        opts.onStateChange?.(s);
      }
    };

    if (!opts.policy.enabled || !opts.policy.signalingUrl || typeof RTCPeerConnection === 'undefined') {
      setState('fallback-local');
      return false;
    }

    setState('connecting');
    try {
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      this.pc = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });
      const ch = pc.createDataChannel('pk-cloud-pose', { ordered: false, maxRetransmits: 0 });
      this.poseChannel = ch;
      ch.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          const probe = decodeHybridLightProbe(ev.data);
          if (probe) this.latestProbe = probe;
        }
      };
      pc.ontrack = (ev) => {
        if (ev.track.kind === 'video') {
          this.videoTrack = ev.track;
          const stream = ev.streams[0] ?? new MediaStream([ev.track]);
          opts.onVideoStream?.(stream);
          this.startedAt = Date.now();
          setState('active');
          this.startMetering();
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
          setState('fallback-local');
          this.disconnect(true);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const res = await fetch(opts.policy.signalingUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sdp: offer.sdp,
          type: offer.type,
          worldId: opts.worldId,
          streamProfile: opts.policy.streamProfile,
          siliconClass: opts.profile.siliconClass,
          billingTier: opts.policy.billingTier,
        }),
      });
      if (!res.ok) throw new Error(`Cloud world signaling HTTP ${res.status}`);
      const answer = (await res.json()) as { sdp: string; type: RTCSdpType; sessionId?: string };
      this.sessionId = answer.sessionId ?? `hc_${Date.now().toString(36)}`;
      await pc.setRemoteDescription({ type: answer.type, sdp: answer.sdp });
      return true;
    } catch {
      this.disconnect(true);
      setState('fallback-local');
      return false;
    }
  }

  /** Stream the live local camera pose to the cloud world renderer over unreliable zero-retransmit DataChannel. */
  sendCameraPose(pose: Omit<HybridCloudPose, 'seq' | 'clientTimeMs'>): boolean {
    if (!this.poseChannel || this.poseChannel.readyState !== 'open') return false;
    if (this.poseChannel.bufferedAmount > 2048) return false; // drop stale pose rather than inducing bufferbloat
    this.seq++;
    this.poseChannel.send(encodeHybridPosePacket({ ...pose, seq: this.seq, clientTimeMs: performance.now() }));
    return true;
  }

  private startMetering(): void {
    if (this.meterTimer) clearInterval(this.meterTimer);
    if (!this.policy?.onMeterTick) return;
    this.meterTimer = setInterval(() => {
      if (!this.startedAt || !this.policy?.onMeterTick) return;
      this.policy.onMeterTick({
        sessionId: this.sessionId,
        elapsedSec: Math.round((Date.now() - this.startedAt) / 1000),
        streamProfile: this.policy.streamProfile,
        siliconClass: this.siliconClass,
      });
    }, 15_000);
  }

  disconnect(keepFallbackState = false): void {
    if (this.meterTimer) { clearInterval(this.meterTimer); this.meterTimer = null; }
    if (this.startedAt && this.policy?.onMeterTick) {
      try {
        this.policy.onMeterTick({
          sessionId: this.sessionId,
          elapsedSec: Math.max(1, Math.round((Date.now() - this.startedAt) / 1000)),
          streamProfile: this.policy.streamProfile,
          siliconClass: this.siliconClass,
        });
      } catch { /* ignore */ }
    }
    this.startedAt = 0;
    try { this.poseChannel?.close(); } catch { /* ignore */ }
    try { this.pc?.close(); } catch { /* ignore */ }
    this.poseChannel = null;
    this.pc = null;
    this.videoTrack = null;
    this.latestProbe = null;
    if (!keepFallbackState) this.state = 'idle';
  }
}
