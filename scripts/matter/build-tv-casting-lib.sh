#!/usr/bin/env bash
# Build the CSA Matter tv-casting library for the Plajah Android app's Matter casting SENDER
# (android/app/src/matterSender). The library is native code from connectedhomeip and is not
# published as a Maven artifact, so it is built from source here.
#
# Runs on Linux or macOS only (connectedhomeip's gn/ninja + pigweed toolchain do not build on
# Windows). Two ways to run it:
#   • GitHub: Actions → "Matter tv-casting library" → Run workflow, then download the
#     `matter-casting` artifact and unzip it into android/app/libs/matter-casting/.
#   • A Linux box / macOS with the Android SDK + NDK r23+:
#       ANDROID_HOME=… ANDROID_NDK_HOME=… scripts/matter/build-tv-casting-lib.sh [out-dir]
#     or inside connectedhomeip's own image (what the workflow does):
#       docker run --rm -v "$PWD:/plajah" ghcr.io/project-chip/chip-build-android:<ver> \
#         /plajah/scripts/matter/build-tv-casting-lib.sh /plajah/android/app/libs/matter-casting
#
# Output layout (what android/app/build.gradle looks for):
#   <out>/jars/*.jar                       TvCastingApp.jar (com.matter.casting.*), CHIP*.jar, …
#   <out>/jniLibs/<abi>/*.so               libTvCastingApp.so + libc++_shared.so
#   <out>/src/com/matter/casting/DACProviderStub.java
#                                          test device-attestation provider from the upstream
#                                          example (Apache-2.0). Development only: a certified
#                                          build needs Plajah's own DAC/PAI from a CSA PAA.
#
# Big: the checkout + build needs ~25 GB and 30-60 min. Keep it OFF C: on the dev PC.
set -euo pipefail

CHIP_TAG="${CHIP_TAG:-v1.4.0.0}"
ABIS="${ABIS:-arm64 x64}"           # arm64 = phones; x64 = the Android emulator
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="${1:-$REPO/android/app/libs/matter-casting}"
WORK="${CHIP_WORK:-${TMPDIR:-/tmp}/plajah-chip}"

echo "connectedhomeip $CHIP_TAG → $OUT (abis: $ABIS, work: $WORK)"
mkdir -p "$WORK"
if [ ! -d "$WORK/connectedhomeip/.git" ]; then
  git clone --depth 1 --branch "$CHIP_TAG" https://github.com/project-chip/connectedhomeip.git "$WORK/connectedhomeip"
fi
cd "$WORK/connectedhomeip"
# Only the submodules an Android build needs (the full set is tens of GB).
python3 scripts/checkout_submodules.py --shallow --platform android

# shellcheck disable=SC1091
source scripts/activate.sh >/dev/null 2>&1 || source scripts/bootstrap.sh

rm -rf "$OUT"
mkdir -p "$OUT/jars" "$OUT/jniLibs" "$OUT/src/com/matter/casting"

for abi in $ABIS; do
  target="android-$abi-tv-casting-app"
  ./scripts/build/build_examples.py --target "$target" build
  case "$abi" in
    arm64) jni=arm64-v8a ;;
    arm)   jni=armeabi-v7a ;;
    x64)   jni=x86_64 ;;
    x86)   jni=x86 ;;
    *) echo "unknown abi $abi"; exit 1 ;;
  esac
  mkdir -p "$OUT/jniLibs/$jni"
  # The example's gradle project receives the build's libs here.
  app_libs=examples/tv-casting-app/android/App/app/libs
  so_dir="$app_libs/jniLibs/$jni"
  [ -d "$so_dir" ] || so_dir="out/$target/lib/jni/$jni"
  cp "$so_dir"/*.so "$OUT/jniLibs/$jni/"
  # Jars are ABI-independent; take them from the first build.
  if [ -z "$(ls -A "$OUT/jars")" ]; then
    if ls "$app_libs"/*.jar >/dev/null 2>&1; then cp "$app_libs"/*.jar "$OUT/jars/"; fi
    if ls "out/$target/lib"/*.jar >/dev/null 2>&1; then cp -n "out/$target/lib"/*.jar "$OUT/jars/"; fi
  fi
done

cp examples/tv-casting-app/android/App/app/src/main/java/com/matter/casting/DACProviderStub.java \
  "$OUT/src/com/matter/casting/DACProviderStub.java"
git rev-parse HEAD > "$OUT/CHIP_COMMIT"
echo "$CHIP_TAG" > "$OUT/CHIP_TAG"

for f in jars/TvCastingApp.jar jniLibs/arm64-v8a/libTvCastingApp.so; do
  [ -f "$OUT/$f" ] || { echo "missing $OUT/$f — the build layout changed for $CHIP_TAG"; exit 1; }
done
echo "Done. Rebuild the APK: android/app/build.gradle picks the real Matter sender up automatically."
ls -R "$OUT" | head -50
