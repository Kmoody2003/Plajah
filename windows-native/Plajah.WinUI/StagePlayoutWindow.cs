using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Windows.UI.Composition;

namespace Plajah.WinUI;

/// <summary>
/// A Stage output that plays clips itself. The window has two layers we own: Plajah's playout engine
/// (rust/plajah-playout, decoding on the graphics card and locked to the display's refresh) below, and
/// the see-through output page, which draws the words, above. The page drives the engine by message
/// (services/ambo/nativePlayout.ts). When any of this is unavailable the caller opens the ordinary
/// output window, where the page plays clips.
/// </summary>
internal sealed class StagePlayoutWindow : IDisposable
{
    const string Dll = "plajah_playout.dll";
    [DllImport(Dll)] static extern IntPtr pp_create(uint w, uint h, int x, int y, double hz);
    [DllImport(Dll)] static extern void pp_destroy(IntPtr e);
    [DllImport(Dll)] static extern IntPtr pp_chain(IntPtr e);
    [DllImport(Dll)] static extern void pp_load(IntPtr e, byte[] id, byte[] path, int loop, double start);
    [DllImport(Dll)] static extern int pp_take(IntPtr e, byte[]? id, double secs, int play);
    [DllImport(Dll)] static extern void pp_control(IntPtr e, byte[] id, int op, double v);
    [DllImport(Dll)] static extern int pp_state(IntPtr e, byte[] id, byte[] o, int cap);
    [DllImport(Dll)] static extern int pp_stats(IntPtr e, int reset, byte[] o, int cap);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowExW(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassExW(ref WNDCLASSEX c);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProcW(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr LoadCursorW(IntPtr inst, IntPtr id);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("coremessaging.dll")] static extern int CreateDispatcherQueueController(DQOptions o, out IntPtr c);
    [StructLayout(LayoutKind.Sequential)] struct DQOptions { public int Size, Thread, Apartment; }
    delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct WNDCLASSEX { public int cbSize; public uint style; public IntPtr proc; public int a, b; public IntPtr inst, icon, cursor, bg; public string? menu; public string cls; public IntPtr small; }
    [ComImport, Guid("29E691FA-4567-4DCA-B319-D0F207EB6807"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ICompositorDesktopInterop { void CreateDesktopWindowTarget(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool topmost, out IntPtr target); }
    [ComImport, Guid("25297D5C-3AD4-4C9C-B5CF-E36A38512330"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ICompositorInterop { void CreateCompositionSurfaceForHandle(IntPtr h, out IntPtr s); void CreateCompositionSurfaceForSwapChain(IntPtr chain, out IntPtr s); void CreateGraphicsDevice(IntPtr dev, out IntPtr g); }

    static readonly Dictionary<IntPtr, StagePlayoutWindow> Open = new();
    static readonly WndProc Proc = OnMessage;
    static bool _registered; static bool? _available;

    /// <summary>The engine shipped with this build and loads on this PC.</summary>
    public static bool Available => _available ??= NativeLibrary.TryLoad(Dll, typeof(StagePlayoutWindow).Assembly, null, out _);

    public IntPtr Hwnd { get; private set; }
    public CoreWebView2 Core => _core!;
    /// <summary>One wrapper, held for the window's life. The controller hands out a new one each time it is asked, and
    /// handlers hang on the wrapper: let it be collected and page messages stop, or arrive in freed memory.</summary>
    CoreWebView2? _core;
    /// <summary>The window went away by any route, Dispose included.</summary>
    public event Action? Closed;

    IntPtr _engine; Compositor? _comp; Windows.UI.Composition.Desktop.DesktopWindowTarget? _target; ContainerVisual? _pageLayer;
    CoreWebView2CompositionController? _page; Microsoft.UI.Dispatching.DispatcherQueueTimer? _timer; int _beat;
    readonly Dictionary<string, Clip> _clips = new(); readonly byte[] _buf = new byte[4096];
    /// <summary>Everything needed to open the clip again, at the place it should be by then.</summary>
    sealed class Clip { public string Path = ""; public bool Loop = true, Playing, Ready; public double Pos, Rate = 1; public long At = Environment.TickCount64; public int Seq, Jams;
        public double Now => Pos + (Playing ? (Environment.TickCount64 - At) / 1000.0 * Rate : 0);
        public void Mark(double pos) { Pos = pos; At = Environment.TickCount64; } }
    CompositionSurfaceBrush? _brush; string? _air; double _hz; int _cx, _cy;
    long _retryAt, _pulseAt; double _pulse = -1; int _heals; bool _healing;
    /// <summary>What a page that crashed left on air, kept up until the new page takes something.</summary>
    HashSet<string>? _kept; long _keptUntil; bool _pageBroke;
    public int Heals => _heals;
    readonly int _w, _h; bool _closed;

    StagePlayoutWindow(int w, int h) { _w = w; _h = h; }

    /// <summary>Build the window, engine and page. Null when this PC cannot; nothing is left open then.</summary>
    public static async Task<StagePlayoutWindow?> CreateAsync(CoreWebView2Environment env, string title, int x, int y, int w, int h, bool activate = true)
    {
        if (!Available || w < 2 || h < 2) return null;
        var win = new StagePlayoutWindow(w, h);
        try { await win.BuildAsync(env, title, x, y, activate); return win; }
        catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[StagePlayout] {ex.Message}"); LastError = ex.ToString(); win.Dispose(); return null; }
    }
    public static string? LastError { get; private set; }
    /// <summary>Set to follow every request and report (the lab does).</summary>
    public static Action<string>? Trace;

    async Task BuildAsync(CoreWebView2Environment env, string title, int x, int y, bool activate)
    {
        (_cx, _cy) = (x + _w / 2, y + _h / 2); _hz = DisplayTiming.RefreshAt(_cx, _cy);
        _engine = pp_create((uint)_w, (uint)_h, _cx, _cy, _hz);
        if (_engine == IntPtr.Zero) throw new InvalidOperationException("playout engine did not start");
        if (Windows.System.DispatcherQueue.GetForCurrentThread() == null) Marshal.ThrowExceptionForHR(CreateDispatcherQueueController(new DQOptions { Size = 12, Thread = 2, Apartment = 2 }, out _));
        if (!_registered)
        {
            var wc = new WNDCLASSEX { cbSize = Marshal.SizeOf<WNDCLASSEX>(), style = 8 /* double clicks */, proc = Marshal.GetFunctionPointerForDelegate(Proc), cls = "PlajahStageOutput", cursor = LoadCursorW(IntPtr.Zero, (IntPtr)32512) };
            RegisterClassExW(ref wc); _registered = true;
        }
        // No redirection bitmap: only our two layers are ever composed. A window that must not take the keyboard says so.
        Hwnd = CreateWindowExW(0x00200000u | (activate ? 0u : 0x08000000u), "PlajahStageOutput", title, 0x80000000, x, y, _w, _h, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (Hwnd == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
        Open[Hwnd] = this;

        _comp = new Compositor();
        WinRT.CastExtensions.As<ICompositorDesktopInterop>(_comp).CreateDesktopWindowTarget(Hwnd, false, out var t);
        _target = Windows.UI.Composition.Desktop.DesktopWindowTarget.FromAbi(t); Marshal.Release(t);
        var one = System.Numerics.Vector2.One;
        var root = _comp.CreateContainerVisual(); root.RelativeSizeAdjustment = one; _target.Root = root;
        var video = _comp.CreateSpriteVisual(); video.RelativeSizeAdjustment = one;
        var brush = _brush = _comp.CreateSurfaceBrush(SurfaceOf(_engine)); brush.Stretch = CompositionStretch.UniformToFill; video.Brush = brush;
        root.Children.InsertAtBottom(video);
        _pageLayer = _comp.CreateContainerVisual(); _pageLayer.RelativeSizeAdjustment = one; root.Children.InsertAtTop(_pageLayer);
        ShowWindow(Hwnd, activate ? 5 : 4);

        _page = await env.CreateCoreWebView2CompositionControllerAsync(CoreWebView2ControllerWindowReference.CreateFromWindowHandle((ulong)Hwnd));
        if (_closed) throw new OperationCanceledException("closed while opening");
        _core = _page.CoreWebView2;
        _page.RootVisualTarget = _pageLayer;
        _page.DefaultBackgroundColor = Windows.UI.Color.FromArgb(0, 0, 0, 0);
        _page.Bounds = new Windows.Foundation.Rect(0, 0, _w, _h);
        _page.IsVisible = true;
        if (activate) SetForegroundWindow(Hwnd);
        await _core.AddScriptToExecuteOnDocumentCreatedAsync("window.__PLAJAH_PLAYOUT__ = 1;");
        _core.WebMessageReceived += OnPageMessage;
        // A page that reloads or crashes starts from nothing: clear what the old one had up.
        _core.ContentLoading += (_, _) => { if (_pageBroke) { _pageBroke = false; _kept = new(_clips.Keys); _keptUntil = Environment.TickCount64 + 8000; } else Reset(); };
        _core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind is not (CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)) return;
            CrashLog.Write("StageOutput", new Exception($"output page failed: {e.ProcessFailedKind} {e.Reason}"));
            _heals++; _pageBroke = true; try { _core?.Reload(); } catch { }
        };
        _timer = Microsoft.UI.Dispatching.DispatcherQueue.GetForCurrentThread().CreateTimer();
        _timer.Interval = TimeSpan.FromMilliseconds(30); _timer.Tick += (_, _) => Beat(); _timer.Start();
    }

    ICompositionSurface SurfaceOf(IntPtr engine)
    {
        var chain = pp_chain(engine); IntPtr s;
        try { WinRT.CastExtensions.As<ICompositorInterop>(_comp!).CreateCompositionSurfaceForSwapChain(chain, out s); } finally { Marshal.Release(chain); }
        try { return WinRT.MarshalInterface<ICompositionSurface>.FromAbi(s); } finally { Marshal.Release(s); }
    }

    /// <summary>The graphics card was reset, or the output thread stopped: build a new engine behind the same window and
    /// put the same clips back where they would have been. The page is told nothing until it is clear that this fails.</summary>
    void Heal(string why)
    {
        var t = Environment.TickCount64; if (t < _retryAt) return;
        if (!_healing) { _healing = true; _heals++; CrashLog.Write("StageOutput", new Exception("playout engine restarted: " + why)); }
        _retryAt = t + 500;
        var fresh = pp_create((uint)_w, (uint)_h, _cx, _cy, _hz); if (fresh == IntPtr.Zero) return;
        ICompositionSurface surface; try { surface = SurfaceOf(fresh); } catch { Task.Run(() => pp_destroy(fresh)); return; }
        var old = _engine; _engine = fresh; _pulse = -1; _healing = false;
        foreach (var (id, c) in _clips) { pp_load(fresh, Z(id), Z(c.Path), c.Loop ? 1 : 0, Math.Max(0, c.Now + (c.Playing ? 0.3 : 0))); if (c.Rate != 1) pp_control(fresh, Z(id), 3, c.Rate); c.Ready = false; }
        if (_air != null && _clips.TryGetValue(_air, out var a)) pp_take(fresh, Z(_air), 0, a.Playing ? 1 : 0);
        _brush!.Surface = surface;
        Task.Run(() => pp_destroy(old));
    }
    /// <summary>One clip's decoder stopped answering: open it again. Twice in a row, and it is the page's to draw.</summary>
    void Reopen(string id, Clip c)
    {
        c.Jams++; _heals++; CrashLog.Write("StageOutput", new Exception($"clip reopened, no new picture: {c.Path}"));
        pp_load(_engine, Z(id), Z(c.Path), c.Loop ? 1 : 0, c.Now + 0.3); if (c.Rate != 1) pp_control(_engine, Z(id), 3, c.Rate);
        if (_air == id) pp_take(_engine, Z(id), 0, c.Playing ? 1 : 0);
        c.Ready = false;
    }
    /// <summary>Lab only: 1 graphics reset, 2 the page's process dies, 3 decoders stop answering, 4 they answer again.</summary>
    internal void Break(int what)
    {
        if (what == 1) pp_control(_engine, Z("-"), 99, 0);
        else if (what == 2) _ = _core?.CallDevToolsProtocolMethodAsync("Page.crash", "{}");
        else pp_control(_engine, Z("-"), 98, what == 3 ? 1 : 0);
    }
    static string Num(string json, string key) { var i = json.IndexOf("\"" + key + "\":", StringComparison.Ordinal); if (i < 0) return ""; i += key.Length + 3; var e = json.IndexOfAny(new[] { ',', '}' }, i); return json[i..e]; }
    static double Val(string json, string key) => double.TryParse(Num(json, key), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0;

    static byte[] Z(string s) => Encoding.UTF8.GetBytes(s + "\0");

    void Reset() { if (_engine == IntPtr.Zero) return; pp_take(_engine, null, 0, 0); foreach (var id in _clips.Keys) pp_control(_engine, Z(id), 5, 0); _clips.Clear(); _air = null; _kept = null; }

    void OnPageMessage(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (_engine == IntPtr.Zero) return;
        try
        {
            // The engine opens files by name, so only Plajah's own page may ask.
            if (!Uri.TryCreate(e.Source, UriKind.Absolute, out var from) || !(from.Host == "plajah.com" || from.Host.EndsWith(".plajah.com", StringComparison.Ordinal) || from.Host == "app.plajah" || from.IsLoopback)) return;
            using var doc = JsonDocument.Parse(e.WebMessageAsJson); var m = doc.RootElement;
            Trace?.Invoke("in " + e.WebMessageAsJson);
            if (m.ValueKind != JsonValueKind.Object || !m.TryGetProperty("type", out var ty) || ty.GetString() != "PLAYOUT") return;
            string? id = m.TryGetProperty("id", out var i) ? i.GetString() : null;
            double N(string k) => m.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            bool B(string k) => m.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
            switch (m.GetProperty("cmd").GetString())
            {
                case "load":
                    if (id == null || m.GetProperty("path").GetString() is not string path) return;
                    _clips[id] = new Clip { Path = path, Loop = B("loop"), Pos = N("start") }; pp_load(_engine, Z(id), Z(path), B("loop") ? 1 : 0, N("start")); break;
                case "take":
                    // A page that has just come back says "nothing" before it knows the show. The old picture stays for that.
                    if (id == null && _kept != null) return;
                    pp_take(_engine, id == null ? null : Z(id), N("secs"), B("play") ? 1 : 0);
                    _air = id; if (id != null && _clips.TryGetValue(id, out var tk)) { tk.Mark(tk.Now); tk.Playing = B("play"); }
                    DropKept(); break;
                case "control":
                    if (id == null || !_clips.TryGetValue(id, out var c)) return;
                    var op = (int)N("op"); pp_control(_engine, Z(id), op, N("v")); c.Seq = (int)N("n"); c.Mark(op == 2 ? N("v") : c.Now); if (op <= 1) c.Playing = op == 1; else if (op == 3) c.Rate = N("v"); else if (op == 4) c.Loop = N("v") != 0;
                    if (op == 5) { _clips.Remove(id); return; }
                    if (op == 2) c.Ready = false;
                    break;
                case "stats":
                    var n = pp_stats(_engine, B("reset") ? 1 : 0, _buf, _buf.Length);
                    if (n > 0) Core.PostWebMessageAsJson("{\"type\":\"PLAYOUT_STATS\",\"stats\":" + Encoding.UTF8.GetString(_buf, 0, n) + "}");
                    return;
                default: return;
            }
            if (id != null) Report(id);
        }
        catch (Exception ex) { Trace?.Invoke("ERR " + ex); System.Diagnostics.Debug.WriteLine($"[StagePlayout] message: {ex.Message}"); }
    }

    /// <summary>Tell the page where a clip is: quickly while one is opening, a few times a second after that.</summary>
    void Beat()
    {
        _beat++; var t = Environment.TickCount64;
        if (_engine == IntPtr.Zero) return;
        var st = Stats();
        // Counting refreshes is the proof of life; the counter starts over when somebody resets the numbers.
        var pulse = Val(st, "refreshes"); if (pulse != _pulse) { _pulse = pulse; _pulseAt = t; }
        if (Num(st, "dead") == "true") Heal("graphics reset"); else if (t - _pulseAt > 1500) Heal("no refreshes");
        if (_healing) { if (_heals > 0 && t - _pulseAt > 6000) Reports(); return; } // too long: let the page draw the clips meanwhile
        if (_kept != null && t > _keptUntil) { pp_take(_engine, null, 0, 0); _air = null; DropKept(); }
        Reports();
    }
    void DropKept() { if (_kept == null) return; foreach (var id in _kept) if (id != _air) { pp_control(_engine, Z(id), 5, 0); _clips.Remove(id); } _kept = null; }
    void Reports() { foreach (var (id, c) in new List<KeyValuePair<string, Clip>>(_clips)) if (!c.Ready || _beat % 6 == 0) Report(id); }
    void Report(string id)
    {
        if (_engine == IntPtr.Zero || _page == null || !_clips.TryGetValue(id, out var c)) return;
        var n = pp_state(_engine, Z(id), _buf, _buf.Length); if (n <= 0) return;
        var s = Encoding.UTF8.GetString(_buf, 0, n);
        if (!_healing && Num(s, "error") == "\"the graphics card was reset\"") return;
        if (Val(s, "stuck") > 0.6 && c.Jams < 2) { Reopen(id, c); return; }
        if (c.Ready) { c.Mark(Val(s, "pos")); c.Playing = Num(s, "playing") == "true" && Num(s, "ended") != "true"; if (Val(s, "stuck") == 0 && _beat % 200 == 0) c.Jams = 0; }
        c.Ready = s.Contains("\"ready\":true") || !s.Contains("\"error\":null");
        var at = (DateTime.UtcNow - DateTime.UnixEpoch).TotalMilliseconds.ToString("F2", System.Globalization.CultureInfo.InvariantCulture);
        Trace?.Invoke("state " + s);
        try { Core.PostWebMessageAsJson($"{{\"type\":\"PLAYOUT_STATE\",\"state\":{s[..^1]},\"at\":{at},\"n\":{c.Seq}}}}}"); } catch { }
    }

    public string Stats(bool reset = false) { var n = _engine == IntPtr.Zero ? 0 : pp_stats(_engine, reset ? 1 : 0, _buf, _buf.Length); return n > 0 ? Encoding.UTF8.GetString(_buf, 0, n) : "{}"; }

    static IntPtr OnMessage(IntPtr h, uint m, IntPtr w, IntPtr l)
    {
        if (Open.TryGetValue(h, out var me)) try
        {
            switch (m)
            {
                case 0x0010: me.Dispose(); return IntPtr.Zero;                                  // close
                case 0x0002: Open.Remove(h); me.Hwnd = IntPtr.Zero; me.Dispose(); break;        // destroyed
                case 0x0005: if (me._page != null) me._page.Bounds = new Windows.Foundation.Rect(0, 0, (ushort)((long)l & 0xffff), (ushort)(((long)l >> 16) & 0xffff)); break;
                case 0x0003: me._page?.NotifyParentWindowPositionChanged(); break;
                case 0x0007: me._page?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); return IntPtr.Zero;
                case >= 0x0200 and <= 0x0209 when me._page != null:
                    if (m == 0x0201) SetForegroundWindow(h);
                    me._page.SendMouseInput((CoreWebView2MouseEventKind)m, (CoreWebView2MouseEventVirtualKeys)((long)w & 0xffff), 0, new Windows.Foundation.Point((short)((long)l & 0xffff), (short)(((long)l >> 16) & 0xffff)));
                    return IntPtr.Zero;
            }
        }
        catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[StagePlayout] window: {ex.Message}"); }
        return DefWindowProcW(h, m, w, l);
    }

    public void Dispose()
    {
        if (_closed) return; _closed = true;
        _timer?.Stop();
        try { _page?.Close(); } catch { }
        _page = null;
        var e = _engine; _engine = IntPtr.Zero;
        try { _target?.Dispose(); } catch { }
        try { _comp?.Dispose(); } catch { }
        if (e != IntPtr.Zero) Task.Run(() => pp_destroy(e));
        if (Hwnd != IntPtr.Zero) DestroyWindow(Hwnd);
        Closed?.Invoke();
    }
}
