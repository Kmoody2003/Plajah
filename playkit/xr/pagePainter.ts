/**
 * Paints a piece of a web page (a card, a panel, a HUD) into a canvas, so it can hang in the air in a VR session, which does not show the page.
 * Not a browser: boxes, borders, plain and linear-gradient backgrounds, pictures, drawings, form controls and text, which is what game menus are made of.
 */
const styles = new WeakMap<Element, CSSStyleDeclaration>();
const css = (e: Element): CSSStyleDeclaration => { let s = styles.get(e); if (!s) styles.set(e, s = getComputedStyle(e)); return s; };
export const clear = (c: string): boolean => c === 'transparent' || /^rgba\(.*, 0\)$/.test(c);
const pictures = new Map<string, HTMLImageElement>();
/** called when a picture that was missing has arrived */
export let onPicture: () => void = () => undefined;
export function setOnPicture(f: () => void): void { onPicture = f; }

function picture(url: string): HTMLImageElement | null {
  let i = pictures.get(url);
  if (!i) { if (pictures.size > 300) pictures.clear(); i = new Image(); if (/^https?:/.test(url) && !url.startsWith(location.origin)) i.crossOrigin = 'anonymous'; i.onload = () => onPicture(); i.src = url; pictures.set(url, i); }
  return i.complete && i.naturalWidth ? i : null;
}
function drawn(svg: Element, w: number, h: number): HTMLImageElement | null {
  const c = svg.cloneNode(true) as SVGElement; c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', String(Math.ceil(w))); c.setAttribute('height', String(Math.ceil(h))); c.style.color = css(svg).color;
  return picture('data:image/svg+xml,' + encodeURIComponent(c.outerHTML));
}
/** pieces between commas that are not inside brackets */
const parts = (s: string): string[] => { const out: string[] = []; let d = 0, a = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') d--; else if (s[i] === ',' && !d) { out.push(s.slice(a, i).trim()); a = i + 1; } } out.push(s.slice(a).trim()); return out; };

export function gradientOf(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, w: number, h: number): CanvasGradient | null {
  const m = /^linear-gradient\((.*)\)$/s.exec(value); if (!m) return null;
  const p = parts(m[1]); let deg = 180;
  if (/deg$/.test(p[0])) deg = parseFloat(p.shift()!);
  else if (/^to /.test(p[0])) { const t = p.shift()!; deg = t.includes('right') ? (t.includes('top') ? 45 : t.includes('bottom') ? 135 : 90) : t.includes('left') ? (t.includes('top') ? 315 : t.includes('bottom') ? 225 : 270) : t.includes('top') ? 0 : 180; }
  const a = deg * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a), len = (Math.abs(w * sx) + Math.abs(h * sy)) / 2, cx = x + w / 2, cy = y + h / 2;
  const g = ctx.createLinearGradient(cx - sx * len, cy - sy * len, cx + sx * len, cy + sy * len);
  const stops = p.map((s) => { const k = /^(.*?\)|#\w+|\w+)\s*([\d.]+%)?/.exec(s); return { c: k?.[1] ?? 'transparent', at: k?.[2] ? parseFloat(k[2]) / 100 : NaN }; });
  if (stops.length < 2) return null;
  if (Number.isNaN(stops[0].at)) stops[0].at = 0; if (Number.isNaN(stops[stops.length - 1].at)) stops[stops.length - 1].at = 1;
  for (let i = 1; i < stops.length; i++) if (Number.isNaN(stops[i].at)) { let j = i; while (Number.isNaN(stops[j].at)) j++; const from = stops[i - 1].at; for (let k = i; k < j; k++) stops[k].at = from + (stops[j].at - from) * (k - i + 1) / (j - i + 1); }
  try { for (const s of stops) g.addColorStop(Math.max(0, Math.min(1, s.at)), s.c); } catch { return null; }
  return g;
}

function words(ctx: CanvasRenderingContext2D, n: Text, s: CSSStyleDeclaration, zoom: number): void {
  const raw = n.data; if (!raw.trim()) return;
  const range = document.createRange(); range.selectNodeContents(n);
  const rects = range.getClientRects(); if (!rects.length) return;
  ctx.font = `${s.fontStyle} ${s.fontWeight} ${parseFloat(s.fontSize) * zoom}px ${s.fontFamily}`; ctx.fillStyle = s.color; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  (ctx as unknown as { letterSpacing: string }).letterSpacing = s.letterSpacing === 'normal' ? '0px' : parseFloat(s.letterSpacing) * zoom + 'px';
  const put = (t: string, r: { left: number; top: number; width: number; height: number }): void => { t = t.trim().replace(/\s+/g, ' '); if (!t) return; ctx.fillText(s.textTransform === 'uppercase' ? t.toUpperCase() : s.textTransform === 'capitalize' ? t.replace(/\b\w/g, (c) => c.toUpperCase()) : t, r.left, r.top + r.height / 2, Math.max(8, r.width) + 4); };
  const top = rects[0].top; let oneLine = true; for (const r of rects) if (Math.abs(r.top - top) > r.height * 0.6) { oneLine = false; break; }
  if (oneLine) { put(raw, range.getBoundingClientRect()); return; }
  let line = '', box: { left: number; top: number; width: number; height: number } | null = null;
  for (const m of raw.matchAll(/\S+/g)) {                                                     // wrapped text: gather the words of each line
    range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const r = range.getBoundingClientRect();
    if (box && Math.abs(r.top - box.top) < r.height * 0.6) { line += ' ' + m[0]; box.width = r.right - box.left; } else { if (box) put(line, box); line = m[0]; box = { left: r.left, top: r.top, width: r.width, height: r.height }; }
  }
  if (box) put(line, box);
}

function control(ctx: CanvasRenderingContext2D, e: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, b: DOMRect, s: CSSStyleDeclaration): void {
  const type = e instanceof HTMLInputElement ? e.type : 'text', mid = b.top + b.height / 2, accent = s.accentColor !== 'auto' ? s.accentColor : '#FF8C00';
  if (type === 'range') {
    const i = e as HTMLInputElement, lo = +(i.min || 0), hi = +(i.max || 100), k = hi > lo ? (+i.value - lo) / (hi - lo) : 0, x = b.left + 8 + k * (b.width - 16);
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.beginPath(); ctx.roundRect(b.left, mid - 3, b.width, 6, 3); ctx.fill(); ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(b.left, mid - 3, x - b.left, 6, 3); ctx.fill(); ctx.beginPath(); ctx.arc(x, mid, 8, 0, 7); ctx.fill(); return;
  }
  if (type === 'checkbox' || type === 'radio') {
    const on = (e as HTMLInputElement).checked; ctx.fillStyle = on ? accent : 'rgba(255,255,255,.14)'; ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(b.left, b.top, b.width, b.height, type === 'radio' ? b.width / 2 : 4); ctx.fill(); ctx.stroke();
    if (on) { ctx.strokeStyle = '#14001c'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(b.left + b.width * 0.25, mid); ctx.lineTo(b.left + b.width * 0.45, b.top + b.height * 0.72); ctx.lineTo(b.left + b.width * 0.78, b.top + b.height * 0.28); ctx.stroke(); } return;
  }
  const t = e instanceof HTMLSelectElement ? (e.selectedOptions[0]?.textContent ?? '') + '  ▾' : e.value || e.placeholder; ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; ctx.fillStyle = s.color; ctx.globalAlpha *= e.value ? 1 : 0.5; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(t, b.left + (parseFloat(s.paddingLeft) || 4), mid, b.width - 8);
}

/** Paints `e` and what is in it. The context is set so that page coordinates land where they should; `hot` gets a light round it. */
export function paintPage(ctx: CanvasRenderingContext2D, e: Element, hot: Element | null = null, alpha = 1): void {
  const s = css(e); if (s.display === 'none') return;
  const a = alpha * (+s.opacity || 0); if (a < 0.04) return;
  const b = e.getBoundingClientRect(), shown = s.visibility !== 'hidden' && b.width >= 1 && b.height >= 1;
  ctx.globalAlpha = a;
  if (shown) {
    const r = Math.min(parseFloat(s.borderTopLeftRadius) * (s.borderTopLeftRadius.endsWith('%') ? b.width / 100 : 1) || 0, b.height / 2, b.width / 2), box = (): void => { ctx.beginPath(); ctx.roundRect(b.left, b.top, b.width, b.height, r); };
    if (!clear(s.backgroundColor)) { ctx.fillStyle = s.backgroundColor; box(); ctx.fill(); }
    if (s.backgroundImage !== 'none') for (const layer of parts(s.backgroundImage).reverse()) {
      const g = gradientOf(ctx, layer, b.left, b.top, b.width, b.height), u = g ? null : /^url\("?(.*?)"?\)$/.exec(layer)?.[1], im = u ? picture(u) : null;
      if (g && s.webkitBackgroundClip !== 'text') { ctx.fillStyle = g; box(); ctx.fill(); }
      if (im) { const k = (s.backgroundSize === 'contain' ? Math.min : Math.max)(b.width / im.naturalWidth, b.height / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; ctx.save(); box(); ctx.clip(); ctx.drawImage(im, b.left + (b.width - w) / 2, b.top + (b.height - h) / 2, w, h); ctx.restore(); }
    }
    const bw = parseFloat(s.borderTopWidth); if (bw > 0 && !clear(s.borderTopColor) && s.borderTopStyle !== 'none') { ctx.strokeStyle = s.borderTopColor; ctx.lineWidth = bw; if (parseFloat(s.borderLeftWidth) > 0) { box(); } else { ctx.beginPath(); ctx.moveTo(b.left, b.top); ctx.lineTo(b.right, b.top); } ctx.stroke(); }
    if (e === hot || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0)) { ctx.strokeStyle = e === hot ? '#00DAF3' : s.outlineColor; ctx.lineWidth = e === hot ? 3 : parseFloat(s.outlineWidth); box(); ctx.stroke(); }
    try {
      if (e instanceof HTMLCanvasElement || e instanceof HTMLVideoElement) { if (e instanceof HTMLVideoElement ? e.readyState > 1 && (e.crossOrigin !== null || !/^https?:/.test(e.currentSrc) || e.currentSrc.startsWith(location.origin + '/')) : e.width && e.height) ctx.drawImage(e, b.left, b.top, b.width, b.height); return; }
      if (e instanceof SVGSVGElement) { const im = drawn(e, b.width, b.height); if (im) ctx.drawImage(im, b.left, b.top, b.width, b.height); return; }
      if (e instanceof HTMLImageElement) { const im = picture(e.currentSrc || e.src); if (im) { const k = s.objectFit === 'cover' ? Math.max(b.width / im.naturalWidth, b.height / im.naturalHeight) : s.objectFit === 'contain' ? Math.min(b.width / im.naturalWidth, b.height / im.naturalHeight) : 0, w = k ? im.naturalWidth * k : b.width, h = k ? im.naturalHeight * k : b.height; ctx.save(); box(); ctx.clip(); ctx.drawImage(im, b.left + (b.width - w) / 2, b.top + (b.height - h) / 2, w, h); ctx.restore(); } return; }
      if (e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement) { control(ctx, e, b, s); return; }
    } catch { return; }                                                                       // a picture from elsewhere: left out
  }
  const cut = shown && (s.overflowY !== 'visible' || s.overflowX !== 'visible');
  if (cut) { ctx.save(); ctx.beginPath(); ctx.rect(b.left, b.top, b.width, b.height); ctx.clip(); }
  const zoom = e instanceof HTMLElement && e.offsetHeight > 0 && s.transform !== 'none' ? b.height / e.offsetHeight : 1;
  for (const n of e.childNodes) {
    if (n.nodeType === 1) paintPage(ctx, n as Element, hot, a);
    else if (n.nodeType === 3 && shown) { ctx.globalAlpha = a; if (s.webkitBackgroundClip === 'text' && s.backgroundImage !== 'none') { const g = gradientOf(ctx, s.backgroundImage, b.left, b.top, b.width, b.height); words(ctx, n as Text, new Proxy(s, { get: (t, k) => (k === 'color' ? g ?? t.color : Reflect.get(t, k, t)) }), zoom); } else words(ctx, n as Text, s, zoom); }
  }
  if (cut) ctx.restore();
}
