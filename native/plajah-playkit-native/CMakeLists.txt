cmake_minimum_required(VERSION 3.24)
project(PlajahPlaykitNative VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

option(PLAJAH_ENABLE_D3D12 "Enable DirectX 12 backend (Windows)" ON)
option(PLAJAH_ENABLE_VULKAN "Enable Vulkan backend (Windows/Linux/Android)" ON)
option(PLAJAH_ENABLE_NVRHI "Link NVIDIA NVRHI RHI submodule when present" OFF)
option(PLAJAH_ENABLE_STREAMLINE "Link NVIDIA Streamline SDK (DLSS 4 + Reflex) when present" OFF)
option(PLAJAH_ENABLE_FSR3 "Link AMD FidelityFX FSR 3.1 SDK when present" OFF)
option(PLAJAH_ENABLE_XESS "Link Intel XeSS 2 SDK when present" OFF)

add_executable(PlajahPlaykitNative
    src/main.cpp
    src/scene_sync.cpp
    src/render_graph.cpp
    src/upscaler_backends.cpp
    src/d3d12_swapchain.cpp
    src/fabula_video_pipeline.cpp
)

target_include_directories(PlajahPlaykitNative PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/include
)

if (WIN32)
    target_compile_definitions(PlajahPlaykitNative PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
    target_link_libraries(PlajahPlaykitNative PRIVATE user32 dxgi d3d12)
endif()

if (PLAJAH_ENABLE_NVRHI)
    target_compile_definitions(PlajahPlaykitNative PRIVATE PLAJAH_HAS_NVRHI=1)
endif()
if (PLAJAH_ENABLE_STREAMLINE)
    target_compile_definitions(PlajahPlaykitNative PRIVATE PLAJAH_HAS_STREAMLINE=1)
endif()
if (PLAJAH_ENABLE_FSR3)
    target_compile_definitions(PlajahPlaykitNative PRIVATE PLAJAH_HAS_FSR3=1)
endif()
if (PLAJAH_ENABLE_XESS)
    target_compile_definitions(PlajahPlaykitNative PRIVATE PLAJAH_HAS_XESS=1)
endif()
