#pragma once
// native/plajah-playkit-native/include/playkit_scene_sync.h
//
// Desktop Ultra Phase A2 — Byte-exact C++20 decoder for the Playkit PKS2 Binary Scene-Sync
// Stream matching playkit/render/nativeSceneSync.ts and NativePlaykitHost.cs.

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <unordered_map>

namespace plajah {

static constexpr uint32_t kSceneSyncMagic = 0x504B5332u; // "PKS2"
static constexpr uint16_t kSceneSyncVersion = 1u;
static constexpr uint32_t kSceneBusCapacityBytes = 4u * 1024u * 1024u; // 4 MiB shared ring buffer

enum class SceneSyncOp : uint8_t {
    SetCamera = 0x01,
    SetEnvironment = 0x02,
    UpsertMaterial = 0x03,
    UpsertMeshRef = 0x04,
    UpsertInstance = 0x05,
    RemoveInstance = 0x06,
    UpsertLight = 0x07,
    RemoveLight = 0x08,
};

#pragma pack(push, 1)
struct SceneBusHeader {
    uint32_t magic;            // kSceneSyncMagic ("PKS2")
    uint32_t writeSequence;    // monotonically incremented after payload bytes are written
    uint32_t packetByteLength; // valid bytes immediately following this 16-byte header
    uint32_t reserved;
};

struct SceneSyncPacketHeader {
    uint32_t magic;
    uint16_t version;
    uint16_t flags;
    uint32_t frameIndex;
    uint32_t commandCount;
};

struct SceneSyncCmdPrefix {
    uint8_t op;
    uint8_t flags;
    uint16_t payloadBytes;
};

struct SyncCameraState {
    std::array<float, 16> viewProj{};
    std::array<float, 16> prevViewProj{};
    std::array<float, 3> cameraPos{};
    std::array<float, 2> jitter{};
};

struct SyncEnvironmentState {
    std::array<float, 3> sunDir{ 0.3f, 0.85f, 0.4f };
    float sunIntensity = 2.5f;
    std::array<float, 3> sunColor{ 1.0f, 0.96f, 0.88f };
    float exposure = 1.0f;
    std::array<float, 3> fogColor{ 0.1f, 0.13f, 0.19f };
    float fogDensity = 0.004f;
    std::array<float, 3> ambientTop{ 0.25f, 0.35f, 0.55f };
    float wetness = 0.0f;
    std::array<float, 3> ambientGround{ 0.12f, 0.11f, 0.10f };
    float timeSec = 0.0f;
};

struct SyncMaterialDesc {
    uint32_t materialId = 0;
    std::array<float, 4> albedo{ 1.0f, 1.0f, 1.0f, 1.0f };
    std::array<float, 3> emissive{ 0.0f, 0.0f, 0.0f };
    float roughness = 0.5f;
    float metalness = 0.0f;
    float clearcoat = 0.0f;
    float anisotropy = 0.0f;
    uint32_t flags = 0;
};

struct SyncInstanceDesc {
    uint32_t instanceId = 0;
    uint32_t meshId = 0;
    uint32_t materialId = 0;
    std::array<float, 16> worldMatrix{};
};

struct SyncLightDesc {
    uint32_t lightId = 0;
    uint32_t lightType = 0; // 0=point, 1=spot, 2=rect
    std::array<float, 3> pos{};
    std::array<float, 3> color{ 1.0f, 1.0f, 1.0f };
    float intensity = 1.0f;
    float range = 20.0f;
    float spotAngle = 0.785f;
};
#pragma pack(pop)

static_assert(sizeof(SceneBusHeader) == 16, "SceneBusHeader must be 16 bytes");
static_assert(sizeof(SceneSyncPacketHeader) == 16, "SceneSyncPacketHeader must be 16 bytes");
static_assert(sizeof(SceneSyncCmdPrefix) == 4, "SceneSyncCmdPrefix must be 4 bytes");
static_assert(sizeof(SyncCameraState) == 148, "SyncCameraState must be 148 bytes");
static_assert(sizeof(SyncEnvironmentState) == 80, "SyncEnvironmentState must be 80 bytes");
static_assert(sizeof(SyncMaterialDesc) == 52, "SyncMaterialDesc must be 52 bytes");
static_assert(sizeof(SyncInstanceDesc) == 76, "SyncInstanceDesc must be 76 bytes");
static_assert(sizeof(SyncLightDesc) == 44, "SyncLightDesc must be 44 bytes");

struct SyncMeshRefDesc {
    uint32_t meshId = 0;
    uint32_t vertexCount = 0;
    std::string assetUri;
};

/** Retained NVRHI-ready mirror of the Playkit scene graph updated at 60–240 Hz. */
struct SceneSyncState {
    uint32_t lastFrameIndex = 0;
    bool hasCamera = false;
    bool hasEnvironment = false;
    SyncCameraState camera{};
    SyncEnvironmentState environment{};
    std::unordered_map<uint32_t, SyncMaterialDesc> materials;
    std::unordered_map<uint32_t, SyncMeshRefDesc> meshes;
    std::unordered_map<uint32_t, SyncInstanceDesc> instances;
    std::unordered_map<uint32_t, SyncLightDesc> lights;

    uint32_t estimatedDrawCalls() const { return static_cast<uint32_t>(instances.size()); }
    uint32_t estimatedTriangles() const;
};

struct SceneSyncDecodeResult {
    bool ok = false;
    uint32_t frameIndex = 0;
    uint32_t appliedCommands = 0;
    std::string error;
};

SceneSyncDecodeResult decodeSceneSyncPacket(const uint8_t* data, size_t size, SceneSyncState& state);

} // namespace plajah
