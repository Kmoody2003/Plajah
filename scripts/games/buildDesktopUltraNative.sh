#!/usr/bin/env bash
# scripts/games/buildDesktopUltraNative.sh
# Cross-platform build for Plajah Desktop Ultra Native Runtime (Linux Vulkan / macOS Metal via MoltenVK):
#   1. Builds rust/plajah-physics-native
#   2. Compiles playkit/shaders/*.slang -> SPIR-V & MSL (when slangc is present)
#   3. Builds native/plajah-playkit-native via CMake

set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONFIG="${1:-Release}"

echo "==> [1/3] Building Rust native physics crate..."
if [ "$CONFIG" = "Release" ]; then
  cargo build --release --manifest-path "$REPO_ROOT/rust/plajah-physics-native/Cargo.toml"
else
  cargo build --manifest-path "$REPO_ROOT/rust/plajah-physics-native/Cargo.toml"
fi

echo "==> [2/3] Compiling Playkit Slang shaders..."
SHADER_OUT="$REPO_ROOT/native/plajah-playkit-native/build/shaders"
mkdir -p "$SHADER_OUT"
if command -v slangc >/dev/null 2>&1; then
  SRC="$REPO_ROOT/playkit/shaders/playkit_pbr_gbuffer.slang"
  slangc "$SRC" -target spirv -profile glsl_460 -entry fsGBuffer -o "$SHADER_OUT/playkit_pbr_gbuffer.spv"
  slangc "$SRC" -target metal -entry fsGBuffer -o "$SHADER_OUT/playkit_pbr_gbuffer.metal"
  slangc "$SRC" -target wgsl -entry fsGBuffer -o "$SHADER_OUT/playkit_pbr_gbuffer.wgsl"
  echo "    Compiled SPIR-V + Metal + WGSL into $SHADER_OUT"
else
  echo "    [skip] slangc not on PATH"
fi

echo "==> [3/3] Building native/plajah-playkit-native ($CONFIG)..."
cmake -S "$REPO_ROOT/native/plajah-playkit-native" \
      -B "$REPO_ROOT/native/plajah-playkit-native/build" \
      -DCMAKE_BUILD_TYPE="$CONFIG" \
      -DPLAJAH_ENABLE_D3D12=OFF \
      -DPLAJAH_ENABLE_VULKAN=ON
cmake --build "$REPO_ROOT/native/plajah-playkit-native/build" --config "$CONFIG"
echo "==> Done: $REPO_ROOT/native/plajah-playkit-native/build/PlajahPlaykitNative"
