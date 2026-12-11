// Chora Modular as a Pressing device (kind 60, docs/chora-modular-spec.md): an FX-mode ensemble
// on a track insert, a send return or the master, live (pressing.worklet.js) and offline
// (PressingChain) through the same code.
//
// The ensemble blob arrives through the IR upload path (ir_begin / ir_write on channel 0 /
// ir_end), so the host needs no new exports. Parameters: 0 = ensemble (read by the TS host to
// pick the blob), 1 = mix, 2 = output dB, 3..=10 = the ensemble's front-panel macros 1–8, and
// from PARAM_BASE on, single module parameters (module * 64 + param) so canvas edits that keep
// the wiring never recompile the graph.
//
// Inside an ensemble every Pressing device is also a module: kind 200 + its Pressing kind
// (stereo in, stereo out, the device's own parameters). That is how the amp rig, and the amp/cab
// block when it lands, become patchable.

use crate::devices::Device;
use crate::MAX_BLOCK;
use plajah_modular::kinds::{InDefault, EXTERNAL_BASE};
use plajah_modular::modules::Module;
use plajah_modular::{Buf, Ctx, ExternalFactory, ExternalModule, Graph};

pub const MODULAR_PARAMS: usize = 11;
/// `fx_set_param` index of module m's parameter p: PARAM_BASE + m * MAX_PARAMS + p.
pub const PARAM_BASE: usize = 16;
const MACROS: usize = 8;

pub struct ModularFx {
    sr: f64,
    graph: Option<Graph>,
    staging: Vec<f32>,
    mix: f32,
    gain: f32,
    macros: [f32; MACROS],
    bpm: f32,
    dry_l: Vec<f32>,
    dry_r: Vec<f32>,
}

impl ModularFx {
    pub fn new(sr: f64) -> Self {
        Self {
            sr,
            graph: None,
            staging: Vec::new(),
            mix: 1.0,
            gain: 1.0,
            macros: [0.5; MACROS],
            bpm: 120.0,
            dry_l: vec![0.0; MAX_BLOCK],
            dry_r: vec![0.0; MAX_BLOCK],
        }
    }

    /// Compile an ensemble blob directly (Rust hosts and tests).
    pub fn load(&mut self, blob: &[f32]) -> bool {
        match Graph::from_floats(blob, self.sr as f32, Some(&PressingModules)) {
            Ok(mut g) => {
                g.set_tempo(self.bpm);
                for (i, v) in self.macros.iter().enumerate() {
                    g.set_macro(i, *v);
                }
                self.graph = Some(g);
                true
            }
            Err(_) => false,
        }
    }
}

impl Device for ModularFx {
    fn set_param(&mut self, i: usize, v: f64) {
        let v = v as f32;
        if !v.is_finite() { return; }
        match i {
            1 => self.mix = v.clamp(0.0, 1.0),
            2 => self.gain = 10f32.powf(v.clamp(-60.0, 24.0) / 20.0),
            3..=10 => {
                self.macros[i - 3] = v.clamp(0.0, 1.0);
                if let Some(g) = self.graph.as_mut() { g.set_macro(i - 3, v); }
            }
            // A module parameter of the loaded ensemble (the patch canvas): no recompile.
            PARAM_BASE.. => {
                let k = i - PARAM_BASE;
                if let Some(g) = self.graph.as_mut() { g.set_param(k / plajah_modular::MAX_PARAMS, k % plajah_modular::MAX_PARAMS, v); }
            }
            _ => {}
        }
    }

    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len().min(r.len()).min(MAX_BLOCK);
        let Some(g) = self.graph.as_mut() else { return };
        self.dry_l[..n].copy_from_slice(&l[..n]);
        self.dry_r[..n].copy_from_slice(&r[..n]);
        g.render(&self.dry_l[..n], &self.dry_r[..n], &mut l[..n], &mut r[..n]);
        let (wet, dry) = (self.mix * self.gain, (1.0 - self.mix) * self.gain);
        for i in 0..n {
            l[i] = l[i] * wet + self.dry_l[i] * dry;
            r[i] = r[i] * wet + self.dry_r[i] * dry;
        }
    }

    fn set_tempo(&mut self, bpm: f64) {
        self.bpm = bpm as f32;
        if let Some(g) = self.graph.as_mut() { g.set_tempo(self.bpm); }
    }

    fn ir_begin(&mut self, frames: usize, _channels: usize) {
        self.staging.clear();
        self.staging.resize(frames.min(1 << 20), 0.0);
    }
    fn ir_write(&mut self, ch: usize, offset: usize, data: &[f32]) {
        if ch != 0 || offset >= self.staging.len() { return; }
        let n = data.len().min(self.staging.len() - offset);
        self.staging[offset..offset + n].copy_from_slice(&data[..n]);
    }
    fn ir_end(&mut self) {
        let blob = core::mem::take(&mut self.staging);
        self.load(&blob);
    }
}

/// Pressing devices as ensemble modules (kind 200 + Pressing kind).
pub struct PressingModules;

impl ExternalFactory for PressingModules {
    fn create(&self, kind: u32, sr: f32) -> Option<ExternalModule> {
        let fx_kind = kind.checked_sub(EXTERNAL_BASE)?;
        if fx_kind == 60 { return None; } // no ensembles inside ensembles (yet)
        let count = crate::KINDS.iter().find(|k| k.0 == fx_kind)?.2 as usize;
        let dev = crate::create(fx_kind, sr as f64)?;
        Some(ExternalModule {
            module: Box::new(DeviceModule { dev, last: vec![f32::NAN; count] }),
            ins: vec![InDefault::Val(0.0), InDefault::Norm(0)],
            outs: 2,
            defaults: vec![0.0; count],
            mono: true,
        })
    }
}

struct DeviceModule {
    dev: Box<dyn Device>,
    last: Vec<f32>,
}

impl Module for DeviceModule {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        self.dev.set_tempo(x.bpm as f64);
        for (i, v) in p.iter().enumerate().take(self.last.len()) {
            if self.last[i] != *v {
                self.last[i] = *v;
                self.dev.set_param(i, *v as f64);
            }
        }
    }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let (l, r) = o.split_at_mut(1);
        l[0][..n].copy_from_slice(&ins[0][..n]);
        r[0][..n].copy_from_slice(&ins[1][..n]);
        self.dev.process(&mut l[0][..n], &mut r[0][..n]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use plajah_modular::kinds::*;
    use plajah_modular::patch::{encode, CableSpec, ModuleSpec, PatchSpec};

    fn m(kind: u32) -> ModuleSpec {
        ModuleSpec { kind, voice_mode: 0, params: plajah_modular::kinds::kind(kind).map(|k| k.params.iter().map(|p| p.1).collect()).unwrap_or_default() }
    }
    fn c(src: usize, sp: usize, dst: usize, dp: usize) -> CableSpec { CableSpec { src, src_port: sp, dst, dst_port: dp, amount: 1.0 } }

    /// audio in → Pressing saturator (kind 207) → delay → out
    fn blob() -> Vec<f32> {
        let mut sat = ModuleSpec { kind: EXTERNAL_BASE + 7, voice_mode: 0, params: vec![] };
        // saturator: drive, warmth, mix, output dB, curve (devices.ts order).
        sat.params = vec![0.9, 0.15, 1.0, 0.0, 1.0];
        encode(&PatchSpec {
            fx: true,
            voices: 1,
            modules: vec![m(AUDIO_IN), sat, m(DELAY), m(OUT)],
            cables: vec![c(0, 0, 1, 0), c(0, 1, 1, 1), c(1, 0, 2, 0), c(1, 1, 2, 1), c(2, 0, 3, 0), c(2, 1, 3, 1)],
            bindings: vec![],
            macros: vec![],
        })
    }

    fn run(block: usize) -> Vec<f32> {
        let mut d = ModularFx::new(48000.0);
        let b = blob();
        // Through the IR upload path, in slices, as the worklet does it.
        d.ir_begin(b.len(), 1);
        for (k, chunk) in b.chunks(7).enumerate() { d.ir_write(0, k * 7, chunk); }
        d.ir_end();
        assert!(d.graph.is_some());
        let total = 20_000;
        let mut out = Vec::with_capacity(total);
        let mut t = 0usize;
        while t < total {
            let n = block.min(total - t);
            let mut l: Vec<f32> = (t..t + n).map(|i| (i as f32 * 0.02).sin() * 0.5).collect();
            let mut r = l.clone();
            d.process(&mut l, &mut r);
            out.extend_from_slice(&l);
            t += n;
        }
        out
    }

    #[test]
    fn modular_fx_matches_across_block_sizes_and_changes_the_sound() {
        let a = run(128);
        let b = run(1024);
        assert_eq!(a, b);
        let dry: Vec<f32> = (0..a.len()).map(|i| (i as f32 * 0.02).sin() * 0.5).collect();
        let diff: f32 = a.iter().zip(&dry).map(|(x, y)| (x - y).abs()).sum::<f32>() / a.len() as f32;
        assert!(diff > 0.01, "the ensemble should change the signal ({diff})");
    }

    #[test]
    fn module_params_reach_the_graph_without_a_reload() {
        let echo_after = |mix: f32| {
            let mut d = ModularFx::new(48000.0);
            assert!(d.load(&blob()));
            d.set_param(1, 1.0);
            let addr = |p: usize| PARAM_BASE + 2 * plajah_modular::MAX_PARAMS + p; // module 2 = delay
            d.set_param(addr(0), 10.0); // 10 ms
            d.set_param(addr(3), mix as f64);
            let mut l = vec![0.0f32; 4096];
            let mut r = vec![0.0f32; 4096];
            l[0] = 0.5;
            r[0] = 0.5;
            d.process(&mut l, &mut r);
            l[400..].iter().fold(0.0f32, |m, v| m.max(v.abs()))
        };
        // The saturator ahead of the delay rings a little on its own; the echo is far above that.
        let (wet, dry) = (echo_after(0.6), echo_after(0.0));
        assert!(wet > 0.05 && wet > dry * 10.0, "wet {wet} dry {dry}");
    }

    #[test]
    fn no_ensemble_passes_audio_through() {
        let mut d = ModularFx::new(48000.0);
        let mut l = vec![0.3f32; 64];
        let mut r = vec![-0.3f32; 64];
        d.process(&mut l, &mut r);
        assert!(l.iter().all(|&v| v == 0.3) && r.iter().all(|&v| v == -0.3));
    }
}
