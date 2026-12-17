#pragma once
// native/plajah-playkit-native/include/fabula_video_pipeline.h
//
// Fabula HyperRender Wave 3 — Native Zero-Readback D3D12/Vulkan Video Compute
// & Multi-Adapter Dual-Silicon Hardware Encoder Topology (NVENC + Intel QSV + AMF).

#include <cstdint>
#include <string>
#include <vector>

namespace plajah {

enum class VideoSiliconVendor : uint8_t {
    Nvidia = 0,
    Intel = 1,
    Amd = 2,
    Apple = 3,
    Qualcomm = 4,
    Software = 5,
};

struct VideoSiliconAdapter {
    uint32_t adapterIndex = 0;
    uint32_t vendorId = 0;
    uint32_t deviceId = 0;
    uint64_t dedicatedVramMb = 0;
    VideoSiliconVendor vendor = VideoSiliconVendor::Software;
    std::string adapterName;
    std::string encoderBackend; // "nvenc" | "qsv" | "amf" | "videotoolbox" | "vaapi" | "mft"
    uint32_t concurrentEncodeSessions = 1;
    bool supportsHevc10Bit = false;
    bool supportsAv1 = false;
    bool supportsD3D12Video = false;
    bool zeroReadbackSupported = false;
};

struct FabulaDualSiliconProbe {
    bool dualSiliconSwarmReady = false;
    uint32_t totalEncodeSessions = 0;
    std::string summary;
    std::vector<VideoSiliconAdapter> adapters;
};

struct NativeGopWorkSlice {
    uint32_t gopIndex = 0;
    uint32_t startFrame = 0;
    uint32_t endFrame = 0;
    uint32_t assignedAdapterIndex = 0;
    std::string assignedBackend;
};

struct FabulaVideoSurfaceConfig {
    uint32_t width = 1920;
    uint32_t height = 1080;
    bool tenBitP010 = false;
};

class FabulaNativeVideoPipeline {
public:
    FabulaNativeVideoPipeline();
    ~FabulaNativeVideoPipeline();

    FabulaNativeVideoPipeline(const FabulaNativeVideoPipeline&) = delete;
    FabulaNativeVideoPipeline& operator=(const FabulaNativeVideoPipeline&) = delete;

    /** Enumerate ALL hardware video silicon adapters (discrete NVIDIA + Intel iGPU + AMD). */
    static FabulaDualSiliconProbe probeSilicon();

    /** Serialize probe results as compact JSON for Plajah.WinUI & WebView2 bridge. */
    static std::string probeJson();

    /** Deterministically assign GOP segments across all discovered hardware encoder sessions. */
    static std::vector<NativeGopWorkSlice> planDualSiliconGops(
        uint32_t totalFrames,
        uint32_t gopFrames,
        const FabulaDualSiliconProbe& probe);

    /** Initialize VRAM-resident compute + NV12/P010 zero-readback surfaces on the primary adapter. */
    bool initializeSurfaces(const FabulaVideoSurfaceConfig& cfg);
    void shutdown();

    bool isZeroReadbackReady() const;
    uint32_t surfaceWidth() const;
    uint32_t surfaceHeight() const;

    /** Self-test verifying DXGI multi-adapter discovery, GOP dual-silicon dispatch, and surface lifecycle. */
    static int runSelfTest();

private:
    struct Impl;
    Impl* impl_ = nullptr;
};

} // namespace plajah
