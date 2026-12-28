/**
 * Paints a page's own HUD (its canvases and its words) into one canvas. A VR session does not show the page, so without this the speed, the map and the
 * countdown would be gone. Not a browser: canvases, text and plain backgrounds, which is what a racing HUD is made of.
 */
interface Item { el: HTMLElement; canvas: HTMLCanvasElement | null; css: CSSStyleDeclaration }

export class HudMirror {
  private items: Item[] = [];
  private scannedAt = -Infinity;
  constructor(private readonly roots: () => (HTMLElement | null | undefined)[]) {}

  private scan(): void {
    this.items = [];
    for (const root of this.roots()) {
      if (!root?.isConnected) continue;
      for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
        const canvas = el instanceof HTMLCanvasElement ? el : null;
        if (el.closest('svg')) continue;
        this.items.push({ el, canvas, css: getComputedStyle(el) });
      }
    }
  }

  paint(ctx: CanvasRenderingContext2D, now = performance.now()): void {
    if (now - this.scannedAt > 700) { this.scannedAt = now; this.scan(); }
    const { width, height } = ctx.canvas, sx = width / innerWidth, sy = height / innerHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height); ctx.setTransform(sx, 0, 0, sy, 0, 0);
    const range = document.createRange();
    for (const { el, canvas, css } of this.items) {
      if (!el.isConnected) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1 || css.visibility === 'hidden' || +css.opacity < 0.05) continue;
      ctx.globalAlpha = +css.opacity || 1;
      if (canvas) { if (canvas.width && canvas.height) ctx.drawImage(canvas, box.left, box.top, box.width, box.height); continue; }
      if (css.backgroundColor !== 'transparent' && !/, 0\)$/.test(css.backgroundColor)) { ctx.fillStyle = css.backgroundColor; ctx.beginPath(); ctx.roundRect(box.left, box.top, box.width, box.height, Math.min(parseFloat(css.borderTopLeftRadius) || 0, box.height / 2)); ctx.fill(); }
      if (css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0) { ctx.strokeStyle = css.outlineColor; ctx.lineWidth = parseFloat(css.outlineWidth); ctx.beginPath(); ctx.roundRect(box.left - 2, box.top - 2, box.width + 4, box.height + 4, 14); ctx.stroke(); }   // which button the controller is on
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent!.trim()) continue;
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect(), text = n.textContent!.trim().replace(/\s+/g, ' ');
        ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`; ctx.fillStyle = css.color; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        (ctx as unknown as { letterSpacing: string }).letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
        ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 4;
        ctx.fillText(css.textTransform === 'uppercase' ? text.toUpperCase() : text, r.left, r.top + r.height / 2, r.width + 4);
        ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
  }
}
