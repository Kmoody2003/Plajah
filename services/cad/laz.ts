// LAZ, the compressed form of LAS laser scans: our own decoder, positions only. It reads the pointwise form (point
// formats 0 to 3) and the layered form of LAS 1.4 (formats 6 to 10), a chunk at a time, so a large scan never sits in
// memory. The format and its context tables were published by Martin Isenburg / rapidlasso (LASzip, Apache 2.0).
type Each = (x: number, y: number, z: number) => void;
class Bit { zero = 1; all = 2; prob = 4096; cycle = 4; left = 4;
  update() { if ((this.all += this.cycle) > 8192) { this.all = (this.all + 1) >>> 1; this.zero = (this.zero + 1) >>> 1; if (this.zero === this.all) this.all++; } this.prob = (this.zero * Math.floor(0x80000000 / this.all)) >>> 18; this.cycle = Math.min(64, (5 * this.cycle) >>> 2); this.left = this.cycle; } }
class Sym { dist: Uint32Array; count: Uint32Array; table: Uint32Array | null = null; size = 0; shift = 0; total = 0; cycle: number; left = 0;
  constructor(public n: number) { this.dist = new Uint32Array(n); this.count = new Uint32Array(n).fill(1); if (n > 16) { let b = 3; while (n > 1 << (b + 2)) b++; this.size = 1 << b; this.shift = 15 - b; this.table = new Uint32Array(this.size + 2); } this.cycle = n; this.update(); this.left = this.cycle = (n + 6) >>> 1; }
  update() { const { n, count, dist, table } = this; if ((this.total += this.cycle) > 32768) { this.total = 0; for (let k = 0; k < n; k++) this.total += count[k] = (count[k] + 1) >>> 1; } let sum = 0, s = 0; const scale = Math.floor(0x80000000 / this.total);
    if (!table) for (let k = 0; k < n; k++) { dist[k] = (scale * sum) >>> 16; sum += count[k]; }
    else { for (let k = 0; k < n; k++) { dist[k] = (scale * sum) >>> 16; sum += count[k]; const w = dist[k] >>> this.shift; while (s < w) table[++s] = k - 1; } table[0] = 0; while (s <= this.size) table[++s] = n - 1; }
    this.cycle = Math.min((n + 6) << 3, (5 * this.cycle) >>> 2); this.left = this.cycle; } }
class Dec { private v: number; private len = 0xffffffff;
  constructor(private b: Uint8Array, private at: number) { this.v = ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0; this.at += 4; }
  private more() { do { this.v = ((this.v << 8) | (this.b[this.at++] ?? 0)) >>> 0; this.len = (this.len << 8) >>> 0; } while (this.len < 0x1000000); }
  bit(m: Bit) { const x = m.prob * (this.len >>> 13), s = this.v >= x ? 1 : 0; if (s) { this.v -= x; this.len -= x; } else { this.len = x; m.zero++; } if (this.len < 0x1000000) this.more(); if (!--m.left) m.update(); return s; }
  sym(m: Sym) { let y = this.len, s = 0, x = 0, n: number; const l = (this.len >>>= 15), d = m.dist;
    if (m.table) { const q = Math.floor(this.v / l), t = q >>> m.shift; s = m.table[t]; n = m.table[t + 1] + 1; while (n > s + 1) { const k = (s + n) >>> 1; if (d[k] > q) n = k; else s = k; } x = d[s] * l; if (s !== m.n - 1) y = d[s + 1] * l; }
    else { n = m.n; let k = n >>> 1; do { const z = l * d[k]; if (z > this.v) { n = k; y = z; } else { s = k; x = z; } } while ((k = (s + n) >>> 1) !== s); }
    this.v -= x; this.len = y - x; if (this.len < 0x1000000) this.more(); m.count[s]++; if (!--m.left) m.update(); return s; }
  bits(n: number): number { if (n > 19) { const low = this.raw(16); return low + this.bits(n - 16) * 65536; } return this.raw(n); }
  private raw(n: number) { this.len >>>= n; const s = Math.floor(this.v / this.len); this.v -= this.len * s; if (this.len < 0x1000000) this.more(); return s; }
  int() { const a = this.raw(16); return a + this.raw(16) * 65536; } }
/** Numbers stored as the difference from a guess. */
class Int { k = 0; private big: Sym[] = []; private zero = new Bit(); private fix: Array<Sym | undefined> = [];
  constructor(private bitsIn: number, private ctx = 1) {}
  read(d: Dec, guess: number, c: number) { const k = this.k = d.sym(this.big[c] ??= new Sym(this.bitsIn + 1)); let v: number;
    if (!k) v = d.bit(this.zero); else if (k < 32) { const m = this.fix[k] ??= new Sym(k <= 8 ? 1 << k : 256); v = d.sym(m); if (k > 8) v = v * 2 ** (k - 8) + d.bits(k - 8); v = v >= 2 ** (k - 1) ? v + 1 : v - (2 ** k - 1); } else v = -2147483648;
    const r = guess + v; if (this.bitsIn === 32) return r | 0; const range = 1 << this.bitsIn; return r < 0 ? r + range : r >= range ? r - range : r; } }
/** The running middle of the last five differences. */
class Mid { a = [0, 0, 0, 0, 0]; high = true; get v() { return this.a[2]; }
  add(v: number) { const a = this.a; if (this.high) { if (v < a[2]) { a[4] = a[3]; a[3] = a[2]; if (v < a[0]) { a[2] = a[1]; a[1] = a[0]; a[0] = v; } else if (v < a[1]) { a[2] = a[1]; a[1] = v; } else a[2] = v; } else { if (v < a[3]) { a[4] = a[3]; a[3] = v; } else a[4] = v; this.high = false; } }
    else if (a[2] < v) { a[0] = a[1]; a[1] = a[2]; if (a[4] < v) { a[2] = a[3]; a[3] = a[4]; a[4] = v; } else if (a[3] < v) { a[2] = a[3]; a[3] = v; } else a[2] = v; } else { if (a[1] < v) { a[0] = a[1]; a[1] = v; } else a[0] = v; this.high = true; } } }
const mids = (n: number) => Array.from({ length: n }, () => new Mid()), table = (s: string) => s.split(' ').map(r => [...r].map(c => parseInt(c, 16)));
const MAP8 = table('fedcba98 e0136aa9 d1247bba c3458ccb b6789ddc aabcdeed 9abcdefe 89abcdef'), MAP16 = table('0123453445555555 1013333333333333 2124444444433333 3345444444444444 4344544444444444 5344454444444444 3344445444444444 4344444544444444 4344444454444444 5344444445444444 5344444444544444 5334444444455444 5334444444455544 5334444444445554 5334444444444555 5334444444444455');

/** The older pointwise form. Every field sits in one stream, so each has to be read to reach the next point. */
function pointwise(b: Uint8Array, count: number, items: Item[], out: (x: number, y: number, z: number) => void) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), size = items.reduce((s, i) => s + i.size, 0); let x = v.getInt32(0, true), y = v.getInt32(4, true), z = v.getInt32(8, true), flags = b[14], cls = b[15], user = b[17]; out(x, y, z); if (count < 2) return;
  const d = new Dec(b, size), changed = new Sym(64), bf: Sym[] = [], bc: Sym[] = [], bu: Sym[] = [], angle = [new Sym(256), new Sym(256)], ii = new Int(16, 4), ip = new Int(16), ix = new Int(32, 2), iy = new Int(32, 22), iz = new Int(32, 20), mx = mids(16), my = mids(16), tall = new Array(8).fill(0) as number[];
  const gps = items.some(i => i.type === 7), rgb = items.some(i => i.type === 8), extra = items.find(i => i.type === 0)?.size ?? 0, multi = new Sym(516), zero = new Sym(6), ig = new Int(32, 9), diff = [0, 0, 0, 0], far = [0, 0, 0, 0]; let last = 0, next = 0; const used = new Sym(128), col = Array.from({ length: 6 }, () => new Sym(256)), more = Array.from({ length: extra }, () => new Sym(256));
  const fresh = () => { next = (next + 1) & 3; ig.read(d, 0, 8); d.int(); last = next; diff[last] = 0; far[last] = 0; }, off = (n: number) => { if (++far[last] > 3) { diff[last] = n; far[last] = 0; } };
  const time = (): void => { if (!diff[last]) { const m = d.sym(zero); if (m === 1) { diff[last] = ig.read(d, 0, 0); far[last] = 0; } else if (m === 2) fresh(); else if (m > 2) { last = (last + m - 2) & 3; time(); } return; }
    const m = d.sym(multi), g = diff[last]; if (m === 1) { ig.read(d, g, 1); far[last] = 0; } else if (m < 511) { if (!m) off(ig.read(d, 0, 7)); else if (m < 500) ig.read(d, Math.imul(m, g), m < 10 ? 2 : 3); else if (m === 500) off(ig.read(d, Math.imul(500, g), 4)); else { const k = 500 - m; off(k > -10 ? ig.read(d, Math.imul(k, g), 5) : ig.read(d, Math.imul(-10, g), 6)); } } else if (m === 512) fresh(); else if (m > 512) { last = (last + m - 512) & 3; time(); } };
  for (let i = 1; i < count; i++) {
    const c = d.sym(changed); if (c & 32) flags = d.sym(bf[flags] ??= new Sym(256)); const r = flags & 7, n = (flags >> 3) & 7, m = MAP8[n][r], l = Math.abs(n - r), one = n === 1 ? 1 : 0;
    if (c & 16) ii.read(d, 0, Math.min(m, 3)); if (c & 8) cls = d.sym(bc[cls] ??= new Sym(256)); if (c & 4) d.sym(angle[(flags >> 6) & 1]); if (c & 2) user = d.sym(bu[user] ??= new Sym(256)); if (c & 1) ip.read(d, 0, 0);
    const dx = ix.read(d, mx[m].v, one); x = (x + dx) | 0; mx[m].add(dx); let k = ix.k; const dy = iy.read(d, my[m].v, one + (k < 20 ? k & ~1 : 20)); y = (y + dy) | 0; my[m].add(dy); k = (ix.k + iy.k) >> 1; z = iz.read(d, tall[l], one + (k < 18 ? k & ~1 : 18)); tall[l] = z;
    if (gps) time(); if (rgb) { const u = d.sym(used); if (u & 1) d.sym(col[0]); if (u & 2) d.sym(col[1]); if (u & 64) { if (u & 4) d.sym(col[2]); if (u & 16) d.sym(col[4]); if (u & 8) d.sym(col[3]); if (u & 32) d.sym(col[5]); } } for (const q of more) d.sym(q);
    out(x, y, z);
  }
}
interface Ctx { x: number; y: number; z: number; r: number; n: number; time: number; changed: Sym[]; chan: Sym; many: Sym[]; ret: Sym[]; same: Sym; ix: Int; iy: Int; iz: Int; mx: Mid[]; my: Mid[]; tall: number[] }
/** The layered form of LAS 1.4: position has streams of its own. */
function layered(b: Uint8Array, items: Item[], out: (x: number, y: number, z: number) => void) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), size = items.reduce((s, i) => s + i.size, 0), layers = items.reduce((s, i) => s + (i.type === 10 ? 9 : i.type === 11 ? 1 : i.type === 12 ? 2 : i.type === 14 ? i.size : 1), 0), count = v.getUint32(size, true), xy = size + 4 + layers * 4, long = v.getUint32(size + 4, true), deep = v.getUint32(size + 8, true);
  const make = (x: number, y: number, z: number, r: number, n: number): Ctx => ({ x, y, z, r, n, time: 0, changed: [], chan: new Sym(3), many: [], ret: [], same: new Sym(13), ix: new Int(32, 2), iy: new Int(32, 22), iz: new Int(32, 20), mx: mids(12), my: mids(12), tall: new Array(8).fill(z) });
  const all: Array<Ctx | undefined> = []; let at = (b[15] >> 4) & 3, q = all[at] = make(v.getInt32(0, true), v.getInt32(4, true), v.getInt32(8, true), b[14] & 15, b[14] >> 4); out(q.x, q.y, q.z); if (count < 2) return; const d = new Dec(b, xy), e = deep ? new Dec(b, xy + long) : null;
  for (let i = 1; i < count; i++) {
    const w = (q.r === 1 ? 1 : 0) + (q.r >= q.n ? 2 : 0) + (q.time ? 4 : 0), c = d.sym(q.changed[w] ??= new Sym(128)); if (c & 64) { at = (at + d.sym(q.chan) + 1) & 3; q = all[at] ??= make(q.x, q.y, q.z, q.r, q.n); }
    const t = (c >> 4) & 1, was = q.r; if (c & 4) q.n = d.sym(q.many[q.n] ??= new Sym(16)); const s = c & 3; if (s === 1) q.r = (was + 1) & 15; else if (s === 2) q.r = (was + 15) & 15; else if (s === 3) q.r = t ? d.sym(q.ret[was] ??= new Sym(16)) : (was + d.sym(q.same) + 2) & 15;
    const m = (MAP16[q.n][q.r] << 1) | t, l = Math.min(7, Math.abs(q.n - q.r)), one = q.n === 1 ? 1 : 0, dx = q.ix.read(d, q.mx[m].v, one); q.x = (q.x + dx) | 0; q.mx[m].add(dx); let k = q.ix.k; const dy = q.iy.read(d, q.my[m].v, one + (k < 20 ? k & ~1 : 20)); q.y = (q.y + dy) | 0; q.my[m].add(dy);
    if (e) { k = (q.ix.k + q.iy.k) >> 1; q.z = q.iz.read(e, q.tall[l], one + (k < 18 ? k & ~1 : 18)); q.tall[l] = q.z; } q.time = t; out(q.x, q.y, q.z);
  }
}
interface Item { type: number; size: number; version: number }
export interface LazHead { start: number; count: number; headSize: number; notes: number; scale: [number, number, number]; offset: [number, number, number] }

/** `head` is what the LAS header says; the compression note sits among the notes that follow it. */
export async function openLaz(file: Blob, head: LazHead): Promise<(each: Each, tick?: (f: number) => void) => Promise<void>> {
  const bad = new Error('This LAZ file is damaged or cut short.'), top = new DataView(await file.slice(0, head.start).arrayBuffer()); let at = head.headSize, note = 0;
  for (let i = 0; i < head.notes && at + 54 <= top.byteLength; i++) { const id = top.getUint16(at + 18, true), size = top.getUint16(at + 20, true); let who = ''; for (let k = 0; k < 16; k++) who += String.fromCharCode(top.getUint8(at + 2 + k)); if (id === 22204 && who.startsWith('laszip encoded')) note = at + 54; at += 54 + size; }
  if (!note) throw new Error('This LAZ file does not say how it was compressed. Save it again as LAZ or LAS and open that.');
  const way = top.getUint16(note, true), step = top.getUint32(note + 12, true), items: Item[] = Array.from({ length: top.getUint16(note + 32, true) }, (_, i) => ({ type: top.getUint16(note + 34 + i * 6, true), size: top.getUint16(note + 36 + i * 6, true), version: top.getUint16(note + 38 + i * 6, true) }));
  const old = way === 1 || way === 2; if (!(old ? items.every(i => [0, 6, 7, 8].includes(i.type) && i.version === 2) : way === 3 && items.every(i => i.type >= 10 && i.type <= 14 && i.version >= 3))) throw new Error('This LAZ file uses an unusual kind of compression that is not read yet. Save it as LAS and open that.');
  const chunks: Array<{ at: number; size: number; count: number }> = [];
  if (way === 1) chunks.push({ at: head.start, size: file.size - head.start, count: head.count });
  else {
    const i64 = async (p: number) => Number(new DataView(await file.slice(p, p + 8).arrayBuffer()).getBigInt64(0, true)); if (head.start + 8 > file.size) throw bad; let where = await i64(head.start); if (where <= head.start) where = await i64(file.size - 8); if (where <= head.start || where + 8 > file.size) throw bad;
    const t = new Uint8Array(await file.slice(where, Math.min(file.size, where + 64e6)).arrayBuffer()), n = new DataView(t.buffer).getUint32(4, true); if (n > 5e6) throw bad; const d = n ? new Dec(t, 8) : null, i = new Int(32, 2); let pos = head.start + 8, left = head.count, many = 0, long = 0;
    for (let k = 0; k < n; k++) { if (step === 0xffffffff) many = i.read(d!, many, 0); else many = Math.min(step, left); long = i.read(d!, long, 1); if (long < 1 || pos + long > where) throw bad; chunks.push({ at: pos, size: long, count: many }); pos += long; left -= many; }
  }
  const [sx, sy, sz] = head.scale, [ox, oy, oz] = head.offset;
  return async (each, tick) => { const out = (x: number, y: number, z: number) => each(x * sx + ox, y * sy + oy, z * sz + oz); for (const [i, c] of chunks.entries()) { if (!c.count) continue; const b = new Uint8Array(await file.slice(c.at, c.at + c.size).arrayBuffer()); if (old) pointwise(b, c.count, items, out); else layered(b, items, out); tick?.((i + 1) / chunks.length); } };
}
