// playkit/render/groundMemory.ts
// Ground that remembers what went over it.
//
// Every tyre, boot or hoof changes the ground a little, and the change stays: rubber laid and stone polished where everyone drives, a line dried through
// the rain, mud carried onto the pavement, grass pressed flat. A game says where something touched (`stroke`); any ground material reads it back at a
// world position (`at`), whatever mesh or UVs that ground has.
//
// How it stays cheap: the world is cut into 16 m squares and only squares that were touched exist, 64 x 64 texels each (25 cm). The strokes are drawn
// on the processor, a few dozen texels each, and only the changed squares are sent to the card, a few a frame. The card reads two small textures.
import * as THREE from 'three/webgpu';
import { float, floor, fract, mix, step, texture, vec2, vec4 } from 'three/tsl';

/** what one pass adds, 0..1 of what is left to add. `polish` rubber laid, stone worn smooth; `swept` water and dust pushed off; `carried` mud, sand
 *  brought from elsewhere; `pressed` grass, snow or soft ground flattened */
export interface GroundTouch { polish?: number; swept?: number; carried?: number; pressed?: number }
/** the share lost per second. Polish is worn in and stays unless the game says otherwise */
export interface GroundFade { polish?: number; swept?: number; carried?: number; pressed?: number }

const SQUARE = 16, RES = 64, PAD = RES + 2, RING = 256;                         // metres, texels a side, with a border so filtering never crosses squares; squares round the index
const TEXEL = SQUARE / RES;

/** a number 0..1 that is the same for one spot of ground whichever square's copy of it is being drawn (a border texel and the texel it repeats must agree) */
const chance = (gx: number, gz: number, n: number): number => { let h = Math.imul(gx, 374761393) ^ Math.imul(gz, 668265263) ^ Math.imul(n, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

interface Square { cx: number; cz: number; slot: number; used: number; dirty: boolean }

export class GroundMemory {
  readonly side: number; readonly slots: number;
  readonly pixels: Uint8Array;
  private index = new Uint8Array(RING * RING * 4);
  private squares = new Map<string, Square>(); private free: number[] = []; private queue: Square[] = [];
  private atlas: THREE.DataTexture; private map: THREE.DataTexture;
  private tileScratch = new Uint8Array(PAD * PAD * 4);
  private clock = 0; private fadeAt: IterableIterator<Square> | null = null; private owed = 0; private round = 0;
  readonly stats = { squares: 0, strokes: 0, sent: 0, recycled: 0 };

  /** `size`: texels along a side of the sheet, 4 bytes each (2048: 961 squares, a quarter of a square kilometre of touched ground) */
  constructor(size = 2048) {
    this.side = Math.floor(size / PAD); this.slots = this.side * this.side;
    for (let i = this.slots - 1; i > 0; i--) this.free.push(i);                  // slot 0 stays blank: ground nobody touched
    this.pixels = new Uint8Array(size * size * 4);
    this.atlas = new THREE.DataTexture(this.pixels, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.atlas.magFilter = this.atlas.minFilter = THREE.LinearFilter; this.atlas.generateMipmaps = false; this.atlas.needsUpdate = true; this.atlas.name = 'ground-memory';
    this.map = new THREE.DataTexture(this.index, RING, RING, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.map.magFilter = this.map.minFilter = THREE.NearestFilter; this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping; this.map.generateMipmaps = false; this.map.needsUpdate = true;
    this.map.name = 'ground-memory-index';
  }

  private square(cx: number, cz: number): Square {
    const key = cx + ',' + cz, had = this.squares.get(key); if (had) { had.used = this.clock; return had; }
    // two squares a whole ring apart share an index entry, and the sheet is finite: whoever has gone longest untouched gives way
    const ix = ((cx % RING) + RING) % RING, iz = ((cz % RING) + RING) % RING, at = (iz * RING + ix) * 4, there = this.index[at] + this.index[at + 1] * 256;
    if (there) for (const s of this.squares.values()) if (s.slot === there) { this.drop(s); break; }
    if (!this.free.length) { let old: Square | null = null; for (const s of this.squares.values()) if (!old || s.used < old.used) old = s; if (old) { this.drop(old); this.stats.recycled++; } }
    const s: Square = { cx, cz, slot: this.free.pop()!, used: this.clock, dirty: false };
    this.index[at] = s.slot & 255; this.index[at + 1] = s.slot >> 8; this.index[at + 2] = (Math.floor(cx / RING) & 15) | ((Math.floor(cz / RING) & 15) << 4); this.index[at + 3] = 255;
    this.map.needsUpdate = true; this.squares.set(key, s); this.stats.squares = this.squares.size;
    return s;
  }
  private corner(slot: number): number { return (Math.floor(slot / this.side) * PAD * this.atlas.image.width + (slot % this.side) * PAD) * 4; }
  private drop(s: Square): void {
    const o = this.corner(s.slot), W = this.atlas.image.width * 4;
    for (let y = 0; y < PAD; y++) this.pixels.fill(0, o + y * W, o + y * W + PAD * 4);
    const ix = ((s.cx % RING) + RING) % RING, iz = ((s.cz % RING) + RING) % RING; this.index.fill(0, (iz * RING + ix) * 4, (iz * RING + ix) * 4 + 4);
    this.squares.delete(s.cx + ',' + s.cz); this.free.push(s.slot); this.map.needsUpdate = true; this.stats.squares = this.squares.size;
  }
  private mark(s: Square): void { if (!s.dirty) { s.dirty = true; this.queue.push(s); } }

  /** something `width` metres wide went from (x0, z0) to (x1, z1); its edges fade out over `soft` metres. `level`: however often it passes,
   *  the ground only ever comes up to the shape of one full pass, so a soft edge stays soft (added up without end, it fills and turns hard) */
  stroke(x0: number, z0: number, x1: number, z1: number, width: number, t: GroundTouch, soft = TEXEL, level = false): void {
    const add = [t.polish ?? 0, t.swept ?? 0, t.carried ?? 0, t.pressed ?? 0], half = width / 2, edge = Math.max(TEXEL, soft), reach = half + edge, dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz || 1e-9;
    const lox = Math.min(x0, x1) - reach, hix = Math.max(x0, x1) + reach, loz = Math.min(z0, z1) - reach, hiz = Math.max(z0, z1) + reach, W = this.atlas.image.width * 4;
    this.stats.strokes++;
    // (a square's border repeats its neighbours' edge texels, so a stroke near an edge is drawn in both)
    for (let cx = Math.floor((lox - TEXEL) / SQUARE); cx <= Math.floor((hix + TEXEL) / SQUARE); cx++) for (let cz = Math.floor((loz - TEXEL) / SQUARE); cz <= Math.floor((hiz + TEXEL) / SQUARE); cz++) {
      const ox = cx * SQUARE - TEXEL / 2, oz = cz * SQUARE - TEXEL / 2;          // the middle of border texel 0
      const i0 = Math.max(0, Math.ceil((lox - ox) / TEXEL)), i1 = Math.min(PAD - 1, Math.floor((hix - ox) / TEXEL)), j0 = Math.max(0, Math.ceil((loz - oz) / TEXEL)), j1 = Math.min(PAD - 1, Math.floor((hiz - oz) / TEXEL));
      if (i0 > i1 || j0 > j1) continue;
      let s: Square | null = null, o = 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = ox + i * TEXEL, z = oz + j * TEXEL, u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / l2));
        const k = Math.min(1, (reach - Math.hypot(x0 + dx * u - x, z0 + dz * u - z)) / edge); if (k <= 0) continue;
        if (!s) { s = this.square(cx, cz); o = this.corner(s.slot); this.mark(s); }
        const p = o + j * W + i * 4, luck = chance(cx * RES + i, cz * RES + j, this.stats.strokes), full = level ? 255 * k * k * (3 - 2 * k) : 255;
        // rounded by chance, not down: a pass that adds less than one step of 256 still counts, one time in so many
        for (let c = 0; c < 4; c++) if (add[c] > 0 && this.pixels[p + c] < full) this.pixels[p + c] = Math.min(255, this.pixels[p + c] + Math.floor((full - this.pixels[p + c]) * add[c] * (level ? 1 : k) + luck));
      }
    }
  }

  /** once a frame. `fade`: what goes in a second (rain filling the dry line again, mud washing off) */
  update(dt: number, fade: GroundFade = {}): void {
    this.clock += dt;
    // a few squares a frame, each owed the time since the round began: all of them about every four seconds
    const rate = [fade.polish ?? 0, fade.swept ?? 0, fade.carried ?? 0, fade.pressed ?? 0];
    if (!rate.some((r) => r > 0) || !this.squares.size) { this.fadeAt = null; return; }
    if (!this.fadeAt) { this.fadeAt = this.squares.values(); this.owed = 4; this.round++; }
    const W = this.atlas.image.width * 4, keep = rate.map((r) => Math.exp(-r * this.owed));
    for (let n = Math.ceil(this.squares.size * dt / 4); n > 0; n--) {
      const r = this.fadeAt.next(); if (r.done) { this.fadeAt = null; break; }
      const o = this.corner(r.value.slot); let any = false;
      for (let y = 0; y < PAD; y++) for (let x = 0, p = o + y * W; x < PAD; x++, p += 4) for (let c = 0; c < 4; c++) {
        const v = this.pixels[p + c]; if (v && rate[c] > 0) { this.pixels[p + c] = Math.floor(v * keep[c] + chance(r.value.cx * RES + x, r.value.cz * RES + y, this.round) * 0.999); any = true; }
      }
      if (any) this.mark(r.value);
    }
  }

  /** send up to `most` changed squares to the card. `renderer`: three's WebGPU renderer; on any other the whole sheet goes, at most twice a second */
  send(renderer: unknown, most = 12): void {
    if (!this.queue.length) return;
    const backend = (renderer as { backend?: { isWebGPUBackend?: boolean; device?: GPUDevice; has?: (t: unknown) => boolean; get: (t: unknown) => { texture?: GPUTexture } } }).backend;
    if (backend?.isWebGPUBackend && backend.device) {
      const gpu = backend.has && !backend.has(this.atlas) ? undefined : backend.get(this.atlas).texture; if (!gpu) return;     // nothing drawn with it yet: the first use takes the whole sheet
      const W = this.atlas.image.width * 4;
      const tileRowBytes = PAD * 4;
      const scratch = this.tileScratch;
      for (const s of this.queue.splice(0, most)) {
        s.dirty = false; if (this.squares.get(s.cx + ',' + s.cz) !== s) continue;
        const ox = (s.slot % this.side) * PAD, oy = Math.floor(s.slot / this.side) * PAD;
        const base = this.corner(s.slot);
        // Copy only this 66x66 square (17.4 KB) into a tight staging slice instead of passing the full 16 MB atlas across WebGPU IPC!
        for (let y = 0; y < PAD; y++) {
          const srcOff = base + y * W;
          scratch.set(this.pixels.subarray(srcOff, srcOff + tileRowBytes), y * tileRowBytes);
        }
        backend.device.queue.writeTexture({ texture: gpu, origin: [ox, oy] }, scratch, { offset: 0, bytesPerRow: tileRowBytes }, [PAD, PAD]);
        this.stats.sent++;
      }
    } else if (this.clock - this.sentAll > 0.5) { this.sentAll = this.clock; for (const s of this.queue) s.dirty = false; this.queue.length = 0; this.atlas.needsUpdate = true; }
  }
  private sentAll = -1;

  /** (polish, swept, carried, pressed) at a world position, as a shader node: zero where nothing went */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  at(xz: any): any {
    const q = xz.div(SQUARE), c = floor(q), size = this.atlas.image.width;
    const e = texture(this.map, c.add(0.5).div(RING)).level(float(0)).mul(255.0).add(0.5).floor(), slot = e.x.add(e.y.mul(256.0));
    // an entry belongs to one square of every ring's worth: the ring number tells them apart
    const ring = floor(c.div(RING)), id = ring.x.sub(floor(ring.x.div(16.0)).mul(16.0)).add(ring.y.sub(floor(ring.y.div(16.0)).mul(16.0)).mul(16.0));
    const mine = float(1.0).sub(step(float(0.5), e.z.sub(id).abs()));
    const row = floor(slot.div(this.side)), at = vec2(slot.sub(row.mul(this.side)), row).mul(PAD).add(1.0).add(fract(q).mul(RES)).div(size);
    return mix(vec4(0.0), texture(this.atlas, at).level(float(0)), mine);
  }
  /** the same on the processor (tests, and what a tyre feels under it) */
  read(x: number, z: number): [number, number, number, number] {
    const s = this.squares.get(Math.floor(x / SQUARE) + ',' + Math.floor(z / SQUARE)); if (!s) return [0, 0, 0, 0];
    const p = this.corner(s.slot) + (1 + Math.floor((z - s.cz * SQUARE) / TEXEL)) * this.atlas.image.width * 4 + (1 + Math.floor((x - s.cx * SQUARE) / TEXEL)) * 4;
    return [0, 1, 2, 3].map((c) => this.pixels[p + c] / 255) as [number, number, number, number];
  }
  clear(): void { for (const s of [...this.squares.values()]) this.drop(s); for (const s of this.queue) s.dirty = false; this.queue.length = 0; this.fadeAt = null; this.atlas.needsUpdate = true; }
}
