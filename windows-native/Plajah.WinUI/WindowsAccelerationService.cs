using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Plajah.WinUI;

public static class WindowsAccelerationService
{
    private static WindowsAccelerationProfile? _cachedProfile;

    /// <summary>Cached hardware probe so boot & WebView init don't spin up duplicate DXGI/D3D12 probes.</summary>
    public static WindowsAccelerationProfile CachedProbe() => _cachedProfile ??= Probe();

    /// <summary>Detects NVIDIA workstation GPUs (Quadro, RTX A-series, RTX Ada Workstation, RTX PRO, NVS, Tesla).</summary>
    public static bool IsNvidiaWorkstationGpu(string? adapterName)
    {
        if (string.IsNullOrWhiteSpace(adapterName)) return false;
        var n = adapterName.ToLowerInvariant();
        if (!n.Contains("nvidia") && !n.Contains("quadro") && !n.Contains("nvs")) return false;
        return n.Contains("quadro")
            || n.Contains("rtx a")
            || n.Contains("rtx pro")
            || n.Contains("ada generation")
            || n.Contains(" nvs")
            || n.Contains("tesla")
            || System.Text.RegularExpressions.Regex.IsMatch(n, @"\bnvidia\s+t(400|600|1000)\b");
    }

    /// <summary>Detects AMD Ryzen / Threadripper / EPYC desktop & workstation chipsets.</summary>
    public static bool IsAmdRyzenCpu(string? processorName)
    {
        if (string.IsNullOrWhiteSpace(processorName)) return false;
        var n = processorName.ToLowerInvariant();
        return n.Contains("ryzen") || n.Contains("threadripper") || n.Contains("epyc") || n.Contains("amd ");
    }

    /// <summary>Total physical RAM in megabytes (used to size V8 heap ceiling cleanly without swapping).</summary>
    public static long GetSystemMemoryMb()
    {
        try
        {
            var st = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
            if (GlobalMemoryStatusEx(ref st)) return (long)(st.ullTotalPhys / (1024UL * 1024UL));
        }
        catch { }
        return 16384;
    }

    /// <summary>
    /// Builds WebView2 / Chromium GPU & scheduler flags tuned for the detected Windows hardware:
    ///   · NVIDIA Quadro / RTX Workstation GPUs: avoids `--enable-zero-copy` / `--enable-native-gpu-memory-buffers`
    ///     and DirectComposition MPO overlays which cause DWM stutter, canvas readback stalls, and 15–30 fps
    ///     "puttering" on NVIDIA Production Branch drivers; forces clean ANGLE D3D11 + persistent shader disk cache.
    ///   · AMD Ryzen / multi-CCD workstations: disables background renderer/timer/occlusion throttling and IPC
    ///     flooding limits so Stage + secondary Output Windows + 60 fps visualizers stay locked to vsync.
    ///   · Memory efficiency: sizes V8 old-space cleanly for the installed RAM without runaway heap growth.
    /// </summary>
    public static string BuildOptimizedWebView2Arguments(WindowsAccelerationProfile profile)
    {
        var isArm64 = profile.Hardware.IsArm64;
        var gpuName = profile.Gpu?.AdapterName ?? string.Empty;
        var isNvidia = string.Equals(profile.Gpu?.VendorName, "nvidia", StringComparison.OrdinalIgnoreCase)
            || profile.Hardware.NvidiaDriver;
        var isNvidiaWorkstation = IsNvidiaWorkstationGpu(gpuName);
        var ramMb = GetSystemMemoryMb();
        var v8HeapMb = ramMb >= 24576 ? 4096 : ramMb >= 12288 ? 3072 : 2048;

        // Clean Windows feature set (no Linux-only VaapiVideoDecoder).
        // Skip UseDirectCompositionVideoOverlays on NVIDIA Workstation GPUs where multi-monitor
        // MPO overlay promotion triggers DWM micro-stutter on Quadro Production Branch drivers.
        var features = new System.Collections.Generic.List<string>
        {
            "WebCodecs",
            "WebGPU",
            "CanvasOopRasterization",
            "D3D11VideoDecoder",
            "PlatformHEVCDecoderSupport",
            "AudioWorkletRealtimeThread",
            "WebMachineLearningNeuralNetwork",
            "WebNNOnnxRuntime",
            "WebNNDirectML",
        };
        if (!isNvidiaWorkstation)
        {
            features.Add("UseDirectCompositionVideoOverlays");
        }

        var args = new System.Collections.Generic.List<string>
        {
            "--force_high_performance_gpu",
            "--use-angle=d3d11",
            "--enable-gpu-rasterization",
            "--enable-accelerated-video-decode",
            "--enable-accelerated-video-encode",
            "--enable-accelerated-2d-canvas",
            "--gpu-rasterization-msaa-sample-count=0",
            "--enable-gpu-shader-disk-cache",
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-ipc-flooding-protection",
            "--autoplay-policy=no-user-gesture-required",
            "--ignore-gpu-blocklist",
            $"--enable-features={string.Join(",", features)}",
            "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling",
            $"--js-flags=--max-old-space-size={v8HeapMb}",
        };

        // Only enable zero-copy GMB on unified-memory ARM64 (Snapdragon/Adreno), never on discrete
        // NVIDIA/AMD desktop GPUs where it stalls D3D11 shared-texture presentation & canvas blits.
        if (isArm64 && !isNvidia)
        {
            args.Add("--enable-zero-copy");
        }

        return string.Join(" ", args);
    }

    public static WindowsAccelerationProfile Probe()
    {
        var system = Environment.SystemDirectory;
        var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        var searchPaths = path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Append(system)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        bool Has(params string[] names) => names.Any(name => searchPaths.Any(folder =>
            File.Exists(Path.Combine(folder, name))));

        var isArm64 = RuntimeInformation.OSArchitecture == Architecture.Arm64;

        string processorName = string.Empty;
        string systemModel = string.Empty;
        try
        {
            using var cpuKey = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
            processorName = cpuKey?.GetValue("ProcessorNameString") as string ?? string.Empty;
            using var biosKey = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\BIOS");
            systemModel = biosKey?.GetValue("SystemProductName") as string ?? string.Empty;
        }
        catch { }

        bool isSurfaceProX = isArm64 && (
            systemModel.Contains("Surface Pro X", StringComparison.OrdinalIgnoreCase) ||
            processorName.Contains("SQ1", StringComparison.OrdinalIgnoreCase) ||
            processorName.Contains("SQ2", StringComparison.OrdinalIgnoreCase));

        bool isQualcomm = isArm64 && (
            isSurfaceProX ||
            processorName.Contains("Qualcomm", StringComparison.OrdinalIgnoreCase) ||
            processorName.Contains("Snapdragon", StringComparison.OrdinalIgnoreCase) ||
            Has("QnnHtp.dll", "QnnGpu.dll", "qcvcd.dll", "qcvce.dll"));

        var nvidiaDriver = Has("nvcuda.dll");
        var nvenc = Has("nvEncodeAPI64.dll", "nvEncodeAPI.dll");
        var nvdec = nvidiaDriver;
        var tensorRt = Has("nvinfer.dll", "nvinfer_10.dll", "nvinfer_9.dll");
        var directMl = Has("DirectML.dll") || isArm64; // DirectML is native system component on Windows on ARM
        var oneVpl = Has("vpl.dll", "libvpl.dll", "vpl-intel-gpu.dll");
        var qsv = oneVpl || Has("libmfx-2.dll", "libmfxhw64.dll");
        var qualcommMft = isArm64 && (isQualcomm || Has("qcvcd.dll", "qcvce.dll", "mfperfhelper.dll"));
        var npuRuntime = isArm64 ? (isQualcomm || Has("QnnHtp.dll", "QnnGpu.dll")) : Has("QnnHtp.dll", "QnnGpu.dll");

        var detectedProviders = new System.Collections.Generic.List<string>();
        if (directMl) detectedProviders.Add("directml");
        if (isArm64)
        {
            detectedProviders.Add("arm64-neon");
            if (isQualcomm) detectedProviders.Add("qualcomm-hexagon-npu");
            if (isSurfaceProX) detectedProviders.Add("surface-pro-x-adreno");
        }
        if (nvidiaDriver) detectedProviders.Add("cuda");
        if (tensorRt) detectedProviders.Add("tensorrt");

        var gpu = ProbeDxgiGpu(searchPaths);
        if (gpu.SupportsD3D12) detectedProviders.Add("d3d12");
        if (gpu.RaytracingTier >= 10) detectedProviders.Add("dxr");
        if (gpu.MeshShaderTier >= 10) detectedProviders.Add("mesh-shaders");
        if (gpu.HasStreamlineSdk) detectedProviders.Add("nvidia-streamline");

        return new WindowsAccelerationProfile(
            RuntimeInformation.OSArchitecture.ToString(),
            new VideoAccelerationProfile(nvenc, nvdec, qsv, oneVpl, qualcommMft, isArm64),
            new AiAccelerationProfile(directMl, nvidiaDriver, tensorRt, detectedProviders.ToArray()),
            new HardwarePresenceProfile(nvidiaDriver, oneVpl, npuRuntime, isArm64, isQualcomm, isSurfaceProX, processorName, systemModel),
            isSurfaceProX ? "surface-pro-x-full-acceleration" : (isArm64 ? "arm64-full-acceleration" : "ready"),
            gpu);
    }

    /// <summary>
    /// Probes the highest-VRAM hardware DXGI adapter and queries D3D12 feature support for
    /// RaytracingTier (DXR 1.0/1.1), MeshShaderTier, and optional NVIDIA Streamline / DLSS SDK DLLs.
    /// Safe no-op fallback on headless or non-D3D12 environments.
    /// </summary>
    public static unsafe DxgiGpuProfile ProbeDxgiGpu(string[]? searchPaths = null)
    {
        var paths = searchPaths ?? (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Append(Environment.SystemDirectory)
            .Append(AppContext.BaseDirectory)
            .Append(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah", "Runtime", "upscalers"))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        bool HasDll(params string[] names) => names.Any(n => paths.Any(dir =>
        {
            try { return File.Exists(Path.Combine(dir, n)); }
            catch { return false; }
        }));

        bool hasStreamline = HasDll("sl.interposer.dll", "nvngx_dlss.dll");
        string bestName = string.Empty;
        uint bestVendor = 0;
        long bestVramMb = 0;
        bool supportsD3D12 = false;
        int rtTier = 0;
        int meshTier = 0;

        IntPtr factory = IntPtr.Zero;
        try
        {
            var iidFactory = new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); // IDXGIFactory1
            if (CreateDXGIFactory1(ref iidFactory, out factory) >= 0 && factory != IntPtr.Zero)
            {
                // IDXGIFactory1::EnumAdapters1 is vtable slot 12
                var factoryVtbl = *(IntPtr**)factory;
                var enumAdapters1 = (delegate* unmanaged[Stdcall]<IntPtr, uint, out IntPtr, int>)factoryVtbl[12];
                for (uint idx = 0; idx < 16; idx++)
                {
                    if (enumAdapters1(factory, idx, out var adapter) < 0 || adapter == IntPtr.Zero) break;
                    try
                    {
                        // IDXGIAdapter1::GetDesc1 is vtable slot 10
                        var adapterVtbl = *(IntPtr**)adapter;
                        var getDesc1 = (delegate* unmanaged[Stdcall]<IntPtr, out DXGI_ADAPTER_DESC1, int>)adapterVtbl[10];
                        if (getDesc1(adapter, out var desc) >= 0)
                        {
                            const uint DXGI_ADAPTER_FLAG_SOFTWARE = 2;
                            if ((desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) != 0) continue;
                            long vramMb = (long)((ulong)desc.DedicatedVideoMemory / (1024UL * 1024UL));
                            if (vramMb > bestVramMb || string.IsNullOrEmpty(bestName))
                            {
                                bestVramMb = vramMb;
                                bestVendor = desc.VendorId;
                                bestName = new string(desc.Description, 0, 128).TrimEnd('\0').Trim();
                                QueryD3D12Caps(adapter, out supportsD3D12, out rtTier, out meshTier);
                            }
                        }
                    }
                    finally
                    {
                        ReleaseCom(adapter);
                    }
                }
            }
        }
        catch { /* fallback cleanly on systems without DXGI/D3D12 */ }
        finally
        {
            if (factory != IntPtr.Zero) ReleaseCom(factory);
        }

        string vendorName = bestVendor switch
        {
            0x10DE => "nvidia",
            0x1002 or 0x1022 => "amd",
            0x8086 => "intel",
            0x5143 or 0x4D4F4351 => "qualcomm",
            _ => "other",
        };

        string upscaler = !supportsD3D12
            ? "taau"
            : vendorName == "nvidia" && hasStreamline
                ? "dlss"
                : vendorName == "intel"
                    ? "xess"
                    : (vendorName == "amd" || vendorName == "nvidia")
                        ? "fsr3"
                        : "taau";

        bool ultraReady = supportsD3D12 && bestVramMb >= 6144;
        return new DxgiGpuProfile(bestName, bestVendor, vendorName, bestVramMb, supportsD3D12, rtTier, meshTier, hasStreamline, upscaler, ultraReady);
    }

    private static unsafe void QueryD3D12Caps(IntPtr adapter, out bool supportsD3D12, out int rtTier, out int meshTier)
    {
        supportsD3D12 = false;
        rtTier = 0;
        meshTier = 0;
        IntPtr device = IntPtr.Zero;
        try
        {
            const uint D3D_FEATURE_LEVEL_12_0 = 0xc000;
            var iidDevice = new Guid("189819f1-1db6-4b57-be54-1821339b85f7"); // ID3D12Device
            if (D3D12CreateDevice(adapter, D3D_FEATURE_LEVEL_12_0, ref iidDevice, out device) >= 0 && device != IntPtr.Zero)
            {
                supportsD3D12 = true;
                // ID3D12Device::CheckFeatureSupport is vtable slot 13
                var devVtbl = *(IntPtr**)device;
                var checkFeature = (delegate* unmanaged[Stdcall]<IntPtr, uint, void*, uint, int>)devVtbl[13];

                D3D12_FEATURE_DATA_D3D12_OPTIONS5 opt5 = default;
                const uint D3D12_FEATURE_D3D12_OPTIONS5 = 27;
                if (checkFeature(device, D3D12_FEATURE_D3D12_OPTIONS5, &opt5, (uint)sizeof(D3D12_FEATURE_DATA_D3D12_OPTIONS5)) >= 0)
                {
                    rtTier = opt5.RaytracingTier;
                }

                D3D12_FEATURE_DATA_D3D12_OPTIONS7 opt7 = default;
                const uint D3D12_FEATURE_D3D12_OPTIONS7 = 32;
                if (checkFeature(device, D3D12_FEATURE_D3D12_OPTIONS7, &opt7, (uint)sizeof(D3D12_FEATURE_DATA_D3D12_OPTIONS7)) >= 0)
                {
                    meshTier = opt7.MeshShaderTier;
                }
            }
        }
        catch { /* D3D12 runtime unavailable */ }
        finally
        {
            if (device != IntPtr.Zero) ReleaseCom(device);
        }
    }

    private static unsafe void ReleaseCom(IntPtr ptr)
    {
        if (ptr == IntPtr.Zero) return;
        var vtbl = *(IntPtr**)ptr;
        var release = (delegate* unmanaged[Stdcall]<IntPtr, uint>)vtbl[2];
        release(ptr);
    }

    [DllImport("dxgi.dll")]
    private static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr ppFactory);

    [DllImport("d3d12.dll")]
    private static extern int D3D12CreateDevice(IntPtr pAdapter, uint minimumFeatureLevel, ref Guid riid, out IntPtr ppDevice);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private unsafe struct DXGI_ADAPTER_DESC1
    {
        public fixed char Description[128];
        public uint VendorId;
        public uint DeviceId;
        public uint SubSysId;
        public uint Revision;
        public nuint DedicatedVideoMemory;
        public nuint DedicatedSystemMemory;
        public nuint SharedSystemMemory;
        public long AdapterLuid;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D12_FEATURE_DATA_D3D12_OPTIONS5
    {
        public int SRVOnlyTiledResourceTier3;
        public int RenderPassesTier;
        public int RaytracingTier; // 0 = Not Supported, 10 = Tier 1.0, 11 = Tier 1.1
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D12_FEATURE_DATA_D3D12_OPTIONS7
    {
        public int MeshShaderTier; // 0 = Not Supported, 10 = Tier 1
        public int SamplerFeedbackTier;
    }
}

public sealed record DxgiGpuProfile(
    string AdapterName,
    uint VendorId,
    string VendorName,
    long DedicatedVramMb,
    bool SupportsD3D12,
    int RaytracingTier,
    int MeshShaderTier,
    bool HasStreamlineSdk,
    string RecommendedUpscaler,
    bool DesktopUltraReady);

public sealed record WindowsAccelerationProfile(
    string Architecture,
    VideoAccelerationProfile Video,
    AiAccelerationProfile Ai,
    HardwarePresenceProfile Hardware,
    string Status,
    DxgiGpuProfile? Gpu = null);

public sealed record VideoAccelerationProfile(
    bool Nvenc,
    bool Nvdec,
    bool QuickSync,
    bool OneVpl,
    bool QualcommMft = false,
    bool Arm64MediaFoundation = false);

public sealed record AiAccelerationProfile(
    bool DirectMl,
    bool CudaRuntime,
    bool TensorRt,
    string[] DetectedProviders);

public sealed record HardwarePresenceProfile(
    bool NvidiaDriver,
    bool IntelMediaRuntime,
    bool NpuRuntime,
    bool IsArm64 = false,
    bool IsQualcomm = false,
    bool IsSurfaceProX = false,
    string ProcessorName = "",
    string SystemModel = "");
