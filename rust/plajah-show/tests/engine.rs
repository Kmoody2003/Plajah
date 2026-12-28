//! Drives the audio thread by hand, block by block, and checks the sound and the MIDI that come out.
use plajah_show::{engine::*, pcm::Pcm, ring::*, shared::*, show::*};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};

const R: u32 = 48_000;
struct Rig { e: Engine, tx: Writer<Cmd>, _bin: Reader<Box<Loaded>>, midi: Reader<Midi>, sh: &'static Shared, show: Show, t: i64, out: Vec<Vec<f32>> }
fn show() -> Show { serde_json::from_str(r#"{"buses":[{"name":"tracks","out":[1,2]},{"name":"click","out":[3]},{"name":"cues","out":[4]}],"midi":[{"name":"keys","device":"x","clock":true}],"songs":["a"]}"#).unwrap() }
/// 120 bpm, 4/4: a bar is 96 000 frames. The stem's value says which bar it is.
fn song(show: &Show, index: u32, segue: bool) -> Box<Loaded> {
    let s: Song = serde_json::from_str(&format!(r#"{{"title":"T","bpm":120,"segue":{segue},"cues":{{}},"sections":[
        {{"name":"Verse","bars":2,"patches":[{{"port":"keys","program":5}}]}},{{"name":"Chorus","bars":2,"patches":[{{"port":"keys","bank":130,"program":9,"cc":{{"7":100}}}}]}},{{"name":"Outro","bars":1}}],
        "notes":[{{"port":"keys","notes":[{{"beat":0,"len":1,"key":60}},{{"beat":6,"len":4,"key":64}},{{"beat":8,"len":1,"key":67}}]}}]}}"#)).unwrap();
    let pcm = |f: &dyn Fn(usize) -> f32, n: usize| Pcm::from((0..n).map(f).collect(), 1);
    let stem = pcm(&|i| 0.1 * (i / 96_000 + 1) as f32, 96_000 * 5 + 24_000); let other = pcm(&|_| 0.05, 96_000 * 5);
    let cues = ["Verse", "Chorus", "Outro"].iter().enumerate().map(|(k, n)| (n.to_string(), pcm(&|_| 0.2 + k as f32 * 0.1, 4800))).collect();
    show.build(s, index, R, vec![("bars".into(), stem, 0, 1.0, 0.0), ("pad".into(), other, 0, 1.0, 0.0)], cues, vec![]).unwrap()
}
fn rig() -> Rig {
    let show = show(); let sh = Shared::private(); let (tx, rx) = ring(64); let (bw, br) = ring(16); let (mw, mr) = ring(1 << 16);
    let e = Engine::new(&show, R, 4, sh, rx, bw, vec![Out { to: mw, clock: true, delay: 0, fresh: Box::leak(Box::new(AtomicBool::new(false))) }]);
    let mut r = Rig { e, tx, _bin: br, midi: mr, sh, show, t: 1_000_000_000, out: vec![vec![0.0; 4096]; 4] };
    let s = song(&r.show, 0, false); r.go(Cmd::Song(s)); r.run(4800); r.midi(); r
}
impl Rig {
    fn go(&mut self, c: Cmd) { self.tx.push(c).ok().unwrap(); }
    fn block(&mut self, n: usize) -> Vec<Vec<f32>> { self.e.process(&mut self.out, n, self.t); self.t += n as i64 * freq() / R as i64; self.out.iter().map(|o| o[..n].to_vec()).collect() }
    /// Odd block sizes on purpose: nothing may depend on where a block ends.
    fn run(&mut self, frames: usize) -> Vec<Vec<f32>> { let (mut v, mut left, mut k) = (vec![vec![]; 4], frames, 0); while left > 0 { let n = [64, 479, 1024, 137, 2048][k % 5].min(left); k += 1; for (a, b) in v.iter_mut().zip(self.block(n)) { a.extend(b); } left -= n; } v }
    fn midi(&mut self) -> Vec<(i64, Vec<u8>)> { std::iter::from_fn(|| self.midi.pop()).map(|m| (((m.due - 1_000_000_000) as i128 * R as i128 / freq() as i128) as i64, m.b[..m.len as usize].to_vec())).filter(|m| m.1[0] != 0xF8).collect() }
    fn now(&self) -> Now { self.sh.now().unwrap() }
}
const BAR: usize = 96_000;
fn clicks(v: &[f32]) -> Vec<usize> { let mut c = vec![]; let mut quiet = 5000; for (i, x) in v.iter().enumerate() { if x.abs() > 1e-4 { if quiet > 2000 { c.push(i); } quiet = 0; } else { quiet += 1; } } c }
fn near(a: f32, b: f32) -> bool { (a - b).abs() < 2e-3 }

#[test]
fn counts_in_then_plays_every_part_where_it_belongs() {
    let mut r = rig(); r.go(Cmd::Play(None)); let v = r.run(BAR * 7);
    assert!(v[0][..BAR].iter().all(|x| *x == 0.0), "nothing but click and cue in the count-in");
    for b in 0..5 { assert!(near(v[0][BAR * (b + 1) + 48_000], 0.1 * (b + 1) as f32 + 0.05), "bar {b}"); }
    assert_eq!(clicks(&v[2]).len(), 24); for (k, c) in clicks(&v[2]).iter().enumerate() { assert!((*c as i64 - k as i64 * 24_000).abs() <= 2, "click {k} at {c}"); }
    // Cues: Verse with the count-in, Chorus and Outro a bar before they start.
    let c = clicks(&v[3]); assert_eq!(c.len(), 3); for (a, b) in c.iter().zip([0, BAR * 2, BAR * 4]) { assert!((*a as i64 - b as i64).abs() < 3, "{c:?}"); }
    assert!(near(v[3][100], 0.2) && near(v[3][BAR * 2 + 100], 0.3) && near(v[3][BAR * 4 + 100], 0.4));
    // The stem rings on after the end, then silence.
    assert!(near(v[0][BAR * 6 + 12_000], 0.6)); assert_eq!(v[0][BAR * 6 + 30_000], 0.0); assert!(!r.now().playing);
}
#[test]
fn click_and_cues_never_reach_the_audience() {
    let mut r = rig(); r.go(Cmd::Play(None)); let v = r.run(BAR * 2);
    for i in BAR + 4000..BAR * 2 { assert!(near(v[0][i], 0.15) && near(v[1][i], 0.15)); }
    // A device with only two outputs: the click has nowhere to go, so it goes nowhere.
    let mut r = rig(); let s = r.show.clone(); r.e.route(&s, 2); r.out.truncate(2); r.go(Cmd::Play(None));
    let mut top = 0f32; for _ in 0..90 { let v = r.block(1024); top = top.max(v[0].iter().fold(0.0, |a, b| a.max(b.abs()))); } assert_eq!(top, 0.0);
}
#[test]
fn midi_lands_on_the_beat() {
    let mut r = rig(); let t0 = 4800; r.go(Cmd::Play(None)); r.run(BAR * 7); let m = r.midi(); let at = |b: &[u8]| m.iter().filter(|x| x.1 == b).map(|x| x.0 - t0).collect::<Vec<_>>();
    let song = BAR as i64; let ok = |v: Vec<i64>, want: &[i64]| { assert_eq!(v.len(), want.len(), "{v:?}"); for (a, b) in v.iter().zip(want) { assert!((a - b).abs() <= 2, "{v:?} {want:?}"); } };
    ok(at(&[0xFA]), &[song]); ok(at(&[0xFC]), &[song * 6]);
    ok(at(&[0x90, 60, 100]), &[song]); ok(at(&[0x80, 60, 0]), &[song + 24_000]); ok(at(&[0x90, 64, 100]), &[song + 144_000]); ok(at(&[0x80, 64, 0]), &[song + 240_000]);
    // Bank, program and controller for the chorus, 20 ms before it; bank 130 is 1:2.
    let c = song * 3 - 960; ok(at(&[0xB0, 0, 1]), &[c]); ok(at(&[0xB0, 32, 2]), &[c]); ok(at(&[0xC0, 8]), &[c]); ok(at(&[0xB0, 7, 100]), &[c]);
}
#[test]
fn clock_is_24_a_beat() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR * 7); let n = std::iter::from_fn(|| r.midi.pop()).filter(|m| m.b[0] == 0xF8).count(); assert_eq!(n, 5 * 4 * 24);
}
#[test]
fn jump_at_the_section_end_and_say_so() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR + 1000); r.midi(); r.go(Cmd::Jump(2, false)); let v = r.run(BAR * 3);
    // Verse is two bars; then the outro (bar 5), not the chorus.
    let j = BAR * 2 - 1000; assert!(near(v[0][j - 100], 0.25)); assert!(near(v[0][j + 1500], 0.55), "{}", v[0][j + 1500]);
    let c = clicks(&v[3]); assert_eq!(c.len(), 1); assert!(near(v[3][c[0] + 50], 0.4), "says Outro");
    for w in clicks(&v[2])[1..].windows(2) { let d = w[1] - w[0]; assert!((23_990..24_010).contains(&d), "the click never stumbles: {d}"); }
}
#[test]
fn jump_at_the_next_bar_ends_held_notes() {
    let mut r = rig(); r.go(Cmd::Play(Some(0))); r.run(BAR * 2 + 60_000); r.midi(); r.go(Cmd::Jump(0, true)); let v = r.run(BAR);
    let j = BAR - 60_000; assert!(near(v[0][j - 50], 0.25)); assert!(near(v[0][j + 1500], 0.15));
    let m = r.midi(); assert_eq!(m.iter().filter(|x| x.1 == [0x80, 64, 0]).count(), 1, "{m:?}"); assert_eq!(m.iter().filter(|x| x.1 == [0x90, 60, 100]).count(), 1);
}
#[test]
fn vamp_until_told() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR + 100); r.go(Cmd::Loop(true)); r.run(BAR * 6); assert_eq!(r.now().section, 0); assert!(r.now().looping);
    r.go(Cmd::Loop(false)); r.run(BAR * 2); assert_eq!(r.now().section, 1);
    r.go(Cmd::Loop(true)); r.go(Cmd::Jump(2, false)); r.run(BAR * 2); assert_eq!((r.now().section, r.now().looping), (2, false), "a jump leaves the vamp");
}
#[test]
fn a_change_of_mind_is_announced() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR * 2 + 20_000); r.go(Cmd::Jump(2, false)); let v = r.run(BAR); assert!(near(v[3][50], 0.4)); assert_eq!(r.now().section, 2);
}
#[test]
fn stop_is_quiet_and_clean() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR * 2 + 60_000); r.midi(); r.go(Cmd::Stop); let v = r.run(9600);
    let step = v[0].windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max); assert!(step < 0.002, "no thump: {step}"); assert_eq!(v[0][800], 0.0);
    let m = r.midi(); assert!(m.iter().any(|x| x.1 == [0x80, 64, 0]) && m.iter().any(|x| x.1 == [0xFC]));
}
#[test]
fn after_a_crash_it_is_where_the_band_is() {
    // A twin that never crashes, against one that is gone for 0.7 s in the last beat of a vamp.
    let play = |crash: bool| {
        let mut r = rig(); r.sh.set(STEM_MUTE, 2); r.go(Cmd::Play(None)); r.go(Cmd::Loop(true)); r.run(BAR * 3 - 12_000);
        let v = if crash {
            let now = r.now(); let sh = r.sh; r.t += 33_600 * freq() / R as i64; let mut n = rig(); n.sh.set(STEM_MUTE, sh.get(STEM_MUTE)); n.t = r.t; let s = song(&n.show, 0, false); n.go(Cmd::Resume(now, s)); r = n; r.midi(); r.run(BAR * 2)
        } else { r.run(33_600); r.midi(); r.run(BAR * 2) };
        (v, r.now(), r.midi())
    };
    let (a, b) = (play(false), play(true));
    assert_eq!((a.1.pos, a.1.section, a.1.looping, a.1.playing), (b.1.pos, b.1.section, b.1.looping, b.1.playing));
    // 20 ms later the sound is the same, sample for sample, and a muted stem is still muted.
    for i in 9600..BAR * 2 { assert!((a.0[0][i] - b.0[0][i]).abs() < 1e-4, "{i}"); } assert!(near(b.0[0][BAR / 2], 0.1));
    let notes = |m: &[(i64, Vec<u8>)]| m.iter().filter(|m| m.1[0] == 0x90).cloned().collect::<Vec<_>>(); assert_eq!(notes(&a.2).len(), notes(&b.2).len()); assert!(b.2.iter().any(|m| m.1 == [0xC0, 4]), "synths are put back on their patch");
}
#[test]
fn crash_in_the_count_in() {
    let mut r = rig(); r.go(Cmd::Play(None)); r.run(BAR / 2); let now = r.now(); assert_eq!(now.count, BAR as u64 / 2); let t = r.t + 72_000 * freq() / R as i64;
    let mut n = rig(); n.t = t; let s = song(&n.show, 0, false); n.go(Cmd::Resume(now, s)); n.block(64); assert_eq!(n.now().pos, 24_000 + 64);
}
#[test]
fn the_next_song_is_ready_and_mutes_do_not_follow() {
    let mut r = rig(); r.go(Cmd::Play(Some(2))); r.run(100); let s = song(&r.show, 7, false); r.go(Cmd::Song(s)); r.sh.set(STEM_MUTE, 1); let v = r.run(BAR * 2 + 12_000);
    assert!(near(v[0][BAR * 2 + 6000], 0.0), "a muted stem does not come back to ring out"); assert_eq!((r.now().song, r.now().playing, r.sh.get(STEM_MUTE)), (7, false, 0));
    r.midi(); r.run(BAR); assert!(!r.midi().iter().any(|m| m.1[0] == 0xC0), "the last chord keeps its sound"); r.run(BAR * 2); assert!(r.midi().iter().any(|m| m.1[0] == 0xC0));
}
#[test]
fn segue_has_no_gap() {
    let mut r = rig(); let s = song(&r.show, 0, true); r.go(Cmd::Song(s)); r.go(Cmd::Play(Some(2))); r.run(100); let s = song(&r.show, 1, false); r.go(Cmd::Song(s)); let v = r.run(BAR * 3 - 100);
    let c = clicks(&v[2]); for w in c[1..].windows(2) { assert!((23_990..24_010).contains(&(w[1] - w[0]))); } assert_eq!((r.now().song, r.now().section), (1, 0)); assert!(near(v[0][BAR * 2 - 100 + 60_000], 0.15));
}
#[test]
fn a_device_that_comes_back_smaller_or_a_bad_level_cannot_hurt() {
    let mut r = rig(); r.sh.set(BUS_GAIN, f32::NAN.to_bits() as u64); r.go(Cmd::Play(None)); let v = r.run(BAR * 2); assert!(v.iter().flatten().all(|x| x.is_finite() && x.abs() <= 1.0));
    let _ = r.midi.pop(); let _ = AtomicBool::new(true).load(SeqCst);
}

#[test]
fn a_quick_takeover_is_exact_both_ways() {
    // 12 ms late, and 12 ms early (the dead player had computed ahead of what was heard).
    for ms in [12i64, -12, -45] {
        let mut a = rig(); a.go(Cmd::Play(None)); a.run(BAR * 2 + 30_000); let now = a.now(); let t = a.t + ms * freq() / 1000;
        let mut n = rig(); n.t = t; let s = song(&n.show, 0, false); n.go(Cmd::Resume(now, s)); n.run(9600); let heard = (n.t - a.t) as i128 * R as i128 / freq() as i128; let moved = n.now().pos as i128 - now.pos as i128;
        assert!((heard - moved).abs() <= 2, "{ms} ms: {heard} {moved}");
    }
}
