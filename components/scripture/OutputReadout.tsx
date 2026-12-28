// OutputReadout — press I on an output window: how its picture is really getting to the screen.
// Meant to be read (or photographed) at the venue machine when playout is not smooth.
import React, { useEffect, useState } from 'react';
import type { LayerRenderer } from '../../services/ambo/layerRenderer';
import { gpuRendererName, renderBudgetStats } from '../../services/ambo/renderBudget';
import { directMode } from '../../services/ambo/directVideo';
import { hasNativePlayout, nativeStats } from '../../services/ambo/nativePlayout';
import { followStats } from '../../services/ambo/videoSync';

declare const __PJ_VERSION__: string | undefined;

export const OutputReadout: React.FC<{ renderer: () => LayerRenderer | null; copying: () => boolean; size: string }> = ({ renderer, copying, size }) => {
  const [rows, setRows] = useState<Array<[string, string]>>([]);
  useEffect(() => {
    let raf = 0, last = 0, n = 0, late = 0, worst = 0, since = performance.now();
    let el: HTMLVideoElement | null = null, q0 = { t: 0, d: 0 }, pos0 = 0, shown = 0, on = true;
    const count = () => { if (!on) return; shown++; el?.requestVideoFrameCallback?.(count); };
    const tick = (ts: number) => {
      if (last) { const g = ts - last; n++; worst = Math.max(worst, g); if (g > 25) late++; }
      last = ts;
      const now = performance.now();
      if (now - since >= 2000) {
        const s = (now - since) / 1000, p = renderer()?.playout(), b = renderBudgetStats(), f = followStats();
        const out: Array<[string, string]> = [
          ['Version', typeof __PJ_VERSION__ !== 'undefined' ? String(__PJ_VERSION__) : 'dev'],
          ['Graphics', gpuRendererName() || 'unknown'],
          ['Output', `${size}, drawing ${(n / s).toFixed(1)} fps`],
          ['Late frames', `${late} in ${s.toFixed(0)} s, longest ${worst.toFixed(0)} ms`],
          ['Picture', copying() ? 'copied from the studio window' : p?.native ? 'Plajah playout engine' : p?.direct ? 'video straight to screen' : 'drawn by this window'],
          ['Direct video', `${directMode()} (press D to change)`],
          ['Quality step', `${b.tier} of 4 (0 is full)`],
        ];
        const e = hasNativePlayout() ? nativeStats() : null;
        if (e) {
          out.push(['Engine', `${e.card}, ${e.hz.toFixed(2)} Hz, ${e.shown} pictures`]);
          out.push(['On display', e.counters ? `${e.presented} of ${e.displayRefreshes} refreshes, ${e.missed} missed` : `${e.missed} missed`]);
          out.push(['Skipped', `${e.skipped}, ${e.starved} waiting on the decoder, longest gap ${e.longestMs.toFixed(0)} ms`]);
        }
        if (p?.video && !p.native) {
          const v = p.video, q = v.getVideoPlaybackQuality?.();
          if (v === el && q) {
            out.push(['Video', `${v.videoWidth}×${v.videoHeight}, ${(shown / s).toFixed(1)} fps shown`]);
            out.push(['Video speed', `${((v.currentTime - pos0) / s).toFixed(2)}× real time${v.readyState < 3 ? ', loading' : ''}`]);
            out.push(['Dropped', `${q.droppedVideoFrames - q0.d} of ${q.totalVideoFrames - q0.t}`]);
            out.push(['Behind studio', `${f.driftMs} ms, ${f.seeks} jumps`]);
          }
          if (q) q0 = { t: q.totalVideoFrames, d: q.droppedVideoFrames };
          pos0 = v.currentTime;
          if (v !== el) { el = v; v.requestVideoFrameCallback?.(count); }
        } else el = null;
        setRows(out);
        n = late = worst = shown = 0; since = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { on = false; cancelAnimationFrame(raf); };
  }, [size]);
  return (
    <div style={{ position: 'absolute', left: 24, bottom: 24, padding: '16px 20px', borderRadius: 8, background: 'rgba(0,0,0,0.86)', color: '#fff', font: '500 20px/1.5 system-ui, sans-serif', pointerEvents: 'none' }}>
      {rows.length ? rows.map(([k, v]) => (
        <div key={k} style={{ display: 'flex', gap: 16 }}><span style={{ width: 150, color: 'rgba(255,255,255,0.65)' }}>{k}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{v}</span></div>
      )) : 'Measuring…'}
    </div>
  );
};
