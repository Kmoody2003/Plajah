using System;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Plajah.WinUI;

/// <summary>
/// Phase A1 Native Playkit Desktop Ultra Host for WinUI 3.
/// Launches PlajahPlaykitNative.exe (C++20 + NVIDIA NVRHI D3D12/Vulkan + NVIDIA Streamline/FSR3/XeSS)
/// embedded behind a transparent WebView2 HUD layer, communicating via:
///   - Named Pipe (PlajahPlaykitControl_{pid}) for JSON lifecycle & live Studio Ops
///   - MemoryMappedFile (PlajahPlaykitFrameBus_{pid}) for <0.05 ms input & 60–240 Hz telemetry
/// </summary>
public sealed class NativePlaykitHost : IDisposable
{
    public const uint BusMagic = 0x504B4E31; // "PKN1"
    public const uint BusVersion = 1;
    public const uint SceneSyncMagic = 0x504B5332; // "PKS2"
    public const int SceneBusCapacityBytes = 4 * 1024 * 1024; // 4 MiB shared ring buffer

    private Process? _proc;
    private NamedPipeServerStream? _pipe;
    private StreamWriter? _pipeWriter;
    private MemoryMappedFile? _mmf;
    private MemoryMappedViewAccessor? _view;
    private MemoryMappedFile? _sceneMmf;
    private MemoryMappedViewAccessor? _sceneView;
    private uint _sceneWriteSeq;
    private IntPtr _childHwnd;
    private string _pipeName = string.Empty;
    private string _shmName = string.Empty;
    private string _sceneShmName = string.Empty;
    private string _activeGameId = string.Empty;
    private readonly object _lock = new();

    public bool IsRunning => _proc is { HasExited: false };

    public static string UpscalerRuntimeDir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Plajah", "Runtime", "upscalers");

    public static string? FindNativeExecutable()
    {
        var envPath = Environment.GetEnvironmentVariable("PLAJAH_PLAYKIT_NATIVE_EXE");
        if (!string.IsNullOrWhiteSpace(envPath) && File.Exists(envPath)) return envPath;

        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "PlajahPlaykitNative.exe"),
            Path.Combine(AppContext.BaseDirectory, "native", "PlajahPlaykitNative.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah", "Runtime", "playkit-native", "PlajahPlaykitNative.exe"),
        };
        foreach (var c in candidates)
        {
            if (File.Exists(c)) return c;
        }
        return null;
    }

    public object GetStatus()
    {
        var exe = FindNativeExecutable();
        var gpu = WindowsAccelerationService.ProbeDxgiGpu();
        return new
        {
            installed = exe != null,
            executable = exe,
            running = IsRunning,
            gameId = _activeGameId,
            pipeName = _pipeName,
            sharedMemory = _shmName,
            upscalerDir = UpscalerRuntimeDir,
            gpu,
        };
    }

    public async Task<object> LaunchAsync(
        string gameId,
        string packageDir,
        IntPtr parentHwnd,
        int width,
        int height,
        string? upscalerOverride = null,
        CancellationToken ct = default)
    {
        Stop();

        var exe = FindNativeExecutable();
        var gpu = WindowsAccelerationService.ProbeDxgiGpu();
        if (exe == null)
        {
            return new
            {
                ok = false,
                code = "not_installed",
                error = "PlajahPlaykitNative.exe is not installed yet; stay on WebGPU Desktop Ultra fallback.",
                gpu,
            };
        }

        var token = $"{Environment.ProcessId}_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
        _pipeName = $"PlajahPlaykitControl_{token}";
        _shmName = $"PlajahPlaykitFrameBus_{token}";
        _sceneShmName = $"PlajahPlaykitSceneBus_{token}";
        _sceneWriteSeq = 0;
        _activeGameId = gameId;

        var busSize = Marshal.SizeOf<PlaykitSharedBus>();
        _mmf = MemoryMappedFile.CreateNew(_shmName, busSize);
        _view = _mmf.CreateViewAccessor(0, busSize);
        _sceneMmf = MemoryMappedFile.CreateNew(_sceneShmName, SceneBusCapacityBytes);
        _sceneView = _sceneMmf.CreateViewAccessor(0, SceneBusCapacityBytes);
        _sceneView.Write(0, SceneSyncMagic);
        _sceneView.Write(4, 0u);
        _sceneView.Write(8, 0u);
        _sceneView.Write(12, 0u);

        var init = new PlaykitSharedBus
        {
            Magic = BusMagic,
            Version = BusVersion,
            ViewportWidth = Math.Max(320, width),
            ViewportHeight = Math.Max(240, height),
        };
        _view.Write(0, ref init);

        _pipe = new NamedPipeServerStream(
            _pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous);

        var upscaler = string.IsNullOrWhiteSpace(upscalerOverride) ? gpu.RecommendedUpscaler : upscalerOverride;
        var psi = new ProcessStartInfo(exe)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(exe)!,
        };
        psi.ArgumentList.Add("--parent-hwnd");
        psi.ArgumentList.Add(parentHwnd.ToInt64().ToString());
        psi.ArgumentList.Add("--game");
        psi.ArgumentList.Add(gameId);
        psi.ArgumentList.Add("--package-dir");
        psi.ArgumentList.Add(packageDir);
        psi.ArgumentList.Add("--pipe");
        psi.ArgumentList.Add(_pipeName);
        psi.ArgumentList.Add("--shm");
        psi.ArgumentList.Add(_shmName);
        psi.ArgumentList.Add("--scene-shm");
        psi.ArgumentList.Add(_sceneShmName);
        psi.ArgumentList.Add("--upscaler");
        psi.ArgumentList.Add(upscaler);
        psi.ArgumentList.Add("--width");
        psi.ArgumentList.Add(Math.Max(320, width).ToString());
        psi.ArgumentList.Add("--height");
        psi.ArgumentList.Add(Math.Max(240, height).ToString());
        psi.Environment["PLAJAH_UPSCALER_DIR"] = UpscalerRuntimeDir;

        try
        {
            _proc = Process.Start(psi);
            if (_proc == null) return new { ok = false, error = "Failed to start PlajahPlaykitNative.exe." };

            using var waitCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            waitCts.CancelAfter(TimeSpan.FromSeconds(5));
            await _pipe.WaitForConnectionAsync(waitCts.Token).ConfigureAwait(false);
            _pipeWriter = new StreamWriter(_pipe, new UTF8Encoding(false), 4096, leaveOpen: true) { AutoFlush = true };

            return new
            {
                ok = true,
                pid = _proc.Id,
                gameId,
                upscaler,
                pipeName = _pipeName,
                sharedMemory = _shmName,
                gpu,
            };
        }
        catch (Exception ex)
        {
            Stop();
            return new { ok = false, error = ex.Message, gpu };
        }
    }

    public void SendControlMessage(string type, object payload)
    {
        lock (_lock)
        {
            if (_pipeWriter == null || _pipe is not { IsConnected: true }) return;
            try
            {
                var line = JsonSerializer.Serialize(new { type, payload });
                _pipeWriter.WriteLine(line);
            }
            catch { /* pipe closed */ }
        }
    }

    /// <summary>Phase A2: write a binary PKS2 scene-sync packet directly into the 4 MiB shared memory bus.</summary>
    public bool PushSceneSyncPacket(byte[] packet)
    {
        if (packet == null || packet.Length < 16 || packet.Length > SceneBusCapacityBytes - 16) return false;
        lock (_lock)
        {
            if (_sceneView == null) return false;
            try
            {
                _sceneView.WriteArray(16, packet, 0, packet.Length);
                _sceneView.Write(8, (uint)packet.Length);
                _sceneWriteSeq++;
                _sceneView.Write(4, _sceneWriteSeq);
                return true;
            }
            catch
            {
                return false;
            }
        }
    }

    public void WriteInput(in PlaykitInputFrame input)
    {
        lock (_lock)
        {
            if (_view == null) return;
            var offset = Marshal.OffsetOf<PlaykitSharedBus>(nameof(PlaykitSharedBus.Input)).ToInt64();
            var copy = input;
            _view.Write(offset, ref copy);
        }
    }

    public PlaykitTelemetryFrame ReadTelemetry()
    {
        lock (_lock)
        {
            if (_view == null) return default;
            var offset = Marshal.OffsetOf<PlaykitSharedBus>(nameof(PlaykitSharedBus.Telemetry)).ToInt64();
            _view.Read(offset, out PlaykitTelemetryFrame telemetry);
            return telemetry;
        }
    }

    public void ResizeViewport(int width, int height)
    {
        var w = Math.Max(320, width);
        var h = Math.Max(240, height);
        lock (_lock)
        {
            if (_view != null)
            {
                _view.Write(Marshal.OffsetOf<PlaykitSharedBus>(nameof(PlaykitSharedBus.ViewportWidth)).ToInt64(), w);
                _view.Write(Marshal.OffsetOf<PlaykitSharedBus>(nameof(PlaykitSharedBus.ViewportHeight)).ToInt64(), h);
            }
        }
        if (_childHwnd != IntPtr.Zero) MoveWindow(_childHwnd, 0, 0, w, h, true);
        SendControlMessage("resize", new { width = w, height = h });
    }

    public void AttachChildWindow(IntPtr childHwnd) => _childHwnd = childHwnd;

    public void Stop()
    {
        lock (_lock)
        {
            try { _pipeWriter?.Dispose(); } catch { }
            _pipeWriter = null;
            try { _pipe?.Dispose(); } catch { }
            _pipe = null;
            try { _view?.Dispose(); } catch { }
            _view = null;
            try { _mmf?.Dispose(); } catch { }
            _mmf = null;
            try { _sceneView?.Dispose(); } catch { }
            _sceneView = null;
            try { _sceneMmf?.Dispose(); } catch { }
            _sceneMmf = null;
            if (_proc != null)
            {
                try { if (!_proc.HasExited) _proc.Kill(entireProcessTree: true); } catch { }
                try { _proc.Dispose(); } catch { }
                _proc = null;
            }
            _childHwnd = IntPtr.Zero;
            _activeGameId = string.Empty;
        }
    }

    public void Dispose() => Stop();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool MoveWindow(IntPtr hWnd, int x, int y, int nWidth, int nHeight, bool bRepaint);
}

/// <summary>Byte-exact shared memory layout matching native/plajah-playkit-native/include/playkit_ipc.h.</summary>
[StructLayout(LayoutKind.Sequential, Pack = 1)]
public struct PlaykitInputFrame
{
    public ulong Sequence;
    public float MoveX;
    public float MoveY;
    public float LookDeltaX;
    public float LookDeltaY;
    public float Throttle;
    public float Brake;
    public uint ButtonsMask;
    public float GravityOverride;
    public float TimeScaleOverride;
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
public struct PlaykitTelemetryFrame
{
    public ulong FrameIndex;
    public float FrameMs;
    public float GpuMs;
    public float RenderScale;
    public uint DrawCalls;
    public uint Triangles;
    public float PlayerX;
    public float PlayerY;
    public float PlayerZ;
    public float PlayerYaw;
    public float SpeedMps;
    public uint ActiveUpscalerId; // 0=none, 1=taau, 2=fsr3, 3=xess, 4=dlss
    public uint DxrActive;
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
public struct PlaykitSharedBus
{
    public uint Magic;
    public uint Version;
    public int ViewportWidth;
    public int ViewportHeight;
    public PlaykitInputFrame Input;
    public PlaykitTelemetryFrame Telemetry;
}
