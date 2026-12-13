use super::*;
use crate::kinds::*;
use crate::patch::{encode, CableSpec, ModuleSpec};

const SR: f32 = 48_000.0;

struct B(PatchSpec);
impl B {
    fn new(fx: bool, voices: usize) -> Self {
        B(PatchSpec { fx, voices, modules: vec![], cables: vec![], bindings: vec![], macros: vec![] })
    }
    fn m(&mut self, kind: u32, params: &[(usize, f32)]) -> usize {
        let k = kind_info(kind);
        let mut p: Vec<f32> = k.params.iter().map(|(_, d)| *d).collect();
        for &(i, v) in params { p[i] = v; }
        self.0.modules.push(ModuleSpec { kind, voice_mode: 0, params: p });
        self.0.modules.len() - 1
    }
    fn c(&mut self, src: usize, sp: usize, dst: usize, dp: usize, amount: f32) {
        self.0.cables.push(CableSpec { src, src_port: sp, dst, dst_port: dp, amount });
    }
}
fn kind_info(k: u32) -> &'static KindInfo { kinds::kind(k).unwrap() }

/// A two-voice-plus patch with a filter envelope, an FM feedback loop, a delay and a reverb.
fn synth() -> PatchSpec {
    let mut b = B::new(false, 6);
    let note = b.m(NOTE_IN, &[]);
    let osc = b.m(OSC, &[(0, 0.0)]);
    let op = b.m(FM_OP, &[(0, 2.0), (2, 0.3)]);
    let env = b.m(ENV, &[(0, 0.004), (1, 0.2), (2, 0.5), (3, 0.15)]);
    let fenv = b.m(ENV, &[(0, 0.001), (1, 0.12), (2, 0.0), (3, 0.1)]);
    let filt = b.m(FILTER, &[(0, 60.0), (1, 0.5)]);
    let amp = b.m(AMP, &[]);
    let lfo = b.m(LFO, &[(0, 5.0)]);
    let dly = b.m(DELAY, &[(0, 90.0), (2, 0.5)]);
    let rev = b.m(REVERB, &[(1, 1.2)]);
    let out = b.m(OUT, &[]);
    b.c(note, 0, osc, 0, 1.0);
    b.c(note, 0, op, 0, 1.0);
    b.c(op, 0, osc, 2, 0.2); // FM into the saw
    b.c(osc, 0, op, 1, 0.05); // and back: a feedback loop
    b.c(note, 1, env, 0, 1.0);
    b.c(note, 1, fenv, 0, 1.0);
    b.c(note, 2, env, 1, 1.0);
    b.c(osc, 0, filt, 0, 1.0);
    b.c(fenv, 0, filt, 1, 40.0);
    b.c(lfo, 0, filt, 1, 3.0);
    b.c(filt, 0, amp, 0, 1.0);
    b.c(env, 0, amp, 1, 1.0);
    b.c(amp, 0, dly, 0, 1.0);
    b.c(dly, 0, rev, 0, 1.0);
    b.c(dly, 1, rev, 1, 1.0);
    b.c(rev, 0, out, 0, 1.0);
    b.c(rev, 1, out, 1, 1.0);
    b.0
}

/// (time, on, note, id)
fn song() -> Vec<(u64, bool, f32, u32)> {
    let mut ev = vec![];
    let mut id = 1;
    for k in 0..14u64 {
        let t = 517 + k * 3_301;
        let note = 48.0 + ((k * 7) % 19) as f32;
        ev.push((t, true, note, id));
        ev.push((t + 2_000 + (k % 3) * 900, false, 0.0, id));
        if k % 4 == 1 {
            // A chord, and a note-on and note-off at the same frame.
            ev.push((t, true, note + 4.0, id + 100));
            ev.push((t + 1_000, false, 0.0, id + 100));
        }
        id += 1;
    }
    ev.sort_by_key(|e| e.0);
    ev
}

/// Render with a block-size schedule, delivering each event as an offset into its block (how
/// the AudioWorklet and plajah-audio's scheduler both hand notes over).
fn render(spec: &PatchSpec, total: usize, sizes: &mut dyn FnMut() -> usize, input: Option<&[f32]>) -> (Vec<f32>, Vec<f32>) {
    let mut g = Graph::compile(spec, SR, None).unwrap();
    g.set_tempo(124.0);
    let ev = song();
    let (mut l, mut r) = (vec![0.0; total], vec![0.0; total]);
    let mut at = 0usize;
    let mut next = 0usize;
    while at < total {
        let n = sizes().clamp(1, total - at);
        while next < ev.len() && (ev[next].0 as usize) < at + n {
            let (t, on, note, id) = ev[next];
            let off = (t as usize).saturating_sub(at) as u32;
            if on { g.note_on(note, 0.8, id, off) } else { g.note_off(id, off) }
            next += 1;
        }
        let (inl, inr): (&[f32], &[f32]) = match input { Some(x) => (&x[at..at + n], &x[at..at + n]), None => (&[], &[]) };
        let (lo, ro) = (&mut l[at..at + n], &mut r[at..at + n]);
        g.render(inl, inr, lo, ro);
        at += n;
    }
    (l, r)
}

fn rms(x: &[f32]) -> f32 { (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt() }

#[test]
fn block_size_never_changes_the_output() {
    let spec = synth();
    let total = 48_000;
    let (a_l, a_r) = render(&spec, total, &mut || 128, None);
    let (b_l, b_r) = render(&spec, total, &mut || 1024, None);
    let mut s = 12345u32;
    let (c_l, c_r) = render(&spec, total, &mut || { s = s.wrapping_mul(1664525).wrapping_add(1013904223); 1 + (s >> 22) as usize }, None);
    assert!(rms(&a_l) > 0.01, "silent: {}", rms(&a_l));
    assert_eq!(a_l, b_l);
    assert_eq!(a_r, b_r);
    assert_eq!(a_l, c_l);
    assert_eq!(a_r, c_r);
}

fn fx_chain() -> PatchSpec {
    let mut b = B::new(true, 1);
    let inp = b.m(AUDIO_IN, &[]);
    let lfo = b.m(LFO, &[(0, 0.7)]);
    let dly = b.m(DELAY, &[(0, 12.0), (2, 0.3), (3, 0.5)]);
    let comp = b.m(COMP, &[]);
    let shp = b.m(SHAPER, &[(1, 6.0)]);
    let rev = b.m(REVERB, &[]);
    let out = b.m(OUT, &[(0, 1.0)]);
    b.c(inp, 0, dly, 0, 1.0);
    b.c(inp, 1, dly, 1, 1.0);
    b.c(lfo, 0, dly, 2, 3.0); // a chorus
    b.c(dly, 0, comp, 0, 1.0);
    b.c(dly, 1, comp, 1, 1.0);
    b.c(comp, 0, shp, 0, 1.0);
    b.c(shp, 0, rev, 0, 1.0);
    b.c(comp, 1, rev, 1, 1.0);
    b.c(rev, 0, out, 0, 1.0);
    b.c(rev, 1, out, 1, 1.0);
    b.c(rev, 0, dly, 3, 0.2); // feedback from the end of the chain into the delay
    b.0
}

#[test]
fn fx_mode_is_block_size_invariant_and_passes_audio() {
    let spec = fx_chain();
    let total = 24_000;
    let mut s = 99u32;
    let input: Vec<f32> = (0..total).map(|i| { s ^= s << 13; s ^= s >> 17; s ^= s << 5; 0.3 * ((i as f32 * 0.03).sin() + (s as f32 / u32::MAX as f32 - 0.5)) }).collect();
    let (a, _) = render(&spec, total, &mut || 128, Some(&input));
    let (b, _) = render(&spec, total, &mut || 1000, Some(&input));
    assert_eq!(a, b);
    assert!(rms(&a) > 0.05);
    let g = Graph::compile(&spec, SR, None).unwrap();
    assert_eq!(g.mode(), Mode::Fx);
}

#[test]
fn poly_spreads_from_note_in_and_stops_at_mono_kinds() {
    let spec = synth();
    let g = Graph::compile(&spec, SR, None).unwrap();
    // note, osc, op, env, fenv, filt, amp are per voice; the LFO is shared; delay, reverb, out mono.
    let poly: Vec<bool> = (0..g.module_count()).map(|i| g.is_poly(i)).collect();
    assert_eq!(poly, vec![true, true, true, true, true, true, true, false, false, false, false]);
}

#[test]
fn voices_retire_after_release() {
    let mut b = B::new(false, 4);
    let note = b.m(NOTE_IN, &[]);
    let osc = b.m(OSC, &[]);
    let env = b.m(ENV, &[(3, 0.05)]);
    let amp = b.m(AMP, &[]);
    let out = b.m(OUT, &[]);
    b.c(note, 0, osc, 0, 1.0);
    b.c(note, 1, env, 0, 1.0);
    b.c(osc, 0, amp, 0, 1.0);
    b.c(env, 0, amp, 1, 1.0);
    b.c(amp, 0, out, 0, 1.0);
    let mut g = Graph::compile(&b.0, SR, None).unwrap();
    let (mut l, mut r) = (vec![0.0; 4800], vec![0.0; 4800]);
    g.note_on(60.0, 1.0, 1, 0);
    g.note_on(64.0, 1.0, 2, 0);
    g.render(&[], &[], &mut l, &mut r);
    assert_eq!(g.active_voices(), 2);
    assert!(rms(&l) > 0.1);
    g.note_off(1, 0);
    g.note_off(2, 0);
    g.render(&[], &[], &mut l, &mut r);
    assert_eq!(g.active_voices(), 0);
    // 5 notes on 4 voices: the oldest is stolen.
    for k in 0..5 { g.note_on(60.0 + k as f32, 1.0, 10 + k, 0); }
    g.render(&[], &[], &mut l[..64], &mut r[..64]);
    assert_eq!(g.active_voices(), 4);
}

#[test]
fn a_saw_at_a440_has_the_right_period() {
    let mut b = B::new(false, 1);
    let note = b.m(NOTE_IN, &[]);
    let osc = b.m(OSC, &[(4, 0.5)]);
    let out = b.m(OUT, &[(0, 1.0)]);
    b.c(note, 0, osc, 0, 1.0);
    b.c(osc, 0, out, 0, 1.0);
    let mut g = Graph::compile(&b.0, SR, None).unwrap();
    g.note_on(69.0, 1.0, 1, 0);
    let (mut l, mut r) = (vec![0.0; 48_000], vec![0.0; 48_000]);
    g.render(&[], &[], &mut l, &mut r);
    // Falling edges of a rising saw = cycles.
    let falls = l.windows(2).filter(|w| w[0] > 0.0 && w[1] <= 0.0).count();
    assert!((438..=442).contains(&falls), "{falls}");
    assert_eq!(l, r, "R is normalled to L");
}

#[test]
fn macros_drive_bound_params() {
    let mut b = B::new(false, 1);
    let c = b.m(CONST, &[]);
    let out = b.m(OUT, &[(0, 1.0)]);
    b.c(c, 0, out, 0, 1.0);
    b.0.bindings.push(Binding { macro_index: 2, module: c, param: 0, min: 0.0, max: 0.5, curve: 0 });
    b.0.macros = vec![0.0, 0.0, 1.0];
    let mut g = Graph::compile(&b.0, SR, None).unwrap();
    let (mut l, mut r) = (vec![0.0; 64], vec![0.0; 64]);
    g.render(&[], &[], &mut l, &mut r);
    assert_eq!(l[0], 0.5);
    g.set_macro(2, 0.5);
    g.render(&[], &[], &mut l, &mut r);
    assert_eq!(l[63], 0.25);
}

#[test]
fn feedback_cable_is_delayed_by_exactly_q() {
    // const 1 → math(add a+b) → out, with math's output fed back into its own b input.
    let mut b = B::new(true, 1);
    let one = b.m(CONST, &[(0, 1.0)]);
    let acc = b.m(MATH, &[]);
    let out = b.m(OUT, &[(0, 1.0)]);
    b.c(one, 0, acc, 0, 1.0);
    b.c(acc, 0, acc, 1, 1.0);
    b.c(acc, 0, out, 0, 1.0);
    let mut g = Graph::compile(&b.0, SR, None).unwrap();
    let (mut l, mut r) = (vec![0.0; Q * 3], vec![0.0; Q * 3]);
    g.render(&[], &[], &mut l, &mut r);
    assert_eq!(l[0], 1.0);
    assert_eq!(l[Q - 1], 1.0);
    assert_eq!(l[Q], 2.0);
    assert_eq!(l[2 * Q + 5], 3.0);
}

#[test]
fn round_trips_and_rejects_bad_blobs() {
    let spec = synth();
    let blob = encode(&spec);
    assert_eq!(patch::decode(&blob).unwrap(), spec);
    let mut bad = blob.clone();
    bad[0] = 1.0;
    assert!(matches!(Graph::from_floats(&bad, SR, None), Err(CompileError::Decode(DecodeError::Magic))));
    assert!(matches!(Graph::from_floats(&blob[..blob.len() - 3], SR, None), Err(CompileError::Decode(DecodeError::Truncated))));
    let mut wrong_port = spec.clone();
    wrong_port.cables[0].dst_port = 7;
    assert!(matches!(Graph::compile(&wrong_port, SR, None), Err(CompileError::Port { .. })));
    let mut unknown = spec;
    unknown.modules[1].kind = 199;
    assert!(matches!(Graph::compile(&unknown, SR, None), Err(CompileError::UnknownKind(199))));
}

struct Doubler;
impl Module for Doubler {
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n { o[0][i] = ins[0][i] * 2.0; }
    }
}
struct Ext;
impl ExternalFactory for Ext {
    fn create(&self, kind: u32, _sr: f32) -> Option<ExternalModule> {
        (kind == EXTERNAL_BASE).then(|| ExternalModule { module: Box::new(Doubler), ins: vec![InDefault::Val(0.0)], outs: 1, defaults: vec![], mono: true })
    }
}

#[test]
fn hosts_can_add_engine_modules() {
    let mut b = B::new(true, 1);
    let inp = b.m(AUDIO_IN, &[]);
    b.0.modules.push(ModuleSpec { kind: EXTERNAL_BASE, voice_mode: 0, params: vec![] });
    let ext = 1;
    let out = b.m(OUT, &[(0, 1.0)]);
    b.c(inp, 0, ext, 0, 1.0);
    b.c(ext, 0, out, 0, 1.0);
    assert!(Graph::compile(&b.0, SR, None).is_err());
    let mut g = Graph::compile(&b.0, SR, Some(&Ext)).unwrap();
    let input = vec![0.25f32; 100];
    let (mut l, mut r) = (vec![0.0; 100], vec![0.0; 100]);
    g.render(&input, &input, &mut l, &mut r);
    assert!(l.iter().all(|&v| v == 0.5));
}

#[test]
fn every_kind_runs_without_nan() {
    for k in KINDS {
        let mut b = B::new(false, 2);
        let note = b.m(NOTE_IN, &[]);
        let noise = b.m(NOISE, &[(0, 0.5)]);
        let m = b.m(k.id, &[]);
        let out = b.m(OUT, &[]);
        for p in 0..k.ins.len() {
            b.c(if p == 0 { noise } else { note }, if p == 0 { 0 } else { 1 }, m, p, 0.5);
        }
        for p in 0..k.outs.len().min(2) { b.c(m, p, out, p, 1.0); }
        let mut g = Graph::compile(&b.0, SR, None).unwrap();
        g.note_on(60.0, 1.0, 1, 10);
        let (mut l, mut r) = (vec![0.0; 9_000], vec![0.0; 9_000]);
        g.render(&[], &[], &mut l, &mut r);
        g.note_off(1, 0);
        g.render(&[], &[], &mut l, &mut r);
        assert!(l.iter().chain(&r).all(|v| v.is_finite() && v.abs() < 100.0), "{}", k.name);
    }
}
