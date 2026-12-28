//! Recognising a stretch of sound or picture after somebody has re-encoded it, made it louder or put it on the air.
//! Sound: 32 yes-or-no answers every 32 ms, each whether the balance between two neighbouring pitches rose or fell
//! (after Haitsma and Kalker). Picture: sixteen by nine points, five times a second.
use std::{f32::consts::TAU, fs::File, io::{Read, Seek, SeekFrom}, path::Path};

pub const HOP: usize = 256; pub const WIN: usize = 2048; pub const HOP_MS: f64 = 32.0; pub const PIC_MS: f64 = 200.0; pub const SND: usize = 5; pub const PIC: usize = 146;
pub const W: usize = 64; pub const H: usize = 36;

fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len(); let mut j = 0; for i in 1..n { let mut b = n >> 1; while j & b != 0 { j ^= b; b >>= 1; } j |= b; if i < j { re.swap(i, j); im.swap(i, j); } }
    let mut len = 2; while len <= n { let a = -TAU / len as f32; let (wr, wi) = (a.cos(), a.sin()); for s in (0..n).step_by(len) { let (mut cr, mut ci) = (1.0f32, 0.0f32); for k in s..s + len / 2 { let m = k + len / 2; let (tr, ti) = (re[m] * cr - im[m] * ci, re[m] * ci + im[m] * cr); re[m] = re[k] - tr; im[m] = im[k] - ti; re[k] += tr; im[k] += ti; let t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } len <<= 1; }
}
/// 8000 samples a second in, one print every 32 ms out: the answers, and how quiet it is (dB below full, 0 to 120).
pub struct Ear { buf: Vec<f32>, old: [f32; 33], win: Vec<f32>, edge: [usize; 34] }
impl Default for Ear { fn default() -> Self { Self { buf: vec![], old: [0.0; 33], win: (0..WIN).map(|i| 0.5 - 0.5 * (TAU * i as f32 / WIN as f32).cos()).collect(), edge: std::array::from_fn(|i| (300.0 * (2000.0f32 / 300.0).powf(i as f32 / 33.0) / 8000.0 * WIN as f32).round() as usize) } } }
impl Ear { pub fn put(&mut self, s: &[i16], out: &mut Vec<(u32, u8)>) {
    self.buf.extend(s.iter().map(|&x| x as f32 / 32768.0)); let mut at = 0;
    while self.buf.len() - at >= WIN {
        let b = &self.buf[at..at + WIN]; let mid = &b[WIN / 2 - HOP / 2..WIN / 2 + HOP / 2]; let rms = (mid.iter().map(|x| x * x).sum::<f32>() / HOP as f32).sqrt(); let mut re: Vec<f32> = b.iter().zip(&self.win).map(|(a, w)| a * w).collect(); let mut im = vec![0.0; WIN]; fft(&mut re, &mut im);
        let e: [f32; 33] = std::array::from_fn(|i| (self.edge[i]..self.edge[i + 1]).map(|k| re[k] * re[k] + im[k] * im[k]).sum::<f32>()); let mut p = 0u32; for i in 0..32 { if (e[i] - e[i + 1]) - (self.old[i] - self.old[i + 1]) > 0.0 { p |= 1 << i; } } self.old = e;
        out.push((p, (-20.0 * rms.max(1e-6).log10()).clamp(0.0, 120.0) as u8)); at += HOP;
    } self.buf.drain(..at);
} }
/// 64 x 36 grey in; how bright, how much it moved since the last one (eighths), and the sixteen by nine points out.
pub fn look(p: &[u8], old: Option<&[u8]>) -> [u8; PIC] {
    let mut o = [0u8; PIC]; o[0] = (p.iter().map(|&x| x as u32).sum::<u32>() / p.len() as u32) as u8; o[1] = old.map_or(255, |q| (p.iter().zip(q).map(|(a, b)| a.abs_diff(*b) as u32).sum::<u32>() * 8).div_ceil(p.len() as u32).min(255) as u8);
    for y in 0..9 { for x in 0..16 { let mut s = 0u32; for j in 0..4 { for i in 0..4 { s += p[(y * 4 + j) * W + x * 4 + i] as u32; } } o[2 + y * 16 + x] = (s / 16) as u8; } } o
}
/// The share of answers that differ: 0 the same sound, about a half: another one.
pub fn far(a: &[(u32, u8)], b: &[(u32, u8)]) -> f64 { let n = a.len().min(b.len()); if n == 0 { return 1.0; } a.iter().zip(b).map(|(x, y)| (x.0 ^ y.0).count_ones()).sum::<u32>() as f64 / (n * 32) as f64 }
/// Enough going on to tell it from something else.
pub fn telling(a: &[(u32, u8)]) -> bool { !a.is_empty() && a.iter().filter(|x| x.1 < 55).count() * 10 >= a.len() * 7 }
pub const SAME: f64 = 0.35;
/// Where `a` is in `b`: the place and how far off it is. Between equals, the one nearest to `near`.
pub fn find(a: &[(u32, u8)], b: &[(u32, u8)], near: Option<i64>) -> Option<(usize, f64)> {
    if a.is_empty() || b.len() < a.len() { return None; } let most = (a.len() * 32) as u32; let mut best: Option<(usize, u32)> = None;
    for o in 0..=b.len() - a.len() { let lim = best.map_or(most, |x| x.1 + most / 50); let mut s = 0; for (i, x) in a.iter().enumerate() { s += (x.0 ^ b[o + i].0).count_ones(); if s > lim { break; } } if s > lim { continue; }
        let better = match best { None => true, Some((p, q)) => s + most / 50 < q || s < q + most / 50 && match near { Some(n) => (o as i64 - n).abs() < (p as i64 - n).abs(), None => s < q } }; if better { best = Some((o, s)); } }
    best.map(|(o, s)| (o, s as f64 / most as f64))
}
/// How alike two pictures are, whatever their brightness and contrast. None: one of them is too plain to say.
pub fn alike(a: &[u8], b: &[u8]) -> Option<f64> {
    let (a, b) = (&a[2..PIC], &b[2..PIC]); let n = a.len() as f64; let m = |v: &[u8]| v.iter().map(|&x| x as f64).sum::<f64>() / n; let (ma, mb) = (m(a), m(b)); let (mut sa, mut sb, mut ab) = (0.0, 0.0, 0.0); for (x, y) in a.iter().zip(b) { let (x, y) = (*x as f64 - ma, *y as f64 - mb); sa += x * x; sb += y * y; ab += x * y; }
    if (sa / n).sqrt() < 4.0 || (sb / n).sqrt() < 4.0 { None } else { Some(ab / (sa * sb).sqrt()) }
}
pub fn black(p: &[u8]) -> bool { let v = &p[2..PIC]; p[0] <= 24 && v.iter().max().unwrap_or(&0) - v.iter().min().unwrap_or(&0) < 14 }

fn part(f: &Path, size: usize, from: i64, n: usize) -> Vec<u8> { let from = from.max(0) as u64; let Ok(mut h) = File::open(f) else { return vec![] }; if h.seek(SeekFrom::Start(from * size as u64)).is_err() { return vec![]; } let mut v = vec![]; let _ = h.take((n * size) as u64).read_to_end(&mut v); v.truncate(v.len() / size * size); v }
pub fn sounds(f: &Path, from: i64, n: usize) -> Vec<(u32, u8)> { part(f, SND, from, n).chunks_exact(SND).map(|c| (u32::from_le_bytes([c[0], c[1], c[2], c[3]]), c[4])).collect() }
pub fn pictures(f: &Path, from: i64, n: usize) -> Vec<Vec<u8>> { part(f, PIC, from, n).chunks_exact(PIC).map(|c| c.to_vec()).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    pub fn music(seed: u32, secs: usize) -> Vec<f32> { let mut r = seed; let mut rnd = || { r = r.wrapping_mul(1664525).wrapping_add(1013904223); (r >> 8) as f32 / 16777216.0 }; let mut o = vec![0.0; secs * 8000]; let mut t = 0; while t < o.len() { let len = 1200 + (rnd() * 2400.0) as usize; for _ in 0..3 { let f = 200.0 * 2f32.powf(rnd() * 3.5); for i in 0..len { if let Some(x) = o.get_mut(t + i) { *x += (TAU * f * i as f32 / 8000.0).sin() * 0.2 * (1.0 - i as f32 / len as f32); } } } t += len; } o }
    fn prints(v: &[f32]) -> Vec<(u32, u8)> { let mut o = vec![]; Ear::default().put(&v.iter().map(|x| (x.clamp(-1.0, 1.0) * 32767.0) as i16).collect::<Vec<_>>(), &mut o); o }
    #[test] fn a_stretch_is_found_after_the_carrier_has_worked_on_it() {
        let own = music(7, 120); let mut r = 5u32; let mut worse = vec![0.0f32; 8000 * 3 + 777]; let mut low = 0.0; for x in &own { r = r.wrapping_mul(1664525).wrapping_add(1013904223); let n = (r >> 8) as f32 / 16777216.0 - 0.5; low += (x - low) * 0.7; worse.push((low * 2.2).tanh() * 0.5 + n * 0.02); }
        let (a, b) = (prints(&own), prints(&worse)); let q = &a[1000..1256]; let (o, d) = find(q, &b, None).unwrap(); assert!((o as i64 - 1000 - (24_777.0f64 / 256.0).round() as i64).abs() <= 1, "{o}"); assert!(d < 0.3, "{d}");
        let (_, d) = find(q, &prints(&music(99, 120)), None).unwrap(); assert!(d > 0.4, "another piece came as close as {d}");
    }
    #[test] fn pictures_are_known_in_other_light() {
        let p = |f: &dyn Fn(usize, usize) -> f64| (0..W * H).map(|i| f(i % W, i / W).clamp(0.0, 255.0) as u8).collect::<Vec<u8>>(); let a = |x: usize, y: usize| 120.0 + 80.0 * ((x as f64 / 9.0).sin() * (y as f64 / 6.0).cos()); let (one, dim, other) = (look(&p(&a), None), look(&p(&|x, y| a(x, y) * 0.6 + 30.0), None), look(&p(&|x, y| 120.0 + 70.0 * ((x + 3 * y) as f64 / 7.0).cos()), None));
        assert!(alike(&one, &dim).unwrap() > 0.98); assert!(alike(&one, &other).unwrap() < 0.4); let dark = look(&p(&|_, _| 16.0), None); assert!(black(&dark) && !black(&one)); assert!(alike(&one, &dark).is_none()); assert_eq!(look(&p(&a), Some(&p(&a)))[1], 0);
    }
}
