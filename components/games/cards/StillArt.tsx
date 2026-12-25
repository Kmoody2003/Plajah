// Card drawings are dozens of SVG elements each, and a table shows thirty or more cards. The first time a drawing appears
// it is saved as a picture; every later copy is a single <img>, so dealing and sweeping cards stays cheap on phones.
import React, { useEffect, useRef, useState } from 'react';

const saved = new Map<string, string>();

/** `id` must name everything the drawing depends on (card, skin, colours). The child must render one <svg>. */
export default function StillArt({ id, className, fit = 'fill', children }: { id: string; className?: string; fit?: 'fill' | 'cover'; children: React.ReactNode }) {
  const host = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState(() => saved.get(id) ?? '');
  useEffect(() => {
    let src = saved.get(id) ?? '';
    const svg = host.current?.querySelector('svg');
    if (!src && svg) {
      try {
        const css = getComputedStyle(svg), box = svg.viewBox.baseVal;
        const copy = svg.cloneNode(true) as SVGSVGElement;
        copy.setAttribute('width', String(box.width * 8)); copy.setAttribute('height', String(box.height * 8));
        copy.removeAttribute('class'); copy.style.color = css.color;
        const text = new XMLSerializer().serializeToString(copy).replace(/var\((--[\w-]+)\)/g, (_, v) => css.getPropertyValue(v).trim() || 'currentColor');
        src = `data:image/svg+xml,${encodeURIComponent(text)}`;
        saved.set(id, src);
      } catch { /* keep the live drawing */ }
    }
    setUrl(src);
  }, [id]);
  if (url && saved.get(id) === url) return <img src={url} className={className} style={{ objectFit: fit }} alt="" aria-hidden="true" draggable={false} />;
  return <span ref={host} style={{ display: 'contents' }}>{children}</span>;
}
