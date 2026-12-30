// One page of a word-page template, drawn by the live text engine: the thumbnail is the page you get.
import React, { useEffect, useRef, useState } from 'react';
import { getSharedTextSystem } from '../TelaWriter';
import { structureById, themeById } from '../../../services/tela/docTemplates/library';
import type { DocTemplate } from '../../../services/tela/docTemplates/types';
import { previewPage, type PagePreview } from '../../../services/tela/docTemplates/preview';

const previews = new Map<string, Promise<PagePreview>>();
function loadPreview(t: DocTemplate, pageIndex: number): Promise<PagePreview> {
  const key = `${t.id}:${pageIndex}`;
  let p = previews.get(key);
  if (!p) {
    p = getSharedTextSystem().then(sys => previewPage(sys, structureById(t.structureId)!.pages[pageIndex], themeById(t.themeId)!));
    p.catch(() => previews.delete(key));
    previews.set(key, p);
  }
  return p;
}

export function Preview({ t, page = 0, eager }: { t: DocTemplate; page?: number; eager?: boolean }) {
  const theme = themeById(t.themeId)!;
  const [pv, setPv] = useState<PagePreview | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setPv(null);
    const go = () => void loadPreview(t, page).then(v => { if (live) setPv(v); }).catch(() => {});
    if (eager || !ref.current || typeof IntersectionObserver === 'undefined') { go(); return () => { live = false; }; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '300px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [t, page, eager]);
  return (
    <div ref={ref} aria-hidden style={{ aspectRatio: '816 / 1056', width: '100%', background: theme.palette.paper, borderRadius: 4, overflow: 'hidden', boxShadow: '0 1px 0 rgba(255,255,255,.06), 0 6px 18px rgba(0,0,0,.35)' }}>
      {pv && <svg viewBox={`0 0 ${pv.width} ${pv.height}`} style={{ width: '100%', height: '100%', display: 'block' }} dangerouslySetInnerHTML={{ __html: pv.markup }} />}
    </div>
  );
}
