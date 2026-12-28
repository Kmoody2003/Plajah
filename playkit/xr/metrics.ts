import {
  CanvasTexture,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three/webgpu';
import type { XrBackendKind } from './renderer';

export interface FrameRateChangeRecord {
  timeMs: number;
  fromHz: number | null;
  toHz: number;
}

export interface XrMetricsSnapshot {
  fps: number;
  targetHz: number;
  avgFrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
  avgCpuMs: number;
  maxCpuMs: number;
  totalFrames: number;
  missedFrames: number;
  missedPct: number;
  drawCalls: number;
  triangles: number;
  frameRateChanges: readonly FrameRateChangeRecord[];
}

export interface XrFrameSample {
  nowMs: number;
  cpuMs: number;
  drawCalls: number;
  triangles: number;
}

export interface XrMetricsOptions {
  targetHz?: number;
  windowSize?: number;
  /** Fraction above ideal frame interval treated as a missed frame. Default: 1.25. */
  missThresholdFactor?: number;
}

export class XrMetricsTracker {
  private targetHz: number;
  private readonly windowSize: number;
  private readonly missThresholdFactor: number;

  private readonly frameTimes: Float64Array;
  private readonly cpuTimes: Float64Array;
  private cursor = 0;
  private sampleCount = 0;

  private lastTimestampMs: number | null = null;
  private totalFrames = 0;
  private missedFrames = 0;
  private drawCalls = 0;
  private triangles = 0;
  private readonly frameRateChanges: FrameRateChangeRecord[] = [];

  constructor(options: XrMetricsOptions = {}) {
    this.targetHz = options.targetHz ?? 72;
    this.windowSize = Math.max(16, options.windowSize ?? 180);
    this.missThresholdFactor = options.missThresholdFactor ?? 1.25;
    this.frameTimes = new Float64Array(this.windowSize);
    this.cpuTimes = new Float64Array(this.windowSize);
  }

  /**
   * Records a runtime frame rate change explicitly so frame rate drops are never silent.
   */
  recordFrameRateChange(toHz: number, timeMs: number): void {
    if (!Number.isFinite(toHz) || toHz <= 0) return;
    if (toHz === this.targetHz) return;
    const fromHz = this.targetHz;
    this.targetHz = toHz;
    this.frameRateChanges.push({ timeMs, fromHz, toHz });
  }

  /**
   * Resets inter-frame delta baseline (call on session enter/exit or visibility resume
   * so the pause gap is not counted as a missed frame).
   */
  resetFrameClock(): void {
    this.lastTimestampMs = null;
  }

  /**
   * Resets all accumulated session metrics while preserving the current targetHz.
   */
  reset(): void {
    this.cursor = 0;
    this.sampleCount = 0;
    this.lastTimestampMs = null;
    this.totalFrames = 0;
    this.missedFrames = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    this.frameRateChanges.length = 0;
  }

  recordFrame(sample: XrFrameSample): void {
    this.drawCalls = sample.drawCalls;
    this.triangles = sample.triangles;

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = sample.nowMs;
      return;
    }

    const dtMs = sample.nowMs - this.lastTimestampMs;
    this.lastTimestampMs = sample.nowMs;

    if (!Number.isFinite(dtMs) || dtMs <= 0) return;

    this.frameTimes[this.cursor] = dtMs;
    this.cpuTimes[this.cursor] = Math.max(0, sample.cpuMs);
    this.cursor = (this.cursor + 1) % this.windowSize;
    if (this.sampleCount < this.windowSize) this.sampleCount += 1;

    this.totalFrames += 1;
    const budgetMs = 1000 / this.targetHz;
    if (dtMs > budgetMs * this.missThresholdFactor) {
      this.missedFrames += 1;
    }
  }

  snapshot(): XrMetricsSnapshot {
    const n = this.sampleCount;
    if (n === 0) {
      return {
        fps: 0,
        targetHz: this.targetHz,
        avgFrameMs: 0,
        p95FrameMs: 0,
        maxFrameMs: 0,
        avgCpuMs: 0,
        maxCpuMs: 0,
        totalFrames: this.totalFrames,
        missedFrames: this.missedFrames,
        missedPct: 0,
        drawCalls: this.drawCalls,
        triangles: this.triangles,
        frameRateChanges: [...this.frameRateChanges],
      };
    }

    let sumFrame = 0;
    let maxFrame = 0;
    let sumCpu = 0;
    let maxCpu = 0;
    const sorted = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const f = this.frameTimes[i];
      const c = this.cpuTimes[i];
      sorted[i] = f;
      sumFrame += f;
      if (f > maxFrame) maxFrame = f;
      sumCpu += c;
      if (c > maxCpu) maxCpu = c;
    }

    sorted.sort();
    const p95Index = Math.min(n - 1, Math.floor(n * 0.95));
    const avgFrameMs = sumFrame / n;
    const fps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;

    return {
      fps,
      targetHz: this.targetHz,
      avgFrameMs,
      p95FrameMs: sorted[p95Index],
      maxFrameMs: maxFrame,
      avgCpuMs: sumCpu / n,
      maxCpuMs: maxCpu,
      totalFrames: this.totalFrames,
      missedFrames: this.missedFrames,
      missedPct:
        this.totalFrames > 0 ? (this.missedFrames / this.totalFrames) * 100 : 0,
      drawCalls: this.drawCalls,
      triangles: this.triangles,
      frameRateChanges: [...this.frameRateChanges],
    };
  }
}

export function shouldShowXrStats(search?: string): boolean {
  const raw =
    search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!raw) return false;
  const val = (new URLSearchParams(raw).get('xrstats') ?? '').trim().toLowerCase();
  return val === '1' || val === 'true';
}

export interface XrStatusPanelData {
  title: string;
  backend: XrBackendKind;
  requestedBackend: XrBackendKind;
  threeRevision: string;
  mode: string;
  presenting: boolean;
  multiview: boolean;
  usesExtraTarget: boolean;
  renderScale: number;
  foveation: number;
  enterCount: number;
  exitCount: number;
  metrics: XrMetricsSnapshot;
  detailed?: boolean;
  viewMode?: string;
  chipLabel?: string;
  tunerLevel?: number;
}

export interface XrStatusPanel {
  mesh: Mesh;
  update: (data: XrStatusPanelData, nowMs?: number) => void;
  dispose: () => void;
}

/**
 * Single-draw-call canvas panel for displaying backend and frame metrics inside the headset.
 * Sized for comfortable readability at 1.6 m (~30 mm body text height, >= 4.5:1 contrast).
 */
export function createXrStatusPanel(options?: {
  widthMetres?: number;
  heightMetres?: number;
  pixelWidth?: number;
  pixelHeight?: number;
  minRedrawIntervalMs?: number;
}): XrStatusPanel {
  const widthMetres = options?.widthMetres ?? 1.15;
  const heightMetres = options?.heightMetres ?? 0.72;
  const pixelWidth = options?.pixelWidth ?? 1024;
  const pixelHeight = options?.pixelHeight ?? 640;
  const minRedrawIntervalMs = options?.minRedrawIntervalMs ?? 250;

  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const ctx = canvas.getContext('2d');

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;

  const geometry = new PlaneGeometry(widthMetres, heightMetres);
  const material = new MeshBasicNodeMaterial({
    map: texture,
    toneMapped: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'PlajahXrStatusPanel';

  let lastDrawMs = -Infinity;
  let lastKey = '';

  const redraw = (data: XrStatusPanelData) => {
    if (!ctx) return;

    const w = pixelWidth;
    const h = pixelHeight;

    // Dark high-contrast surface (Plajah dark slate over any passthrough/room)
    ctx.fillStyle = '#0D0A14';
    ctx.fillRect(0, 0, w, h);

    // Brand top accent bar (Plajah purple -> magenta -> cyan)
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#6B0099');
    grad.addColorStop(0.55, '#D40055');
    grad.addColorStop(1, '#00DAF3');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, 12);

    // Crisp outer border
    ctx.strokeStyle = '#3B2D52';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    // Header
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 40px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(data.title, 40, 74);

    // Backend badge (large, unmistakable in headset)
    const isWebGPU = data.backend === 'webgpu';
    const badgeLabel = isWebGPU ? 'BACKEND: WEBGPU' : 'BACKEND: WEBGL2';
    ctx.fillStyle = isWebGPU ? '#00DAF3' : '#FF8C00';
    ctx.font = '700 44px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(badgeLabel, 40, 140);

    // Secondary pill on right
    const statusText = data.presenting ? 'IMMERSIVE' : 'PREVIEW';
    ctx.fillStyle = data.presenting ? '#06D6A0' : '#D0BCFF';
    ctx.font = '700 30px system-ui, -apple-system, Segoe UI, sans-serif';
    const statusW = ctx.measureText(statusText).width;
    ctx.fillText(statusText, w - 40 - statusW, 74);

    // Divider
    ctx.fillStyle = '#2B223C';
    ctx.fillRect(40, 166, w - 80, 2);

    const m = data.metrics;
    const fpsOk = m.fps >= m.targetHz * 0.97 || m.totalFrames < 10;
    const drawsOk = m.drawCalls <= 200;
    const trisOk = m.triangles <= 750_000;
    const cpuOk = m.avgCpuMs <= 7.0;

    // Metric rows: 32px font on 640px/0.72m panel => ~36mm tall at 1.6m (well above 22mm minimum)
    const drawRow = (
      y: number,
      label: string,
      value: string,
      valueColor = '#F3F0FA',
    ) => {
      ctx.fillStyle = '#B8AECB';
      ctx.font = '600 30px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(label, 40, y);

      ctx.fillStyle = valueColor;
      ctx.font = '700 32px ui-monospace, Consolas, monospace';
      ctx.fillText(value, 390, y);
    };

    const fpsValue = `${m.fps.toFixed(1)} Hz  (target ${m.targetHz} Hz)`;
    drawRow(224, 'Frame rate', fpsValue, fpsOk ? '#06D6A0' : '#F59E0B');

    const frameMsValue = `${m.avgFrameMs.toFixed(2)} ms  (p95 ${m.p95FrameMs.toFixed(1)} / max ${m.maxFrameMs.toFixed(1)})`;
    drawRow(278, 'Frame time', frameMsValue);

    const cpuValue = `${m.avgCpuMs.toFixed(2)} ms  (max ${m.maxCpuMs.toFixed(1)} ms)`;
    drawRow(332, 'CPU work', cpuValue, cpuOk ? '#06D6A0' : '#F59E0B');

    const missedValue = `${m.missedFrames} / ${m.totalFrames}  (${m.missedPct.toFixed(2)}%)`;
    drawRow(
      386,
      'Missed frames',
      missedValue,
      m.missedPct <= 1.0 ? '#06D6A0' : '#EF4444',
    );

    const drawValue = `${m.drawCalls} draws  ·  ${m.triangles.toLocaleString()} tris`;
    drawRow(
      440,
      'Draws / Tris',
      drawValue,
      drawsOk && trisOk ? '#F3F0FA' : '#EF4444',
    );

    const routeInfo = `three r${data.threeRevision}  ·  extra target: ${data.usesExtraTarget ? 'YES' : 'no'}  ·  mv: ${data.multiview ? 'on' : 'off'}`;
    drawRow(494, 'Pipeline', routeInfo, data.usesExtraTarget ? '#F59E0B' : '#06D6A0');

    const configInfo = `scale ${data.renderScale.toFixed(2)}  ·  fov ${data.foveation.toFixed(2)}  ·  lvl ${data.tunerLevel ?? 0}  ·  sess ${data.enterCount}/${data.exitCount}`;
    drawRow(548, 'Tuning', configInfo);

    if (data.detailed && m.frameRateChanges.length > 0) {
      const last = m.frameRateChanges[m.frameRateChanges.length - 1];
      drawRow(
        600,
        'Rate changes',
        `${m.frameRateChanges.length} (last ${last.fromHz ?? '?'}→${last.toHz} Hz)`,
        '#F59E0B',
      );
    } else {
      ctx.fillStyle = '#8F84A8';
      ctx.font = '500 22px system-ui, -apple-system, Segoe UI, sans-serif';
      const chipText = data.chipLabel ? `  ·  ${data.chipLabel}` : '';
      ctx.fillText(
        `View: ${(data.viewMode ?? data.mode).toUpperCase()}${chipText}`,
        40,
        604,
      );
    }

    texture.needsUpdate = true;
  };

  return {
    mesh,
    update(data: XrStatusPanelData, nowMs?: number) {
      const t = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : 0);
      const key = `${data.backend}|${data.presenting}|${data.viewMode ?? ''}|${data.tunerLevel ?? 0}|${data.enterCount}|${data.exitCount}|${Math.round(data.metrics.fps * 10)}|${data.metrics.drawCalls}|${data.metrics.missedFrames}|${data.metrics.totalFrames}`;
      const stateChanged =
        !lastKey.startsWith(`${data.backend}|${data.presenting}|${data.viewMode ?? ''}|${data.tunerLevel ?? 0}|${data.enterCount}|${data.exitCount}|`);
      if (!stateChanged && t - lastDrawMs < minRedrawIntervalMs) return;
      if (key === lastKey && t - lastDrawMs < minRedrawIntervalMs * 2) return;
      lastDrawMs = t;
      lastKey = key;
      redraw(data);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
