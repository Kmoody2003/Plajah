/**
 * Lets go of the drawing boards behind finished pictures.
 *
 * Signs, boards and labels are drawn on a canvas once and then used as a texture. The canvas stays for good, and on a phone or headset the browser keeps it
 * on the graphics chip, beside the texture made from it: Apex held 800 of them, 522 MB, most for towns that were not even in view (2026-12-28).
 * A canvas that has not changed for a while is kept as a small compressed picture instead. Whoever still holds the canvas and draws on it again finds it
 * back in place; when only the texture wants it, it is unpacked, and until then a tiny copy of it shows.
 */
import * as THREE from 'three';

type Canvas = HTMLCanvasElement;
interface Rest { source: THREE.Source; textures: Set<THREE.Texture>; version: number; since: number; state: 'up' | 'packing' | 'rest' | 'no'; w: number; h: number; blob: Blob | null; tiny: Canvas | null; ref: WeakRef<Canvas> | null; back: Canvas | null; waking: boolean; dropAt: number }
export interface RestingOptions {
  /** work may be done now (not while a race is on) */
  calm: () => boolean;
  /** only pictures of at least this many pixels */
  least?: number;
  /** ms without a change before a canvas is let go */
  still?: number;
  skip?: (t: THREE.Texture) => boolean;
}

export class RestingPictures {
  private readonly all = new Map<THREE.Source, Rest>(); private stack: THREE.Object3D[] = []; private restUntil = 0; private nextAt = 0; private busy = 0;
  readonly stats = { resting: 0, savedMB: 0, woken: 0 };
  constructor(private readonly scene: THREE.Scene, private readonly o: RestingOptions) {}

  private meet(t: THREE.Texture, now: number): void {
    const s = t.source; let r = this.all.get(s); if (r) { r.textures.add(t); return; }
    const c = s.data as unknown; if (!(c instanceof HTMLCanvasElement) || c.width * c.height < (this.o.least ?? 16384) || (t as THREE.VideoTexture).isVideoTexture) return;
    r = { source: s, textures: new Set([t]), version: s.version, since: now, state: this.o.skip?.(t) ? 'no' : 'up', w: c.width, h: c.height, blob: null, tiny: null, ref: null, back: null, waking: false, dropAt: 0 }; this.all.set(s, r);
  }

  /** Once a frame; it does little at a time. */
  step(now = performance.now()): void {
    for (const r of this.all.values()) if (r.back && now > r.dropAt) r.back = null;                          // sent by now
    if (!this.o.calm()) { this.stack.length = 0; return; }
    if (!this.stack.length) { if (now < this.restUntil) return; this.restUntil = now + 4000; this.stack.push(this.scene); }
    for (let n = 400; n-- > 0 && this.stack.length;) {
      const o = this.stack.pop() as THREE.Mesh; for (const c of o.children) this.stack.push(c);
      if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) this.meet(v as THREE.Texture, now);
    }
    if (this.busy > 7 || now < this.nextAt) return; this.nextAt = now + 60;
    let big: Rest | null = null;                                                                           // the biggest first: a hundred of them hold most of the memory
    for (const r of this.all.values()) {
      if (r.state !== 'up') continue; if (r.source.version !== r.version) { r.version = r.source.version; r.since = now; continue; }
      if (now - r.since >= (this.o.still ?? 6000) && (!big || r.w * r.h > big.w * big.h)) big = r;
    }
    if (big) this.pack(big);
  }

  private pack(r: Rest): void {
    const c = r.source.data as unknown as Canvas; r.state = 'packing'; this.busy++;
    const done = (blob: Blob | null): void => {
      this.busy--; if (!blob || r.source.version !== r.version) { r.state = 'up'; r.since = performance.now() + (blob ? 0 : 1e9); return; }
      const t = document.createElement('canvas'), k = Math.min(1, 24 / Math.max(r.w, r.h)); t.width = Math.max(1, Math.round(r.w * k)); t.height = Math.max(1, Math.round(r.h * k)); t.getContext('2d', { willReadFrequently: true })?.drawImage(c, 0, 0, t.width, t.height);
      r.blob = blob; r.tiny = t; r.ref = new WeakRef(c); this.lay(r);
    };
    try { c.toBlob(done, 'image/webp', 0.95); } catch { this.busy--; r.state = 'no'; }                       // a picture from another site may not be read
  }
  /** (apart from `pack`: made in there, these two functions would hold the canvas for as long as the texture lives) */
  private lay(r: Rest): void {
    r.state = 'rest'; this.stats.resting++; this.stats.savedMB += r.w * r.h * 4 / 1048576;
    Object.defineProperty(r.source, 'data', { configurable: true, enumerable: true, get: () => this.read(r), set: (v: unknown) => { this.up(r); (r.source as { data: unknown }).data = v; } });
  }
  private up(r: Rest): void { Object.defineProperty(r.source, 'data', { configurable: true, enumerable: true, writable: true, value: r.ref?.deref() ?? r.back ?? r.tiny }); if (r.state === 'rest') { this.stats.resting--; this.stats.savedMB -= r.w * r.h * 4 / 1048576; } r.state = 'up'; r.version = r.source.version; r.since = performance.now(); r.blob = null; }
  private read(r: Rest): unknown {
    const live = r.ref?.deref(); if (live) return live;                                                     // its owner still has it and may have drawn on it
    if (r.back) return r.back; void this.unpack(r, true); return r.tiny;
  }
  private async unpack(r: Rest, resend: boolean): Promise<void> {
    if (r.waking || !r.blob) return; r.waking = true;
    try {
      const bmp = await createImageBitmap(r.blob), c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close();
      if (r.state !== 'rest') return; r.back = c; r.dropAt = performance.now() + 4000; this.stats.woken++;
      if (resend) { for (const t of r.textures) { t.dispose(); t.needsUpdate = true; } r.version = r.source.version; }
    } catch { /* it stays small */ } finally { r.waking = false; }
  }
  /** canvases really gone from memory (the browser clears them in its own time) */
  get gone(): number { let n = 0; for (const r of this.all.values()) if (r.state === 'rest' && !r.ref?.deref()) n++; return n; }
  /** true when the picture is there in full; otherwise it is being unpacked */
  awake(t: THREE.Texture): boolean { const r = this.all.get(t.source); if (!r || r.state !== 'rest' || r.ref?.deref() || r.back) return true; void this.unpack(r, false); return false; }
}
