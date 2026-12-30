// One page of a designed publication layout (news layouts, magazines, catalogues), drawn from its real vector objects.
import React, { useEffect, useRef, useState } from 'react';
import type { TemplateLike } from '../../../services/journalist/articleTela';
import type { TelaVectorObject } from '../../../types';

const Svg = React.lazy(() => import('../TelaVector').then(m => ({ default: m.TelaStaticSvg })));
export const PublicationPreview: React.FC<{ t: Pick<TemplateLike, 'width' | 'height' | 'palette' | 'pages'>; page?: number }> = ({ t, page = 0 }) => {
  const box = useRef<HTMLDivElement>(null), [objects, setObjects] = useState<TelaVectorObject[] | null>(null);
  useEffect(() => {
    let on = true; const go = () => { try { const o = t.pages[page]?.build(); if (on && o) setObjects(o); } catch { /* the paper colour stays */ } };
    if (!box.current || typeof IntersectionObserver === 'undefined') { go(); return () => { on = false; }; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '200px' });
    io.observe(box.current); return () => { on = false; io.disconnect(); };
  }, [t, page]);
  return <div ref={box} aria-hidden style={{ aspectRatio: '816 / 1056', overflow: 'hidden', borderRadius: 4, background: t.palette[0], pointerEvents: 'none' }}>{objects && <React.Suspense fallback={null}><Svg objects={objects} width={t.width} height={t.height} /></React.Suspense>}</div>;
};
export default PublicationPreview;
