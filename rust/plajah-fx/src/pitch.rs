// ═══ pitch ════════════════════════════════════════════════════════════════════════════════════════
// Harmonizer-style pitch shifter for the rig rack: two read heads sweep a delay line at the speed
// that transposes by the set ratio, half a window apart, each faded in and out with sin² so the
// pair always sums to one (the classic rotating-tape-head / H910 design: no FFT, constant small
// latency, works on chords and on bass).
//
// Params (permanent order; services/melos/beats/fx/rigModules.ts mirrors it):
//   0 semis  -24..24      1 cents -100..100     2 window 10..100 ms (longer = smoother, laggier)
//   3 mix 0..100 %        4 blend 0..100 % of a second voice an octave below (0 = off)

use crate::devices::Device;

pub const PITCH_PARAMS: usize = 5;
const N: usize = 16384; // power of two ≥ 2 × the longest window at 96 kHz
const M: usize = N - 1;

pub struct Pitch {
    sr: f64,
    v: [f64; PITCH_PARAMS],
    buf: [Vec<f32>; 2],
    w: usize,
    ph: f64,
    ph_oct: f64,
    win: f64,
    step: f64,
    step_oct: f64,
}

impl Pitch {
    pub fn new(sr: f64) -> Self {
        let mut p = Pitch { sr, v: [0.0, 0.0, 50.0, 100.0, 0.0], buf: [vec![0.0; N], vec![0.0; N]], w: 0, ph: 0.0, ph_oct: 0.0, win: 2400.0, step: 0.0, step_oct: 0.0 };
        p.update();
        p
    }
    fn update(&mut self) {
        let semis = self.v[0].clamp(-24.0, 24.0) + self.v[1].clamp(-100.0, 100.0) / 100.0;
        let ratio = 2f64.powf(semis / 12.0);
        self.win = (self.v[2].clamp(10.0, 100.0) * 0.001 * self.sr).min((N / 2 - 4) as f64);
        // the heads fall behind the writer at (1 − ratio) samples per sample: a window's sweep
        self.step = (1.0 - ratio) / self.win;
        self.step_oct = (1.0 - ratio * 0.5) / self.win;
    }
    #[inline]
    fn read(&self, ch: usize, d: f64) -> f32 {
        let pos = self.w as f64 - d;
        let i = pos.floor();
        let t = (pos - i) as f32;
        let i = (i as isize as usize) & M;
        let b = &self.buf[ch];
        // 4-point Hermite
        let (xm1, x0, x1, x2) = (b[(i + M) & M], b[i], b[(i + 1) & M], b[(i + 2) & M]);
        let c1 = 0.5 * (x1 - xm1);
        let c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
        let c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
        ((c3 * t + c2) * t + c1) * t + x0
    }
    #[inline]
    fn voice(&self, ch: usize, ph: f64) -> f32 {
        let p2 = (ph + 0.5).fract();
        let g1 = (std::f64::consts::PI * ph).sin().powi(2) as f32;
        let d1 = 3.0 + ph * self.win;
        let d2 = 3.0 + p2 * self.win;
        g1 * self.read(ch, d1) + (1.0 - g1) * self.read(ch, d2)
    }
}

impl Device for Pitch {
    fn set_param(&mut self, i: usize, v: f64) {
        if i < PITCH_PARAMS && v.is_finite() { self.v[i] = v; self.update(); }
    }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let mix = (self.v[3] / 100.0).clamp(0.0, 1.0) as f32;
        let oct = (self.v[4] / 100.0).clamp(0.0, 1.0) as f32;
        for i in 0..l.len().min(r.len()) {
            self.buf[0][self.w] = l[i];
            self.buf[1][self.w] = r[i];
            let mut yl = self.voice(0, self.ph);
            let mut yr = self.voice(1, self.ph);
            if oct > 0.0 {
                yl = yl * (1.0 - 0.5 * oct) + 0.5 * oct * self.voice(0, self.ph_oct);
                yr = yr * (1.0 - 0.5 * oct) + 0.5 * oct * self.voice(1, self.ph_oct);
            }
            self.ph = (self.ph + self.step).rem_euclid(1.0);
            self.ph_oct = (self.ph_oct + self.step_oct).rem_euclid(1.0);
            self.w = (self.w + 1) & M;
            l[i] = l[i] * (1.0 - mix) + yl * mix;
            r[i] = r[i] * (1.0 - mix) + yr * mix;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tone(x: &[f32], f: f64) -> f64 {
        let n = x.len() as f64; let w = 2.0 * std::f64::consts::PI * f / 48000.0;
        let (mut re, mut im) = (0.0, 0.0);
        for (i, s) in x.iter().enumerate() { let h = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n).cos(); re += *s as f64 * h * (w * i as f64).cos(); im += *s as f64 * h * (w * i as f64).sin(); }
        (re * re + im * im).sqrt() / n
    }
    #[test]
    fn shifts_by_the_set_interval() {
        for (semis, out) in [(12.0, 880.0), (-12.0, 220.0), (7.0, 440.0 * 2f64.powf(7.0 / 12.0))] {
            let mut d = Pitch::new(48000.0);
            d.set_param(0, semis);
            let mut l: Vec<f32> = (0..48000).map(|i| (0.5 * (2.0 * std::f64::consts::PI * 440.0 * i as f64 / 48000.0).sin()) as f32).collect();
            let mut r = l.clone();
            for (a, b) in l.chunks_mut(128).zip(r.chunks_mut(128)) { d.process(a, b); }
            let (at, orig) = (tone(&l[9600..], out), tone(&l[9600..], 440.0));
            assert!(at > orig * 8.0, "{semis} st: {out} Hz {at}, 440 Hz {orig}");
            assert!(l.iter().all(|s| s.is_finite() && s.abs() < 2.0));
        }
    }
    #[test]
    fn unison_is_the_input_delayed() {
        let mut d = Pitch::new(48000.0);
        let mut l: Vec<f32> = (0..9600).map(|i| (0.5 * (2.0 * std::f64::consts::PI * 300.0 * i as f64 / 48000.0).sin()) as f32).collect();
        let x = l.clone(); let mut r = l.clone();
        d.process(&mut l, &mut r);
        // ratio 1: the heads stand still, the live one at 3 + W/2 samples (W = 50 ms), the other faded out
        let err = (4800..9600).fold(0.0f32, |a, i| a.max((l[i] - x[i - 1203]).abs()));
        assert!(err < 0.02, "unison error {err}");
    }
}
