import { useCallback, useEffect, useMemo, useRef, type RefObject, type TouchEvent } from 'react';

/**
 * One place to scroll. Pinned phone chrome (a header, a bottom tab dock) is not itself scrollable,
 * so a vertical swipe that starts on it used to either do nothing or drag some *other* scroller.
 * Spread the returned handlers on that chrome (and give it `touch-action: pan-x`) and a vertical
 * swipe anywhere on it scrolls the page's single content scroller instead — with a short fling.
 * Horizontal swipes are left alone, so a sideways-scrolling tab row keeps working natively.
 */
export function useForwardVerticalDrag(targetRef: RefObject<HTMLElement | null>) {
  const s = useRef({ x: 0, y: 0, lastY: 0, lastT: 0, v: 0, axis: '' as '' | 'x' | 'y', raf: 0 });

  const stopFling = useCallback(() => {
    if (s.current.raf) cancelAnimationFrame(s.current.raf);
    s.current.raf = 0;
  }, []);

  useEffect(() => stopFling, [stopFling]);

  return useMemo(() => ({
    onTouchStart: (e: TouchEvent) => {
      stopFling();
      const t = e.touches[0];
      if (!t) return;
      Object.assign(s.current, { x: t.clientX, y: t.clientY, lastY: t.clientY, lastT: performance.now(), v: 0, axis: '' });
    },
    onTouchMove: (e: TouchEvent) => {
      const t = e.touches[0];
      const el = targetRef.current;
      if (!t || !el) return;
      const st = s.current;
      if (!st.axis) {
        const dx = Math.abs(t.clientX - st.x), dy = Math.abs(t.clientY - st.y);
        if (dx < 6 && dy < 6) return;
        st.axis = dy > dx ? 'y' : 'x';
      }
      if (st.axis !== 'y') return;
      const now = performance.now();
      const d = st.lastY - t.clientY;
      el.scrollTop += d;
      const dt = Math.max(1, now - st.lastT);
      st.v = 0.8 * (d / dt) + 0.2 * st.v; // px per ms, smoothed
      st.lastY = t.clientY; st.lastT = now;
    },
    onTouchEnd: () => {
      const el = targetRef.current;
      const st = s.current;
      if (!el || st.axis !== 'y' || Math.abs(st.v) < 0.15) return;
      let v = st.v * 16; // px per frame
      const step = () => {
        el.scrollTop += v;
        v *= 0.95;
        st.raf = Math.abs(v) > 0.5 ? requestAnimationFrame(step) : 0;
      };
      st.raf = requestAnimationFrame(step);
    },
  }), [targetRef, stopFling]);
}
