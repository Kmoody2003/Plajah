#pragma once
// native/plajah-playkit-native/include/upscaler_bridge.h
//
// Vendor-agnostic temporal upscaling & low-latency bridge.
// One render-graph input contract feeds:
//   - NVIDIA Streamline (DLSS 4 Super Resolution, Ray Reconstruction, Frame Gen + NVIDIA Reflex)
//   - AMD FidelityFX FSR 3.1 / 4
//   - Intel XeSS 2 (XMX / DP4a on Intel Arc)
//   - Built-in TAAU fallback

#include <cstdint>
#include <memory>
#include <string>

namespace plajah {

enum class UpscalerKind : uint32_t {
    None = 0,
    Taau = 1,
    Fsr3 = 2,
    XeSS = 3,
    Dlss = 4,
};

enum class UpscalerQuality : uint32_t {
    NativeAA = 0,
    Quality = 1,
    Balanced = 2,
    Performance = 3,
    UltraPerformance = 4,
};

struct UpscalerInitDesc {
    void* nativeDevice = nullptr;       // ID3D12Device* or VkDevice
    void* nativePhysicalDevice = nullptr;
    uint32_t renderWidth = 1920;
    uint32_t renderHeight = 1080;
    uint32_t outputWidth = 3840;
    uint32_t outputHeight = 2160;
    UpscalerQuality quality = UpscalerQuality::Quality;
    bool enableFrameGen = false;
    bool enableRayReconstruction = false;
    bool enableReflex = true;
    std::string runtimeDllDir;          // %LOCALAPPDATA%\Plajah\Runtime\upscalers
};

struct UpscalerEvalInputs {
    void* commandList = nullptr;        // ID3D12GraphicsCommandList* or VkCommandBuffer
    void* colorHdr = nullptr;           // R16G16B16A16_FLOAT
    void* depthReversedZ = nullptr;     // D32_FLOAT
    void* motionVectors = nullptr;      // R16G16_FLOAT
    void* diffuseAlbedo = nullptr;      // R8G8B8A8_UNORM (optional; used by DLSS RR)
    void* specularAlbedo = nullptr;     // R8G8B8A8_UNORM (optional; used by DLSS RR)
    void* normalsRoughness = nullptr;   // R16G16B16A16_FLOAT (optional; used by DLSS RR)
    void* reactiveMask = nullptr;       // R8_UNORM
    void* outputColorHdr = nullptr;     // R16G16B16A16_FLOAT @ output resolution
    float jitterOffsetX = 0.0f;
    float jitterOffsetY = 0.0f;
    float deltaTimeMs = 16.6667f;
    float exposure = 1.0f;
    bool resetHistory = false;
};

class IUpscalerBackend {
public:
    virtual ~IUpscalerBackend() = default;
    virtual UpscalerKind kind() const = 0;
    virtual bool initialize(const UpscalerInitDesc& desc) = 0;
    virtual void beginFrameMarker(uint64_t frameIndex) = 0; // NVIDIA Reflex SIM_START
    virtual void evaluate(const UpscalerEvalInputs& in) = 0;
    virtual void endFrameMarker(uint64_t frameIndex) = 0;   // NVIDIA Reflex PRESENT_END
    virtual void shutdown() = 0;
};

inline UpscalerKind parseUpscalerKind(const std::string& name) {
    if (name == "dlss") return UpscalerKind::Dlss;
    if (name == "xess") return UpscalerKind::XeSS;
    if (name == "fsr3") return UpscalerKind::Fsr3;
    if (name == "taau") return UpscalerKind::Taau;
    return UpscalerKind::None;
}

std::unique_ptr<IUpscalerBackend> createUpscalerBackend(UpscalerKind requested);

} // namespace plajah
