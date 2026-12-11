//! The ensemble blob: what services/melos/instruments/modular/compile.ts writes. Flat `f32`s so
//! both hosts can stage it through the upload buffers they already have (plajah-audio's
//! `pa_upload_ptr`, plajah-fx's IR slices). Integers up to 2^24 are exact in f32.
//!
//! ```text
//! header   MAGIC, VERSION, mode (0 instrument | 1 fx), voices, nModules, nCables, nBindings, nMacros
//! module   kind, voiceMode (0 auto | 1 poly | 2 mono), nParams, params…
//! cable    srcModule, srcPort, dstModule, dstPort, amount
//! binding  macro, module, param, min, max, curve (0 linear | 1 exponential | 2 stepped)
//! macros   value… (0..1)
//! ```

use crate::{MAX_BINDINGS, MAX_CABLES, MAX_MACROS, MAX_MODULES, MAX_PARAMS, MAX_VOICES};

pub const MAGIC: f32 = 7341.0;
pub const VERSION: u32 = 1;
pub const HEADER: usize = 8;

#[derive(Clone, Debug, PartialEq)]
pub struct ModuleSpec {
    pub kind: u32,
    pub voice_mode: u32,
    pub params: Vec<f32>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CableSpec {
    pub src: usize,
    pub src_port: usize,
    pub dst: usize,
    pub dst_port: usize,
    pub amount: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Binding {
    pub macro_index: usize,
    pub module: usize,
    pub param: usize,
    pub min: f32,
    pub max: f32,
    pub curve: u32,
}

impl Binding {
    pub fn value(&self, v: f32) -> f32 {
        let v = v.clamp(0.0, 1.0);
        match self.curve {
            1 if self.min > 0.0 && self.max > 0.0 => self.min * (self.max / self.min).powf(v),
            2 => (self.min + (self.max - self.min) * v).round(),
            _ => self.min + (self.max - self.min) * v,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct PatchSpec {
    pub fx: bool,
    pub voices: usize,
    pub modules: Vec<ModuleSpec>,
    pub cables: Vec<CableSpec>,
    pub bindings: Vec<Binding>,
    pub macros: Vec<f32>,
}

#[derive(Debug, PartialEq)]
pub enum DecodeError {
    Magic,
    Version(u32),
    Truncated,
    Limit(&'static str),
    Value(&'static str),
}

struct Reader<'a> {
    d: &'a [f32],
    at: usize,
}

impl Reader<'_> {
    fn f(&mut self) -> Result<f32, DecodeError> {
        let v = *self.d.get(self.at).ok_or(DecodeError::Truncated)?;
        self.at += 1;
        if v.is_finite() { Ok(v) } else { Err(DecodeError::Value("non-finite")) }
    }
    fn u(&mut self, max: usize, what: &'static str) -> Result<usize, DecodeError> {
        let v = self.f()?;
        if v < 0.0 || v.fract() != 0.0 { return Err(DecodeError::Value(what)); }
        let u = v as usize;
        if u > max { return Err(DecodeError::Limit(what)); }
        Ok(u)
    }
}

pub fn decode(d: &[f32]) -> Result<PatchSpec, DecodeError> {
    let mut r = Reader { d, at: 0 };
    if r.f()? != MAGIC { return Err(DecodeError::Magic); }
    let version = r.u(u16::MAX as usize, "version")? as u32;
    if version != VERSION { return Err(DecodeError::Version(version)); }
    let fx = r.u(1, "mode")? == 1;
    let voices = r.u(MAX_VOICES, "voices")?.max(1);
    let n_mod = r.u(MAX_MODULES, "modules")?;
    let n_cab = r.u(MAX_CABLES, "cables")?;
    let n_bind = r.u(MAX_BINDINGS, "bindings")?;
    let n_mac = r.u(MAX_MACROS, "macros")?;
    let mut modules = Vec::with_capacity(n_mod);
    for _ in 0..n_mod {
        let kind = r.u(u16::MAX as usize, "kind")? as u32;
        let voice_mode = r.u(2, "voiceMode")? as u32;
        let n = r.u(MAX_PARAMS, "params")?;
        let mut params = Vec::with_capacity(n);
        for _ in 0..n { params.push(r.f()?); }
        modules.push(ModuleSpec { kind, voice_mode, params });
    }
    let mut cables = Vec::with_capacity(n_cab);
    for _ in 0..n_cab {
        let src = r.u(MAX_MODULES, "cable src")?;
        let src_port = r.u(crate::MAX_PORTS, "cable src port")?;
        let dst = r.u(MAX_MODULES, "cable dst")?;
        let dst_port = r.u(crate::MAX_PORTS, "cable dst port")?;
        let amount = r.f()?;
        if src >= n_mod || dst >= n_mod { return Err(DecodeError::Value("cable module")); }
        cables.push(CableSpec { src, src_port, dst, dst_port, amount });
    }
    let mut bindings = Vec::with_capacity(n_bind);
    for _ in 0..n_bind {
        let macro_index = r.u(MAX_MACROS - 1, "binding macro")?;
        let module = r.u(MAX_MODULES, "binding module")?;
        let param = r.u(MAX_PARAMS, "binding param")?;
        let min = r.f()?;
        let max = r.f()?;
        let curve = r.u(2, "binding curve")? as u32;
        if module >= n_mod { return Err(DecodeError::Value("binding module")); }
        bindings.push(Binding { macro_index, module, param, min, max, curve });
    }
    let mut macros = Vec::with_capacity(n_mac);
    for _ in 0..n_mac { macros.push(r.f()?.clamp(0.0, 1.0)); }
    Ok(PatchSpec { fx, voices, modules, cables, bindings, macros })
}

/// The inverse of [`decode`] — for tests and for hosts that build graphs in Rust.
pub fn encode(p: &PatchSpec) -> Vec<f32> {
    let mut v = vec![
        MAGIC, VERSION as f32, if p.fx { 1.0 } else { 0.0 }, p.voices as f32,
        p.modules.len() as f32, p.cables.len() as f32, p.bindings.len() as f32, p.macros.len() as f32,
    ];
    for m in &p.modules {
        v.extend([m.kind as f32, m.voice_mode as f32, m.params.len() as f32]);
        v.extend(&m.params);
    }
    for c in &p.cables {
        v.extend([c.src as f32, c.src_port as f32, c.dst as f32, c.dst_port as f32, c.amount]);
    }
    for b in &p.bindings {
        v.extend([b.macro_index as f32, b.module as f32, b.param as f32, b.min, b.max, b.curve as f32]);
    }
    v.extend(&p.macros);
    v
}
