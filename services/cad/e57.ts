// E57 (ASTM E2807), the exchange format of laser scanners: our own reader, positions only, a packet at a time.
// The file is in pages that each end with a check number; an XML part describes the scans; the points are packed
// binary streams, one for each field. Every scan is put in place with its own turn and shift.
type Each = (x: number, y: number, z: number) => void;
interface Node { tag: string; at: Record<string, string>; kids: Node[]; text: string }
interface Field { name: string; bits: number; /** 0 whole number, 4 or 8 bytes of a real number. */ real: 0 | 4 | 8; low: number; scale: number; shift: number }
interface Scan { from: number; count: number; fields: Field[]; turn: [number, number, number, number]; move: [number, number, number] }
const no = (s: string) => new Error(s), damaged = 'This E57 file is damaged or cut short.';

/** Just enough XML: E57 uses no mixed text, and only CDATA and the five usual escapes. */
function xml(s: string): Node {
  const root: Node = { tag: '', at: {}, kids: [], text: '' }, up = [root], plain = (t: string) => t.replace(/&(lt|gt|quot|apos|amp);/g, (_, k: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[k]!);
  for (const m of s.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^>\s]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = up[up.length - 1]; if (m[1] !== undefined) top.text += m[1]; else if (m[2]) { if (up.length > 1) up.pop(); } else if (m[3]) { const n: Node = { tag: m[3], at: {}, kids: [], text: '' }; for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.at[a[1]] = plain(a[2] ?? a[3]); top.kids.push(n); if (!m[5]) up.push(n); } else if (m[6]) top.text += plain(m[6]);
  }
  return root;
}
const kid = (n: Node | undefined, tag: string) => n?.kids.find(k => k.tag === tag), num = (n: Node | undefined, tag: string, or: number) => { const k = kid(n, tag); if (!k) return or; const v = k.at.type === 'ScaledInteger' ? Number(k.text.trim() || 0) * Number(k.at.scale ?? 1) + Number(k.at.offset ?? 0) : Number(k.text.trim() || 0); return Number.isFinite(v) ? v : or; };
/** How many bits hold a whole number from low to high. The limits can be wider than a number here keeps exactly. */
const width = (low: string, high: string) => { let n = BigInt(high) - BigInt(low), b = 0; while (n > 0n) { n >>= 1n; b++; } return b; };

export async function openE57(file: Blob): Promise<(each: Each, tick?: (f: number) => void) => Promise<void>> {
  const h = new DataView(await file.slice(0, 48).arrayBuffer()); if (h.byteLength < 48) throw no(damaged); const u64 = (v: DataView, o: number) => Number(v.getBigUint64(o, true)), page = u64(h, 40), body = page - 4, xmlAt = u64(h, 24), xmlLong = u64(h, 32); if (page < 64 || page > 1 << 20 || xmlAt >= file.size || xmlLong > 5e8) throw no(damaged);
  /** Bytes from a place in the file, with the check number of each page left out. */
  const read = async (at: number, size: number) => { const first = Math.floor(at / page), skip = at - first * page, pages = Math.ceil((skip + size) / body), raw = new Uint8Array(await file.slice(first * page, (first + pages) * page).arrayBuffer()), out = new Uint8Array(size); let n = 0; for (let p = 0; p < pages && n < size; p++) { const a = p * page + (p ? 0 : skip), part = raw.subarray(a, Math.min(raw.length, p * page + body, a + size - n)); out.set(part, n); n += part.length; } if (n < size) throw no(damaged); return out; };
  const flat = (at: number) => Math.floor(at / page) * body + at % page, real = (l: number) => Math.floor(l / body) * page + l % body;
  const doc = xml(new TextDecoder().decode(await read(xmlAt, xmlLong))), root = kid(doc, 'e57Root'), scans: Scan[] = [];
  for (const s of kid(root, 'data3D')?.kids ?? []) {
    const p = kid(s, 'points'), proto = kid(p, 'prototype'); if (!p || !proto || !Number(p.at.recordCount)) continue; const codecs = kid(p, 'codecs'); if (codecs?.kids.some(c => !/bitPack/i.test(JSON.stringify(c)))) throw no('This E57 file packs its points in a way that is not read yet.');
    const fields = proto.kids.map((f): Field => { const t = f.at.type, name = f.tag; if (t === 'Float') return { name, real: f.at.precision === 'single' ? 4 : 8, bits: f.at.precision === 'single' ? 32 : 64, low: 0, scale: 1, shift: 0 }; if (t !== 'Integer' && t !== 'ScaledInteger') throw no('This E57 file has a kind of field that is not read yet.'); const low = f.at.minimum ?? '-9223372036854775808', high = f.at.maximum ?? '9223372036854775807'; return { name, real: 0, bits: width(low, high), low: Number(low), scale: Number(f.at.scale ?? 1), shift: Number(f.at.offset ?? 0) }; });
    const pose = kid(s, 'pose'), r = kid(pose, 'rotation'), t = kid(pose, 'translation'); scans.push({ from: Number(p.at.fileOffset), count: Number(p.at.recordCount), fields, turn: r ? [num(r, 'w', 1), num(r, 'x', 0), num(r, 'y', 0), num(r, 'z', 0)] : [1, 0, 0, 0], move: [num(t, 'x', 0), num(t, 'y', 0), num(t, 'z', 0)] });
  }
  if (!scans.length) throw no('There are no points in this E57 file. It may only hold pictures.');
  const all = scans.reduce((s, c) => s + c.count, 0);
  return async (each, tick) => {
    let done = 0;
    for (const s of scans) {
      const has = (n: string) => s.fields.findIndex(f => f.name === n), xyz = ['cartesianX', 'cartesianY', 'cartesianZ'].map(has), ball = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map(has), box = xyz.every(i => i >= 0), use = box ? xyz : ball; if (use.some(i => i < 0)) throw no('This E57 file has no positions that can be read.'); const wrong = has(box ? 'cartesianInvalidState' : 'sphericalInvalidState'), want = wrong >= 0 ? [...use, wrong] : use;
      const head = await read(s.from, 32), hv = new DataView(head.buffer); if (head[0] !== 1) throw no(damaged); let at = flat(u64(hv, 16)); const end = flat(s.from) + u64(hv, 8), [w, a, b, c] = s.turn, l = Math.hypot(w, a, b, c) || 1, W = w / l, A = a / l, B = b / l, C = c / l;
      const R = [1 - 2 * (B * B + C * C), 2 * (A * B - C * W), 2 * (A * C + B * W), 2 * (A * B + C * W), 1 - 2 * (A * A + C * C), 2 * (B * C - A * W), 2 * (A * C - B * W), 2 * (B * C + A * W), 1 - 2 * (A * A + B * B)], [mx, my, mz] = s.move;
      // Fields fill at different rates, so what is read of each waits here until the others catch up.
      const wait = want.map(() => [] as number[]), kept = want.map(() => ({ bytes: new Uint8Array(0), bit: 0 })); let left = s.count, buf = new Uint8Array(0), from = at;
      const need = async (o: number, n: number) => { if (o < from || o + n > from + buf.length) { const size = Math.max(n, Math.min(4 << 20, end - o)); buf = await read(real(o), size); from = o; } return buf.subarray(o - from, o - from + n); };
      while (left > 0 && at < end) {
        const p = await need(at, 4), long = (p[2] | p[3] << 8) + 1; if (p[0] !== 1) { at += long; continue; } const k = await need(at, long), v = new DataView(k.buffer, k.byteOffset, k.length), n = v.getUint16(4, true); if (n !== s.fields.length) throw no(damaged); let o = 6 + n * 2; const part = Array.from({ length: n }, (_, i) => { const z = v.getUint16(6 + i * 2, true), q = k.subarray(o, o + z); o += z; return q; });
        want.forEach((fi, i) => { const f = s.fields[fi], q = kept[i], bytes = new Uint8Array(q.bytes.length + part[fi].length); bytes.set(q.bytes); bytes.set(part[fi], q.bytes.length); let bit = q.bit; const total = bytes.length * 8, d = new DataView(bytes.buffer), got = wait[i];
          if (f.bits) while (bit + f.bits <= total && got.length < left) { if (f.real) got.push(f.real === 4 ? d.getFloat32(bit >> 3, true) : d.getFloat64(bit >> 3, true)); else { let x = 0, m = 1, g = bit, r = f.bits; while (r > 0) { const e = g & 7, t = Math.min(8 - e, r); x += ((bytes[g >> 3] >> e) & ((1 << t) - 1)) * m; m *= 1 << t; g += t; r -= t; } got.push((x + f.low) * f.scale + f.shift); } bit += f.bits; }
          const cut = bit >> 3; kept[i] = { bytes: bytes.slice(cut), bit: bit & 7 }; });
        const ready = Math.min(left, ...want.map((fi, i) => (s.fields[fi].bits ? wait[i].length : Infinity))), val = (i: number, j: number) => (s.fields[want[i]].bits ? wait[i][j] : s.fields[want[i]].low * s.fields[want[i]].scale + s.fields[want[i]].shift);
        for (let j = 0; j < ready; j++) { if (wrong >= 0 && val(3, j)) continue; let x = val(0, j), y = val(1, j), z = val(2, j); if (!box) { const q = x * Math.cos(z), t = y; z = x * Math.sin(z); x = q * Math.cos(t); y = q * Math.sin(t); } each(R[0] * x + R[1] * y + R[2] * z + mx, R[3] * x + R[4] * y + R[5] * z + my, R[6] * x + R[7] * y + R[8] * z + mz); }
        wait.forEach((q, i) => { wait[i] = q.slice(ready); }); left -= ready; done += ready; at += long; tick?.(done / all);
      }
      if (left > 0 && want.some(fi => s.fields[fi].bits)) throw no(damaged);
    }
  };
}
