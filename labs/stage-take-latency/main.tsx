// Take latency lab: how long after TAKE does the OUTPUT WINDOW show the new cue?
// The studio half sends real OutputRouter messages; the output half is the real AmboOutputWindow in
// an iframe (no window.opener, so it composites for itself like the Windows app's output windows).
//   window.takeLab.run() -> [{ name, words, picture, black }] in ms after the take (-1 = never within 6 s)
import React from 'react';
import { createRoot } from 'react-dom/client';
import AmboOutputWindow from '../../components/scripture/AmboOutputWindow';
import { OutputRouter, makeOutput } from '../../services/ambo/outputRouter';
import type { LiveStack } from '../../services/ambo/showModel';

const out = new URLSearchParams(location.search).get('amboOut');
const root = createRoot(document.getElementById('root')!);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

if (out) root.render(<AmboOutputWindow outputId={out} />);
else {
  root.render(<iframe id="o" src={`${location.pathname}?amboOut=out_program`} width={1280} height={720} style={{ border: 0 }} />);
  const router: any = new OutputRouter([makeOutput('PROGRAM', 'Program', { id: 'out_program' })]);
  let seq = 0, uniq = Date.now();
  const FADE = 0.5;
  const take = (s: LiveStack, sec = FADE) => router.send(s, { elapsed: 0 }, { seq: ++seq, kind: sec ? 'Cross Dissolve' : 'Cut', durationSec: sec });
  const img = (c: string, ms: number) => ({ background: { content: { kind: 'IMAGE', src: `/slow/img?c=${c}&ms=${ms}&u=${++uniq}` }, since: Date.now() } }) as any as LiveStack;
  const vid = (ms: number) => ({ background: { content: { kind: 'VIDEO', src: `/slow/vid?ms=${ms}&u=${++uniq}`, loop: true, muted: true }, since: Date.now() } }) as any as LiveStack;
  const gen = (mode: string) => ({ background: { content: { kind: 'GENERATOR', mode, params: {} }, since: Date.now() } }) as any as LiveStack;
  const words = { slide: { content: { kind: 'TEXT', blocks: [{ text: '████████████', role: 'title' }] }, since: 1 } } as any as LiveStack;

  const probe = document.createElement('canvas'); probe.width = 64; probe.height = 36;
  const px = probe.getContext('2d', { willReadFrequently: true })!;
  const sample = () => {
    const c = document.querySelector<HTMLIFrameElement>('#o')!.contentDocument!.querySelector('canvas')!;
    px.drawImage(c, 0, 0, 64, 36);
    const d = px.getImageData(0, 0, 64, 36).data;
    let white = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] > 170 && d[i + 2] > 170) white++;
    const k = (3 * 64 + 4) * 4;
    return { white, bg: [d[k], d[k + 1], d[k + 2]] };
  };
  // Base picture is pure blue; every cued picture is something else.
  const isBase = (b: number[]) => b[2] > 200 && b[0] < 40 && b[1] < 40;
  const isBlack = (b: number[]) => b[0] + b[1] + b[2] < 24;

  const measure = async (name: string, next: LiveStack, o: { cue?: number; again?: LiveStack; fade?: number; picture?: boolean } = {}) => {
    take(img('0000ff', 0), 0);
    const t1 = performance.now();
    while (!(isBase(sample().bg) && sample().white === 0) && performance.now() - t1 < 6000) await wait(30);
    await wait(150);
    const full = { ...next, ...words };
    if (o.cue) { router.cue?.([full]); await wait(o.cue); }
    const t0 = performance.now();
    take(full, o.fade);
    let last = t0;
    if (o.again) setTimeout(() => { take({ ...o.again!, ...words }, o.fade); }, 250);
    let w = -1, p = -1, black = 0, gap = 0;
    while (performance.now() - t0 < 6000 && (w < 0 || (o.picture !== false && p < 0))) {
      await new Promise(r => requestAnimationFrame(r));
      const n = performance.now(); gap = Math.max(gap, n - last);
      const s = sample();
      if (isBlack(s.bg)) black += n - last;
      last = n;
      if (w < 0 && s.white > 20) w = Math.round(n - t0);
      if (p < 0 && !isBase(s.bg) && !isBlack(s.bg) && s.bg[2] < 120) p = Math.round(n - t0);
    }
    return { name, words: w, picture: p, black: Math.round(black), longestFrame: Math.round(gap) };
  };
  (window as any).takeLab = {
    async run() {
      const r: any[] = [];
      r.push(await measure('words only', img('ff0000', 0)));
      r.push(await measure('image, 1.5 s load, cued in Preview', img('ff0000', 1500), { cue: 1900 }));
      r.push(await measure('image, 1.5 s load, not cued', img('ff0000', 1500)));
      r.push(await measure('image never loads', { background: { content: { kind: 'IMAGE', src: `/slow/missing?u=${++uniq}` }, since: 1 } } as any, { picture: false }));
      r.push(await measure('image hangs', img('ff0000', 60000), { picture: false }));
      r.push(await measure('video, 2 s load, cued in Preview', vid(2000), { cue: 2600 }));
      r.push(await measure('video, 2 s load, not cued', vid(2000)));
      r.push(await measure('second take during the load', img('00ff00', 1500), { again: img('ff0000', 0) }));
      r.push(await measure('visualizer, cued in Preview', gen('COSMIC_NEBULA'), { cue: 2600, picture: false }));
      r.push(await measure('Cut, image cued', img('ff0000', 1500), { cue: 1900, fade: 0 }));
      r.push(await measure('Cut, image not cued', img('ff0000', 1500), { fade: 0 }));
      return r;
    },
  };
}
