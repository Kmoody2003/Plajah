//! The audio thread. No waiting, no allocation, no files: it walks the song's list of positions, mixes, and
//! hands MIDI to its own threads stamped with the moment it should be heard.
//!
//! Sections are the unit of the show. At each section's end it goes to whatever is asked for next: the next
//! section, the same one again (a vamp), or wherever the leader jumped to. The spoken cue names where the song
//! is really going, one bar ahead.
use crate::{ring::*, shared::*, show::*};
use std::sync::atomic::Ordering::*;

pub const CHUNK: usize = 1024;
pub enum Cmd { Play(Option<usize>), Stop, Jump(usize, bool), Stay, Loop(bool), /// This song, now (or next, while another plays).
    Song(Box<Loaded>), Next(Box<Loaded>), Resume(Now, Box<Loaded>) }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Midi { pub due: i64, pub len: u8, pub b: [u8; 3] }
pub struct Out { pub to: Writer<Midi>, pub clock: bool, pub delay: i64, pub fresh: &'static std::sync::atomic::AtomicBool }
struct Tail { pos: u64, left: u64, old: bool }
struct Count { left: u64, step: u64, num: u32, den: u32 }

pub struct Engine {
    rate: u32, sh: &'static Shared, cmds: Reader<Cmd>, trash: Writer<Box<Loaded>>, midi: Vec<Out>, outs: Vec<(usize, usize, bool, f32)>,
    cur: Option<Box<Loaded>>, next: Option<Box<Loaded>>, old: Option<Box<Loaded>>,
    playing: bool, looping: bool, pos: u64, sec: usize, ev: usize, count: Option<Count>, queued: Option<usize>, quick: Option<u64>,
    said: Option<usize>, patched: bool, quiet: bool, tail: Option<Tail>, fade_in: u32, fade: u32, later: u64, old_gain: [f32; STEMS], click_bus: Option<usize>, cue_bus: Option<usize>, cue: Option<(usize, u64)>,
    tick: (f32, f32, f32), bus: Vec<[Vec<f32>; 2]>, bus_gain: [f32; BUSES], stem_gain: [f32; STEMS], peak: [f32; BUSES], smooth: f32, fall: f32,
    held: Vec<[u128; 16]>, sent: Vec<[u32; 16]>, serial: u32, now: i64, expect: i64, resumed: bool,
}

impl Engine {
    /// `channels` is how many the device has; a bus that would land beyond them stays silent.
    pub fn new(show: &Show, rate: u32, channels: usize, sh: &'static Shared, cmds: Reader<Cmd>, trash: Writer<Box<Loaded>>, midi: Vec<Out>) -> Self {
        if sh.get(INIT) == 0 { for (i, b) in show.buses.iter().enumerate() { sh.set(BUS_GAIN + i, 1f32.to_bits() as u64); let _ = b; } sh.set(INIT, 1); }
        let ports = midi.len();
        let mut e = Self {
            rate, sh, cmds, trash, midi, outs: vec![], cur: None, next: None, old: None, playing: false, looping: false, pos: 0, sec: 0, ev: 0, count: None, queued: None, quick: None,
            said: None, patched: false, quiet: false, tail: None, fade_in: 0, fade: 1, later: 0, old_gain: [0.0; STEMS], click_bus: show.buses.iter().position(|b| b.name == "click"), cue_bus: show.buses.iter().position(|b| b.name == "cues"), cue: None, tick: (0.0, 0.0, 0.0), bus: show.buses.iter().map(|_| [vec![0.0; CHUNK], vec![0.0; CHUNK]]).collect(),
            bus_gain: [0.0; BUSES], stem_gain: [1.0; STEMS], peak: [0.0; BUSES], smooth: 1.0 - (-1.0 / (0.008 * rate as f32)).exp(), fall: (-1.0 / (0.3 * rate as f32)).exp(),
            held: vec![[0; 16]; ports], sent: vec![[0; 16]; ports], serial: 0, now: 0, expect: 0, resumed: false,
        };
        e.route(show, channels); e
    }
    pub fn empty(&self) -> bool { self.cur.is_none() }
    /// After a device came back it may have fewer outputs. Click never moves to an output the audience hears.
    pub fn route(&mut self, show: &Show, channels: usize) {
        self.outs = show.buses.iter().map(|b| { let l = b.out[0] - 1; let r = b.out.get(1).map_or(l, |r| r - 1); if l.max(r) < channels { (l, r, b.out.len() == 1, db(b.gain_db)) } else { (usize::MAX, usize::MAX, true, 0.0) } }).collect();
    }
    pub fn rate(&self) -> u32 { self.rate }

    /// Fill `n` frames of each output. `play` is when the first one will be heard.
    pub fn process(&mut self, out: &mut [Vec<f32>], n: usize, play: i64) {
        self.now = play;
        while let Some(c) = self.cmds.pop() { self.take(c); }
        let mut wait = 0;
        if self.resumed && self.playing {
            // Taking over from a player that died: exactly where it would have been. What it had already
            // computed but nobody heard is waited out, so nothing is played twice.
            self.resumed = false; let d = play - self.expect; let f = (d.unsigned_abs() as u128 * self.rate as u128 / freq() as u128) as u64;
            if d > 0 { self.sh.at(SKIPS).fetch_add(1, Relaxed); self.sh.at(SKIPPED_MS).fetch_add(f * 1000 / self.rate as u64, Relaxed); self.skip(f); self.expect = play; } else { wait = f.min(self.rate as u64 / 2); self.fade_from(self.rate / 200); }
        }
        // The band did not stop because the computer did. Carry on where they are now.
        if self.playing && self.expect != 0 {
            let late = play - self.expect;
            if late > freq() / 25 { let f = (late as i128 * self.rate as i128 / freq() as i128) as u64; self.sh.at(SKIPS).fetch_add(1, Relaxed); self.sh.at(SKIPPED_MS).fetch_add(f * 1000 / self.rate as u64, Relaxed); self.now = play; self.skip(f); }
        }
        for p in 0..self.midi.len() { if self.midi[p].fresh.swap(false, AcqRel) { self.sent[p] = [0; 16]; self.now = play; self.patch(self.sec, Some(p)); } }
        for o in out.iter_mut() { o[..n].fill(0.0); }
        if wait >= n as u64 { self.resumed = true; return; }
        let mut i = wait as usize; if i > 0 { self.expect = play + self.q(wait); }
        while i < n { let m = (n - i).min(CHUNK); self.chunk(out, i, m, play + self.q(i as u64)); i += m; }
        self.expect = play + self.q(n as u64);
        self.publish();
    }
    fn q(&self, frames: u64) -> i64 { (frames as i128 * freq() as i128 / self.rate as i128) as i64 }

    fn publish(&self) {
        let (song, sec) = (self.cur.as_ref().map_or(0, |c| c.index), self.sec as u32);
        self.sh.put(&Now { song, pos: self.pos, count: self.count.as_ref().map_or(0, |c| c.left), section: sec, queued: self.queued.map(|q| q as u32), quick: self.quick.unwrap_or(0), playing: self.playing, looping: self.looping, rate: self.rate, qpc: self.expect });
        for b in 0..self.bus.len() { self.sh.at(PEAK + b).store(self.peak[b].to_bits() as u64, Relaxed); }
        self.sh.at(BLOCKS).fetch_add(1, Relaxed);
    }

    fn take(&mut self, c: Cmd) {
        match c {
            Cmd::Play(s) => if !self.playing && self.cur.is_some() { self.start(s.unwrap_or(0), true); },
            Cmd::Stop => if self.playing { self.halt(true); },
            Cmd::Jump(t, quick) => if let Some(c) = &self.cur { if t < c.sections.len() {
                if !self.playing || self.count.is_some() { self.arm(t); return; }
                self.queued = Some(t); self.patched = false;
                self.quick = if quick { c.lines.get(c.lines.partition_point(|&l| l <= self.pos)).copied() } else { None };
            } },
            Cmd::Stay => { self.queued = None; self.quick = None; self.patched = false; }
            Cmd::Loop(on) => { self.looping = on; self.patched = false; }
            Cmd::Next(s) => { let o = self.next.replace(s); self.bin(o); }
            Cmd::Song(s) => if self.playing { let o = self.next.replace(s); self.bin(o); } else {
                // The same song as the one already waiting is a reload; anything else is a change of song.
                self.leave(s); let o = self.next.take(); self.bin(o); self.arm(0);
            },
            Cmd::Resume(n, s) => {
                self.cur = Some(s); self.fresh_song_keeping_mutes(); let c = self.cur.as_ref().unwrap(); let k = |x: u64| if n.rate == self.rate || n.rate == 0 { x } else { (x as u128 * self.rate as u128 / n.rate as u128) as u64 };
                self.sec = (n.section as usize).min(c.sections.len() - 1); let (a, z) = (c.sections[self.sec].start, c.sections[self.sec].end); self.pos = k(n.pos).clamp(a, z - 1);
                self.queued = n.queued.map(|q| q as usize).filter(|&q| q < c.sections.len()); self.quick = Some(k(n.quick)).filter(|&q| self.queued.is_some() && q > self.pos && q <= z); self.looping = n.looping; self.playing = n.playing;
                if n.playing && n.count > 0 { let (num, den, step) = c.count[self.sec]; self.count = Some(Count { left: k(n.count), step, num, den }); }
                self.expect = n.qpc; self.seek(); self.fade_in = 0; self.resumed = true;
            }
        }
    }
    fn bin(&mut self, s: Option<Box<Loaded>>) { if let Some(s) = s { if let Err(s) = self.trash.push(s) { std::mem::forget(s); } } }
    fn fresh_song(&mut self) { self.sh.set(STEM_MUTE, 0); self.fresh_song_keeping_mutes(); }
    fn fresh_song_keeping_mutes(&mut self) { self.serial += 1; self.cue = None; self.queued = None; self.quick = None; self.looping = false; if let Some(c) = &self.cur { let m = self.sh.get(STEM_MUTE); for (i, s) in c.stems.iter().enumerate() { self.stem_gain[i] = if m >> i & 1 == 1 { 0.0 } else { s.gain }; } } }

    /// Stopped (or counting in): this is where it will start.
    fn arm(&mut self, t: usize) {
        if self.playing { self.start(t, true); return; }
        self.later = 0; self.sec = t; self.pos = self.cur.as_ref().unwrap().sections[t].start; self.seek(); self.patch(t, None);
    }
    fn seek(&mut self) { let p = self.pos; self.ev = self.cur.as_ref().unwrap().events.partition_point(|e| e.at < p); self.said = None; self.patched = false; }
    fn start(&mut self, t: usize, count: bool) {
        let c = self.cur.as_ref().unwrap(); let t = t.min(c.sections.len() - 1); let (num, den, step) = c.count[t]; let left = num as u64 * step * c.count_bars as u64;
        self.sec = t; self.pos = c.sections[t].start; self.playing = true; self.later = 0; self.queued = None; self.quick = None; self.expect = 0; self.tail = None; self.fade_in = 0;
        self.count = (count && left > 0).then_some(Count { left, step, num, den }); self.seek(); self.patch(t, None);
        if self.count.is_some() { self.say(t); } else { self.begin(); }
    }
    /// The song itself starts now: tell whoever follows the clock.
    fn begin(&mut self) {
        self.said = None;
        let beats = (self.cur.as_ref().unwrap().meta.bars[self.cur.as_ref().unwrap().sections[self.sec].bar].beat * 4.0).round() as u32 & 0x3FFF;
        for p in 0..self.midi.len() { if self.midi[p].clock { if beats == 0 { self.send(p, 1, [0xFA, 0, 0]); } else { self.send(p, 3, [0xF2, beats as u8 & 127, (beats >> 7) as u8]); self.send(p, 1, [0xFB, 0, 0]); } } }
    }
    fn halt(&mut self, cut: bool) {
        self.hush(); for p in 0..self.midi.len() { if self.midi[p].clock { self.send(p, 1, [0xFC, 0, 0]); } }
        if cut { if self.count.is_none() { self.tail = Some(Tail { pos: self.pos, left: self.xf(), old: false }); } self.cue = None; }
        self.playing = false; self.count = None; self.queued = None; self.quick = None; self.looping = false; self.expect = 0; self.resumed = false;
        self.sec = 0; self.pos = 0; self.seek();
    }
    fn fade_from(&mut self, n: u32) { self.fade_in = n; self.fade = n; }
    /// The song leaves, but what still rings of it plays out as it was, mutes and all.
    fn leave(&mut self, new: Box<Loaded>) {
        let was = self.cur.replace(new);
        match &mut self.tail { Some(t) if !t.old => { t.old = true; self.old_gain = self.stem_gain; let o = std::mem::replace(&mut self.old, was); self.bin(o); } _ => self.bin(was) }
        self.fresh_song();
    }
    fn xf(&self) -> u64 { self.rate as u64 * 15 / 1000 }

    // ---- MIDI
    fn send(&mut self, p: usize, len: u8, b: [u8; 3]) { if self.quiet { return; } let o = &mut self.midi[p]; if o.to.push(Midi { due: self.now + o.delay, len, b }).is_err() { self.sh.at(MIDI_LOST).fetch_add(1, Relaxed); } }
    /// End every note we started, and only those.
    fn hush(&mut self) {
        for p in 0..self.held.len() { for ch in 0..16 { while self.held[p][ch] != 0 { let k = self.held[p][ch].trailing_zeros() as u8; self.held[p][ch] &= self.held[p][ch] - 1; self.send(p, 3, [0x80 | ch as u8, k, 0]); } } }
    }
    /// Put each synth on the patch it has in section `t`. Those already on it are left alone.
    fn patch(&mut self, t: usize, only: Option<usize>) {
        let Some(c) = self.cur.take() else { return };
        if !self.quiet { for &(p, ch, k) in &c.sections[t].patches { let (p, ch) = (p as usize, ch as usize); let id = self.serial << 16 | (k as u32 + 1); if only.is_some_and(|o| o != p) || self.sent[p][ch] == id { continue; } self.sent[p][ch] = id; for &m in &c.patches[k as usize] { self.send(p, if m[0] & 0xF0 == 0xC0 { 2 } else { 3 }, m); } } }
        self.cur = Some(c);
    }

    // ---- where the song goes
    fn target(&self) -> Option<usize> { self.queued.or(self.looping.then_some(self.sec)).or_else(|| (self.sec + 1 < self.cur.as_ref().unwrap().sections.len()).then_some(self.sec + 1)) }
    fn boundary(&self) -> u64 { let e = self.cur.as_ref().unwrap().sections[self.sec].end; self.quick.map_or(e, |q| q.min(e)) }
    fn turn(&mut self) {
        let Some(t) = self.target() else { self.finish(); return }; let c = self.cur.as_ref().unwrap(); let to = c.sections[t].start;
        if t != self.sec { self.looping = false; }
        self.queued = None; self.quick = None; self.said = None; self.patched = false; self.sec = t;
        if to != self.pos { if !self.quiet { self.tail = Some(Tail { pos: self.pos, left: self.xf(), old: false }); self.fade_from(self.rate / 1000); } self.pos = to; self.hush(); self.seek(); }
        self.patch(t, None);
    }
    fn finish(&mut self) {
        let c = self.cur.as_ref().unwrap(); let (ring, segue) = (c.ring.saturating_sub(self.pos), c.segue);
        let pos = self.pos; let go = segue && self.next.is_some(); self.halt(false);
        if !self.quiet && ring > 0 { self.tail = Some(Tail { pos, left: ring, old: false }); }
        if let Some(n) = self.next.take() { self.leave(n); if go { let t = self.tail.take(); self.start(0, false); self.tail = t; } else {
            // The keys player may still be holding the last chord: the next song's sounds wait a little.
            self.later = self.rate as u64 * 4;
        } }
    }
    fn say(&mut self, t: usize) { self.said = Some(t); if let Some(k) = self.cur.as_ref().unwrap().sections[t].cue { self.cue = Some((k, 0)); } }

    /// Move on without a sound, through whatever turns the song would have taken.
    fn skip(&mut self, mut n: u64) {
        self.hush(); self.quiet = true; self.tail = None; self.cue = None;
        while n > 0 && self.playing {
            if let Some(c) = &mut self.count { let d = n.min(c.left); c.left -= d; n -= d; if c.left == 0 { self.count = None; self.quiet = false; self.begin(); self.quiet = true; } continue; }
            let b = self.boundary(); let d = n.min(b - self.pos); self.pos += d; n -= d; if self.pos >= b { self.turn(); }
        }
        self.quiet = false; self.fade_from(self.rate / 200);
        if !self.playing { for p in 0..self.midi.len() { if self.midi[p].clock { self.send(p, 1, [0xFC, 0, 0]); } } }
        if self.cur.is_some() { let p = self.pos; self.ev = self.cur.as_ref().unwrap().events.partition_point(|e| e.at < p); self.patch(self.sec, None); }
    }

    /// Everything that is due exactly here. Returns how far it is to the next such place.
    fn due(&mut self) -> u64 {
        for _ in 0..64 {
            if !self.playing { return u64::MAX; }
            if let Some(c) = &self.count {
                if c.left == 0 { self.count = None; self.begin(); continue; }
                if c.left % c.step == 0 { let k = (c.left / c.step) as u32; let a = if k % c.num == 0 { 2 } else if c.den == 8 && c.num % 3 == 0 && c.num > 3 && k % 3 != 0 { 0 } else { 1 }; let r = c.step; self.click(a); return r; }
                return c.left % c.step;
            }
            let b = self.boundary(); if self.pos >= b { self.turn(); continue; }
            let mut near = b - self.pos;
            loop {
                let Some(&e) = self.cur.as_ref().unwrap().events.get(self.ev) else { break };
                if e.at > self.pos { near = near.min(e.at - self.pos); break; }
                self.ev += 1;
                match e.what {
                    What::Click(a) => if self.cur.as_ref().unwrap().click { self.click(a) },
                    What::Clock => for p in 0..self.midi.len() { if self.midi[p].clock { self.send(p, 1, [0xF8, 0, 0]); } },
                    What::On { port, ch, key, vel } => { self.held[port as usize][ch as usize] |= 1 << key; self.send(port as usize, 3, [0x90 | ch, key, vel]); }
                    What::Off { port, ch, key } => { let h = &mut self.held[port as usize][ch as usize]; if *h >> key & 1 == 1 { *h &= !(1 << key); self.send(port as usize, 3, [0x80 | ch, key, 0]); } }
                }
            }
            if let Some(t) = self.target() {
                // Patches a moment early, so a synth is ready for its first note.
                let early = b.saturating_sub(self.rate as u64 / 50); if self.pos < early { near = near.min(early - self.pos); } else if !self.patched { self.patched = true; self.patch(t, None); }
                // The name of what comes next, a bar ahead. If the leader changes their mind, the new name.
                let l = &self.cur.as_ref().unwrap().lines; let bar = l[l.partition_point(|&x| x < b).max(1) - 1];
                if self.pos < bar { near = near.min(bar - self.pos); } else if self.said != Some(t) { self.say(t); }
            }
            return near.max(1);
        }
        u64::MAX
    }
    fn click(&mut self, accent: u8) { let f = [880.0, 1320.0, 1980.0][accent as usize]; self.tick = (0.0, f / self.rate as f32 * std::f32::consts::TAU, [0.22, 0.4, 0.6][accent as usize]); }

    fn chunk(&mut self, out: &mut [Vec<f32>], at: usize, n: usize, play: i64) {
        for b in &mut self.bus { b[0][..n].fill(0.0); b[1][..n].fill(0.0); }
        let mut i = 0;
        while i < n {
            self.now = play + self.q(i as u64);
            let k = self.due().min((n - i) as u64) as usize; self.render(i, k); i += k;
            if self.playing { match &mut self.count { Some(c) => c.left -= k as u64, None => self.pos += k as u64 } }
        }
        if self.later > 0 { self.later = self.later.saturating_sub(n as u64); if self.later == 0 { self.patch(self.sec, None); } }
        let mute = self.sh.at(BUS_MUTE).load(Relaxed);
        for b in 0..self.bus.len() {
            let (l, r, mono, trim) = self.outs[b]; let want = if mute >> b & 1 == 1 { 0.0 } else { self.sh.gain(b) }; let want = if want.is_finite() { want.clamp(0.0, 4.0) } else { 0.0 } * trim;
            let (mut g, mut pk) = (self.bus_gain[b], self.peak[b]);
            for i in 0..n {
                g += (want - g) * self.smooth; let (mut x, mut y) = (self.bus[b][0][i] * g, self.bus[b][1][i] * g); if mono { x = (x + y) * 0.5; y = x; }
                pk = (pk * self.fall).max(x.abs()).max(y.abs());
                if l != usize::MAX { out[l][at + i] += x; if r != l { out[r][at + i] += y; } }
            }
            self.bus_gain[b] = g; self.peak[b] = if pk.is_finite() { pk } else { 0.0 };
        }
        for o in out.iter_mut() { for x in &mut o[at..at + n] { *x = if x.is_finite() { x.clamp(-1.0, 1.0) } else { 0.0 }; } }
    }

    fn render(&mut self, from: usize, n: usize) {
        let mute = self.sh.at(STEM_MUTE).load(Relaxed); let fade = self.fade.max(1) as f32;
        if self.playing && self.count.is_none() { if let Some(c) = &self.cur {
            for (k, s) in c.stems.iter().enumerate() {
                let want = if mute >> k & 1 == 1 { 0.0 } else { s.gain }; let mut g = self.stem_gain[k]; let [bl, br] = &mut self.bus[s.bus];
                for i in 0..n {
                    g += (want - g) * self.smooth; let p = self.pos as i64 + i as i64 - s.at; if p < 0 || p as u64 >= s.pcm.frames { continue; }
                    let (l, r) = s.pcm.at(p as u64); let f = if (i as u32) < self.fade_in { g * (1.0 - (self.fade_in - i as u32) as f32 / fade) } else { g };
                    bl[from + i] += l * f; br[from + i] += r * f;
                }
                self.stem_gain[k] = g;
            }
        } self.fade_in = self.fade_in.saturating_sub(n as u32); }
        // What was sounding before a jump or a stop, on its way out.
        if let Some(t) = &mut self.tail {
            let xf = self.rate as u64 * 15 / 1000; let m = (n as u64).min(t.left);
            if let Some(c) = if t.old { &self.old } else { &self.cur } { for (k, s) in c.stems.iter().enumerate() { let g = if t.old { self.old_gain[k] } else { self.stem_gain[k] }; let [bl, br] = &mut self.bus[s.bus]; for i in 0..m { let p = (t.pos + i) as i64 - s.at; if p < 0 || p as u64 >= s.pcm.frames { continue; } let (l, r) = s.pcm.at(p as u64); let f = g * ((t.left - i) as f32 / xf as f32).min(1.0); bl[from + i as usize] += l * f; br[from + i as usize] += r * f; } } }
            t.pos += m; t.left -= m; if t.left == 0 { self.tail = None; let o = self.old.take(); self.bin(o); }
        }
        if let Some(b) = self.click_bus { let (t, step, amp) = self.tick; if amp > 0.0 {
            let ms = self.rate as f32 / 1000.0; let mut ph = t; let [bl, br] = &mut self.bus[b];
            for i in 0..n { let age = ph / step / ms; if age > 45.0 { self.tick.2 = 0.0; break; } let v = ph.sin() * amp * (-age / 9.0).exp(); bl[from + i] += v; br[from + i] += v; ph += step; }
            self.tick.0 = ph;
        } }
        if let (Some(b), Some((k, at))) = (self.cue_bus, self.cue) { if let Some(c) = &self.cur {
            let p = &c.cues[k]; let m = (n as u64).min(p.frames - at); let [bl, br] = &mut self.bus[b];
            for i in 0..m { let (l, r) = p.at(at + i); bl[from + i as usize] += l; br[from + i as usize] += r; }
            self.cue = (at + m < p.frames).then_some((k, at + m));
        } }
    }
}
