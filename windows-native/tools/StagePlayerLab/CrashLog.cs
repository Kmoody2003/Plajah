namespace Plajah.WinUI;

/// <summary>The app writes these to its crash log; here they go beside the lab log.</summary>
internal static class CrashLog { public static void Write(string where, System.Exception? e) => System.IO.File.AppendAllText(System.IO.Path.Combine(System.AppContext.BaseDirectory, "lab.log"), $"{System.DateTime.Now:HH:mm:ss.fff}   HEAL {where}: {e?.Message}\n"); }
