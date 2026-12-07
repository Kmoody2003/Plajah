// A quiet mantra on the left, vertically centred: one short line every ~80 s, faded in over 8 s and
// out over 8 s, with a few seconds of nothing between. No motion, no chrome, nothing to read twice.
// Lines live in docs/endless-hour/guided-breathing.md (`## mantras`), editable in Tela.

import React, { useEffect, useRef } from 'react';
import { mantraAt, type GuideScript } from '../../services/ora/stillness/guidedBreath';
import type { BreathSource } from './BreathGuide';

export const MantraColumn: React.FC<{ source: React.MutableRefObject<BreathSource | null>; script: GuideScript; enabled?: boolean }> = ({ source, script, enabled = true }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const text = useRef<HTMLDivElement | null>(null);
  const src = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let shownKey = -1;
    // Four times a second is plenty for an 8-second fade (CSS smooths between).
    const id = window.setInterval(() => {
      const s = source.current;
      if (!s || !box.current) return;
      const t = s.state.t + (performance.now() - s.at) / 1000;
      const m = mantraAt(t, script, s.seed, s.ctx);
      if (!m) { box.current.style.opacity = '0'; return; }
      if (m.key !== shownKey && m.opacity < 0.05) {
        shownKey = m.key;
        text.current!.textContent = m.text;
        src.current!.textContent = m.source ? `— ${m.source}` : '';
      }
      box.current.style.opacity = (m.key === shownKey ? m.opacity * 0.62 : 0).toFixed(3);
    }, 250);
    return () => window.clearInterval(id);
  }, [enabled, script, source]);

  if (!enabled) return null;
  return (
    <div
      ref={box}
      aria-hidden="true"
      className="absolute pointer-events-none select-none"
      style={{
        left: '5.5%', top: '50%', transform: 'translateY(-50%)', maxWidth: 'min(24vw, 360px)', opacity: 0,
        transition: 'opacity 1.2s linear', fontFamily: '"Cormorant Garamond", Georgia, serif', color: '#fff',
        textShadow: '0 2px 18px rgba(0,0,0,0.7)',
      }}
    >
      <div ref={text} style={{ fontSize: 'clamp(18px, 1.75vw, 28px)', fontStyle: 'italic', fontWeight: 400, lineHeight: 1.35, letterSpacing: '0.01em' }} />
      <div ref={src} style={{ fontSize: 'clamp(11px, 0.85vw, 14px)', marginTop: 10, opacity: 0.7, letterSpacing: '0.14em', textTransform: 'uppercase', fontFamily: 'Outfit, system-ui, sans-serif' }} />
    </div>
  );
};

export default MantraColumn;
