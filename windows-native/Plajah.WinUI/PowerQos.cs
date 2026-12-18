using System;
using System.Runtime.InteropServices;

namespace Plajah.WinUI;

/// <summary>
/// CPU Quality-of-Service, high-resolution timer pacing, and process priority tuning
/// for Windows 11 across AMD Ryzen / Threadripper and Intel hybrid CPUs.
///
/// Why this matters for smooth output & responsive UI:
///   1. Clear both ExecutionSpeed (EcoQoS) AND IgnoreTimerResolution throttling while active so
///      Windows 11 22H2+ never degrades background/unfocused Stage output timers to 15.6 ms.
///   2. Hold a 1 ms multimedia timer period (`timeBeginPeriod(1)`) while active (released on Eco
///      mode and shutdown) so rAF, audio pumping, NDI/SRT pacing, and Ryzen dual-CCD wakeups stay
///      jitter-free without stutter or puttering.
///   3. Elevate to ABOVE_NORMAL_PRIORITY_CLASS during active live production / Stage Production Lock
///      so foreground/output compositing never yields to OS background indexing or Defender scans.
///   4. Mark bulk file scans EcoThread() so they stay on background cores.
/// </summary>
internal static class PowerQos
{
    private const int ProcessPowerThrottling = 4;    // PROCESS_INFORMATION_CLASS
    private const int ThreadPowerThrottling = 3;     // THREAD_INFORMATION_CLASS
    private const uint CurrentVersion = 1;
    private const uint ExecutionSpeed = 0x1;         // *_POWER_THROTTLING_EXECUTION_SPEED
    private const uint IgnoreTimerResolution = 0x4;  // PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION

    private const uint NormalPriorityClass = 0x00000020;
    private const uint AboveNormalPriorityClass = 0x00008000;

    private static readonly object SyncLock = new();
    private static bool _highResTimerActive;
    private static bool _productionPriority;

    [StructLayout(LayoutKind.Sequential)]
    private struct PowerThrottlingState
    {
        public uint Version;
        public uint ControlMask;
        public uint StateMask;
    }

    /// <summary>
    /// eco=false → HighQoS (never throttled, timer resolution honoured, 1 ms timer active);
    /// eco=true  → EcoQoS (efficiency cores, 1 ms timer released for battery/idle savings).
    /// </summary>
    public static void SetProcessEco(bool eco)
    {
        try
        {
            var state = new PowerThrottlingState
            {
                Version = CurrentVersion,
                ControlMask = ExecutionSpeed | IgnoreTimerResolution,
                StateMask = eco ? (ExecutionSpeed | IgnoreTimerResolution) : 0,
            };
            SetProcessInformation(GetCurrentProcess(), ProcessPowerThrottling, ref state, (uint)Marshal.SizeOf<PowerThrottlingState>());
        }
        catch { /* unsupported OS — ignore */ }

        SetHighResTimer(!eco);
    }

    /// <summary>
    /// Elevates process scheduling class to ABOVE_NORMAL while live Stage output or Production Lock
    /// is active so Ryzen / workstation CPUs keep UI & output pacing silky smooth under system load.
    /// </summary>
    public static void SetProductionMode(bool active)
    {
        lock (SyncLock)
        {
            if (_productionPriority == active) return;
            _productionPriority = active;
        }
        try
        {
            SetPriorityClass(GetCurrentProcess(), active ? AboveNormalPriorityClass : NormalPriorityClass);
            if (active) SetProcessEco(false);
        }
        catch { /* best-effort */ }
    }

    /// <summary>Release 1 ms multimedia timer period cleanly on process shutdown.</summary>
    public static void Shutdown()
    {
        SetHighResTimer(false);
    }

    private static void SetHighResTimer(bool enable)
    {
        lock (SyncLock)
        {
            if (_highResTimerActive == enable) return;
            try
            {
                if (enable) timeBeginPeriod(1);
                else timeEndPeriod(1);
                _highResTimerActive = enable;
            }
            catch { /* winmm unavailable */ }
        }
    }

    /// <summary>Marks the current (thread-pool) thread EcoQoS until disposed, then hands control back to the OS.</summary>
    public static IDisposable EcoThread() => new EcoScope();

    private sealed class EcoScope : IDisposable
    {
        public EcoScope() => SetThread(ExecutionSpeed, ExecutionSpeed);
        public void Dispose() => SetThread(0, 0);   // ControlMask 0 = "system decides" (the default)
    }

    private static void SetThread(uint control, uint stateMask)
    {
        try
        {
            var state = new PowerThrottlingState { Version = CurrentVersion, ControlMask = control, StateMask = stateMask };
            SetThreadInformation(GetCurrentThread(), ThreadPowerThrottling, ref state, (uint)Marshal.SizeOf<PowerThrottlingState>());
        }
        catch { }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetProcessInformation(IntPtr hProcess, int infoClass, ref PowerThrottlingState info, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetThreadInformation(IntPtr hThread, int infoClass, ref PowerThrottlingState info, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetPriorityClass(IntPtr hProcess, uint dwPriorityClass);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentThread();

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint uPeriod);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint uPeriod);
}
