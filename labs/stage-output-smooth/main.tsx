// Output smoothness lab: a studio window (Program + Preview compositing, audible Program clip) and the
// real AmboOutputWindow in a second OS window, as in the Windows app.
//   ?amboOut=out_program  the output half. Studio half: window.smooth.{open,take,preview,jank}
import React from 'react';
import { createRoot } from 'react-dom/client';
import AmboOutputWindow from '../../components/scripture/AmboOutputWindow';
import { OutputRouter, makeOutput } from '../../services/ambo/outputRouter';
import { LayerRenderer } from '../../services/ambo/layerRenderer';
import { registerProgramBusCanvas, notifyProgramBusFrame, setProgramEpochMs } from '../../services/ambo/programBus';
import { installProbe } from './probe';
import type { LiveStack } from '../../services/ambo/showModel';

(window as any).__PLAJAH_WINUI__ = true;   // outputs composite for themselves, as in the Windows app
const id = new URLSearchParams(location.search).get('amboOut');
installProbe();
if (id) createRoot(document.getElementById('root')!).render(<AmboOutputWindow outputId={id} />);
else {
  const mk = (w: number, h: number, css: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.style.width = css + 'px'; document.body.appendChild(c); return c; };
  setProgramEpochMs(Date.now());
  const pc = mk(1920, 1080, 480), vc = mk(960, 540, 480);
  const program = new LayerRenderer(pc, { w: 1920, h: 1080 });
  program.setOptions({ audioEnabled: true, role: 'program', onFrame: () => notifyProgramBusFrame() });
  registerProgramBusCanvas(pc); program.start();
  const preview = new LayerRenderer(vc, { w: 960, h: 540 }); preview.setOptions({ role: 'monitor' }); preview.start();
  const router: any = new OutputRouter([makeOutput('PROGRAM', 'Program', { id: 'out_program' })]);
  let seq = 0, jank: any = null, cur: LiveStack = {};
  setInterval(() => router.send(cur, { elapsed: Date.now() % 1000 }, { seq, kind: 'Cut', durationSec: 0 }), 1000);
  (window as any).smooth = {
    open(isolated: boolean) { return !!window.open(`${location.pathname}?amboOut=out_program${location.search.replace('?', '&')}`, 'ambo_x', 'popup=yes,width=1280,height=720,left=300,top=120' + (isolated ? ',noopener' : '')) || isolated; },
    cue(s: LiveStack) { preview.setStack(s); router.cue?.([s]); },
    take(s: LiveStack, sec = 0) { cur = s; const t = Date.now(), tr = { kind: sec ? 'Cross Dissolve' : 'Cut', durationSec: sec }; program.beginTransition(tr); program.setStack(s); router.send(s, {}, { seq: ++seq, ...tr }); return t; },
    /** Main-thread work the studio UI does while it is being operated. */
    jank(ms: number, every: number) { clearInterval(jank); if (ms) jank = setInterval(() => { const a = performance.now(); while (performance.now() - a < ms); }, every); },
  };
}
