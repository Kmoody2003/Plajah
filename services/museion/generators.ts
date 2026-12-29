// Exact replays of the random generators people use most, so a column of "measurements" can be compared
// with the numbers a program would have produced. Each one is tested against real numpy / Python / R output
// (tests/fixtures/museion/prng.json). Pure code, runs in a worker.

export type Shape = 'normal' | 'uniform';
export interface GeneratorKind {
  id: string;
  /** How a scientist would recognise it. */
  label: string;
  shape: Shape;
  /** The first `n` draws after seeding. */
  draw: (seed: number, n: number) => Float64Array;
}

// ── Mersenne Twister (numpy legacy, Python, R) ───────────────────────────────
class MT {
  readonly mt = new Uint32Array(624);
  private i = 624;
  static knuth(seed: number): MT {
    const m = new MT();
    m.mt[0] = seed >>> 0;
    for (let i = 1; i < 624; i++) {
      const s = m.mt[i - 1] ^ (m.mt[i - 1] >>> 30);
      m.mt[i] = (Math.imul(1812433253, s) + i) >>> 0;
    }
    return m;
  }
  /** init_by_array with a one-word key: how Python seeds from a small integer. */
  static byArray(key: number): MT {
    const m = MT.knuth(19650218);
    const a = m.mt;
    let i = 1;
    for (let k = 0; k < 624; k++) {
      a[i] = ((a[i] ^ Math.imul(a[i - 1] ^ (a[i - 1] >>> 30), 1664525)) + (key >>> 0)) >>> 0;
      if (++i >= 624) { a[0] = a[623]; i = 1; }
    }
    for (let k = 0; k < 623; k++) {
      a[i] = ((a[i] ^ Math.imul(a[i - 1] ^ (a[i - 1] >>> 30), 1566083941)) - i) >>> 0;
      if (++i >= 624) { a[0] = a[623]; i = 1; }
    }
    a[0] = 0x80000000;
    return m;
  }
  /** R's set.seed(): a small LCG scrambles the seed, then fills the state. */
  static r(seed: number): MT {
    const m = new MT();
    let s = seed >>> 0;
    for (let j = 0; j < 50; j++) s = (Math.imul(69069, s) + 1) >>> 0;
    s = (Math.imul(69069, s) + 1) >>> 0; // slot 0 is the position counter, which R then overwrites
    for (let j = 0; j < 624; j++) { s = (Math.imul(69069, s) + 1) >>> 0; m.mt[j] = s; }
    return m;
  }
  next(): number {
    const a = this.mt;
    if (this.i >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (a[k] & 0x80000000) | (a[(k + 1) % 624] & 0x7fffffff);
        a[k] = a[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.i = 0;
    }
    let y = a[this.i++];
    y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18;
    return y >>> 0;
  }
  double53(): number { return ((this.next() >>> 5) * 67108864 + (this.next() >>> 6)) / 9007199254740992; }
  rUnif(): number {
    const v = this.next() * 2.3283064365386963e-10;
    return v <= 0 ? 0.5 * 2.328306437080797e-10 : 1 - v <= 0 ? 1 - 0.5 * 2.328306437080797e-10 : v;
  }
}

const fill = (n: number, f: () => number) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = f(); return o; };

function polar(m: MT): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let x1: number, x2: number, r2: number;
    do { x1 = 2 * m.double53() - 1; x2 = 2 * m.double53() - 1; r2 = x1 * x1 + x2 * x2; } while (r2 >= 1 || r2 === 0);
    const f = Math.sqrt(-2 * Math.log(r2) / r2);
    spare = f * x1;
    return f * x2;
  };
}
function pyGauss(m: MT): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    const a = m.double53() * 2 * Math.PI, g = Math.sqrt(-2 * Math.log(1 - m.double53()));
    spare = Math.sin(a) * g;
    return Math.cos(a) * g;
  };
}
const NV = 4 * Math.exp(-0.5) / Math.sqrt(2);
function pyNormalvariate(m: MT): () => number {
  return () => {
    for (;;) {
      const u1 = m.double53(), u2 = 1 - m.double53(), z = NV * (u1 - 0.5) / u2;
      if (z * z / 4 <= -Math.log(u2)) return z;
    }
  };
}

/** Normal quantile, Wichura AS241 (what R's rnorm uses by default). */
export function qnorm(p: number): number {
  const q = p - 0.5;
  const poly = (c: number[], r: number) => c.reduceRight((acc, k) => acc * r + k, 0);
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return q * poly([3.3871328727963666, 133.14166789178438, 1971.5909503065514, 13731.693765509461, 45921.95393154987, 67265.7709270087, 33430.575583588128, 2509.0809287301227], r)
      / poly([1, 42.31333070160091, 687.1870074920579, 5394.196021424751, 21213.794301586596, 39307.89580009271, 28729.085735721943, 5226.495278852545], r);
  }
  let r = Math.sqrt(-Math.log(q < 0 ? p : 1 - p));
  let v: number;
  if (r <= 5) {
    r -= 1.6;
    v = poly([1.4234371107496835, 4.630337846156546, 5.769497221460691, 3.6478483247632045, 1.2704582524523684, 0.2417807251774506, 0.022723844989269184, 7.745450142783414e-4], r)
      / poly([1, 2.053191626637759, 1.6763848301838038, 0.6897673349851, 0.14810397642748008, 0.015198666563616457, 5.475938084995345e-4, 1.0507500716444169e-9], r);
  } else {
    r -= 5;
    v = poly([6.657904643501103, 5.463784911164114, 1.7848265399172913, 0.29656057182850487, 0.026532189526576124, 0.0012426609473880784, 2.7115555687434876e-5, 2.0103343992922881e-7], r)
      / poly([1, 0.599832206555888, 0.1369298809227358, 0.014875361290850615, 7.868691311456133e-4, 1.8463183175100548e-5, 1.421511758316446e-7, 2.0442631033899397e-15], r);
  }
  return q < 0 ? -v : v;
}
const BIG = 134217728;

// ── PCG64 (numpy default_rng) ────────────────────────────────────────────────
const M64 = (1n << 64n) - 1n, M128 = (1n << 128n) - 1n;
const PCG_MULT = 47026247687942121848144207491837523525n;

/** numpy SeedSequence(seed).generate_state(8, uint32) */
function seedSequence(seed: number): Uint32Array {
  let h = 0x43b0d7e5;
  const hashmix = (v: number) => { v = (v ^ h) >>> 0; h = Math.imul(h, 0x931e8875) >>> 0; v = Math.imul(v, h) >>> 0; return (v ^ (v >>> 16)) >>> 0; };
  const mix = (x: number, y: number) => { const r = (Math.imul(0xca01f9dd, x) - Math.imul(0x4973f715, y)) >>> 0; return (r ^ (r >>> 16)) >>> 0; };
  const pool = new Uint32Array(4);
  for (let i = 0; i < 4; i++) pool[i] = hashmix(i === 0 ? seed >>> 0 : 0);
  for (let s = 0; s < 4; s++) for (let d = 0; d < 4; d++) if (s !== d) pool[d] = mix(pool[d], hashmix(pool[s]));
  let b = 0x8b51f9dd;
  const out = new Uint32Array(8);
  for (let i = 0; i < 8; i++) {
    let v = (pool[i % 4] ^ b) >>> 0;
    b = Math.imul(b, 0x58f38ded) >>> 0;
    v = Math.imul(v, b) >>> 0;
    out[i] = (v ^ (v >>> 16)) >>> 0;
  }
  return out;
}
function pcg64(seed: number): () => bigint {
  const s = seedSequence(seed);
  const w = (i: number) => (BigInt(s[2 * i + 1]) << 32n) | BigInt(s[2 * i]);
  const inc = ((((w(2) << 64n) | w(3)) << 1n) | 1n) & M128;
  let state = inc;
  state = (state + ((w(0) << 64n) | w(1))) & M128;
  state = (state * PCG_MULT + inc) & M128;
  return () => {
    state = (state * PCG_MULT + inc) & M128;
    const x = (state >> 64n) ^ (state & M64), rot = state >> 122n;
    return ((x >> rot) | (x << ((64n - rot) & 63n))) & M64;
  };
}
const toDouble = (v: bigint) => Number(v >> 11n) / 9007199254740992;

const ZR = 3.6541528853610088, ZV = 0.00492867323399, Z52 = 4503599627370496;
const zig = (() => {
  const k = new Float64Array(256), w = new Float64Array(256), f = new Float64Array(256);
  let dn = ZR, tn = ZR;
  const e = Math.exp(-0.5 * dn * dn), q = ZV / e;
  k[0] = (dn / q) * Z52; k[1] = 0; w[0] = q / Z52; w[255] = dn / Z52; f[0] = 1; f[255] = e;
  for (let i = 254; i >= 1; i--) {
    dn = Math.sqrt(-2 * Math.log(ZV / dn + Math.exp(-0.5 * dn * dn)));
    k[i + 1] = (dn / tn) * Z52; tn = dn; f[i] = Math.exp(-0.5 * dn * dn); w[i] = dn / Z52;
  }
  return { k, w, f };
})();
function ziggurat(next: () => bigint): () => number {
  return () => {
    for (;;) {
      const r = next(), idx = Number(r & 0xffn), rest = r >> 8n;
      const rabs = Number((rest >> 1n) & 0xfffffffffffffn);
      let x = rabs * zig.w[idx];
      if (rest & 1n) x = -x;
      if (rabs < zig.k[idx]) return x;
      if (idx === 0) {
        for (;;) {
          const xx = -(1 / ZR) * Math.log1p(-toDouble(next())), yy = -Math.log1p(-toDouble(next()));
          if (yy + yy > xx * xx) return Math.floor(rabs / 256) % 2 ? -(ZR + xx) : ZR + xx;
        }
      } else if ((zig.f[idx - 1] - zig.f[idx]) * toDouble(next()) + zig.f[idx] < Math.exp(-0.5 * x * x)) return x;
    }
  };
}

export const GENERATORS: GeneratorKind[] = [
  { id: 'np-normal', label: 'Python: np.random.seed({s}), then np.random.normal', shape: 'normal', draw: (s, n) => fill(n, polar(MT.knuth(s))) },
  { id: 'np-uniform', label: 'Python: np.random.seed({s}), then np.random.uniform', shape: 'uniform', draw: (s, n) => { const m = MT.knuth(s); return fill(n, () => m.double53()); } },
  { id: 'rng-normal', label: 'Python: np.random.default_rng({s}).normal', shape: 'normal', draw: (s, n) => fill(n, ziggurat(pcg64(s))) },
  { id: 'rng-uniform', label: 'Python: np.random.default_rng({s}).uniform', shape: 'uniform', draw: (s, n) => { const g = pcg64(s); return fill(n, () => toDouble(g())); } },
  { id: 'py-uniform', label: 'Python: random.seed({s}), then random.uniform', shape: 'uniform', draw: (s, n) => { const m = MT.byArray(s); return fill(n, () => m.double53()); } },
  { id: 'py-gauss', label: 'Python: random.seed({s}), then random.gauss', shape: 'normal', draw: (s, n) => fill(n, pyGauss(MT.byArray(s))) },
  { id: 'py-normalvariate', label: 'Python: random.seed({s}), then random.normalvariate', shape: 'normal', draw: (s, n) => fill(n, pyNormalvariate(MT.byArray(s))) },
  { id: 'r-norm', label: 'R: set.seed({s}), then rnorm', shape: 'normal', draw: (s, n) => { const m = MT.r(s); return fill(n, () => { const u = Math.floor(BIG * m.rUnif()) + m.rUnif(); return qnorm(u / BIG); }); } },
  { id: 'r-unif', label: 'R: set.seed({s}), then runif', shape: 'uniform', draw: (s, n) => { const m = MT.r(s); return fill(n, () => m.rUnif()); } },
];
