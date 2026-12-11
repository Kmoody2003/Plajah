//! Compiling a patch into one processor, and running it.
//!
//! Compile: every module becomes a node; cables become per-input source lists. A depth-first
//! walk (sources first) orders the nodes; a cable that points back up that walk is a feedback
//! cable and carries exactly Q samples of delay through a small ring. Poly-ness spreads forward
//! from the NoteIn: a node fed by a polyphonic node gets one instance per voice, unless its kind
//! is mono (Out, effects), where the voices are summed on the way in.
//!
//! Run: [`Graph::render`] cuts the host block into segments that never cross an absolute
//! multiple of Q and start wherever a note event lands. Each segment walks the nodes once.

use crate::kinds::{self, InDefault, Voicing};
use crate::modules::{self, Module};
use crate::patch::{self, Binding, DecodeError, PatchSpec};
use crate::{Buf, Ctx, MAX_MACROS, MAX_PORTS, Q};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mode {
    Instrument,
    Fx,
}

/// A module kind a host supplies (kind ≥ [`kinds::EXTERNAL_BASE`]): an engine wrapper.
pub struct ExternalModule {
    pub module: Box<dyn Module>,
    pub ins: Vec<InDefault>,
    pub outs: usize,
    pub defaults: Vec<f32>,
    /// One shared copy in an instrument (heavy engines, effects).
    pub mono: bool,
}

pub trait ExternalFactory {
    fn create(&self, kind: u32, sr: f32) -> Option<ExternalModule>;
}

#[derive(Debug, PartialEq)]
pub enum CompileError {
    Decode(DecodeError),
    UnknownKind(u32),
    Port { module: usize },
}

impl From<DecodeError> for CompileError {
    fn from(e: DecodeError) -> Self { CompileError::Decode(e) }
}

struct Src {
    node: usize,
    port: usize,
    amount: f32,
    /// Feedback cable: read from this ring instead of the node's current output.
    ring: Option<usize>,
}

struct Node {
    poly: bool,
    params: Vec<f32>,
    inst: Vec<Box<dyn Module>>,
    /// [instance][port]
    outs: Vec<Vec<Buf>>,
    /// [input port] → cables
    ins: Vec<Vec<Src>>,
    defaults: Vec<InDefault>,
    n_out: usize,
    /// Feedback rings this node writes: (output port, ring).
    rings_out: Vec<(usize, usize)>,
    is_out: bool,
}

#[derive(Clone, Copy, Default)]
struct Voice {
    active: bool,
    gate: bool,
    pitch: f32,
    velocity: f32,
    id: u32,
    age: u64,
    fresh: bool,
}

#[derive(Clone, Copy, Debug)]
struct Event {
    time: u64,
    on: bool,
    note: f32,
    velocity: f32,
    id: u32,
}

pub struct Graph {
    mode: Mode,
    sr: f32,
    nodes: Vec<Node>,
    order: Vec<usize>,
    /// [ring][source instance]
    rings: Vec<Vec<Buf>>,
    voices: Vec<Voice>,
    active: Vec<usize>,
    bindings: Vec<Binding>,
    macros: [f32; MAX_MACROS],
    events: Vec<Event>,
    time: u64,
    age: u64,
    bpm: f32,
    bend: f32,
    mod_wheel: f32,
    first: bool,
    gather: [Buf; MAX_PORTS],
}

impl Graph {
    /// Decode and compile an ensemble blob.
    pub fn from_floats(data: &[f32], sr: f32, ext: Option<&dyn ExternalFactory>) -> Result<Self, CompileError> {
        Self::compile(&patch::decode(data)?, sr, ext)
    }

    pub fn compile(spec: &PatchSpec, sr: f32, ext: Option<&dyn ExternalFactory>) -> Result<Self, CompileError> {
        let mode = if spec.fx { Mode::Fx } else { Mode::Instrument };
        let voices = if mode == Mode::Fx { 1 } else { spec.voices.max(1) };
        let n = spec.modules.len();

        // Kind info and first instances.
        struct Proto {
            ins: Vec<InDefault>,
            outs: usize,
            params: Vec<f32>,
            voicing: Voicing,
            first: Box<dyn Module>,
        }
        let mut protos: Vec<Proto> = Vec::with_capacity(n);
        for (i, m) in spec.modules.iter().enumerate() {
            let proto = if let Some(k) = kinds::kind(m.kind) {
                Proto {
                    ins: k.ins.iter().map(|(_, d)| *d).collect(),
                    outs: k.outs.len(),
                    params: k.params.iter().map(|(_, d)| *d).collect(),
                    voicing: k.voicing,
                    first: modules::create(m.kind, sr, seed(i, 0)).ok_or(CompileError::UnknownKind(m.kind))?,
                }
            } else if let Some(e) = ext.and_then(|f| f.create(m.kind, sr)) {
                Proto { ins: e.ins, outs: e.outs, params: e.defaults, voicing: if e.mono { Voicing::Mono } else { Voicing::Auto }, first: e.module }
            } else {
                return Err(CompileError::UnknownKind(m.kind));
            };
            if proto.ins.len() > MAX_PORTS || proto.outs > MAX_PORTS {
                return Err(CompileError::Port { module: i });
            }
            protos.push(proto);
        }
        for c in &spec.cables {
            if c.src_port >= protos[c.src].outs || c.dst_port >= protos[c.dst].ins.len() {
                return Err(CompileError::Port { module: c.dst });
            }
        }

        // Voicing: spread poly-ness forward from the NoteIn to a fixed point.
        let mut poly = vec![false; n];
        if mode == Mode::Instrument {
            for i in 0..n {
                poly[i] = match protos[i].voicing {
                    Voicing::Source => true,
                    Voicing::Auto => spec.modules[i].voice_mode == 1,
                    Voicing::Mono => false,
                };
            }
            loop {
                let mut changed = false;
                for c in &spec.cables {
                    let d = c.dst;
                    if poly[c.src] && !poly[d] && protos[d].voicing == Voicing::Auto && spec.modules[d].voice_mode == 0 {
                        poly[d] = true;
                        changed = true;
                    }
                }
                if !changed { break; }
            }
        }

        // Order: DFS from the sources (nodes nothing feeds), then whatever is left. Reverse
        // post-order is a topological order of the graph minus its back edges.
        let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n]; // node → cable indices out
        let mut fed = vec![false; n];
        for (ci, c) in spec.cables.iter().enumerate() {
            adj[c.src].push(ci);
            fed[c.dst] = true;
        }
        let mut color = vec![0u8; n]; // 0 white, 1 grey, 2 black
        let mut back = vec![false; spec.cables.len()];
        let mut post: Vec<usize> = Vec::with_capacity(n);
        let starts: Vec<usize> = (0..n).filter(|&i| !fed[i]).chain((0..n).filter(|&i| fed[i])).collect();
        for s in starts {
            if color[s] != 0 { continue; }
            // Iterative DFS: (node, next cable index in adj[node]).
            let mut stack: Vec<(usize, usize)> = vec![(s, 0)];
            color[s] = 1;
            while let Some(&mut (u, ref mut k)) = stack.last_mut() {
                if *k < adj[u].len() {
                    let ci = adj[u][*k];
                    *k += 1;
                    let v = spec.cables[ci].dst;
                    match color[v] {
                        0 => { color[v] = 1; stack.push((v, 0)); }
                        1 => back[ci] = true,
                        _ => {}
                    }
                } else {
                    color[u] = 2;
                    post.push(u);
                    stack.pop();
                }
            }
        }
        post.reverse();
        let order = post;

        // Nodes.
        let mut nodes: Vec<Node> = Vec::with_capacity(n);
        for (i, mut p) in protos.into_iter().enumerate() {
            let count = if poly[i] { voices } else { 1 };
            let mut params = p.params.clone();
            for (j, v) in spec.modules[i].params.iter().enumerate() {
                if j < params.len() { params[j] = *v; }
            }
            let mut inst: Vec<Box<dyn Module>> = Vec::with_capacity(count);
            inst.push(p.first);
            for v in 1..count {
                let m = if let Some(m) = modules::create(spec.modules[i].kind, sr, seed(i, v)) {
                    m
                } else {
                    ext.and_then(|f| f.create(spec.modules[i].kind, sr)).ok_or(CompileError::UnknownKind(spec.modules[i].kind))?.module
                };
                inst.push(m);
            }
            p.ins.truncate(MAX_PORTS);
            nodes.push(Node {
                poly: poly[i],
                params,
                inst,
                outs: vec![vec![[0.0; Q]; p.outs]; count],
                ins: (0..p.ins.len()).map(|_| Vec::new()).collect(),
                defaults: p.ins,
                n_out: p.outs,
                rings_out: Vec::new(),
                is_out: spec.modules[i].kind == kinds::OUT,
            });
        }
        let mut rings: Vec<Vec<Buf>> = Vec::new();
        for (ci, c) in spec.cables.iter().enumerate() {
            let ring = if back[ci] {
                let r = rings.len();
                rings.push(vec![[0.0; Q]; nodes[c.src].inst.len()]);
                nodes[c.src].rings_out.push((c.src_port, r));
                Some(r)
            } else {
                None
            };
            nodes[c.dst].ins[c.dst_port].push(Src { node: c.src, port: c.src_port, amount: c.amount, ring });
        }
        for node in nodes.iter_mut() {
            let mask = node.ins.iter().enumerate().fold(0u32, |m, (i, s)| if s.is_empty() { m } else { m | 1 << i });
            for m in node.inst.iter_mut() { m.set_connected(mask); }
        }

        let mut g = Graph {
            mode,
            sr,
            nodes,
            order,
            rings,
            voices: vec![Voice::default(); voices],
            active: Vec::with_capacity(voices),
            bindings: spec.bindings.clone(),
            macros: [0.0; MAX_MACROS],
            events: Vec::with_capacity(64),
            time: 0,
            age: 0,
            bpm: 120.0,
            bend: 0.0,
            mod_wheel: 0.0,
            first: true,
            gather: [[0.0; Q]; MAX_PORTS],
        };
        for (i, v) in spec.macros.iter().enumerate() {
            g.set_macro(i, *v);
        }
        Ok(g)
    }

    pub fn mode(&self) -> Mode { self.mode }
    pub fn sample_rate(&self) -> f32 { self.sr }
    pub fn latency(&self) -> u32 { 0 }
    pub fn active_voices(&self) -> u32 { self.voices.iter().filter(|v| v.active).count() as u32 }
    pub fn module_count(&self) -> usize { self.nodes.len() }
    pub fn is_poly(&self, module: usize) -> bool { self.nodes.get(module).is_some_and(|n| n.poly) }

    pub fn set_tempo(&mut self, bpm: f32) {
        if bpm.is_finite() && bpm > 0.0 { self.bpm = bpm; }
    }
    pub fn set_bend(&mut self, v: f32) { self.bend = v.clamp(-1.0, 1.0); }
    pub fn set_mod_wheel(&mut self, v: f32) { self.mod_wheel = v.clamp(0.0, 1.0); }

    /// Macro 0..1 → every parameter bound to it (applied at the next control boundary).
    pub fn set_macro(&mut self, i: usize, v: f32) {
        if i >= MAX_MACROS || !v.is_finite() { return; }
        self.macros[i] = v.clamp(0.0, 1.0);
        for b in &self.bindings {
            if b.macro_index == i {
                if let Some(p) = self.nodes.get_mut(b.module).and_then(|n| n.params.get_mut(b.param)) {
                    *p = b.value(v);
                }
            }
        }
    }
    pub fn macro_value(&self, i: usize) -> f32 { self.macros.get(i).copied().unwrap_or(0.0) }

    pub fn set_param(&mut self, module: usize, index: usize, v: f32) {
        if !v.is_finite() { return; }
        if let Some(p) = self.nodes.get_mut(module).and_then(|n| n.params.get_mut(index)) { *p = v; }
    }

    /// Move the transport. Pending notes keep their distance from now.
    pub fn reset_transport(&mut self, frame: u64) {
        for e in self.events.iter_mut() {
            e.time = e.time.saturating_sub(self.time) + frame;
        }
        self.time = frame;
    }
    pub fn time(&self) -> u64 { self.time }

    /// A note `offset` samples into the next render call.
    pub fn note_on(&mut self, note: f32, velocity: f32, id: u32, offset: u32) {
        self.push(Event { time: self.time + offset as u64, on: true, note, velocity: velocity.clamp(0.0, 1.0), id });
    }
    pub fn note_off(&mut self, id: u32, offset: u32) {
        self.push(Event { time: self.time + offset as u64, on: false, note: 0.0, velocity: 0.0, id });
    }
    fn push(&mut self, e: Event) {
        if self.events.len() >= 4096 { return; }
        // Stable: after everything at the same time (so on-then-off at one frame both happen).
        let at = self.events.partition_point(|x| x.time <= e.time);
        self.events.insert(at, e);
    }

    pub fn all_notes_off(&mut self, hard: bool) {
        if hard {
            self.events.clear();
            for v in 0..self.voices.len() {
                if self.voices[v].active { self.reset_voice(v); }
                self.voices[v].active = false;
            }
            for node in self.nodes.iter_mut().filter(|n| !n.poly) {
                for m in node.inst.iter_mut() { m.reset(); }
            }
            for r in self.rings.iter_mut() { for b in r.iter_mut() { b.fill(0.0); } }
        }
        for v in self.voices.iter_mut() { v.gate = false; }
    }

    fn reset_voice(&mut self, v: usize) {
        for node in self.nodes.iter_mut().filter(|n| n.poly) {
            node.inst[v].reset();
            for (_, r) in &node.rings_out { self.rings[*r][v].fill(0.0); }
        }
    }

    fn fire(&mut self, e: Event) {
        if !e.on {
            for v in self.voices.iter_mut() {
                if v.active && v.gate && v.id == e.id { v.gate = false; }
            }
            return;
        }
        self.age += 1;
        let nv = self.voices.len();
        let v = if nv == 1 {
            0
        } else if let Some(i) = self.voices.iter().position(|v| !v.active) {
            i
        } else {
            let released = (0..nv).filter(|&i| !self.voices[i].gate).min_by_key(|&i| self.voices[i].age);
            released.unwrap_or_else(|| (0..nv).min_by_key(|&i| self.voices[i].age).unwrap_or(0))
        };
        // Mono: a held voice glides into the new note (legato); a sounding tail retriggers in
        // place without a reset. Poly: a fresh or stolen voice starts clean.
        let keep = nv == 1 && self.voices[0].active;
        if !keep { self.reset_voice(v); }
        let voice = &mut self.voices[v];
        voice.pitch = e.note;
        voice.velocity = e.velocity;
        voice.id = e.id;
        voice.age = self.age;
        voice.fresh = !keep;
        voice.active = true;
        voice.gate = true;
    }

    /// Render `out_l.len()` frames. `in_l`/`in_r` are the host's audio (FX mode); pass empty
    /// slices for silence. Outputs are overwritten.
    pub fn render(&mut self, in_l: &[f32], in_r: &[f32], out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len().min(out_r.len());
        out_l[..n].fill(0.0);
        out_r[..n].fill(0.0);
        let mut done = 0;
        while done < n {
            while let Some(&e) = self.events.first() {
                if e.time > self.time { break; }
                self.events.remove(0);
                self.fire(e);
            }
            let qpos = (self.time % Q as u64) as usize;
            let mut seg = (n - done).min(Q - qpos);
            if let Some(e) = self.events.first() {
                seg = seg.min((e.time - self.time) as usize);
            }
            self.segment(done, seg, qpos, in_l, in_r, out_l, out_r);
            self.time += seg as u64;
            done += seg;
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn segment(&mut self, off: usize, n: usize, qpos: usize, in_l: &[f32], in_r: &[f32], out_l: &mut [f32], out_r: &mut [f32]) {
        let boundary = qpos == 0 || self.first;
        let mut ctx = Ctx {
            sr: self.sr,
            inv_sr: 1.0 / self.sr,
            bpm: self.bpm,
            time: self.time,
            pitch: 60.0,
            gate: 0.0,
            velocity: 0.0,
            mod_wheel: self.mod_wheel,
            bend: self.bend,
            audio: [[0.0; Q]; 4],
        };
        for (c, src) in [in_l, in_r].into_iter().enumerate() {
            if src.len() >= off + n { ctx.audio[c][..n].copy_from_slice(&src[off..off + n]); }
        }
        if in_r.len() < off + n && in_l.len() >= off + n {
            let l = ctx.audio[0];
            ctx.audio[1] = l;
        }
        self.active.clear();
        self.active.extend((0..self.voices.len()).filter(|&v| self.voices[v].active));

        for oi in 0..self.order.len() {
            let ni = self.order[oi];
            let mut inst = core::mem::take(&mut self.nodes[ni].inst);
            let mut outs = core::mem::take(&mut self.nodes[ni].outs);
            let poly = self.nodes[ni].poly;
            let count = if poly { self.active.len() } else { 1 };
            for k in 0..count {
                let v = if poly { self.active[k] } else { 0 };
                if poly {
                    let voice = &self.voices[v];
                    ctx.pitch = voice.pitch;
                    ctx.gate = if voice.gate { 1.0 } else { 0.0 };
                    ctx.velocity = voice.velocity;
                } else {
                    ctx.pitch = 60.0;
                    ctx.gate = 0.0;
                    ctx.velocity = 0.0;
                }
                let node = &self.nodes[ni];
                gather(&self.nodes, &self.rings, &self.active, node, v, n, qpos, &mut self.gather);
                if boundary || (poly && self.voices[v].fresh) {
                    inst[v].update(&ctx, &node.params);
                }
                let n_in = node.ins.len();
                let n_out = node.n_out;
                inst[v].process(&ctx, &self.gather[..n_in], &mut outs[v][..n_out], n);
                for &(port, r) in &node.rings_out {
                    self.rings[r][v][qpos..qpos + n].copy_from_slice(&outs[v][port][..n]);
                }
                if node.is_out {
                    let gain = node.params[0];
                    for i in 0..n {
                        out_l[off + i] += self.gather[0][i] * gain;
                        out_r[off + i] += self.gather[1][i] * gain;
                    }
                }
            }
            self.nodes[ni].inst = inst;
            self.nodes[ni].outs = outs;
        }

        // Retire voices whose gate is closed and whose envelopes have finished.
        for &v in &self.active {
            let voice = &mut self.voices[v];
            voice.fresh = false;
            if !voice.gate && self.nodes.iter().filter(|n| n.poly).all(|n| n.inst[v].idle()) {
                voice.active = false;
            }
        }
        self.first = false;
    }
}

#[allow(clippy::too_many_arguments)]
fn gather(nodes: &[Node], rings: &[Vec<Buf>], active: &[usize], node: &Node, v: usize, n: usize, qpos: usize, buf: &mut [Buf; MAX_PORTS]) {
    for p in 0..node.ins.len() {
        let cables = &node.ins[p];
        if cables.is_empty() {
            match node.defaults[p] {
                InDefault::Val(c) => buf[p][..n].fill(c),
                InDefault::Norm(j) => {
                    let (a, b) = buf.split_at_mut(p);
                    b[0][..n].copy_from_slice(&a[j][..n]);
                }
            }
            continue;
        }
        buf[p][..n].fill(0.0);
        for c in cables {
            let src = &nodes[c.node];
            let mut add = |s: usize| {
                let data: &[f32] = match c.ring {
                    Some(r) => &rings[r][s][qpos..qpos + n],
                    None => &src.outs[s][c.port][..n],
                };
                for i in 0..n { buf[p][i] += c.amount * data[i]; }
            };
            if !src.poly {
                add(0);
            } else if node.poly {
                add(v);
            } else {
                for &s in active { add(s); }
            }
        }
    }
}

fn seed(module: usize, voice: usize) -> u32 {
    (module as u32).wrapping_mul(131).wrapping_add((voice as u32).wrapping_mul(7919)).wrapping_add(1)
}

#[cfg(test)]
mod tests;
