// native/plajah-playkit-native/src/main.cpp
//
// Phases A1–A4C Plajah Desktop Ultra Native Runtime.
// Hosts the D3D12/Vulkan swapchain behind Plajah.WinUI's transparent WebView2 HUD,
// polls the 4 MiB PKS2 binary scene-sync bus + Named Pipe control channel, runs the
// 7-pass DesktopUltraRenderGraph + vendor UpscalerBridge, and reports 60–240 Hz telemetry.

#include "d3d12_swapchain.h"
#include "fabula_video_pipeline.h"
#include "playkit_ipc.h"
#include "playkit_scene_sync.h"
#include "render_graph.h"
#include "upscaler_bridge.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#endif

namespace plajah {

struct LaunchArgs {
    int64_t parentHwnd = 0;
    std::string gameId = "apex";
    std::string packageDir;
    std::string pipeName;
    std::string shmName;
    std::string sceneShmName;
    std::string upscaler = "taau";
    int width = 1920;
    int height = 1080;
    int maxFrames = 0; // 0 = run until pipe closes when attached to HWND, else 1 frame
    bool selfTest = false;
    bool fabulaProbe = false;
    bool fabulaSelfTest = false;
};

static LaunchArgs parseArgs(int argc, char** argv) {
    LaunchArgs a;
    for (int i = 1; i < argc; i++) {
        std::string k = argv[i];
        if (k == "--self-test") { a.selfTest = true; continue; }
        if (k == "--fabula-probe") { a.fabulaProbe = true; continue; }
        if (k == "--fabula-self-test") { a.fabulaSelfTest = true; continue; }
        if (i + 1 >= argc) break;
        std::string v = argv[i + 1];
        if (k == "--parent-hwnd") { a.parentHwnd = std::stoll(v); i++; }
        else if (k == "--game") { a.gameId = v; i++; }
        else if (k == "--package-dir") { a.packageDir = v; i++; }
        else if (k == "--pipe") { a.pipeName = v; i++; }
        else if (k == "--shm") { a.shmName = v; i++; }
        else if (k == "--scene-shm") { a.sceneShmName = v; i++; }
        else if (k == "--upscaler") { a.upscaler = v; i++; }
        else if (k == "--width") { a.width = std::stoi(v); i++; }
        else if (k == "--height") { a.height = std::stoi(v); i++; }
        else if (k == "--max-frames") { a.maxFrames = std::stoi(v); i++; }
    }
    return a;
}

static int runSelfTest() {
    SceneSyncState state{};
    std::vector<uint8_t> pkt(sizeof(SceneSyncPacketHeader) + sizeof(SceneSyncCmdPrefix) + sizeof(SyncInstanceDesc));
    SceneSyncPacketHeader hdr{ kSceneSyncMagic, kSceneSyncVersion, 0, 7, 1 };
    SceneSyncCmdPrefix pfx{ static_cast<uint8_t>(SceneSyncOp::UpsertInstance), 0, static_cast<uint16_t>(sizeof(SyncInstanceDesc)) };
    SyncInstanceDesc inst{};
    inst.instanceId = 10;
    inst.meshId = 1;
    inst.materialId = 2;
    inst.worldMatrix[0] = inst.worldMatrix[5] = inst.worldMatrix[10] = inst.worldMatrix[15] = 1.0f;
    std::memcpy(pkt.data(), &hdr, sizeof(hdr));
    std::memcpy(pkt.data() + sizeof(hdr), &pfx, sizeof(pfx));
    std::memcpy(pkt.data() + sizeof(hdr) + sizeof(pfx), &inst, sizeof(inst));

    const auto dec = decodeSceneSyncPacket(pkt.data(), pkt.size(), state);
    if (!dec.ok || dec.frameIndex != 7 || state.instances.size() != 1) {
        std::fprintf(stderr, "[SelfTest] PKS2 decode failed: %s\n", dec.error.c_str());
        return 1;
    }

    auto upscaler = createUpscalerBackend(UpscalerKind::Taau);
    UpscalerInitDesc ud{};
    upscaler->initialize(ud);
    DesktopUltraRenderGraph rg;
    RenderGraphConfig cfg{};
    rg.initialize(cfg, upscaler.get());
    const auto stats = rg.executeFrame(7, state, 8.333f);
    if (stats.drawCalls != 1 || stats.frameIndex != 7) {
        std::fprintf(stderr, "[SelfTest] RenderGraph drawCalls mismatch (%u)\n", stats.drawCalls);
        return 2;
    }
    rg.shutdown();
    upscaler->shutdown();
    const int fabRc = FabulaNativeVideoPipeline::runSelfTest();
    if (fabRc != 0) return fabRc;
    std::printf("[PlajahPlaykitNative] Self-test PASSED (PKS2 + 7-pass RenderGraph + TAAU + Fabula Dual-Silicon)\n");
    return 0;
}

} // namespace plajah

int main(int argc, char** argv) {
    using namespace plajah;
    const LaunchArgs args = parseArgs(argc, argv);
    if (args.fabulaProbe) {
        std::printf("%s\n", FabulaNativeVideoPipeline::probeJson().c_str());
        return 0;
    }
    if (args.fabulaSelfTest) return FabulaNativeVideoPipeline::runSelfTest();
    if (args.selfTest) return runSelfTest();

    NativeSwapchainHost swapchain;
    SwapchainInitDesc scDesc{};
    scDesc.parentHwnd = args.parentHwnd;
    scDesc.width = static_cast<uint32_t>(args.width > 0 ? args.width : 1920);
    scDesc.height = static_cast<uint32_t>(args.height > 0 ? args.height : 1080);
    swapchain.initialize(scDesc);

    auto upscaler = createUpscalerBackend(parseUpscalerKind(args.upscaler));
    UpscalerInitDesc initDesc{};
    initDesc.nativeDevice = swapchain.nativeDevicePtr();
    initDesc.outputWidth = scDesc.width;
    initDesc.outputHeight = scDesc.height;
    initDesc.renderWidth = (initDesc.outputWidth * 2) / 3;
    initDesc.renderHeight = (initDesc.outputHeight * 2) / 3;
    if (const char* dllDir = std::getenv("PLAJAH_UPSCALER_DIR")) {
        initDesc.runtimeDllDir = dllDir;
    }
    upscaler->initialize(initDesc);

    DesktopUltraRenderGraph renderGraph;
    RenderGraphConfig rgCfg{};
    rgCfg.outputWidth = initDesc.outputWidth;
    rgCfg.outputHeight = initDesc.outputHeight;
    rgCfg.upscalerQuality = UpscalerQuality::Quality;
    rgCfg.dxrSupported = swapchain.dxrSupported();
    rgCfg.meshShadersSupported = swapchain.meshShadersSupported();
    renderGraph.initialize(rgCfg, upscaler.get());

    std::printf(
        "[PlajahPlaykitNative] game=%s adapter=%s dxr=%d upscaler=%s viewport=%ux%u\n",
        args.gameId.c_str(),
        swapchain.adapterName().c_str(),
        swapchain.dxrSupported() ? 1 : 0,
        args.upscaler.c_str(),
        scDesc.width,
        scDesc.height
    );

#ifdef _WIN32
    HANDLE shmHandle = nullptr;
    PlaykitSharedBus* bus = nullptr;
    if (!args.shmName.empty()) {
        shmHandle = OpenFileMappingA(FILE_MAP_ALL_ACCESS, FALSE, args.shmName.c_str());
        if (shmHandle) {
            bus = static_cast<PlaykitSharedBus*>(MapViewOfFile(shmHandle, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(PlaykitSharedBus)));
        }
    }
    HANDLE sceneShmHandle = nullptr;
    uint8_t* sceneBusBytes = nullptr;
    if (!args.sceneShmName.empty()) {
        sceneShmHandle = OpenFileMappingA(FILE_MAP_READ, FALSE, args.sceneShmName.c_str());
        if (sceneShmHandle) {
            sceneBusBytes = static_cast<uint8_t*>(MapViewOfFile(sceneShmHandle, FILE_MAP_READ, 0, 0, kSceneBusCapacityBytes));
        }
    }
    HANDLE pipeHandle = INVALID_HANDLE_VALUE;
    if (!args.pipeName.empty()) {
        std::string fullPipe = "\\\\.\\pipe\\" + args.pipeName;
        pipeHandle = CreateFileA(fullPipe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
    }

    SceneSyncState sceneState{};
    uint32_t lastSceneSeq = 0;
    uint64_t frameCounter = 0;
    int32_t lastWidth = static_cast<int32_t>(scDesc.width);
    int32_t lastHeight = static_cast<int32_t>(scDesc.height);
    const bool liveLoop = (args.parentHwnd != 0 && pipeHandle != INVALID_HANDLE_VALUE) || args.maxFrames > 1;
    const int frameLimit = args.maxFrames > 0 ? args.maxFrames : (liveLoop ? 0 : 1);

    auto prevTick = std::chrono::steady_clock::now();
    bool running = true;
    while (running) {
        MSG msg{};
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            if (msg.message == WM_QUIT) { running = false; break; }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        if (!running) break;

        // Non-blocking Named Pipe health check + control drain
        if (pipeHandle != INVALID_HANDLE_VALUE) {
            DWORD avail = 0;
            if (!PeekNamedPipe(pipeHandle, nullptr, 0, nullptr, &avail, nullptr)) {
                if (GetLastError() == ERROR_BROKEN_PIPE) break;
            } else if (avail > 0) {
                char buf[4096]{};
                DWORD read = 0;
                if (ReadFile(pipeHandle, buf, std::min<DWORD>(avail, sizeof(buf) - 1), &read, nullptr) && read > 0) {
                    if (std::strstr(buf, "\"stop\"")) break;
                }
            }
        }

        // Handle shared-memory viewport resizes
        if (bus && bus->magic == kBusMagic && bus->version == kBusVersion) {
            if (bus->viewportWidth > 0 && bus->viewportHeight > 0 &&
                (bus->viewportWidth != lastWidth || bus->viewportHeight != lastHeight)) {
                lastWidth = bus->viewportWidth;
                lastHeight = bus->viewportHeight;
                swapchain.resize(static_cast<uint32_t>(lastWidth), static_cast<uint32_t>(lastHeight));
                renderGraph.resize(static_cast<uint32_t>(lastWidth), static_cast<uint32_t>(lastHeight));
            }
        }

        // Poll 4 MiB PKS2 scene-sync shared memory bus
        if (sceneBusBytes) {
            SceneBusHeader sHdr{};
            std::memcpy(&sHdr, sceneBusBytes, sizeof(sHdr));
            if (sHdr.magic == kSceneSyncMagic &&
                sHdr.writeSequence != lastSceneSeq &&
                sHdr.packetByteLength > 0 &&
                sHdr.packetByteLength <= (kSceneBusCapacityBytes - sizeof(SceneBusHeader))) {
                if (decodeSceneSyncPacket(sceneBusBytes + sizeof(SceneBusHeader), sHdr.packetByteLength, sceneState).ok) {
                    lastSceneSeq = sHdr.writeSequence;
                }
            }
        }

        const auto nowTick = std::chrono::steady_clock::now();
        const float dtMs = std::max(1.0f, std::chrono::duration<float, std::milli>(nowTick - prevTick).count());
        prevTick = nowTick;

        frameCounter++;
        const FramePassStats stats = renderGraph.executeFrame(
            sceneState.lastFrameIndex > 0 ? sceneState.lastFrameIndex : frameCounter,
            sceneState,
            dtMs
        );
        swapchain.presentFrame(sceneState);

        if (bus && bus->magic == kBusMagic && bus->version == kBusVersion) {
            bus->telemetry.frameIndex = stats.frameIndex;
            bus->telemetry.frameMs = stats.cpuFrameMs > 0.0f ? stats.cpuFrameMs : dtMs;
            bus->telemetry.gpuMs = stats.estimatedGpuMs;
            bus->telemetry.renderScale = stats.renderScale;
            bus->telemetry.drawCalls = stats.drawCalls;
            bus->telemetry.triangles = stats.triangles;
            bus->telemetry.activeUpscalerId = static_cast<uint32_t>(stats.activeUpscaler);
            bus->telemetry.dxrActive = stats.dxrReflectionsActive ? 1u : 0u;
        }

        if (frameLimit > 0 && static_cast<int>(frameCounter) >= frameLimit) break;
        if (liveLoop) std::this_thread::sleep_for(std::chrono::milliseconds(4));
    }

    if (pipeHandle != INVALID_HANDLE_VALUE) CloseHandle(pipeHandle);
    if (sceneBusBytes) UnmapViewOfFile(sceneBusBytes);
    if (sceneShmHandle) CloseHandle(sceneShmHandle);
    if (bus) UnmapViewOfFile(bus);
    if (shmHandle) CloseHandle(shmHandle);
#endif

    renderGraph.shutdown();
    upscaler->shutdown();
    swapchain.shutdown();
    return 0;
}
