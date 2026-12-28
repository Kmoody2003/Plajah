//! How the feed is handed to the program that carries it: Matroska, whose clock never starts over (a transport stream's
//! does every 26.5 hours, and every carrier would stumble there). Each piece stands on its own, so anybody can begin at
//! a key picture. Times count from the rundown's beginning: whichever encoder a picture came from, it carries the same time.
fn size(n: usize, out: &mut Vec<u8>) { let mut l = 1; while l < 8 && n as u64 >= (1u64 << (7 * l)) - 1 { l += 1; } let v = n as u64 | 1u64 << (7 * l); out.extend(&v.to_be_bytes()[8 - l..]); }
fn put(id: u32, body: &[u8], out: &mut Vec<u8>) { let b = id.to_be_bytes(); out.extend(&b[b.iter().position(|x| *x != 0).unwrap_or(3)..]); size(body.len(), out); out.extend(body); }
fn num(id: u32, v: u64, out: &mut Vec<u8>) { let b = v.to_be_bytes(); put(id, &b[b.iter().position(|x| *x != 0).unwrap_or(7)..], out); }
/// The parts of a picture, without the marks between them.
fn parts(b: &[u8]) -> Vec<&[u8]> {
    let (mut v, mut from, mut i) = (vec![], None::<usize>, 0);
    while i + 3 <= b.len() { if b[i] == 0 && b[i + 1] == 0 && b[i + 2] == 1 { if let Some(f) = from { let mut e = i; while e > f && b[e - 1] == 0 { e -= 1; } v.push(&b[f..e]); } i += 3; from = Some(i); } else { i += 1; } }
    if let Some(f) = from { v.push(&b[f..]); } v.retain(|p| !p.is_empty()); v
}
const UNIT: u64 = 10_000; // ns
fn time(t: i64) -> i64 { (t * 10 + 4).div_euclid(9) }
/// What comes before everything else. `key`: a key picture, which says how it was made. None if it does not.
pub fn head(key: &[u8], (w, h): (u32, u32), secs: f64) -> Option<Vec<u8>> {
    let p = parts(key); let sps = *p.iter().find(|x| x[0] & 31 == 7 && x.len() > 3)?; let pps = *p.iter().find(|x| x[0] & 31 == 8)?;
    let mut c = vec![1, sps[1], sps[2], sps[3], 0xFF, 0xE1]; c.extend((sps.len() as u16).to_be_bytes()); c.extend(sps); c.push(1); c.extend((pps.len() as u16).to_be_bytes()); c.extend(pps);
    if matches!(sps[1], 100 | 110 | 122 | 144) { c.extend([0xFD, 0xF8, 0xF8, 0]); }
    let mut o = vec![]; let mut e = vec![]; for (i, v) in [(0x4286, 1), (0x42F7, 1), (0x42F2, 4), (0x42F3, 8)] { num(i, v, &mut e); } put(0x4282, b"matroska", &mut e); num(0x4287, 4, &mut e); num(0x4285, 2, &mut e); put(0x1A45_DFA3, &e, &mut o);
    o.extend([0x18, 0x53, 0x80, 0x67, 1, 255, 255, 255, 255, 255, 255, 255]); // it has no end
    let mut i = vec![]; num(0x2A_D7B1, UNIT, &mut i); put(0x4D80, b"Plajah", &mut i); put(0x5741, b"Plajah", &mut i); put(0x1549_A966, &i, &mut o);
    let track = |n: u64, kind: u64, codec: &[u8], private: &[u8], step: f64, id: u32, more: &[u8]| { let mut t = vec![]; for (i, v) in [(0xD7, n), (0x73C5, n), (0x83, kind), (0x9C, 0), (0x23_E383, (step * 1e9).round() as u64)] { num(i, v, &mut t); } put(0x86, codec, &mut t); put(0x63A2, private, &mut t); put(id, more, &mut t); let mut o = vec![]; put(0xAE, &t, &mut o); o };
    let mut v = vec![]; num(0xB0, w as u64, &mut v); num(0xBA, h as u64, &mut v); let mut s = vec![]; put(0xB5, &48000f64.to_be_bytes(), &mut s); num(0x9F, 2, &mut s);
    let mut t = track(1, 1, b"V_MPEG4/ISO/AVC", &c, secs, 0xE0, &v); t.extend(track(2, 2, b"A_AAC", &[0x11, 0x90], 1024.0 / 48000.0, 0xE1, &s)); put(0x1654_AE6B, &t, &mut o); Some(o)
}
/// One picture and the sound that goes with it. Times in 1/90000 s.
pub fn piece(t: i64, key: bool, picture: Option<&[u8]>, sound: &[(i64, &[u8])], out: &mut Vec<u8>) {
    let base = time(t); let mut c = vec![]; num(0xE7, base.max(0) as u64, &mut c);
    let mut block = |track: u8, at: i64, flags: u8, data: &[u8]| { let mut b = Vec::with_capacity(data.len() + 4); b.push(0x80 | track); b.extend(((at - base).clamp(-32768, 32767) as i16).to_be_bytes()); b.push(flags); b.extend(data); put(0xA3, &b, &mut c); };
    if let Some(p) = picture { let mut d = Vec::with_capacity(p.len() + 16); for x in parts(p) { d.extend((x.len() as u32).to_be_bytes()); d.extend(x); } block(1, base, if key { 0x80 } else { 0 }, &d); }
    // Sound arrives with its own small header, which has no place here.
    for (at, s) in sound { if s.len() > 9 && s[0] == 0xFF { block(2, time(*at), 0x80, &s[if s[1] & 1 == 1 { 7 } else { 9 }..]); } }
    put(0x1F43_B675, &c, out);
}
/// The other way round: an element's name, what is in it and what comes after it.
fn next(b: &[u8]) -> Option<(u32, &[u8], &[u8])> {
    let n = b.first()?.leading_zeros() as usize + 1; if n > 4 { return None; } let id = b.get(..n)?.iter().fold(0u32, |a, x| a << 8 | *x as u32); let r = &b[n..]; let l = r.first()?.leading_zeros() as usize + 1; if l > 8 { return None; }
    let raw = r.get(..l)?.iter().fold(0u64, |a, x| a << 8 | *x as u64) & ((1u64 << (7 * l)) - 1); let r = &r[l..]; if raw == (1u64 << (7 * l)) - 1 { return Some((id, r, &[])); } Some((id, r.get(..raw as usize)?, &r[raw as usize..]))
}
/// How the picture was made, from what `head` wrote.
pub fn made(head: &[u8]) -> Option<&[u8]> { let mut b = head; loop { let (id, x, rest) = next(b)?; match id { 0x1853_8067 | 0x1654_AE6B | 0xAE => b = x, 0x63A2 => return Some(x), _ => b = rest } } }
/// What `piece` put in: track, time in ms, whether one can begin there, and the picture or sound itself.
pub fn blocks(piece: &[u8]) -> Vec<(u8, i64, bool, &[u8])> {
    let mut v = vec![]; let Some((0x1F43_B675, mut b, _)) = next(piece) else { return v }; let mut base = 0i64;
    while let Some((id, x, rest)) = next(b) { if id == 0xE7 { base = x.iter().fold(0, |a, y| a << 8 | *y as i64); } else if id == 0xA3 && x.len() > 4 { v.push((x[0] & 127, (base + i16::from_be_bytes([x[1], x[2]]) as i64 + 50).div_euclid(100), x[3] & 0x80 != 0, &x[4..])); } b = rest; } v
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn sizes_are_written_as_they_should_be() { let f = |n| { let mut o = vec![]; size(n, &mut o); o }; assert_eq!(f(5), [0x85]); assert_eq!(f(126), [0xFE]); assert_eq!(f(127), [0x40, 127]); assert_eq!(f(16_383), [0x20, 0x3F, 0xFF]); }
    #[test] fn a_picture_comes_apart_and_says_how_it_was_made() {
        let k = [0, 0, 0, 1, 9, 16, 0, 0, 1, 0x67, 100, 0, 40, 7, 0, 0, 0, 1, 0x68, 1, 0, 0, 1, 0x65, 3, 0, 4]; let p = parts(&k); assert_eq!(p, [&[9u8, 16][..], &[0x67, 100, 0, 40, 7], &[0x68, 1], &[0x65, 3, 0, 4]]);
        assert!(head(&k, (640, 360), 1.0 / 30.0).is_some()); assert!(head(&k[..6], (640, 360), 1.0 / 30.0).is_none()); let mut o = vec![]; piece(90_000 * 86400 * 400, true, Some(&k), &[(90_000 * 86400 * 400 + 900, &[0xFF, 0xF1, 0, 0, 0, 0, 0, 1, 2, 3])], &mut o); assert_eq!(&o[..4], &[0x1F, 0x43, 0xB6, 0x75]);
        let b = blocks(&o); let ms = 1000i64 * 86400 * 400; assert_eq!(b.iter().map(|x| (x.0, x.1, x.2)).collect::<Vec<_>>(), [(1, ms, true), (2, ms + 10, true)]); assert_eq!(b[1].3, [1, 2, 3]); assert_eq!(&b[0].3[..6], [0, 0, 0, 2, 9, 16]); let h = head(&k, (640, 360), 1.0 / 30.0).unwrap(); assert_eq!(&made(&h).unwrap()[..4], [1, 100, 0, 40]); assert!(made(&h[..60]).is_none());
    }
}
#[cfg(test)]
mod long {
    /// KEY=<one key picture> OUT=<file> cargo test --lib days -- --ignored: sixty days of feed, one picture every four seconds.
    #[test] #[ignore] fn days() {
        let k = std::fs::read(std::env::var("KEY").unwrap()).unwrap(); let mut f = std::io::BufWriter::new(std::fs::File::create(std::env::var("OUT").unwrap()).unwrap()); use std::io::Write; f.write_all(&super::head(&k, (640, 360), 4.0).unwrap()).unwrap();
        let from = 90_000i64 * 86400 * 361; for i in 0..60 * 86400 / 4 { let t = from + i * 360_000; let mut o = vec![]; super::piece(t, true, Some(if i < 5 { &k } else { &k[..k.len().min(300)] }), &[(t, &[0xFF, 0xF1, 0x4C, 0x80, 1, 0x7F, 0xFC, 0x21, 0, 0x49, 0x90, 2, 0x19, 0])], &mut o); f.write_all(&o).unwrap(); }
    }
}
