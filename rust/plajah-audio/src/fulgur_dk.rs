//! FULGUR circuit solver — the Electronics Lab's schematics, run in real time.
//!
//! An amp stage arrives here as the netlist the lab simulates (`services/elec/ampCircuits.ts`,
//! exported by `scripts/audio/genFulgurCircuits.ts` into `fulgur_circuits.rs`): resistors, pots,
//! capacitors, coupled windings, supplies, a signal source, and nonlinear devices (triodes,
//! pentodes, diodes, BJTs, JFETs, op-amp output stages) with the lab's own device laws.
//!
//! The method is the nodal DK method (Yeh; Holters & Zölzer): reactive elements are discretised
//! (trapezoidal while playing, backward Euler while warming up), the whole linear network is
//! folded once into small state-space matrices, and only the nonlinear device ports are solved
//! by Newton each sample:
//!
//! ```text
//!   p = D·x + E·u           (linear prediction of the device port voltages)
//!   v = p + K·f(v)          (Newton on the m port voltages only)
//!   y = Ox·x + Ou·u + Oi·f  (stage output)
//!   x ← A·x + B·u + C·f     (capacitor / winding histories)
//! ```
//!
//! Turning a knob changes a pot's two resistances, so the matrices are refolded (a dense
//! inverse of the node conductance matrix) — at control rate, while the knob moves.
//! Everything is f64: plate supplies are hundreds of volts and grid currents are nanoamps.

pub const VT: f64 = 0.025852;
pub const MAXM: usize = 12; // nonlinear ports per stage
pub const MAXNS: usize = 20; // reactive states per stage

/// Tests can tighten the solver to get a reference to measure its error against.
#[cfg(test)]
static TOL_SCALE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0x3FF0_0000_0000_0000); // 1.0
#[cfg(test)]
#[inline(always)]
fn tol_scale() -> f64 {
    f64::from_bits(TOL_SCALE.load(std::sync::atomic::Ordering::Relaxed))
}
#[cfg(test)]
pub fn set_tol_scale(v: f64) {
    TOL_SCALE.store(v.to_bits(), std::sync::atomic::Ordering::Relaxed);
}
#[cfg(not(test))]
#[inline(always)]
fn tol_scale() -> f64 {
    1.0
}

/// The step's matrices, column-major and padded to fixed strides: every product in a step walks
/// down a column, so the rows of each product run side by side (vector lanes) instead of each
/// row's dot product waiting on its own running sum.
#[derive(Clone)]
struct Packed {
    dc: [f64; MAXNS * MAXM], // D: column j at j·MAXM
    ec: [f64; 2 * MAXM],
    kc: [f64; MAXM * MAXM], // K: column q at q·MAXM
    ac: [f64; MAXNS * MAXNS], // A: column j at j·MAXNS
    bc: [f64; 2 * MAXNS],
    cc: [f64; MAXM * MAXNS], // C: column q at q·MAXNS
    lim: [f64; MAXM],
    plate: [bool; MAXM],
}

/// A stage's size, known at compile time for the circuits that ship (so the step's loops unroll
/// and vectorise), at run time for anything else.
trait Dims: Copy {
    fn m(self) -> usize;
    fn ns(self) -> usize;
}
#[derive(Clone, Copy)]
struct Fix<const M: usize, const NS: usize>;
impl<const M: usize, const NS: usize> Dims for Fix<M, NS> {
    #[inline(always)]
    fn m(self) -> usize {
        M
    }
    #[inline(always)]
    fn ns(self) -> usize {
        NS
    }
}
#[derive(Clone, Copy)]
struct Dyn(usize, usize);
impl Dims for Dyn {
    #[inline(always)]
    fn m(self) -> usize {
        self.0
    }
    #[inline(always)]
    fn ns(self) -> usize {
        self.1
    }
}
/// Newton stops when no port moved more than this, relative to (1 V + its voltage). Newton
/// converges quadratically, so after a step this small the remaining error is ~TOL² — and the
/// port currents are corrected to first order for the step just taken.
/// First chord step larger than this (relative) → refactor before the second.
const REFACTOR_BIG: f64 = 1e-2;
const TOL: f64 = 3e-4;
/// After a full Newton step this small, the remaining error is ~its square (≲1e-7 relative).
const QUAD_ACCEPT: f64 = 3e-3;
/// Tube-only stages: tube laws are gentle powers, so a fresh Newton step this small leaves an error
/// near its square (junctions' exponentials don't allow it — they keep QUAD_ACCEPT).
const QUAD_ACCEPT_TUBES: f64 = 1e-2;
/// Stages this small factor afresh at a sample's first iteration when the last sample needed more
/// than one: a factorisation costs less than an iteration there, and full Newton from the guess
/// usually lands within the acceptance at once.
const FRESH_M: usize = 5;

/// A linear element. Node 0 is ground.
#[derive(Clone, Copy, Debug)]
pub enum El {
    /// Resistor a–b (ohms).
    R(u16, u16, f64),
    /// Potentiometer: end a, wiper w, end b, total ohms, knob index. Wiper position comes from the knob.
    Pot(u16, u16, u16, f64, u8),
    /// Capacitor a–b (farads).
    C(u16, u16, f64),
    /// Coupled windings: (a, b) pairs and their inductance matrix (row-major, henries).
    L(&'static [(u16, u16)], &'static [f64]),
    /// Constant current (amps) injected into a, drawn from b — a supply's Norton source.
    Idc(u16, u16, f64),
    /// The stage input: u·g amps injected into a, drawn from b (a source behind 1/g ohms).
    Iin(u16, u16, f64),
    /// Voltage-controlled current: gm·(v_c − v_d) injected into a (from ground).
    Vccs(u16, u16, u16, f64),
}

/// A nonlinear device with the lab's laws (services/elec/audioModels.ts, sim.ts).
#[derive(Clone, Copy, Debug)]
pub enum Dev {
    Triode { p: u16, g: u16, k: u16, mu: f64, ex: f64, kg1: f64, kp: f64, kvb: f64, gk: f64 },
    Pentode { p: u16, g1: u16, g2: u16, k: u16, mu: f64, ex: f64, kg1: f64, kg2: f64, kp: f64, kvb: f64, gk: f64 },
    Diode { a: u16, k: u16, is: f64, n: f64 },
    /// s = +1 NPN, −1 PNP. Ebers–Moll with the exponential continued linearly above 0.8 V; `leak` is germanium's C–B leakage.
    Bjt { c: u16, b: u16, e: u16, s: f64, is: f64, bf: f64, br: f64, n: f64, leak: f64 },
    Jfet { d: u16, g: u16, s: u16, idss: f64, vp: f64, lambda: f64 },
    /// Op-amp output stage: integrator node x drives OUT through rout, soft-limited inside the rails.
    Opamp { x: u16, out: u16, vpos: u16, vneg: u16, headroom: f64, rout: f64 },
}

/// One device port: sense voltage v(sa) − v(sb); its current is drawn from ia and delivered to ib.
#[derive(Clone, Copy, Debug)]
struct Port {
    sa: u16,
    sb: u16,
    ia: u16,
    ib: u16,
    /// Largest Newton step on this port (volts) — tubes take big steps. Negative: a junction, which
    /// steps freely while reverse-biased but at most |lim| once forward (the exponential's knee).
    lim: f64,
    /// a tube's plate: may shrink toward 0 V by at most 90% per Newton step (see `step_n`)
    plate: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Taper {
    Lin,
    Log,
    RevLog,
}

#[derive(Clone, Copy, Debug)]
pub struct Knob {
    pub name: &'static str,
    pub taper: Taper,
    pub invert: bool,
    pub default: f32,
}

impl Knob {
    /// Knob 0..1 → wiper position 0..1 (position = fraction of the track between end a and the wiper).
    pub fn wiper(&self, k: f32) -> f64 {
        let x = k.clamp(0.0, 1.0) as f64;
        let t = match self.taper {
            Taper::Lin => x,
            Taper::Log => (81f64.powf(x) - 1.0) / 80.0,
            Taper::RevLog => 1.0 - (81f64.powf(1.0 - x) - 1.0) / 80.0,
        };
        if self.invert {
            1.0 - t
        } else {
            t
        }
    }
}

/// A stage as exported from the lab.
pub struct Circuit {
    pub id: &'static str,
    pub nodes: usize,
    pub els: &'static [El],
    pub devs: &'static [Dev],
    pub knobs: &'static [Knob],
    /// Output = v(out_pos) − v(out_neg).
    pub out_pos: u16,
    pub out_neg: u16,
    pub os: u32,
}

/// e^x to ~1e-10 relative: Cody–Waite reduction and a degree-9 polynomial (the libm call costs
/// several times this, and the tube laws are almost all exponentials and logarithms).
#[inline]
pub fn fexp(x: f64) -> f64 {
    const LOG2E: f64 = std::f64::consts::LOG2_E;
    const LN2_HI: f64 = 0.693_147_180_369_123_816_49;
    const LN2_LO: f64 = 1.908_214_929_270_587_7e-10;
    const MAGIC: f64 = 6_755_399_441_055_744.0; // 1.5·2^52: adding it rounds to an integer
    let x = x.clamp(-700.0, 700.0);
    let k = (x * LOG2E + MAGIC) - MAGIC;
    let r = x - k * LN2_HI - k * LN2_LO;
    let p = 1.0
        + r * (1.0
            + r * (0.5
                + r * (1.0 / 6.0
                    + r * (1.0 / 24.0 + r * (1.0 / 120.0 + r * (1.0 / 720.0 + r * (1.0 / 5040.0 + r * (1.0 / 40320.0 + r * (1.0 / 362880.0)))))))));
    p * f64::from_bits(((k as i64 + 1023) as u64) << 52)
}
/// ln x for x > 0, to ~1e-12 relative.
#[inline]
pub fn fln(x: f64) -> f64 {
    const SQRT2: f64 = std::f64::consts::SQRT_2;
    let bits = x.to_bits();
    let mut e = ((bits >> 52) & 0x7ff) as i64 - 1023;
    let mut m = f64::from_bits((bits & 0x000F_FFFF_FFFF_FFFF) | 0x3FF0_0000_0000_0000);
    if m > SQRT2 {
        m *= 0.5;
        e += 1;
    }
    let t = (m - 1.0) / (m + 1.0);
    let t2 = t * t;
    let lnm = 2.0 * t * (1.0 + t2 * (1.0 / 3.0 + t2 * (1.0 / 5.0 + t2 * (1.0 / 7.0 + t2 * (1.0 / 9.0 + t2 * (1.0 / 11.0 + t2 * (1.0 / 13.0)))))));
    e as f64 * std::f64::consts::LN_2 + lnm
}
/// softplus(x) = ln(1 + e^x) and sigmoid(x) = its slope, together (one exponential).
#[inline]
fn softplus_sig(x: f64) -> (f64, f64) {
    if x > 30.0 {
        (x, 1.0)
    } else if x < -5.0 {
        let e = fexp(x);
        (e * (1.0 - e * (0.5 - e * (1.0 / 3.0))), e / (1.0 + e))
    } else {
        let e = fexp(x);
        (fln(1.0 + e), e / (1.0 + e))
    }
}
/// Smooth grid current and its slope (plus the lab's 1 nΩ⁻¹ leakage).
#[inline]
fn grid(v: f64, k: f64) -> (f64, f64) {
    if v < -1.5 {
        return (v * 1e-9, 1e-9);
    }
    let (sp, sg) = softplus_sig(v / 0.05);
    let u = 0.05 * sp;
    let su = u.sqrt();
    (k * u * su + v * 1e-9, k * 1.5 * su * sg + 1e-9)
}
/// Junction e^(v/nVT) − 1 (×Is) continued as a line above 0.8 V, and its slope.
#[inline]
fn junction(v: f64, is: f64, n: f64) -> (f64, f64) {
    let vt = n * VT;
    if v <= 0.8 {
        let e = fexp(v / vt);
        (is * (e - 1.0), is / vt * e)
    } else {
        let e = fexp(0.8 / vt);
        (is * (e - 1.0) + is / vt * e * (v - 0.8), is / vt * e)
    }
}

impl Dev {
    fn ports(&self, out: &mut Vec<Port>) {
        let p = |sa: u16, sb: u16, ia: u16, ib: u16, lim: f64| Port { sa, sb, ia, ib, lim, plate: false };
        match *self {
            Dev::Triode { p: pl, g, k, .. } => {
                out.push(Port { plate: true, ..p(pl, k, pl, k, 300.0) });
                out.push(p(g, k, g, k, 40.0));
            }
            Dev::Pentode { p: pl, g1, g2, k, .. } => {
                // a push-pull plate legitimately swings hundreds of volts in a sample when its
                // partner cuts off (the transformer's leakage kicks): let Newton follow it
                out.push(Port { plate: true, ..p(pl, k, pl, k, 600.0) });
                out.push(p(g1, k, g1, k, 60.0));
                out.push(p(g2, k, g2, k, 300.0));
            }
            Dev::Diode { a, k, .. } => out.push(p(a, k, a, k, -0.1)),
            Dev::Bjt { c, b, e, .. } => {
                // limited per junction (vbe, vbc) in `limit_step`
                out.push(p(c, e, c, e, 5.0));
                out.push(p(b, e, b, e, 5.0));
            }
            Dev::Jfet { d, g, s, .. } => {
                out.push(p(d, s, d, s, 2.0));
                out.push(p(g, s, g, s, -0.1));
            }
            Dev::Opamp { x, out: o, vpos, vneg, .. } => {
                // current is delivered from ground into OUT; the rail ports only sense.
                // the integrator node: small steps, so a saturated output (zero slope) can't fling it away
                out.push(p(x, 0, 0, o, 0.5));
                out.push(p(vpos, 0, 0, 0, 1e9));
                out.push(p(vneg, 0, 0, 0, 1e9));
            }
        }
    }

    #[cfg(test)]
    pub fn eval_pub(&self, v: &[f64], f: &mut [f64], j: &mut [f64], w: usize) {
        self.eval(v, f, j, w)
    }

    /// Port currents f and their Jacobian j (row-major, `w` wide) at port voltages v.
    fn eval(&self, v: &[f64], f: &mut [f64], j: &mut [f64], w: usize) {
        match *self {
            Dev::Triode { mu, ex, kg1, kp, kvb, gk, .. } => {
                let (vpk, vgk) = (v[0], v[1]);
                let (mut ip, mut dp, mut dg) = (0.0, 0.0, 0.0);
                if vpk > 0.0 {
                    let s = (kvb + vpk * vpk).sqrt();
                    let arg = kp * (1.0 / mu + vgk / s);
                    let (sp, sg) = softplus_sig(arg);
                    let e1 = vpk / kp * sp;
                    if e1 > 1e-30 {
                        let pw = fexp(ex * fln(e1));
                        ip = pw / kg1;
                        let d = ex * pw / e1 / kg1;
                        dg = d * vpk * sg / s;
                        dp = d * (sp / kp - vpk * vpk * sg * vgk / (s * s * s));
                    }
                }
                let (ig, dig) = grid(vgk, gk);
                f[0] = ip;
                f[1] = ig;
                j[0] = dp;
                j[1] = dg;
                j[w] = 0.0;
                j[w + 1] = dig;
            }
            Dev::Pentode { mu, ex, kg1, kg2, kp, kvb, gk, .. } => {
                let (vpk, vg1, vg2) = (v[0], v[1], v[2]);
                let (mut ip, mut dpp, mut dp1, mut dp2) = (0.0, 0.0, 0.0, 0.0);
                let (mut i2, mut d21, mut d22) = (0.0, 0.0, 0.0);
                if vg2 > 0.0 {
                    let arg = kp * (1.0 / mu + vg1 / vg2);
                    let (sp, sg) = softplus_sig(arg);
                    let e1 = vg2 / kp * sp;
                    if e1 > 1e-30 && vpk > 0.0 {
                        let pw = fexp(ex * fln(e1));
                        let ik = pw / kg1;
                        let dik = ex * pw / e1 / kg1;
                        let r = vpk / kvb;
                        let at = r.atan();
                        ip = ik * at;
                        dpp = ik / kvb / (1.0 + r * r);
                        dp1 = dik * sg * at;
                        dp2 = dik * (sp / kp - sg * vg1 / vg2) * at;
                    }
                    let s = vg2 / mu + vg1;
                    if s > 0.0 {
                        let ss = s.sqrt();
                        i2 = s * ss / kg2;
                        d21 = 1.5 * ss / kg2;
                        d22 = d21 / mu;
                    }
                }
                let (ig, dig) = grid(vg1, gk);
                f[0] = ip;
                f[1] = ig;
                f[2] = i2;
                j[0] = dpp;
                j[1] = dp1;
                j[2] = dp2;
                j[w] = 0.0;
                j[w + 1] = dig;
                j[w + 2] = 0.0;
                j[2 * w] = 0.0;
                j[2 * w + 1] = d21;
                j[2 * w + 2] = d22;
            }
            Dev::Diode { is, n, .. } => {
                let vt = n * VT;
                let e = fexp((v[0] / vt).min(80.0));
                f[0] = is * (e - 1.0);
                j[0] = is / vt * e + 1e-12;
            }
            Dev::Bjt { s, is, bf, br, n, leak, .. } => {
                let vbe = s * v[1];
                let vbc = s * (v[1] - v[0]);
                let (jf, djf) = junction(vbe, is, n);
                let (jr, djr) = junction(vbc, is, n);
                let (ef, er, def, der) = (jf / is, jr / is, djf / is, djr / is);
                let th = (-vbc / 0.1).tanh();
                let lk = leak * th;
                let dlk = -leak * (1.0 - th * th) / 0.1;
                let ic = is * (ef - er) - is / br * er + lk;
                let ib = is / bf * ef + is / br * er - lk;
                let dic_be = is * def;
                let dic_bc = -is * der - is / br * der + dlk;
                let dib_be = is / bf * def;
                let dib_bc = is / br * der - dlk;
                f[0] = s * ic;
                f[1] = s * ib;
                j[0] = -dic_bc + 1e-12;
                j[1] = dic_be + dic_bc;
                j[w] = -dib_bc;
                j[w + 1] = dib_be + dib_bc + 1e-12;
            }
            Dev::Jfet { .. } => {
                // small device, numeric Jacobian
                let mut fp = [0.0; 2];
                let mut fm = [0.0; 2];
                self.jfet(v[0], v[1], f);
                for u in 0..2 {
                    let h = 1e-6 * v[u].abs().max(1.0);
                    let mut vp = [v[0], v[1]];
                    let mut vm = vp;
                    vp[u] += h;
                    vm[u] -= h;
                    self.jfet(vp[0], vp[1], &mut fp);
                    self.jfet(vm[0], vm[1], &mut fm);
                    for t in 0..2 {
                        j[t * w + u] = (fp[t] - fm[t]) / (2.0 * h);
                    }
                }
            }
            Dev::Opamp { headroom, rout, .. } => {
                let (vx, vp, vn) = (v[0], v[1], v[2]);
                let mid = 0.5 * (vp + vn);
                let raw = 0.5 * (vp - vn) - headroom;
                let half = raw.max(0.05);
                let z = (vx - mid) / half;
                let t = z.tanh();
                let sech2 = 1.0 - t * t;
                let dh = if raw > 0.05 { 0.5 } else { 0.0 };
                let dzp = (-0.5 * half - (vx - mid) * dh) / (half * half);
                let dzn = (-0.5 * half + (vx - mid) * dh) / (half * half);
                f[0] = (mid + half * t) / rout;
                j[0] = sech2 / rout;
                j[1] = (0.5 + dh * t + half * sech2 * dzp) / rout;
                j[2] = (0.5 - dh * t + half * sech2 * dzn) / rout;
                for r in 1..3 {
                    f[r] = 0.0;
                    for c in 0..3 {
                        j[r * w + c] = 0.0;
                    }
                }
            }
        }
    }

    fn jfet(&self, vds: f64, vgs: f64, f: &mut [f64]) {
        if let Dev::Jfet { idss, vp, lambda, .. } = *self {
            let id_of = |vgs: f64, vds: f64| {
                let vov = vgs - vp;
                if vov <= 0.0 {
                    return 0.0;
                }
                let k = idss / (vp * vp);
                if vds < vov {
                    k * (2.0 * vov * vds - vds * vds) * (1.0 + lambda * vds)
                } else {
                    k * vov * vov * (1.0 + lambda * vds)
                }
            };
            let vgd = vgs - vds;
            let id = if vds >= 0.0 { id_of(vgs, vds) } else { -id_of(vgd, -vds) };
            let igs = junction(vgs, 1e-14, 1.0).0;
            let igd = junction(vgd, 1e-14, 1.0).0;
            f[0] = id - igd;
            f[1] = igs + igd;
        }
    }
}

/// A smooth 1-D function and its slope on a uniform grid, cubic Hermite between knots: the
/// interpolant is C¹ and the slope returned is its exact derivative, so Newton sees a consistent
/// Jacobian. Outside the grid the caller falls back to the exact law.
#[derive(Clone)]
pub struct Tab {
    x0: f64,
    x1: f64,
    h: f64,
    inv_h: f64,
    /// (value, slope) per knot, interleaved: one interval's data shares a cache line
    k: Vec<[f64; 2]>,
}

impl Tab {
    pub fn new(x0: f64, x1: f64, n: usize, fun: impl Fn(f64) -> (f64, f64)) -> Tab {
        let h = (x1 - x0) / (n - 1) as f64;
        let k = (0..n).map(|i| {
            let (a, b) = fun(x0 + i as f64 * h);
            [a, b]
        }).collect();
        Tab { x0, x1, h, inv_h: 1.0 / h, k }
    }
    #[inline]
    pub fn contains(&self, x: f64) -> bool {
        x >= self.x0 && x < self.x1
    }
    /// (value, slope) at x, which must be inside the grid.
    #[inline]
    pub fn at(&self, x: f64) -> (f64, f64) {
        let u = (x - self.x0) * self.inv_h;
        let i = (u as usize).min(self.k.len() - 2);
        let t = u - i as f64;
        let [f0, d0] = self.k[i];
        let [f1, d1] = self.k[i + 1];
        let (m0, m1) = (d0 * self.h, d1 * self.h);
        let t2 = t * t;
        let t3 = t2 * t;
        let h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
        let h10 = t3 - 2.0 * t2 + t;
        let h01 = -2.0 * t3 + 3.0 * t2;
        let h11 = t3 - t2;
        let v = h00 * f0 + h10 * m0 + h01 * f1 + h11 * m1;
        let dv = (6.0 * t2 - 6.0 * t) * (f0 - f1) + (3.0 * t2 - 4.0 * t + 1.0) * m0 + (3.0 * t2 - 2.0 * t) * m1;
        (v, dv * self.inv_h)
    }
}

/// softplus(a)^ex and its slope (exact).
fn sp_pow(a: f64, ex: f64) -> (f64, f64) {
    let (sp, sg) = if a > 30.0 { (a, 1.0) } else { ((a.exp()).ln_1p(), 1.0 / (1.0 + (-a).exp())) };
    if sp <= 0.0 {
        return (0.0, 0.0);
    }
    let p = sp.powf(ex);
    (p, ex * p / sp * sg)
}
/// The lab's grid current law, exact: (current, slope), without the 1 nS leak.
fn grid_exact(v: f64, k: f64) -> (f64, f64) {
    let x = v / 0.05;
    let (sp, sg) = if x > 30.0 { (x, 1.0) } else { (x.exp().ln_1p(), 1.0 / (1.0 + (-x).exp())) };
    let u = 0.05 * sp;
    let su = u.sqrt();
    (k * u * su, k * 1.5 * su * sg)
}

/// Tables for one tube: its laws split into 1-D pieces.
///   triode:  ip = q(vpk)·h(a),  a = kp/mu + kp·vgk/√(kvb + vpk²),  q = (vpk/kp)^ex / kg1
///   pentode: ik = q(vg2)·h(a),  a = kp/mu + kp·vg1/vg2,            ip = ik·atan(vpk/kvb)
#[derive(Clone)]
pub struct TubeTabs {
    h: Tab,
    q: Tab,
    grid: Tab,
    atan: Option<Tab>,
}

const A_LO: f64 = -30.0;
const A_HI: f64 = 40.0;
const Q_HI: f64 = 1200.0;
const G_LO: f64 = -1.5;
const G_HI: f64 = 4.0;

impl TubeTabs {
    fn new(ex: f64, kp: f64, kg1: f64, gk: f64, kvb: Option<f64>) -> TubeTabs {
        TubeTabs {
            h: Tab::new(A_LO, A_HI, 2048, |a| sp_pow(a, ex)),
            q: Tab::new(0.0, Q_HI, 2048, |x| {
                if x <= 0.0 {
                    return (0.0, 0.0);
                }
                let p = (x / kp).powf(ex) / kg1;
                (p, ex * p / x)
            }),
            grid: Tab::new(G_LO, G_HI, 512, |v| grid_exact(v, gk)),
            atan: kvb.map(|kvb| Tab::new(0.0, Q_HI, 2048, |x| ((x / kvb).atan(), 1.0 / kvb / (1.0 + (x / kvb) * (x / kvb))))),
        }
    }
    #[inline]
    fn h(&self, a: f64, ex: f64) -> (f64, f64) {
        if a < A_LO {
            (0.0, 0.0)
        } else if a < A_HI {
            self.h.at(a)
        } else {
            sp_pow(a, ex)
        }
    }
    #[inline]
    fn q(&self, x: f64, ex: f64, kp: f64, kg1: f64) -> (f64, f64) {
        if x <= 0.0 {
            (0.0, 0.0)
        } else if x < Q_HI {
            self.q.at(x)
        } else {
            let p = (x / kp).powf(ex) / kg1;
            (p, ex * p / x)
        }
    }
    #[inline]
    fn grid(&self, v: f64, gk: f64) -> (f64, f64) {
        let (i, d) = if v < G_LO {
            (0.0, 0.0)
        } else if v < G_HI {
            self.grid.at(v)
        } else {
            grid_exact(v, gk)
        };
        (i + v * 1e-9, d + 1e-9)
    }
    #[inline]
    fn atan(&self, x: f64, kvb: f64) -> (f64, f64) {
        let t = self.atan.as_ref().unwrap();
        if x < Q_HI {
            t.at(x)
        } else {
            let r = x / kvb;
            (r.atan(), 1.0 / kvb / (1.0 + r * r))
        }
    }
}

/// One set of tables per distinct tube in a stage (a push-pull pair shares one: half the cache).
fn shared_tables(devs: &[Dev]) -> Vec<Option<std::sync::Arc<TubeTabs>>> {
    // One set per distinct tube for the whole process — every stage of both takes shares it, so
    // the tables stay hot in cache instead of each stage dragging its own copy through it.
    static CACHE: std::sync::Mutex<Vec<(Dev, std::sync::Arc<TubeTabs>)>> = std::sync::Mutex::new(Vec::new());
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    devs.iter()
        .map(|d| {
            if let Some((_, t)) = cache.iter().find(|(c, _)| same_tube(c, d)) {
                return Some(t.clone());
            }
            let t = std::sync::Arc::new(d.tables()?);
            cache.push((*d, t.clone()));
            Some(t)
        })
        .collect()
}

fn same_tube(a: &Dev, b: &Dev) -> bool {
    match (*a, *b) {
        (Dev::Triode { mu, ex, kg1, kp, gk, .. }, Dev::Triode { mu: m2, ex: e2, kg1: k2, kp: p2, gk: g2, .. }) => mu == m2 && ex == e2 && kg1 == k2 && kp == p2 && gk == g2,
        (Dev::Pentode { mu, ex, kg1, kp, kvb, gk, .. }, Dev::Pentode { mu: m2, ex: e2, kg1: k2, kp: p2, kvb: v2, gk: g2, .. }) => {
            mu == m2 && ex == e2 && kg1 == k2 && kp == p2 && kvb == v2 && gk == g2
        }
        _ => false,
    }
}

impl Dev {
    pub fn tables(&self) -> Option<TubeTabs> {
        match *self {
            Dev::Triode { ex, kg1, kp, gk, .. } => Some(TubeTabs::new(ex, kp, kg1, gk, None)),
            Dev::Pentode { ex, kg1, kp, kvb, gk, .. } => Some(TubeTabs::new(ex, kp, kg1, gk, Some(kvb))),
            _ => None,
        }
    }

    /// Tube laws through their tables (same numbers as `eval`, a few times faster).
    #[inline]
    pub fn eval_fast(&self, t: &TubeTabs, v: &[f64], f: &mut [f64], j: &mut [f64], w: usize) {
        match *self {
            Dev::Triode { mu, ex, kg1, kp, kvb, gk, .. } => {
                let (vpk, vgk) = (v[0], v[1]);
                let (mut ip, mut dp, mut dg) = (0.0, 0.0, 0.0);
                if vpk > 0.0 {
                    let s2 = kvb + vpk * vpk;
                    let is = 1.0 / s2.sqrt();
                    let a = kp / mu + kp * vgk * is;
                    let (h, dh) = t.h(a, ex);
                    if h > 0.0 {
                        let (q, dq) = t.q(vpk, ex, kp, kg1);
                        ip = q * h;
                        dg = q * dh * kp * is;
                        dp = dq * h - q * dh * kp * vgk * vpk * is * is * is;
                    }
                }
                let (ig, dig) = t.grid(vgk, gk);
                f[0] = ip;
                f[1] = ig;
                j[0] = dp;
                j[1] = dg;
                j[w] = 0.0;
                j[w + 1] = dig;
            }
            Dev::Pentode { mu, ex, kg1, kg2, kp, kvb, gk, .. } => {
                let (vpk, vg1, vg2) = (v[0], v[1], v[2]);
                let (mut ip, mut dpp, mut dp1, mut dp2) = (0.0, 0.0, 0.0, 0.0);
                let (mut i2, mut d21, mut d22) = (0.0, 0.0, 0.0);
                if vg2 > 0.0 {
                    let ig = 1.0 / vg2;
                    let a = kp / mu + kp * vg1 * ig;
                    let (h, dh) = t.h(a, ex);
                    if h > 0.0 && vpk > 0.0 {
                        let (q, dq) = t.q(vg2, ex, kp, kg1);
                        let ik = q * h;
                        let (at, dat) = t.atan(vpk, kvb);
                        ip = ik * at;
                        dpp = ik * dat;
                        dp1 = q * dh * kp * ig * at;
                        dp2 = (dq * h - q * dh * kp * vg1 * ig * ig) * at;
                    }
                    let s = vg2 / mu + vg1;
                    if s > 0.0 {
                        let ss = s.sqrt();
                        i2 = s * ss / kg2;
                        d21 = 1.5 * ss / kg2;
                        d22 = d21 / mu;
                    }
                }
                let (ig1, dig) = t.grid(vg1, gk);
                f[0] = ip;
                f[1] = ig1;
                f[2] = i2;
                j[0] = dpp;
                j[1] = dp1;
                j[2] = dp2;
                j[w] = 0.0;
                j[w + 1] = dig;
                j[w + 2] = 0.0;
                j[2 * w] = 0.0;
                j[2 * w + 1] = d21;
                j[2 * w + 2] = d22;
            }
            _ => self.eval(v, f, j, w),
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Method {
    Trapezoid,
    BackwardEuler,
}

/// What a state row is: a capacitor history, or one winding of a coupled group.
#[derive(Clone, Copy)]
enum StateKind {
    Cap { a: u16, b: u16, c: f64 },
    Wind { a: u16, b: u16, group: usize, row: usize },
}

#[derive(Clone)]
struct Group {
    first: usize,
    n: usize,
    gam: Vec<f64>, // inverse inductance matrix
}

/// A stage running in real time.
#[derive(Clone)]
pub struct Stage {
    pub circ: &'static Circuit,
    n: usize,
    ns: usize,
    m: usize,
    states: Vec<StateKind>,
    groups: Vec<Group>,
    ports: Vec<Port>,
    dev_first: Vec<usize>,
    method: Method,
    t: f64,
    pub knob: Vec<f32>,
    wiper: Vec<f64>,
    // folded matrices
    s: Vec<f64>,
    g: Vec<f64>,
    a: Vec<f64>,
    b: Vec<f64>,
    c: Vec<f64>,
    d: Vec<f64>,
    e: Vec<f64>,
    k: Vec<f64>,
    ox: Vec<f64>,
    ou: [f64; 2],
    oi: Vec<f64>,
    // state
    x: Vec<f64>,
    pk: Box<Packed>,
    v: [f64; MAXM],
    f: [f64; MAXM],
    jf: [f64; MAXM * MAXM],
    pub supply: f64,
    pub y_dc: f64,
    pub iters: u64,
    pub steps: u64,
    pub fails: u64,
    pub debug: bool,
    v_prev: [f64; MAXM],
    v_prev2: [f64; MAXM],
    /// this sample's extrapolated guess, and how far off extrapolating vs holding has been lately
    guess_q: [f64; MAXM],
    err_q: f64,
    err_h: f64,
    quad_accept: f64,
    last_its: u32,
    predict: bool,
    blocks: Vec<(usize, usize)>,
    tabs: Vec<Option<std::sync::Arc<TubeTabs>>>,
    retry: bool,
    has_bjt: bool,
    lu: [f64; MAXM * MAXM],
    piv: [usize; MAXM],
    lu_ok: bool,
    lu_age: u32,
    pub(crate) nfactor: u64,
    last_big0: f64,
    #[cfg(test)]
    pub(crate) nanos: u64,
    #[cfg(test)]
    pub(crate) hist: [u64; 26],
}

impl Stage {
    pub fn new(circ: &'static Circuit, fs: f64) -> Stage {
        let n = circ.nodes;
        let mut states = Vec::new();
        let mut groups = Vec::new();
        for el in circ.els {
            match *el {
                El::C(a, b, c) => states.push(StateKind::Cap { a, b, c }),
                El::L(w, l) => {
                    let q = w.len();
                    let gi = groups.len();
                    let first = states.len();
                    for (row, &(a, b)) in w.iter().enumerate() {
                        states.push(StateKind::Wind { a, b, group: gi, row });
                    }
                    let mut gam = l.to_vec();
                    invert(&mut gam, q);
                    groups.push(Group { first, n: q, gam });
                }
                _ => {}
            }
        }
        let mut ports = Vec::new();
        let mut dev_first = Vec::new();
        for d in circ.devs {
            dev_first.push(ports.len());
            d.ports(&mut ports);
        }
        let ns = states.len();
        let m = ports.len();
        assert!(m <= MAXM, "stage {} has {} device ports", circ.id, m);
        assert!(ns <= MAXNS, "stage {} has {} states", circ.id, ns);
        let knob: Vec<f32> = circ.knobs.iter().map(|k| k.default).collect();
        let wiper = circ.knobs.iter().zip(&knob).map(|(k, &v)| k.wiper(v)).collect();
        let mut st = Stage {
            circ,
            n,
            ns,
            m,
            states,
            groups,
            ports,
            dev_first,
            method: Method::Trapezoid,
            t: 1.0 / fs,
            knob,
            wiper,
            s: vec![0.0; n * n],
            g: vec![0.0; n * n],
            a: vec![0.0; ns * ns],
            b: vec![0.0; ns * 2],
            c: vec![0.0; ns * m],
            d: vec![0.0; m * ns],
            e: vec![0.0; m * 2],
            k: vec![0.0; m * m],
            ox: vec![0.0; ns],
            ou: [0.0; 2],
            oi: vec![0.0; m],
            x: vec![0.0; ns],
            pk: Box::new(Packed {
                dc: [0.0; MAXNS * MAXM],
                ec: [0.0; 2 * MAXM],
                kc: [0.0; MAXM * MAXM],
                ac: [0.0; MAXNS * MAXNS],
                bc: [0.0; 2 * MAXNS],
                cc: [0.0; MAXM * MAXNS],
                lim: [0.0; MAXM],
                plate: [false; MAXM],
            }),
            v: [0.0; MAXM],
            f: [0.0; MAXM],
            jf: [0.0; MAXM * MAXM],
            supply: 1.0,
            y_dc: 0.0,
            iters: 0,
            steps: 0,
            fails: 0,
            debug: false,
            v_prev: [0.0; MAXM],
            v_prev2: [0.0; MAXM],
            guess_q: [0.0; MAXM],
            err_q: 0.0,
            err_h: 0.0,
            quad_accept: if circ.devs.iter().all(|d| matches!(d, Dev::Triode { .. } | Dev::Pentode { .. })) { QUAD_ACCEPT_TUBES } else { QUAD_ACCEPT },
            last_its: 2,
            predict: false,
            blocks: Vec::new(),
            tabs: if cfg!(test) && std::env::var("FULGUR_EXACT").is_ok() { vec![None; circ.devs.len()] } else { shared_tables(circ.devs) },
            retry: false,
            has_bjt: circ.devs.iter().any(|d| matches!(d, Dev::Bjt { .. })),
            lu: [0.0; MAXM * MAXM],
            piv: [0; MAXM],
            lu_ok: false,
            lu_age: 0,
            nfactor: 0,
            last_big0: 1.0,
            #[cfg(test)]
            nanos: 0,
            #[cfg(test)]
            hist: [0; 26],
        };
        for (i, &o) in st.dev_first.iter().enumerate() {
            let end = if i + 1 < st.dev_first.len() { st.dev_first[i + 1] } else { m };
            st.blocks.push((o, end));
        }
        st.fold();
        st
    }

    #[inline]
    fn sv(&self, r: u16, c: u16) -> f64 {
        if r == 0 || c == 0 {
            0.0
        } else {
            self.s[(r as usize - 1) * self.n + c as usize - 1]
        }
    }
    /// Voltage across (sa, sb) per unit current injected into ia and drawn from ib.
    #[inline]
    fn tr(&self, sa: u16, sb: u16, ia: u16, ib: u16) -> f64 {
        self.sv(sa, ia) - self.sv(sa, ib) - self.sv(sb, ia) + self.sv(sb, ib)
    }
    fn state_inject(&self, j: usize) -> (u16, u16) {
        match self.states[j] {
            StateKind::Cap { a, b, .. } => (a, b),  // history J pushes current into a
            StateKind::Wind { a, b, .. } => (b, a), // history H carries current from a to b
        }
    }
    fn state_sense(&self, j: usize) -> (u16, u16) {
        match self.states[j] {
            StateKind::Cap { a, b, .. } | StateKind::Wind { a, b, .. } => (a, b),
        }
    }

    /// Build the node conductance matrix and fold the network into the DK matrices.
    pub fn fold(&mut self) {
        let n = self.n;
        let t = self.t;
        let tr = self.method == Method::Trapezoid;
        self.g.iter_mut().for_each(|x| *x = 0.0);
        {
            let g = &mut self.g;
            let mut stamp = |a: u16, b: u16, y: f64| {
                let (a, b) = (a as usize, b as usize);
                if a > 0 {
                    g[(a - 1) * n + a - 1] += y;
                }
                if b > 0 {
                    g[(b - 1) * n + b - 1] += y;
                }
                if a > 0 && b > 0 {
                    g[(a - 1) * n + b - 1] -= y;
                    g[(b - 1) * n + a - 1] -= y;
                }
            };
            for el in self.circ.els {
                match *el {
                    El::R(a, b, r) => stamp(a, b, 1.0 / r.max(1e-3)),
                    El::Pot(a, w, b, r, k) => {
                        let pos = self.wiper[k as usize].clamp(0.0, 1.0);
                        stamp(a, w, 1.0 / (r * pos).max(0.1));
                        stamp(w, b, 1.0 / (r * (1.0 - pos)).max(0.1));
                    }
                    El::C(a, b, c) => stamp(a, b, if tr { 2.0 * c / t } else { c / t }),
                    El::Iin(a, b, gin) => stamp(a, b, gin),
                    _ => {}
                }
            }
        }
        for el in self.circ.els {
            if let El::Vccs(a, c, d, gm) = *el {
                if a > 0 {
                    let r = (a as usize - 1) * n;
                    if c > 0 {
                        self.g[r + c as usize - 1] -= gm;
                    }
                    if d > 0 {
                        self.g[r + d as usize - 1] += gm;
                    }
                }
            }
        }
        // coupled windings: i = h·Γ·v (+ history), h = T/2 (trapezoid) or T (Euler)
        let h = if tr { t / 2.0 } else { t };
        for grp in &self.groups {
            for j in 0..grp.n {
                for k in 0..grp.n {
                    let y = h * grp.gam[j * grp.n + k];
                    let (aj, bj) = self.state_sense(grp.first + j);
                    let (ak, bk) = self.state_sense(grp.first + k);
                    let mut add = |r: u16, c: u16, val: f64| {
                        if r > 0 && c > 0 {
                            self.g[(r as usize - 1) * n + c as usize - 1] += val;
                        }
                    };
                    add(aj, ak, y);
                    add(aj, bk, -y);
                    add(bj, ak, -y);
                    add(bj, bk, y);
                }
            }
        }
        self.s.copy_from_slice(&self.g);
        invert(&mut self.s, n);
        self.lu_ok = false;

        let (ns, m) = (self.ns, self.m);
        // input columns: u0 = audio in, u1 = supply scale
        let mut inj_u: Vec<(u16, u16, f64, usize)> = Vec::new();
        for el in self.circ.els {
            match *el {
                El::Iin(a, b, gin) => inj_u.push((a, b, gin, 0)),
                El::Idc(a, b, i) => inj_u.push((a, b, i, 1)),
                _ => {}
            }
        }
        let tu = |me: &Stage, sa: u16, sb: u16| {
            let mut o = [0.0; 2];
            for &(a, b, val, col) in &inj_u {
                o[col] += val * me.tr(sa, sb, a, b);
            }
            o
        };
        // port rows
        for p in 0..m {
            let pt = self.ports[p];
            for j in 0..ns {
                let (ia, ib) = self.state_inject(j);
                self.d[p * ns + j] = self.tr(pt.sa, pt.sb, ia, ib);
            }
            let eu = tu(self, pt.sa, pt.sb);
            self.e[p * 2] = eu[0];
            self.e[p * 2 + 1] = eu[1];
            for q in 0..m {
                let pq = self.ports[q];
                self.k[p * m + q] = self.tr(pt.sa, pt.sb, pq.ib, pq.ia);
            }
        }
        // output row
        let (op, on) = (self.circ.out_pos, self.circ.out_neg);
        for j in 0..ns {
            let (ia, ib) = self.state_inject(j);
            self.ox[j] = self.tr(op, on, ia, ib);
        }
        self.ou = tu(self, op, on);
        for q in 0..m {
            let pq = self.ports[q];
            self.oi[q] = self.tr(op, on, pq.ib, pq.ia);
        }
        // state rows: element voltage ve = Vx·x + Vu·u + Vi·f, then x' = diag·x + M·ve
        let mut vx = vec![0.0; ns * ns];
        let mut vu = vec![0.0; ns * 2];
        let mut vi = vec![0.0; ns * m];
        for r in 0..ns {
            let (sa, sb) = self.state_sense(r);
            for j in 0..ns {
                let (ia, ib) = self.state_inject(j);
                vx[r * ns + j] = self.tr(sa, sb, ia, ib);
            }
            let eu = tu(self, sa, sb);
            vu[r * 2] = eu[0];
            vu[r * 2 + 1] = eu[1];
            for q in 0..m {
                let pq = self.ports[q];
                vi[r * m + q] = self.tr(sa, sb, pq.ib, pq.ia);
            }
        }
        for r in 0..ns {
            match self.states[r] {
                StateKind::Cap { c, .. } => {
                    let (mc, dg) = if tr { (4.0 * c / t, -1.0) } else { (c / t, 0.0) };
                    // trapezoid: J' = 2g·v − J with g = 2C/T; Euler: J' = g·v with g = C/T
                    for j in 0..ns {
                        self.a[r * ns + j] = mc * vx[r * ns + j] + if j == r { dg } else { 0.0 };
                    }
                    for col in 0..2 {
                        self.b[r * 2 + col] = mc * vu[r * 2 + col];
                    }
                    for q in 0..m {
                        self.c[r * m + q] = mc * vi[r * m + q];
                    }
                }
                StateKind::Wind { group, row, .. } => {
                    // H' = H + T·Γ·v_windings (both methods)
                    let grp = &self.groups[group];
                    for j in 0..ns {
                        let mut acc = if j == r { 1.0 } else { 0.0 };
                        for l in 0..grp.n {
                            acc += t * grp.gam[row * grp.n + l] * vx[(grp.first + l) * ns + j];
                        }
                        self.a[r * ns + j] = acc;
                    }
                    for col in 0..2 {
                        let mut acc = 0.0;
                        for l in 0..grp.n {
                            acc += t * grp.gam[row * grp.n + l] * vu[(grp.first + l) * 2 + col];
                        }
                        self.b[r * 2 + col] = acc;
                    }
                    for q in 0..m {
                        let mut acc = 0.0;
                        for l in 0..grp.n {
                            acc += t * grp.gam[row * grp.n + l] * vi[(grp.first + l) * m + q];
                        }
                        self.c[r * m + q] = acc;
                    }
                }
            }
        }
        self.pack();
    }

    /// Lay the folded matrices out column-major for the step (see `Packed`).
    fn pack(&mut self) {
        let (ns, m) = (self.ns, self.m);
        let pk = &mut *self.pk;
        for r in 0..m {
            for j in 0..ns {
                pk.dc[j * MAXM + r] = self.d[r * ns + j];
            }
            for col in 0..2 {
                pk.ec[col * MAXM + r] = self.e[r * 2 + col];
            }
            for q in 0..m {
                pk.kc[q * MAXM + r] = self.k[r * m + q];
            }
            pk.lim[r] = self.ports[r].lim;
            pk.plate[r] = self.ports[r].plate;
        }
        for r in 0..ns {
            for j in 0..ns {
                pk.ac[j * MAXNS + r] = self.a[r * ns + j];
            }
            for col in 0..2 {
                pk.bc[col * MAXNS + r] = self.b[r * 2 + col];
            }
            for q in 0..m {
                pk.cc[q * MAXNS + r] = self.c[r * m + q];
            }
        }
    }

    /// Set a knob (0..1). Refolds the matrices when the wiper moves.
    pub fn set_knob(&mut self, i: usize, v: f32) {
        if i >= self.knob.len() {
            return;
        }
        let w = self.circ.knobs[i].wiper(v);
        self.knob[i] = v;
        if (w - self.wiper[i]).abs() > 1e-9 {
            self.wiper[i] = w;
            self.fold();
        }
    }
    #[cfg(test)]
    pub fn port_v(&self) -> Vec<f64> {
        self.v[..self.m].to_vec()
    }
    pub fn id(&self) -> &'static str {
        self.circ.id
    }
    pub fn knob_count(&self) -> usize {
        self.circ.knobs.len()
    }
    pub fn knob_name(&self, i: usize) -> &'static str {
        self.circ.knobs[i].name
    }
    /// Set a wiper target without refolding (call `fold` after several).
    pub fn set_knob_deferred(&mut self, i: usize, v: f32) -> bool {
        if i >= self.knob.len() {
            return false;
        }
        let w = self.circ.knobs[i].wiper(v);
        self.knob[i] = v;
        let moved = (w - self.wiper[i]).abs() > 1e-9;
        self.wiper[i] = w;
        moved
    }

    /// One sample: input volts → output volts (absolute, including the stage's DC).
    #[inline]
    pub fn step(&mut self, u_in: f64) -> f64 {
        #[cfg(test)]
        {
            self.record(u_in);
            let t0 = std::time::Instant::now();
            let i0 = self.iters;
            let y = self.step_n(u_in, 24);
            self.hist[((self.iters - i0) as usize).min(25)] += 1;
            self.nanos += t0.elapsed().as_nanos() as u64;
            return y;
        }
        #[cfg(not(test))]
        self.step_n(u_in, 24)
    }
    /// FULGUR_REC: save the first instance's input per stage id (replayed by `probe_stage_replay`).
    #[cfg(test)]
    fn record(&self, u_in: f64) {
        static REC: std::sync::Mutex<Vec<(usize, &'static str, Vec<f64>)>> = std::sync::Mutex::new(Vec::new());
        static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        if !*ON.get_or_init(|| std::env::var("FULGUR_REC").is_ok()) {
            return;
        }
        let me = self as *const Stage as usize;
        let id = self.circ.id;
        let mut g = REC.lock().unwrap();
        if !g.iter().any(|e| e.1 == id) {
            g.push((me, id, Vec::new()));
        }
        if let Some(e) = g.iter_mut().find(|e| e.0 == me && e.1 == id) {
            e.2.push(u_in);
            if e.2.len() % 100_000 == 0 {
                let bytes: Vec<u8> = e.2.iter().flat_map(|v| v.to_le_bytes()).collect();
                std::fs::write(format!("D:/plajah-tmp/temp/rec_{id}.bin"), bytes).unwrap();
            }
        }
    }
    #[cfg(test)]
    pub fn step_raw(&mut self, u_in: f64) -> f64 {
        self.step_n(u_in, 24)
    }
    #[cfg(test)]
    pub fn dims(&self) -> (usize, usize) {
        (self.m, self.ns)
    }

    fn step_n(&mut self, u_in: f64, maxit: u32) -> f64 {
        // the shipped circuits' sizes, each its own unrolled kernel
        match (self.m, self.ns) {
            (0, 3) => self.step_g(Fix::<0, 3>, u_in, maxit),
            (2, 4) => self.step_g(Fix::<2, 4>, u_in, maxit),
            (2, 5) => self.step_g(Fix::<2, 5>, u_in, maxit),
            (2, 6) => self.step_g(Fix::<2, 6>, u_in, maxit),
            (4, 4) => self.step_g(Fix::<4, 4>, u_in, maxit),
            (4, 11) => self.step_g(Fix::<4, 11>, u_in, maxit),
            (5, 8) => self.step_g(Fix::<5, 8>, u_in, maxit),
            (8, 17) => self.step_g(Fix::<8, 17>, u_in, maxit),
            (10, 17) => self.step_g(Fix::<10, 17>, u_in, maxit),
            (10, 18) => self.step_g(Fix::<10, 18>, u_in, maxit),
            (10, 19) => self.step_g(Fix::<10, 19>, u_in, maxit),
            (m, ns) => self.step_g(Dyn(m, ns), u_in, maxit),
        }
    }

    #[inline(always)]
    fn step_g<D: Dims>(&mut self, dims: D, u_in: f64, maxit: u32) -> f64 {
        let (ns, m) = (dims.ns(), dims.m());
        let u = [u_in, self.supply];
        let mut p = [0.0f64; MAXM];
        {
            let pk = &*self.pk;
            let x = &self.x[..ns];
            for r in 0..m {
                p[r] = pk.ec[r] * u[0] + pk.ec[MAXM + r] * u[1];
            }
            for j in 0..ns {
                let xj = x[j];
                let col = &pk.dc[j * MAXM..j * MAXM + MAXM];
                for r in 0..m {
                    p[r] += col[r] * xj;
                }
            }
        }
        // Newton on the port voltages: r(v) = v − p − K·f(v) = 0, from a linear extrapolation
        if self.predict {
            // Start Newton from the last solution, or from a quadratic extrapolation through the
            // last three — whichever has been landing closer lately. The first chord step from the
            // last solution already follows the input's change; extrapolating adds the trend, which
            // wins on smooth stretches and loses at every clipping corner.
            let quad = self.err_q < self.err_h;
            for r in 0..m {
                let (v1, v2, v3) = (self.v[r], self.v_prev[r], self.v_prev2[r]);
                self.v_prev2[r] = v2;
                self.v_prev[r] = v1;
                // guarded: never further than twice the last step (plus a little) — at a clipping
                // kink the curvature term otherwise flings a port hundreds of volts away
                let lin = v1 - v2;
                let q = 3.0 * (v1 - v2) + v3 - v1;
                let cap = 2.0 * lin.abs() + 0.05 * (1.0 + v1.abs()).min(20.0);
                self.guess_q[r] = v1 + q.clamp(-cap, cap);
                if quad {
                    self.v[r] = self.guess_q[r];
                }
            }
        }
        let mut ok = false;
        let mut res = [0.0f64; MAXM];
        let mut shrink = [1.0f64; MAXM];
        let mut last_dv = [0.0f64; MAXM];
        let mut prev_big = f64::MAX;
        let mut prev2_big = f64::MAX;
        let iters0 = self.iters;
        for it in 0..maxit {
            self.eval_devices();
            {
                let kc = &self.pk.kc;
                for r in 0..m {
                    res[r] = p[r] - self.v[r];
                }
                for q in 0..m {
                    let fq = self.f[q];
                    let col = &kc[q * MAXM..q * MAXM + MAXM];
                    for r in 0..m {
                        res[r] += col[r] * fq;
                    }
                }
            }
            // Chord Newton: keep factoring J = I − K·Jf only when the last factors stop paying —
            // stale, or the previous step didn't shrink fast — and otherwise reuse them across samples.
            // a chord step costs a third of a refactor, so keep chording while each step at least
            // quarters the last; refactor when it stalls, when the first step was big, or late
            let refactor = !self.lu_ok
                || (it == 0 && m <= FRESH_M && self.last_its > 1)
                || self.lu_age >= 64
                || it >= 4
                || (it == 1 && prev_big > REFACTOR_BIG)
                || (it >= 2 && prev_big > 0.25 * prev2_big);
            if refactor {
                self.factor();
                if !self.lu_ok {
                    break;
                }
            }
            self.lu_solve(&mut res);
            if self.has_bjt {
                self.limit_bjts(&mut res);
            }
            let mut big = 0.0f64;
            for r in 0..m {
                let lim = self.pk.lim[r];
                let base = if lim >= 0.0 {
                    lim
                } else if self.v[r] + res[r] > 0.35 || self.v[r] > 0.35 {
                    -lim
                } else {
                    5.0
                };
                // a trust region per port: a step that reverses the last one, nearly as large,
                // is Newton bouncing across a kink — halve this port's reach until it settles
                let l = base * shrink[r];
                let mut dv = res[r].clamp(-l, l);
                // a plate bottoming out (a saturated power tube sits a few volts above its cathode):
                // the full step from hundreds of volts overshoots far below zero, where the tube law
                // has no meaning, and Newton then bounces across 0 V — approach it geometrically
                if self.pk.plate[r] && self.v[r] > 1.0 && self.v[r] + dv < 0.1 * self.v[r] {
                    dv = -0.9 * self.v[r];
                }
                if it > 0 && dv * last_dv[r] < 0.0 && dv.abs() > 0.3 * last_dv[r].abs() && dv.abs() > 1e-3 * (1.0 + self.v[r].abs()) {
                    shrink[r] *= 0.5;
                } else if shrink[r] < 1.0 && dv * last_dv[r] > 0.0 && res[r].abs() > l {
                    // clipped twice the same way: the bouncing is over and the port is crawling
                    // toward a far answer at the shrunken reach — open the region back up
                    shrink[r] = (shrink[r] * 2.0).min(1.0);
                }
                last_dv[r] = dv;
                res[r] = dv;
                self.v[r] += dv;
                big = big.max(dv.abs() / (1.0 + self.v[r].abs()));
            }
            if it == 0 {
                self.last_big0 = big;
            }
            prev2_big = prev_big;
            prev_big = big;
            self.iters += 1;
            if self.debug { eprintln!("  it {it} big {big:.3e} v {:?}", &self.v[..m]); }
            // Converged: a step below TOL — or, right after a fresh factorisation (full Newton,
            // quadratic), a step small enough that what remains is ~its square.
            let conv = big < TOL * tol_scale() || (refactor && big < self.quad_accept * tol_scale());
            if conv || it + 1 == maxit {
                // currents at the final voltages, to first order (the step was tiny)
                let fold = self.f;
                for q in 0..m {
                    let mut acc = fold[q];
                    for c in 0..m {
                        acc += self.jf[q * MAXM + c] * res[c];
                    }
                    self.f[q] = acc;
                }
                ok = conv;
                break;
            }
        }
        if !ok && self.predict && !self.retry {
            // the extrapolated guess overshot a kink (a junction switching): start over from the
            // last solution, without prediction
            self.v = self.v_prev;
            self.retry = true;
            self.predict = false;
            let y = self.step_g(dims, u_in, maxit);
            self.predict = true;
            self.retry = false;
            return y;
        }
        self.last_its = (self.iters - iters0) as u32;
        if !ok {
            self.fails += 1;
            self.lu_ok = false;
        } else if self.predict {
            // score both starting points against where this sample landed
            let (mut eq, mut eh) = (0.0f64, 0.0f64);
            for r in 0..m {
                let s = 1.0 / (1.0 + self.v[r].abs());
                eq = eq.max((self.v[r] - self.guess_q[r]).abs() * s);
                eh = eh.max((self.v[r] - self.v_prev[r]).abs() * s);
            }
            self.err_q += 0.05 * (eq.min(1.0) - self.err_q);
            self.err_h += 0.05 * (eh.min(1.0) - self.err_h);
        }
        self.lu_age += 1;
        self.steps += 1;
        // output, then state update
        let pk = &*self.pk;
        let x = &mut self.x[..ns];
        let mut y = self.ou[0] * u[0] + self.ou[1] * u[1];
        let ox = &self.ox[..ns];
        for j in 0..ns {
            y += ox[j] * x[j];
        }
        let oi = &self.oi[..m];
        for q in 0..m {
            y += oi[q] * self.f[q];
        }
        let mut xn = [0.0f64; MAXNS];
        for r in 0..ns {
            xn[r] = pk.bc[r] * u[0] + pk.bc[MAXNS + r] * u[1];
        }
        for j in 0..ns {
            let xj = x[j];
            let col = &pk.ac[j * MAXNS..j * MAXNS + MAXNS];
            for r in 0..ns {
                xn[r] += col[r] * xj;
            }
        }
        for q in 0..m {
            let fq = self.f[q];
            let col = &pk.cc[q * MAXNS..q * MAXNS + MAXNS];
            for r in 0..ns {
                xn[r] += col[r] * fq;
            }
        }
        x.copy_from_slice(&xn[..ns]);
        y
    }

    /// Build J = I − K·Jf (Jf block-diagonal) and LU-factor it in place, with partial pivoting.
    /// Dispatches to a kernel built for this stage's port count, so every loop is unrolled.
    fn factor(&mut self) {
        macro_rules! go {
            ($($n:literal)*) => {
                match self.m {
                    $($n => factor_k::<$n>(&mut self.lu, &mut self.piv, &self.pk.kc, &self.jf, &self.blocks),)*
                    _ => unreachable!(),
                }
            };
        }
        self.lu_ok = go!(0 1 2 3 4 5 6 7 8 9 10 11 12);
        self.lu_age = 0;
        self.nfactor += 1;
    }
    /// Solve with the stored factors (b ← J⁻¹·b).
    #[inline]
    fn lu_solve(&self, b: &mut [f64; MAXM]) {
        macro_rules! go {
            ($($n:literal)*) => {
                match self.m {
                    $($n => solve_k::<$n>(&self.lu, &self.piv, b),)*
                    _ => unreachable!(),
                }
            };
        }
        go!(0 1 2 3 4 5 6 7 8 9 10 11 12)
    }

    /// Keep each transistor junction's forward voltage from jumping more than 0.1 V past its knee
    /// in one Newton step (the BJT form of SPICE's pnjlim): a step that throws a junction far up
    /// its exponential costs a long walk back down, one thermal voltage per iteration.
    fn limit_bjts(&self, dv: &mut [f64; MAXM]) {
        const KNEE: f64 = 0.3;
        const STEP: f64 = 0.1;
        for (di, d) in self.circ.devs.iter().enumerate() {
            if let Dev::Bjt { s, .. } = *d {
                let o = self.dev_first[di];
                let (v0, v1) = (self.v[o], self.v[o + 1]);
                // vbe = s·v1
                let (be0, be1) = (s * v1, s * (v1 + dv[o + 1]));
                if be1 > KNEE && be1 - be0 > STEP {
                    dv[o + 1] = s * (be0.max(KNEE - STEP) + STEP) - v1;
                }
                // vbc = s·(v1 − v0)
                let (bc0, bc1) = (s * (v1 - v0), s * (v1 + dv[o + 1] - v0 - dv[o]));
                if bc1 > KNEE && bc1 - bc0 > STEP {
                    let target = bc0.max(KNEE - STEP) + STEP; // s·(v1 + dv1 − v0 − dv0) = target
                    dv[o] = v1 + dv[o + 1] - v0 - s * target;
                }
            }
        }
    }

    fn eval_devices(&mut self) {
        for (di, d) in self.circ.devs.iter().enumerate() {
            let o = self.dev_first[di];
            let mut jj = [0.0f64; 9];
            let mut ff = [0.0f64; 3];
            let np = match d {
                Dev::Triode { .. } | Dev::Bjt { .. } | Dev::Jfet { .. } => 2,
                Dev::Pentode { .. } | Dev::Opamp { .. } => 3,
                Dev::Diode { .. } => 1,
            };
            let vv = [self.v[o], if np > 1 { self.v[o + 1] } else { 0.0 }, if np > 2 { self.v[o + 2] } else { 0.0 }];
            match &self.tabs[di] {
                Some(t) => d.eval_fast(t, &vv[..np], &mut ff, &mut jj, np),
                None => d.eval(&vv[..np], &mut ff, &mut jj, np),
            }
            for r in 0..np {
                self.f[o + r] = ff[r];
                for c in 0..np {
                    self.jf[(o + r) * MAXM + o + c] = jj[r * np + c];
                }
            }
        }
    }

    /// Power up: warm the circuit to its operating point (supplies ramped in, Euler at a low rate),
    /// then settle at the playing rate. Leaves `y_dc` = the output's quiescent value.
    pub fn warm_up(&mut self) {
        let t_play = self.t;
        self.predict = false;
        self.x.iter_mut().for_each(|x| *x = 0.0);
        self.v = [0.0; MAXM];
        // Backward Euler from coarse to fine steps: big steps reach the operating point fast (a
        // bootstrapped phase-inverter bias settles in seconds), fine ones leave it exactly at rest.
        const SCHEDULE: [(f64, usize); 5] = [(1e-1, 300), (1e-2, 200), (2e-3, 100), (5e-4, 200), (2.5e-4, 400)];
        let mut g_old = 0.0; // capacitor history per farad·volt of the previous phase (1/T)
        for (phase, &(tw, n)) in SCHEDULE.iter().enumerate() {
            self.method = Method::BackwardEuler;
            self.t = tw;
            self.fold();
            if phase > 0 {
                self.scale_caps((1.0 / tw) / g_old);
            }
            g_old = 1.0 / tw;
            for i in 0..n {
                if phase == 0 {
                    let r = (i as f64 / 150.0).min(1.0);
                    self.supply = r * r * (3.0 - 2.0 * r);
                }
                self.step_n(0.0, 60);
            }
        }
        self.supply = 1.0;
        if self.debug { eprintln!("warm BE fails {} v {:?}", self.fails, &self.v[..self.m]); }
        // Euler → trapezoid: capacitor history J = g·v at rest, g = C/T → 2C/T
        self.scale_caps((2.0 / t_play) / g_old);
        self.method = Method::Trapezoid;
        self.t = t_play;
        self.fold();
        let settle = (0.06 / t_play) as usize;
        let mut acc = 0.0;
        let tail = 256.min(settle);
        for i in 0..settle {
            let y = self.step_n(0.0, 40);
            if i >= settle - tail {
                acc += y;
            }
        }
        self.y_dc = acc / tail as f64;
        if self.debug { eprintln!("settled fails {} v {:?}", self.fails, &self.v[..self.m]); }
        self.v_prev = self.v;
        self.v_prev2 = self.v;
        self.predict = true;
        self.iters = 0;
        self.steps = 0;
        self.fails = 0;
    }

    fn scale_caps(&mut self, k: f64) {
        for (j, s) in self.states.iter().enumerate() {
            if let StateKind::Cap { .. } = s {
                self.x[j] *= k;
            }
        }
    }

    #[cfg(test)]
    pub fn tiny_counts(&self) -> String {
        let cnt = |v: &[f64]| v.iter().filter(|x| **x != 0.0 && x.abs() < 1e-250).count();
        let mn = |v: &[f64]| v.iter().filter(|x| **x != 0.0).fold(f64::MAX, |a, b| a.min(b.abs()));
        format!("m {} ns {} | tiny: k {} a {} c {} d {} lu {} jf {} | min |k| {:e} min |lu| {:e}", self.m, self.ns, cnt(&self.k), cnt(&self.a), cnt(&self.c), cnt(&self.d), cnt(&self.lu), cnt(&self.jf), mn(&self.k), mn(&self.lu))
    }

    #[cfg(test)]
    pub fn bench_parts(&mut self, n: usize) -> [f64; 4] {
        use std::time::Instant;
        let t0 = Instant::now();
        for _ in 0..n {
            self.eval_devices();
        }
        let a = t0.elapsed().as_secs_f64() * 1e9 / n as f64;
        let t0 = Instant::now();
        for _ in 0..n {
            self.factor();
        }
        let b = t0.elapsed().as_secs_f64() * 1e9 / n as f64;
        let mut r = [1.0f64; MAXM];
        let t0 = Instant::now();
        for _ in 0..n {
            self.lu_solve(&mut r);
            std::hint::black_box(&mut r);
        }
        let c = t0.elapsed().as_secs_f64() * 1e9 / n as f64;
        let t0 = Instant::now();
        for i in 0..n {
            std::hint::black_box(self.step_n(if i & 64 == 0 { 0.0 } else { 1e-9 }, 24));
        }
        let d = t0.elapsed().as_secs_f64() * 1e9 / n as f64;
        [a, b, c, d]
    }

    /// All node voltages at the last step (diagnostics).
    pub fn node_voltages(&self, u_in: f64) -> Vec<f64> {
        let n = self.n;
        let mut b = vec![0.0; n + 1];
        let mut inj = |a: u16, bb: u16, i: f64| {
            b[a as usize] += i;
            b[bb as usize] -= i;
        };
        for j in 0..self.ns {
            let (ia, ib) = self.state_inject(j);
            inj(ia, ib, self.x[j]);
        }
        for el in self.circ.els {
            match *el {
                El::Iin(a, bb, g) => inj(a, bb, g * u_in),
                El::Idc(a, bb, i) => inj(a, bb, i * self.supply),
                _ => {}
            }
        }
        for q in 0..self.m {
            let p = self.ports[q];
            inj(p.ib, p.ia, self.f[q]);
        }
        let mut v = vec![0.0; n + 1];
        for r in 1..=n {
            let mut acc = 0.0;
            for c in 1..=n {
                acc += self.s[(r - 1) * n + c - 1] * b[c];
            }
            v[r] = acc;
        }
        v
    }

    pub fn states(&self) -> usize {
        self.ns
    }
    pub fn ports(&self) -> usize {
        self.m
    }
    pub fn snapshot(&self) -> (Vec<f64>, [f64; MAXM]) {
        (self.x.clone(), self.v)
    }
    pub fn restore(&mut self, s: &(Vec<f64>, [f64; MAXM])) {
        self.x.copy_from_slice(&s.0);
        self.v = s.1;
    }
}

/// In-place Gauss–Jordan inverse with partial pivoting (n×n row-major).
pub fn invert(a: &mut [f64], n: usize) {
    let mut inv = vec![0.0; n * n];
    for i in 0..n {
        inv[i * n + i] = 1.0;
    }
    for col in 0..n {
        let mut piv = col;
        let mut best = a[col * n + col].abs();
        for r in col + 1..n {
            let v = a[r * n + col].abs();
            if v > best {
                best = v;
                piv = r;
            }
        }
        if best < 1e-300 {
            continue;
        }
        if piv != col {
            for c in 0..n {
                a.swap(col * n + c, piv * n + c);
                inv.swap(col * n + c, piv * n + c);
            }
        }
        let d = 1.0 / a[col * n + col];
        for c in 0..n {
            a[col * n + c] *= d;
            inv[col * n + c] *= d;
        }
        for r in 0..n {
            if r == col {
                continue;
            }
            let f = a[r * n + col];
            if f == 0.0 {
                continue;
            }
            for c in 0..n {
                a[r * n + c] -= f * a[col * n + c];
                inv[r * n + c] -= f * inv[col * n + c];
            }
        }
    }
    a.copy_from_slice(&inv);
}


/// J = I − K·Jf → LU in place (row-swapped, reciprocal pivots on the diagonal); false if singular.
/// Factor A = Jᵀ, J = I − K·Jf (Jf block-diagonal), in place with partial pivoting: P·A = L·U,
/// row-major, unit L below the diagonal, U above, reciprocal pivots on it; false if singular.
/// Jᵀ, because its rows are combinations of K's columns, which `Packed` keeps contiguous, and the
/// solves below then run along rows too.
#[inline(always)]
fn factor_k<const M: usize>(lu: &mut [f64; MAXM * MAXM], piv: &mut [usize; MAXM], kc: &[f64; MAXM * MAXM], jf: &[f64; MAXM * MAXM], blocks: &[(usize, usize)]) -> bool {
    let mut a = [[0.0f64; M]; M];
    for &(b0, b1) in blocks {
        for c in b0..b1 {
            let mut row = [0.0f64; M];
            row[c] = 1.0;
            for q in b0..b1 {
                let j = jf[q * MAXM + c];
                let kq = &kc[q * MAXM..q * MAXM + M];
                for r in 0..M {
                    row[r] -= kq[r] * j;
                }
            }
            a[c] = row;
        }
    }
    for col in 0..M {
        let mut p = col;
        let mut best = a[col][col].abs();
        for r in col + 1..M {
            let v = a[r][col].abs();
            if v > best {
                best = v;
                p = r;
            }
        }
        piv[col] = p;
        if best < 1e-300 {
            return false;
        }
        if p != col {
            a.swap(col, p);
        }
        let d = 1.0 / a[col][col];
        a[col][col] = d;
        let prow = a[col];
        for r in col + 1..M {
            let f = a[r][col] * d;
            a[r][col] = f;
            for c in col + 1..M {
                a[r][c] -= f * prow[c];
            }
        }
    }
    for r in 0..M {
        lu[r * MAXM..r * MAXM + M].copy_from_slice(&a[r]);
    }
    true
}

/// Solve J·x = b with the factors of Jᵀ from `factor_k`: Uᵀ·z = b, Lᵀ·w = z, x = Pᵀ·w.
#[inline(always)]
fn solve_k<const M: usize>(lu: &[f64; MAXM * MAXM], piv: &[usize; MAXM], b: &mut [f64; MAXM]) {
    let mut x = [0.0f64; M];
    x.copy_from_slice(&b[..M]);
    // Uᵀ (lower, reciprocal diagonal): row j of U is contiguous
    for j in 0..M {
        let row = &lu[j * MAXM..j * MAXM + M];
        let zj = x[j] * row[j];
        x[j] = zj;
        for i in j + 1..M {
            x[i] -= row[i] * zj;
        }
    }
    // Lᵀ (unit upper): row j of L, left of the diagonal
    for j in (0..M).rev() {
        let row = &lu[j * MAXM..j * MAXM + M];
        let wj = x[j];
        for i in 0..j {
            x[i] -= row[i] * wj;
        }
    }
    for k in (0..M).rev() {
        let p = piv[k];
        if p != k {
            x.swap(k, p);
        }
    }
    b[..M].copy_from_slice(&x);
}
