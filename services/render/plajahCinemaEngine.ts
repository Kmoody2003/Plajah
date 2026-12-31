/**
 * plajahCinemaEngine.ts — Unified Plajah Render Cinema Orchestrator (`plajah.cinema/1`).
 *
 * The SINGLE cohesive render brain uniting:
 *   • **Argilla 3D Shots** & **Character Rigger** filmic turntables/scenes
 *   • **Fabula HyperRender** (`planTimelineGops`, `sharedGopCache`, `detectRenderSiliconTopology`)
 *   • **Pixels Video / VFX Engine** (`offlineRenderer`, LUTs, shader passes)
 *   • **Multi-Device Render Farm** ("Anywhere Plajah is installed can render frames") +
 *     optional **Plajah Cloud GPU Burst** (explicitly gated by user consent!).
 */

import {
  CINEMA_RENDER_PRESETS,
  RenderFarmCoordinator,
  buildCinemaFrameGraphPlan,
  createCinemaRenderJob,
  estimateCloudGpuBurst,
  type CinemaFrameGraphPlan,
  type CinemaPresetId,
  type CinemaSiliconProfile,
  type CinemaSourceFormat,
  type CloudGpuBurstEstimate,
  type PlajahRenderJobSpec,
  type RenderFarmNode,
  type RenderFarmSnapshot,
} from '../../playkit/render/cinema';
import {
  detectRenderSiliconTopology,
  planTimelineGops,
  type GopPlanSummary,
  type RenderSiliconTopology,
} from '../fabula/hyperRender/gopPlanner';
import { probeActiveCinemaSilicon } from './androidSiliconBridge';

export interface UnifiedRenderSessionSummary {
  silicon: CinemaSiliconProfile;
  fabulaTopology: RenderSiliconTopology;
  job: PlajahRenderJobSpec;
  plan: CinemaFrameGraphPlan;
  farm: RenderFarmSnapshot;
  cloudEstimate: CloudGpuBurstEstimate;
  fabulaGopPlan?: GopPlanSummary;
}

const FARM_PEERS_STORAGE_KEY = 'plajah.render.farm.peers.v1';

export interface PairedFarmPeerRecord {
  nodeId: string;
  name: string;
  transport: 'lan-webrtc' | 'ws-relay';
  silicon: CinemaSiliconProfile;
  batteryPct?: number;
  isCharging?: boolean;
  thermalState?: 'nominal' | 'fair' | 'serious' | 'critical';
}

/**
 * Shared singleton session manager for Plajah Render Cinema & the Multi-Device Render Farm.
 * Any Plajah Studio (Argilla, Character Rigger, Fabula, Pixels) binds directly to this engine.
 */
export class PlajahCinemaEngine {
  private pairedPeers = new Map<string, PairedFarmPeerRecord>();
  private cachedSilicon: CinemaSiliconProfile | null = null;
  private localDeviceName = 'This Device';
  private activeCoordinator: RenderFarmCoordinator | null = null;

  constructor() {
    this.restorePeers();
  }

  private restorePeers(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(FARM_PEERS_STORAGE_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as PairedFarmPeerRecord[];
      if (Array.isArray(list)) {
        for (const p of list) if (p?.nodeId && p?.silicon) this.pairedPeers.set(p.nodeId, p);
      }
    } catch { /* ignore storage errors */ }
  }

  private persistPeers(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(FARM_PEERS_STORAGE_KEY, JSON.stringify([...this.pairedPeers.values()]));
    } catch { /* ignore quota */ }
  }

  async getLocalSilicon(forceRefresh = false): Promise<{ silicon: CinemaSiliconProfile; deviceName: string }> {
    const probed = await probeActiveCinemaSilicon(forceRefresh);
    this.cachedSilicon = probed.profile;
    this.localDeviceName = probed.deviceName;
    return { silicon: probed.profile, deviceName: probed.deviceName };
  }

  /** Pair another Plajah device (e.g., Android Snapdragon phone, laptop, desktop) into the user's Render Farm. */
  pairFarmPeer(peer: PairedFarmPeerRecord): PairedFarmPeerRecord[] {
    this.pairedPeers.set(peer.nodeId, peer);
    this.persistPeers();
    return [...this.pairedPeers.values()];
  }

  removeFarmPeer(nodeId: string): PairedFarmPeerRecord[] {
    this.pairedPeers.delete(nodeId);
    this.persistPeers();
    return [...this.pairedPeers.values()];
  }

  listFarmPeers(): PairedFarmPeerRecord[] {
    return [...this.pairedPeers.values()];
  }

  /**
   * Build a complete unified render plan for EITHER a 3D Animation Shot (Argilla / Character Rigger)
   * OR a 2D/Hybrid Video Timeline (Fabula / Pixels) — automatically combining:
   *   • Local 3-silicon pipeline (GPU + CPU + NPU)
   *   • Fabula HyperRender GOP passthrough / static-span deduplication (when clips are provided)
   *   • Paired Multi-Device Render Farm peers (Android / Desktop / Browser)
   *   • Optional Plajah Cloud GPU Burst estimate (strictly consent-gated!)
   */
  async planUnifiedRender(opts: {
    title: string;
    sourceFormat: CinemaSourceFormat;
    presetId?: CinemaPresetId;
    width?: number;
    height?: number;
    fps?: number;
    durationSec: number;
    seed?: number;
    predictiveEnabled?: boolean;
    predictiveStride?: 1 | 2 | 3;
    internalScale?: number;
    allowLocalFarm?: boolean;
    cloudBurstEnabled?: boolean;
    cloudConsentGranted?: boolean;
    cloudWorkers?: number;
    planHasCloudGpu?: boolean;
    /** Optional Fabula / Pixels clips + mediaPool to unify GOP passthrough + static deduplication! */
    fabulaClips?: any[];
    fabulaMediaPool?: any[];
  }): Promise<UnifiedRenderSessionSummary> {
    const { silicon, deviceName } = await this.getLocalSilicon();
    const preset = CINEMA_RENDER_PRESETS[opts.presetId ?? 'filmic-24'];

    const job = createCinemaRenderJob({
      title: opts.title,
      sourceFormat: opts.sourceFormat,
      presetId: opts.presetId ?? 'filmic-24',
      width: opts.width,
      height: opts.height,
      fps: opts.fps,
      durationSec: opts.durationSec,
      seed: opts.seed,
      internalScale: opts.internalScale ?? Math.min(preset.internalRenderScale, silicon.recommendedInternalScale + 0.1),
      predictive: {
        enabled: opts.predictiveEnabled ?? preset.predictive.enabled,
        maxKeyframeStride: opts.predictiveStride ?? (opts.predictiveEnabled === false ? 1 : Math.max(preset.predictive.maxKeyframeStride, silicon.recommendedPredictiveStride) as 1 | 2 | 3),
      },
      allowLocalFarm: opts.allowLocalFarm ?? true,
      cloudBurst: {
        enabled: Boolean(opts.cloudBurstEnabled),
        consentGranted: Boolean(opts.cloudConsentGranted),
        maxCloudWorkers: opts.cloudWorkers ?? 4,
      },
    });

    // If rendering a Fabula/Pixels timeline, unify with HyperRender's GOP & static-span planner!
    let fabulaGopPlan: GopPlanSummary | undefined;
    let staticSpanRatio = 0;
    if (opts.fabulaClips && opts.fabulaClips.length > 0) {
      fabulaGopPlan = planTimelineGops(opts.fabulaClips, opts.fabulaMediaPool ?? [], {
        width: job.width,
        height: job.height,
        fps: job.fps,
        videoCodec: job.codec === 'prores' ? 'h264' : job.codec,
        bitrate: job.bitrateBps,
      });
      const skipFrames = fabulaGopPlan.passthroughFrames + fabulaGopPlan.cachedFrames + fabulaGopPlan.staticFrames * 0.65;
      staticSpanRatio = fabulaGopPlan.totalFrames > 0 ? Math.min(0.85, skipFrames / fabulaGopPlan.totalFrames) : 0;
    }

    const coordinator = new RenderFarmCoordinator(job);
    coordinator.registerNode({
      nodeId: 'local-primary',
      name: deviceName,
      transport: 'local',
      silicon,
      measuredFps: silicon.estimatedFilmic1080pFps,
    });

    let extraFarmFps = 0;
    if (job.allowLocalFarm) {
      for (const peer of this.pairedPeers.values()) {
        const reg = coordinator.registerNode({
          nodeId: peer.nodeId,
          name: peer.name,
          transport: peer.transport,
          silicon: peer.silicon,
          measuredFps: peer.silicon.estimatedFilmic1080pFps,
          batteryPct: peer.batteryPct,
          isCharging: peer.isCharging,
          thermalState: peer.thermalState,
        });
        if (reg.status === 'ready') extraFarmFps += reg.measuredFps;
      }
    }

    const localFarmSnap = coordinator.getSnapshot();
    const cloudEstimate = estimateCloudGpuBurst(job, localFarmSnap.combinedFps, {
      planHasCloudGpu: opts.planHasCloudGpu ?? true,
      cloudWorkers: job.cloudBurst.maxCloudWorkers,
    });

    if (job.cloudBurst.enabled && job.cloudBurst.consentGranted && cloudEstimate.available) {
      const cloudPerWorkerFps = cloudEstimate.estimatedCloudFps / Math.max(1, cloudEstimate.cloudWorkers);
      for (let i = 0; i < cloudEstimate.cloudWorkers; i++) {
        const cloudNode: Omit<RenderFarmNode, 'status' | 'completedChunks' | 'completedFrames' | 'lastHeartbeatAt'> = {
          nodeId: `cloud-gpu-${i + 1}`,
          name: `Plajah Cloud GPU #${i + 1}`,
          transport: 'cloud-gpu',
          silicon: {
            ...silicon,
            siliconClass: 'desktop-dual-silicon',
            label: 'Plajah Cloud Ada/L4 GPU',
            estimatedFilmic1080pFps: cloudPerWorkerFps,
          },
          measuredFps: cloudPerWorkerFps,
        };
        coordinator.registerNode(cloudNode);
        extraFarmFps += cloudPerWorkerFps;
      }
    }

    this.activeCoordinator = coordinator;
    const plan = buildCinemaFrameGraphPlan(job, silicon, { extraFarmFps, staticSpanRatio });
    const fabulaTopology = detectRenderSiliconTopology();

    return {
      silicon,
      fabulaTopology,
      job,
      plan,
      farm: coordinator.getSnapshot(),
      cloudEstimate,
      fabulaGopPlan,
    };
  }

  getActiveCoordinator(): RenderFarmCoordinator | null {
    return this.activeCoordinator;
  }

  getCachedSilicon(): CinemaSiliconProfile | null {
    return this.cachedSilicon;
  }
}

export const plajahCinemaEngine = new PlajahCinemaEngine();
