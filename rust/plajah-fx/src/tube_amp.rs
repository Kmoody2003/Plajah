// ═══ tubeamp ══════════════════════════════════════════════════════════════════════════════════════
// The FULGUR amplifier rig as an insert on any track: the Electronics Lab's own amp and pedal
// schematics, solved per sample by the nodal DK method at twice the host rate (fulgur_dk.rs), then
// the synthesised cabinet + microphone + room impulse response (fulgur_amp.rs). The circuit code is
// the instrument's, compiled in by path (lib.rs), so FULGUR and this insert can never drift apart.
//
// Params (permanent order; services/melos/beats/fx/tubeAmp.ts mirrors it):
//   0 amp        0 American Clean · 1 British Stack · 2 British Chime · 3 Modern High Gain ·
//                4 Tweed Combo · 5 No amp (cab only)
//   1 input      dB trim into the amp (0 dBFS = 1 V at the input jack, a hot pickup)
//   2 gate       0 off .. 1 heavy noise gate (in front of the pedal, like a real rig)
//   3 pedal      0 none · 1 Mid Overdrive · 2 Germanium Fuzz
//   4 pedalDrive 5 pedalLevel           0..1
//   6 gain 7 bass 8 mid 9 treble 10 presence 11 cut (chime only)   0..1, the amp's own pots
//   12 master    0..1 into the power amp (0.75 = the stock circuit)
//   13 cab       0..5 the FULGUR cabinets · 6 no cabinet (line out)
//   14 mic       0 dynamic · 1 ribbon · 2 condenser · 3 dynamic+ribbon
//   15 micPos 16 room 17 width           0..1
//   18 lowCut    0..1 → 20..300 Hz       19 highCut 0..1 → 20 kHz..4 kHz
//   20 output    dB                      21 mix 0..100 %
//
// The amps are mono circuits: a stereo input is summed to mono in front of the amp (what plugging
// a stereo source into a guitar amp does), the cabinet and room make the stereo picture.

use crate::bodyconv::BodyConv;
use crate::devices::Device;
use crate::fulgur_amp::{halfband, single_speaker_ir, Chain, Down2, Up2, AMP_NORM, NUM_AMPS, NUM_CABS, NUM_MICS, POWER_OS};
use crate::fulgur_circuits::PEDALS;

pub const TUBEAMP_PARAMS: usize = 22;
pub const TUBEAMP_DEFAULTS: [f64; TUBEAMP_PARAMS] = [
    1.0, 0.0, 0.0, 0.0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.75, 1.0, 0.0, 0.3, 0.15, 0.5, 0.0, 0.0, 0.0, 100.0,
];
/// Cabinet index meaning "no cabinet" (the amp's line out).
pub const CAB_NONE: usize = NUM_CABS;

/// Second-order Butterworth section (post low / high cut).
#[derive(Clone, Copy, Default)]
struct Bq { b0: f32, b1: f32, b2: f32, a1: f32, a2: f32, z1: f32, z2: f32 }
impl Bq {
    fn design(hp: bool, f: f32, sr: f32) -> Bq {
        let w = 2.0 * std::f32::consts::PI * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * 0.7071);
        let a0 = 1.0 + al;
        let (b0, b1, b2) = if hp { ((1.0 + c) * 0.5, -(1.0 + c), (1.0 + c) * 0.5) } else { ((1.0 - c) * 0.5, 1.0 - c, (1.0 - c) * 0.5) };
        Bq { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2.0 * c / a0, a2: (1.0 - al) / a0, z1: 0.0, z2: 0.0 }
    }
    fn retune(&mut self, o: Bq) { self.b0 = o.b0; self.b1 = o.b1; self.b2 = o.b2; self.a1 = o.a1; self.a2 = o.a2; }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

pub struct TubeAmp {
    sr: f32,
    fs: f64,
    v: [f64; TUBEAMP_PARAMS],
    dirty: bool,
    chain: Chain,
    spk: Box<BodyConv>,
    spk_key: u64,
    knob_key: [u32; 9],
    low: [Bq; 2],
    high: [Bq; 2],
    eq_key: u32,
    /// the dry path rides through the same 2x resampler pair as the amp (the pair's delay is a
    /// fractional 33.5 samples at 48 kHz, so an integer delay line would comb at Mix < 100 %)
    dry_os: Option<[(Up2, Down2); 2]>,
    dry_lat: usize,
    // smoothed gains (no zipper on input / output / mix moves)
    g_in: f32,
    g_out: f32,
    g_mix: f32,
    quiet: u32,
    out_peak: f32,
    /// signal has reached the amp since it was made (until then knob moves land at once)
    heard: bool,
}

/// Samples of delay (rounded) through a Up2 → Down2 pair at this rate (0 when the rate is high
/// enough to run the circuits without oversampling).
fn resample_latency(os: bool) -> usize {
    if !os { return 0; }
    let h = halfband();
    let (mut up, mut down) = (Up2::new(&h), Down2::new(&h));
    let mut best = (0usize, 0.0f32);
    for n in 0..256 {
        let (a, b) = up.tick(if n == 0 { 1.0 } else { 0.0 });
        let y = down.tick(a, b).abs();
        if y > best.1 { best = (n, y); }
    }
    best.0
}

impl TubeAmp {
    pub fn new(sr: f64) -> Self {
        let sr = sr as f32;
        let h = halfband();
        let os = sr < 80_000.0;
        let fs = if os { 2.0 * sr as f64 } else { sr as f64 };
        let dry_lat = resample_latency(os);
        let mut t = TubeAmp {
            sr,
            fs,
            v: TUBEAMP_DEFAULTS,
            dirty: true,
            chain: Chain::new(&h, os),
            spk: Box::new(BodyConv::new()),
            spk_key: u64::MAX,
            knob_key: [u32::MAX; 9],
            low: [Bq::default(); 2],
            high: [Bq::default(); 2],
            eq_key: u32::MAX,
            dry_os: if os { Some([(Up2::new(&h), Down2::new(&h)), (Up2::new(&h), Down2::new(&h))]) } else { None },
            dry_lat,
            g_in: 1.0,
            g_out: 1.0,
            g_mix: 1.0,
            quiet: 0,
            out_peak: 1.0,
            heard: false,
        };
        t.configure();
        t.g_in = t.target_in();
        t.g_out = t.target_out();
        t.g_mix = t.target_mix();
        t
    }

    #[inline] fn p01(&self, i: usize) -> f32 { (self.v[i] as f32).clamp(0.0, 1.0) }
    #[inline] fn idx(&self, i: usize, n: usize) -> usize { (self.v[i].round().max(0.0) as usize).min(n - 1) }
    fn amp(&self) -> usize { self.idx(0, NUM_AMPS + 1) }
    fn target_in(&self) -> f32 { 10f32.powf(self.v[1].clamp(-36.0, 36.0) as f32 / 20.0) }
    fn target_out(&self) -> f32 {
        let amp = self.amp();
        let norm = if amp < NUM_AMPS { AMP_NORM[amp] * db(LEVEL_TRIM_DB[amp]) } else { 1.0 };
        // FULGUR's output stage: 1.4 × the per-amp normalisation is unity at its default knob
        let line = if amp < NUM_AMPS { 1.4 } else { 1.0 };
        norm * line * 10f32.powf(self.v[20].clamp(-48.0, 24.0) as f32 / 20.0)
    }
    fn target_mix(&self) -> f32 { (self.v[21] as f32 / 100.0).clamp(0.0, 1.0) }

    /// Bring the rig in line with the parameters: circuits, knobs (a refold only on a real move),
    /// speaker IR (rebuilt only when cab / mic / position / room / width change), post filters.
    fn configure(&mut self) {
        self.dirty = false;
        let amp = self.amp();
        let pedal = self.idx(3, PEDALS.len() + 1);
        let fs_power = if POWER_OS { self.fs } else { self.sr as f64 };
        let mut rebuilt = false;
        if self.chain.amp != amp {
            self.chain.build_amp(amp, self.fs, fs_power);
            self.chain.reset_io();
            rebuilt = true;
        }
        if self.chain.pedal_kind != pedal {
            self.chain.build_pedal(pedal, self.fs);
            rebuilt = true;
        }
        let q = |x: f32| (x * 1000.0).round() as u32;
        let keys = [q(self.p01(4)), q(self.p01(5)), q(self.p01(6)), q(self.p01(7)), q(self.p01(8)), q(self.p01(9)), q(self.p01(10)), q(self.p01(11)), 0];
        if rebuilt || keys != self.knob_key {
            self.knob_key = keys;
            let g = self.p01(6);
            self.chain.knob("gain", g);
            self.chain.knob("volume", g);
            self.chain.knob("bass", self.p01(7));
            self.chain.knob("middle", self.p01(8));
            self.chain.knob("treble", self.p01(9));
            self.chain.knob("presence", self.p01(10));
            self.chain.knob("cut", self.p01(11));
            let (pd_drive, pd_level, kind) = (self.p01(4), self.p01(5), self.chain.pedal_kind);
            if let Some(pd) = self.chain.pedal.as_mut() {
                let dn = if kind == 2 { "fuzz" } else { "drive" };
                Chain::knob_on(pd, dn, pd_drive);
                Chain::knob_on(pd, "level", pd_level);
            }
        }
        let cab = self.idx(13, NUM_CABS + 1);
        let mic = self.idx(14, NUM_MICS);
        let (pos, room, width) = (self.p01(15), self.p01(16), self.p01(17));
        let key = (cab as u64) | (mic as u64) << 4 | ((pos * 100.0) as u64) << 8 | ((room * 100.0) as u64) << 16 | ((width * 100.0) as u64) << 24;
        if key != self.spk_key {
            self.spk_key = key;
            if cab < CAB_NONE {
                let (l, r) = single_speaker_ir(cab, mic, pos, room, width, self.sr);
                self.spk.set_ir(&l, &r);
            }
        }
        let lc = 20.0 + 280.0 * self.p01(18).powi(2);
        let hc = 20_000.0 * 0.2f32.powf(self.p01(19));
        let ek = (lc as u32) << 16 | (hc as u32 / 10);
        if ek != self.eq_key {
            self.eq_key = ek;
            for c in 0..2 {
                self.low[c].retune(Bq::design(true, lc, self.sr));
                self.high[c].retune(Bq::design(false, hc.min(self.sr * 0.45), self.sr));
            }
        }
    }

    /// The speaker convolver's latency in samples (the cab's partition), for tests and the spec.
    pub fn cab_latency(&self) -> usize { self.spk.latency() }
    /// Rounded latency of the circuit path (the 2x resampler pair: 33.5 samples below 80 kHz; 0
    /// with neither amp nor pedal). The rig rack lines up parallel lanes with the exact figure
    /// (tubeAmpLatency in services/melos/beats/fx/tubeAmp.ts).
    pub fn dry_latency(&self) -> usize { if self.amp() < NUM_AMPS || self.idx(3, PEDALS.len() + 1) >= 1 { self.dry_lat } else { 0 } }
}

/// Level match for an insert: FULGUR's own presets balance its amps with their output knobs, but a
/// rack amp at its default knobs should come out at the same loudness whichever circuit it is —
/// about +6 dB RMS over a DI that peaks at −12 dBFS. Measured on FULGUR's own DI riff
/// (labs/rig-rack, amp at stock knobs into the 4×12 modern): clean +15.4, stack +2.2, chime +4.4,
/// high gain +9.7, tweed +11.2 dB.
const LEVEL_TRIM_DB: [f32; NUM_AMPS] = [-9.4, 3.8, 1.6, -3.7, -5.2];
#[inline] fn db(x: f32) -> f32 { 10f32.powf(x / 20.0) }

/// One-pole glide that lands exactly on its target (so Mix 0 really is the dry signal).
#[inline]
fn glide(g: f32, t: f32, k: f32) -> f32 {
    let n = g + k * (t - g);
    if (n - t).abs() < 1e-5 * t.abs().max(1e-3) { t } else { n }
}

impl Device for TubeAmp {
    fn set_param(&mut self, i: usize, v: f64) {
        if i < TUBEAMP_PARAMS && v.is_finite() && self.v[i] != v { self.v[i] = v; self.dirty = true; }
    }

    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len().min(r.len());
        let loud = l[..n].iter().chain(r[..n].iter()).any(|s| s.abs() > 1e-6);
        // Until the first signal, and after a silent block, knob moves land at once: a glide only
        // smooths moves under signal. So a render that starts cold (offline) and one that has idled
        // (live) give the same first notes.
        let fresh = !self.heard;
        let snap = fresh || self.quiet as usize >= n;
        if loud { self.heard = true; }
        self.quiet = if loud { 0 } else { self.quiet.saturating_add(n as u32) };
        if !loud && self.quiet as f32 > 2.0 * self.sr && self.out_peak < 1e-7 {
            // asleep: silent input for 2 s and the rig has rung out — the amp keeps its resting
            // state and wakes on the next sample (it makes no hiss of its own)
            return;
        }
        if self.dirty { self.configure(); }
        let amp = self.amp();
        // the circuits run when there is an amp or a pedal (the pedal alone is a stomp box)
        let circuits = amp < NUM_AMPS || self.chain.pedal_kind >= 1;
        let cab = self.idx(13, NUM_CABS + 1);
        let master = 10f32.powf((self.p01(12) - 0.75) * 2.0);
        let thr = { let g = self.p01(2); if g < 0.01 { 0.0 } else { 10f32.powf((-78.0 + 50.0 * g) / 20.0) } };
        let (t_in, t_out, t_mix) = (self.target_in(), self.target_out(), self.target_mix());
        let k = 1.0 - (-1.0 / (0.01 * self.sr)).exp();
        if snap { self.g_in = t_in; self.g_out = t_out; self.g_mix = t_mix; }
        if fresh || (snap && !loud) {
            // the built-in gate, too, starts shut as silence would leave it
            self.chain.gate_env = 0.0; self.chain.gate_open = false; self.chain.gate_g = 0.0;
        }
        let sr = self.sr;
        let mut peak = 0.0f32;
        for i in 0..n {
            self.g_in = glide(self.g_in, t_in, k);
            self.g_out = glide(self.g_out, t_out, k);
            self.g_mix = glide(self.g_mix, t_mix, k);
            let (xl, xr) = (l[i], r[i]);
            // the dry path, through the same resampling as the amp so the two line up exactly
            let (dl_, dr_) = match self.dry_os.as_mut() {
                Some([(ul, dnl), (ur, dnr)]) if circuits => {
                    let (a, b) = ul.tick(xl);
                    let (c, d) = ur.tick(xr);
                    (dnl.tick(a, b), dnr.tick(c, d))
                }
                _ => (xl, xr),
            };
            let x = 0.5 * (xl + xr) * self.g_in;
            let x = self.chain.gate(x, thr, sr);
            // No amp and no pedal (the cabinet alone): no resampling, no latency.
            let y = if circuits { self.chain.process(x, master) } else { x };
            let (mut wl, mut wr) = if cab < CAB_NONE { self.spk.tick(y) } else { (y, y) };
            wl = self.high[0].tick(self.low[0].tick(wl)) * self.g_out;
            wr = self.high[1].tick(self.low[1].tick(wr)) * self.g_out;
            if !wl.is_finite() || !wr.is_finite() { wl = 0.0; wr = 0.0; }
            let m = self.g_mix;
            l[i] = dl_ * (1.0 - m) + wl * m;
            r[i] = dr_ * (1.0 - m) + wr * m;
            peak = peak.max(wl.abs()).max(wr.abs());
        }
        self.out_peak = peak;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(f: f64, n: usize, amp: f64) -> Vec<f32> { (0..n).map(|i| (amp * (2.0 * std::f64::consts::PI * f * i as f64 / 48000.0).sin()) as f32).collect() }
    fn rms(x: &[f32]) -> f64 { (x.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / x.len().max(1) as f64).sqrt() }
    fn run(d: &mut TubeAmp, l: &mut [f32], r: &mut [f32]) { for (a, b) in l.chunks_mut(128).zip(r.chunks_mut(128)) { d.process(a, b); } }
    /// Harmonic distortion proxy: energy outside the fundamental's bin neighbourhood.
    fn thd(x: &[f32], f: f64) -> f64 {
        let n = x.len() as f64;
        let mut fund = 0.0; let mut total = 0.0;
        for h in 1..12 {
            let w = 2.0 * std::f64::consts::PI * f * h as f64 / 48000.0;
            let (mut re, mut im) = (0.0, 0.0);
            for (i, s) in x.iter().enumerate() {
                let win = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n).cos();
                re += *s as f64 * win * (w * i as f64).cos(); im += *s as f64 * win * (w * i as f64).sin();
            }
            let m = re * re + im * im;
            if h == 1 { fund = m } else { total += m }
        }
        (total / fund.max(1e-30)).sqrt()
    }

    #[test]
    fn every_amp_and_cab_is_finite_and_sounds() {
        for amp in 0..=NUM_AMPS {
            for cab in [0usize, 3, CAB_NONE] {
                let mut d = TubeAmp::new(48000.0);
                d.set_param(0, amp as f64); d.set_param(13, cab as f64);
                let mut l = sine(196.0, 24000, 0.3); let mut r = l.clone();
                run(&mut d, &mut l, &mut r);
                assert!(l.iter().chain(&r).all(|s| s.is_finite() && s.abs() < 8.0), "amp {amp} cab {cab} blew up");
                let level = rms(&l[12000..]);
                assert!(level > 0.01 && level < 2.0, "amp {amp} cab {cab}: rms {level}");
            }
        }
    }

    #[test]
    fn gain_knob_adds_harmonics() {
        // British Stack, no cab (so the cabinet's EQ doesn't colour the measure): more gain = more harmonics.
        let measure = |g: f64| {
            let mut d = TubeAmp::new(48000.0);
            d.set_param(0, 1.0); d.set_param(13, CAB_NONE as f64); d.set_param(6, g);
            let mut l = sine(220.0, 48000, 0.2); let mut r = l.clone();
            run(&mut d, &mut l, &mut r);
            thd(&l[24000..], 220.0)
        };
        let (lo, hi) = (measure(0.1), measure(0.95));
        assert!(hi > lo * 2.0, "gain 0.1 → {lo:.3}, gain 0.95 → {hi:.3}");
    }

    #[test]
    fn mix_zero_is_the_dry_signal() {
        let mut d = TubeAmp::new(48000.0);
        d.set_param(21, 0.0);
        let mut l = sine(440.0, 9600, 0.4); let mut r = sine(660.0, 9600, 0.4);
        let (x, y) = (l.clone(), r.clone());
        run(&mut d, &mut l, &mut r);
        let lat = d.dry_latency();
        // (the mix knob glides for ~10 ms after a move; check after it has settled)
        for i in 4800..x.len() {
            // the resampler pair is a 33.5-sample delay: compare against the input interpolated half a sample
            let xi = 0.5 * (x[i - lat] + x[i - lat - 1]);
            let yi = 0.5 * (y[i - lat] + y[i - lat - 1]);
            assert!((l[i] - xi).abs() < 2e-3 && (r[i] - yi).abs() < 2e-3, "dry not passed through at {i}: {} vs {xi}", l[i]);
        }
    }

    #[test]
    fn wet_and_dry_paths_line_up() {
        // The dry path rides the amp's resampler, so a blend never combs: the wet signal (a clean,
        // low-gain amp, no cab) correlates best with the dry signal at lag 0, not 33 samples apart.
        let render = |mix: f64| {
            let mut d = TubeAmp::new(48000.0);
            d.set_param(0, 0.0); d.set_param(6, 0.15); d.set_param(13, CAB_NONE as f64); d.set_param(21, mix);
            let mut g = 0x1234_5678u32;
            let mut l: Vec<f32> = (0..24000).map(|_| { g ^= g << 13; g ^= g >> 17; g ^= g << 5; ((g >> 8) as f32 / 8_388_608.0 - 1.0) * 0.1 }).collect();
            let mut r = l.clone();
            run(&mut d, &mut l, &mut r);
            l
        };
        let (wet, dry) = (render(100.0), render(0.0));
        let corr = |lag: i32| -> f64 { (12000..23000).map(|i| wet[i] as f64 * dry[(i as i32 + lag) as usize] as f64).sum::<f64>().abs() };
        let best = (-40..=40).max_by(|a, b| corr(*a).partial_cmp(&corr(*b)).unwrap()).unwrap();
        assert!(best.abs() <= 1, "wet vs dry best lag {best}");
    }

    #[test]
    fn pedal_alone_is_a_stomp_box() {
        // No amp, no cab, the fuzz on: the DK pedal circuit alone must distort a clean sine.
        let mut d = TubeAmp::new(48000.0);
        d.set_param(0, NUM_AMPS as f64); d.set_param(13, CAB_NONE as f64); d.set_param(3, 2.0); d.set_param(4, 0.9);
        let mut l = sine(220.0, 48000, 0.2); let mut r = l.clone();
        run(&mut d, &mut l, &mut r);
        assert!(l.iter().all(|s| s.is_finite()));
        assert!(rms(&l[24000..]) > 0.01, "fuzz silent");
        assert!(thd(&l[24000..], 220.0) > 0.1, "fuzz clean: thd {}", thd(&l[24000..], 220.0));
    }

    #[test]
    fn same_settings_render_identically() {
        // Live and offline renders run the same device: given the same input and blocks it must be
        // bit-identical (no hidden randomness, no time-of-day state).
        let render = |block: usize| {
            let mut d = TubeAmp::new(48000.0);
            d.set_param(0, 3.0); d.set_param(3, 1.0); d.set_param(6, 0.8); d.set_param(13, 0.0); d.set_param(16, 0.4);
            let mut l = sine(110.0, 19200, 0.4); let mut r = l.clone();
            for (a, b) in l.chunks_mut(block).zip(r.chunks_mut(block)) { d.process(a, b); }
            l
        };
        let (a, b) = (render(128), render(128));
        assert_eq!(a, b, "two renders differ");
        // A different block size (offline renders may use 1024) must not change the sound.
        let c = render(1024);
        let err = a.iter().zip(&c).fold(0.0f32, |m, (x, y)| m.max((x - y).abs()));
        assert!(err < 1e-4, "block size changed the output by {err}");
    }

    #[test]
    fn silence_sleeps_and_wakes() {
        let mut d = TubeAmp::new(48000.0);
        let mut l = vec![0.0f32; 48000 * 3]; let mut r = l.clone();
        run(&mut d, &mut l, &mut r);
        // (the circuits settle onto their operating point: a few microvolts at most)
        assert!(l.iter().all(|s| s.abs() < 1e-4));
        let mut l = sine(220.0, 9600, 0.3); let mut r = l.clone();
        run(&mut d, &mut l, &mut r);
        assert!(rms(&l[4800..]) > 0.01, "did not wake");
    }
}
