// What a window's clips really do. No pixel readback: reading the canvas back every frame slowed the
// decoder to 65 % by itself, which looks exactly like the fault being measured.
export function installProbe() {
  const M: any = (window as any).__m = { seeks: 0, rates: 0, log: [], vids: [] as any[], raf: [], takeAt: 0 };
  M.reset = () => { Object.assign(M, { seeks: 0, rates: 0, log: [], raf: [], takeAt: Date.now() }); for (const s of M.vids) Object.assign(s, { t: s.e.currentTime, moved: 0, still: 0, first: 0, stalls: 0, frozen: 0 }); };
  const P = HTMLMediaElement.prototype;
  for (const [k, c] of [['currentTime', 'seeks'], ['playbackRate', 'rates']]) {
    const d = Object.getOwnPropertyDescriptor(P, k)!;
    Object.defineProperty(P, k, { ...d, set(v) { M[c]++; const e = this as HTMLVideoElement; M.log.push([Date.now() - M.takeAt, k, +v.toFixed(3), 'at', +e.currentTime.toFixed(3), 'rs', e.readyState]); d.set!.call(this, v); } });
  }
  const ce = document.createElement.bind(document);
  document.createElement = ((t: string, o: any) => { const e: any = ce(t, o); if (t === 'video') M.vids.push({ e, t: 0, moved: 0, still: 0, first: 0, stalls: 0, frozen: 0 }); return e; }) as any;
  const f = (ts: number) => {
    M.raf.push(ts);
    for (const s of M.vids) {
      const now = s.e.currentTime;
      if (now !== s.t && !s.e.seeking && s.e.readyState >= 2) {
        if (!s.first) s.first = Date.now();
        else if (s.moved && ts - s.moved > 100) { s.stalls++; s.frozen += ts - s.moved; s.still = Math.max(s.still, ts - s.moved); }
        s.moved = ts;
      }
      s.t = now;
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}
