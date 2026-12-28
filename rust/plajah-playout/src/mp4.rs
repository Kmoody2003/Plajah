//! Where picture and sound really begin in an MP4 or MOV file. Encoders put a little extra in front of both (reordered
//! pictures, the sound encoder's run-up) and write down how much to leave out. Windows does not read that note, and
//! the sound of an ordinary film would be 45 to 85 ms ahead of its picture.
use std::io::{Read, Seek, SeekFrom};

fn u(b: &[u8], at: usize, n: usize) -> Option<u64> { b.get(at..at + n).map(|x| x.iter().fold(0, |a, v| a << 8 | *v as u64)) }
/// The boxes directly inside this one.
fn boxes(mut b: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut v = vec![];
    while let (Some(n), Some(k)) = (u(b, 0, 4), b.get(4..8)) { let (head, n) = match n { 1 => (16, u(b, 8, 8).unwrap_or(0) as usize), 0 => (8, b.len()), n => (8, n as usize) }; if n < head || n > b.len() { break; } v.push(([k[0], k[1], k[2], k[3]], &b[head..n])); b = &b[n..]; } v
}
fn one<'a>(b: &'a [u8], path: &[&[u8; 4]]) -> Option<&'a [u8]> { path.iter().try_fold(b, |b, k| boxes(b).into_iter().find(|x| &x.0 == *k).map(|x| x.1)) }
/// (picture, sound): the file's own time, in seconds, of the first moment of each that is meant to be used.
pub fn starts(path: &str) -> Option<(f64, f64)> {
    let mut f = std::fs::File::open(path).ok()?; let len = f.metadata().ok()?.len(); let mut at = 0u64;
    let moov = loop { // The description can be at either end of the file.
        if at + 8 > len { return None; } let mut h = [0u8; 16]; f.seek(SeekFrom::Start(at)).ok()?; let got = f.read(&mut h).ok()?; if got < 8 { return None; } let (head, n) = match u(&h, 0, 4)? { 1 => (16, u(&h, 8, 8)?), 0 => (8, len - at), n => (8, n) };
        if n < head || !h[4..8].iter().all(|c| c.is_ascii_graphic() || *c == b' ' || *c == 0xA9) { return None; }
        if &h[4..8] == b"moov" { if n > 128 << 20 { return None; } let mut b = vec![0u8; (n - head) as usize]; f.seek(SeekFrom::Start(at + head)).ok()?; f.read_exact(&mut b).ok()?; break b; } at = at.checked_add(n)?;
    };
    read(&moov)
}
fn read(moov: &[u8]) -> Option<(f64, f64)> {
    let scale = |b: &[u8]| u(b, if b.first() == Some(&1) { 20 } else { 12 }, 4).filter(|x| *x > 0).map(|x| x as f64); let film = one(moov, &[b"mvhd"]).and_then(scale)?; let (mut pic, mut snd) = (None, None);
    for (_, t) in boxes(moov).into_iter().filter(|x| &x.0 == b"trak") {
        let kind = one(t, &[b"mdia", b"hdlr"]).and_then(|h| h.get(8..12)); let mine = if kind == Some(b"vide") { &mut pic } else if kind == Some(b"soun") { &mut snd } else { continue }; if mine.is_some() { continue; }
        let own = one(t, &[b"mdia", b"mdhd"]).and_then(scale)?; let mut start = 0.0;
        if let Some(e) = one(t, &[b"edts", b"elst"]) { let (long, n) = (e.first() == Some(&1), u(e, 4, 4)?); let size = if long { 20 } else { 12 }; let mut gap = 0.0;
            for i in 0..n.min(64) as usize { let at = 8 + i * size; let (d, m) = if long { (u(e, at, 8)?, u(e, at + 8, 8)? as i64) } else { (u(e, at, 4)?, u(e, at + 4, 4)? as u32 as i32 as i64) }; if m < 0 { gap += d as f64 / film; } else { start = m as f64 / own - gap; break; } } }
        *mine = Some(start);
    }
    Some((pic?, snd.unwrap_or(0.0)))
}
#[cfg(test)]
mod tests {
    use super::*;
    fn bx(k: &[u8; 4], b: &[u8]) -> Vec<u8> { let mut v = ((b.len() + 8) as u32).to_be_bytes().to_vec(); v.extend(k); v.extend(b); v }
    fn time(k: &[u8; 4], scale: u32) -> Vec<u8> { let mut b = vec![0u8; 12]; b.extend(scale.to_be_bytes()); b.extend([0; 8]); bx(k, &b) }
    fn trak(kind: &[u8; 4], scale: u32, edits: &[(u32, i32)]) -> Vec<u8> {
        let mut h = vec![0u8; 8]; h.extend(kind); h.extend([0; 12]); let mdia = bx(b"mdia", &[time(b"mdhd", scale), bx(b"hdlr", &h)].concat()); let mut e = vec![0u8; 4]; e.extend((edits.len() as u32).to_be_bytes()); for (d, m) in edits { e.extend(d.to_be_bytes()); e.extend(m.to_be_bytes()); e.extend([0, 1, 0, 0]); }
        bx(b"trak", &if edits.is_empty() { mdia } else { [bx(b"edts", &bx(b"elst", &e)), mdia].concat() })
    }
    #[test] fn the_run_up_of_both_is_known() {
        let m = [time(b"mvhd", 1000), trak(b"vide", 24000, &[(5000, 2002)]), trak(b"soun", 48000, &[(5000, 1024)])].concat(); let (p, s) = read(&m).unwrap(); assert!((p - 2002.0 / 24000.0).abs() < 1e-9 && (s - 1024.0 / 48000.0).abs() < 1e-9);
        let m = [time(b"mvhd", 1000), trak(b"soun", 48000, &[(500, -1), (5000, 0)]), trak(b"vide", 24000, &[])].concat(); assert_eq!(read(&m), Some((0.0, -0.5))); assert_eq!(read(&trak(b"soun", 1, &[])), None);
    }
}
