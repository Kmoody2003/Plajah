// The Quiet Places landscapes, one still each. Driven by land.mjs.
import { renderFlux } from '../../components/plajahPixels/engine/core/flux';
import { LANDSCAPES } from '../../components/plajahPixels/engine/landscape/scenes';
Object.assign(window, { ready: true, ids: LANDSCAPES.map(l => l.id), async shot(id: string, t: number, w: number, h: number) {
  const t0 = performance.now(), au = { bass: .2, mid: .2, treble: .2, level: .3, beat: 0 }; const c = await renderFlux({ scene: id } as never, w, h, t, au); if (!c) return null; const load = Math.round(performance.now() - t0);
  await renderFlux({ scene: id } as never, w, h, t, au); return { url: c.toDataURL('image/jpeg', .93), load };
} });
