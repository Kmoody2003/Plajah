#pragma once
// native/plajah-playkit-native/include/playkit_ipc.h
// Byte-exact shared-memory contract matching windows-native/Plajah.WinUI/NativePlaykitHost.cs.

#include <cstdint>

namespace plajah {

static constexpr uint32_t kBusMagic = 0x504B4E31u; // "PKN1"
static constexpr uint32_t kBusVersion = 1u;

#pragma pack(push, 1)
struct PlaykitInputFrame {
    uint64_t sequence;
    float moveX;
    float moveY;
    float lookDeltaX;
    float lookDeltaY;
    float throttle;
    float brake;
    uint32_t buttonsMask;
    float gravityOverride;
    float timeScaleOverride;
};

struct PlaykitTelemetryFrame {
    uint64_t frameIndex;
    float frameMs;
    float gpuMs;
    float renderScale;
    uint32_t drawCalls;
    uint32_t triangles;
    float playerX;
    float playerY;
    float playerZ;
    float playerYaw;
    float speedMps;
    uint32_t activeUpscalerId; // 0=none, 1=taau, 2=fsr3, 3=xess, 4=dlss
    uint32_t dxrActive;
};

struct PlaykitSharedBus {
    uint32_t magic;
    uint32_t version;
    int32_t viewportWidth;
    int32_t viewportHeight;
    PlaykitInputFrame input;
    PlaykitTelemetryFrame telemetry;
};
#pragma pack(pop)

// C-ABI imports from rust/plajah-physics-native
extern "C" {
struct BodyPose {
    float x, y, z;
    float vx, vy, vz;
    uint8_t grounded;
};
void* plajah_phys_create(float gravity_y);
void plajah_phys_destroy(void* world);
void plajah_phys_set_level_physics(void* world, float gravity_y, float time_scale, float bounciness);
uint32_t plajah_phys_add_box_body(void* world, float x, float y, float z, float hx, float hy, float hz, float mass, float restitution);
uint8_t plajah_phys_apply_impulse(void* world, uint32_t body_id, float ix, float iy, float iz);
void plajah_phys_step(void* world, float fixed_dt);
uint8_t plajah_phys_get_pose(const void* world, uint32_t body_id, BodyPose* out_pose);
}

} // namespace plajah
