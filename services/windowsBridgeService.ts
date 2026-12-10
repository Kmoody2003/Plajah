import { CANVAS_BRAND } from './tela/telaBrand';
/**
 * windowsBridgeService.ts — web-side WebView2 bridge for Plajah on Windows.
 *
 * Detected automatically when running inside the WinUI 3 WebView2 shell via
 * the window.__PLAJAH_WINUI__ flag injected by MainWindow.xaml.cs.
 *
 * Two-way communication:
 *   Web → Native  : window.chrome.webview.postMessage(JSON)
 *   Native → Web  : window.chrome.webview.addEventListener('message', …)
 *   Web → Native  : window.chrome.webview.hostObjects.plajahNative.<method>()
 */

// ── Platform detection ──────────────────────────────────────────────────────
export function isWindowsApp(): boolean {
  if (typeof window === 'undefined') return false;
  return !!(
    (window as any).__PLAJAH_WINUI__ ||
    (window as any).__PLAJAH_PLATFORM__ === 'windows' ||
    (window as any).chrome?.webview
  );
}

export function getWindowsPlatform(): string {
  return typeof window !== 'undefined' ? ((window as any).__PLAJAH_PLATFORM__ ?? 'web') : 'server';
}

// ── Post a message to the native host ─────────────────────────────────────
export function postToNative(msg: object): void {
  try {
    (window as any).chrome?.webview?.postMessage(JSON.stringify(msg));
  } catch (e) {
    console.warn('[WindowsBridge] postToNative failed:', e);
  }
}

/** Public export of the native bridge message sender. */
export const postNativeMessage = postToNative;

/** Initiate native Windows window move/drag loop on pointerdown */
export function startWindowDrag(): void {
  postToNative({ type: 'WINDOW_DRAG' });
}

/**
 * Tell the Windows app whether the web toolbar's own minimize / maximize / close buttons are showing.
 * While they are, the app hides Windows' caption buttons (they used to float over the page); when they
 * aren't, the app gives the system buttons their own strip above the page.
 */
export function setWebWindowControls(visible: boolean): void {
  postToNative({ type: 'WINDOW_WEB_CONTROLS', visible });
}

/** Minimize native window */
export function minimizeWindow(): void {
  postToNative({ type: 'WINDOW_MINIMIZE' });
}

/** Maximize or restore native window */
export function maximizeWindow(): void {
  postToNative({ type: 'WINDOW_MAXIMIZE' });
}

/** Restore native window from maximized state */
export function restoreWindow(): void {
  postToNative({ type: 'WINDOW_RESTORE' });
}

/** Close native window */
export function closeWindow(): void {
  postToNative({ type: 'WINDOW_CLOSE' });
}

/** Toggle full-screen mode on native window */
export function toggleNativeFullscreen(): void {
  postToNative({ type: 'WINDOW_FULLSCREEN_TOGGLE' });
}

/** Set full-screen mode explicitly */
export function setNativeFullscreen(fullscreen: boolean): void {
  postToNative({ type: 'WINDOW_FULLSCREEN_SET', fullscreen });
}

/** Request current window state (isMaximized, isFullscreen) */
export function requestWindowState(): void {
  postToNative({ type: 'GET_WINDOW_STATE' });
}

// ── Native host object (COM proxy, async-friendly) ───────────────────────
function getNativeHost(): any {
  return (window as any).chrome?.webview?.hostObjects?.plajahNative ?? null;
}

// ── Notifications ─────────────────────────────────────────────────────────
/**
 * Show a Windows toast notification.
 * Falls back to browser Notification API when not on Windows.
 */
export async function showNotification(
  title: string,
  body: string,
  deepLink?: string,
): Promise<void> {
  if (isWindowsApp()) {
    try {
      const host = getNativeHost();
      if (host) await host.showNotification(title, body, deepLink ?? '');
    } catch { /* host object call failed */ }
    return;
  }
  // Browser fallback
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

// ── Now-playing metadata → SMTC (lock screen + taskbar widget) ───────────
export interface TrackInfo {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  isPlaying: boolean;
  positionSeconds?: number;
  durationSeconds?: number;
}

export function updateNowPlaying(info: TrackInfo): void {
  postToNative({ type: 'TRACK_CHANGED', ...info, playing: info.isPlaying });
}

export function clearNowPlaying(): void {
  postToNative({ type: 'TRACK_CHANGED', title: null, playing: false });
}

export function updatePlaybackState(isPlaying: boolean): void {
  postToNative({ type: 'PLAYBACK_STATE', playing: isPlaying });
}

export interface WindowsHelloStatus {
  supported: boolean;
  available: boolean;
  reason: string;
}

export interface WindowsHelloResult {
  verified: boolean;
  reason: string;
}

/** Ask the WinUI shell whether Windows Hello is configured on this device. */
export function checkWindowsHello(): Promise<WindowsHelloStatus> {
  if (!isWindowsApp()) {
    return Promise.resolve({ supported: false, available: false, reason: 'not-windows-app' });
  }
  return requestNativeResponse<WindowsHelloStatus>('HELLO_CHECK', 'WINDOWS_HELLO_STATUS');
}

/** Show the OS biometric/PIN prompt. Hello never replaces Firebase identity. */
export function verifyWindowsHello(message?: string): Promise<WindowsHelloResult> {
  if (!isWindowsApp()) {
    return Promise.resolve({ verified: false, reason: 'not-windows-app' });
  }
  return requestNativeResponse<WindowsHelloResult>('HELLO_VERIFY', 'WINDOWS_HELLO_RESULT', { message });
}

export interface WindowsAccelerationProfile {
  architecture: string;
  video: {
    nvenc: boolean;
    nvdec: boolean;
    quickSync: boolean;
    oneVpl: boolean;
    qualcommMft?: boolean;
    arm64MediaFoundation?: boolean;
  };
  ai: { directMl: boolean; cudaRuntime: boolean; tensorRt: boolean; detectedProviders: string[] };
  hardware: {
    nvidiaDriver: boolean;
    intelMediaRuntime: boolean;
    npuRuntime: boolean;
    isArm64?: boolean;
    isQualcomm?: boolean;
    isSurfaceProX?: boolean;
    processorName?: string;
    systemModel?: string;
  };
  status: 'probe-only' | string;
}

/** Probe installed Windows acceleration runtimes without claiming initialization. */
export function getWindowsAccelerationProfile(): Promise<WindowsAccelerationProfile> {
  if (!isWindowsApp()) {
    return Promise.reject(new Error('Windows acceleration is unavailable outside the WinUI app'));
  }
  return requestNativeResponse<WindowsAccelerationProfile>('ACCELERATION_CHECK', 'ACCELERATION_PROFILE');
}

export interface GpuHardwareProfile {
  gpuName: string;
  dedicatedVramMb: number;
  hasCuda: boolean;
  hasNvenc: boolean;
  hasTensorRt: boolean;
  hasDirectMl: boolean;
  hasMaxine: boolean;
  architecture: string;
  status: string;
}

export interface StemSeparationResult {
  success: boolean;
  vocalsPath: string;
  drumsPath: string;
  bassPath: string;
  otherPath: string;
  message: string;
}

export interface LlmResponseResult {
  text: string;
  tokensUsed: number;
  backend: string;
  success: boolean;
}

/** Probe GPU hardware specifically for NVIDIA RTX, VRAM, and AI engine capabilities. */
export function getGpuHardwareProfile(): Promise<GpuHardwareProfile> {
  if (!isWindowsApp()) {
    return Promise.resolve({
      gpuName: 'Browser WebGPU/Software',
      dedicatedVramMb: 0,
      hasCuda: false,
      hasNvenc: false,
      hasTensorRt: false,
      hasDirectMl: false,
      hasMaxine: false,
      architecture: 'browser',
      status: 'web-fallback',
    });
  }
  return requestNativeResponse<GpuHardwareProfile>('AI_PROFILE_CHECK', 'AI_HARDWARE_PROFILE');
}

/** Execute Demucs 4-stem separation natively via WinUI shell. */
export function invokeNativeStemSeparation(
  audioPath: string,
  onProgress?: (p: number) => void,
): Promise<StemSeparationResult> {
  if (!isWindowsApp()) {
    return Promise.reject(new Error('Native stem separation only available in Windows app'));
  }
  if (onProgress) {
    const webview = (window as any).chrome?.webview;
    const progressHandler = (event: MessageEvent) => {
      try {
        const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (msg?.type === 'STEM_SEPARATION_PROGRESS' && typeof msg.progress === 'number') {
          onProgress(msg.progress);
        }
      } catch {}
    };
    webview?.addEventListener('message', progressHandler);
  }
  return requestNativeResponse<StemSeparationResult>(
    'STEM_SEPARATION_REQUEST',
    'STEM_SEPARATION_RESULT',
    { audioPath }
  );
}

export interface PersonaPlexPackageStatus {
  installed: boolean;
  modelPath?: string;
  downloadProgress?: number; // 0 - 100
  downloadState?: 'idle' | 'downloading' | 'verifying' | 'installed' | 'error';
  downloadSpeed?: string;
  bytesDownloaded?: number;
  totalBytes?: number;
  serviceRunning: boolean;
  port?: number;
  error?: string;
}

/** Query local PersonaPlex-7B on-device model and daemon status. */
export function queryPersonaPlexStatus(): Promise<PersonaPlexPackageStatus> {
  if (!isWindowsApp()) {
    return Promise.resolve({
      installed: false,
      downloadProgress: 0,
      downloadState: 'idle',
      serviceRunning: false,
    });
  }
  return requestNativeResponse<PersonaPlexPackageStatus>('PERSONAPLEX_STATUS_QUERY', 'PERSONAPLEX_STATUS_RESULT');
}

/** Begin background download of PersonaPlex-7B model weights via WinUI shell. */
export function startPersonaPlexDownload(
  onProgress?: (status: PersonaPlexPackageStatus) => void
): Promise<{ started: boolean }> {
  if (!isWindowsApp()) {
    return Promise.resolve({ started: false });
  }
  if (onProgress) {
    const webview = (window as any).chrome?.webview;
    const progressHandler = (event: MessageEvent) => {
      try {
        const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (msg?.type === 'PERSONAPLEX_DOWNLOAD_PROGRESS' && msg.status) {
          onProgress(msg.status);
        }
      } catch {}
    };
    webview?.addEventListener('message', progressHandler);
  }
  return requestNativeResponse<{ started: boolean }>('PERSONAPLEX_DOWNLOAD_START', 'PERSONAPLEX_DOWNLOAD_RESULT');
}

/** Cancel any active download of PersonaPlex model weights. */
export function cancelPersonaPlexDownload(): Promise<boolean> {
  if (!isWindowsApp()) return Promise.resolve(false);
  return requestNativeResponse<{ success: boolean }>('PERSONAPLEX_DOWNLOAD_CANCEL', 'PERSONAPLEX_DOWNLOAD_CANCEL_RESULT')
    .then(r => !!r?.success)
    .catch(() => false);
}

/** Launch the local PersonaPlex full-duplex speech daemon (PyTorch / CUDA / LibOpus on 127.0.0.1). */
export function launchPersonaPlexDaemon(): Promise<{ success: boolean; port: number; error?: string }> {
  if (!isWindowsApp()) {
    return Promise.resolve({ success: false, port: 0, error: 'Windows app required' });
  }
  return requestNativeResponse<{ success: boolean; port: number; error?: string }>(
    'PERSONAPLEX_DAEMON_LAUNCH',
    'PERSONAPLEX_DAEMON_LAUNCH_RESULT'
  );
}

/** Stop the local PersonaPlex full-duplex speech daemon. */
export function stopPersonaPlexDaemon(): Promise<boolean> {
  if (!isWindowsApp()) return Promise.resolve(false);
  return requestNativeResponse<{ success: boolean }>('PERSONAPLEX_DAEMON_STOP', 'PERSONAPLEX_DAEMON_STOP_RESULT')
    .then(r => !!r?.success)
    .catch(() => false);
}

/** Delete cached PersonaPlex model weights to free up disk space. */
export function deletePersonaPlexWeights(): Promise<boolean> {
  if (!isWindowsApp()) return Promise.resolve(false);
  return requestNativeResponse<{ success: boolean }>('PERSONAPLEX_DELETE_WEIGHTS', 'PERSONAPLEX_DELETE_WEIGHTS_RESULT')
    .then(r => !!r?.success)
    .catch(() => false);
}

/** One-shot reply from the app's on-device model (kept for Aria's prompt/system call shape). */
export function invokeNativeLlm(prompt: string, systemPrompt?: string): Promise<LlmResponseResult> {
  const messages: NativeChatMessage[] = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });
  return nativeLlmChat(messages).then((r) => ({ text: r.text, tokensUsed: r.tokensUsed, backend: `${r.model} · ${r.backend}`, success: r.success }));
}

// ── On-device language models (NativeLlmService in the WinUI app) ─────────────
// Desktop first: inside the app every AI feature runs its language model here — llama.cpp on the
// PC's GPU (Vulkan: NVIDIA RTX / AMD / Intel) with GGUF models on disk. Browsers fall back to
// in-browser models only when this isn't available.

export interface NativeChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface NativeLlmReply {
  requestId: string; success: boolean; text: string; model: string; backend: string;
  tokensUsed: number; seconds: number; error?: string | null;
}
export interface NativeLlmModel { key: string; label: string; present: boolean; path?: string | null; downloadable: boolean; loaded: boolean }
export interface NativeLlmStatus { models: NativeLlmModel[]; backend: string; gpu: string; modelDir: string; ready: boolean; vision?: boolean; visionDownloadBytes?: number }

let nativeLlmSeq = 0;

/** Chat with the app's on-device model. `signal` cancels the generation on the GPU. */
export function nativeLlmChat(
  messages: NativeChatMessage[],
  opts: { model?: string; maxTokens?: number; temperature?: number; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<NativeLlmReply> {
  if (!isWindowsApp()) return Promise.reject(new Error('On-device models run in the Plajah desktop app'));
  const requestId = `llm-${Date.now().toString(36)}-${++nativeLlmSeq}`;
  const cancel = () => postToNative({ type: 'LOCAL_LLM_CANCEL', requestId });
  opts.signal?.addEventListener('abort', cancel, { once: true });
  return requestNativeResponse<NativeLlmReply>('LOCAL_LLM_REQUEST', 'LOCAL_LLM_RESULT',
    { requestId, messages, model: opts.model, maxTokens: opts.maxTokens ?? 512, temperature: opts.temperature ?? 0.7 },
    (m) => m?.requestId === requestId,
    opts.timeoutMs ?? 10 * 60_000, // a cold load of a 7B model plus a long answer
  ).finally(() => opts.signal?.removeEventListener('abort', cancel));
}

export interface NativeLookReply { requestId: string; success: boolean; text: string; model: string; backend: string; seconds: number; loadSeconds: number; error?: string | null }

/**
 * Shows the app's vision model (Gemma 4 with its projector) one picture and asks about it. `prefill` starts
 * the answer; `unloadAfter` frees its memory at once for heavy work that follows.
 */
export function nativeLlmLook(
  image: string,
  prompt: string,
  opts: { prefill?: string; maxTokens?: number; unloadAfter?: boolean; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<NativeLookReply> {
  if (!isWindowsApp()) return Promise.reject(new Error('On-device models run in the Plajah desktop app'));
  const requestId = `look-${Date.now().toString(36)}-${++nativeLlmSeq}`;
  const cancel = () => postToNative({ type: 'LOCAL_LLM_CANCEL', requestId });
  opts.signal?.addEventListener('abort', cancel, { once: true });
  return requestNativeResponse<NativeLookReply>('LOCAL_LLM_LOOK', 'LOCAL_LLM_LOOK_RESULT',
    { requestId, image, prompt, prefill: opts.prefill ?? '', maxTokens: opts.maxTokens ?? 900, unloadAfter: !!opts.unloadAfter },
    (m) => m?.requestId === requestId,
    // A cold load is 40 to 50 s, the first picture ever adds about two minutes of GPU shader setup.
    opts.timeoutMs ?? 6 * 60_000,
  ).finally(() => opts.signal?.removeEventListener('abort', cancel));
}

/** Which models are on this PC, which can be downloaded, which is loaded. */
export function getNativeLlmStatus(): Promise<NativeLlmStatus> {
  if (!isWindowsApp()) return Promise.reject(new Error('On-device models run in the Plajah desktop app'));
  return requestNativeResponse<NativeLlmStatus>('LOCAL_LLM_STATUS', 'LOCAL_LLM_STATUS_RESULT');
}

/** Download a model into the app's model folder (resumes a partial download). */
export function downloadNativeLlmModel(key: string, onProgress?: (done: number, total: number) => void): Promise<{ success: boolean; path?: string; error?: string }> {
  if (!isWindowsApp()) return Promise.reject(new Error('On-device models run in the Plajah desktop app'));
  const webview = (window as any).chrome?.webview;
  const onMsg = (event: MessageEvent) => {
    try {
      const m = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (m?.type === 'LOCAL_LLM_DOWNLOAD_PROGRESS' && m.key === key) onProgress?.(m.done, m.total);
    } catch { /* not ours */ }
  };
  webview?.addEventListener('message', onMsg);
  return requestNativeResponse<{ success: boolean; path?: string; error?: string }>('LOCAL_LLM_DOWNLOAD', 'LOCAL_LLM_DOWNLOAD_RESULT',
    { key }, (m) => m?.key === key, 6 * 60 * 60_000)
    .finally(() => webview?.removeEventListener('message', onMsg));
}

/** Start the Tela 3D runtime (image → GLB on this PC's GPU); the app answers with the port it listens on. */
export function ensureNativeTela3d(): Promise<{ success: boolean; port: number; booting?: boolean; error?: string }> {
  if (!isWindowsApp()) return Promise.reject(new Error(`${CANVAS_BRAND} 3D runs in the Plajah desktop app`));
  return requestNativeResponse<{ success: boolean; port: number; booting?: boolean; error?: string }>('TELA3D_ENSURE', 'TELA3D_ENSURE_RESULT');
}

export function ensureNativeArgillaNpu(): Promise<{ success: boolean; port: number; booting?: boolean; needsInstall?: boolean; installMegabytes?: number; error?: string }> {
  if (!isWindowsApp()) return Promise.reject(new Error('The NPU engine runs in the Plajah desktop app'));
  return requestNativeResponse<{ success: boolean; port: number; booting?: boolean; needsInstall?: boolean; installMegabytes?: number; error?: string }>('ARGILLA_NPU_ENSURE', 'ARGILLA_NPU_ENSURE_RESULT');
}

/** Sets up the NPU engine's env and models on this PC. Reports each stage; a slow connection can take a while. */
export function installNativeArgillaNpu(onProgress?: (label: string, fraction: number) => void): Promise<{ success: boolean; error?: string }> {
  if (!isWindowsApp()) return Promise.reject(new Error('The NPU engine runs in the Plajah desktop app'));
  const stop = onNativeMessage((m: any) => { if (m?.type === 'ARGILLA_NPU_INSTALL_PROGRESS') onProgress?.(m.label, m.fraction); });
  return requestNativeResponse<{ success: boolean; error?: string }>('ARGILLA_NPU_INSTALL', 'ARGILLA_NPU_INSTALL_RESULT', {}, undefined, 2 * 60 * 60_000).finally(stop);
}

export interface WindowsVstPlugin {
  name: string;
  path: string;
  format: 'vst3' | string;
}

export async function listWindowsVstDirectories(): Promise<string[]> {
  if (!isWindowsApp()) return [];
  const result = await requestNativeResponse<{ directories: string[] }>(
    'VST_LIST_DIRECTORIES', 'VST_DIRECTORIES');
  return result.directories;
}

export async function addWindowsVstDirectory(path: string): Promise<string[]> {
  if (!isWindowsApp()) return [];
  const result = await requestNativeResponse<{ directories: string[] }>(
    'VST_ADD_DIRECTORY', 'VST_DIRECTORIES', { path });
  return result.directories;
}

export async function removeWindowsVstDirectory(path: string): Promise<string[]> {
  if (!isWindowsApp()) return [];
  const result = await requestNativeResponse<{ directories: string[] }>(
    'VST_REMOVE_DIRECTORY', 'VST_DIRECTORIES', { path });
  return result.directories;
}

export async function scanWindowsVst3(): Promise<WindowsVstPlugin[]> {
  if (!isWindowsApp()) return [];
  const result = await requestNativeResponse<{ plugins: WindowsVstPlugin[] }>(
    'VST_SCAN', 'VST_SCAN_RESULT');
  return result.plugins;
}

export interface WindowsAudioDevice {
  id: string;
  name: string;
  driverType: 'ASIO' | 'WASAPI_EXCLUSIVE' | 'WASAPI_SHARED' | 'DEFAULT';
  supportedSampleRates: number[];
  minBufferFrames: number;
  maxChannels: number;
  isDefault: boolean;
}

export async function listWindowsAudioDevices(): Promise<WindowsAudioDevice[]> {
  if (!isWindowsApp()) {
    return [
      {
        id: 'web:default',
        name: 'Standard System Audio Output',
        driverType: 'DEFAULT',
        supportedSampleRates: [44100, 48000],
        minBufferFrames: 256,
        maxChannels: 2,
        isDefault: true,
      },
    ];
  }
  const result = await requestNativeResponse<{ devices: WindowsAudioDevice[] }>(
    'AUDIO_DEVICE_LIST',
    'AUDIO_DEVICE_LIST_RESULT'
  );
  return result.devices;
}

export async function selectWindowsAudioDevice(
  deviceId: string,
  driverType: 'ASIO' | 'WASAPI_EXCLUSIVE' | 'WASAPI_SHARED' = 'WASAPI_EXCLUSIVE'
): Promise<boolean> {
  if (!isWindowsApp()) return true;
  const result = await requestNativeResponse<{ success: boolean }>(
    'AUDIO_DEVICE_SELECT',
    'AUDIO_DEVICE_SELECT_RESULT',
    { deviceId, driverType }
  );
  return result.success;
}

// ── Chora multitrack capture (native ASIO, AsioMultitrackRecorder.cs) ───────

export interface AsioDriverProbe {
  driver: string;
  ok: boolean;
  error?: string | null;
  inputs: number;
  outputs: number;
  inputNames: string[];
  sampleRates: number[];
}

export interface AsioTakeFile { input: number; path: string; url: string; frames: number }

export interface AsioTakeResult {
  ok: boolean;
  takeId: string;
  sampleRate: number;
  durationSec: number;
  droppedFrames: number;
  clippedInputs: number[];
  error?: string | null;
  files: AsioTakeFile[];
  /** Wall clock (unix ms) of the first driver callback, and that buffer's size in frames. */
  firstBufferMs: number;
  bufferFrames: number;
  /** The driver's reported input latency in frames (includes the buffer); 0 = not reported. */
  inputLatencyFrames?: number;
}

export async function listAsioDrivers(): Promise<string[]> {
  if (!isWindowsApp()) return [];
  const r = await requestNativeResponse<{ drivers: string[] }>('ASIO_DRIVERS', 'ASIO_DRIVERS_RESULT');
  return r.drivers || [];
}

export async function probeAsioDriver(driver: string): Promise<AsioDriverProbe> {
  return requestNativeResponse<AsioDriverProbe>('ASIO_PROBE', 'ASIO_PROBE_RESULT', { driver },
    (m) => m.driver === driver, 15_000);
}

/** Opens the driver and starts capture of 0-based `inputs`. `write: false` = meters only. */
export async function startAsioCapture(opts: { driver: string; inputs: number[]; sampleRate: number; takeId: string; write: boolean }):
  Promise<{ ok: boolean; takeId: string; startedAtMs?: number; inputs?: number[]; error?: string }> {
  return requestNativeResponse('ASIO_REC_START', 'ASIO_REC_START_RESULT', opts, (m) => m.takeId === opts.takeId, 15_000);
}

/** Stops the capture named `takeId` (a different running capture is left alone). */
export async function stopAsioCapture(takeId: string): Promise<AsioTakeResult> {
  return requestNativeResponse<AsioTakeResult>('ASIO_REC_STOP', 'ASIO_REC_STOP_RESULT', { takeId }, (m) => m.takeId === takeId, 15_000);
}

/** Per-input peaks (0..1) pushed ~15×/s while a capture runs. Returns an unsubscribe. */
export function onAsioLevels(fn: (m: { takeId: string; inputs: number[]; peaks: number[] }) => void): () => void {
  const webview = (window as any).chrome?.webview;
  if (!webview) return () => {};
  const h = (event: MessageEvent) => {
    let m: any;
    try { m = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
    if (m?.type === 'ASIO_LEVELS') fn(m);
  };
  webview.addEventListener('message', h);
  return () => webview.removeEventListener('message', h);
}

export interface WindowsPickedFile {
  name: string;
  relativePath?: string;
  fullPath: string;
  folderPath?: string;
  size: number;
  lastModified?: number;
  url: string;
  mediaKind?: 'IMAGE' | 'AUDIO' | 'VIDEO' | 'UNKNOWN';
  kind?: 'VIDEO' | 'AUDIO' | 'IMAGE';
}

export interface WindowsPickedFolderResult {
  cancelled: boolean;
  folderPath?: string;
  folderName?: string;
  files?: WindowsPickedFile[];
  error?: string;
}

export interface WindowsPickedFileResult {
  cancelled: boolean;
  name?: string;
  fullPath?: string;
  folderPath?: string;
  size?: number;
  lastModified?: number;
  url?: string;
  error?: string;
}

/**
 * Open native WinUI 3 FolderPicker to choose a folder.
 * Returns the folder path, folder name, and discovered media files with virtual URLs.
 */
export async function pickWindowsFolder(): Promise<WindowsPickedFolderResult | null> {
  if (!isWindowsApp()) return null;
  return requestNativeResponse<WindowsPickedFolderResult>('PICK_FOLDER', 'PICK_FOLDER_RESULT');
}

/**
 * Open native WinUI 3 FileOpenPicker to choose a file.
 * Returns the file path, metadata, and mapped virtual URL.
 */
export async function pickWindowsFile(): Promise<WindowsPickedFileResult | null> {
  if (!isWindowsApp()) return null;
  return requestNativeResponse<WindowsPickedFileResult>('PICK_FILE', 'PICK_FILE_RESULT');
}

/**
 * Read binary bytes for a local Windows file via native bridge.
 */
export async function readWindowsFileBytes(path: string): Promise<Uint8Array | null> {
  if (!isWindowsApp()) return null;
  const res = await requestNativeResponse<{ success: boolean; path: string; base64?: string }>(
    'READ_FILE_BYTES', 'READ_FILE_BYTES_RESULT', { path });
  if (res.success && res.base64) {
    const bin = atob(res.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  return null;
}

/**
 * Helper to convert a WindowsPickedFile into a DOM File object so it can be passed
 * directly into existing mediaStore / blob / relink pipelines.
 */
export async function convertWindowsPickedFileToFile(picked: WindowsPickedFile): Promise<File> {
  try {
    const resp = await fetch(picked.url);
    if (resp.ok) {
      const blob = await resp.blob();
      return new File([blob], picked.name, {
        type: blob.type || 'application/octet-stream',
        lastModified: picked.lastModified || Date.now(),
      });
    }
  } catch (e) {
    console.warn('[WindowsBridge] fetch virtual url failed, falling back to bridge bytes:', e);
  }

  // Fallback: read bytes via bridge
  const bytes = await readWindowsFileBytes(picked.fullPath);
  if (bytes) {
    return new File([bytes], picked.name, {
      lastModified: picked.lastModified || Date.now(),
    });
  }

  throw new Error(`Unable to read file content for ${picked.fullPath}`);
}


export interface WindowsLibraryScanResult {
  success: boolean;
  libraryType?: 'pictures' | 'videos' | 'music' | 'downloads' | 'desktop' | string;
  folderPath: string;
  folderName: string;
  files: WindowsPickedFile[];
  subfolders?: string[];
  error?: string;
}

/**
 * Automatically scan Windows KnownFolders (Pictures, Videos, Music, Downloads, Desktop)
 * or any arbitrary directory path on disk without requiring a dialog prompt.
 * Maps localmedia.plajah virtual host for high-speed streaming.
 */
export async function scanWindowsLibrary(
  libraryType: 'pictures' | 'videos' | 'music' | 'downloads' | 'desktop' | string = 'videos',
  folderPath?: string
): Promise<WindowsLibraryScanResult> {
  if (!isWindowsApp()) {
    return {
      success: false,
      libraryType,
      folderPath: folderPath || '',
      folderName: '',
      files: [],
      error: 'Not running in Windows application shell'
    };
  }
  // Every scan carries its own id and only accepts the answer with that id. Without it, two
  // folders scanned back to back took each other's results (Music showing up in Videos).
  // Older shells don't echo the id; for those, match on the folder that was asked for.
  const requestId = `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return requestNativeResponse<WindowsLibraryScanResult>(
    'SCAN_WINDOWS_LIBRARY',
    'SCAN_WINDOWS_LIBRARY_RESULT',
    { libraryType, folderPath, requestId },
    (m: any) => {
      if (m.requestId) return m.requestId === requestId;
      const norm = (p?: string) => (p || '').replace(/[\\/]+$/, '').toLowerCase();
      if (folderPath) return norm(m.folderPath) === norm(folderPath);
      return !m.libraryType || m.libraryType === String(libraryType).toLowerCase();
    },
  );
}

/** Windows' own cached shell thumbnail for a local photo/video (instant; no full-file decode). */
export function shellThumbUrl(fullPath: string, size = 256): string {
  return `https://localmedia.plajah/__thumb?size=${size}&path=${encodeURIComponent(fullPath)}`;
}

/**
 * Open Windows File Explorer and highlight/select the specified file or directory.
 */
export async function showInExplorer(filePath: string): Promise<boolean> {
  if (!isWindowsApp() || !filePath) return false;
  try {
    const res = await requestNativeResponse<{ success: boolean; filePath: string }>(
      'SHOW_IN_EXPLORER',
      'SHOW_IN_EXPLORER_RESULT',
      { filePath }
    );
    return !!res?.success;
  } catch {
    return false;
  }
}

/**
 * Set a local photo file as Windows Desktop Wallpaper.
 */
export async function setAsWallpaper(filePath: string): Promise<boolean> {
  if (!isWindowsApp() || !filePath) return false;
  try {
    const res = await requestNativeResponse<{ success: boolean; filePath: string }>(
      'SET_AS_WALLPAPER',
      'SET_AS_WALLPAPER_RESULT',
      { filePath }
    );
    return !!res?.success;
  } catch {
    return false;
  }
}

/**
 * Safely delete a local file on Windows.
 */
export async function deleteLocalFile(filePath: string): Promise<boolean> {
  if (!isWindowsApp() || !filePath) return false;
  try {
    const res = await requestNativeResponse<{ success: boolean; filePath: string }>(
      'DELETE_FILE',
      'DELETE_FILE_RESULT',
      { filePath }
    );
    return !!res?.success;
  } catch {
    return false;
  }
}

export interface SaveImageResult {
  success: boolean;
  originalPath?: string;
  savedPath?: string;
  fileName?: string;
  size?: number;
  lastModified?: number;
  url?: string;
  error?: string;
}

/**
 * Save image base64 data directly to a local Windows file (overwrite original or save copy).
 */
export async function saveLocalImageFile(
  filePath: string,
  base64Data: string,
  overwrite: boolean = false
): Promise<SaveImageResult> {
  if (!isWindowsApp() || !filePath || !base64Data) {
    return { success: false, error: 'Windows app bridge required' };
  }
  return requestNativeResponse<SaveImageResult>(
    'SAVE_IMAGE_FILE',
    'SAVE_IMAGE_FILE_RESULT',
    { filePath, base64Data, overwrite }
  );
}

// ── Pro Studio Platform Engine (Fabula, Melos, Pixels, Ambo, Tela) ────────
export interface StudioDisplayInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  isPrimary: boolean;
  workAreaWidth?: number;
  workAreaHeight?: number;
  left?: number;
  top?: number;
  scaleFactor?: number;
  refreshRate?: number;
  aspectRatio?: string;
  resolutionLabel?: string;
}

/**
 * Enumerate connected displays on Windows for Studio Clean-Feed routing and Ambo output auto-detection.
 */
export async function getStudioDisplays(): Promise<StudioDisplayInfo[]> {
  if (!isWindowsApp()) return [];
  try {
    const res = await requestNativeResponse<{ displays: StudioDisplayInfo[] }>(
      'STUDIO_DISPLAYS_QUERY', 'STUDIO_DISPLAYS_RESULT');
    return res?.displays || [];
  } catch {
    return [];
  }
}

export interface StudioCleanFeedOptions {
  displayIndex?: number;
  feedUrl: string;
  title?: string;
  width?: number;
  height?: number;
}

/**
 * Open full-screen hardware Clean-Feed monitor on secondary display.
 * Used by Fabula (video monitor), Pixels (motion graphics), and Ambo (live broadcast).
 */
export async function openStudioCleanFeed(options: StudioCleanFeedOptions): Promise<boolean> {
  if (!isWindowsApp()) return false;
  try {
    const res = await requestNativeResponse<{ active: boolean; displayIndex: number }>(
      'STUDIO_CLEAN_FEED_OPEN', 'STUDIO_CLEAN_FEED_STATUS', options);
    return !!res?.active;
  } catch {
    return false;
  }
}

/**
 * Close active Studio Clean-Feed window.
 */
export function closeStudioCleanFeed(): void {
  if (!isWindowsApp()) return;
  postToNative({ type: 'STUDIO_CLEAN_FEED_CLOSE' });
}

export interface DiscoveredNdiStream {
  id: string;
  name: string;
  url: string;
  machineName: string;
  streamName: string;
  width: number;
  height: number;
  fps: number;
  status: string;
  discoveryMethod: string;
}

/**
 * Perform a direct NDI scan across LAN and NDI 6 runtime via WinUI shell.
 */
export async function scanWindowsNdiStreams(): Promise<DiscoveredNdiStream[]> {
  if (!isWindowsApp()) return [];
  try {
    const res = await requestNativeResponse<{ streams: DiscoveredNdiStream[] }>(
      'NDI_SCAN_REQUEST', 'NDI_SCAN_RESULT');
    return res?.streams || [];
  } catch {
    return [];
  }
}

export type TaskbarProgressState = 'normal' | 'indeterminate' | 'error' | 'paused' | 'none';

/**
 * Update Windows Taskbar export/render progress bar.
 * Used by Fabula (render queue), Melos (audio bounce), Pixels (scene render), Tela (export).
 */
export function setStudioTaskbarProgress(progress: number, state: TaskbarProgressState = 'normal'): void {
  if (!isWindowsApp()) return;
  postToNative({ type: 'STUDIO_TASKBAR_PROGRESS', progress, state });
}

export interface ThumbnailResultItem {
  filePath: string;
  dataUrl?: string;
  success: boolean;
}

/**
 * Hardware-accelerated batch thumbnail extraction for video and audio files using Windows Media Foundation.
 * Bypasses browser HTML video decoder caps; extracts instant poster frames directly from disk cache.
 */
export async function extractStudioThumbnails(paths: string[], targetSize: number = 320): Promise<ThumbnailResultItem[]> {
  if (!isWindowsApp() || !paths.length) return [];
  try {
    const res = await requestNativeResponse<{ thumbnails: ThumbnailResultItem[] }>(
      'STUDIO_EXTRACT_THUMBNAILS', 'STUDIO_EXTRACT_THUMBNAILS_RESULT', { paths, targetSize });
    return res?.thumbnails || [];
  } catch {
    return [];
  }
}

/** DWG -> DXF through ACadSharp in the desktop app (services/cad/engines.ts). Bytes travel as base64. */
export function nativeDwgToDxf(base64: string): Promise<{ id: string; success: boolean; dxf?: string; version?: string; notes?: string[]; error?: string }> {
  const id = `dwg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return requestNativeResponse('CAD_DWG_TO_DXF', 'CAD_DWG_TO_DXF_RESULT', { id, data: base64 }, m => m?.id === id, 120_000);
}

export function requestNativeResponse<T>(requestType: string, responseType: string, payload: object = {}, matches?: (message: any) => boolean, timeoutMs = 30_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const webview = (window as any).chrome?.webview;
    if (!webview) {
      reject(new Error('Windows WebView2 bridge is unavailable'));
      return;
    }
    const timeout = window.setTimeout(() => {
      webview.removeEventListener('message', onMessage);
      reject(new Error(`Windows native request timed out: ${requestType}`));
    }, timeoutMs);
    const onMessage = (event: MessageEvent) => {
      let message: any;
      try {
        message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (message?.type !== responseType) return;
      if (matches && !matches(message)) return; // another request's answer
      window.clearTimeout(timeout);
      webview.removeEventListener('message', onMessage);
      resolve(message as T);
    };
    webview.addEventListener('message', onMessage);
    postToNative({ type: requestType, ...payload });
  });
}

// ── Page context → title bar ──────────────────────────────────────────────
export function setPageTitle(title: string): void {
  if (!isWindowsApp()) return;
  postToNative({ type: 'PAGE_TITLE', title });
}

// ── Auth state → jump list personalisation ────────────────────────────────
export function notifyAuthState(uid: string | null, isSignedIn: boolean): void {
  if (!isWindowsApp()) return;
  try {
    const host = getNativeHost();
    host?.onAuthStateChanged(uid ?? '', isSignedIn);
  } catch { }
}

export type NativeMessageType =
  | 'MEDIA_PLAY' | 'MEDIA_PAUSE' | 'MEDIA_PLAY_PAUSE'
  | 'MEDIA_NEXT' | 'MEDIA_PREV' | 'MEDIA_STOP'
  | 'MEDIA_SEEK' | 'REQUEST_TRACK_INFO'
  | 'DEEP_LINK'
  | 'NATIVE_FILES_DROPPED'
  | 'HARDWARE_JOG_EVENT'
  | 'OPEN_MEDIA_FILE'
  | 'LAUNCH_EXPERIENCE'
  | 'LAUNCH_ORG'
  | 'SYNC_LOCAL_CHANGES'
  | 'SYNC_STATUS_UPDATE';

export interface NativeDroppedFile {
  name: string;
  fullPath: string;
  folderPath?: string;
  relativePath?: string;
  size: number;
  lastModified: number;
  url: string;
}

export interface HardwareJogEvent {
  deltaFrames: number;
  direction: number; // 1 = forward, -1 = reverse
  mode: 'jog' | 'shuttle';
  action?: 'step_forward' | 'step_backward' | 'shuttle_fast_forward' | 'shuttle_fast_reverse' | 'toggle_play';
}

export interface NativeMessage {
  type: NativeMessageType;
  mediaKind?: 'IMAGE' | 'AUDIO' | 'VIDEO' | 'UNKNOWN';
  position?: number;  // for MEDIA_SEEK
  path?: string;      // for DEEP_LINK
  experience?: string; // for LAUNCH_EXPERIENCE (launcher-icon slug, see src/lib/launchTarget.ts)
  orgId?: string; // for LAUNCH_ORG (a church / org desktop shortcut, see services/orgAppIcon.ts)
  files?: NativeDroppedFile[]; // for NATIVE_FILES_DROPPED
  /** NATIVE_FILES_DROPPED: the folders that were dropped (their files are in `files`, relativePath inside each). */
  folders?: Array<{ name: string; path: string }>;
  /** NATIVE_FILES_DROPPED: drop point in page CSS px (absent from older shells). */
  x?: number;
  y?: number;
  activeFile?: WindowsPickedFile; // for OPEN_MEDIA_FILE
  folderFiles?: WindowsPickedFile[]; // for OPEN_MEDIA_FILE
  deltaFrames?: number; // for HARDWARE_JOG_EVENT
  direction?: number;   // for HARDWARE_JOG_EVENT
  mode?: 'jog' | 'shuttle'; // for HARDWARE_JOG_EVENT
  action?: string;      // for HARDWARE_JOG_EVENT
}

/**
 * Register a listener for when Windows launches or redirects a media file into Plajah
 * (e.g. user double-clicked an image/video/audio in Windows File Explorer).
 */
export function onMediaFileActivated(
  callback: (payload: {
    activeFile: WindowsPickedFile;
    folderFiles: WindowsPickedFile[];
    mediaKind?: 'IMAGE' | 'AUDIO' | 'VIDEO' | 'UNKNOWN';
  }) => void
): () => void {
  return onNativeMessage((msg) => {
    if (msg.type === 'OPEN_MEDIA_FILE' && msg.activeFile) {
      const kind = msg.mediaKind || msg.activeFile.mediaKind;
      callback({
        activeFile: msg.activeFile,
        folderFiles: msg.folderFiles || [msg.activeFile],
        mediaKind: kind,
      });
    }
  });
}

/**
 * Dispatch a virtual or controller jog/shuttle action into the native Studio bridge.
 */
export function dispatchStudioJog(
  deltaTicks: number,
  isShuttle: boolean = false,
  action?: string
): void {
  if (!isWindowsApp()) return;
  postToNative({
    type: 'STUDIO_DISPATCH_JOG',
    deltaTicks,
    isShuttle,
    action
  });
}

type NativeMessageHandler = (msg: NativeMessage) => void;

const handlers: Set<NativeMessageHandler> = new Set();

let bridgeListenerRegistered = false;

export function onNativeMessage(handler: NativeMessageHandler): () => void {
  handlers.add(handler);
  registerBridgeListener();
  return () => handlers.delete(handler);
}

function registerBridgeListener(): void {
  if (bridgeListenerRegistered || !isWindowsApp()) return;
  bridgeListenerRegistered = true;

  (window as any).chrome?.webview?.addEventListener('message', (e: MessageEvent) => {
    try {
      const msg: NativeMessage = typeof e.data === 'string'
        ? JSON.parse(e.data)
        : e.data;
      handlers.forEach(h => h(msg));
    } catch { }
  });
}

// ── Windows-specific CSS class helper ────────────────────────────────────
/**
 * Adds 'windows-app' class to <body> when running inside the WinUI 3 shell.
 * Lets CSS target Windows-specific layout adjustments:
 *
 *   body.windows-app .some-element { margin-top: 48px; }  // clear title bar
 */
export function applyWindowsBodyClass(): void {
  if (isWindowsApp()) {
    document.body.classList.add('windows-app');
    // Expose platform CSS variable
    document.documentElement.style.setProperty('--platform-titlebar-height', '48px');
  }
}

// ── Native Media Engine Bridge ───────────────────────────────────────────
export interface NativeMediaEngine {
  capabilities?: any;
  invoke?: (cmd: string, args?: any) => Promise<any>;
  invokeNative?: (cmd: string, args?: any) => Promise<any>;
}

export function getNativeMediaEngine(): NativeMediaEngine | null {
  if (typeof window === 'undefined') return null;
  const me = (window as any).plajahMediaEngine || (window as any).__plajahMediaEngine;
  if (!me) return null;
  if (!me.invokeNative && typeof me.invoke === 'function') {
    me.invokeNative = me.invoke.bind(me);
  }
  if (!me.invoke && typeof me.invokeNative === 'function') {
    me.invoke = me.invokeNative.bind(me);
  }
  return me;
}

// ── Auto-initialise on import ─────────────────────────────────────────────
if (typeof window !== 'undefined') {
  applyWindowsBodyClass();
}

