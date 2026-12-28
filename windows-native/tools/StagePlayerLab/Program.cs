using System;
using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Plajah.WinUI;

namespace StagePlayerLab;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        WinRT.ComWrappersSupport.InitializeComWrappers();
        Application.Start(_ =>
        {
            SynchronizationContext.SetSynchronizationContext(new DispatcherQueueSynchronizationContext(DispatcherQueue.GetForCurrentThread()));
            new Lab(args);
        });
    }
}

/// <summary>
/// steps.json: { url, media, width, height, warm: "js", steps: [{ name, js, secs }] }. Each step runs its js in the
/// studio page, waits, and logs the engine's own counters. No window here ever takes the keyboard.
/// </summary>
public sealed partial class Lab : Application
{
    readonly string[] _a; Window? _w;
    public Lab(string[] a) { _a = a; InitializeComponent(); UnhandledException += (_, e) => Log("CRASH " + e.Exception); }
    static readonly string LogPath = Path.Combine(AppContext.BaseDirectory, "lab.log");
    static void Log(string s) => File.AppendAllText(LogPath, $"{DateTime.Now:HH:mm:ss.fff} {s}\n");

    protected override async void OnLaunched(LaunchActivatedEventArgs _)
    {
        File.WriteAllText(LogPath, "");
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(_a[0])); var j = doc.RootElement;
            var url = j.GetProperty("url").GetString()!; int w = j.GetProperty("width").GetInt32(), h = j.GetProperty("height").GetInt32();
            var env = await CoreWebView2Environment.CreateWithOptionsAsync(null, Path.Combine(AppContext.BaseDirectory, "profile"), new CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required" });
            void Media(CoreWebView2 c) => c.SetVirtualHostNameToFolderMapping("localmedia.plajah", j.GetProperty("media").GetString(), CoreWebView2HostResourceAccessKind.Allow);

            var studio = new WebView2(); _w = new Window { Content = studio, Title = "StageLabStudio" };
            _w.AppWindow.MoveAndResize(new Windows.Graphics.RectInt32(1400, 900, 640, 420)); _w.AppWindow.Show(false);
            await studio.EnsureCoreWebView2Async(env); Media(studio.CoreWebView2); studio.CoreWebView2.IsMuted = true; studio.CoreWebView2.Navigate(url);

            if (_a.Length > 1 && _a[1] == "trace") StagePlayoutWindow.Trace = m => Log("    " + m);
            Log($"display {DisplayTiming.RefreshAt(100, 100)} Hz, engine available {StagePlayoutWindow.Available}");
            var win = await StagePlayoutWindow.CreateAsync(env, "StagePlayerLab", 60, 60, w, h, activate: false);
            if (win == null) { Log("NO WINDOW " + StagePlayoutWindow.LastError); Environment.Exit(1); }
            Media(win!.Core); win.Core.Navigate(url + "?amboOut=out_program");
            for (var i = 0; i < 100; i++)
            {
                await Task.Delay(200);
                if (await studio.CoreWebView2.ExecuteScriptAsync("!!window.smooth") == "true" && await win.Core.ExecuteScriptAsync("!!document.querySelector('canvas')") == "true") break;
            }
            // Collect garbage constantly: anything the window forgot to hold on to shows up here, not in a service.
            if (Array.IndexOf(_a, "gc") > 0) new Thread(() => { while (true) { GC.Collect(); GC.WaitForPendingFinalizers(); Thread.Sleep(100); } }) { IsBackground = true }.Start();
            Log("ready"); await Task.Delay(1500);
            foreach (var s in j.GetProperty("steps").EnumerateArray())
            {
                win.Stats(true); Log("STEP " + s.GetProperty("name").GetString());
                if (s.TryGetProperty("js", out var code)) await studio.CoreWebView2.ExecuteScriptAsync(code.GetString());
                if (s.TryGetProperty("break", out var br)) { Environment.SetEnvironmentVariable("PLAJAH_PLAYOUT_LAB", "1"); win.Break(br.GetInt32()); }
                await Task.Delay(TimeSpan.FromSeconds(s.GetProperty("secs").GetDouble()));
                Log($"  heals {win.Heals}"); Log("  engine " + win.Stats());
                if (s.TryGetProperty("ask", out var ask)) Log("  page " + await win.Core.ExecuteScriptAsync(ask.GetString()));
            }
            win.Dispose(); await Task.Delay(300); Log("done");
        }
        catch (Exception ex) { Log("ERR " + ex); }
        Environment.Exit(0);
    }
}
