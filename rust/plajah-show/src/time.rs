//! Beats, bars and seconds. The same maths as services/melos/beats/tempoMap.ts, so a song lands on the same
//! sample here as it does in Chora: `bpm` holds from beat 0, tempo points step or glide, meter changes by bar.
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub struct TempoPoint { pub beat: f64, pub bpm: f64, #[serde(default)] pub ramp: bool }
#[derive(Clone, Debug, Deserialize)]
pub struct MeterChange { pub bar: f64, pub num: f64, pub den: f64 }

struct Seg { beat: f64, sec: f64, a: f64, b: f64, len: f64 }
pub struct Tempo(Vec<Seg>);

/// Seconds to go `x` beats into a stretch whose tempo runs a -> b over `len` beats.
fn secs(a: f64, b: f64, len: f64, x: f64) -> f64 {
    if a == b || !len.is_finite() || len <= 0.0 { return x * 60.0 / a; }
    let k = (b - a) / len;
    60.0 / k * ((a + k * x) / a).ln()
}
fn clamp(b: f64) -> f64 { if b.is_finite() { b.clamp(20.0, 300.0) } else { 120.0 } }

impl Tempo {
    pub fn new(bpm: f64, points: &[TempoPoint]) -> Self {
        let mut k: Vec<TempoPoint> = points.iter().filter(|p| p.beat.is_finite() && p.beat > 1e-9).cloned().collect();
        k.sort_by(|a, b| a.beat.total_cmp(&b.beat));
        k.insert(0, TempoPoint { beat: 0.0, bpm, ramp: false });
        let (mut v, mut sec) = (vec![], 0.0);
        for i in 0..k.len() {
            let a = clamp(k[i].bpm);
            let (len, b) = match k.get(i + 1) { Some(n) => (n.beat - k[i].beat, if k[i].ramp { clamp(n.bpm) } else { a }), None => (f64::INFINITY, a) };
            v.push(Seg { beat: k[i].beat, sec, a, b, len });
            if len.is_finite() { sec += secs(a, b, len, len); }
        }
        Self(v)
    }
    fn seg(&self, beat: f64) -> &Seg { &self.0[self.0.partition_point(|s| s.beat <= beat).max(1) - 1] }
    pub fn sec(&self, beat: f64) -> f64 {
        if beat <= 0.0 { return beat * 60.0 / self.0[0].a; }
        let s = self.seg(beat);
        s.sec + secs(s.a, s.b, s.len, beat - s.beat)
    }
    pub fn bpm(&self, beat: f64) -> f64 {
        let s = self.seg(beat.max(0.0));
        if s.a == s.b || !s.len.is_finite() { s.a } else { s.a + (s.b - s.a) * ((beat - s.beat) / s.len).clamp(0.0, 1.0) }
    }
}

/// One bar: where it starts, and its signature.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bar { pub beat: f64, pub num: u32, pub den: u32 }

/// The first `count` bars, plus the line that closes the last one.
pub fn bars(changes: &[MeterChange], count: usize) -> Vec<Bar> {
    let (mut num, mut den, mut beat) = (4u32, 4u32, 0.0);
    (0..=count).map(|i| {
        // As in Chora, the last change written for a bar wins.
        for c in changes.iter().filter(|c| c.bar >= 0.0 && c.bar.round() as usize == i) {
            num = c.num.round().clamp(1.0, 32.0) as u32;
            den = [1, 2, 4, 8, 16, 32].into_iter().find(|&d| d as f64 == c.den).unwrap_or(4);
        }
        let b = Bar { beat, num, den };
        beat += num as f64 * 4.0 / den as f64;
        b
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn same_as_chora() {
        #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct S { bpm: f64, tempo_map: Vec<TempoPoint>, meter: Vec<MeterChange> }
        #[derive(Deserialize)] struct Ref { song: S, beats: Vec<(f64, f64, f64)>, bars: Vec<f64> }
        // Written by tempoMap.ts, and checked against it by tests/showEngineTime.test.ts.
        let r: Ref = serde_json::from_str(include_str!("../tests/chora-time.json")).unwrap(); let t = Tempo::new(r.song.bpm, &r.song.tempo_map);
        for (b, sec, bpm) in r.beats { assert!((t.sec(b) - sec).abs() < 1e-9 && (t.bpm(b) - bpm).abs() < 1e-9, "beat {b}"); }
        assert_eq!(bars(&r.song.meter, r.bars.len() - 1).iter().map(|b| b.beat).collect::<Vec<_>>(), r.bars);
    }
    #[test]
    fn glides() {
        let t = Tempo::new(120.0, &[TempoPoint { beat: 8.0, bpm: 120.0, ramp: true }, TempoPoint { beat: 16.0, bpm: 60.0, ramp: false }]);
        assert!((t.sec(8.0) - 4.0).abs() < 1e-12);
        assert!((t.sec(16.0) - (4.0 + 8.0 * 2f64.ln())).abs() < 1e-9);
        assert!((t.sec(17.0) - t.sec(16.0) - 1.0).abs() < 1e-9);
        assert_eq!(t.bpm(12.0), 90.0);
    }
    #[test]
    fn odd_bars() {
        let b = bars(&[MeterChange { bar: 1.0, num: 7.0, den: 8.0 }, MeterChange { bar: 2.0, num: 3.0, den: 4.0 }], 3);
        assert_eq!(b.iter().map(|b| b.beat).collect::<Vec<_>>(), [0.0, 4.0, 7.5, 10.5]);
    }
}
