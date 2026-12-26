// The effects layer over a table: one canvas, and `cue()`, which any Parlor board calls to make a moment happen (its
// sound and its sparks together) at an element on screen. The look of each moment lives in playkit/tabletop.
import React, { useEffect, useRef } from 'react';
import { TabletopFx } from '../../../playkit/tabletop/fx';
import { MOMENTS, type MomentName } from '../../../playkit/tabletop/moments';
import type { SfxName } from '../../../playkit/tabletop/sound';
import { playSfx } from '../../../services/gamerNet/sfx/parlorSfx';

let fx: TabletopFx | null = null;
const timers = new Set<ReturnType<typeof setTimeout>>();
type Target = string | Element | null | (() => Element | null);
const find = (t: Target): Element | null => (typeof t === 'function' ? t() : typeof t === 'string' ? document.querySelector(t) : t);
const centre = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

export interface CueOpts { delay?: number; text?: string; to?: Target; pitch?: number; amount?: number; sound?: SfxName | null; /** Nudge the point down the element (0.5 = middle … 1 = foot): pieces land on their feet. */ foot?: boolean }

/** Make a moment happen at an element, `delay` ms from now. The element is looked up when the moment comes, and measured
 *  at the start of a frame, once the cards have settled: measuring mid-change makes the browser lay the page out twice. */
export function cue(name: MomentName | null, at: Target, o: CueOpts = {}) {
  const sound = o.sound === null ? undefined : o.sound ?? (name ? MOMENTS[name].sound : undefined);
  const instant = !o.delay && !!sound;
  if (instant) playSfx(sound!, 0, { pitch: o.pitch }); // answers a tap at once (rhythm play depends on it)
  if (!name && instant) return;
  const run = () => {
    const box = find(at)?.getBoundingClientRect(), p = box ? { x: box.left + box.width / 2, y: box.top + box.height * (o.foot ? 0.8 : 0.5) } : { x: innerWidth / 2, y: innerHeight / 2 };
    if (sound && !instant) playSfx(sound, 0, { pitch: o.pitch, pan: ((p.x / innerWidth) * 2 - 1) * 0.6 });
    if (!name || !fx) return;
    const to = o.to ? find(o.to) : null;
    fx.show(name, p.x, p.y, { text: o.text, amount: o.amount, to: to ? centre(to) : undefined, jolt: document.querySelector('.vt-stage, .pb, .vt') });
  };
  if (!o.delay) { requestAnimationFrame(run); return; }
  const id = setTimeout(() => { timers.delete(id); requestAnimationFrame(run); }, o.delay);
  timers.add(id);
}
export function clearCues() { timers.forEach(clearTimeout); timers.clear(); }

export default function TableFx() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const mine = new TabletopFx(ref.current!, !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    fx = mine;
    const onSize = () => mine.resize();
    window.addEventListener('resize', onSize);
    return () => { window.removeEventListener('resize', onSize); clearCues(); mine.destroy(); if (fx === mine) fx = null; };
  }, []);
  return <canvas ref={ref} className="pt-fx" aria-hidden="true" data-testid="table-fx" />;
}
