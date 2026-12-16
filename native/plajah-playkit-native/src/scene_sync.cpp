// native/plajah-playkit-native/src/scene_sync.cpp
//
// Bounds-checked C++20 decoder for Playkit PKS2 Binary Scene-Sync packets.

#include "playkit_scene_sync.h"

#include <cstring>

namespace plajah {

uint32_t SceneSyncState::estimatedTriangles() const {
    uint64_t totalVerts = 0;
    for (const auto& [_, inst] : instances) {
        auto it = meshes.find(inst.meshId);
        if (it != meshes.end()) {
            totalVerts += it->second.vertexCount;
        }
    }
    const uint64_t tris = totalVerts / 3u;
    return tris > 0xFFFFFFFFull ? 0xFFFFFFFFu : static_cast<uint32_t>(tris);
}

SceneSyncDecodeResult decodeSceneSyncPacket(const uint8_t* data, size_t size, SceneSyncState& state) {
    SceneSyncDecodeResult res{};
    if (!data || size < sizeof(SceneSyncPacketHeader)) {
        res.error = "PKS2 packet truncated (< 16 bytes)";
        return res;
    }

    SceneSyncPacketHeader hdr{};
    std::memcpy(&hdr, data, sizeof(hdr));
    if (hdr.magic != kSceneSyncMagic) {
        res.error = "Invalid PKS2 magic";
        return res;
    }
    if (hdr.version != kSceneSyncVersion) {
        res.error = "Unsupported PKS2 version";
        return res;
    }

    size_t offset = sizeof(SceneSyncPacketHeader);
    for (uint32_t i = 0; i < hdr.commandCount; i++) {
        if (offset + sizeof(SceneSyncCmdPrefix) > size) {
            res.error = "PKS2 command header out of bounds";
            return res;
        }
        SceneSyncCmdPrefix prefix{};
        std::memcpy(&prefix, data + offset, sizeof(prefix));
        offset += sizeof(SceneSyncCmdPrefix);

        if (offset + prefix.payloadBytes > size) {
            res.error = "PKS2 command payload out of bounds";
            return res;
        }
        const uint8_t* payload = data + offset;
        const auto op = static_cast<SceneSyncOp>(prefix.op);

        switch (op) {
            case SceneSyncOp::SetCamera: {
                if (prefix.payloadBytes != sizeof(SyncCameraState)) {
                    res.error = "Invalid SetCamera payload size";
                    return res;
                }
                std::memcpy(&state.camera, payload, sizeof(SyncCameraState));
                state.hasCamera = true;
                break;
            }
            case SceneSyncOp::SetEnvironment: {
                if (prefix.payloadBytes != sizeof(SyncEnvironmentState)) {
                    res.error = "Invalid SetEnvironment payload size";
                    return res;
                }
                std::memcpy(&state.environment, payload, sizeof(SyncEnvironmentState));
                state.hasEnvironment = true;
                break;
            }
            case SceneSyncOp::UpsertMaterial: {
                if (prefix.payloadBytes != sizeof(SyncMaterialDesc)) {
                    res.error = "Invalid UpsertMaterial payload size";
                    return res;
                }
                SyncMaterialDesc mat{};
                std::memcpy(&mat, payload, sizeof(SyncMaterialDesc));
                state.materials[mat.materialId] = mat;
                break;
            }
            case SceneSyncOp::UpsertMeshRef: {
                if (prefix.payloadBytes < 8u) {
                    res.error = "Invalid UpsertMeshRef payload size";
                    return res;
                }
                SyncMeshRefDesc mesh{};
                std::memcpy(&mesh.meshId, payload, 4);
                std::memcpy(&mesh.vertexCount, payload + 4, 4);
                const size_t uriLen = prefix.payloadBytes - 8u;
                mesh.assetUri.assign(reinterpret_cast<const char*>(payload + 8), uriLen);
                state.meshes[mesh.meshId] = std::move(mesh);
                break;
            }
            case SceneSyncOp::UpsertInstance: {
                if (prefix.payloadBytes != sizeof(SyncInstanceDesc)) {
                    res.error = "Invalid UpsertInstance payload size";
                    return res;
                }
                SyncInstanceDesc inst{};
                std::memcpy(&inst, payload, sizeof(SyncInstanceDesc));
                state.instances[inst.instanceId] = inst;
                break;
            }
            case SceneSyncOp::RemoveInstance: {
                if (prefix.payloadBytes != 4u) {
                    res.error = "Invalid RemoveInstance payload size";
                    return res;
                }
                uint32_t id = 0;
                std::memcpy(&id, payload, 4);
                state.instances.erase(id);
                break;
            }
            case SceneSyncOp::UpsertLight: {
                if (prefix.payloadBytes != sizeof(SyncLightDesc)) {
                    res.error = "Invalid UpsertLight payload size";
                    return res;
                }
                SyncLightDesc light{};
                std::memcpy(&light, payload, sizeof(SyncLightDesc));
                state.lights[light.lightId] = light;
                break;
            }
            case SceneSyncOp::RemoveLight: {
                if (prefix.payloadBytes != 4u) {
                    res.error = "Invalid RemoveLight payload size";
                    return res;
                }
                uint32_t id = 0;
                std::memcpy(&id, payload, 4);
                state.lights.erase(id);
                break;
            }
            default: {
                res.error = "Unknown PKS2 opcode";
                return res;
            }
        }

        offset += prefix.payloadBytes;
        res.appliedCommands++;
    }

    state.lastFrameIndex = hdr.frameIndex;
    res.frameIndex = hdr.frameIndex;
    res.ok = true;
    return res;
}

} // namespace plajah
