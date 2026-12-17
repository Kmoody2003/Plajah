// ═══════════════════════════════════════════════════════════════════════════
// HyperRenderStatusBar — Live Silicon Topology, Speculative "Render-as-You-
// Edit" GOP Cache Readiness Bar, Background Cache Warmer, and A/V Sync Trim.
//
// Drop-in UI component mounted in DeliverPage (and reusable in Fabula's
// timeline header). Never contends with live playback — auto-suspends
// background speculative pre-rendering whenever `engineRunning()` is active.
// ═══════════════════════════════════════════════════════════════════════════

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getFabulaHyperRenderCapabilities,
  planTimelineGops,
  sharedGopCache,
  SpeculativeGopPreRenderer,
  classifySegmentForWorker,
  gopWorkerPoolAvailable,
  GopRenderWorkerPool,
  type FabulaHyperRenderCapabilities,
  type HyperVideoCodecId,
} from '../../services/fabula/hyperRender';
import {
  engineRunning,
  getAvLatencyTrimMs,
  setAvLatencyTrimMs,
  subscribePlayback,
} from '../../services/fabula/playbackEngine';

export interface HyperRenderStatusBarProps {
  clips: any[];
  mediaPool: any[];
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  videoCodec?: string;
  cubeLutId?: string | null;
  cubeLutStrength?: number;
  compact?: boolean;
}

function normCodec(c?: string): HyperVideoCodecId {
  const s = (c || '').toLowerCase();
  if (s === 'h265' || s === 'hevc') return 'h265';
  if (s === 'av1') return 'av1';
  if (s === 'vp9') return 'vp9';
  return 'h264';
}

export default function HyperRenderStatusBar(props: HyperRenderStatusBarProps) {
  const [caps, setCaps] = useState<FabulaHyperRenderCapabilities | null>(null);
  const [cacheTick, setCacheTick] = useState(0);
  const [warming, setWarming] = useState(false);
  const [avTrim, setAvTrim] = useState<number>(() => getAvLatencyTrimMs());
  const preRef = useRef<SpeculativeGopPreRenderer | null>(null);
  const poolRef = useRef<GopRenderWorkerPool | null>(null);

  useEffect(() => {
    let alive = true;
    void getFabulaHyperRenderCapabilities().then((c) => {
      if (alive) setCaps(c);
    });
    return () => { alive = false; };
  }, []);

  // Automatically suspend speculative background pre-rendering whenever timeline playback runs!
  useEffect(() => {
    const syncPlaybackState = () => {
      preRef.current?.setSuspended(engineRunning());
    };
    syncPlaybackState();
    return subscribePlayback(syncPlaybackState);
  }, []);

  useEffect(() => {
    return () => {
      preRef.current?.dispose();
      preRef.current = null;
      poolRef.current?.dispose();
      poolRef.current = null;
    };
  }, []);

  const codecId = normCodec(props.videoCodec);
  const gopPlan = useMemo(() => {
    void cacheTick; // recompute when speculative cache populates/clears
    return planTimelineGops(
      props.clips || [],
      props.mediaPool || [],
      {
        width: Math.max(2, props.width || 1920),
        height: Math.max(2, props.height || 1080),
        fps: props.fps || 30,
        videoCodec: codecId,
        bitrate: props.bitrate || 12_000_000,
        cubeLutId: props.cubeLutId || null,
        cubeLutStrength: props.cubeLutStrength,
      },
      { hasCachedGop: (h) => sharedGopCache.has(h) },
    );
  }, [props.clips, props.mediaPool, props.width, props.height, props.fps, props.bitrate, codecId, props.cubeLutId, props.cubeLutStrength, cacheTick]);

  const instantPct = Math.round((gopPlan.passthroughRatio + gopPlan.cacheHitRatio) * 100);
  const workerEligibleDirty = useMemo(
    () =>
      gopPlan.segments.filter(
        (seg) =>
          seg.mode === 'render' &&
          classifySegmentForWorker(seg, props.clips, props.mediaPool, { hasCubeLut: !!props.cubeLutId }).eligible,
      ),
    [gopPlan, props.clips, props.mediaPool, props.cubeLutId],
  );

  const toggleWarmCache = () => {
    if (warming) {
      preRef.current?.dispose();
      preRef.current = null;
      poolRef.current?.dispose();
      poolRef.current = null;
      setWarming(false);
      return;
    }
    if (!gopWorkerPoolAvailable() || workerEligibleDirty.length === 0) return;

    const pool = new GopRenderWorkerPool(Math.min(2, Math.max(1, caps?.topology.recommendedConcurrency || 2)));
    poolRef.current = pool;
    const pre = new SpeculativeGopPreRenderer(sharedGopCache, async (seg, signal) => {
      const check = classifySegmentForWorker(seg, props.clips, props.mediaPool, { hasCubeLut: !!props.cubeLutId });
      if (!check.eligible) return null;
      const res = await pool.compileGop({
        segment: seg,
        slices: check.slices,
        width: Math.max(2, props.width || 1920),
        height: Math.max(2, props.height || 1080),
        fps: props.fps || 30,
        bitrate: props.bitrate || 12_000_000,
        videoCodec: codecId,
        signal,
      });
      return res.artifact;
    });
    preRef.current = pre;
    pre.subscribe((st) => {
      setCacheTick((n) => n + 1);
      if (!st.active && st.cached >= st.total) {
        setWarming(false);
      }
    });
    setWarming(true);
    pre.setSuspended(engineRunning());
    pre.updatePlan(workerEligibleDirty);
  };

  const clearCache = () => {
    sharedGopCache.clear();
    setCacheTick((n) => n + 1);
  };

  const onTrimChange = (ms: number) => {
    setAvTrim(ms);
    setAvLatencyTrimMs(ms);
  };

  const cacheMb = (sharedGopCache.stats().totalBytes / (1024 * 1024)).toFixed(1);

  return (
    <div className="hrb" aria-label="Fabula HyperRender status">
      <style>{HRB_CSS}</style>
      <div className="hrb-top">
        <span className="hrb-badge">
          <i className="hrb-dot" />
          HyperRender · {caps ? caps.topology.summary : 'Probing silicon…'}
        </span>
        {caps?.webGpuZeroCopy && <span className="hrb-pill cyan">WebGPU Zero-Copy</span>}
        {caps?.directHevcSupported && <span className="hrb-pill green">Direct HW HEVC</span>}
        {caps?.directAv1Supported && <span className="hrb-pill green">Direct HW AV1</span>}
        <span className="hrb-sp" />
        <span className="hrb-stat">
          {instantPct}% instant ({gopPlan.segments.length} GOPs · {cacheMb} MB cached)
        </span>
      </div>

      {/* Cut-aligned GOP Cache + Pass-Through Timeline Readiness Strip */}
      {gopPlan.segments.length > 0 && (
        <div className="hrb-strip" title="Green = Zero-Render Pass-Through · Cyan = Speculative GOP Cache Hit · Amber = Pending Render">
          {gopPlan.segments.map((seg) => (
            <div
              key={seg.index}
              className={`hrb-seg ${seg.mode}`}
              style={{ flex: Math.max(1, seg.frameCount) }}
              title={`GOP #${seg.index + 1} (${seg.startSec.toFixed(1)}s–${seg.endSec.toFixed(1)}s) · ${seg.mode.toUpperCase()}`}
            />
          ))}
        </div>
      )}

      {!props.compact && (
        <div className="hrb-foot">
          <div className="hrb-actions">
            <button
              type="button"
              className={`hrb-btn ${warming ? 'on' : ''}`}
              disabled={!warming && (!gopWorkerPoolAvailable() || workerEligibleDirty.length === 0)}
              onClick={toggleWarmCache}
              title="Background Render-as-You-Edit: pre-compiles clean GOPs off the main thread while idle"
            >
              {warming ? 'Stop Warming' : `Warm GOP Cache (${workerEligibleDirty.length})`}
            </button>
            <button type="button" className="hrb-btn" disabled={sharedGopCache.stats().entries === 0} onClick={clearCache}>
              Clear Cache
            </button>
          </div>

          <label className="hrb-trim" title="Fine-tune live A/V monitor latency compensation for Bluetooth / HDMI speakers">
            <span>A/V Sync Trim</span>
            <input
              type="range"
              min={-150}
              max={150}
              step={5}
              value={avTrim}
              onChange={(e) => onTrimChange(Number(e.target.value))}
            />
            <b>{avTrim > 0 ? `+${avTrim}` : avTrim} ms</b>
          </label>
        </div>
      )}
    </div>
  );
}

const HRB_CSS = `
.hrb{display:flex;flex-direction:column;gap:7px;padding:8px 10px;border-radius:8px;background:rgba(0,218,243,.04);border:1px solid rgba(0,218,243,.16);font:500 11px/1.3 Inter,system-ui,sans-serif;color:#dbe4ef}
.hrb-top{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.hrb-badge{display:inline-flex;align-items:center;gap:6px;font:600 11.5px/1 Inter,system-ui,sans-serif;color:#e9fbff}
.hrb-dot{width:7px;height:7px;border-radius:4px;background:#00DAF3;box-shadow:0 0 8px rgba(0,218,243,.75);display:inline-block}
.hrb-pill{font:600 10px/1 Inter,system-ui,sans-serif;padding:3px 6px;border-radius:5px;letter-spacing:.02em}
.hrb-pill.cyan{background:rgba(0,218,243,.14);color:#7ceeff;border:1px solid rgba(0,218,243,.28)}
.hrb-pill.green{background:rgba(52,211,153,.14);color:#86efac;border:1px solid rgba(52,211,153,.28)}
.hrb-sp{flex:1}
.hrb-stat{font:500 10.5px/1 Inter,system-ui,sans-serif;color:rgba(255,255,255,.65)}
.hrb-strip{display:flex;gap:1.5px;height:6px;border-radius:3px;overflow:hidden;background:rgba(255,255,255,.06)}
.hrb-seg.passthrough{background:#22c55e}
.hrb-seg.cached{background:#00DAF3}
.hrb-seg.render{background:rgba(255,140,0,.55)}
.hrb-foot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.hrb-actions{display:flex;gap:6px}
.hrb-btn{height:22px;padding:0 8px;border-radius:5px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#e5e7eb;font:600 10.5px/1 Inter,system-ui,sans-serif;cursor:pointer}
.hrb-btn:hover:not(:disabled){background:rgba(255,255,255,.11)}
.hrb-btn:disabled{opacity:.38;cursor:default}
.hrb-btn.on{background:rgba(0,218,243,.18);border-color:rgba(0,218,243,.45);color:#9bf3ff}
.hrb-trim{display:inline-flex;align-items:center;gap:6px;color:rgba(255,255,255,.65);font-size:10.5px}
.hrb-trim input[type=range]{width:92px;accent-color:#00DAF3}
.hrb-trim b{min-width:44px;text-align:right;color:#e5e7eb;font-weight:600}
`;
