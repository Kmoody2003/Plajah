// A card or domino table lying down in front of the player, on the train's table or in a club booth (playkit/tabletop/tableTilt.ts). The painted top is one flat picture
// under the game; the game's own rows lie on it, or stand up from it to face the player (parlor.css, "a card table lying down"). It is real CSS 3D: everything is tapped where it is seen.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { fitPlane, tiltForCards } from '../../../playkit/tabletop/tableTilt';
import './parlor.css';

/** already at a table inside one of the places (the train, a club booth) */
export const inPlace = (): boolean => typeof document !== 'undefined' && document.documentElement.classList.contains('venue-page');

const px = (el: Element, name: string) => parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0;

/** `fit`: the rows grow with the game (piles, spreads, split hands), so the cards come down in size until they all lie on the table. */
export function LyingTable({ top, children, testId, fit }: { top: React.ReactNode; children: React.ReactNode; testId?: string; fit?: boolean }) {
  const stage = useRef<HTMLDivElement>(null), lay = useRef<HTMLDivElement>(null), [plane, setPlane] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    const el = stage.current!, read = () => {
      const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
      const f = fitPlane({ height: h, edge: 16, stand: px(el, '--stand') }, tiltForCards(w));
      el.style.perspective = `${f.perspective}px`; el.style.perspectiveOrigin = `50% ${f.eye}px`;
      setPlane({ '--W': `${w}px`, '--L': `${f.length}px`, '--tilt': `${f.tilt}deg` } as React.CSSProperties);
    };
    read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = lay.current, box = el?.firstElementChild as HTMLElement | null; if (!fit || !el || !box) return;
    let k = 1, raf = 0;
    const read = () => {
      raf = 0; const rows = ([...box.children] as HTMLElement[]).filter(r => getComputedStyle(r).position !== 'absolute'), s = getComputedStyle(box); if (!rows.length || !el.clientHeight) return;
      const need = rows.reduce((n, r) => n + (r.offsetHeight ?? r.clientHeight) + (parseFloat(getComputedStyle(r).marginTop) || 0), 0) + (parseFloat(s.rowGap) || 0) * (rows.length - 1) + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
      const next = Math.max(0.45, Math.min(1, k * el.clientHeight / need));
      if (next < k - 0.004 || next > k + 0.05 || (next === 1 && k < 1)) { k = next; el.style.setProperty('--k', k.toFixed(3)); }
    };
    const soon = () => { raf ||= requestAnimationFrame(read); }, sizes = new ResizeObserver(soon);
    const watch = () => { sizes.disconnect(); sizes.observe(el); for (const r of box.children) sizes.observe(r); soon(); }, seen = new MutationObserver(watch);
    read(); seen.observe(box, { childList: true }); watch(); return () => { sizes.disconnect(); seen.disconnect(); cancelAnimationFrame(raf); };
  }, [fit]);
  return <div className="vt-stage" ref={stage} style={plane}><div className="vt-lying">{top}<div className="vt-lay" ref={lay} data-testid={testId}>{children}</div></div></div>;
}
