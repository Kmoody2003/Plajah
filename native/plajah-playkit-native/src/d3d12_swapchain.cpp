// native/plajah-playkit-native/src/d3d12_swapchain.cpp
//
// Phase 4C — Real D3D12 Device + High-Performance DXGI Adapter + Triple-Buffered Flip-Discard
// Swapchain hosted inside a child Win32 HWND behind Plajah.WinUI's transparent WebView2 HUD.

#include "d3d12_swapchain.h"

#include <algorithm>
#include <cstdio>

#ifdef _WIN32
#include <windows.h>
#include <wrl/client.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#endif

namespace plajah {

#ifdef _WIN32
using Microsoft::WRL::ComPtr;

static constexpr uint32_t kFrameCount = 3;

static LRESULT CALLBACK childWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    if (msg == WM_ERASEBKGND) return 1;
    return DefWindowProcW(hwnd, msg, wp, lp);
}

struct NativeSwapchainHost::Impl {
    HWND childHwnd = nullptr;
    uint32_t width = 1920;
    uint32_t height = 1080;
    bool vsync = false;
    bool tearingAllowed = false;
    bool dxr = false;
    bool meshShaders = false;
    std::string adapter;

    ComPtr<IDXGIFactory6> factory;
    ComPtr<ID3D12Device> device;
    ComPtr<ID3D12CommandQueue> queue;
    ComPtr<IDXGISwapChain4> swapchain;
    ComPtr<ID3D12DescriptorHeap> rtvHeap;
    uint32_t rtvStride = 0;
    ComPtr<ID3D12Resource> renderTargets[kFrameCount];
    ComPtr<ID3D12CommandAllocator> allocators[kFrameCount];
    ComPtr<ID3D12GraphicsCommandList> cmdList;
    ComPtr<ID3D12Fence> fence;
    HANDLE fenceEvent = nullptr;
    uint64_t fenceValues[kFrameCount]{};
    uint32_t frameIdx = 0;

    void waitForGpu() {
        if (!queue || !fence || !fenceEvent) return;
        const uint64_t val = ++fenceValues[frameIdx];
        if (SUCCEEDED(queue->Signal(fence.Get(), val))) {
            if (fence->GetCompletedValue() < val) {
                fence->SetEventOnCompletion(val, fenceEvent);
                WaitForSingleObject(fenceEvent, 2000);
            }
        }
    }

    bool createBackBuffers() {
        D3D12_CPU_DESCRIPTOR_HANDLE handle = rtvHeap->GetCPUDescriptorHandleForHeapStart();
        for (uint32_t i = 0; i < kFrameCount; i++) {
            if (FAILED(swapchain->GetBuffer(i, IID_PPV_ARGS(&renderTargets[i])))) return false;
            device->CreateRenderTargetView(renderTargets[i].Get(), nullptr, handle);
            handle.ptr += rtvStride;
        }
        frameIdx = swapchain->GetCurrentBackBufferIndex();
        return true;
    }

    void releaseBackBuffers() {
        for (uint32_t i = 0; i < kFrameCount; i++) renderTargets[i].Reset();
    }
};

NativeSwapchainHost::NativeSwapchainHost() : impl_(new Impl()) {}
NativeSwapchainHost::~NativeSwapchainHost() {
    shutdown();
    delete impl_;
}

bool NativeSwapchainHost::initialize(const SwapchainInitDesc& desc) {
    impl_->width = std::max(320u, desc.width);
    impl_->height = std::max(240u, desc.height);
    impl_->vsync = desc.enableVSync;

    if (FAILED(CreateDXGIFactory2(0, IID_PPV_ARGS(&impl_->factory)))) return false;

    BOOL allowTearing = FALSE;
    if (SUCCEEDED(impl_->factory->CheckFeatureSupport(DXGI_FEATURE_PRESENT_ALLOW_TEARING, &allowTearing, sizeof(allowTearing)))) {
        impl_->tearingAllowed = (allowTearing == TRUE);
    }

    ComPtr<IDXGIAdapter1> chosen;
    for (UINT i = 0; impl_->factory->EnumAdapterByGpuPreference(i, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, IID_PPV_ARGS(&chosen)) != DXGI_ERROR_NOT_FOUND; i++) {
        DXGI_ADAPTER_DESC1 ad{};
        chosen->GetDesc1(&ad);
        if (ad.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) { chosen.Reset(); continue; }
        if (SUCCEEDED(D3D12CreateDevice(chosen.Get(), D3D_FEATURE_LEVEL_12_0, IID_PPV_ARGS(&impl_->device)))) {
            char narrow[256]{};
            WideCharToMultiByte(CP_UTF8, 0, ad.Description, -1, narrow, sizeof(narrow) - 1, nullptr, nullptr);
            impl_->adapter = narrow;
            break;
        }
        chosen.Reset();
    }
    if (!impl_->device) return false;

    // Query DXR Tier & Mesh Shader support for DesktopUltraRenderGraph
    D3D12_FEATURE_DATA_D3D12_OPTIONS5 opt5{};
    if (SUCCEEDED(impl_->device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS5, &opt5, sizeof(opt5)))) {
        impl_->dxr = opt5.RaytracingTier >= D3D12_RAYTRACING_TIER_1_0;
    }
    D3D12_FEATURE_DATA_D3D12_OPTIONS7 opt7{};
    if (SUCCEEDED(impl_->device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS7, &opt7, sizeof(opt7)))) {
        impl_->meshShaders = opt7.MeshShaderTier >= D3D12_MESH_SHADER_TIER_1;
    }

    D3D12_COMMAND_QUEUE_DESC qd{};
    qd.Type = D3D12_COMMAND_LIST_TYPE_DIRECT;
    if (FAILED(impl_->device->CreateCommandQueue(&qd, IID_PPV_ARGS(&impl_->queue)))) return false;

    // Without a parent HWND (e.g. headless self-test), keep device ready without swapchain
    if (desc.parentHwnd == 0) return true;

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = childWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"PlajahPlaykitNativeSurface";
    RegisterClassExW(&wc);

    HWND parent = reinterpret_cast<HWND>(static_cast<intptr_t>(desc.parentHwnd));
    impl_->childHwnd = CreateWindowExW(
        0,
        wc.lpszClassName,
        L"PlajahPlaykitNative",
        WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
        0, 0,
        static_cast<int>(impl_->width),
        static_cast<int>(impl_->height),
        parent,
        nullptr,
        wc.hInstance,
        nullptr
    );
    if (!impl_->childHwnd) return false;

    DXGI_SWAP_CHAIN_DESC1 scd{};
    scd.BufferCount = kFrameCount;
    scd.Width = impl_->width;
    scd.Height = impl_->height;
    scd.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
    scd.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    scd.SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD;
    scd.SampleDesc.Count = 1;
    scd.Flags = impl_->tearingAllowed ? DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING : 0;

    ComPtr<IDXGISwapChain1> sc1;
    if (FAILED(impl_->factory->CreateSwapChainForHwnd(impl_->queue.Get(), impl_->childHwnd, &scd, nullptr, nullptr, &sc1))) {
        return false;
    }
    if (FAILED(sc1.As(&impl_->swapchain))) return false;

    D3D12_DESCRIPTOR_HEAP_DESC rtvDesc{};
    rtvDesc.NumDescriptors = kFrameCount;
    rtvDesc.Type = D3D12_DESCRIPTOR_HEAP_TYPE_RTV;
    if (FAILED(impl_->device->CreateDescriptorHeap(&rtvDesc, IID_PPV_ARGS(&impl_->rtvHeap)))) return false;
    impl_->rtvStride = impl_->device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_RTV);
    if (!impl_->createBackBuffers()) return false;

    for (uint32_t i = 0; i < kFrameCount; i++) {
        if (FAILED(impl_->device->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT, IID_PPV_ARGS(&impl_->allocators[i])))) {
            return false;
        }
    }
    if (FAILED(impl_->device->CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, impl_->allocators[0].Get(), nullptr, IID_PPV_ARGS(&impl_->cmdList)))) {
        return false;
    }
    impl_->cmdList->Close();

    if (FAILED(impl_->device->CreateFence(0, D3D12_FENCE_FLAG_NONE, IID_PPV_ARGS(&impl_->fence)))) return false;
    impl_->fenceEvent = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    return impl_->fenceEvent != nullptr;
}

void NativeSwapchainHost::resize(uint32_t width, uint32_t height) {
    if (!impl_->swapchain) return;
    impl_->width = std::max(320u, width);
    impl_->height = std::max(240u, height);
    if (impl_->childHwnd) {
        MoveWindow(impl_->childHwnd, 0, 0, static_cast<int>(impl_->width), static_cast<int>(impl_->height), FALSE);
    }
    impl_->waitForGpu();
    impl_->releaseBackBuffers();
    const UINT flags = impl_->tearingAllowed ? DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING : 0;
    if (SUCCEEDED(impl_->swapchain->ResizeBuffers(kFrameCount, impl_->width, impl_->height, DXGI_FORMAT_R8G8B8A8_UNORM, flags))) {
        impl_->createBackBuffers();
    }
}

bool NativeSwapchainHost::presentFrame(const SceneSyncState& scene) {
    if (!impl_->swapchain || !impl_->cmdList) return true;

    const uint32_t idx = impl_->frameIdx;
    auto& alloc = impl_->allocators[idx];
    if (FAILED(alloc->Reset())) return false;
    if (FAILED(impl_->cmdList->Reset(alloc.Get(), nullptr))) return false;

    D3D12_RESOURCE_BARRIER toRt{};
    toRt.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
    toRt.Transition.pResource = impl_->renderTargets[idx].Get();
    toRt.Transition.StateBefore = D3D12_RESOURCE_STATE_PRESENT;
    toRt.Transition.StateAfter = D3D12_RESOURCE_STATE_RENDER_TARGET;
    toRt.Transition.Subresource = D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES;
    impl_->cmdList->ResourceBarrier(1, &toRt);

    D3D12_CPU_DESCRIPTOR_HANDLE rtv = impl_->rtvHeap->GetCPUDescriptorHandleForHeapStart();
    rtv.ptr += static_cast<SIZE_T>(idx) * impl_->rtvStride;

    const float clearColor[4] = {
        scene.hasEnvironment ? scene.environment.fogColor[0] : 0.04f,
        scene.hasEnvironment ? scene.environment.fogColor[1] : 0.06f,
        scene.hasEnvironment ? scene.environment.fogColor[2] : 0.11f,
        1.0f,
    };
    impl_->cmdList->OMSetRenderTargets(1, &rtv, FALSE, nullptr);
    impl_->cmdList->ClearRenderTargetView(rtv, clearColor, 0, nullptr);

    D3D12_RESOURCE_BARRIER toPresent = toRt;
    toPresent.Transition.StateBefore = D3D12_RESOURCE_STATE_RENDER_TARGET;
    toPresent.Transition.StateAfter = D3D12_RESOURCE_STATE_PRESENT;
    impl_->cmdList->ResourceBarrier(1, &toPresent);

    if (FAILED(impl_->cmdList->Close())) return false;
    ID3D12CommandList* lists[] = { impl_->cmdList.Get() };
    impl_->queue->ExecuteCommandLists(1, lists);

    const UINT syncInterval = impl_->vsync ? 1u : 0u;
    const UINT presentFlags = (!impl_->vsync && impl_->tearingAllowed) ? DXGI_PRESENT_ALLOW_TEARING : 0u;
    impl_->swapchain->Present(syncInterval, presentFlags);

    impl_->waitForGpu();
    impl_->frameIdx = impl_->swapchain->GetCurrentBackBufferIndex();
    return true;
}

void NativeSwapchainHost::shutdown() {
    if (!impl_) return;
    impl_->waitForGpu();
    impl_->releaseBackBuffers();
    if (impl_->fenceEvent) { CloseHandle(impl_->fenceEvent); impl_->fenceEvent = nullptr; }
    impl_->fence.Reset();
    impl_->cmdList.Reset();
    for (uint32_t i = 0; i < kFrameCount; i++) impl_->allocators[i].Reset();
    impl_->rtvHeap.Reset();
    impl_->swapchain.Reset();
    impl_->queue.Reset();
    impl_->device.Reset();
    impl_->factory.Reset();
    if (impl_->childHwnd) { DestroyWindow(impl_->childHwnd); impl_->childHwnd = nullptr; }
}

bool NativeSwapchainHost::isHardwareReady() const { return impl_->device != nullptr; }
bool NativeSwapchainHost::dxrSupported() const { return impl_->dxr; }
bool NativeSwapchainHost::meshShadersSupported() const { return impl_->meshShaders; }
void* NativeSwapchainHost::nativeDevicePtr() const { return impl_->device.Get(); }
std::string NativeSwapchainHost::adapterName() const { return impl_->adapter; }

#else

struct NativeSwapchainHost::Impl {
    uint32_t width = 1920;
    uint32_t height = 1080;
};

NativeSwapchainHost::NativeSwapchainHost() : impl_(new Impl()) {}
NativeSwapchainHost::~NativeSwapchainHost() { delete impl_; }
bool NativeSwapchainHost::initialize(const SwapchainInitDesc& desc) {
    impl_->width = std::max(320u, desc.width);
    impl_->height = std::max(240u, desc.height);
    return true;
}
void NativeSwapchainHost::resize(uint32_t width, uint32_t height) {
    impl_->width = std::max(320u, width);
    impl_->height = std::max(240u, height);
}
bool NativeSwapchainHost::presentFrame(const SceneSyncState&) { return true; }
void NativeSwapchainHost::shutdown() {}
bool NativeSwapchainHost::isHardwareReady() const { return false; }
bool NativeSwapchainHost::dxrSupported() const { return false; }
bool NativeSwapchainHost::meshShadersSupported() const { return false; }
void* NativeSwapchainHost::nativeDevicePtr() const { return nullptr; }
std::string NativeSwapchainHost::adapterName() const { return "Vulkan/Portable Stub"; }

#endif

} // namespace plajah
