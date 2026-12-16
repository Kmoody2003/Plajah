# scripts/games/buildDesktopUltraNative.ps1
# One-command build for Plajah Desktop Ultra Native Runtime (Windows x64 / ARM64):
#   1. Builds rust/plajah-physics-native (C-ABI deterministic 3D physics)
#   2. Compiles playkit/shaders/*.slang -> DXIL (D3D12), SPIR-V (Vulkan), and WGSL (WebGPU) if slangc is installed
#   3. Configures & builds native/plajah-playkit-native via CMake
#   4. Stages PlajahPlaykitNative.exe into %LOCALAPPDATA%\Plajah\Runtime\playkit-native\ for WinUI discovery

param(
  [ValidateSet('Debug', 'Release')]
  [string]$Config = 'Release',
  [switch]$EnableNvrhi,
  [switch]$EnableStreamline,
  [switch]$EnableFsr3,
  [switch]$EnableXeSS,
  [switch]$SkipStage
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path

Write-Host "==> [1/4] Building Rust native physics crate (rust/plajah-physics-native)..." -ForegroundColor Cyan
$cargoArgs = @('build', '--manifest-path', (Join-Path $RepoRoot 'rust\plajah-physics-native\Cargo.toml'))
if ($Config -eq 'Release') { $cargoArgs += '--release' }
& cargo @cargoArgs
if ($LASTEXITCODE -ne 0) { throw "Rust physics build failed ($LASTEXITCODE)" }

Write-Host "==> [2/4] Compiling Playkit Slang shaders (playkit/shaders/*.slang)..." -ForegroundColor Cyan
$slangc = Get-Command slangc -ErrorAction SilentlyContinue
$shaderOut = Join-Path $RepoRoot 'native\plajah-playkit-native\build\shaders'
New-Item -ItemType Directory -Force -Path $shaderOut | Out-Null
if ($slangc) {
  $src = Join-Path $RepoRoot 'playkit\shaders\playkit_pbr_gbuffer.slang'
  & $slangc.Source $src -target dxil -profile ps_6_6 -entry fsGBuffer -o (Join-Path $shaderOut 'playkit_pbr_gbuffer.dxil')
  & $slangc.Source $src -target spirv -profile glsl_460 -entry fsGBuffer -o (Join-Path $shaderOut 'playkit_pbr_gbuffer.spv')
  & $slangc.Source $src -target wgsl -entry fsGBuffer -o (Join-Path $shaderOut 'playkit_pbr_gbuffer.wgsl')
  Write-Host "    Compiled DXIL + SPIR-V + WGSL into $shaderOut" -ForegroundColor Green
} else {
  Write-Host "    [skip] slangc not on PATH (install Shader Slang SDK to emit DXIL/SPIR-V/WGSL)" -ForegroundColor Yellow
}

Write-Host "==> [3/4] Configuring & building native/plajah-playkit-native ($Config)..." -ForegroundColor Cyan
$cmake = Get-Command cmake -ErrorAction SilentlyContinue
if (-not $cmake) {
  throw "cmake is not installed on PATH. Install CMake 3.24+ and Visual Studio C++ Build Tools."
}
$srcDir = Join-Path $RepoRoot 'native\plajah-playkit-native'
$buildDir = Join-Path $srcDir 'build'
$cmakeFlags = @(
  '-S', $srcDir,
  '-B', $buildDir,
  "-DPLAJAH_ENABLE_NVRHI=$(if ($EnableNvrhi) { 'ON' } else { 'OFF' })",
  "-DPLAJAH_ENABLE_STREAMLINE=$(if ($EnableStreamline) { 'ON' } else { 'OFF' })",
  "-DPLAJAH_ENABLE_FSR3=$(if ($EnableFsr3) { 'ON' } else { 'OFF' })",
  "-DPLAJAH_ENABLE_XESS=$(if ($EnableXeSS) { 'ON' } else { 'OFF' })"
)
& $cmake.Source @cmakeFlags
if ($LASTEXITCODE -ne 0) { throw "CMake configure failed ($LASTEXITCODE)" }
& $cmake.Source --build $buildDir --config $Config
if ($LASTEXITCODE -ne 0) { throw "CMake build failed ($LASTEXITCODE)" }

if (-not $SkipStage) {
  Write-Host "==> [4/4] Staging PlajahPlaykitNative.exe for WinUI NativePlaykitHost..." -ForegroundColor Cyan
  $exe = Join-Path $buildDir "$Config\PlajahPlaykitNative.exe"
  if (-not (Test-Path $exe)) { $exe = Join-Path $buildDir 'PlajahPlaykitNative.exe' }
  $stageDir = Join-Path $env:LOCALAPPDATA 'Plajah\Runtime\playkit-native'
  New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
  Copy-Item -Force $exe (Join-Path $stageDir 'PlajahPlaykitNative.exe')
  Write-Host "    Staged -> $(Join-Path $stageDir 'PlajahPlaykitNative.exe')" -ForegroundColor Green
}
