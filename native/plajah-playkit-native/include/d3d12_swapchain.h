#pragma once
// native/plajah-playkit-native/include/d3d12_swapchain.h
//
// Phase 4C — Live DirectX 12 Device + DXGI Flip-Discard Swapchain host embedded inside
// Plajah.WinUI's child HWND (with portable headless/Vulkan stub on Linux/macOS).

#include "playkit_scene_sync.h"

#include <cstdint>
#include <string>

namespace plajah {

struct SwapchainInitDesc {
    int64_t parentHwnd = 0;
    uint32_t width = 1920;
    uint32_t height = 1080;
    bool enableVSync = false;
};

class NativeSwapchainHost {
public:
    NativeSwapchainHost();
    ~NativeSwapchainHost();

    NativeSwapchainHost(const NativeSwapchainHost&) = delete;
    NativeSwapchainHost& operator=(const NativeSwapchainHost&) = delete;

    bool initialize(const SwapchainInitDesc& desc);
    void resize(uint32_t width, uint32_t height);
    bool presentFrame(const SceneSyncState& scene);
    void shutdown();

    bool isHardwareReady() const;
    bool dxrSupported() const;
    bool meshShadersSupported() const;
    void* nativeDevicePtr() const;
    std::string adapterName() const;

private:
    struct Impl;
    Impl* impl_ = nullptr;
};

} // namespace plajah
