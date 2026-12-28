using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Plajah.WinUI;

/// <summary>The exact refresh rate of each display (59.94 is not 60), as Windows itself drives it.</summary>
internal static class DisplayTiming
{
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PathInfo
    {
        public long SrcAdapter; public uint SrcId, SrcMode, SrcStatus;
        public long DstAdapter; public uint DstId, DstMode, Tech, Rotation, Scaling, Num, Den, ScanOrder; public int Available; public uint DstStatus;
        public uint Flags;
    }
    [StructLayout(LayoutKind.Sequential, Size = 64)] struct ModeInfo { }
    [StructLayout(LayoutKind.Sequential, Pack = 4, CharSet = CharSet.Unicode)] struct SourceName
    {
        public uint Type, Size; public long Adapter; public uint Id;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Gdi;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct MonitorInfo
    {
        public int Size, L, T, R, B, WL, WT, WR, WB; public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device;
    }
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint np, [Out] PathInfo[] p, ref uint nm, [Out] ModeInfo[] m, IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref SourceName n);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(long pt, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfoW(IntPtr m, ref MonitorInfo i);

    /// <summary>Refresh rate of the display holding this desktop point, or 0 when Windows will not say.</summary>
    public static double RefreshAt(int x, int y)
    {
        try
        {
            var mi = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
            if (!GetMonitorInfoW(MonitorFromPoint(((long)y << 32) | (uint)x, 2), ref mi)) return 0;
            const uint active = 2;
            if (GetDisplayConfigBufferSizes(active, out var np, out var nm) != 0) return 0;
            var paths = new PathInfo[np]; var modes = new ModeInfo[nm];
            if (QueryDisplayConfig(active, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return 0;
            for (var i = 0; i < np; i++)
            {
                var n = new SourceName { Type = 1, Size = (uint)Marshal.SizeOf<SourceName>(), Adapter = paths[i].SrcAdapter, Id = paths[i].SrcId };
                if (DisplayConfigGetDeviceInfo(ref n) == 0 && n.Gdi == mi.Device && paths[i].Den > 0) return Math.Round((double)paths[i].Num / paths[i].Den, 3);
            }
        }
        catch { }
        return 0;
    }
}
