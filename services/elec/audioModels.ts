// Device models for audio circuits: vacuum tubes, JFETs, germanium/silicon bipolar transistors,
// op-amps, transformers and guitar speakers. Shared by the Electronics Lab simulator (sim.ts) and
// exported as data for the real-time guitar engine (FULGUR, rust/plajah-audio), so both solve the
// same equations with the same constants.
//
// Tubes use Norman Koren's phenomenological models (published 1996-2003, widely used in SPICE):
//   triode:  E1 = (Vpk/Kp)·ln(1 + exp(Kp·(1/µ + Vgk/√(Kvb + Vpk²))));  Ip = E1^Ex / Kg1 (E1 > 0)
//   pentode: E1 = (Vg2k/Kp)·ln(1 + exp(Kp·(1/µ + Vg1k/Vg2k)));         Ip = E1^Ex / Kg1 · atan(Vpk/Kvb)
//            Ig2 = (Vg2k/µ + Vg1k)^1.5 / Kg2  (when positive)
// Grid current (Vgk > 0) is a smooth 3/2-power law: it is what charges the coupling capacitor and
// shifts the bias when a stage is driven hard ("blocking"), which is a large part of how an amp feels.
// Constants are typical published fits; they describe a generic tube of each type, not a brand.

export interface TriodeModel { mu: number; ex: number; kg1: number; kp: number; kvb: number; cgk: number; cgp: number; cpk: number; gridK: number }
export interface PentodeModel { mu: number; ex: number; kg1: number; kg2: number; kp: number; kvb: number; gridK: number }

export const TRIODES: Record<string, TriodeModel> = {
  '12AX7': { mu: 100, ex: 1.4, kg1: 1060, kp: 600, kvb: 300, cgk: 1.6e-12, cgp: 1.7e-12, cpk: 0.46e-12, gridK: 2.0e-4 },
  '12AT7': { mu: 60, ex: 1.35, kg1: 460, kp: 300, kvb: 300, cgk: 2.2e-12, cgp: 1.5e-12, cpk: 0.5e-12, gridK: 3.0e-4 },
  '12AU7': { mu: 21.5, ex: 1.3, kg1: 1180, kp: 84, kvb: 300, cgk: 1.6e-12, cgp: 1.5e-12, cpk: 0.5e-12, gridK: 4.0e-4 },
};
export const PENTODES: Record<string, PentodeModel> = {
  EL34: { mu: 11, ex: 1.35, kg1: 650, kg2: 4200, kp: 60, kvb: 24, gridK: 1.2e-3 },
  '6L6GC': { mu: 8.7, ex: 1.35, kg1: 1460, kg2: 4500, kp: 48, kvb: 12, gridK: 1.2e-3 },
  EL84: { mu: 19, ex: 1.35, kg1: 600, kg2: 4500, kp: 200, kvb: 30, gridK: 8e-4 },
  '6V6': { mu: 10.7, ex: 1.31, kg1: 1672, kg2: 4500, kp: 41, kvb: 12, gridK: 8e-4 },
};

/** log(1 + e^x) without overflow. */
export const softplus = (x: number) => (x > 30 ? x : x < -30 ? Math.exp(x) : Math.log1p(Math.exp(x)));

/** Smooth grid current for Vgk > 0 (the ~0.05 V knee keeps Newton's Jacobian continuous). */
export function gridCurrent(vgk: number, k: number): number { const u = 0.05 * softplus(vgk / 0.05); return k * u * Math.sqrt(u); }

export function triodeIp(m: TriodeModel, vgk: number, vpk: number): number {
  if (vpk <= 0) return 0;
  const e1 = (vpk / m.kp) * softplus(m.kp * (1 / m.mu + vgk / Math.sqrt(m.kvb + vpk * vpk)));
  return e1 > 0 ? Math.pow(e1, m.ex) / m.kg1 : 0;
}

/** Plate and screen currents of a pentode. */
export function pentodeI(m: PentodeModel, vg1k: number, vg2k: number, vpk: number): { ip: number; ig2: number } {
  if (vg2k <= 0) return { ip: 0, ig2: 0 };
  const e1 = (vg2k / m.kp) * softplus(m.kp * (1 / m.mu + vg1k / vg2k));
  const ik = e1 > 0 ? Math.pow(e1, m.ex) / m.kg1 : 0;
  const ip = vpk > 0 ? ik * Math.atan(vpk / m.kvb) : 0;
  const s = vg2k / m.mu + vg1k; const ig2 = s > 0 ? Math.pow(s, 1.5) / m.kg2 : 0;
  return { ip, ig2 };
}

// ── JFET (Shichman-Hodges, N-channel) ─────────────────────────────────────────────────────────
export interface JfetModel { idss: number; vp: number; lambda: number }
export const JFETS: Record<string, JfetModel> = {
  J201: { idss: 0.6e-3, vp: -0.8, lambda: 0.002 },
  '2N5457': { idss: 3e-3, vp: -1.8, lambda: 0.003 },
  '2N5952': { idss: 5e-3, vp: -2.5, lambda: 0.003 },
};
/** Drain current, for vds ≥ 0 (the caller swaps drain and source when vds < 0). */
export function jfetId(m: JfetModel, vgs: number, vds: number): number {
  const vov = vgs - m.vp; if (vov <= 0) return 0;
  const k = m.idss / (m.vp * m.vp);
  return vds < vov ? k * (2 * vov * vds - vds * vds) * (1 + m.lambda * vds) : k * vov * vov * (1 + m.lambda * vds);
}

// ── Bipolar ───────────────────────────────────────────────────────────────────────────────────
export interface BjtModel { is: number; bf: number; br: number; n: number; leak: number }
/** Silicon small-signal and germanium fuzz-era transistors. Germanium: low Vbe (~0.2 V), leaky. */
export function bjtModel(material: string, beta: number): BjtModel {
  return material === 'germanium' ? { is: 5e-8, bf: beta, br: 2, n: 1.15, leak: 2e-6 } : { is: 1e-14, bf: beta, br: 1, n: 1, leak: 0 };
}

// ── Op-amps (macro model) ─────────────────────────────────────────────────────────────────────
// Open-loop gain a0 with one dominant pole at gbw/a0, output resistance, and soft clipping a set
// headroom inside each rail. Good for pedal design: the clipping and the bandwidth are what you hear.
export interface OpampModel { a0: number; gbw: number; rout: number; headroom: number; rin: number; slew: number }
export const OPAMPS: Record<string, OpampModel> = {
  TL072: { a0: 2e5, gbw: 3e6, rout: 75, headroom: 1.5, rin: 1e12, slew: 13e6 },
  '4558': { a0: 1e5, gbw: 3e6, rout: 75, headroom: 1.2, rin: 3e5, slew: 1.7e6 },
  NE5532: { a0: 1e5, gbw: 10e6, rout: 50, headroom: 1.4, rin: 3e5, slew: 9e6 },
  ideal: { a0: 1e6, gbw: 1e8, rout: 1, headroom: 0.1, rin: 1e12, slew: 1e12 },
};
/** Output stage: follows the integrator node, soft-limited inside the rails. */
export function opampOut(vint: number, vneg: number, vpos: number, headroom: number): number {
  const mid = 0.5 * (vpos + vneg), half = Math.max(0.05, 0.5 * (vpos - vneg) - headroom);
  return mid + half * Math.tanh((vint - mid) / half);
}

// ── Guitar speakers (Thiele-Small electrical equivalent) ──────────────────────────────────────
// Voice coil Re + Le, then the cone's motional impedance as a parallel R-L-C (Res, Lces, Cmes)
// that peaks at the resonance fs. That rise near fs, and the inductive rise above, are why a tube
// amp with little negative feedback has a bass thump and a bright top through a real speaker.
export interface SpeakerModel { re: number; le: number; fs: number; qms: number; qes: number }
export const SPEAKERS: Record<string, SpeakerModel> = {
  'British 12" (greenback style)': { re: 6.2, le: 0.45e-3, fs: 75, qms: 3.5, qes: 0.65 },
  'Modern 12" (high-power)': { re: 6.4, le: 0.6e-3, fs: 82, qms: 4.5, qes: 0.55 },
  'American 12" (clean)': { re: 6.4, le: 0.35e-3, fs: 90, qms: 5.5, qes: 0.6 },
  'American 10"': { re: 6.0, le: 0.3e-3, fs: 105, qms: 4.0, qes: 0.6 },
  'Bass 15"': { re: 5.6, le: 1.2e-3, fs: 40, qms: 5.0, qes: 0.45 },
};
export function speakerElements(m: SpeakerModel, ohms: number): { re: number; le: number; res: number; lces: number; cmes: number } {
  const s = ohms / 8; const re = m.re * s, le = m.le * s; const w = 2 * Math.PI * m.fs;
  const cmes = m.qes / (w * re); const lces = 1 / (w * w * cmes); const res = re * m.qms / m.qes;
  return { re, le, res, lces, cmes };
}

// ── Guitar pickups (electrical) ───────────────────────────────────────────────────────────────
// A magnetic pickup is an EMF behind its coil's resistance and inductance, with the winding's own
// capacitance across the output. With the cable's capacitance and the pots' load it forms the
// resonant low-pass that decides a pickup's voice (single coil ~5 kHz, humbucker ~3 kHz loaded).
export interface PickupModel { r: number; l: number; c: number }
export const PICKUPS: Record<string, PickupModel> = {
  single: { r: 6000, l: 2.5, c: 110e-12 },
  humbucker: { r: 8000, l: 4.2, c: 150e-12 },
  p90: { r: 8000, l: 7.0, c: 130e-12 },
  'hot humbucker': { r: 15000, l: 8.0, c: 180e-12 },
  'active humbucker': { r: 100, l: 0.01, c: 0 },
};

/** Numerical Jacobian of a device's terminal currents (central differences). */
export function numJacobian(f: (v: number[]) => number[], v: number[]): { I: number[]; J: number[][] } {
  const I = f(v); const J = v.map(() => v.map(() => 0));
  for (let u = 0; u < v.length; u++) {
    const h = 1e-6 * Math.max(1, Math.abs(v[u])); const vp = v.slice(), vm = v.slice(); vp[u] += h; vm[u] -= h;
    const ip = f(vp), im = f(vm); for (let t = 0; t < v.length; t++) J[t][u] = (ip[t] - im[t]) / (2 * h);
  }
  return { I, J };
}
