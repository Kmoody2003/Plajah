#pragma once
// native/plajah-playkit-native/include/render_graph.h
//
// Desktop Ultra Phase A3 — 7-Pass NVRHI Render Graph mirroring playkit/render/pipeline.ts:
//   1. ShadowAtlasPass          (4096^2 cascaded directional shadow maps)
//   2. GBufferMotionPass        (playkit_pbr_gbuffer.slang: Albedo, Normal/Rough, MotionVectors, Denoiser Guides)
//   3. DeferredLightingDxrPass  (PBR + SH9 GI + DXR Tier 1.1 reflections/AO when supported)
//   4. VolumetricFroxelPass     (frosted aerial perspective & weather fog)
//   5. UpscalerDispatchPass     (NVIDIA DLSS 4 + RR / AMD FSR 3.1 / Intel XeSS 2 / TAAU + Reflex markers)
//   6. PostTonemapPass          (ACES Filmic HDR tonemap + bloom)
//   7. PresentPass              (DXGI Flip-Discard / Vulkan FIFO_RELAXED swapchain present)

#include "playkit_scene_sync.h"
#include "upscaler_bridge.h"

#include <cstdint>
#include <string>
#include <vector>

namespace plajah {

struct DrawBatchItem {
    uint32_t instanceId = 0;
    uint32_t meshId = 0;
    uint32_t materialId = 0;
    uint32_t vertexCount = 0;
};

struct FramePassStats {
    uint64_t frameIndex = 0;
    uint32_t renderWidth = 1280;
    uint32_t renderHeight = 720;
    uint32_t outputWidth = 1920;
    uint32_t outputHeight = 1080;
    float renderScale = 0.67f;
    uint32_t drawCalls = 0;
    uint32_t triangles = 0;
    uint32_t activeLights = 0;
    float cpuFrameMs = 0.0f;
    float estimatedGpuMs = 0.0f;
    bool dxrReflectionsActive = false;
    UpscalerKind activeUpscaler = UpscalerKind::Taau;
};

struct RenderGraphConfig {
    uint32_t outputWidth = 1920;
    uint32_t outputHeight = 1080;
    UpscalerQuality upscalerQuality = UpscalerQuality::Quality;
    bool dxrSupported = false;
    bool meshShadersSupported = false;
};

class DesktopUltraRenderGraph {
public:
    DesktopUltraRenderGraph() = default;

    bool initialize(const RenderGraphConfig& cfg, IUpscalerBackend* upscaler);
    void resize(uint32_t outputWidth, uint32_t outputHeight);
    FramePassStats executeFrame(uint64_t frameIndex, const SceneSyncState& scene, float deltaTimeMs);
    void shutdown();

    static float renderScaleForQuality(UpscalerQuality q);
    const std::vector<DrawBatchItem>& lastSortedBatches() const { return sortedBatches_; }

private:
    void rebuildRenderTargets();

    RenderGraphConfig cfg_{};
    IUpscalerBackend* upscaler_ = nullptr;
    uint32_t renderWidth_ = 1280;
    uint32_t renderHeight_ = 720;
    float renderScale_ = 0.67f;
    bool initialized_ = false;
    std::vector<DrawBatchItem> sortedBatches_;
};

} // namespace plajah
