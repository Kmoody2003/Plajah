using System;
using System.Linq;
using Microsoft.UI;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.Web.WebView2.Core;
using System.Text.Json;
using System.Collections.Generic;
using System.IO;
using Windows.Storage;
using Windows.Storage.Streams;
using Windows.ApplicationModel.DataTransfer;
using WinRT.Interop;

namespace Plajah.WinUI;

/// <summary>
/// The Plajah shell: a Mica-backed WinUI 3 window hosting the platform in WebView2.
/// Thin by design — native modules (file bridge, hardware render service) attach here later.
/// </summary>
public sealed partial class MainWindow : Window
{
    private const string AppUrl = "https://plajah.com"; // production site — one codebase, native shell
    private AppWindow? _appWindow;
    private readonly PlajahStudioBridgeService _studioBridge;
    private readonly NdiReceiverService _ndiRecv = new();
    private CrossoverNativeService? _crossoverSvc;
    private CrossoverNativeService Crossover => _crossoverSvc ??= new CrossoverNativeService((type, payload) => DispatcherQueue.TryEnqueue(() => PostNativeMessage(type, payload)));
    /// <summary>Plajah Build machine bridge: serial / TCP G-code streaming and mDNS discovery (FAB_MACHINE_*).</summary>
    private FabMachineBridge? _fabBridge;
    private FabMachineBridge Fab => _fabBridge ??= new FabMachineBridge((type, payload) => DispatcherQueue.TryEnqueue(() => PostNativeMessage(type, payload)));
    /// <summary>Stage Program out as NDI / OMT / SRT (frames arrive from the page through a shared buffer).</summary>
    private ProgramOutputHub? _programOutHub;
    private ProgramOutputHub ProgramOut => _programOutHub ??= new ProgramOutputHub(() => _studioBridge.NdiDllPath);
    private Microsoft.UI.Dispatching.DispatcherQueueTimer? _programOutTimer;
    private string _programOutLastStatus = "";
    private Microsoft.UI.Dispatching.DispatcherQueueTimer? _liveLevelTimer;
    /// <summary>Chora multitrack capture from an ASIO interface/console (one open driver per process).</summary>
    private readonly AsioMultitrackRecorder _asioRec = new();
    /// <summary>Phase A1 Desktop Ultra native DX12/Vulkan + Streamline game viewport host.</summary>
    private readonly NativePlaykitHost _playkitNative = new();
    private readonly WindowsFileExplorerService _fileExplorer = new();
    private readonly WindowsStorageConnectorService _connectors = new();
    private WindowsSyncEngine? _syncEngine;
    private WindowsSyncEngine SyncEngine => _syncEngine ??= new WindowsSyncEngine((type, payload) => DispatcherQueue.TryEnqueue(() => PostNativeMessage(type, payload)));
    private Microsoft.UI.Dispatching.DispatcherQueueTimer? _asioLevelTimer;
    private DateTime _lastNavRecovery = DateTime.MinValue;
    private DateTime _lastRendererRecovery = DateTime.MinValue;
    private bool _localShellAvailable;

    private static bool UseDevServer() =>
        System.Diagnostics.Debugger.IsAttached ||
        Environment.GetEnvironmentVariable("PLAJAH_DEV_SERVER") == "1";

    /// <summary>Recursive media scans: skip folders we can't read (one used to abort the whole scan),
    /// skip system/offline cloud placeholders, and cap the count so a huge tree can't stall.</summary>
    private static readonly EnumerationOptions SafeRecursiveScan = new()
    {
        RecurseSubdirectories = true,
        IgnoreInaccessible = true,
        AttributesToSkip = System.IO.FileAttributes.System | System.IO.FileAttributes.Offline,
    };
    private const int MaxScannedFiles = 20000;

    public MainWindow()
    {
        InitializeComponent();
        Title = "Plajah";
        NativeLlmService.GpuNameProvider = () => PlajahAiNativeService.GetHardwareProfile().GpuName;

        // Solid dark surface behind full-bleed opaque WebView2: avoids Win11 Mica full-window
        // DWM desktop-blur compositing every frame behind WebView2 on multi-monitor NVIDIA Quadro
        // & AMD Ryzen workstations.
        if (Root != null)
        {
            Root.Background = new SolidColorBrush(Windows.UI.Color.FromArgb(255, 6, 7, 9));
        }
        _appWindow = AppWindow;
        if (_appWindow?.TitleBar != null)
        {
            _appWindow.TitleBar.ExtendsContentIntoTitleBar = true;
            _appWindow.TitleBar.ButtonBackgroundColor = Colors.Transparent;
            _appWindow.TitleBar.ButtonInactiveBackgroundColor = Colors.Transparent;
            _appWindow.TitleBar.ButtonHoverBackgroundColor = Windows.UI.Color.FromArgb(40, 255, 255, 255);
            _appWindow.TitleBar.ButtonPressedBackgroundColor = Windows.UI.Color.FromArgb(60, 255, 255, 255);
            _appWindow.TitleBar.ButtonForegroundColor = Colors.White;
            _appWindow.TitleBar.ButtonHoverForegroundColor = Colors.White;
            _appWindow.TitleBar.ButtonPressedForegroundColor = Colors.White;

            // Clear default full-width titlebar drag rectangle so WebView2 receives ALL mouse clicks.
            _appWindow.TitleBar.SetDragRectangles(Array.Empty<Windows.Graphics.RectInt32>());
        }

        RestoreWindowBounds();
        _appWindow?.Show(true);

        this.SizeChanged += (s, e) => ApplyWindowChrome();
        // Until the web toolbar says it is up, show the system caption in its own strip (never over the page).
        ApplyWindowChrome();

        _studioBridge = new PlajahStudioBridgeService(this);
        _studioBridge.HardwareJogReceived += (jog) =>
        {
            PostNativeMessage("HARDWARE_JOG_EVENT", new
            {
                deltaFrames = jog.DeltaFrames,
                direction = jog.Direction,
                mode = jog.Mode,
                action = jog.Action
            });
        };
        if (_appWindow != null)
        {
            _appWindow.Closing += (_, _) => BeginShutdown();
            // Any other way the window can go away (Closed without a Closing, the last window of a
            // multi-window session) must also end the process, not leave it in Task Manager.
            this.Closed += (_, _) => BeginShutdown();
        }

        // Hybrid CPU: interactive shell on performance cores; see PowerQos / UpdatePowerMode.
        PowerQos.SetProcessEco(false);
        if (_appWindow != null)
        {
            _appWindow.Changed += (_, e) =>
            {
                // Leaving full screen hands us a fresh presenter: re-apply the caption choice to it.
                if (e.DidPresenterChange) ApplyWindowChrome();
                if (e.DidPresenterChange || e.DidVisibilityChange || e.DidSizeChange)
                {
                    UpdatePowerMode();
                    try
                    {
                        var hwnd = WindowNative.GetWindowHandle(this);
                        bool isMax = (_appWindow?.Presenter is OverlappedPresenter op && op.State == OverlappedPresenterState.Maximized) || IsZoomed(hwnd);
                        bool isMin = (_appWindow?.Presenter is OverlappedPresenter op2 && op2.State == OverlappedPresenterState.Minimized);
                        PostNativeMessage("WINDOW_STATE_CHANGED", new { isMaximized = isMax, isMinimized = isMin });
                    }
                    catch { }
                }
            };
        }

        _ = InitWebViewAsync();
    }

    private int _shuttingDown;

    /// <summary>True while the web app's toolbar (with its own minimize / maximize / close) is on screen.</summary>
    private bool _webHasWindowControls;

    /// <summary>
    /// One set of window buttons, never on top of the page. The window extends content into the title
    /// bar, and Windows' caption buttons used to stay on as a transparent overlay — drawn over whatever
    /// the page put in the top-right corner, next to the toolbar's own buttons. Now: while the web
    /// toolbar is up the system title bar is hidden (resize border kept); otherwise (full-screen
    /// experiences, narrow windows) the system buttons get their own draggable strip above the page.
    /// </summary>
    private void ApplyWindowChrome()
    {
        try
        {
            if (_appWindow == null) return;
            bool fullScreen = _appWindow.Presenter?.Kind == AppWindowPresenterKind.FullScreen;
            bool systemCaption = !_webHasWindowControls && !fullScreen;
            if (_appWindow.Presenter is OverlappedPresenter op) op.SetBorderAndTitleBar(true, systemCaption);
            double scale = Content?.XamlRoot?.RasterizationScale ?? 1.0;
            if (scale <= 0) scale = 1.0;
            int capPx = _appWindow.TitleBar?.Height > 0 ? _appWindow.TitleBar.Height : (int)Math.Round(32 * scale);
            double capDip = capPx / scale;
            if (Web != null) Web.Margin = new Thickness(0, systemCaption ? capDip : 0, 0, 0);
            if (_appWindow.TitleBar != null)
            {
                if (systemCaption)
                {
                    int right = Math.Max(0, _appWindow.TitleBar.RightInset);
                    int width = Math.Max(0, _appWindow.Size.Width - right);
                    _appWindow.TitleBar.SetDragRectangles(new[] { new Windows.Graphics.RectInt32(0, 0, width, capPx) });
                }
                else
                {
                    // No strip: the WebView receives every click (the toolbar drags via WINDOW_DRAG).
                    _appWindow.TitleBar.SetDragRectangles(Array.Empty<Windows.Graphics.RectInt32>());
                }
            }
        }
        catch { /* chrome is cosmetic; never take the window down over it */ }
    }

    /// <summary>
    /// Ends the process whatever happens. The watchdog starts FIRST, on its own thread: every cleanup
    /// step below runs on the UI thread and any one of them can block (compositor child, output
    /// windows, NDI), and a watchdog started after them would never run. A closed-but-alive process
    /// also keeps the single-instance key, which made the next launch hand off to it and exit —
    /// "Plajah won't open until I end the task in Task Manager".
    /// </summary>
    private void BeginShutdown()
    {
        if (System.Threading.Interlocked.Exchange(ref _shuttingDown, 1) == 1) return;
        App.IsShuttingDown = true;
        // Machines first: stop any running G-code job and release the ports before the process goes.
        try { _fabBridge?.CloseAll(); } catch { }

        var watchdog = new System.Threading.Thread(() =>
        {
            System.Threading.Thread.Sleep(1500);
            try { Environment.Exit(0); } catch { /* fall through to the hard kill */ }
            System.Threading.Thread.Sleep(1500);
            try { System.Diagnostics.Process.GetCurrentProcess().Kill(); } catch { }
        }) { IsBackground = false, Name = "PlajahForceExit" };
        watchdog.Start();

        // Cheap and important first, so bounds survive even if a later step hangs.
        try { SaveWindowBounds(); } catch (Exception ex) { CrashLog.Write("Close.Bounds", ex); }
        // Each step is isolated: one failing must never keep the X button from closing the app.
        try { _studioBridge.CloseAllOutputWindows(); } catch (Exception ex) { CrashLog.Write("Close.Outputs", ex); }
        try { _studioBridge.ShutdownCompositor(); } catch (Exception ex) { CrashLog.Write("Close.Compositor", ex); }
        try { _studioBridge.CloseCleanFeed(); } catch (Exception ex) { CrashLog.Write("Close.CleanFeed", ex); }
        // Network outputs announce themselves (NDI/OMT) and own ffmpeg children (SRT): close them cleanly.
        try { _programOutHub?.Dispose(); } catch (Exception ex) { CrashLog.Write("Close.ProgramOut", ex); }
        try { _ndiRecv.Dispose(); } catch (Exception ex) { CrashLog.Write("Close.LiveInputs", ex); }
        // A take in progress: stopping finalizes the WAV headers so the audio isn't lost.
        try { _asioRec.Dispose(); } catch (Exception ex) { CrashLog.Write("Close.AsioCapture", ex); }
        try { _playkitNative.Dispose(); } catch (Exception ex) { CrashLog.Write("Close.PlaykitNative", ex); }
        try { _syncEngine?.Dispose(); } catch (Exception ex) { CrashLog.Write("Close.SyncEngine", ex); }
        try { PowerQos.Shutdown(); } catch { }
    }

    private bool _ecoMode;
    private bool _stageProductionLocked;
    private bool _stageOutputActive;

    /// <summary>
    /// EcoQoS + low WebView memory target ONLY when the window is minimized/hidden, nothing is
    /// playing, Stage Production Lock / live output is NOT active, and no studio output window
    /// depends on this page. Anything audible, live, or on screen stays on performance cores.
    /// </summary>
    private void UpdatePowerMode()
    {
        try
        {
            var minimized = _appWindow is { } w &&
                (!w.IsVisible || (w.Presenter is OverlappedPresenter op && op.State == OverlappedPresenterState.Minimized));
            var core = Web.CoreWebView2;
            var playing = core?.IsDocumentPlayingAudio ?? false;
            var liveProduction = _stageProductionLocked || _stageOutputActive || _studioBridge.OutputWindowCount > 0 || (_programOutHub?.HasSinks ?? false);
            PowerQos.SetProductionMode(liveProduction);
            var eco = minimized && !playing && !liveProduction && !_studioBridge.IsCompositorRunning;
            if (eco == _ecoMode) return;
            _ecoMode = eco;
            PowerQos.SetProcessEco(eco);
            if (core != null)
                core.MemoryUsageTargetLevel = eco ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal;
        }
        catch (Exception ex) { CrashLog.Write("PowerMode", ex); }
    }

    private string _hwProfileScript = "window.__PLAJAH_HW_PROFILE__ = null;";

    private async System.Threading.Tasks.Task InitWebViewAsync()
    {
        var hwProfile = WindowsAccelerationService.CachedProbe();
        var browserArgs = WindowsAccelerationService.BuildOptimizedWebView2Arguments(hwProfile);
        try
        {
            var hwJson = JsonSerializer.Serialize(new
            {
                gpuName = hwProfile.Gpu?.AdapterName ?? "",
                gpuVendor = hwProfile.Gpu?.VendorName ?? "",
                vramMb = hwProfile.Gpu?.DedicatedVramMb ?? 0,
                isNvidiaWorkstation = WindowsAccelerationService.IsNvidiaWorkstationGpu(hwProfile.Gpu?.AdapterName),
                cpuName = hwProfile.Hardware.ProcessorName ?? "",
                isAmdRyzen = WindowsAccelerationService.IsAmdRyzenCpu(hwProfile.Hardware.ProcessorName),
                logicalCores = Environment.ProcessorCount,
                ramMb = WindowsAccelerationService.GetSystemMemoryMb(),
                isArm64 = hwProfile.Hardware.IsArm64,
            });
            _hwProfileScript = $"window.__PLAJAH_HW_PROFILE__ = {hwJson};";
        }
        catch { }
#if DEBUG
        // A remote debugging port reads every account's session on this PC, so release builds never open one.
        try
        {
            var flag = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah", "devtools.flag");
            if (System.IO.File.Exists(flag)) browserArgs += " --remote-debugging-port=9333 --remote-allow-origins=http://127.0.0.1:9333";
        }
        catch { }
#endif

        try
        {
            Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", browserArgs);
            var options = new CoreWebView2EnvironmentOptions
            {
                AdditionalBrowserArguments = browserArgs,
            };
            var env = await CoreWebView2Environment.CreateWithOptionsAsync(
                browserExecutableFolder: null,
                userDataFolder: null,
                options: options);
            await Web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[WebView2] Custom env init failed ({ex.Message}), falling back to default");
            try
            {
                await Web.EnsureCoreWebView2Async();
            }
            catch (Exception ex2)
            {
                System.Diagnostics.Debug.WriteLine($"[WebView2] Default EnsureCoreWebView2Async failed: {ex2.Message}");
                return;
            }
        }
        var core = Web.CoreWebView2;
        if (core == null) return;
        core.IsDocumentPlayingAudioChanged += (_, _) => DispatcherQueue.TryEnqueue(UpdatePowerMode);
        // Ambo output windows must run in THIS environment (same profile) or
        // BroadcastChannel can't reach them.
        _studioBridge.SharedEnvironment = core.Environment;
        _studioBridge.ConfigureOutputWebViewAsync = ConfigureSecondaryOutputWebViewAsync;
        _studioBridge.OnOutputWindowClosed = outputId => DispatcherQueue.TryEnqueue(() =>
        {
            UpdatePowerMode();
            PostNativeMessage("OUTPUT_WINDOW_CLOSED", new { outputId });
        });

        Web.DefaultBackgroundColor = Windows.UI.Color.FromArgb(255, 6, 7, 9);
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = true;
        core.Settings.IsGeneralAutofillEnabled = true;

        // Purge stale service worker on boot; disk and cache storage are version-gated in ClearStaleWebViewCacheAsync so local AI models persist across launches
        try { await core.Profile.ClearBrowsingDataAsync(Microsoft.Web.WebView2.Core.CoreWebView2BrowsingDataKinds.ServiceWorkers); } catch { }

        AttachLocalMediaAndApiHandlers(core);

        await core.AddScriptToExecuteOnDocumentCreatedAsync(
            "window.__PLAJAH_WINUI__ = true; window.__PLAJAH_PLATFORM__ = 'windows';" +
            _hwProfileScript +
            // Note: Version-gated cache/SW cleanup already runs once per MSIX upgrade above;
            // never wipe CacheStorage on every document navigation or output window open.
            "(function() {" +
            "  const _origFetch = window.fetch;" +
            "  window.fetch = function(input, init) {" +
            "    try {" +
            "      if (typeof input === 'string' && input.startsWith('/api/')) {" +
            "        input = 'https://plajah.com' + input;" +
            "      } else if (input instanceof Request && input.url.startsWith('https://app.plajah/api/')) {" +
            "        input = new Request(input.url.replace('https://app.plajah/api/', 'https://plajah.com/api/'), init || input);" +
            "      }" +
            "    } catch (e) {}" +
            "    return _origFetch.call(this, input, init);" +
            "  };" +
            "  var _pme = {" +
            "    capabilities: {" +
            "      host: 'winui', platform: 'windows', hardwareGenlock: true, ndi: true, brawDecode: " + (BrawRuntime.LooksInstalled ? "true" : "false") + ", webgpu: true," +
            "      sources: { decklink: true, ndi: true, srt: true, rtmp: true, webrtc: true, uvc: true, file: true, braw: " + (BrawRuntime.LooksInstalled ? "true" : "false") + ", ambo: true, switcher: true }," +
            "      cameraControl: true, mainconceptMpeg2: true" +
            "    }," +
            "    invoke: function(cmd, args) {" +
            "      return new Promise(function(resolve) {" +
            "        const id = 'me_' + Math.random().toString(36).substr(2, 9);" +
            "        function handler(e) {" +
            "          try {" +
            "            const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;" +
            "            if (data.type === 'MEDIA_ENGINE_RESULT' && data.requestId === id) {" +
            "              window.chrome.webview.removeEventListener('message', handler);" +
            "              resolve(data.result);" +
            "            }" +
            "          } catch(err) {}" +
            "        }" +
            "        window.chrome.webview.addEventListener('message', handler);" +
            "        window.chrome.webview.postMessage(JSON.stringify({ type: 'MEDIA_ENGINE_INVOKE', requestId: id, cmd: cmd, args: args || {} }));" +
            "      });" +
            "    }," +
            "    invokeNative: function(cmd, args) { return this.invoke(cmd, args); }" +
            "  };" +
            "  window.__plajahMediaEngine = _pme;" +
            "  window.plajahMediaEngine = _pme;" +
            "})();");

        // Camera + microphone: Live, VTuber tracking and Perform capture need them without nagging.
        core.PermissionRequested += (_, e) =>
        {
            if (e.PermissionKind is Microsoft.Web.WebView2.Core.CoreWebView2PermissionKind.Camera
                or Microsoft.Web.WebView2.Core.CoreWebView2PermissionKind.Microphone)
                e.State = Microsoft.Web.WebView2.Core.CoreWebView2PermissionState.Allow;
        };

        // Use a standard desktop browser User-Agent so Google OAuth does not block with 403 'disallowed_useragent'
        core.Settings.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

        // Handle new window requests:
        // Firebase signInWithPopup (Google, Microsoft, etc.) uses window.open().
        // In WinUI 3, we create a dedicated popup Window hosting a WebView2 sharing the same environment,
        // which keeps the window.opener / postMessage auth bridge and session cookies fully intact.
        core.NewWindowRequested += async (sender, e) =>
        {
            var deferral = e.GetDeferral();
            try
            {
                // Stage physical output window (?amboOut=…): attach a native borderless fullscreen
                // WinUI window on the requested display while preserving window.opener so the second
                // screen renders directly from Studio's Program GPU canvas instead of streaming it.
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var outUri) &&
                    IsAuthOrAppUri(outUri) &&
                    !string.IsNullOrEmpty(outUri.Query) &&
                    outUri.Query.Contains("amboOut=", StringComparison.OrdinalIgnoreCase))
                {
                    string outputId = "PROGRAM";
                    int displayIndex = -1;
                    string title = "Stage Output";
                    foreach (var part in outUri.Query.TrimStart('?').Split('&'))
                    {
                        var eq = part.IndexOf('=');
                        if (eq <= 0) continue;
                        var k = part.Substring(0, eq);
                        var v = Uri.UnescapeDataString(part.Substring(eq + 1).Replace('+', ' '));
                        if (k.Equals("amboOut", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(v)) outputId = v;
                        else if (k.Equals("amboDisplay", StringComparison.OrdinalIgnoreCase) && int.TryParse(v, out var di)) displayIndex = di;
                        else if (k.Equals("amboTitle", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(v)) title = v;
                    }
                    var attached = await _studioBridge.AttachOutputWindowFromNewWindowAsync(
                        e, sender.Environment, outputId, displayIndex, title);
                    if (attached)
                    {
                        UpdatePowerMode();
                        PostNativeMessage("OUTPUT_WINDOW_STATUS", new { outputId, active = true, displayIndex });
                        return;
                    }
                }

                if (string.IsNullOrWhiteSpace(e.Uri) || e.Uri == "about:blank" || (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) && IsAuthOrAppUri(uri)))
                {
                    var popupWindow = new Window();
                    popupWindow.Title = "Sign In - Plajah";
                    var popupWeb = new WebView2();
                    popupWindow.Content = popupWeb;

                    await popupWeb.EnsureCoreWebView2Async(sender.Environment);
                    popupWeb.CoreWebView2.Settings.UserAgent = core.Settings.UserAgent;
                    popupWeb.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;

                    popupWeb.CoreWebView2.WindowCloseRequested += (_, _) =>
                    {
                        try { popupWindow.Close(); } catch { }
                    };

                    e.NewWindow = popupWeb.CoreWebView2;
                    e.Handled = true;

                    if (popupWindow.AppWindow != null)
                    {
                        popupWindow.AppWindow.Resize(new Windows.Graphics.SizeInt32(520, 700));
                        var displayArea = DisplayArea.GetFromWindowId(popupWindow.AppWindow.Id, DisplayAreaFallback.Primary);
                        if (displayArea != null)
                        {
                            var centered = new Windows.Graphics.PointInt32(
                                (displayArea.WorkArea.Width - 520) / 2 + displayArea.WorkArea.X,
                                (displayArea.WorkArea.Height - 700) / 2 + displayArea.WorkArea.Y);
                            popupWindow.AppWindow.Move(centered);
                        }
                    }
                    popupWindow.Activate();
                    return;
                }

                // External links (user content, articles, external sites) open in the system default browser
                e.Handled = true;
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var externalUri))
                {
                    await LaunchExternalUriAsync(externalUri);
                }
            }
            catch (Exception ex)
            {
                System.Diagnostics.Debug.WriteLine($"[NewWindowRequested] Error: {ex.Message}");
            }
            finally
            {
                deferral.Complete();
            }
        };

        core.NavigationStarting += async (sender, e) =>
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri))
            {
                if (uri.Host.Equals("plajah.com", StringComparison.OrdinalIgnoreCase) &&
                    (uri.AbsolutePath == "/" || uri.AbsolutePath == ""))
                {
                    e.Cancel = true;
                    core.Navigate($"https://plajah.com/index.html{uri.Query}{uri.Fragment}");
                    return;
                }

                if (!IsAuthOrAppUri(uri))
                {
                    e.Cancel = true;
                    await LaunchExternalUriAsync(uri);
                }
            }
        };

        // Fullscreen video (Reello/Taleo players) toggles the native window.
        core.ContainsFullScreenElementChanged += (_, _) =>
        {
            _appWindow?.SetPresenter(core.ContainsFullScreenElement
                ? AppWindowPresenterKind.FullScreen
                : AppWindowPresenterKind.Default);
        };

        // Check for active local Vite/Express dev server (port 3000 from npm run dev or 5173 from vite)
        string? localDevUrl = null;
        // OPT-IN ONLY (debugger attached, or PLAJAH_DEV_SERVER=1). This probe used to run on every
        // launch, so an INSTALLED app silently loaded the unbundled Vite dev build whenever any dev
        // server was up on :3000 — slow to boot, heavy, mid-edit code: the "freezes after open" report.
        if (string.IsNullOrEmpty(_pendingActivationJson) && UseDevServer())
        {
            // Probe dev server if not launched directly with a media file to connect to local development server
            try
            {
                using var cts = new System.Threading.CancellationTokenSource(300);
                var ports = new[] { 3000, 5173 };
                var tasks = ports.Select(async port =>
                {
                    try
                    {
                        using var http = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromMilliseconds(300) };
                        var devResp = await http.GetAsync($"http://localhost:{port}", cts.Token);
                        if (devResp.IsSuccessStatusCode) return $"http://localhost:{port}";
                    }
                    catch { }
                    return null;
                }).ToArray();
                var results = await System.Threading.Tasks.Task.WhenAll(tasks);
                localDevUrl = results.FirstOrDefault(r => r != null);
            }
            catch { }
        }

        // New package version → drop the previous build's service worker and caches. The web layer is a
        // PWA; its Workbox precache otherwise keeps serving the OLD bundle after an MSIX upgrade.
        try
        {
            var v = Windows.ApplicationModel.Package.Current.Id.Version;
            var ver = $"{v.Major}.{v.Minor}.{v.Build}.{v.Revision}";
            Title = $"Plajah {ver}";
            var settings = Windows.Storage.ApplicationData.Current.LocalSettings.Values;
            if (!(settings["webCacheVersion"] is string last) || last != ver)
            {
                await core.Profile.ClearBrowsingDataAsync(
                    CoreWebView2BrowsingDataKinds.ServiceWorkers |
                    CoreWebView2BrowsingDataKinds.CacheStorage |
                    CoreWebView2BrowsingDataKinds.DiskCache);
                settings["webCacheVersion"] = ver;
            }
        }
        catch { /* unpackaged / older runtime: nothing to clear */ }

        // Launch hint for the web layer, readable synchronously before React mounts
        // (see src/lib/launchTarget.ts): ?open=media boots the light local-media viewer shell
        // instead of the full platform; ?view=<slug> opens an experience tile's destination.
        var launchQuery = !string.IsNullOrEmpty(_pendingActivationJson)
            ? "?open=media"
            : !string.IsNullOrEmpty(_launchOrg)
                ? "?org=" + Uri.EscapeDataString(_launchOrg)
            : !string.IsNullOrEmpty(_launchExperience)
                ? "?view=" + Uri.EscapeDataString(_launchExperience)
                : "";
        _launchExperience = null;
        _launchOrg = null;

        if (localDevUrl != null)
        {
            core.Navigate(localDevUrl + "/" + launchQuery);
        }
        else
        {
            // Fast candidate build directory resolution
            string? chosenDir = null;
            var baseWwwroot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
            if (Directory.Exists(baseWwwroot) && File.Exists(Path.Combine(baseWwwroot, "index.html")))
            {
                chosenDir = baseWwwroot;
            }
            else
            {
                var repoDist = Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "dist");
                if (Directory.Exists(repoDist) && File.Exists(Path.Combine(repoDist, "index.html")))
                {
                    chosenDir = Path.GetFullPath(repoDist);
                }
                else
                {
                    var searchDir = new DirectoryInfo(AppContext.BaseDirectory);
                    for (int depth = 0; depth < 5 && searchDir != null; depth++)
                    {
                        var candidateDist = Path.Combine(searchDir.FullName, "dist");
                        if (Directory.Exists(candidateDist) && File.Exists(Path.Combine(candidateDist, "index.html")))
                        {
                            chosenDir = candidateDist;
                            break;
                        }
                        searchDir = searchDir.Parent;
                    }
                }
            }

            if (!string.IsNullOrEmpty(chosenDir))
            {
                core.SetVirtualHostNameToFolderMapping(
                    "plajah.com",
                    chosenDir,
                    CoreWebView2HostResourceAccessKind.Allow);
                _studioBridge.VirtualHostFolder = chosenDir;
                _localShellAvailable = true;
                // plajah.com is now a folder, so /api calls have to go through the relay host (see ApiRelay).
                await core.AddScriptToExecuteOnDocumentCreatedAsync(ApiRelay.PageScript);
                core.Navigate("https://plajah.com/index.html" + launchQuery);
            }
            else
            {
                core.Navigate(AppUrl + "/" + launchQuery);
            }
        }

        core.NavigationCompleted += (_, args) =>
        {
            if (args.IsSuccess)
            {
                if (!string.IsNullOrEmpty(_pendingActivationJson))
                {
                    core.PostWebMessageAsString(_pendingActivationJson);
                    _pendingActivationJson = null;
                }
            }
            else
            {
                System.Diagnostics.Debug.WriteLine($"[WebView2] Navigation failed with error: {args.WebErrorStatus}");
                // A cancelled/superseded navigation is not a failure — NavigationStarting cancels every
                // bare "/" to rewrite it to /index.html, and each of those reports IsSuccess=false.
                // Re-navigating on those spun up a navigation storm that froze the window.
                if (args.WebErrorStatus is CoreWebView2WebErrorStatus.OperationCanceled
                    or CoreWebView2WebErrorStatus.ConnectionAborted)
                    return;
                // Genuine failure: one recovery attempt per 30s, never a loop.
                if ((DateTime.UtcNow - _lastNavRecovery).TotalSeconds < 30) return;
                _lastNavRecovery = DateTime.UtcNow;
                core.Navigate(_localShellAvailable ? "https://plajah.com/index.html" : AppUrl);
            }
        };

        // A crashed or hung page renderer used to leave a frozen/blank window until the user killed
        // the app. Reload it instead (bounded, so a page that crashes on load can't loop forever).
        core.ProcessFailed += (_, e) =>
        {
            CrashLog.Write("WebView2", new Exception($"ProcessFailed kind={e.ProcessFailedKind} reason={e.Reason} exit={e.ExitCode}"));
            if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited
                or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive
                or CoreWebView2ProcessFailedKind.FrameRenderProcessExited)
            {
                if ((DateTime.UtcNow - _lastRendererRecovery).TotalSeconds < 20) return;
                _lastRendererRecovery = DateTime.UtcNow;
                DispatcherQueue.TryEnqueue(() => { try { core.Reload(); } catch { } });
            }
        };

        // ── Display Hot-Plug Detection ──
        // Poll for display changes since DisplayAreaWatcher is not available in SDK 1.7.
        // Checks every 3 seconds and notifies the web frontend when displays change.
        try
        {
            int lastDisplayCount = DisplayArea.FindAll().Count;
            var displayPollTimer = DispatcherQueue.CreateTimer();
            displayPollTimer.Interval = TimeSpan.FromSeconds(3);
            displayPollTimer.Tick += (_, _) =>
            {
                try
                {
                    var currentDisplays = DisplayArea.FindAll();
                    if (currentDisplays.Count != lastDisplayCount)
                    {
                        lastDisplayCount = currentDisplays.Count;
                        try { core.PostWebMessageAsString("{\"type\":\"DISPLAY_CHANGE\",\"event\":\"changed\",\"count\":" + currentDisplays.Count + "}"); }
                        catch { }
                    }
                }
                catch { }
            };
            displayPollTimer.Start();
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[DisplayPoll] Failed to start display polling: {ex.Message}");
        }
    }

    private void AttachLocalMediaAndApiHandlers(CoreWebView2 core)
    {
        // High-performance local media streaming handler with Range seeking and CORS support
        try
        {
            core.AddWebResourceRequestedFilter("https://localmedia.plajah/*", CoreWebView2WebResourceContext.All);
            core.AddWebResourceRequestedFilter("http://localmedia.plajah/*", CoreWebView2WebResourceContext.All);
            core.AddWebResourceRequestedFilter("https://media.plajah.com/*", CoreWebView2WebResourceContext.All);
            core.AddWebResourceRequestedFilter("http://media.plajah.com/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (sender, args) =>
            {
                try
                {
                    var reqUri = new Uri(args.Request.Uri);
                    var host = reqUri.Host.ToLowerInvariant();
                    if (host == "localmedia.plajah" || host == "media.plajah.com")
                    {
                        if (args.Request.Method.Equals("OPTIONS", StringComparison.OrdinalIgnoreCase))
                        {
                            var preflight = core.Environment.CreateWebResourceResponse(
                                null,
                                204,
                                "No Content",
                                "Access-Control-Allow-Origin: *\r\n" +
                                "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n" +
                                "Access-Control-Allow-Headers: *\r\n" +
                                "Access-Control-Max-Age: 86400"
                            );
                            args.Response = preflight;
                            return;
                        }

                        // Live-input frames: the newest JPEG of a received NDI source.
                        if (reqUri.AbsolutePath.Equals("/__live", StringComparison.OrdinalIgnoreCase))
                        {
                            ServeLiveFrame(core, args, reqUri);
                            return;
                        }

                        // Shell thumbnails (Windows' own cached thumbnails for photos AND videos) so
                        // library grids show pictures at once instead of decoding full files.
                        if (reqUri.AbsolutePath.Equals("/__thumb", StringComparison.OrdinalIgnoreCase))
                        {
                            ServeShellThumbnail(core, args, reqUri);
                            return;
                        }

                        // Wide-format playback: convert MKV/AVI/WMV/HEVC/AC-3/WMA… to a cached MP4/M4A.
                        if (reqUri.AbsolutePath.Equals("/__playable", StringComparison.OrdinalIgnoreCase))
                        {
                            ServePlayableStatus(core, args, reqUri);
                            return;
                        }

                        // Plajah Files remote preview: stream FTP / WebDAV files where they live, and live
                        // HLS previews for formats the browser can't decode (MPEG-2, MXF, AVI…).
                        if (reqUri.AbsolutePath.Equals("/__remote", StringComparison.OrdinalIgnoreCase)
                            || reqUri.AbsolutePath.Equals("/__hls", StringComparison.OrdinalIgnoreCase)
                            || reqUri.AbsolutePath.Equals("/__remote_playable", StringComparison.OrdinalIgnoreCase))
                        {
                            ServeRemoteMedia(core, args, reqUri);
                            return;
                        }

                        // Off the UI thread: path checks, file opens and small-file reads all run on the
                        // thread pool, so a grid of hundreds of photos never stalls window drag or clicks.
                        ServeLocalMedia(core, args, reqUri);
                    }
                }
                catch (Exception ex)
                {
                    System.Diagnostics.Debug.WriteLine($"[WebResourceRequested] Error: {ex.Message}");
                }
            };
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[AddWebResourceRequestedFilter] Error: {ex.Message}");
        }

        // Server calls in local-shell mode. The page sends /api/* to the relay host (WebView2 raises no event for
        // plajah.com itself while it is mapped to a folder); forward them to the live server.
        try
        {
            core.AddWebResourceRequestedFilter(ApiRelay.Filter, CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (sender, args) =>
            {
                if (!_localShellAvailable) return;
                try
                {
                    var uri = ApiRelay.Target(new Uri(args.Request.Uri));
                    if (uri == null) return;
                    string? header(string name) => args.Request.Headers.Contains(name) ? args.Request.Headers.GetHeader(name) : null;
                    if (!ApiRelay.FromPlajahPage(header("Origin"), header("Referer")))
                    {
                        args.Response = core.Environment.CreateWebResourceResponse(null, 403, "Forbidden", "Cache-Control: no-store");
                        return;
                    }
                    if (args.Request.Method.Equals("OPTIONS", StringComparison.OrdinalIgnoreCase))
                    {
                        args.Response = core.Environment.CreateWebResourceResponse(
                            null, 204, "No Content", ApiRelay.PreflightHeaders(header("Access-Control-Request-Headers")));
                        return;
                    }
                    var deferral = args.GetDeferral();
                    _ = ProxyApiRequestAsync(core, args, uri, deferral);
                }
                catch (Exception ex)
                {
                    System.Diagnostics.Debug.WriteLine($"[ApiProxy] {ex.Message}");
                }
            };
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[ApiProxy filter] {ex.Message}");
        }
    }

    private async System.Threading.Tasks.Task ConfigureSecondaryOutputWebViewAsync(CoreWebView2 core)
    {
        AttachLocalMediaAndApiHandlers(core);
        try
        {
            core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "window.__PLAJAH_WINUI__ = true; window.__PLAJAH_PLATFORM__ = 'windows';" +
                _hwProfileScript +
                "(function() {" +
                "  try {" +
                "    if (window.opener && window.opener.__plajahMediaEngine) {" +
                "      window.__plajahMediaEngine = window.opener.__plajahMediaEngine;" +
                "      window.plajahMediaEngine = window.opener.__plajahMediaEngine;" +
                "    }" +
                "  } catch (e) {}" +
                "})();");
            if (_localShellAvailable) await core.AddScriptToExecuteOnDocumentCreatedAsync(ApiRelay.PageScript);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[OutputWebView] Script injection failed: {ex.Message}");
        }
    }

    private static bool IsAuthOrAppUri(Uri uri)
    {
        var host = uri.Host.ToLowerInvariant();
        return host == "plajah.com" || host.EndsWith(".plajah.com")
            || host == "app.plajah"
            || host == "localhost"
            // Firebase Auth & Google Identity
            || host.Contains("firebaseapp.com")
            || host.Contains("googleapis.com")
            || host.Contains("google.com")
            || host.Contains("gstatic.com")
            || host.Contains("googleusercontent.com")
            // Microsoft Identity (Azure AD, Live, MSA)
            || host.Contains("microsoft.com")
            || host.Contains("microsoftonline.com")
            || host.Contains("live.com")
            || host.Contains("msauth.net")
            || host.Contains("msftauth.net")
            // Other social login providers
            || host.Contains("twitter.com")
            || host.Contains("x.com")
            || host.Contains("facebook.com")
            || host.Contains("apple.com");
    }

    private static async System.Threading.Tasks.Task LaunchExternalUriAsync(Uri uri)
    {
        await Windows.System.Launcher.LaunchUriAsync(uri);
    }

    // ── Voca read-aloud: native Windows speech (WebView2 has no Web Speech recogniser) ──────────
    private SpeechBridgeService? _speech;
    private async System.Threading.Tasks.Task HandleSpeechMessageAsync(string type, JsonElement root)
    {
        try
        {
            // recogniser events arrive on background threads; WebView2 must be touched on the UI thread
            _speech ??= new SpeechBridgeService(json => DispatcherQueue.TryEnqueue(() =>
            {
                try { Web.CoreWebView2?.PostWebMessageAsString(json); } catch { }
            }));
            switch (type)
            {
                case "SPEECH_START":
                    var lang = root.TryGetProperty("lang", out var lv) ? lv.GetString() : "en-US";
                    var words = new List<string>();
                    if (root.TryGetProperty("words", out var wv) && wv.ValueKind == JsonValueKind.Array)
                        foreach (var w in wv.EnumerateArray()) { var sw = w.GetString(); if (!string.IsNullOrEmpty(sw)) words.Add(sw); }
                    var strict = root.TryGetProperty("strict", out var sv) && sv.ValueKind == JsonValueKind.True;
                    await _speech.StartAsync(lang, words, strict); break;
                case "SPEECH_STOP": await _speech.StopAsync(); break;
                case "SPEECH_SUSPEND": await _speech.SuspendAsync(); break;
                case "SPEECH_RESUME": await _speech.ResumeAsync(); break;
            }
        }
        catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[Speech] {ex.Message}"); }
    }

    private async void Web_WebMessageReceived(WebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var document = JsonDocument.Parse(ReadWebMessage(args));
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return;   // every message is { type, ... }
            var type = root.TryGetProperty("type", out var typeValue)
                ? typeValue.GetString()
                : null;

            // Stage Program → network outputs (30–60 messages a second; keep this first and cheap).
            if (type == "PROGRAM_OUT_FRAME") { _programOutHub?.OnFrame(root); return; }
            if (type == "PROGRAM_OUT_AUDIO") { _programOutHub?.OnAudio(root); return; }
            if (type == "STAGE_PRODUCTION_LOCK")
            {
                _stageProductionLocked = root.TryGetProperty("locked", out var lv) && lv.ValueKind == JsonValueKind.True;
                _stageOutputActive = root.TryGetProperty("outputActive", out var ov) && ov.ValueKind == JsonValueKind.True;
                UpdatePowerMode();
                return;
            }
            if (type == "LD_UDP_SEND") { LightingUdpSender.Send(root); return; }
            if (type is not null && type.StartsWith("FAB_MACHINE_", StringComparison.Ordinal)) { await Fab.HandleAsync(type, root); return; }
            // Plajah Files: files dragged in from Windows Explorer arrive as File objects; the page posts them
            // with postMessageWithAdditionalObjects so we can hand back their real paths (copy/upload from disk).
            if (type == "FILES_RESOLVE_DROP")
            {
                var dropReq = root.TryGetProperty("requestId", out var dr) ? dr.GetString() : null;
                var paths = new List<string>();
                try
                {
                    var extras = args.AdditionalObjects;
                    if (extras != null)
                        foreach (var o in extras)
                            if (o is Microsoft.Web.WebView2.Core.CoreWebView2File f && !string.IsNullOrEmpty(f.Path)) paths.Add(f.Path);
                }
                catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[ResolveDrop] {ex.Message}"); }
                PostBridgeResult("FILES_RESOLVE_DROP_RESULT", dropReq, new { success = true, paths });
                return;
            }
            if (type is not null && (type.StartsWith("FILES_", StringComparison.Ordinal) || type.StartsWith("CONNECTOR_", StringComparison.Ordinal) || type.StartsWith("SYNC_", StringComparison.Ordinal)))
            {
                if (await HandleUnifiedFileBridgeAsync(type, root)) return;
            }

            // Org home-screen icon: a desktop shortcut with the church's icon → plajah://org/<id> (OrgShortcuts.cs).
            if (type == "ORG_SHORTCUT_CREATE")
            {
                var r = OrgShortcuts.Create(
                    root.TryGetProperty("orgId", out var oid) ? oid.GetString() : null,
                    root.TryGetProperty("name", out var onm) ? onm.GetString() : null,
                    root.TryGetProperty("pngBase64", out var opng) ? opng.GetString() : null);
                PostBridgeResult("ORG_SHORTCUT_RESULT", null, new { success = r.ok, error = r.error, path = r.path });
                return;
            }

            if (type == "NATIVE_AUDIO_OPEN")
            {
                PostNativeMessage("NATIVE_AUDIO_OPEN_RESULT", NativeAudioBridge.Open());
                return;
            }

            if (type is "SPEECH_START" or "SPEECH_STOP" or "SPEECH_SUSPEND" or "SPEECH_RESUME")
            {
                await HandleSpeechMessageAsync(type, root);   // Voca read-aloud
                return;
            }

            if (type == "GET_LAUNCH_MEDIA")
            {
                // The light viewer shell (?open=media) pulls the activation file rather than relying
                // on the one-shot NavigationCompleted push, which can land before its listener exists.
                if (!string.IsNullOrEmpty(_launchMediaJson))
                    sender.CoreWebView2?.PostWebMessageAsString(_launchMediaJson);
                return;
            }

            if (type == "WINDOW_DRAG")
            {
                var hwnd = WindowNative.GetWindowHandle(this);
                ReleaseCapture();
                SendMessage(hwnd, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
            }
            else if (type == "WINDOW_WEB_CONTROLS")
            {
                _webHasWindowControls = root.TryGetProperty("visible", out var vis) && vis.ValueKind == JsonValueKind.True;
                ApplyWindowChrome();
            }
            else if (type == "WINDOW_MINIMIZE")
            {
                var hwnd = WindowNative.GetWindowHandle(this);
                if (_appWindow?.Presenter is OverlappedPresenter presenter)
                {
                    presenter.Minimize();
                }
                ShowWindow(hwnd, SW_MINIMIZE);
            }
            else if (type == "WINDOW_MAXIMIZE")
            {
                var hwnd = WindowNative.GetWindowHandle(this);
                if (_appWindow?.Presenter is OverlappedPresenter presenter)
                {
                    if (presenter.State == OverlappedPresenterState.Maximized)
                    {
                        presenter.Restore();
                        ShowWindow(hwnd, SW_RESTORE);
                    }
                    else
                    {
                        presenter.Maximize();
                        ShowWindow(hwnd, SW_MAXIMIZE);
                    }
                }
                else
                {
                    if (IsZoomed(hwnd))
                        ShowWindow(hwnd, SW_RESTORE);
                    else
                        ShowWindow(hwnd, SW_MAXIMIZE);
                }
            }
            else if (type == "WINDOW_RESTORE")
            {
                var hwnd = WindowNative.GetWindowHandle(this);
                if (_appWindow?.Presenter is OverlappedPresenter presenter)
                {
                    presenter.Restore();
                }
                ShowWindow(hwnd, SW_RESTORE);
            }
            else if (type == "WINDOW_CLOSE")
            {
                this.Close();
            }
            else if (type == "GET_WINDOW_STATE")
            {
                var hwnd = WindowNative.GetWindowHandle(this);
                bool isMax = (_appWindow?.Presenter is OverlappedPresenter op && op.State == OverlappedPresenterState.Maximized) || IsZoomed(hwnd);
                bool isMin = (_appWindow?.Presenter is OverlappedPresenter op2 && op2.State == OverlappedPresenterState.Minimized);
                PostNativeMessage("WINDOW_STATE", new { isMaximized = isMax, isMinimized = isMin });
            }
            else if (type == "HELLO_CHECK")
            {
                var status = await WindowsHelloService.CheckAsync();
                PostNativeMessage("WINDOWS_HELLO_STATUS", new
                {
                    supported = status.Supported,
                    available = status.Available,
                    reason = status.Reason,
                });
            }
            else if (type == "HELLO_VERIFY")
            {
                var message = root.TryGetProperty("message", out var messageValue)
                    ? messageValue.GetString() ?? string.Empty
                    : string.Empty;
                var result = await WindowsHelloService.VerifyAsync(message);
                PostNativeMessage("WINDOWS_HELLO_RESULT", new
                {
                    verified = result.Verified,
                    reason = result.Reason,
                });
            }
            else if (type == "ACCELERATION_CHECK")
            {
                PostNativeMessage("ACCELERATION_PROFILE", WindowsAccelerationService.Probe());
            }
            else if (type == "PLAYKIT_NATIVE_STATUS")
            {
                PostNativeMessage("PLAYKIT_NATIVE_STATUS_RESULT", _playkitNative.GetStatus());
            }
            else if (type == "PLAYKIT_NATIVE_LAUNCH")
            {
                var gameId = root.TryGetProperty("gameId", out var gEl) ? gEl.GetString() ?? "apex" : "apex";
                var packageDir = root.TryGetProperty("packageDir", out var pEl) ? pEl.GetString() ?? "" : "";
                var width = root.TryGetProperty("width", out var wEl) && wEl.TryGetInt32(out var wi) ? wi : 1920;
                var height = root.TryGetProperty("height", out var hEl) && hEl.TryGetInt32(out var hi) ? hi : 1080;
                var upscaler = root.TryGetProperty("upscaler", out var uEl) ? uEl.GetString() : null;
                var hwnd = WindowNative.GetWindowHandle(this);
                var launchResult = await _playkitNative.LaunchAsync(gameId, packageDir, hwnd, width, height, upscaler);
                PostNativeMessage("PLAYKIT_NATIVE_LAUNCH_RESULT", launchResult);
            }
            else if (type == "PLAYKIT_NATIVE_RESIZE")
            {
                var width = root.TryGetProperty("width", out var wEl) && wEl.TryGetInt32(out var wi) ? wi : 1920;
                var height = root.TryGetProperty("height", out var hEl) && hEl.TryGetInt32(out var hi) ? hi : 1080;
                _playkitNative.ResizeViewport(width, height);
            }
            else if (type == "PLAYKIT_NATIVE_OP")
            {
                if (root.TryGetProperty("op", out var opEl))
                {
                    _playkitNative.SendControlMessage("applyLiveOp", opEl);
                }
            }
            else if (type == "PLAYKIT_NATIVE_SCENE_SYNC")
            {
                if (root.TryGetProperty("packetBase64", out var b64El))
                {
                    var b64 = b64El.GetString();
                    if (!string.IsNullOrEmpty(b64))
                    {
                        try
                        {
                            var bytes = Convert.FromBase64String(b64);
                            _playkitNative.PushSceneSyncPacket(bytes);
                        }
                        catch { /* ignore malformed base64 */ }
                    }
                }
            }
            else if (type == "PLAYKIT_NATIVE_STOP")
            {
                _playkitNative.Stop();
                PostNativeMessage("PLAYKIT_NATIVE_STOP_RESULT", new { ok = true });
            }
            else if (type == "AI_PROFILE_CHECK")
            {
                PostNativeMessage("AI_HARDWARE_PROFILE", PlajahAiNativeService.GetHardwareProfile());
            }
            else if (type == "STEM_SEPARATION_REQUEST")
            {
                var audioPath = root.TryGetProperty("audioPath", out var ap) ? ap.GetString() ?? string.Empty : string.Empty;
                var res = await PlajahAiNativeService.SeparateStemsAsync(audioPath, p =>
                {
                    PostNativeMessage("STEM_SEPARATION_PROGRESS", new { progress = p });
                });
                PostNativeMessage("STEM_SEPARATION_RESULT", res);
            }
            else if (type == "LOCAL_LLM_REQUEST")
            {
                // Real on-device inference (NativeLlmService). Accepts either `messages` or the older
                // prompt/systemPrompt pair; answers carry the caller's requestId so concurrent callers
                // (Aria, the composer council) never read each other's replies.
                var requestId = root.TryGetProperty("requestId", out var rid) ? rid.GetString() ?? string.Empty : string.Empty;
                var messages = new List<NativeLlmService.ChatMessage>();
                if (root.TryGetProperty("messages", out var msgs) && msgs.ValueKind == System.Text.Json.JsonValueKind.Array)
                {
                    foreach (var m in msgs.EnumerateArray())
                    {
                        var role = m.TryGetProperty("role", out var r) ? r.GetString() ?? "user" : "user";
                        var content = m.TryGetProperty("content", out var c) ? c.GetString() ?? string.Empty : string.Empty;
                        messages.Add(new NativeLlmService.ChatMessage(role, content));
                    }
                }
                else
                {
                    var sys = root.TryGetProperty("systemPrompt", out var s) ? s.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(sys)) messages.Add(new NativeLlmService.ChatMessage("system", sys));
                    messages.Add(new NativeLlmService.ChatMessage("user", root.TryGetProperty("prompt", out var p) ? p.GetString() ?? string.Empty : string.Empty));
                }
                var model = root.TryGetProperty("model", out var mk) ? mk.GetString() : null;
                var maxTokens = root.TryGetProperty("maxTokens", out var mt) && mt.TryGetInt32(out var mti) ? mti : 512;
                var temperature = root.TryGetProperty("temperature", out var tp) && tp.TryGetSingle(out var tps) ? tps : 0.7f;
                using var cts = new System.Threading.CancellationTokenSource();
                if (requestId.Length > 0) NativeLlmService.Inflight[requestId] = cts;
                try
                {
                    var res = await NativeLlmService.GenerateAsync(messages, model, maxTokens, temperature, cts.Token);
                    PostNativeMessage("LOCAL_LLM_RESULT", new
                    {
                        requestId, success = res.success, text = res.text, model = res.model, backend = res.backend,
                        tokensUsed = res.tokens, seconds = res.seconds, error = res.error,
                    });
                }
                finally
                {
                    if (requestId.Length > 0) NativeLlmService.Inflight.TryRemove(requestId, out _);
                }
            }
            else if (type == "LOCAL_LLM_CANCEL")
            {
                var requestId = root.TryGetProperty("requestId", out var rid) ? rid.GetString() ?? string.Empty : string.Empty;
                if (NativeLlmService.Inflight.TryGetValue(requestId, out var cts)) cts.Cancel();
            }
            else if (type == "LOCAL_LLM_LOOK")
            {
                // One picture (base64) and a question for the vision model; Argilla names parts this way.
                var requestId = root.TryGetProperty("requestId", out var rid) ? rid.GetString() ?? string.Empty : string.Empty;
                byte[] image;
                try { image = Convert.FromBase64String(root.GetProperty("image").GetString() ?? string.Empty); }
                catch { PostNativeMessage("LOCAL_LLM_LOOK_RESULT", new { requestId, success = false, error = "The picture didn't arrive" }); return; }
                var prompt = root.TryGetProperty("prompt", out var p) ? p.GetString() ?? string.Empty : string.Empty;
                var prefill = root.TryGetProperty("prefill", out var pf) ? pf.GetString() ?? string.Empty : string.Empty;
                var maxTokens = root.TryGetProperty("maxTokens", out var mt) && mt.TryGetInt32(out var mti) ? mti : 900;
                var unloadAfter = root.TryGetProperty("unloadAfter", out var ua) && ua.ValueKind == System.Text.Json.JsonValueKind.True;
                using var cts = new System.Threading.CancellationTokenSource();
                if (requestId.Length > 0) NativeLlmService.Inflight[requestId] = cts;
                try
                {
                    var res = await NativeLlmService.LookAsync(image, prompt, prefill, maxTokens, unloadAfter, cts.Token);
                    PostNativeMessage("LOCAL_LLM_LOOK_RESULT", new
                    {
                        requestId, success = res.success, text = res.text, model = res.model, backend = res.backend,
                        seconds = res.seconds, loadSeconds = res.loadSeconds, error = res.error,
                    });
                }
                finally
                {
                    if (requestId.Length > 0) NativeLlmService.Inflight.TryRemove(requestId, out _);
                }
            }
            else if (type == "LOCAL_LLM_STATUS")
            {
                PostNativeMessage("LOCAL_LLM_STATUS_RESULT", NativeLlmService.Status());
            }
            else if (type == "TELA3D_ENSURE")
            {
                PostNativeMessage("TELA3D_ENSURE_RESULT", await Tela3dRuntimeService.EnsureAsync());
            }
            else if (type == "TELA3D_RELEASE")
            {
                var exitFlag = root.TryGetProperty("exit", out var exVal) && exVal.ValueKind == System.Text.Json.JsonValueKind.True;
                PostNativeMessage("TELA3D_RELEASE_RESULT", await Tela3dRuntimeService.ReleaseSlotAsync(exitFlag));
            }
            else if (type == "CHARACTER_RIGGER_ENSURE")
            {
                var npuTask = ArgillaNpuService.EnsureAsync();
                var t3dTask = Tela3dRuntimeService.EnsureAsync();
                await System.Threading.Tasks.Task.WhenAll(npuTask, t3dTask);
                var planJson = await Tela3dRuntimeService.CharacterPlanJsonAsync();
                PostNativeMessage("CHARACTER_RIGGER_ENSURE_RESULT", new
                {
                    openVino = npuTask.Result,
                    tela3d = t3dTask.Result,
                    characterPlanJson = planJson,
                });
            }
            else if (type == "CAD_DWG_TO_DXF")
            {
                var dwgId = root.TryGetProperty("id", out var dwgIdValue) ? dwgIdValue.GetString() ?? "" : "";
                var data = root.TryGetProperty("data", out var dwgData) ? dwgData.GetString() ?? "" : "";
                var converted = await System.Threading.Tasks.Task.Run(() => CadDwgService.ConvertToDxf(Convert.FromBase64String(data)));
                PostNativeMessage("CAD_DWG_TO_DXF_RESULT", new { id = dwgId, success = converted.Success, dxf = converted.Dxf is null ? null : Convert.ToBase64String(converted.Dxf), version = converted.Version, notes = converted.Notes, error = converted.Error });
            }
            else if (type == "ARGILLA_NPU_ENSURE")
            {
                PostNativeMessage("ARGILLA_NPU_ENSURE_RESULT", await ArgillaNpuService.EnsureAsync());
            }
            else if (type == "ARGILLA_NPU_INSTALL")
            {
                PostNativeMessage("ARGILLA_NPU_INSTALL_RESULT", await ArgillaNpuService.InstallAsync((label, fraction) =>
                    PostNativeMessage("ARGILLA_NPU_INSTALL_PROGRESS", new { label, fraction })));
            }
            else if (type == "LOCAL_LLM_DOWNLOAD")
            {
                var key = root.TryGetProperty("key", out var k) ? k.GetString() ?? string.Empty : string.Empty;
                var (ok, path, error) = await NativeLlmService.DownloadAsync(key, (done, total) =>
                    PostNativeMessage("LOCAL_LLM_DOWNLOAD_PROGRESS", new { key, done, total }), System.Threading.CancellationToken.None);
                PostNativeMessage("LOCAL_LLM_DOWNLOAD_RESULT", new { key, success = ok, path, error });
            }
            else if (type == "VST_LIST_DIRECTORIES")
            {
                PostNativeMessage("VST_DIRECTORIES", new { directories = WindowsVstService.GetDirectories() });
            }
            else if (type == "VST_ADD_DIRECTORY")
            {
                var path = root.GetProperty("path").GetString() ?? string.Empty;
                PostNativeMessage("VST_DIRECTORIES", new { directories = WindowsVstService.AddDirectory(path) });
            }
            else if (type == "VST_REMOVE_DIRECTORY")
            {
                var path = root.GetProperty("path").GetString() ?? string.Empty;
                PostNativeMessage("VST_DIRECTORIES", new { directories = WindowsVstService.RemoveDirectory(path) });
            }
            else if (type == "VST_SCAN")
            {
                PostNativeMessage("VST_SCAN_RESULT", new { plugins = WindowsVstService.Scan() });
            }
            else if (type is not null && type.StartsWith("PS_PLUGIN_", StringComparison.Ordinal))
            {
                await WindowsPhotoshopPluginService.HandleMessageAsync(type, root, PostNativeMessage, async () =>
                {
                    var picker = new Windows.Storage.Pickers.FolderPicker();
                    InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
                    picker.FileTypeFilter.Add("*");
                    return (await picker.PickSingleFolderAsync())?.Path;
                });
            }
            else if (type == "AUDIO_DEVICE_LIST")
            {
                PostNativeMessage("AUDIO_DEVICE_LIST_RESULT", new { devices = PlajahAiNativeService.GetAudioDevices() });
            }
            else if (type == "AUDIO_DEVICE_SELECT")
            {
                var deviceId = root.TryGetProperty("deviceId", out var did) ? did.GetString() ?? string.Empty : string.Empty;
                var driverType = root.TryGetProperty("driverType", out var dt) ? dt.GetString() ?? "WASAPI_EXCLUSIVE" : "WASAPI_EXCLUSIVE";
                PostNativeMessage("AUDIO_DEVICE_SELECT_RESULT", new { success = true, deviceId, driverType });
            }
            // ── Chora multitrack capture (ASIO) ─────────────────────────────
            else if (type == "ASIO_DRIVERS")
            {
                PostNativeMessage("ASIO_DRIVERS_RESULT", new { drivers = AsioMultitrackRecorder.DriverNames() });
            }
            else if (type == "ASIO_PROBE")
            {
                var driver = root.TryGetProperty("driver", out var dv) ? dv.GetString() ?? "" : "";
                // The open driver can't be probed again mid-capture; answer from the request instead.
                var probe = _asioRec.IsRunning
                    ? new AsioMultitrackRecorder.DriverProbe(driver, false, "A capture is running", 0, 0, Array.Empty<string>(), Array.Empty<int>())
                    : AsioMultitrackRecorder.Probe(driver);
                // camelCase like every other reply — the web side matches on `driver`.
                PostNativeMessage("ASIO_PROBE_RESULT", new
                {
                    driver = probe.Driver, ok = probe.Ok, error = probe.Error, inputs = probe.Inputs, outputs = probe.Outputs,
                    inputNames = probe.InputNames, sampleRates = probe.SampleRates,
                });
            }
            else if (type == "ASIO_REC_START")
            {
                var driver = root.TryGetProperty("driver", out var dv) ? dv.GetString() ?? "" : "";
                var takeId = root.TryGetProperty("takeId", out var tk) ? tk.GetString() ?? "" : "";
                int rate = root.TryGetProperty("sampleRate", out var sr) ? sr.GetInt32() : 48000;
                bool write = !root.TryGetProperty("write", out var wr) || wr.GetBoolean();
                int[] inputs = root.TryGetProperty("inputs", out var ins) ? ins.EnumerateArray().Select(x => x.GetInt32()).ToArray() : Array.Empty<int>();
                try
                {
                    if (_asioRec.IsRunning) _asioRec.Stop();   // a meter-only session yields to a take
                    var safeId = string.Concat(takeId.Where(char.IsLetterOrDigit));
                    if (safeId.Length == 0) safeId = Guid.NewGuid().ToString("N")[..12];
                    var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah", "Recordings", safeId);
                    _asioRec.Start(driver, inputs, rate, takeId, dir, write);
                    EnsureAsioLevelTimer();
                    PostNativeMessage("ASIO_REC_START_RESULT", new { ok = true, takeId, startedAtMs = new DateTimeOffset(_asioRec.StartedAtUtc).ToUnixTimeMilliseconds(), inputs = _asioRec.Inputs });
                }
                catch (Exception ex)
                {
                    PostNativeMessage("ASIO_REC_START_RESULT", new { ok = false, takeId, error = ex.Message });
                }
            }
            else if (type == "ASIO_REC_STOP")
            {
                // A stop names its take, so a late meter-stop can never end someone's recording.
                var want = root.TryGetProperty("takeId", out var wt) ? wt.GetString() : null;
                var r = want != null && (!_asioRec.IsRunning || _asioRec.TakeId != want)
                    ? new AsioMultitrackRecorder.TakeResult(want, 0, 0, Array.Empty<AsioMultitrackRecorder.TakeFile>(), 0, Array.Empty<int>(), "Not running")
                    : _asioRec.Stop();
                PostNativeMessage("ASIO_REC_STOP_RESULT", new
                {
                    ok = r.Error is null || r.Files.Length > 0,
                    takeId = r.TakeId,
                    sampleRate = r.SampleRate,
                    durationSec = r.DurationSec,
                    droppedFrames = r.DroppedFrames,
                    clippedInputs = r.ClippedInputs,
                    error = r.Error,
                    firstBufferMs = r.FirstBufferUnixMs,
                    bufferFrames = r.BufferFrames,
                    inputLatencyFrames = r.InputLatencyFrames,
                    files = r.Files.Select(f => new
                    {
                        input = f.Input,
                        path = f.Path,
                        frames = f.Frames,
                        url = $"https://localmedia.plajah/{Uri.EscapeDataString(Path.GetFileName(f.Path))}?path={Uri.EscapeDataString(f.Path)}",
                    }).ToArray(),
                });
            }
            else if (type == "PICK_FOLDER")
            {
                try
                {
                    var folderPicker = new Windows.Storage.Pickers.FolderPicker();
                    var hwnd = WindowNative.GetWindowHandle(this);
                    InitializeWithWindow.Initialize(folderPicker, hwnd);
                    folderPicker.FileTypeFilter.Add("*");
                    var folder = await folderPicker.PickSingleFolderAsync();
                    if (folder is null)
                    {
                        PostNativeMessage("PICK_FOLDER_RESULT", new { cancelled = true });
                        return;
                    }

                    var mediaExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mpg", ".mpeg",
                        ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aiff", ".aif",
                        ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".heic", ".tif", ".tiff", ".svg"
                    };

                    var fileList = new List<object>();
                    // Off the UI thread: a recursive scan of a big folder (Pictures, a drive root) used
                    // to run inline and freeze the window until it finished.
                    await System.Threading.Tasks.Task.Run(() =>
                    {
                    using var eco = PowerQos.EcoThread();   // bulk I/O scan → efficiency cores
                    try
                    {
                        var dirInfo = new DirectoryInfo(folder.Path);
                        foreach (var fi in dirInfo.EnumerateFiles("*", SafeRecursiveScan))
                        {
                            if (fileList.Count >= MaxScannedFiles) break;
                            if (mediaExtensions.Contains(fi.Extension))
                            {
                                var relPath = Path.GetRelativePath(folder.Path, fi.FullName).Replace('\\', '/');
                                fileList.Add(new
                                {
                                    name = fi.Name,
                                    relativePath = relPath,
                                    fullPath = fi.FullName,
                                    size = fi.Length,
                                    lastModified = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                                    url = $"https://localmedia.plajah/{Uri.EscapeDataString(relPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(fi.FullName)}"
                                });
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        System.Diagnostics.Debug.WriteLine($"Error scanning folder: {ex.Message}");
                    }
                    });

                    PostNativeMessage("PICK_FOLDER_RESULT", new
                    {
                        cancelled = false,
                        folderPath = folder.Path,
                        folderName = folder.Name,
                        files = fileList
                    });
                }
                catch (Exception ex)
                {
                    PostNativeMessage("PICK_FOLDER_RESULT", new { cancelled = true, error = ex.Message });
                }
            }
            else if (type == "PICK_FILE")
            {
                try
                {
                    var filePicker = new Windows.Storage.Pickers.FileOpenPicker();
                    var hwnd = WindowNative.GetWindowHandle(this);
                    InitializeWithWindow.Initialize(filePicker, hwnd);
                    filePicker.FileTypeFilter.Add("*");
                    var file = await filePicker.PickSingleFileAsync();
                    if (file is null)
                    {
                        PostNativeMessage("PICK_FILE_RESULT", new { cancelled = true });
                        return;
                    }

                    var dirPath = Path.GetDirectoryName(file.Path);
                    var fi = new FileInfo(file.Path);
                    PostNativeMessage("PICK_FILE_RESULT", new
                    {
                        cancelled = false,
                        name = file.Name,
                        fullPath = file.Path,
                        folderPath = dirPath ?? string.Empty,
                        size = fi.Exists ? fi.Length : 0,
                        lastModified = fi.Exists ? new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds() : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                        url = $"https://localmedia.plajah/{Uri.EscapeDataString(file.Name)}?path={Uri.EscapeDataString(file.Path)}"
                    });
                }
                catch (Exception ex)
                {
                    PostNativeMessage("PICK_FILE_RESULT", new { cancelled = true, error = ex.Message });
                }
            }
            else if (type == "READ_FILE_BYTES")
            {
                var path = root.TryGetProperty("path", out var pVal) ? pVal.GetString() : null;
                // Read, base64 and JSON all happen on the thread pool: a 40 MB photo used to stall the window.
                _ = System.Threading.Tasks.Task.Run(async () =>
                {
                    object result;
                    try
                    {
                        if (!string.IsNullOrEmpty(path) && File.Exists(path) && new FileInfo(path).Length > 64L * 1024 * 1024)
                        {
                            // Base64 of a multi-GB video through PostWebMessage would exhaust memory and hang
                            // both processes. Large media must stream via https://localmedia.plajah instead.
                            result = new { success = false, path, error = "File too large to read into memory (>64 MB); stream it via its localmedia URL" };
                        }
                        else if (!string.IsNullOrEmpty(path) && File.Exists(path))
                        {
                            var bytes = await File.ReadAllBytesAsync(path).ConfigureAwait(false);
                            result = new { success = true, path, base64 = Convert.ToBase64String(bytes) };
                        }
                        else
                        {
                            result = new { success = false, path, error = "File not found" };
                        }
                    }
                    catch (Exception readEx) { result = new { success = false, path, error = readEx.Message }; }
                    PostNativeMessageOffThread("READ_FILE_BYTES_RESULT", result);
                });
            }
            else if (type == "STUDIO_DISPLAYS_QUERY")
            {
                PostNativeMessage("STUDIO_DISPLAYS_RESULT", new { displays = _studioBridge.GetConnectedDisplays() });
            }
            else if (type == "STUDIO_CLEAN_FEED_OPEN")
            {
                var displayIndex = root.TryGetProperty("displayIndex", out var di) && di.TryGetInt32(out var idx) ? idx : -1;
                var feedUrl = root.TryGetProperty("feedUrl", out var fu) ? fu.GetString() ?? string.Empty : string.Empty;
                var title = root.TryGetProperty("title", out var t) ? t.GetString() ?? "Ambo Audience Clean Feed" : "Ambo Audience Clean Feed";
                var targetWidth = root.TryGetProperty("width", out var tw) && tw.TryGetInt32(out var twVal) ? twVal : 0;
                var targetHeight = root.TryGetProperty("height", out var th) && th.TryGetInt32(out var thVal) ? thVal : 0;
                var ok = _studioBridge.OpenCleanFeed(displayIndex, feedUrl, title, targetWidth, targetHeight);
                PostNativeMessage("STUDIO_CLEAN_FEED_STATUS", new { active = ok, displayIndex, width = targetWidth, height = targetHeight });
            }
            else if (type == "STUDIO_CLEAN_FEED_CLOSE")
            {
                _studioBridge.CloseCleanFeed();
                PostNativeMessage("STUDIO_CLEAN_FEED_STATUS", new { active = false });
            }
            // ── Multi-Output Native Window System ────────────────────────────
            else if (type == "OPEN_OUTPUT_WINDOW")
            {
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                var displayIndex = root.TryGetProperty("displayIndex", out var di) && di.TryGetInt32(out var idx) ? idx : -1;
                var feedHtml = root.TryGetProperty("feedUrl", out var fu2) && !string.IsNullOrEmpty(fu2.GetString())
                    ? fu2.GetString()!
                    : root.TryGetProperty("feedHtml", out var fh) ? fh.GetString() ?? "" : "";
                var title = root.TryGetProperty("title", out var t) ? t.GetString() ?? "Ambo Output" : "Ambo Output";
                var targetWidth = root.TryGetProperty("width", out var tw) && tw.TryGetInt32(out var twVal) ? twVal : 0;
                var targetHeight = root.TryGetProperty("height", out var th) && th.TryGetInt32(out var thVal) ? thVal : 0;
                var ok = _studioBridge.OpenOutputWindow(outputId, displayIndex, feedHtml, title, targetWidth, targetHeight);
                UpdatePowerMode();
                PostNativeMessage("OUTPUT_WINDOW_STATUS", new { outputId, active = ok, displayIndex });
            }
            else if (type == "CLOSE_OUTPUT_WINDOW")
            {
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                _studioBridge.CloseOutputWindow(outputId);
                UpdatePowerMode();
                PostNativeMessage("OUTPUT_WINDOW_STATUS", new { outputId, active = false });
            }
            else if (type == "CLOSE_ALL_OUTPUTS")
            {
                _studioBridge.CloseAllOutputWindows();
                UpdatePowerMode();
                PostNativeMessage("OUTPUT_WINDOW_STATUS", new { all = true, active = false });
            }
            else if (type == "LIST_OUTPUT_WINDOWS")
            {
                var openIds = _studioBridge.GetOpenOutputIds();
                PostNativeMessage("OUTPUT_WINDOWS_LIST", new {
                    outputs = openIds,
                    count = openIds.Count,
                    compositorRunning = _studioBridge.IsCompositorRunning
                });
            }
            // ── GPU Compositor (Rust) Commands ───────────────────────────────
            else if (type == "COMPOSITOR_OPEN_OUTPUT")
            {
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                var displayIndex = root.TryGetProperty("displayIndex", out var di) && di.TryGetInt32(out var idx) ? idx : 0;
                var targetWidth = root.TryGetProperty("width", out var tw) && tw.TryGetInt32(out var twVal) ? twVal : 1920;
                var targetHeight = root.TryGetProperty("height", out var th) && th.TryGetInt32(out var thVal) ? thVal : 1080;
                await _studioBridge.SendToCompositorAsync(new {
                    type = "OPEN_OUTPUT",
                    outputId, displayIndex, width = targetWidth, height = targetHeight
                });
                PostNativeMessage("COMPOSITOR_STATUS", new { outputId, active = true, engine = "gpu" });
            }
            else if (type == "COMPOSITOR_CLOSE_OUTPUT")
            {
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                await _studioBridge.SendToCompositorAsync(new {
                    type = "CLOSE_OUTPUT", outputId
                });
                PostNativeMessage("COMPOSITOR_STATUS", new { outputId, active = false });
            }
            else if (type == "COMPOSITOR_UPDATE_STACK")
            {
                // Forward the entire stack payload to the Rust compositor
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                var layersJson = root.TryGetProperty("layers", out var lj) ? lj.ToString() : "[]";
                await _studioBridge.SendToCompositorAsync(new {
                    type = "UPDATE_STACK", outputId, layers = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(layersJson)
                });
            }
            else if (type == "COMPOSITOR_IDENTIFY")
            {
                var outputId = root.TryGetProperty("outputId", out var oid) ? oid.GetString() ?? "" : "";
                var name = root.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
                var duration = root.TryGetProperty("duration", out var d) && d.TryGetInt32(out var dVal) ? dVal : 3000;
                await _studioBridge.SendToCompositorAsync(new {
                    type = "IDENTIFY_DISPLAY", outputId, name, duration
                });
            }
            else if (type == "COMPOSITOR_SHUTDOWN")
            {
                _studioBridge.ShutdownCompositor();
                PostNativeMessage("COMPOSITOR_STATUS", new { active = false, shutdown = true });
            }
            else if (type == "NDI_SCAN_REQUEST")
            {
                var streams = await _studioBridge.DiscoverNdiSourcesAsync(1500);
                PostNativeMessage("NDI_SCAN_RESULT", new { streams });
            }
            else if (type == "NDI_QUERY_STATUS")
            {
                var ndiInfo = _studioBridge.DiscoverNdi();
                PostNativeMessage("NDI_STATUS_RESULT", ndiInfo);
            }
            else if (type == "STUDIO_TASKBAR_PROGRESS")
            {
                var progress = root.TryGetProperty("progress", out var pr) && pr.TryGetDouble(out var pVal) ? pVal : 0.0;
                var state = root.TryGetProperty("state", out var st) ? st.GetString() ?? "normal" : "normal";
                _studioBridge.SetExportProgress(progress, state);
            }
            else if (type == "STUDIO_EXTRACT_THUMBNAILS")
            {
                var paths = new List<string>();
                if (root.TryGetProperty("paths", out var pArr) && pArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var elem in pArr.EnumerateArray())
                    {
                        var s = elem.GetString();
                        if (!string.IsNullOrEmpty(s)) paths.Add(s);
                    }
                }
                var targetSize = root.TryGetProperty("targetSize", out var ts) && ts.TryGetUInt32(out var sz) ? sz : 320u;
                var res = await _studioBridge.ExtractBatchThumbnailsAsync(paths, targetSize);
                PostNativeMessage("STUDIO_EXTRACT_THUMBNAILS_RESULT", new { thumbnails = res });
            }
            else if (type == "STUDIO_DISPATCH_JOG")
            {
                var delta = root.TryGetProperty("delta", out var d) && d.TryGetInt32(out var dv) ? dv : 0;
                var isShuttle = root.TryGetProperty("isShuttle", out var s) && s.GetBoolean();
                var action = root.TryGetProperty("action", out var a) ? a.GetString() : null;
                _studioBridge.DispatchJogWheel(delta, isShuttle, action);
            }
            else if (type == "MEDIA_ENGINE_INVOKE")
            {
                var reqId = root.TryGetProperty("requestId", out var ri) ? ri.GetString() ?? "" : "";
                var cmd = root.TryGetProperty("cmd", out var c) ? c.GetString() ?? "" : "";
                var argsObj = root.TryGetProperty("args", out var ao) ? ao : default;

                object? result = null;

                if (cmd == "capabilities")
                {
                    result = new
                    {
                        host = "winui",
                        platform = "windows",
                        hardwareGenlock = true,
                        ndi = true,
                        omt = true,
                        srt = true,
                        avb = true,
                        brawDecode = BrawRuntime.Available,
                        webgpu = true,
                        nativeOmt = true,
                        nativeSrt = FfmpegLocator.SrtAvailable,
                        programOut = new { ndi = true, omt = true, srt = FfmpegLocator.SrtAvailable },
                        nativeAvb = true,
                        sources = new Dictionary<string, bool>
                        {
                            ["decklink"] = true,
                            ["ndi"] = true,
                            ["omt"] = true,
                            ["srt"] = true,
                            ["avb"] = true,
                            ["rtmp"] = true,
                            ["webrtc"] = true,
                            ["uvc"] = true,
                            ["file"] = true,
                            ["braw"] = BrawRuntime.Available,
                            ["ambo"] = true,
                            ["switcher"] = true
                        },
                        cameraControl = true,
                        mainconceptMpeg2 = true
                    };
                }
                else if (cmd.StartsWith("crossover_"))
                {
                    string Str(string name) => argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                    switch (cmd)
                    {
                        case "crossover_status": result = Crossover.Status(); break;
                        case "crossover_install_engine": result = await Crossover.InstallEngineAsync(); break;
                        case "crossover_probe": result = await Crossover.ProbeAsync(Str("path")); break;
                        case "crossover_cancel": result = Crossover.Cancel(Str("jobId")); break;
                        case "crossover_convert":
                        {
                            var jobArgs = argsObj.TryGetProperty("args", out var ja) ? CrossoverNativeService.ArgsFrom(ja) : new List<string>();
                            var dur = argsObj.TryGetProperty("durationSec", out var de) && de.TryGetDouble(out var dv2) ? dv2 : 0;
                            var prev = argsObj.TryGetProperty("preview", out var pe) && pe.ValueKind == JsonValueKind.True;
                            result = await Crossover.ConvertAsync(Str("jobId"), jobArgs, Str("outputPath"), dur, prev);
                            break;
                        }
                        case "crossover_unique_path": result = new { path = CrossoverNativeService.UniquePath(Str("path")) }; break;
                        case "crossover_temp_path": result = new { path = CrossoverNativeService.TempPath(Str("name")) }; break;
                        case "crossover_append_base64":
                            try
                            {
                                await using var appendTo = new FileStream(Str("path"), FileMode.Append, FileAccess.Write);
                                await appendTo.WriteAsync(System.Convert.FromBase64String(Str("data")));
                                result = new { success = true };
                            }
                            catch (Exception appendEx) { result = new { success = false, error = appendEx.Message }; }
                            break;
                        case "crossover_write_text": result = CrossoverNativeService.WriteText(Str("path"), Str("text")); break;
                        case "crossover_read_text":
                        {
                            var rp = Str("path");
                            result = File.Exists(rp) && new FileInfo(rp).Length < 256L * 1024 * 1024
                                ? new { success = true, text = (string?)await File.ReadAllTextAsync(rp) }
                                : new { success = false, text = (string?)null };
                            break;
                        }
                        case "crossover_pick_files":
                        {
                            var picker = new Windows.Storage.Pickers.FileOpenPicker();
                            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
                            picker.FileTypeFilter.Add("*");
                            var picked = await picker.PickMultipleFilesAsync();
                            result = new { files = picked.Select(f => { var fi = new FileInfo(f.Path); return new { name = f.Name, path = f.Path, size = fi.Exists ? fi.Length : 0 }; }).ToList() };
                            break;
                        }
                        case "crossover_pick_folder":
                        {
                            var picker = new Windows.Storage.Pickers.FolderPicker();
                            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(this));
                            picker.FileTypeFilter.Add("*");
                            var folder = await picker.PickSingleFolderAsync();
                            result = new { path = folder?.Path };
                            break;
                        }
                        case "crossover_get_braw":
                            await LaunchExternalUriAsync(new Uri("https://www.blackmagicdesign.com/developer/products/braw/sdk-and-software"));
                            result = new { success = true };
                            break;
                        case "crossover_reveal":
                            try { System.Diagnostics.Process.Start("explorer.exe", "/select,\"" + Str("path") + "\""); } catch { }
                            result = new { success = true };
                            break;
                        default: result = new { success = false, error = "Unknown command." }; break;
                    }
                }
                else if (cmd.StartsWith("disc_"))
                {
                    string DStr(string name) => argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                    long DLong(string name) => argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty(name, out var v) && v.TryGetInt64(out var l) ? l : 0;
                    bool DBool(string name) => argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;
                    result = cmd switch
                    {
                        "disc_recorders" => DiscImageService.Recorders(),
                        "disc_make_iso" => await DiscImageService.MakeIsoAsync(DStr("folder"), DStr("isoPath"), DStr("volumeName"), DLong("capacityBytes")),
                        "disc_burn" => await DiscImageService.BurnAsync(DStr("recorderId"), DStr("source"), DStr("volumeName"), DBool("verify")),
                        "disc_status" => DiscImageService.Status(),
                        "disc_cancel" => DiscImageService.Cancel(),
                        _ => new { success = false, error = "Unknown command." },
                    };
                }
                else if (cmd == "list_sources")
                {
                    var sourceList = new List<object>();

                    // 1. Enumerate DeckLink devices
                    var dlDevices = _studioBridge.EnumerateDeckLinkDevices();
                    foreach (var dl in dlDevices)
                    {
                        sourceList.Add(new
                        {
                            id = dl.Id,
                            label = dl.Name,
                            kind = "decklink",
                            formats = dl.SupportedModes.ConvertAll(m => new { width = m.Width, height = m.Fps, fps = m.Fps, interlaced = m.Interlaced }),
                            latencyMs = 2,
                            clockDomain = dl.IsGenlocked ? "hw-genlock" : "soft-master",
                            status = dl.Status
                        });
                    }

                    // 2. Enumerate NDI Streams (Native SDK + LAN Discovery)
                    var ndiStreams = await _studioBridge.DiscoverNdiSourcesAsync(quick: true);
                    foreach (var s in ndiStreams)
                    {
                        sourceList.Add(new
                        {
                            id = s.Id,
                            label = s.Name,
                            kind = "ndi",
                            url = s.Url,
                            machineName = s.MachineName,
                            streamName = s.StreamName,
                            formats = new[] { new { width = s.Width, height = s.Height, fps = s.Fps, interlaced = false } },
                            latencyMs = 12,
                            clockDomain = "ptp",
                            status = s.Status,
                            discoveryMethod = s.DiscoveryMethod
                        });
                    }

                    // 3. Enumerate OMT Streams (Open Media Transport LAN)
                    var omtStreams = await _studioBridge.DiscoverOmtSourcesAsync(quick: true);
                    foreach (var o in omtStreams)
                    {
                        sourceList.Add(new
                        {
                            id = o.Id,
                            label = o.Name,
                            kind = "omt",
                            url = o.Url,
                            machineName = o.MachineName,
                            streamName = o.StreamName,
                            formats = new[] { new { width = o.Width, height = o.Height, fps = o.Fps, interlaced = false } },
                            latencyMs = 2,
                            clockDomain = "ptp",
                            status = o.Status,
                            audioChannels = o.AudioChannels,
                            hasAlpha = o.HasAlpha,
                            discoveryMethod = o.DiscoveryMethod
                        });
                    }

                    // 4. Enumerate SRT Streams (Active Listeners / Callers)
                    // Only advertised when a real transport backs them; otherwise they would be fake 1080p60 feeds.
                    foreach (var s in _ndiRecv.SrtSessions())
                    {
                        sourceList.Add(new
                        {
                            id = s.StreamId,
                            label = s.Name,
                            kind = "srt",
                            url = $"srt://{s.Host}:{s.Port}?mode={s.Mode}&latency={s.LatencyMs}",
                            // Only what the decoder actually reported — nothing before the encoder connects.
                            formats = s.Width > 0 ? new object[] { new { width = s.Width, height = s.Height, fps = s.Fps, interlaced = false } } : Array.Empty<object>(),
                            latencyMs = s.LatencyMs,
                            clockDomain = "soft-master",
                            status = s.Status,
                            bitrateMbps = s.BitrateMbps,
                            discoveryMethod = "Native SRT Transport (ffmpeg + libsrt)"
                        });
                    }

                    // 5. Enumerate AVB Audio Hardware & Entities (IEEE 1722 / Milan)
                    var avbEntities = await _studioBridge.DiscoverAvbEntitiesAsync();
                    foreach (var a in avbEntities)
                    {
                        sourceList.Add(new
                        {
                            id = $"avb_{a.EntityId.Replace(':', '_')}",
                            label = $"{a.Name} ({a.Manufacturer})",
                            kind = "avb",
                            url = $"avb://{a.EntityId}",
                            formats = new[] { new { width = 0, height = 0, fps = 0.0, interlaced = false } },
                            latencyMs = 1,
                            clockDomain = "ptp",
                            status = a.Status,
                            talkerStreams = a.TalkerStreams,
                            listenerStreams = a.ListenerStreams,
                            milanCompliant = a.MilanCompliant,
                            discoveryMethod = "IEEE 1722.1 AVDECC"
                        });
                    }

                    // 6. Enumerate Virtual Inter-App Channels (Ambo outputs & Switcher buses)
                    var channels = _studioBridge.GetActiveVirtualChannels();
                    foreach (var ch in channels)
                    {
                        sourceList.Add(new
                        {
                            id = ch.ChannelId,
                            label = ch.Label,
                            kind = ch.OwnerApp == "ambo" ? "ambo" : "switcher",
                            formats = new[] { new { width = 1920, height = 1080, fps = 60.0, interlaced = false } },
                            latencyMs = 0,
                            clockDomain = "soft-master"
                        });
                    }

                    result = sourceList;
                }
                else if (cmd == "ndi_scan")
                {
                    var ndiStreams = await _studioBridge.DiscoverNdiSourcesAsync(1500);
                    result = new { streams = ndiStreams };
                }
                else if (cmd == "ndi_info" || cmd == "get_ndi_status")
                {
                    result = _studioBridge.DiscoverNdi();
                }
                else if (cmd == "omt_scan")
                {
                    var omtStreams = await _studioBridge.DiscoverOmtSourcesAsync(1500);
                    result = new { streams = omtStreams };
                }
                else if (cmd == "omt_start_broadcast")
                {
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "omt_program" : "omt_program";
                    string sName = argsObj.TryGetProperty("name", out var sn) ? sn.GetString() ?? "Plajah Studio Program" : "Plajah Studio Program";
                    int port = argsObj.TryGetProperty("port", out var pt) && pt.TryGetInt32(out var pv) ? pv : 9998;
                    int w = argsObj.TryGetProperty("width", out var wp) && wp.TryGetInt32(out var wv) ? wv : 1920;
                    int h = argsObj.TryGetProperty("height", out var hp) && hp.TryGetInt32(out var hv) ? hv : 1080;
                    double fps = argsObj.TryGetProperty("fps", out var fp) && fp.TryGetDouble(out var fv) ? fv : 60.0;
                    int chs = argsObj.TryGetProperty("audioChannels", out var ac) && ac.TryGetInt32(out var acv) ? acv : 8;
                    bool alpha = !argsObj.TryGetProperty("hasAlpha", out var ha) || ha.GetBoolean();
                    var broadcast = _studioBridge.StartOmtBroadcast(sId, sName, port, w, h, fps, chs, alpha);
                    result = new { success = true, broadcast };
                }
                else if (cmd == "omt_stop_broadcast")
                {
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "" : "";
                    bool stopped = _studioBridge.StopOmtBroadcast(sId);
                    result = new { success = stopped };
                }
                else if (cmd == "srt_start_listener" || cmd == "srt_connect_caller")
                {
                    bool listener = cmd == "srt_start_listener";
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "" : "";
                    int port = argsObj.TryGetProperty("port", out var pt) && pt.TryGetInt32(out var pv) ? pv : 9000;
                    string host = argsObj.TryGetProperty("host", out var ho) ? ho.GetString() ?? "" : "";
                    if (sId.Length == 0) sId = listener ? $"srt:listen:{port}" : $"srt:call:{host}:{port}";
                    string sName = argsObj.TryGetProperty("name", out var sn) ? sn.GetString() ?? "" : "";
                    if (sName.Length == 0) sName = listener ? $"SRT listener :{port}" : $"SRT {host}:{port}";
                    int lat = argsObj.TryGetProperty("latencyMs", out var lt) && lt.TryGetInt32(out var lv) ? lv : 120;
                    string pass = argsObj.TryGetProperty("passphrase", out var pp) ? pp.GetString() ?? "" : "";
                    string streamIdOpt = argsObj.TryGetProperty("srtStreamId", out var ss) ? ss.GetString() ?? "" : "";
                    string? err = null;
                    if (!FfmpegLocator.SrtAvailable) err = FfmpegLocator.SrtReason;
                    else if (port < 1 || port > 65535) err = "SRT port must be 1–65535.";
                    else if (!listener && host.Length == 0) err = "An SRT caller needs the sender's host or IP.";
                    else if (pass.Length > 0 && (pass.Length < 10 || pass.Length > 79)) err = "An SRT passphrase must be 10–79 characters.";
                    else err = _ndiRecv.ConnectSrt(sId, sName, new SrtEndpoint(listener ? "listener" : "caller", host, port, Math.Clamp(lat, 20, 8000), pass, streamIdOpt));
                    if (err == null) EnsureLiveLevelTimer();
                    result = new { success = err == null, error = err, session = err == null ? _ndiRecv.SrtStats(sId) : null, transportAvailable = FfmpegLocator.SrtAvailable, reason = FfmpegLocator.SrtAvailable ? null : FfmpegLocator.SrtReason };
                }
                else if (cmd == "srt_stop")
                {
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "" : "";
                    result = new { success = _ndiRecv.DisconnectSrt(sId) };
                }
                else if (cmd == "srt_info")
                {
                    var probe = FfmpegLocator.Current;
                    result = new { transportAvailable = probe.Srt, reason = probe.Srt ? null : probe.Reason, ffmpeg = probe.Path, version = probe.Version, encoders = probe.H264Encoders };
                }
                else if (cmd == "srt_stats")
                {
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "" : "";
                    var st = _ndiRecv.SrtStats(sId);
                    result = new
                    {
                        success = st != null,
                        stats = st == null ? null : new
                        {
                            connected = st.Connected, status = st.Status, mode = st.Mode, host = st.Host, port = st.Port, latencyMs = st.LatencyMs,
                            encrypted = st.Encrypted, width = st.Width, height = st.Height, fps = st.Fps, bitrateMbps = st.BitrateMbps,
                            reconnects = st.Reconnects, error = st.Error,
                        }
                    };
                }
                else if (cmd == "program_out_start")
                {
                    result = ProgramOut.Start(argsObj);
                    EnsureProgramOutTimer();
                }
                else if (cmd == "program_out_stop")
                {
                    string oId = argsObj.TryGetProperty("id", out var oi) ? oi.GetString() ?? "" : "";
                    result = new { success = _programOutHub?.Stop(oId) ?? false };
                    PushProgramOutStatus(force: true);
                }
                else if (cmd == "program_out_status")
                {
                    result = ProgramOut.Status();
                }
                else if (cmd == "program_out_buffer")
                {
                    int bw = argsObj.TryGetProperty("width", out var bwp) && bwp.TryGetInt32(out var bwv) ? bwv : 1920;
                    int bh = argsObj.TryGetProperty("height", out var bhp) && bhp.TryGetInt32(out var bhv) ? bhv : 1080;
                    try { result = Web.CoreWebView2 is { } wcore ? ProgramOut.AttachBuffer(wcore, bw, bh) : new { success = false, error = "WebView not ready." }; }
                    catch (Exception ex) { result = new { success = false, error = "Shared frame buffer unavailable: " + ex.Message }; }
                }
                else if (cmd == "avb_interfaces")
                {
                    var ifaces = _studioBridge.EnumerateAvbInterfaces();
                    result = new { interfaces = ifaces };
                }
                else if (cmd == "avb_entities")
                {
                    var entities = await _studioBridge.DiscoverAvbEntitiesAsync(1500);
                    result = new { entities };
                }
                else if (cmd == "avb_talker")
                {
                    result = new { success = false, error = PlajahStudioBridgeService.AvbUnavailable };
                }
                else if (cmd == "avb_listener")
                {
                    result = new { success = false, error = PlajahStudioBridgeService.AvbUnavailable };
                }
                else if (cmd == "avb_stop_stream")
                {
                    string sId = argsObj.TryGetProperty("streamId", out var si) ? si.GetString() ?? "" : "";
                    bool stopped = _studioBridge.StopAvbStream(sId);
                    result = new { success = stopped };
                }
                else if (cmd == "avb_clock")
                {
                    result = _studioBridge.GetAvbClockStatus();
                }
                else if (cmd == "connect_source")
                {
                    // Live-input previews: actually RECEIVE the source (was a no-op stub).
                    var srcId = argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty("id", out var sid) ? sid.GetString() ?? "" : "";
                    if (srcId.StartsWith("ndi:"))
                    {
                        var src = _studioBridge.ResolveNdiSource(srcId);
                        if (src == null)
                        {
                            await _studioBridge.DiscoverNdiSourcesAsync(1500, quick: true);
                            src = _studioBridge.ResolveNdiSource(srcId);
                        }
                        var err = src == null ? "This NDI source is no longer on the network." : _ndiRecv.Connect(srcId, src.Value.Name, src.Value.Url, _studioBridge.NdiDllPath);
                        EnsureLiveLevelTimer();
                        result = new { success = err == null, error = err };
                    }
                    else if (srcId.StartsWith("omt"))
                    {
                        // Open Media Transport via the official libomtnet library.
                        var addr = _studioBridge.ResolveOmtSource(srcId);
                        if (addr == null)
                        {
                            await _studioBridge.DiscoverOmtSourcesAsync(1500, quick: true);
                            addr = _studioBridge.ResolveOmtSource(srcId);
                        }
                        var err = addr == null ? "This OMT source is no longer on the network." : _ndiRecv.ConnectOmt(srcId, addr);
                        EnsureLiveLevelTimer();
                        result = new { success = err == null, error = err };
                    }
                    else if (srcId.StartsWith("srt:"))
                    {
                        // SRT inputs are opened by srt_start_listener / srt_connect_caller (SrtSupervisor); a tile just shows it.
                        var st = _ndiRecv.SrtStats(srcId);
                        EnsureLiveLevelTimer();
                        result = st != null ? new { success = true, error = (string?)null }
                            : new { success = false, error = (string?)(FfmpegLocator.SrtAvailable ? "This SRT input isn't open — start it under SRT endpoints." : FfmpegLocator.SrtReason) };
                    }
                    else result = new { success = true };
                }
                else if (cmd == "disconnect_source")
                {
                    var srcId = argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty("id", out var sid) ? sid.GetString() ?? "" : "";
                    _ndiRecv.Disconnect(srcId);
                    result = new { success = true };
                }
                else if (cmd == "live_audio")
                {
                    // Live inputs are muted until the operator deliberately turns one on.
                    var srcId = argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty("id", out var sid) ? sid.GetString() ?? "" : "";
                    var on = argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty("enabled", out var en) && en.ValueKind == JsonValueKind.True;
                    _ndiRecv.SetAudio(srcId, on);
                    result = new { success = true };
                }
                else if (cmd == "route" || cmd == "set_program" || cmd == "set_sync" || cmd == "set_transition")
                {
                    // Acknowledged; the browser compositor renders program until the native switcher lands.
                    result = new { success = true };
                }
                else if (cmd == "set_output" && argsObj.ValueKind == JsonValueKind.Object && argsObj.TryGetProperty("kind", out var sok) && sok.GetString() is "ndi" or "omt" or "srt")
                {
                    var act = argsObj.TryGetProperty("action", out var sa) ? sa.GetString() : "start";
                    if (act == "stop") result = new { success = _programOutHub?.Stop(argsObj.TryGetProperty("id", out var sid2) ? sid2.GetString() ?? "" : "") ?? false };
                    else { result = ProgramOut.Start(argsObj); EnsureProgramOutTimer(); }
                }
                else if (cmd == "set_output")
                {
                    // Native RTMP/SRT push + record not implemented in this host yet — report it honestly
                    // so the web engine falls back to MediaRecorder / Plajah live / WHIP.
                    result = new { success = false, error = "Native outputs are not implemented in this build" };
                }
                else if (cmd == "camera_control")
                {
                    string camId = argsObj.TryGetProperty("cameraId", out var cid) ? cid.GetString() ?? "" : "";
                    string proto = argsObj.TryGetProperty("protocol", out var cp) ? cp.GetString() ?? "canon_ccapi" : "canon_ccapi";
                    string endpoint = argsObj.TryGetProperty("endpoint", out var ce) ? ce.GetString() ?? "" : "";
                    string action = argsObj.TryGetProperty("action", out var ca) ? ca.GetString() ?? "" : "";
                    var rawResp = await _studioBridge.DispatchCameraCommandAsync(camId, proto, endpoint, action, null);
                    result = new { response = rawResp };
                }
                else if (cmd == "get_codecs")
                {
                    result = _studioBridge.EnumerateCodecProviders();
                }
                else if (cmd == "register_virtual_channel")
                {
                    string chId = argsObj.TryGetProperty("channelId", out var ci) ? ci.GetString() ?? "" : "";
                    string lbl = argsObj.TryGetProperty("label", out var cl) ? cl.GetString() ?? "" : "";
                    string app = argsObj.TryGetProperty("ownerApp", out var co) ? co.GetString() ?? "" : "";
                    string fmt = argsObj.TryGetProperty("format", out var cf) ? cf.GetString() ?? "1080p60" : "1080p60";
                    _studioBridge.RegisterVirtualChannel(chId, lbl, app, fmt);
                    result = new { registered = true, channelId = chId };
                }
                else if (cmd == "unregister_virtual_channel")
                {
                    string chId = argsObj.TryGetProperty("channelId", out var ci) ? ci.GetString() ?? "" : "";
                    _studioBridge.UnregisterVirtualChannel(chId);
                    result = new { unregistered = true };
                }
                else if (cmd == "ai_status")
                {
                    var profile = PlajahAiNativeService.GetHardwareProfile();
                    result = new
                    {
                        success = true,
                        gpuName = profile.GpuName,
                        hasCuda = profile.HasCuda,
                        hasTensorRt = profile.HasTensorRt,
                        hasDirectMl = profile.HasDirectMl,
                        vramTotalMb = profile.DedicatedVramMb,
                        status = profile.Status
                    };
                }
                else if (cmd == "ai_get_model_storage")
                {
                    string storageRoot = GetPlajahModelStorageRoot();
                    result = GetModelStorageInfo(storageRoot);
                }
                else if (cmd == "ai_set_model_storage")
                {
                    string newPath = argsObj.TryGetProperty("path", out var p) ? p.GetString() ?? "" : "";
                    if (!string.IsNullOrWhiteSpace(newPath))
                    {
                        Directory.CreateDirectory(newPath);
                        Directory.CreateDirectory(Path.Combine(newPath, "unet"));
                        Directory.CreateDirectory(Path.Combine(newPath, "checkpoints"));
                        Directory.CreateDirectory(Path.Combine(newPath, "diffusion_models"));
                        Directory.CreateDirectory(Path.Combine(newPath, "ipadapter"));
                        try
                        {
                            Windows.Storage.ApplicationData.Current.LocalSettings.Values["Plajah_ModelStorageDirectory"] = newPath;
                        }
                        catch { }
                        result = GetModelStorageInfo(newPath);
                    }
                    else
                    {
                        result = new { success = false, error = "Path cannot be empty" };
                    }
                }
                else if (cmd == "ai_pick_model_storage_folder")
                {
                    try
                    {
                        var folderPicker = new Windows.Storage.Pickers.FolderPicker();
                        var hwnd = WindowNative.GetWindowHandle(this);
                        InitializeWithWindow.Initialize(folderPicker, hwnd);
                        folderPicker.FileTypeFilter.Add("*");
                        folderPicker.SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.ComputerFolder;
                        var folder = await folderPicker.PickSingleFolderAsync();
                        if (folder != null)
                        {
                            string selectedPath = folder.Path;
                            Directory.CreateDirectory(selectedPath);
                            Directory.CreateDirectory(Path.Combine(selectedPath, "unet"));
                            Directory.CreateDirectory(Path.Combine(selectedPath, "checkpoints"));
                            Directory.CreateDirectory(Path.Combine(selectedPath, "diffusion_models"));
                            Directory.CreateDirectory(Path.Combine(selectedPath, "ipadapter"));
                            try
                            {
                                Windows.Storage.ApplicationData.Current.LocalSettings.Values["Plajah_ModelStorageDirectory"] = selectedPath;
                            }
                            catch { }
                            result = GetModelStorageInfo(selectedPath);
                        }
                        else
                        {
                            result = new { success = false, cancelled = true };
                        }
                    }
                    catch (Exception ex)
                    {
                        result = new { success = false, error = ex.Message };
                    }
                }
                else if (cmd == "ai_download_model")
                {
                    string url = argsObj.TryGetProperty("url", out var u) ? u.GetString() ?? "" : "";
                    string fileName = argsObj.TryGetProperty("fileName", out var fn) ? fn.GetString() ?? "" : "";
                    string subfolder = argsObj.TryGetProperty("subfolder", out var sf) ? sf.GetString() ?? "" : "";
                    string modelId = argsObj.TryGetProperty("modelId", out var mid) ? mid.GetString() ?? "" : "";

                    string modelsRoot = GetPlajahModelStorageRoot();
                    string targetFolder = Path.Combine(modelsRoot, subfolder);
                    Directory.CreateDirectory(targetFolder);
                    string targetFile = Path.Combine(targetFolder, fileName);

                    if (File.Exists(targetFile) && new FileInfo(targetFile).Length > 1024 * 1024)
                    {
                        result = new { success = true, installed = true, path = targetFile, message = "Model already installed" };
                    }
                    else
                    {
                        _ = System.Threading.Tasks.Task.Run(async () =>
                        {
                            try
                            {
                                using var http = new System.Net.Http.HttpClient();
                                using var resp = await http.GetAsync(url, System.Net.Http.HttpCompletionOption.ResponseHeadersRead);
                                if (resp.IsSuccessStatusCode)
                                {
                                    using var stream = await resp.Content.ReadAsStreamAsync();
                                    using var fs = new FileStream(targetFile, FileMode.Create, FileAccess.Write, FileShare.None);
                                    await stream.CopyToAsync(fs);
                                    PostNativeMessage("AI_MODEL_DOWNLOAD_COMPLETE", new { modelId, path = targetFile, success = true });
                                }
                            }
                            catch (Exception ex)
                            {
                                PostNativeMessage("AI_MODEL_DOWNLOAD_ERROR", new { modelId, error = ex.Message });
                            }
                        });

                        result = new { success = true, started = true, targetPath = targetFile };
                    }
                }
                else if (cmd == "ai_audit_models")
                {
                    string modelsRoot = GetPlajahModelStorageRoot();
                    var searchRoots = new List<string> { modelsRoot };
                    if (!searchRoots.Contains(@"D:\Plajah Models", StringComparer.OrdinalIgnoreCase) && Directory.Exists(@"D:\Plajah Models"))
                        searchRoots.Add(@"D:\Plajah Models");
                    if (!searchRoots.Contains(@"D:\Plajah AI Models", StringComparer.OrdinalIgnoreCase) && Directory.Exists(@"D:\Plajah AI Models"))
                        searchRoots.Add(@"D:\Plajah AI Models");

                    string comfyModels = @"D:\ComfyUI_windows_portable\ComfyUI_windows_portable\ComfyUI\models";
                    if (Directory.Exists(comfyModels)) searchRoots.Add(comfyModels);

                    bool HasFile(string subfolder, params string[] fileNames)
                    {
                        foreach (var rootDir in searchRoots)
                        {
                            var targetDir = Path.Combine(rootDir, subfolder);
                            if (!Directory.Exists(targetDir)) continue;
                            foreach (var fn in fileNames)
                            {
                                if (File.Exists(Path.Combine(targetDir, fn))) return true;
                                var baseName = Path.GetFileNameWithoutExtension(fn);
                                if (Directory.GetFiles(targetDir, baseName + ".*").Length > 0) return true;
                            }
                        }
                        return false;
                    }

                    result = new
                    {
                        modelsPath = modelsRoot,
                        installed = new Dictionary<string, bool>
                        {
                            // Group A: NVIDIA & Meta Open-Weights LLM & Reasoning
                            ["meta_muse_spark"] = HasFile("llm", "Muse-Spark-Glimmer-Local-Q4_K_M.gguf", "Muse-Glimmer-30B-KQuant-17GB-Q4_K_M.gguf", "Muse-Glimmer-30B-UD-Q2_K_XL.gguf"),
                            ["nvidia_nemotron"] = HasFile("llm", "Nemotron-Mini-4B-Instruct-Q4_K_M.gguf", "nemotron-mini-4b-instruct.gguf")
                                               || HasFile("checkpoints", "Nemotron-Mini-4B-Instruct-Q4_K_M.gguf", "nemotron-mini-4b-instruct.gguf"),
                            ["nvidia_mistral_nemo"] = HasFile("llm", "Mistral-Nemo-Instruct-2407-Q4_K_M.gguf")
                                                   || HasFile("checkpoints", "Mistral-Nemo-Instruct-2407-Q4_K_M.gguf"),
                            ["nvidia_cosmos"] = HasFile("llm", "cosmos-prompt-upscaler.gguf")
                                             || HasFile("checkpoints", "cosmos-prompt-upscaler.gguf"),
                            ["gemma2_2b"] = HasFile("llm", "gemma-2-2b-it-Q4_K_M.gguf", "gemma-2-2b-it-IQ4_XS.gguf"),

                            // Group B: Free Diffusion, Creative & Video
                            ["flux3_klein"] = HasFile("diffusion_models", "flux3-image-klein-fp8.safetensors", "flux3_image_klein_sd_int8_convrot.safetensors", "flux3_image_klein_sd_Q4_K_M.gguf")
                                           || HasFile("unet", "flux3-image-klein-fp8.safetensors"),
                            ["flux2_klein_4b"] = HasFile("diffusion_models", "flux2-klein-4b-fp8.safetensors", "flux-2-klein-base-4b-fp8.safetensors"),
                            ["flux_schnell"] = HasFile("unet", "flux1-schnell.safetensors", "flux1-schnell.sft", "flux1-schnell-fp8.safetensors", "flux1-schnell-Q4_0.gguf"),
                            ["sdxl_turbo"] = HasFile("checkpoints", "sd_xl_turbo_1.0_fp16.safetensors", "sd_xl_turbo_1.0.safetensors"),
                            ["sdxl_lightning"] = HasFile("checkpoints", "sdxl_lightning_4step.safetensors", "sdxl_lightning_8step.safetensors"),
                            ["animagine_xl"] = HasFile("checkpoints", "animagine-xl-3.1.safetensors"),
                            ["ic_light_fc"] = HasFile("unet", "iclight_sd15_fc.safetensors"),
                            ["ipadapter_faceid"] = HasFile("ipadapter", "ip-adapter-faceid-plusv2_sdxl.bin"),
                            ["svd_video"] = HasFile("checkpoints", "svd.safetensors", "svd_xt.safetensors"),
                            ["sd15_base"] = HasFile("checkpoints", "v1-5-pruned-emaonly-fp16.safetensors", "v1-5-pruned-emaonly.safetensors"),
                            ["qwen25_7b"] = HasFile("llm", "qwen2.5-7b-instruct-q4_k_m.gguf")
                                         || HasFile("checkpoints", "qwen2.5-7b-instruct-q4_k_m.gguf"),
                            ["wan_video_14b"] = HasFile("diffusion_models", "Wan2.1-I2V-14B-480P.safetensors", "Wan2.1_I2V_14B_480P_fp8.safetensors"),
                            ["wan_video_fl"] = HasFile("diffusion_models", "Wan2.1_FL_I2V_14B_480P_fp8.safetensors"),
                            ["supir_detail"] = HasFile("checkpoints", "SUPIR_v0Q.ckpt")
                        }
                    };
                }
                else if (cmd == "ai_audit_loras")
                {
                    string modelsRoot = GetPlajahModelStorageRoot();
                    var searchRoots = new List<string> { modelsRoot };
                    if (!searchRoots.Contains(@"D:\Plajah Models", StringComparer.OrdinalIgnoreCase) && Directory.Exists(@"D:\Plajah Models"))
                        searchRoots.Add(@"D:\Plajah Models");
                    if (!searchRoots.Contains(@"D:\Plajah AI Models", StringComparer.OrdinalIgnoreCase) && Directory.Exists(@"D:\Plajah AI Models"))
                        searchRoots.Add(@"D:\Plajah AI Models");

                    string comfyModels = @"D:\ComfyUI_windows_portable\ComfyUI_windows_portable\ComfyUI\models";
                    if (Directory.Exists(comfyModels)) searchRoots.Add(comfyModels);

                    bool HasLora(params string[] fileNames)
                    {
                        foreach (var rootDir in searchRoots)
                        {
                            var targetDir = Path.Combine(rootDir, "loras");
                            if (!Directory.Exists(targetDir)) continue;
                            foreach (var fn in fileNames)
                            {
                                if (File.Exists(Path.Combine(targetDir, fn))) return true;
                                var baseName = Path.GetFileNameWithoutExtension(fn);
                                if (Directory.GetFiles(targetDir, baseName + ".*").Length > 0) return true;
                            }
                        }
                        return false;
                    }

                    result = new
                    {
                        lorasPath = Path.Combine(modelsRoot, "loras"),
                        installed = new Dictionary<string, bool>
                        {
                            ["flux_lora_hyper_8step"] = HasLora("hyper_flux_8step_lora.safetensors", "Hyper-FLUX.1-dev-8steps-lora.safetensors"),
                            ["flux_lora_cinematic_35mm"] = HasLora("flux_cinematic_35mm_v1.safetensors", "flux_cinematic_35mm.safetensors"),
                            ["flux_lora_storybook_cartoon"] = HasLora("flux_storybook_watercolor_v1.safetensors", "flux_storybook_watercolor.safetensors"),
                            ["flux_lora_manga_screentone"] = HasLora("flux_manga_screentone_v1.safetensors", "flux_manga_screentone.safetensors"),
                            ["flux_lora_realism_skin"] = HasLora("flux_realism_skin_v1.safetensors", "lora.safetensors"),
                            ["flux_lora_hand_anatomy"] = HasLora("flux_hand_anatomy_stabilizer.safetensors", "FLUX-dev-lora-anti-blur.safetensors"),
                            ["flux_lora_volumetric_chiaroscuro"] = HasLora("flux_volumetric_chiaroscuro.safetensors", "flux_lighting.safetensors"),
                            ["flux_lora_neon_cyberpunk"] = HasLora("flux_neon_cyberpunk_rain.safetensors", "flux_cyberpunk.safetensors"),
                            ["flux_lora_ghibli_nostalgia"] = HasLora("flux_ghibli_nostalgia_v1.safetensors", "flux_ghibli.safetensors"),
                            ["flux_lora_wan_kinematics"] = HasLora("wan21_camera_motion_lora.safetensors", "Wan2.1_camera_motion.safetensors"),
                            ["flux_lora_multiview_consistency"] = HasLora("flux_lora_multiview_consistency.safetensors", "flux_lora_multiview.safetensors")
                        }
                    };
                }
                else if (cmd == "ai_diffuse")
                {
                    var profile = PlajahAiNativeService.GetHardwareProfile();
                    string modelsRoot = GetPlajahModelStorageRoot();
                    string generatedMediaUrl = null;
                    string errorMsg = null;

                    // Forward task to Plajah Native GPU Sidecar on http://127.0.0.1:51122/generate
                    try
                    {
                        using var sidecarClient = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(90) };
                        var content = new System.Net.Http.StringContent(argsObj.GetRawText(), System.Text.Encoding.UTF8, "application/json");
                        var resp = sidecarClient.PostAsync("http://127.0.0.1:51122/generate", content).GetAwaiter().GetResult();
                        if (resp.IsSuccessStatusCode)
                        {
                            var respJson = resp.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                            using var doc = JsonDocument.Parse(respJson);
                            if (doc.RootElement.TryGetProperty("mediaUrl", out var mu))
                            {
                                generatedMediaUrl = mu.GetString();
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        errorMsg = ex.Message;
                    }

                    result = new
                    {
                        success = !string.IsNullOrEmpty(generatedMediaUrl),
                        mediaUrl = generatedMediaUrl,
                        backend = profile.HasTensorRt ? "tensorrt" : "directml",
                        gpuName = profile.GpuName,
                        modelsPath = modelsRoot,
                        error = errorMsg,
                        message = !string.IsNullOrEmpty(generatedMediaUrl)
                            ? "Generated on NVIDIA GPU via Plajah Native Sidecar"
                            : (errorMsg ?? "Diffusion execution failed")
                    };
                }

                PostNativeMessage("MEDIA_ENGINE_RESULT", new
                {
                    requestId = reqId,
                    result = result
                });
            }
            else if (type == "SCAN_WINDOWS_LIBRARY")
            {
                // Echoed back so the page can match each answer to its own request (two folders
                // scanned back to back used to swap results), and run OFF the UI thread.
                var scanRequestId = root.TryGetProperty("requestId", out var rid) ? rid.GetString() : null;
                var libTypeArg = root.TryGetProperty("libraryType", out var lt) ? lt.GetString()?.ToLowerInvariant() : "pictures";
                var customPathArg = root.TryGetProperty("folderPath", out var fp) ? fp.GetString() : null;
                _ = System.Threading.Tasks.Task.Run(() =>
                {
                using var eco = PowerQos.EcoThread();
                void Reply(object payload)
                {
                    var node = System.Text.Json.JsonSerializer.SerializeToNode(payload) as System.Text.Json.Nodes.JsonObject ?? new System.Text.Json.Nodes.JsonObject();
                    if (scanRequestId != null) node["requestId"] = scanRequestId;
                    node["type"] = "SCAN_WINDOWS_LIBRARY_RESULT";
                    var json = node.ToJsonString();
                    DispatcherQueue.TryEnqueue(() => { try { Web.CoreWebView2?.PostWebMessageAsString(json); } catch { } });
                }
                try
                {
                    var libType = libTypeArg;
                    var customPath = customPathArg;
                    string targetDir;

                    if (!string.IsNullOrEmpty(customPath) && Directory.Exists(customPath))
                    {
                        targetDir = customPath;
                    }
                    else
                    {
                        targetDir = libType switch
                        {
                            "videos" => Environment.GetFolderPath(Environment.SpecialFolder.MyVideos),
                            "music" => Environment.GetFolderPath(Environment.SpecialFolder.MyMusic),
                            "downloads" => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"),
                            "desktop" => Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
                            _ => Environment.GetFolderPath(Environment.SpecialFolder.MyPictures)
                        };

                        if (string.IsNullOrEmpty(targetDir) || !Directory.Exists(targetDir))
                        {
                            targetDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                                libType switch { "videos" => "Videos", "music" => "Music", "downloads" => "Downloads", "desktop" => "Desktop", _ => "Pictures" });
                        }
                    }

                    if (Directory.Exists(targetDir))
                    {
                        _pendingFolderMapping = targetDir;
                        var allMediaExts = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mpg", ".mpeg", ".wmv",
                            ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aiff", ".aif", ".wma",
                            ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".tiff", ".tif", ".ico", ".svg", ".heic"
                        };

                        var mediaExts = (!string.IsNullOrEmpty(customPath) || libType == "downloads" || libType == "desktop")
                            ? allMediaExts
                            : libType switch
                            {
                                "videos" => new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mpg", ".mpeg", ".wmv" },
                                "music" => new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aiff", ".aif", ".wma" },
                                _ => new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".tiff", ".tif", ".ico", ".svg", ".heic" }
                            };

                        var files = new List<object>();
                        var dir = new DirectoryInfo(targetDir);
                        // A user-added custom folder scans RECURSIVELY (capped); the built-in library shortcuts stay top-level.
                        var isCustomScan = !string.IsNullOrEmpty(customPath);
                        var scanFiles = isCustomScan
                            ? dir.EnumerateFiles("*", SafeRecursiveScan)
                            : dir.EnumerateFiles("*", SearchOption.TopDirectoryOnly);
                        foreach (var fi in scanFiles)
                        {
                            if (mediaExts.Contains(fi.Extension))
                            {
                                var relPath = Path.GetRelativePath(targetDir, fi.FullName).Replace('\\', '/');
                                var isVid = fi.Extension is ".mp4" or ".mov" or ".m4v" or ".webm" or ".mkv" or ".avi" or ".mpg" or ".mpeg" or ".wmv";
                                var isAud = fi.Extension is ".mp3" or ".wav" or ".m4a" or ".aac" or ".flac" or ".ogg" or ".aiff" or ".aif" or ".wma";
                                var isImg = !isVid && !isAud;

                                files.Add(new
                                {
                                    name = fi.Name,
                                    relativePath = relPath,
                                    fullPath = fi.FullName,
                                    folderPath = fi.DirectoryName ?? targetDir,
                                    size = fi.Length,
                                    kind = isVid ? "VIDEO" : isAud ? "AUDIO" : "IMAGE",
                                    lastModified = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                                    url = $"https://localmedia.plajah/{Uri.EscapeDataString(relPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(fi.FullName)}"
                                });
                                if (files.Count >= (isCustomScan ? 2000 : 300)) break;
                            }
                        }

                        var subdirs = new List<string>();
                        try
                        {
                            foreach (var sd in dir.EnumerateDirectories())
                            {
                                subdirs.Add(sd.Name);
                            }
                        }
                        catch { }

                        Reply(new
                        {
                            success = true,
                            libraryType = libType,
                            folderPath = targetDir,
                            folderName = dir.Name,
                            files,
                            subfolders = subdirs
                        });
                    }
                    else
                    {
                        Reply(new
                        {
                            success = false,
                            libraryType = libType,
                            error = "Directory does not exist",
                            files = new List<object>()
                        });
                    }
                }
                catch (Exception ex)
                {
                    Reply(new { success = false, error = ex.Message });
                }
                });
            }
            else if (type == "SHOW_IN_EXPLORER")
            {
                var path = root.TryGetProperty("filePath", out var fp) ? fp.GetString() : null;
                if (!string.IsNullOrEmpty(path))
                {
                    try
                    {
                        if (File.Exists(path))
                        {
                            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                            {
                                FileName = "explorer.exe",
                                Arguments = $"/select,\"{path}\"",
                                UseShellExecute = true
                            });
                            PostNativeMessage("SHOW_IN_EXPLORER_RESULT", new { success = true, filePath = path });
                        }
                        else if (Directory.Exists(path))
                        {
                            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                            {
                                FileName = "explorer.exe",
                                Arguments = $"\"{path}\"",
                                UseShellExecute = true
                            });
                            PostNativeMessage("SHOW_IN_EXPLORER_RESULT", new { success = true, filePath = path });
                        }
                        else
                        {
                            PostNativeMessage("SHOW_IN_EXPLORER_RESULT", new { success = false, filePath = path, error = "Item not found" });
                        }
                    }
                    catch (Exception ex)
                    {
                        PostNativeMessage("SHOW_IN_EXPLORER_RESULT", new { success = false, filePath = path, error = ex.Message });
                    }
                }
            }
            else if (type == "SET_AS_WALLPAPER")
            {
                var path = root.TryGetProperty("filePath", out var wp) ? wp.GetString() : null;
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    try
                    {
                        int res = SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, path, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
                        PostNativeMessage("SET_AS_WALLPAPER_RESULT", new { success = res != 0, filePath = path });
                    }
                    catch (Exception ex)
                    {
                        PostNativeMessage("SET_AS_WALLPAPER_RESULT", new { success = false, filePath = path, error = ex.Message });
                    }
                }
                else
                {
                    PostNativeMessage("SET_AS_WALLPAPER_RESULT", new { success = false, filePath = path, error = "File not found" });
                }
            }
            else if (type == "DELETE_FILE")
            {
                var path = root.TryGetProperty("filePath", out var df) ? df.GetString() : null;
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    try
                    {
                        File.Delete(path);
                        PostNativeMessage("DELETE_FILE_RESULT", new { success = true, filePath = path });
                    }
                    catch (Exception ex)
                    {
                        PostNativeMessage("DELETE_FILE_RESULT", new { success = false, filePath = path, error = ex.Message });
                    }
                }
                else
                {
                    PostNativeMessage("DELETE_FILE_RESULT", new { success = false, filePath = path, error = "File not found" });
                }
            }
            else if (type == "SAVE_IMAGE_FILE")
            {
                var path = root.TryGetProperty("filePath", out var sf) ? sf.GetString() : null;
                var base64 = root.TryGetProperty("base64Data", out var b64) ? b64.GetString() : null;
                var overwrite = root.TryGetProperty("overwrite", out var ow) && ow.GetBoolean();

                if (!string.IsNullOrEmpty(path) && !string.IsNullOrEmpty(base64))
                {
                    try
                    {
                        var targetPath = path;
                        if (!overwrite && File.Exists(path))
                        {
                            var dir = Path.GetDirectoryName(path) ?? "";
                            var name = Path.GetFileNameWithoutExtension(path);
                            var ext = Path.GetExtension(path);
                            int counter = 1;
                            do
                            {
                                targetPath = Path.Combine(dir, $"{name}_{counter}{ext}");
                                counter++;
                            } while (File.Exists(targetPath));
                        }

                        var cleanBase64 = base64;
                        var commaIdx = cleanBase64.IndexOf(',');
                        if (commaIdx >= 0) cleanBase64 = cleanBase64.Substring(commaIdx + 1);

                        var bytes = Convert.FromBase64String(cleanBase64);
                        // Imports of a dropped folder keep its subfolders — create them on demand.
                        var targetDir = Path.GetDirectoryName(targetPath);
                        if (!string.IsNullOrEmpty(targetDir)) Directory.CreateDirectory(targetDir);
                        await File.WriteAllBytesAsync(targetPath, bytes);

                        var fi = new FileInfo(targetPath);
                        var folder = fi.DirectoryName ?? "";
                        var relPath = Path.GetRelativePath(folder, targetPath).Replace('\\', '/');

                        PostNativeMessage("SAVE_IMAGE_FILE_RESULT", new
                        {
                            success = true,
                            originalPath = path,
                            savedPath = targetPath,
                            fileName = fi.Name,
                            size = fi.Length,
                            lastModified = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                            url = $"https://localmedia.plajah/{Uri.EscapeDataString(relPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(targetPath)}"
                        });
                    }
                    catch (Exception ex)
                    {
                        PostNativeMessage("SAVE_IMAGE_FILE_RESULT", new { success = false, filePath = path, error = ex.Message });
                    }
                }
                else
                {
                    PostNativeMessage("SAVE_IMAGE_FILE_RESULT", new { success = false, error = "Invalid arguments" });
                }
            }
        }
        catch (JsonException)
        {
            // Ignore malformed messages from the web surface.
        }
        catch (Exception ex)
        {
            // Thrown inside the WebView2 callback, an escaping exception is a fail-fast that skips
            // App's crash guards — one bad message used to close the app with nothing logged.
            CrashLog.Write("WebMessage", ex);
        }
    }

    /// The web layer posts JSON strings; postMessage(object) arrives as JSON too instead of throwing.
    private static string ReadWebMessage(CoreWebView2WebMessageReceivedEventArgs args)
    {
        try { return args.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return args.WebMessageAsJson; }
    }

    private void Root_DragOver(object sender, DragEventArgs e)
    {
        if (e.DataView.Contains(StandardDataFormats.StorageItems))
        {
            e.AcceptedOperation = DataPackageOperation.Copy;
            e.DragUIOverride.Caption = "Import to Plajah Studio";
            e.DragUIOverride.IsCaptionVisible = true;
            e.DragUIOverride.IsContentVisible = true;
        }
    }

    private async void Root_Drop(object sender, DragEventArgs e)
    {
        if (!e.DataView.Contains(StandardDataFormats.StorageItems)) return;

        var def = e.GetDeferral();
        try
        {
            // Where it landed (DIPs == CSS px at 100% zoom), so the page can route the drop to
            // whatever is under the cursor — slide deck vs. media library.
            var dropPoint = e.GetPosition(Web);
            var items = await e.DataView.GetStorageItemsAsync();
            var files = new List<object>();
            var folders = new List<object>();

            foreach (var item in items)
            {
                if (item is StorageFile sf)
                {
                    var folder = Path.GetDirectoryName(sf.Path);
                    var fi = new FileInfo(sf.Path);
                    files.Add(new
                    {
                        name = sf.Name,
                        fullPath = sf.Path,
                        folderPath = folder ?? string.Empty,
                        size = fi.Exists ? fi.Length : 0,
                        lastModified = fi.Exists ? new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds() : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                        url = $"https://localmedia.plajah/{Uri.EscapeDataString(sf.Name)}?path={Uri.EscapeDataString(sf.Path)}"
                    });
                }
                else if (item is StorageFolder sFolder)
                {
                    folders.Add(new { name = sFolder.Name, path = sFolder.Path });
                    await System.Threading.Tasks.Task.Run(() =>
                    {
                    using var eco = PowerQos.EcoThread();   // bulk I/O scan → efficiency cores
                    try
                    {
                        var dirInfo = new DirectoryInfo(sFolder.Path);
                        foreach (var fi in dirInfo.EnumerateFiles("*", SafeRecursiveScan))
                        {
                            if (files.Count >= MaxScannedFiles) break;
                            var relPath = Path.GetRelativePath(sFolder.Path, fi.FullName).Replace('\\', '/');
                            files.Add(new
                            {
                                name = fi.Name,
                                relativePath = relPath,
                                fullPath = fi.FullName,
                                folderPath = sFolder.Path,
                                size = fi.Length,
                                lastModified = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                                url = $"https://localmedia.plajah/{Uri.EscapeDataString(relPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(fi.FullName)}"
                            });
                        }
                    }
                    catch { }
                    });
                }
            }

            if (files.Count > 0 || folders.Count > 0)
            {
                PostNativeMessage("NATIVE_FILES_DROPPED", new { files, folders, x = dropPoint.X, y = dropPoint.Y });
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Error handling native drop: {ex.Message}");
        }
        finally
        {
            def.Complete();
        }
    }

    private void Root_PointerWheelChanged(object sender, Microsoft.UI.Xaml.Input.PointerRoutedEventArgs e)
    {
        try
        {
            var props = e.GetCurrentPoint(Root).Properties;
            var ctrl = Microsoft.UI.Input.InputKeyboardSource.GetKeyStateForCurrentThread(Windows.System.VirtualKey.Control);
            var alt = Microsoft.UI.Input.InputKeyboardSource.GetKeyStateForCurrentThread(Windows.System.VirtualKey.Menu);

            bool isAlt = (alt & Windows.UI.Core.CoreVirtualKeyStates.Down) == Windows.UI.Core.CoreVirtualKeyStates.Down;
            bool isCtrl = (ctrl & Windows.UI.Core.CoreVirtualKeyStates.Down) == Windows.UI.Core.CoreVirtualKeyStates.Down;

            // If Alt + Wheel is spun, treat as hardware Jog Wheel
            if (isAlt)
            {
                int delta = props.MouseWheelDelta;
                int frames = delta > 0 ? 1 : -1;
                _studioBridge.DispatchJogWheel(frames, isShuttle: isCtrl);
                e.Handled = true;
            }
        }
        catch { }
    }

    private sealed class CachedThumbEntry
    {
        public required byte[] Bytes;
        public required string ContentType;
    }

    private static readonly Dictionary<string, LinkedListNode<(string Key, CachedThumbEntry Entry)>> _thumbLruMap = new(StringComparer.OrdinalIgnoreCase);
    private static readonly LinkedList<(string Key, CachedThumbEntry Entry)> _thumbLruList = new();
    private static readonly object _thumbCacheLock = new();
    private const int MaxThumbCacheEntries = 96;
    private const int MaxCachedThumbBytes = 768 * 1024;

    private static bool TryGetCachedThumb(string key, out CachedThumbEntry entry)
    {
        lock (_thumbCacheLock)
        {
            if (_thumbLruMap.TryGetValue(key, out var node))
            {
                _thumbLruList.Remove(node);
                _thumbLruList.AddFirst(node);
                entry = node.Value.Entry;
                return true;
            }
        }
        entry = null!;
        return false;
    }

    private static void PutCachedThumb(string key, byte[] bytes, string contentType)
    {
        if (bytes.Length == 0 || bytes.Length > MaxCachedThumbBytes) return;
        lock (_thumbCacheLock)
        {
            if (_thumbLruMap.TryGetValue(key, out var existing))
            {
                _thumbLruList.Remove(existing);
                _thumbLruMap.Remove(key);
            }
            var node = _thumbLruList.AddFirst((key, new CachedThumbEntry { Bytes = bytes, ContentType = contentType }));
            _thumbLruMap[key] = node;
            while (_thumbLruList.Count > MaxThumbCacheEntries && _thumbLruList.Last is { } oldest)
            {
                _thumbLruMap.Remove(oldest.Value.Key);
                _thumbLruList.RemoveLast();
            }
        }
    }

    private static int CompareNaturalEntryNames(string a, string b)
    {
        int ia = 0, ib = 0;
        while (ia < a.Length && ib < b.Length)
        {
            bool da = char.IsDigit(a[ia]);
            bool db = char.IsDigit(b[ib]);
            if (da && db)
            {
                int sa = ia, sb = ib;
                while (ia < a.Length && char.IsDigit(a[ia])) ia++;
                while (ib < b.Length && char.IsDigit(b[ib])) ib++;
                var na = a[sa..ia].TrimStart('0');
                var nb = b[sb..ib].TrimStart('0');
                if (na.Length != nb.Length) return na.Length.CompareTo(nb.Length);
                int c = string.CompareOrdinal(na, nb);
                if (c != 0) return c;
            }
            else
            {
                int c = char.ToLowerInvariant(a[ia]).CompareTo(char.ToLowerInvariant(b[ib]));
                if (c != 0) return c;
                ia++;
                ib++;
            }
        }
        return a.Length.CompareTo(b.Length);
    }

    private static bool TryExtractComicCover(string path, out byte[]? bytes, out string contentType)
    {
        bytes = null;
        contentType = "image/jpeg";
        var ext = Path.GetExtension(path);
        if (!ext.Equals(".cbz", StringComparison.OrdinalIgnoreCase) &&
            !ext.Equals(".comic", StringComparison.OrdinalIgnoreCase) &&
            !ext.Equals(".pjc", StringComparison.OrdinalIgnoreCase) &&
            !ext.Equals(".manga", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }
        try
        {
            using var zip = System.IO.Compression.ZipFile.OpenRead(path);
            var coverEntry = zip.Entries
                .Where(e =>
                    !string.IsNullOrEmpty(e.Name) &&
                    !e.FullName.StartsWith("__MACOSX", StringComparison.OrdinalIgnoreCase) &&
                    e.Length > 0 &&
                    e.Length <= 8 * 1024 * 1024 &&
                    (e.Name.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) ||
                     e.Name.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase) ||
                     e.Name.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ||
                     e.Name.EndsWith(".webp", StringComparison.OrdinalIgnoreCase) ||
                     e.Name.EndsWith(".avif", StringComparison.OrdinalIgnoreCase)))
                .OrderBy(e => e.FullName, Comparer<string>.Create(CompareNaturalEntryNames))
                .FirstOrDefault();

            if (coverEntry == null) return false;
            contentType = coverEntry.Name.EndsWith(".png", StringComparison.OrdinalIgnoreCase)
                ? "image/png"
                : coverEntry.Name.EndsWith(".webp", StringComparison.OrdinalIgnoreCase)
                    ? "image/webp"
                    : coverEntry.Name.EndsWith(".avif", StringComparison.OrdinalIgnoreCase)
                        ? "image/avif"
                        : "image/jpeg";

            using var entryStream = coverEntry.Open();
            using var ms = new MemoryStream((int)Math.Min(coverEntry.Length, 512 * 1024));
            entryStream.CopyTo(ms);
            bytes = ms.ToArray();
            return bytes.Length > 0;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// GET https://localmedia.plajah/__thumb?path=C:\...&amp;size=256 — Bounded-LRU shell thumbnail for a
    /// photo, video, or CBZ/comic archive cover, served cleanly without unbounded memory growth.
    /// </summary>
    // Shell thumbnail extraction is disk- and codec-heavy; a folder of 500 photos would otherwise start 500 at once.
    private static readonly System.Threading.SemaphoreSlim s_thumbGate = new(4, 4);

    private readonly record struct ThumbResult(int Status, string Reason, byte[]? Bytes, string ContentType);

    /// <summary>Serve a Windows shell thumbnail. Every file and shell call runs on the thread pool; only the
    /// WebView2 response is built on the UI thread, so thumbnail storms can't freeze window drag or clicks.</summary>
    private async void ServeShellThumbnail(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri reqUri)
    {
        var deferral = args.GetDeferral();
        try
        {
            string? path = null;
            uint size = 256;
            foreach (var part in reqUri.Query.TrimStart('?').Split('&'))
            {
                var kv = part.Split('=', 2);
                if (kv.Length < 2) continue;
                if (kv[0].Equals("path", StringComparison.OrdinalIgnoreCase)) path = Uri.UnescapeDataString(kv[1]);
                else if (kv[0].Equals("size", StringComparison.OrdinalIgnoreCase) && uint.TryParse(kv[1], out var sz)) size = Math.Clamp(sz, 64u, 1024u);
            }

            var result = await System.Threading.Tasks.Task.Run(() => ProduceThumbnailAsync(path, size));

            if (result.Bytes == null)
            {
                args.Response = core.Environment.CreateWebResourceResponse(null, result.Status, result.Reason, "Access-Control-Allow-Origin: *");
                return;
            }
            args.Response = core.Environment.CreateWebResourceResponse(
                new MemoryStream(result.Bytes, writable: false).AsRandomAccessStream(), 200, "OK",
                $"Content-Type: {result.ContentType}\r\nContent-Length: {result.Bytes.Length}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: max-age=86400");
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[Thumb] {ex.Message}");
            try { args.Response = core.Environment.CreateWebResourceResponse(null, 500, "Thumbnail Failed", "Access-Control-Allow-Origin: *"); } catch { }
        }
        finally
        {
            try { deferral.Complete(); } catch { }
        }
    }

    /// <summary>GET /__playable?path=… — start or report a wide-format conversion (see LocalPlayableService).</summary>
    private async void ServePlayableStatus(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri reqUri)
    {
        var deferral = args.GetDeferral();
        try
        {
            string? path = null;
            foreach (var part in reqUri.Query.TrimStart('?').Split('&'))
            {
                var kv = part.Split('=', 2);
                if (kv.Length == 2 && kv[0].Equals("path", StringComparison.OrdinalIgnoreCase)) path = Uri.UnescapeDataString(kv[1]);
            }
            var json = await System.Threading.Tasks.Task.Run(() => LocalPlayableService.StatusJson(path));
            var bytes = System.Text.Encoding.UTF8.GetBytes(json);
            args.Response = core.Environment.CreateWebResourceResponse(
                new MemoryStream(bytes, writable: false).AsRandomAccessStream(), 200, "OK",
                $"Content-Type: application/json\r\nContent-Length: {bytes.Length}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store");
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[Playable] {ex.Message}");
            try { args.Response = core.Environment.CreateWebResourceResponse(null, 500, "Playable Failed", "Access-Control-Allow-Origin: *"); } catch { }
        }
        finally
        {
            try { deferral.Complete(); } catch { }
        }
    }

    /// <summary>https://localmedia.plajah/__remote, /__remote_playable and /__hls (see RemoteMediaService).</summary>
    private async void ServeRemoteMedia(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri reqUri)
    {
        var deferral = args.GetDeferral();
        try
        {
            string? rangeHeader = args.Request.Headers.Contains("Range") ? args.Request.Headers.GetHeader("Range") : null;
            var route = reqUri.AbsolutePath.ToLowerInvariant();
            RemoteMediaService.Plan plan;
            if (route == "/__remote_playable")
            {
                var json = await System.Threading.Tasks.Task.Run(() => RemoteMediaService.PlayableStatus(reqUri));
                var bytes = System.Text.Encoding.UTF8.GetBytes(json);
                plan = new RemoteMediaService.Plan
                {
                    Status = 200, Reason = "OK", Body = bytes,
                    Headers = $"Content-Type: application/json\r\nContent-Length: {bytes.Length}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store",
                };
            }
            else if (route == "/__hls")
            {
                plan = await System.Threading.Tasks.Task.Run(() => RemoteMediaService.ServeHls(reqUri));
            }
            else
            {
                plan = await RemoteMediaService.ServeAsync(reqUri, rangeHeader);
            }
            args.Response = core.Environment.CreateWebResourceResponse(
                plan.Body == null ? null : new MemoryStream(plan.Body, writable: false).AsRandomAccessStream(),
                plan.Status, plan.Reason, plan.Headers);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[RemoteMedia] {ex.Message}");
            try { args.Response = core.Environment.CreateWebResourceResponse(null, 502, "Remote Failed", "Access-Control-Allow-Origin: *"); } catch { }
        }
        finally
        {
            try { deferral.Complete(); } catch { }
        }
    }

    /// <summary>Thread-pool half of <see cref="ServeShellThumbnail"/>: no WebView2 objects touched here.</summary>
    private static async System.Threading.Tasks.Task<ThumbResult> ProduceThumbnailAsync(string? path, uint size)
    {
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) return new ThumbResult(404, "Not Found", null, "");

        var cacheKey = $"{path}|{size}|{File.GetLastWriteTimeUtc(path).Ticks}";
        if (TryGetCachedThumb(cacheKey, out var cached)) return new ThumbResult(200, "OK", cached.Bytes, cached.ContentType);

        if (TryExtractComicCover(path, out var comicBytes, out var comicMime) && comicBytes != null)
        {
            PutCachedThumb(cacheKey, comicBytes, comicMime);
            return new ThumbResult(200, "OK", comicBytes, comicMime);
        }

        await s_thumbGate.WaitAsync().ConfigureAwait(false);
        try
        {
            // The page may have asked twice while this waited; a second cache check is cheap.
            if (TryGetCachedThumb(cacheKey, out cached)) return new ThumbResult(200, "OK", cached.Bytes, cached.ContentType);

            var file = await StorageFile.GetFileFromPathAsync(path).AsTask().ConfigureAwait(false);
            using var thumb = await file.GetThumbnailAsync(Windows.Storage.FileProperties.ThumbnailMode.SingleItem, size,
                Windows.Storage.FileProperties.ThumbnailOptions.ResizeThumbnail).AsTask().ConfigureAwait(false);
            if (thumb == null || thumb.Size == 0) return new ThumbResult(404, "No Thumbnail", null, "");

            var contentType = string.IsNullOrEmpty(thumb.ContentType) ? "image/jpeg" : thumb.ContentType;
            using var ms = new MemoryStream((int)Math.Min(thumb.Size, int.MaxValue));
            using (var netStream = thumb.AsStreamForRead())
            {
                await netStream.CopyToAsync(ms).ConfigureAwait(false);
            }
            var bytes = ms.ToArray();
            if (bytes.Length <= MaxCachedThumbBytes) PutCachedThumb(cacheKey, bytes, contentType);
            return new ThumbResult(200, "OK", bytes, contentType);
        }
        finally
        {
            s_thumbGate.Release();
        }
    }

    // Whole files (or ranges) up to this size are read into memory on the thread pool, so WebView2 never pulls
    // from a FileStream through the UI thread. Bigger reads (long video ranges) stream from disk.
    private const long InMemoryMediaMaxBytes = 48L * 1024 * 1024;

    // Largest single answer to a Range request. Small enough that a dozen in flight (grid hovers + the stage)
    // stay well under 100 MB, big enough that 4K video needs only a few requests per second.
    private const long MediaRangeChunkBytes = 8L * 1024 * 1024;

    private sealed class LocalMediaPlan
    {
        public int Status;
        public string Reason = "";
        public string Headers = "";
        public Stream? Body;
    }

    /// <summary>Serve https://localmedia.plajah/... (local photos, video, audio) without blocking the UI thread.</summary>
    private async void ServeLocalMedia(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri reqUri)
    {
        var deferral = args.GetDeferral();
        try
        {
            // WebView2 objects stay on the UI thread: read what the worker needs first.
            string? rangeHeader = args.Request.Headers.Contains("Range") ? args.Request.Headers.GetHeader("Range") : null;
            var mapping = _pendingFolderMapping;

            var plan = await System.Threading.Tasks.Task.Run(() => PlanLocalMedia(reqUri, mapping, rangeHeader));

            args.Response = core.Environment.CreateWebResourceResponse(
                plan.Body?.AsRandomAccessStream(), plan.Status, plan.Reason, plan.Headers);
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[LocalMedia] {ex.Message}");
            try { args.Response = core.Environment.CreateWebResourceResponse(null, 500, "Error", "Access-Control-Allow-Origin: *"); } catch { }
        }
        finally
        {
            // The player cancels requests constantly while seeking; completing a cancelled request can throw,
            // and this is an async void — an escape here closes the app.
            try { deferral.Complete(); } catch { }
        }
    }

    /// <summary>Thread-pool half of <see cref="ServeLocalMedia"/>: resolves the path, opens or reads the file and
    /// builds headers. Touches no WebView2 object.</summary>
    private static LocalMediaPlan PlanLocalMedia(Uri reqUri, string? folderMapping, string? rangeHeader)
    {
        const string cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges";
        string? fullPath = null;

        // 1. ?path= query param
        var queryStr = reqUri.Query;
        if (!string.IsNullOrEmpty(queryStr))
        {
            foreach (var part in queryStr.TrimStart('?').Split('&'))
            {
                var pair = part.Split('=', 2);
                if (pair.Length > 0 && pair[0].Equals("path", StringComparison.OrdinalIgnoreCase))
                {
                    var extracted = pair.Length > 1 ? Uri.UnescapeDataString(pair[1]) : string.Empty;
                    if (!string.IsNullOrEmpty(extracted) && File.Exists(extracted)) { fullPath = extracted; break; }
                }
            }
        }

        // 2. URL path relative to the activated folder, 3. URL path as an absolute path
        if (string.IsNullOrEmpty(fullPath))
        {
            var relPath = Uri.UnescapeDataString(reqUri.AbsolutePath.TrimStart('/'));
            if (!string.IsNullOrEmpty(folderMapping))
            {
                var combined = Path.Combine(folderMapping, relPath.Replace('/', Path.DirectorySeparatorChar));
                if (File.Exists(combined)) fullPath = combined;
            }
            if (string.IsNullOrEmpty(fullPath) && File.Exists(relPath)) fullPath = relPath;
        }

        if (string.IsNullOrEmpty(fullPath))
            return new LocalMediaPlan { Status = 404, Reason = "Not Found", Headers = "Access-Control-Allow-Origin: *\r\nContent-Type: text/plain" };

        var fi = new FileInfo(fullPath);
        var mime = WindowsFileExplorerService.GetMimeType(fi.Extension);
        var fileLength = fi.Length;

        if (!string.IsNullOrEmpty(rangeHeader) && rangeHeader.StartsWith("bytes=") && fileLength > 0)
        {
            // Only the first range of a multi-range request is honoured (media players never ask for more).
            var spec = rangeHeader.Substring("bytes=".Length).Split(',')[0].Trim();
            var parts = spec.Split('-', 2);
            long start = 0, end = fileLength - 1;
            if (parts[0].Length == 0)
            {
                // Suffix range "bytes=-N": the last N bytes (MP4 players use it to find a trailing moov atom).
                if (parts.Length > 1 && long.TryParse(parts[1], out var suffix) && suffix > 0)
                    start = Math.Max(0, fileLength - suffix);
            }
            else
            {
                if (long.TryParse(parts[0], out var s)) start = s;
                if (parts.Length > 1 && long.TryParse(parts[1], out var e)) end = e;
            }

            if (start >= fileLength || start < 0 || end < start)
                return new LocalMediaPlan { Status = 416, Reason = "Range Not Satisfiable", Headers = $"Content-Range: bytes */{fileLength}\r\nAccess-Control-Allow-Origin: *" };

            // A video player's first request is an open-ended "bytes=0-". Answering it with the whole file made
            // WebView2 pull gigabytes through this process and die with 0xE0000008 (Chromium's out-of-memory
            // code) — the "opened a video in Plajah Files and the app closed" crash. Serve at most one chunk;
            // the Content-Range tells the player where it ends and it simply asks for the next one.
            end = Math.Min(Math.Min(end, fileLength - 1), start + MediaRangeChunkBytes - 1);
            long length = end - start + 1;
            var buf = new byte[length];
            using (var fs = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16))
            {
                fs.Seek(start, SeekOrigin.Begin);
                var got = 0;
                while (got < length)
                {
                    var n = fs.Read(buf, got, (int)(length - got));
                    if (n <= 0) break; // file shrank while we read: send what exists
                    got += n;
                }
                if (got < length) { length = got; end = start + got - 1; Array.Resize(ref buf, got); }
            }
            Stream body = new MemoryStream(buf, writable: false);
            return new LocalMediaPlan
            {
                Status = 206, Reason = "Partial Content", Body = body,
                Headers = $"Content-Type: {mime}\r\nContent-Range: bytes {start}-{end}/{fileLength}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\n{cors}\r\nCache-Control: public, max-age=86400",
            };
        }

        Stream full = fileLength <= InMemoryMediaMaxBytes
            ? new MemoryStream(File.ReadAllBytes(fullPath), writable: false)
            : new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);
        return new LocalMediaPlan
        {
            Status = 200, Reason = "OK", Body = full,
            Headers = $"Content-Type: {mime}\r\nContent-Length: {fileLength}\r\nAccept-Ranges: bytes\r\n{cors}\r\nCache-Control: public, max-age=86400",
        };
    }

    /// <summary>Post a message to the page with the JSON work done on the thread pool. Use for big payloads
    /// (folder listings, file bytes) so serialization never stalls the window.</summary>
    private void PostNativeMessageOffThread(string type, object payload)
    {
        System.Threading.Tasks.Task.Run(() =>
        {
            string json;
            try
            {
                var node = JsonSerializer.SerializeToNode(payload) as System.Text.Json.Nodes.JsonObject ?? new System.Text.Json.Nodes.JsonObject();
                node["type"] = type;
                json = node.ToJsonString();
            }
            catch (Exception ex)
            {
                System.Diagnostics.Debug.WriteLine($"[PostNativeMessageOffThread] {type}: {ex.Message}");
                return;
            }
            DispatcherQueue.TryEnqueue(() =>
            {
                try { Web.CoreWebView2?.PostWebMessageAsString(json); }
                catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[PostNativeMessageOffThread] post {type}: {ex.Message}"); }
            });
        });
    }

    // One client for every forwarded /api call. No auto-redirects (the page must see them) and no cookie jar of its
    // own: the page's Cookie header is passed through as-is, Set-Cookie comes back in the response headers.
    private static readonly System.Net.Http.HttpClient s_apiProxy = new(new System.Net.Http.HttpClientHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        AutomaticDecompression = System.Net.DecompressionMethods.All,
    }) { Timeout = TimeSpan.FromMinutes(10) };

    private static readonly HashSet<string> s_hopHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Host", "Connection", "Keep-Alive", "Transfer-Encoding", "Upgrade", "Proxy-Connection", "TE", "Trailer",
        "Content-Length", "Content-Encoding", "Accept-Encoding",
    };

    /// <summary>Apply one Set-Cookie header from a proxied /api response to the WebView's cookie store
    /// (plajah.com host). Max-Age ≤ 0 or a past Expires deletes it, as a browser would.</summary>
    private static void StoreProxyCookie(CoreWebView2 core, string header)
    {
        try
        {
            var parts = header.Split(';');
            var eq = parts[0].IndexOf('=');
            if (eq <= 0) return;
            var name = parts[0][..eq].Trim();
            var value = parts[0][(eq + 1)..].Trim();
            string path = "/";
            bool httpOnly = false, secure = false, remove = false;
            DateTimeOffset? expires = null;
            var sameSite = CoreWebView2CookieSameSiteKind.Lax;
            foreach (var raw in parts.Skip(1))
            {
                var p = raw.Trim();
                var i = p.IndexOf('=');
                var k = (i < 0 ? p : p[..i]).Trim().ToLowerInvariant();
                var v = i < 0 ? "" : p[(i + 1)..].Trim();
                switch (k)
                {
                    case "path": if (v.StartsWith('/')) path = v; break;
                    case "httponly": httpOnly = true; break;
                    case "secure": secure = true; break;
                    case "max-age":
                        if (long.TryParse(v, out var secs)) { if (secs <= 0) remove = true; else expires = DateTimeOffset.UtcNow.AddSeconds(secs); }
                        break;
                    case "expires":
                        if (expires == null && DateTimeOffset.TryParse(v, System.Globalization.CultureInfo.InvariantCulture,
                                System.Globalization.DateTimeStyles.AssumeUniversal, out var at))
                        { if (at <= DateTimeOffset.UtcNow) remove = true; else expires = at; }
                        break;
                    case "samesite":
                        sameSite = v.ToLowerInvariant() switch
                        {
                            "strict" => CoreWebView2CookieSameSiteKind.Strict,
                            "none" => CoreWebView2CookieSameSiteKind.None,
                            _ => CoreWebView2CookieSameSiteKind.Lax,
                        };
                        break;
                }
            }
            var cm = core.CookieManager;
            if (remove) { cm.DeleteCookiesWithDomainAndPath(name, "plajah.com", path); return; }
            var cookie = cm.CreateCookie(name, value, "plajah.com", path);
            cookie.IsHttpOnly = httpOnly;
            cookie.IsSecure = secure;
            cookie.SameSite = sameSite;
            if (expires is { } e) cookie.Expires = e.ToUnixTimeSeconds();
            cm.AddOrUpdateCookie(cookie);
        }
        catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[ApiProxy] Set-Cookie: {ex.Message}"); }
    }

    /// <summary>Send a page's /api request to the live server (outside the WebView, so the virtual-host mapping
    /// doesn't swallow it) and hand the answer back. Runs on the UI thread's context — WebView2 objects require it.</summary>
    private async System.Threading.Tasks.Task ProxyApiRequestAsync(
        CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri uri, Windows.Foundation.Deferral deferral)
    {
        try
        {
            var req = args.Request;
            var msg = new System.Net.Http.HttpRequestMessage(new System.Net.Http.HttpMethod(req.Method), uri);
            var contentHeaders = new List<KeyValuePair<string, string>>();
            foreach (var h in req.Headers)
            {
                if (s_hopHeaders.Contains(h.Key)) continue;
                if (h.Key.StartsWith("Content-", StringComparison.OrdinalIgnoreCase)) { contentHeaders.Add(h); continue; }
                msg.Headers.TryAddWithoutValidation(h.Key, h.Value);
            }
            // WebView2 hands WebResourceRequested the headers BEFORE its network stack adds cookies, so the page's
            // HttpOnly cookies (the __session that lets an <img> load /api/tela-media) never reached the server:
            // imported PDF pages and private images drew as blank white. Attach them from the WebView's own store.
            if (!msg.Headers.Contains("Cookie"))
            {
                try
                {
                    var jar = await core.CookieManager.GetCookiesAsync(uri.GetLeftPart(UriPartial.Path));
                    if (jar.Count > 0)
                        msg.Headers.TryAddWithoutValidation("Cookie", string.Join("; ", jar.Select(c => $"{c.Name}={c.Value}")));
                }
                catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[ApiProxy] cookies in: {ex.Message}"); }
            }
            if (req.Content != null && !req.Method.Equals("GET", StringComparison.OrdinalIgnoreCase)
                && !req.Method.Equals("HEAD", StringComparison.OrdinalIgnoreCase))
            {
                var body = new MemoryStream();
                await req.Content.AsStreamForRead().CopyToAsync(body);
                body.Position = 0;
                msg.Content = new System.Net.Http.StreamContent(body);
                foreach (var h in contentHeaders) msg.Content.Headers.TryAddWithoutValidation(h.Key, h.Value);
            }

            using var res = await s_apiProxy.SendAsync(msg, System.Net.Http.HttpCompletionOption.ResponseHeadersRead);
            // A Set-Cookie on a response we build ourselves is not reliably stored by WebView2, so store it explicitly.
            if (res.Headers.TryGetValues("Set-Cookie", out var setCookies))
                foreach (var sc in setCookies) StoreProxyCookie(core, sc);
            // Buffered: CreateWebResourceResponse needs a seekable stream. Streaming endpoints still work, the
            // chunks just arrive together when the server finishes.
            var buf = new MemoryStream();
            await res.Content.CopyToAsync(buf);
            buf.Position = 0;

            var sb = new System.Text.StringBuilder();
            var names = new List<string>();
            void add(string k, IEnumerable<string> vs)
            {
                if (s_hopHeaders.Contains(k) || ApiRelay.DropFromResponse(k)) return;
                names.Add(k);
                foreach (var v in vs)
                    sb.Append(k).Append(": ").Append(k.Equals("Location", StringComparison.OrdinalIgnoreCase) ? ApiRelay.Location(uri, v) : v).Append("\r\n");
            }
            foreach (var h in res.Headers) add(h.Key, h.Value);
            foreach (var h in res.Content.Headers) add(h.Key, h.Value);
            sb.Append(ApiRelay.ResponseHeaders(names)).Append("\r\n");
            sb.Append("Content-Length: ").Append(buf.Length);

            args.Response = core.Environment.CreateWebResourceResponse(
                buf.AsRandomAccessStream(), (int)res.StatusCode, res.ReasonPhrase ?? "", sb.ToString());
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[ApiProxy] {uri.AbsolutePath}: {ex.Message}");
            var offline = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(
                "{\"error\":\"unreachable\",\"message\":\"Couldn\u2019t reach Plajah. Check your internet connection and try again.\"}"));
            args.Response = core.Environment.CreateWebResourceResponse(
                offline.AsRandomAccessStream(), 502, "Bad Gateway",
                "Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\n" + ApiRelay.ResponseHeaders(Array.Empty<string>()));
        }
        finally
        {
            deferral.Complete();
        }
    }

    private void ServeLiveFrame(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs args, Uri reqUri)
    {
        string id = ""; int width = 320;
        foreach (var part in reqUri.Query.TrimStart('?').Split('&'))
        {
            var kv = part.Split('=', 2);
            if (kv.Length < 2) continue;
            if (kv[0] == "id") id = Uri.UnescapeDataString(kv[1]);
            else if (kv[0] == "w" && int.TryParse(kv[1], out var w)) width = w;
        }
        var jpeg = _ndiRecv.LatestJpeg(id, width);
        if (jpeg == null)
        {
            args.Response = core.Environment.CreateWebResourceResponse(null, 204, "No Frame", "Access-Control-Allow-Origin: *\r\nCache-Control: no-store");
            return;
        }
        var ms = new InMemoryRandomAccessStream();
        using (var writer = new DataWriter(ms.GetOutputStreamAt(0))) { writer.WriteBytes(jpeg); writer.StoreAsync().AsTask().Wait(); writer.DetachStream(); }
        ms.Seek(0);
        args.Response = core.Environment.CreateWebResourceResponse(ms, 200, "OK", "Content-Type: image/jpeg\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store");
    }

    /// <summary>Once a second while any network output exists: push their status when it changed (and every 5 s).</summary>
    private void EnsureProgramOutTimer()
    {
        if (_programOutTimer != null) { PushProgramOutStatus(force: true); return; }
        long ticks = 0;
        _programOutTimer = DispatcherQueue.CreateTimer();
        _programOutTimer.Interval = TimeSpan.FromMilliseconds(1000);
        _programOutTimer.Tick += (_, _) => PushProgramOutStatus(force: ++ticks % 5 == 0);
        _programOutTimer.Start();
        PushProgramOutStatus(force: true);
    }

    private void PushProgramOutStatus(bool force)
    {
        if (_programOutHub == null) return;
        var status = _programOutHub.Status();
        var json = JsonSerializer.Serialize(status);
        // Frame counters always move; compare the rest so an idle status doesn't spam the page.
        var key = System.Text.RegularExpressions.Regex.Replace(json, "\"(framesSent|droppedFrames|frames|lastFrameAgeMs|bitrateKbps|fps)\":[-\\d.]+", "");
        if (!force && key == _programOutLastStatus) return;
        _programOutLastStatus = key;
        PostNativeMessage("PROGRAM_OUT_STATUS", status);
    }

    /// <summary>~15x a second while an ASIO capture runs: per-input peaks for Chora's input meters.</summary>
    private void EnsureAsioLevelTimer()
    {
        if (_asioLevelTimer != null) return;
        _asioLevelTimer = DispatcherQueue.CreateTimer();
        _asioLevelTimer.Interval = TimeSpan.FromMilliseconds(66);
        _asioLevelTimer.Tick += (_, _) =>
        {
            if (!_asioRec.IsRunning) return;
            PostNativeMessage("ASIO_LEVELS", new { takeId = _asioRec.TakeId, inputs = _asioRec.Inputs, peaks = _asioRec.TakePeaks() });
        };
        _asioLevelTimer.Start();
    }

    /// <summary>~10x a second: every live input's audio levels + status, for the tiles' meters.</summary>
    private void EnsureLiveLevelTimer()
    {
        if (_liveLevelTimer != null) return;
        _ndiRecv.Post = json => DispatcherQueue.TryEnqueue(() => { try { Web.CoreWebView2?.PostWebMessageAsString(json); } catch { } });
        long ticks = 0;
        _liveLevelTimer = DispatcherQueue.CreateTimer();
        _liveLevelTimer.Interval = TimeSpan.FromMilliseconds(100);
        _liveLevelTimer.Tick += (_, _) =>
        {
            if (++ticks % 50 == 0) _ndiRecv.Sweep();
            var levels = _ndiRecv.LevelsSnapshot();
            if (levels != null) PostNativeMessage("LIVE_INPUT_LEVELS", new { levels });
        };
        _liveLevelTimer.Start();
    }

    private void PostNativeMessage(string type, object payload)
    {
        if (Web.CoreWebView2 is null) return;
        try
        {
            var node = System.Text.Json.JsonSerializer.SerializeToNode(payload) as System.Text.Json.Nodes.JsonObject ?? new System.Text.Json.Nodes.JsonObject();
            node["type"] = type;
            Web.CoreWebView2.PostWebMessageAsString(node.ToJsonString());
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[PostNativeMessage] Error: {ex.Message}");
        }
    }

    private void SaveWindowBounds()
    {
        if (_appWindow is null) return;

        // Never save bounds if the window is minimized or in an invalid state
        if (_appWindow.Presenter is OverlappedPresenter presenter && presenter.State == OverlappedPresenterState.Minimized)
            return;

        int width = _appWindow.Size.Width;
        int height = _appWindow.Size.Height;
        int posX = _appWindow.Position.X;
        int posY = _appWindow.Position.Y;

        // Ensure realistic, visible dimensions (never save collapsed or offscreen coordinates)
        if (width < 960 || height < 600 || posX < -2000 || posY < -2000)
            return;

        try
        {
            var s = ApplicationData.Current.LocalSettings.Values;
            s["winX"] = posX;
            s["winY"] = posY;
            s["winW"] = width;
            s["winH"] = height;
        }
        catch { }
    }

    private void RestoreWindowBounds()
    {
        if (_appWindow is null) return;

        if (_appWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.IsResizable = true;
            presenter.IsMaximizable = true;
            if (presenter.State == OverlappedPresenterState.Minimized)
            {
                presenter.Restore();
            }
        }

        bool restored = false;
        try
        {
            var s = ApplicationData.Current.LocalSettings.Values;
            if (s.TryGetValue("winW", out var w) && s.TryGetValue("winH", out var h)
                && s.TryGetValue("winX", out var x) && s.TryGetValue("winY", out var y))
            {
                int width = Convert.ToInt32(w);
                int height = Convert.ToInt32(h);
                int posX = Convert.ToInt32(x);
                int posY = Convert.ToInt32(y);

                // Strictly validate dimensions: Must be at least 960x600 and within visible screen space
                if (width >= 960 && height >= 600 && posX > -2000 && posY > -2000 && posX < 40000 && posY < 40000)
                {
                    // A saved position from a monitor that is gone (or rearranged) can leave the title bar
                    // above or beside every screen. Pull it fully inside the nearest display's work area.
                    var fitted = FitIntoVisibleWorkArea(new Windows.Graphics.RectInt32(posX, posY, width, height));
                    _appWindow.MoveAndResize(fitted);
                    restored = true;
                }
                else
                {
                    // Clean up poisoned/corrupted local settings
                    s.Remove("winW");
                    s.Remove("winH");
                    s.Remove("winX");
                    s.Remove("winY");
                }
            }
        }
        catch { }

        if (!restored)
        {
            CenterAndSizeDefaultWindow();
        }
    }

    /// <summary>
    /// Clamp a window rect into the work area of the display it overlaps most (or the primary display),
    /// so the title bar can never be stranded off-screen. Size is shrunk only if it exceeds the work area.
    /// </summary>
    private static Windows.Graphics.RectInt32 FitIntoVisibleWorkArea(Windows.Graphics.RectInt32 r)
    {
        try
        {
            var area = DisplayArea.GetFromRect(r, DisplayAreaFallback.Nearest) ?? DisplayArea.Primary;
            var wa = area.WorkArea;
            int w = Math.Min(r.Width, wa.Width);
            int h = Math.Min(r.Height, wa.Height);
            int x = Math.Min(Math.Max(r.X, wa.X), wa.X + wa.Width - w);
            int y = Math.Min(Math.Max(r.Y, wa.Y), wa.Y + wa.Height - h);
            return new Windows.Graphics.RectInt32(x, y, w, h);
        }
        catch { return r; }
    }

    private void CenterAndSizeDefaultWindow()
    {
        if (_appWindow is null) return;

        try
        {
            var hwnd = WindowNative.GetWindowHandle(this);
            var wndId = Win32Interop.GetWindowIdFromWindow(hwnd);
            var displayArea = DisplayArea.GetFromWindowId(wndId, DisplayAreaFallback.Primary);
            if (displayArea != null)
            {
                var workArea = displayArea.WorkArea;
                int targetW = Math.Min(1440, Math.Max(960, workArea.Width - 100));
                int targetH = Math.Min(900, Math.Max(600, workArea.Height - 80));
                int targetX = workArea.X + (workArea.Width - targetW) / 2;
                int targetY = workArea.Y + (workArea.Height - targetH) / 2;
                _appWindow.MoveAndResize(new Windows.Graphics.RectInt32(targetX, targetY, targetW, targetH));
                return;
            }
        }
        catch { }

        _appWindow.Resize(new Windows.Graphics.SizeInt32(1440, 900));
    }

    // ── Native AI Model Storage (Separate Drive & Custom Path Support) ─────
    private string GetPlajahModelStorageRoot()
    {
        try
        {
            var custom = Windows.Storage.ApplicationData.Current.LocalSettings.Values["Plajah_ModelStorageDirectory"] as string;
            if (!string.IsNullOrWhiteSpace(custom) && Directory.Exists(custom))
            {
                return custom;
            }
        }
        catch { }

        // Prioritize dedicated storage on Drive D to preserve system drive space
        string dPlajahModels = @"D:\Plajah Models";
        if (Directory.Exists(dPlajahModels)) return dPlajahModels;

        string dPlajahAiModels = @"D:\Plajah AI Models";
        if (Directory.Exists(dPlajahAiModels)) return dPlajahAiModels;

        // If Drive D exists, automatically initialize D:\Plajah Models
        if (Directory.Exists(@"D:\"))
        {
            try
            {
                Directory.CreateDirectory(dPlajahModels);
                return dPlajahModels;
            }
            catch { }
        }

        string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string defaultRoot = Path.Combine(appData, "Plajah", "Models");
        if (!Directory.Exists(defaultRoot)) Directory.CreateDirectory(defaultRoot);
        return defaultRoot;
    }

    private object GetModelStorageInfo(string modelsRoot)
    {
        try
        {
            var rootDir = Path.GetPathRoot(modelsRoot);
            var drive = new DriveInfo(rootDir ?? "C:\\");
            double freeGb = Math.Round(drive.AvailableFreeSpace / (1024.0 * 1024.0 * 1024.0), 1);
            double totalGb = Math.Round(drive.TotalSize / (1024.0 * 1024.0 * 1024.0), 1);
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            bool isCustom = !modelsRoot.StartsWith(appData, StringComparison.OrdinalIgnoreCase);

            return new
            {
                success = true,
                path = modelsRoot,
                driveName = drive.Name,
                driveLabel = drive.VolumeLabel,
                freeSpaceBytes = drive.AvailableFreeSpace,
                freeSpaceGb = freeGb,
                totalSpaceBytes = drive.TotalSize,
                totalSpaceGb = totalGb,
                isCustomDrive = isCustom
            };
        }
        catch (Exception ex)
        {
            return new
            {
                success = true,
                path = modelsRoot,
                driveName = "C:\\",
                driveLabel = "System",
                freeSpaceBytes = 50L * 1024 * 1024 * 1024,
                freeSpaceGb = 50.0,
                totalSpaceBytes = 512L * 1024 * 1024 * 1024,
                totalSpaceGb = 512.0,
                isCustomDrive = false,
                error = ex.Message
            };
        }
    }

    // ── Native Activation & Media File Launching ───────────────────────────
    private string? _pendingActivationJson = null;
    private string? _pendingFolderMapping = null;
    // Retained copy of the cold-start file payload, served on request (GET_LAUNCH_MEDIA).
    private string? _launchMediaJson = null;
    // Experience tile slug (--experience=chora …) awaiting the first navigation.
    private string? _launchExperience = null;
    /// <summary>Org id from a plajah://org/&lt;id&gt; shortcut on first launch → ?org= on navigate.</summary>
    private string? _launchOrg = null;
    private bool _firstActivationHandled = false;

    /// <summary>
    /// Experience Start tiles are extra &lt;Application&gt; entries in Package.appxmanifest that run
    /// this same exe with uap10:Parameters="--experience=&lt;slug&gt;". Read it from the activation
    /// (redirected launches) or the process command line (first launch).
    /// </summary>
    private static string? ParseExperience(Microsoft.Windows.AppLifecycle.AppActivationArguments? args, bool includeProcessArgs)
    {
        var sources = new List<string>();
        if (args?.Kind == Microsoft.Windows.AppLifecycle.ExtendedActivationKind.Launch &&
            args.Data is Windows.ApplicationModel.Activation.ILaunchActivatedEventArgs launch &&
            !string.IsNullOrEmpty(launch.Arguments))
        {
            sources.AddRange(launch.Arguments.Split(' ', StringSplitOptions.RemoveEmptyEntries));
        }
        // Only on the first activation: a later redirected launch (e.g. the plain Plajah tile) must
        // not re-read the command line THIS process was originally started with.
        if (includeProcessArgs) sources.AddRange(Environment.GetCommandLineArgs().Skip(1));
        foreach (var raw in sources)
        {
            var a = raw.Trim('"');
            const string prefix = "--experience=";
            if (a.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                var slug = a.Substring(prefix.Length).Trim().ToLowerInvariant();
                if (System.Text.RegularExpressions.Regex.IsMatch(slug, "^[a-z_-]{1,32}$")) return slug;
            }
        }
        return null;
    }

    public void BringToFront()
    {
        var hwnd = WindowNative.GetWindowHandle(this);
        var wndId = Win32Interop.GetWindowIdFromWindow(hwnd);
        AppWindow.GetFromWindowId(wndId).Show(true);
        SetForegroundWindow(hwnd);
    }

    public void HandleActivationArgs(Microsoft.Windows.AppLifecycle.AppActivationArguments? args)
    {
        try
        {
            string? targetFilePath = null;
            if (args != null && args.Kind == Microsoft.Windows.AppLifecycle.ExtendedActivationKind.File)
            {
                if (args.Data is Windows.ApplicationModel.Activation.IFileActivatedEventArgs fileArgs && fileArgs.Files?.Count > 0)
                {
                    targetFilePath = fileArgs.Files[0].Path;
                }
            }

            if (string.IsNullOrEmpty(targetFilePath))
            {
                var cmdArgs = Environment.GetCommandLineArgs();
                if (cmdArgs.Length > 1 && File.Exists(cmdArgs[1]))
                {
                    targetFilePath = cmdArgs[1];
                }
            }

            if (!string.IsNullOrEmpty(targetFilePath) && File.Exists(targetFilePath))
            {
                ActivateMediaFile(targetFilePath);
                return;
            }

            // A church / org desktop shortcut: plajah://org/<id> (OrgShortcuts.cs).
            if (args?.Kind == Microsoft.Windows.AppLifecycle.ExtendedActivationKind.Protocol &&
                args.Data is Windows.ApplicationModel.Activation.IProtocolActivatedEventArgs proto)
            {
                var orgId = OrgShortcuts.ParseOrgUri(proto.Uri);
                _firstActivationHandled = true;
                if (orgId != null)
                {
                    if (Web.CoreWebView2 != null) PostNativeMessage("LAUNCH_ORG", new { orgId });
                    else _launchOrg = orgId;
                }
                return;
            }

            var experience = ParseExperience(args, includeProcessArgs: !_firstActivationHandled);
            _firstActivationHandled = true;
            if (experience != null)
            {
                if (Web.CoreWebView2 != null)
                    PostNativeMessage("LAUNCH_EXPERIENCE", new { experience });   // live window → App.tsx setView
                else
                    _launchExperience = experience;                               // first launch → ?view= on navigate
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[Plajah Activation] Error: {ex.Message}");
        }
    }

    public void ActivateMediaFile(string filePath)
    {
        try
        {
            var folder = Path.GetDirectoryName(filePath);
            if (string.IsNullOrEmpty(folder)) return;
            _pendingFolderMapping = folder;

            var imageExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".tiff", ".tif", ".ico", ".svg", ".heic", ".dng", ".raw"
            };
            var videoExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                ".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mpg", ".mpeg", ".wmv", ".flv", ".ts", ".m2ts", ".vob", ".ogv", ".3gp"
            };
            var audioExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                ".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".aiff", ".aif", ".wma", ".opus", ".alac"
            };

            string DetectMediaKind(string ext)
            {
                if (videoExtensions.Contains(ext)) return "VIDEO";
                if (audioExtensions.Contains(ext)) return "AUDIO";
                if (imageExtensions.Contains(ext)) return "IMAGE";
                return "UNKNOWN";
            }

            var activeFi = new FileInfo(filePath);
            var activeKind = DetectMediaKind(activeFi.Extension);

            try
            {
                if (activeKind == "VIDEO") this.Title = $"Plajah Video Player - {activeFi.Name}";
                else if (activeKind == "AUDIO") this.Title = $"Plajah Chora - {activeFi.Name}";
                else if (activeKind == "IMAGE") this.Title = $"Plajah Photo Viewer - {activeFi.Name}";
            }
            catch { }

            var activeRelPath = Path.GetRelativePath(folder, filePath).Replace('\\', '/');
            var activeFileObj = new
            {
                name = activeFi.Name,
                fullPath = activeFi.FullName,
                folderPath = folder,
                relativePath = activeRelPath,
                size = activeFi.Length,
                lastModified = new DateTimeOffset(activeFi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                url = $"https://localmedia.plajah/{Uri.EscapeDataString(activeRelPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(activeFi.FullName)}",
                mediaKind = activeKind
            };

            object BuildPayload()
            {
                var siblingFiles = new List<object>();
                var dirInfo = new DirectoryInfo(folder);
                foreach (var fi in dirInfo.EnumerateFiles("*", SearchOption.TopDirectoryOnly))
                {
                    var siblingKind = DetectMediaKind(fi.Extension);
                    if (siblingKind != "UNKNOWN")
                    {
                        var relPath = Path.GetRelativePath(folder, fi.FullName).Replace('\\', '/');
                        siblingFiles.Add(new
                        {
                            name = fi.Name,
                            fullPath = fi.FullName,
                            folderPath = folder,
                            relativePath = relPath,
                            size = fi.Length,
                            lastModified = new DateTimeOffset(fi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                            url = $"https://localmedia.plajah/{Uri.EscapeDataString(relPath).Replace("%2F", "/")}?path={Uri.EscapeDataString(fi.FullName)}",
                            mediaKind = siblingKind
                        });
                    }
                }
                return new
                {
                    type = "OPEN_MEDIA_FILE",
                    mediaKind = activeKind,
                    activeFile = activeFileObj,
                    folderFiles = siblingFiles
                };
            }

            if (Web.CoreWebView2 != null)
            {
                // Live window: scan the folder (can be thousands of files, or a slow drive) off the UI thread.
                System.Threading.Tasks.Task.Run(() =>
                {
                    try { PostNativeMessageOffThread("OPEN_MEDIA_FILE", BuildPayload()); }
                    catch (Exception ex) { System.Diagnostics.Debug.WriteLine($"[Plajah ActivateMediaFile] scan: {ex.Message}"); }
                });
            }
            else
            {
                // First launch: the page reads this before it loads, so it has to be ready now.
                _pendingActivationJson = JsonSerializer.Serialize(BuildPayload());
                _launchMediaJson = _pendingActivationJson;
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[Plajah ActivateMediaFile] Error: {ex.Message}");
        }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr hWnd);

    private const int SW_MINIMIZE = 6;
    private const int SW_MAXIMIZE = 3;
    private const int SW_RESTORE = 9;

    private const int WM_NCLBUTTONDOWN = 0xA1;
    private const int HTCAPTION = 0x2;

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto)]
    private static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);

    private const int SPI_SETDESKWALLPAPER = 20;
    private const int SPIF_UPDATEINIFILE = 0x01;
    private const int SPIF_SENDCHANGE = 0x02;

    private sealed class SlicedStream : Stream
    {
        private readonly FileStream _baseStream;
        private readonly long _start;
        private readonly long _length;
        private long _position;

        public SlicedStream(FileStream baseStream, long start, long length)
        {
            _baseStream = baseStream;
            _start = start;
            _length = length;
            _position = 0;
            _baseStream.Seek(_start, SeekOrigin.Begin);
        }

        public override bool CanRead => _baseStream.CanRead;
        public override bool CanSeek => true;
        public override bool CanWrite => false;
        public override long Length => _length;
        public override long Position
        {
            get => _position;
            set => Seek(value, SeekOrigin.Begin);
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            if (_position >= _length) return 0;
            var toRead = (int)Math.Min(count, _length - _position);
            _baseStream.Seek(_start + _position, SeekOrigin.Begin);
            var read = _baseStream.Read(buffer, offset, toRead);
            _position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long newPos = origin switch
            {
                SeekOrigin.Begin => offset,
                SeekOrigin.Current => _position + offset,
                SeekOrigin.End => _length + offset,
                _ => throw new ArgumentOutOfRangeException(nameof(origin))
            };
            if (newPos < 0 || newPos > _length) throw new IOException("Seek out of bounds");
            _position = newPos;
            _baseStream.Seek(_start + _position, SeekOrigin.Begin);
            return _position;
        }

        public override void Flush() => _baseStream.Flush();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing) _baseStream.Dispose();
            base.Dispose(disposing);
        }
    }
}

